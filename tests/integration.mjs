// End-to-end integration test against a running LaLaMoz server.
// Usage: BASE=http://localhost:3000 node tests/integration.mjs
import { execSync } from "node:child_process";
const BASE = process.env.BASE ?? "http://localhost:3000";
const DB = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/app_db";
let pass = 0, failN = 0;
const ok = (c, name, extra = "") => { if (c) { pass++; console.log("  ✓", name); } else { failN++; console.log("  ✗", name, extra); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sql = (q) => execSync(`psql "${DB}" -At -c "${q.replace(/"/g, '\\"')}"`).toString().trim();

class Client {
  constructor(name) { this.name = name; this.cookie = ""; }
  async call(method, path, body, headers = {}) {
    const res = await fetch(BASE + "/api" + path, { method, headers: { "content-type": "application/json", cookie: this.cookie, "x-tz": "210", origin: BASE, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.getSetCookie?.() ?? [];
    for (const c of sc) { const kv = c.split(";")[0]; if (kv.endsWith("=")) this.cookie = ""; else this.cookie = kv; }
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data };
  }
  get(p) { return this.call("GET", p); }
  post(p, b = {}) { return this.call("POST", p, b); }
  stream(roomId) {
    const events = []; const ctrl = new AbortController(); let waiters = [];
    const done = fetch(`${BASE}/api/rooms/${roomId}/stream`, { headers: { cookie: this.cookie }, signal: ctrl.signal }).then(async (res) => {
      if (res.status !== 200) { events.push({ event: "http", data: { status: res.status } }); return; }
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = "";
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i; while ((i = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const ev = /event: (.*)/.exec(block)?.[1]; const d = /data: (.*)/.exec(block)?.[1];
          if (ev && d) { const e = { event: ev, data: JSON.parse(d) }; events.push(e); waiters = waiters.filter((w) => !w(e)); }
        }
      }
    }).catch(() => {});
    const wait = (pred, ms = 3000) => new Promise((resolve) => { const hit = events.find(pred); if (hit) return resolve(hit); const t = setTimeout(() => resolve(null), ms); waiters.push((e) => { if (pred(e)) { clearTimeout(t); resolve(e); return true; } return false; }); });
    return { events, wait, close: () => ctrl.abort(), done };
  }
}

const suffix = Math.random().toString(36).slice(2, 7);
const A = new Client("A"), B = new Client("B"), anon = new Client("anon");
const ua = "ta" + suffix, ub = "tb" + suffix;

console.log("\n# Auth & validation");
let r = await anon.get("/me"); ok(r.status === 401, "unauthenticated /me → 401");
r = await A.post("/auth/register", { username: "x", password: "short", displayName: "A" }); ok(r.status === 400, "register rejects invalid input", JSON.stringify(r.data));
r = await A.post("/auth/register", { username: ua, password: "password123", displayName: "کاربر الف" }); ok(r.status === 200 && A.cookie.startsWith("lm_session="), "register A + session cookie");
r = await B.post("/auth/register", { username: ub, password: "password123", displayName: "کاربر ب" }); ok(r.status === 200, "register B");
r = await anon.post("/auth/register", { username: ua.toUpperCase(), password: "password123", displayName: "dup" }); ok(r.status === 409, "duplicate username (case-insensitive) → 409", String(r.status));
r = await anon.post("/auth/login", { username: ua, password: "wrongwrong" }); ok(r.status === 401, "wrong password → 401");
r = await A.call("POST", "/focus/start", { mode: "stopwatch", plannedSeconds: null }, { origin: "https://evil.example" }); ok(r.status === 403, "cross-origin POST blocked (CSRF)", String(r.status));
r = await A.get("/me"); ok(r.status === 200 && r.data.user.username === ua && !("passwordHash" in r.data.user), "GET /me returns user without secrets");
const hash = sql(`select password_hash from users where username='${ua}'`); ok(hash.startsWith("scrypt$"), "password stored as scrypt hash");

console.log("\n# Focus timer (server time, persistence, duplicate prevention, rewards)");
r = await A.post("/subjects", { name: "ریاضی", color: "#7CC7EE" }); const subj = r.data.item; ok(r.status === 200, "create subject");
r = await A.post(`/subjects/${subj.id}/topics`, { name: "مشتق" }); const topic = r.data.item; ok(r.status === 200, "create topic");
r = await A.post("/focus/start", { mode: "countdown", plannedSeconds: 1500, intention: "حل ۱۰ مسئله از مبحث مشتق", subjectId: subj.id, topicId: topic.id }); ok(r.status === 200 && r.data.session.status === "running", "start countdown session");
const sid = r.data.session.id;
r = await A.post("/focus/start", { mode: "stopwatch", plannedSeconds: null }); ok(r.status === 409, "second concurrent session rejected");
await sleep(1500);
r = await A.get("/focus/active"); ok(r.data.session?.id === sid && r.data.session.elapsedMs >= 1400 && r.data.session.elapsedMs < 3500, "refresh recovery: active session restored with server-measured elapsed", String(r.data.session?.elapsedMs));
r = await A.post("/focus/pause"); const e1 = r.data.session.elapsedMs; await sleep(1200);
r = await A.get("/focus/active"); ok(r.data.session.status === "paused" && Math.abs(r.data.session.elapsedMs - e1) < 50, "pause freezes elapsed time", `${e1} vs ${r.data.session.elapsedMs}`);
r = await A.post("/focus/resume"); ok(r.data.session.status === "running", "resume");
r = await A.post("/focus/finish", { reason: "complete" }); ok(r.status === 400, "cannot 'complete' before planned time elapsed");
r = await A.post("/focus/finish", { reason: "stop" }); ok(r.status === 200 && r.data.session.focusSeconds <= 4 && r.data.reward.xp === 0, "stop early records MEASURED seconds, no reward under 5 min", JSON.stringify(r.data.reward));
r = await A.post("/focus/finish", { reason: "stop" }); ok(r.status === 404, "duplicate finish rejected");
// simulate a genuine 12-minute session by back-dating server-side timestamps (test harness only)
r = await A.post("/focus/start", { mode: "stopwatch", plannedSeconds: null, intention: "test reward", subjectId: subj.id }); const sid2 = r.data.session.id;
sql(`update study_sessions set accumulated_ms=720000 where id='${sid2}'`);
const before = (await A.get("/me")).data.user;
r = await A.post("/focus/finish", { reason: "stop" }); ok(r.status === 200 && r.data.session.focusSeconds >= 720 && r.data.reward.xp === 12 && r.data.reward.coins >= 2, "12 min real focus → 12 XP + coins from server", JSON.stringify(r.data.reward));
const after = (await A.get("/me")).data.user; ok(after.xp >= before.xp + 12 && after.coins > before.coins, "balance updated server-side", `${before.xp}->${after.xp}`);
ok(sql(`select count(*) from transactions where user_id=(select id from users where username='${ua}') and kind='focus' and ref_id='${sid2}'`) === "1", "exactly one reward transaction per session");
ok(after.streak === 1, "streak started", String(after.streak));
r = await A.get("/achievements"); ok(r.data.items.find((a) => a.key === "first_session")?.unlockedAt, "achievement 'first_session' unlocked");
r = await A.get("/stats"); ok(r.data.focus.todaySeconds >= 720 && r.data.sessions.finished >= 1 && r.data.subjects.some((s) => s.name === "ریاضی"), "stats derived from real sessions", JSON.stringify(r.data.focus));
r = await A.get("/focus/history"); ok(r.data.items.length === 2 && r.data.items.some((i) => i.intention === "test reward"), "session history persisted");

console.log("\n# Learning (flashcards / SRS / goals)");
r = await A.post("/cards", { front: "مشتق x²؟", back: "2x", subjectId: subj.id, topicId: topic.id }); const card = r.data.item; ok(r.status === 200, "create flashcard");
r = await A.get("/cards/due"); ok(r.data.items.length === 1, "new card is due");
r = await A.post(`/cards/${card.id}/review`, { rating: 3, selfExplanation: "قاعده توان" }); ok(r.status === 200 && r.data.next.intervalDays === 1, "review 'good' → first interval 1 day", JSON.stringify(r.data));
r = await A.post(`/cards/${card.id}/review`, { rating: 4 }); ok(r.status === 409, "second review of a not-due card rejected (no XP farming)");
r = await A.post("/goals", { title: "۱۰ دقیقه تمرکز", kind: "daily", metric: "focus_minutes", target: 10 }); ok(r.status === 200, "create daily goal");
r = await A.get("/goals"); const g = r.data.items[0]; ok(g.progress >= 12 && g.completedAt, "goal progress computed from sessions and auto-completed", JSON.stringify({ p: g.progress, c: g.completedAt }));
r = await A.get("/goals"); ok(sql(`select count(*) from transactions where kind='goal'`) >= "1", "goal reward granted once");
const g2 = await A.get("/goals"); ok(sql(`select count(*) from transactions where kind='goal' and user_id=(select id from users where username='${ua}')`) === "1", "no duplicate goal reward after re-read");

console.log("\n# Authorization & isolation");
r = await B.get("/subjects"); ok(r.data.items.length === 0, "B cannot see A's subjects");
r = await B.call("PATCH", `/subjects/${subj.id}`, { name: "hacked" }); const nm = sql(`select name from subjects where id='${subj.id}'`); ok(nm === "ریاضی", "B cannot modify A's subject");
r = await B.post("/focus/start", { mode: "countdown", plannedSeconds: 600, subjectId: subj.id }); ok(r.status === 400, "B cannot attach A's subject to a session");
r = await B.get("/admin/reports"); ok(r.status === 403, "non-admin blocked from admin API");
r = await B.post("/shop/buy", { key: "accessory:headphones" }); ok(r.status === 403 || r.status === 402, "shop enforces level/coins server-side", String(r.status));
r = await B.call("PUT", "/avatar", { skin: "#e0b08a", hair: "short", hairColor: "#2b1e18", top: "tee", topColor: "#7CC7EE", bottom: "jeans", bottomColor: "#2c3a55", accessory: "headphones", accentColor: "#DFC184" }); ok(r.status === 403, "cannot equip unowned avatar item");
r = await A.post("/shop/buy", { key: "hair:bun" }); ok(r.status === 200 || r.status === 402, "purchase path responds", String(r.status));

console.log("\n# Friends, blocking, parties");
r = await A.post("/friends/request", { username: ub }); ok(r.status === 200 && r.data.status === "pending", "friend request A→B");
r = await B.get("/friends"); const req = r.data.incoming[0]; ok(req?.username === ua, "B sees incoming request");
r = await B.post(`/friends/${req.requestId}/accept`); ok(r.status === 200, "B accepts");
r = await A.get("/friends"); ok(r.data.friends.some((f) => f.username === ub), "A lists B as friend");
r = await B.post("/presence"); r = await A.get("/friends"); ok(r.data.friends.find((f) => f.username === ub)?.online === true, "online presence reflects heartbeat");
r = await A.post("/parties", { name: "گروه امتحان" }); const party = r.data.item; ok(r.status === 200, "create party");
r = await A.post(`/parties/${party.id}/invite`, { userId: (await B.get("/me")).data.user.id }); ok(r.status === 200, "invite friend to party");
r = await B.get("/invitations"); ok(r.data.items.length === 1, "B receives invitation");
r = await B.post(`/invitations/${r.data.items[0].id}/accept`); ok(r.status === 200, "B accepts party invite");
r = await B.get("/parties"); ok(r.data.items[0]?.members.length === 2, "party has 2 members");

console.log("\n# Rooms + two independent multiplayer clients");
r = await A.post("/rooms", { name: "اتاق تست", environment: "group_hall", visibility: "private", maxMembers: 8 }); const room = r.data.room; ok(r.status === 200, "create private room");
const rd = await A.get(`/rooms/${room.id}`); const code = rd.data.room.code; ok(!!code, "owner sees invite code");
const cu = await anon.post("/rooms/join-code", { code }); ok(cu.status === 401, "join-code requires auth");
r = await B.post("/rooms/join-code", { code: "ZZZZZZ" }); ok(r.status === 404, "invalid code → 404");
r = await B.post(`/rooms/${room.id}/join`); ok(r.status === 403, "private room refuses uninvited user");
const bj = await B.post("/rooms/join-code", { code }); ok(bj.status === 200, "B joins with invite code");
const sa = A.stream(room.id); const sb = B.stream(room.id);
const initA = await sa.wait((e) => e.event === "init"); const initB = await sb.wait((e) => e.event === "init");
ok(initA && initB, "both clients receive init over SSE");
ok(initB.data.players.length === 2 && initB.data.players.some((p) => p.name === "کاربر الف"), "B sees A in the room (real user, no NPC)");
ok(!!(await sa.wait((e) => e.event === "join" && e.data.name === "کاربر ب")), "A is notified that B joined");
const meA = initA.data.you;
const spawn = initA.data.players.find((p) => p.userId === meA);
// movement sync: walk A in steps
let x = spawn.x, z = spawn.z; let lastOk = true;
for (let i = 0; i < 8; i++) { z -= 0.25; const rr = await A.post(`/rooms/${room.id}/move`, { x, z, ry: Math.PI, anim: "walk" }); lastOk = lastOk && rr.data.ok; await sleep(110); }
ok(lastOk, "server accepts legal walking steps");
const pos = await sb.wait((e) => e.event === "pos" && e.data.list.some(([id, , pz]) => id === meA && pz < spawn.z - 1));
ok(!!pos, "B receives A's movement (sync)");
r = await A.post(`/rooms/${room.id}/move`, { x: x + 40, z, ry: 0, anim: "run" }); ok(r.data.ok === false, "teleport / speed hack rejected by server");
r = await A.post(`/rooms/${room.id}/move`, { x: -4.5, z: 4.8, ry: 0, anim: "idle" }); ok(r.data.ok === false, "moving into a desk collider rejected");
// walk A to seat s14 at (-2.17, 6.0), approaching from the south
x = spawn.x; z = spawn.z; // spawn z was 8 (we moved to ~6, but server pos is current)
const cur = (await A.post(`/rooms/${room.id}/move`, { x, z, ry: 0, anim: "idle" })).data;
let cx = cur.x, cz = cur.z;
for (let i = 0; i < 30 && Math.hypot(cx - -2.17, cz - 7.0) > 0.2; i++) { const dx = -2.17 - cx, dz = 7.0 - cz, d = Math.hypot(dx, dz); const st = Math.min(0.3, d); cx += (dx / d) * st; cz += (dz / d) * st; const rr = await A.post(`/rooms/${room.id}/move`, { x: cx, z: cz, ry: 0, anim: "walk" }); await sleep(100); if (!rr.data.ok) { cx = rr.data.x; cz = rr.data.z; } }
r = await B.post(`/rooms/${room.id}/seat`, { seatId: "s14" }); ok(r.status === 400, "cannot sit on a far-away chair (proximity validated)", String(r.status));
r = await A.post(`/rooms/${room.id}/seat`, { seatId: "s14" }); ok(r.status === 200, "A sits on seat s14 after approaching", JSON.stringify(r.data));
ok(!!(await sb.wait((e) => e.event === "seat" && e.data.seatId === "s14" && e.data.userId === meA)), "B sees A seated (seat sync)");
r = await B.post(`/rooms/${room.id}/seat`, { seatId: "s14" }); ok(r.status === 409 || r.status === 400, "occupied seat cannot be taken (server validated)", String(r.status));
ok(sql(`select count(*) from room_seats where room_id='${room.id}' and seat_id='s14'`) === "1", "seat reservation stored in PostgreSQL");
r = await A.post(`/rooms/${room.id}/move`, { x: cx + 0.5, z: cz, ry: 0, anim: "walk" }); ok(r.data.ok === false, "seated player cannot walk (must stand first)");
r = await A.post(`/rooms/${room.id}/stand`); ok(r.status === 200, "A stands");
ok(!!(await sb.wait((e) => e.event === "seat" && e.data.seatId === null && e.data.userId === meA)), "B sees A stand");
// chat + blocking
r = await A.post(`/rooms/${room.id}/chat`, { body: "سلام <script>alert(1)</script>" }); ok(r.status === 200, "chat send");
const chatB = await sb.wait((e) => e.event === "chat"); ok(chatB?.data.body.includes("<script>"), "chat delivered as plain text (client escapes via React)");
r = await A.post(`/rooms/${room.id}/emote`, { kind: "wave" }); ok(!!(await sb.wait((e) => e.event === "emote")), "wave emote synced");
// shared timer
r = await B.post(`/rooms/${room.id}/timer`, { action: "start", durationSec: 600 }); ok(r.status === 403, "non-owner cannot control shared timer");
r = await A.post(`/rooms/${room.id}/timer`, { action: "start", durationSec: 600 }); ok(r.status === 200, "owner starts shared timer");
const tB = await sb.wait((e) => e.event === "timer" && e.data.timer.status === "running"); ok(!!tB && Math.abs(tB.data.serverNow - Date.now()) < 5000, "B receives shared timer with server clock");
// moderation
r = await B.post(`/rooms/${room.id}/members/${meA}/kick`); ok(r.status === 403, "member cannot kick owner");
const meB = initB.data.you;
r = await A.post(`/rooms/${room.id}/members/${meB}/mute`); ok(r.status === 200, "owner mutes B");
r = await B.post(`/rooms/${room.id}/chat`, { body: "hi" }); ok(r.status === 403, "muted user cannot chat");
r = await B.post("/reports", { targetUserId: meA, roomId: room.id, reason: "رفتار نامناسب در اتاق" }); ok(r.status === 200, "report submitted");
r = await A.post(`/rooms/${room.id}/members/${meB}/ban`); ok(r.status === 200, "owner bans B");
ok(!!(await sb.wait((e) => e.event === "kicked")), "banned user receives kick event");
r = await B.post(`/rooms/${room.id}/join`); ok(r.status === 403, "banned user cannot re-enter");
r = await B.post("/rooms/join-code", { code }); ok(r.status === 403, "banned user cannot re-enter with code");
// reconnection: A drops and reconnects, state persists
sa.close(); await sleep(400);
const sa2 = A.stream(room.id); const re = await sa2.wait((e) => e.event === "init"); ok(!!re && re.data.players.some((p) => p.userId === meA), "reconnect: A re-enters existing presence");
sa2.close(); sb.close();
r = await A.post("/auth/logout"); ok(r.status === 200, "logout"); r = await A.get("/me"); ok(r.status === 401, "session invalid after logout");
const rl = []; for (let i = 0; i < 14; i++) rl.push((await anon.post("/auth/login", { username: ua, password: "nope-nope" + i })).status);
ok(rl.includes(429), "login rate-limited after repeated failures", rl.join(","));

console.log(`\nResult: ${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
