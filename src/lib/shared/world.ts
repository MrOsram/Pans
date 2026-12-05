/**
 * Shared world definition. Imported by BOTH the 3D client (rendering, collision)
 * and the server (seat validation, movement validation, spawn selection),
 * so the layout has a single source of truth.
 */
export type EnvId = "grand_library" | "conservatory" | "rainy_room" | "night_lab" | "group_hall" | "sanctuary";

export type ItemType =
  | "shelf" | "desk" | "sofa" | "plant" | "tree" | "rug" | "pillar" | "pond"
  | "bed" | "fireplace" | "board" | "window" | "lampstand" | "ladder" | "bench";

export interface Item {
  t: ItemType;
  x: number;
  z: number;
  ry: number;
  w: number;
  d: number;
  h: number;
  y?: number;
  v?: number;
  c?: string;
  seats?: number;
}
export interface Seat {
  id: string;
  x: number;
  z: number;
  ry: number; // facing yaw while seated
  standX: number;
  standZ: number;
  kind: "chair" | "sofa";
  group: number;
}
export interface Collider { minX: number; maxX: number; minZ: number; maxZ: number }
export interface Spawn { x: number; z: number; ry: number }

export interface Theme {
  skyTop: string;
  skyBottom: string;
  fog: string;
  fogDensity: number;
  ambient: string;
  sun: string;
  floor: "wood" | "stone" | "carpet" | "tile" | "grass";
  floorColor: string;
  wall: string;
  trim: string;
  lamp: string;
  weather: "none" | "rain" | "stars" | "fireflies" | "dust";
  ceiling: "beams" | "glass" | "flat" | "vault";
  baseDaytime: number; // hours, default time of day
  lockTime?: boolean;
}

export interface EnvMeta {
  id: EnvId;
  name: string;
  tagline: string;
  accent: string;
  unlockLevel: number;
  capacity: number;
}

export interface Layout {
  id: EnvId;
  hx: number;
  hz: number;
  height: number;
  items: Item[];
  seats: Seat[];
  colliders: Collider[];
  spawns: Spawn[];
  theme: Theme;
}

export const ENV_META: Record<EnvId, EnvMeta> = {
  grand_library: { id: "grand_library", name: "کتابخانه بزرگ", tagline: "قفسه‌های بلند، میزهای مطالعه و نور گرم عصرگاهی", accent: "#DFC184", unlockLevel: 1, capacity: 24 },
  conservatory: { id: "conservatory", name: "گلخانه طبیعت", tagline: "سقف شیشه‌ای، درختان و برکه‌ای آرام", accent: "#8AC8AC", unlockLevel: 3, capacity: 16 },
  rainy_room: { id: "rainy_room", name: "اتاق باران‌خورده", tagline: "پنجره‌ای رو به باران و چراغی کوچک", accent: "#7CC7EE", unlockLevel: 1, capacity: 8 },
  night_lab: { id: "night_lab", name: "اتاق تحقیق شب", tagline: "سکوت شب، میزهای پژوهش و آسمان پرستاره", accent: "#A99BE8", unlockLevel: 5, capacity: 12 },
  group_hall: { id: "group_hall", name: "سالن مطالعه گروهی", tagline: "میزهای بلند برای مطالعه و هم‌فکری گروهی", accent: "#E9959E", unlockLevel: 1, capacity: 24 },
  sanctuary: { id: "sanctuary", name: "پناهگاه شخصی", tagline: "اتاقی کوچک و اختصاصی با شومینه", accent: "#DFC184", unlockLevel: 1, capacity: 4 },
};
export const ENV_IDS = Object.keys(ENV_META) as EnvId[];
export const isEnvId = (v: string): v is EnvId => v in ENV_META;

const PI = Math.PI;

/* local → world for a rotated frame (matches three.js rotation.y) */
export function localToWorld(x: number, z: number, ry: number, lx: number, lz: number) {
  const c = Math.cos(ry), s = Math.sin(ry);
  return { x: x + lx * c + lz * s, z: z - lx * s + lz * c };
}

function colliderOf(it: Item, pad = 0): Collider {
  const quarter = Math.abs(Math.round(it.ry / (PI / 2))) % 2 === 1;
  const w = (quarter ? it.d : it.w) / 2 + pad;
  const d = (quarter ? it.w : it.d) / 2 + pad;
  return { minX: it.x - w, maxX: it.x + w, minZ: it.z - d, maxZ: it.z + d };
}

class Builder {
  items: Item[] = [];
  seats: Seat[] = [];
  group = 0;
  constructor(public hx: number, public hz: number) {}
  add(i: Partial<Item> & { t: ItemType; x: number; z: number }) {
    const it: Item = { ry: 0, w: 1, d: 1, h: 1, ...i };
    this.items.push(it);
    return it;
  }
  desk(x: number, z: number, ry: number, w: number, d: number, perSide: number, opts: { lamps?: boolean; sides?: 1 | 2; c?: string } = {}) {
    this.add({ t: "desk", x, z, ry, w, d, h: 0.76, c: opts.c, v: opts.lamps ? 1 : 0 });
    const g = this.group++;
    const sides = opts.sides ?? 2;
    for (let sideIdx = 0; sideIdx < sides; sideIdx++) {
      const s = sideIdx === 0 ? 1 : -1;
      for (let i = 0; i < perSide; i++) {
        const lx = (i - (perSide - 1) / 2) * (w / perSide);
        const lz = s * (d / 2 + 0.5);
        const p = localToWorld(x, z, ry, lx, lz);
        const st = localToWorld(x, z, ry, lx, s * (d / 2 + 1.25));
        const seatRy = s > 0 ? ry + PI : ry;
        this.seats.push({ id: `s${this.seats.length}`, x: p.x, z: p.z, ry: seatRy, standX: st.x, standZ: st.z, kind: "chair", group: g });
        this.add({ t: "bench", x: p.x, z: p.z, ry: seatRy, w: 0.5, d: 0.5, h: 0.45, v: 0 });
      }
    }
  }
  sofa(x: number, z: number, ry: number, w: number, color = "#3b4a63") {
    this.add({ t: "sofa", x, z, ry, w, d: 1, h: 0.85, c: color });
    const g = this.group++;
    const n = Math.max(1, Math.round(w / 1.1));
    for (let i = 0; i < n; i++) {
      const lx = (i - (n - 1) / 2) * (w / n);
      const p = localToWorld(x, z, ry, lx, 0.05);
      const st = localToWorld(x, z, ry, lx, 1.25);
      this.seats.push({ id: `s${this.seats.length}`, x: p.x, z: p.z, ry, standX: st.x, standZ: st.z, kind: "sofa", group: g });
    }
  }
  /** shelves along a wall. wall: 0 back(-z) 1 front(+z) 2 left(-x) 3 right(+x) */
  wallRow(wall: 0 | 1 | 2 | 3, from: number, to: number, bay: number, h: number, skip: (c: number) => boolean = () => false) {
    const n = Math.floor((to - from) / bay);
    const start = from + ((to - from) - n * bay) / 2 + bay / 2;
    for (let i = 0; i < n; i++) {
      const c = start + i * bay;
      if (skip(i)) continue;
      const depth = 0.55;
      if (wall === 0) this.add({ t: "shelf", x: c, z: -this.hz + depth / 2, ry: 0, w: bay - 0.06, d: depth, h, v: i });
      if (wall === 1) this.add({ t: "shelf", x: c, z: this.hz - depth / 2, ry: PI, w: bay - 0.06, d: depth, h, v: i });
      if (wall === 2) this.add({ t: "shelf", x: -this.hx + depth / 2, z: c, ry: PI / 2, w: bay - 0.06, d: depth, h, v: i });
      if (wall === 3) this.add({ t: "shelf", x: this.hx - depth / 2, z: c, ry: -PI / 2, w: bay - 0.06, d: depth, h, v: i });
    }
  }
  windows(wall: 0 | 1 | 2 | 3, from: number, to: number, bay: number, w: number, h: number, y: number, v = 0) {
    const n = Math.floor((to - from) / bay);
    const start = from + ((to - from) - n * bay) / 2 + bay / 2;
    for (let i = 0; i < n; i++) {
      const c = start + i * bay;
      const pos = wall === 0 ? { x: c, z: -this.hz, ry: 0 } : wall === 1 ? { x: c, z: this.hz, ry: PI } : wall === 2 ? { x: -this.hx, z: c, ry: PI / 2 } : { x: this.hx, z: c, ry: -PI / 2 };
      this.add({ t: "window", ...pos, w, d: 0.2, h, y, v });
    }
  }
}

const cache = new Map<EnvId, Layout>();

export function getLayout(id: EnvId): Layout {
  const hit = cache.get(id);
  if (hit) return hit;
  const l = build(id);
  cache.set(id, l);
  return l;
}

function finish(id: EnvId, b: Builder, height: number, theme: Theme, spawns: Spawn[]): Layout {
  const solid: ItemType[] = ["shelf", "desk", "sofa", "pillar", "pond", "bed", "fireplace", "tree", "board"];
  const colliders = b.items.filter((i) => solid.includes(i.t)).map((i) => colliderOf(i));
  // plants (pots) are small solid obstacles
  for (const i of b.items) if (i.t === "plant") colliders.push({ minX: i.x - 0.3, maxX: i.x + 0.3, minZ: i.z - 0.3, maxZ: i.z + 0.3 });
  return { id, hx: b.hx, hz: b.hz, height, items: b.items, seats: b.seats, colliders, spawns, theme };
}

function build(id: EnvId): Layout {
  switch (id) {
    case "grand_library": {
      const b = new Builder(15, 11);
      b.wallRow(0, -15, 15, 3, 6.2);
      b.wallRow(2, -11, 11, 3.6, 6.2, (i) => i % 2 === 1);
      b.wallRow(3, -11, 11, 3.6, 6.2, (i) => i % 2 === 1);
      b.windows(2, -11, 11, 3.6 * 2, 2.2, 4.6, 1.6);
      b.windows(3, -11, 11, 3.6 * 2, 2.2, 4.6, 1.6);
      b.windows(1, -15, 15, 5, 2.6, 5.2, 1.2, 1);
      for (const px of [-7.5, 7.5]) for (const pz of [-4.5, 4.5]) b.add({ t: "pillar", x: px, z: pz, w: 0.9, d: 0.9, h: 8.4 });
      b.add({ t: "rug", x: 0, z: 0, w: 14, d: 8, h: 0.02, c: "#6b2d3a" });
      for (const dz of [-4, 0, 4]) for (const dx of [-3.4, 3.4]) b.desk(dx, dz, 0, 3.2, 1.2, 2, { lamps: true });
      b.add({ t: "ladder", x: -11.5, z: -9.5, w: 0.7, d: 0.5, h: 4.4 });
      for (const [x, z] of [[-13, 8], [13, 8], [-13, -8.5], [13, -8.5], [0, 9]] as const) b.add({ t: "plant", x, z, w: 0.7, d: 0.7, h: 1.4, v: 1 });
      b.add({ t: "lampstand", x: -11.8, z: 8.4, w: 0.4, d: 0.4, h: 1.9 });
      b.add({ t: "lampstand", x: 11.8, z: 8.4, w: 0.4, d: 0.4, h: 1.9 });
      return finish(id, b, 9, { skyTop: "#f2b27a", skyBottom: "#ffe2b8", fog: "#2a1d14", fogDensity: 0.012, ambient: "#ffe0b8", sun: "#ffc98a", floor: "wood", floorColor: "#6a4528", wall: "#7a5638", trim: "#3d2817", lamp: "#ffcf8a", weather: "dust", ceiling: "vault", baseDaytime: 17 },
        [{ x: -2, z: 9, ry: PI }, { x: 0, z: 9, ry: PI }, { x: 2, z: 9, ry: PI }, { x: -4, z: 9, ry: PI }, { x: 4, z: 9, ry: PI }, { x: 6, z: 9, ry: PI }, { x: -6, z: 9, ry: PI }, { x: 9, z: 9, ry: PI }]);
    }
    case "conservatory": {
      const b = new Builder(13, 10);
      b.add({ t: "pond", x: -5.5, z: -2, w: 6, d: 4.5, h: 0.2 });
      b.add({ t: "rug", x: 5, z: 3, w: 8, d: 6, h: 0.02, c: "#4c6b4f" });
      b.desk(5, 3, 0, 3.2, 1.3, 2, { c: "#b88a5a" });
      b.desk(8.2, -3, PI / 2, 3, 1.2, 2, { c: "#b88a5a" });
      b.desk(-6, 5.5, 0, 2.6, 1.1, 2, { c: "#b88a5a", sides: 1 });
      for (const [x, z, s] of [[-10, -7, 2.4], [10, -8, 2.8], [-11, 3, 2.1], [0, -8, 2.6], [-1.5, 2, 1.6], [11.4, 7, 2.2]] as const) b.add({ t: "tree", x, z, w: 1.0, d: 1.0, h: 3.4 * (s / 2.2), v: Math.round(s * 10) });
      for (let i = 0; i < 14; i++) {
        const a = i * 2.399;
        const x = Math.cos(a) * (3 + (i % 5)) * 1.4, z = Math.sin(a) * (2 + (i % 4)) * 1.5 + 1;
        if (Math.abs(x + 5.5) < 3.7 && Math.abs(z + 2) < 3) continue;
        b.add({ t: "plant", x: Math.max(-12, Math.min(12, x)), z: Math.max(-9, Math.min(9, z)), w: 0.6, d: 0.6, h: 0.9 + (i % 3) * 0.4, v: i });
      }
      b.windows(0, -13, 13, 4.3, 4, 6.4, 0.6, 2);
      return finish(id, b, 8, { skyTop: "#7fc3ee", skyBottom: "#d9f0e6", fog: "#9dbfae", fogDensity: 0.006, ambient: "#e8fff0", sun: "#fff3d6", floor: "stone", floorColor: "#9a9d8e", wall: "#d9e6dc", trim: "#385346", lamp: "#ffe9b0", weather: "fireflies", ceiling: "glass", baseDaytime: 11 },
        [{ x: 0, z: 8, ry: PI }, { x: 2, z: 8, ry: PI }, { x: -2, z: 8, ry: PI }, { x: 4, z: 8, ry: PI }, { x: 6, z: 8, ry: PI }, { x: -4, z: 8, ry: PI }]);
    }
    case "rainy_room": {
      const b = new Builder(7, 5.5);
      b.windows(0, -6, 6, 6, 4.4, 2.3, 0.9, 3);
      b.wallRow(2, -5, 5, 2.2, 3, (i) => i === 2 || i === 3);
      b.add({ t: "rug", x: 1, z: 0.5, w: 5, d: 3.4, c: "#41546b", h: 0.02 });
      b.desk(0, -3.1, 0, 2.8, 1.1, 2, { lamps: true, sides: 1, c: "#7b5a3c" });
      b.sofa(4.6, 2.2, -PI / 2, 2.4, "#4a5d73");
      b.desk(2.2, 0.8, 0, 1.4, 0.9, 1, { sides: 1, c: "#6b4a30" });
      b.add({ t: "plant", x: -5.8, z: -4.4, w: 0.7, d: 0.7, h: 1.5, v: 2 });
      b.add({ t: "plant", x: 5.9, z: -4.5, w: 0.6, d: 0.6, h: 1.0, v: 5 });
      b.add({ t: "lampstand", x: -5.8, z: 3.8, w: 0.4, d: 0.4, h: 1.7 });
      return finish(id, b, 3.8, { skyTop: "#3b4a5c", skyBottom: "#7d8d9f", fog: "#1b2430", fogDensity: 0.03, ambient: "#9fb3c8", sun: "#a8bdd6", floor: "wood", floorColor: "#4d3a2b", wall: "#5a6672", trim: "#2a2f36", lamp: "#ffc98a", weather: "rain", ceiling: "flat", baseDaytime: 15 },
        [{ x: 0, z: 4, ry: PI }, { x: -2, z: 3.8, ry: PI }, { x: 2, z: 4, ry: PI }]);
    }
    case "night_lab": {
      const b = new Builder(9, 7);
      b.wallRow(0, -9, 9, 2.5, 4);
      b.wallRow(3, -7, 7, 2.5, 4, (i) => i === 1 || i === 2);
      b.windows(2, -7, 7, 4.6, 3.2, 2.8, 1.0, 4);
      b.windows(3, -2, 2, 2.5, 2.2, 2.6, 1.2, 4);
      b.add({ t: "rug", x: 0, z: 0.5, w: 8, d: 5, h: 0.02, c: "#27324a" });
      for (const dx of [-3.2, 3.2]) for (const dz of [-1.6, 2.6]) b.desk(dx, dz, 0, 3, 1.2, 2, { lamps: true, c: "#3a3f4b" });
      b.add({ t: "board", x: 0, z: 6.55, ry: PI, w: 5, d: 0.2, h: 2.2, y: 0.9 });
      for (const [x, z] of [[-8, 6], [8, -6], [8, 6]] as const) b.add({ t: "plant", x, z, w: 0.7, d: 0.7, h: 1.2, v: 3 });
      b.add({ t: "lampstand", x: -8.2, z: -5.6, w: 0.4, d: 0.4, h: 1.8 });
      return finish(id, b, 5, { skyTop: "#05070f", skyBottom: "#1a2442", fog: "#060912", fogDensity: 0.02, ambient: "#5b6ea6", sun: "#7a93d6", floor: "carpet", floorColor: "#2a3040", wall: "#1d2433", trim: "#11151f", lamp: "#ffd9a0", weather: "stars", ceiling: "flat", baseDaytime: 1, lockTime: true },
        [{ x: 0, z: 5.5, ry: PI }, { x: -2, z: 5.5, ry: PI }, { x: 2, z: 5.5, ry: PI }, { x: 5, z: 5, ry: PI }]);
    }
    case "group_hall": {
      const b = new Builder(12, 9);
      b.wallRow(0, -12, 12, 3, 4.4);
      b.windows(2, -9, 9, 4.5, 2.6, 3.4, 1.4, 5);
      b.windows(3, -9, 9, 4.5, 2.6, 3.4, 1.4, 5);
      b.add({ t: "board", x: 0, z: -8.55, ry: 0, w: 7, d: 0.2, h: 2.4, y: 1.0 });
      b.add({ t: "rug", x: 0, z: 1, w: 18, d: 10, h: 0.02, c: "#2d3c52" });
      b.desk(-4.5, -0.5, 0, 7, 1.4, 3, { lamps: false, c: "#a2784b" });
      b.desk(4.5, -0.5, 0, 7, 1.4, 3, { lamps: false, c: "#a2784b" });
      b.desk(-4.5, 4.8, 0, 7, 1.4, 3, { c: "#a2784b" });
      b.desk(4.5, 4.8, 0, 7, 1.4, 3, { c: "#a2784b" });
      for (const [x, z] of [[-11, -7.5], [11, -7.5], [-11, 7.5], [11, 7.5]] as const) b.add({ t: "plant", x, z, w: 0.7, d: 0.7, h: 1.5, v: 4 });
      b.add({ t: "lampstand", x: -11.2, z: 1, w: 0.4, d: 0.4, h: 1.9 });
      b.add({ t: "lampstand", x: 11.2, z: 1, w: 0.4, d: 0.4, h: 1.9 });
      return finish(id, b, 7, { skyTop: "#8cc6ee", skyBottom: "#e9f2f7", fog: "#25303f", fogDensity: 0.008, ambient: "#e3ecf7", sun: "#fff1d6", floor: "wood", floorColor: "#8b6a4a", wall: "#8d9aab", trim: "#2f3a4b", lamp: "#ffe2b0", weather: "dust", ceiling: "beams", baseDaytime: 13 },
        [{ x: 0, z: 8, ry: PI }, { x: -3, z: 8, ry: PI }, { x: 3, z: 8, ry: PI }, { x: -6, z: 8, ry: PI }, { x: 6, z: 8, ry: PI }, { x: 9, z: 8, ry: PI }]);
    }
    case "sanctuary": {
      const b = new Builder(6, 5);
      b.windows(0, -5, 5, 5, 3, 2.2, 1.0, 6);
      b.wallRow(2, -4, 3, 1.7, 3.0);
      b.add({ t: "bed", x: 3.9, z: -2.6, ry: 0, w: 2.2, d: 2.8, h: 0.7 });
      b.add({ t: "fireplace", x: 5.55, z: 1.6, ry: -PI / 2, w: 2.2, d: 0.7, h: 2.6 });
      b.add({ t: "rug", x: 0.5, z: 1.5, w: 4, d: 3, c: "#7a4a3a", h: 0.02 });
      b.desk(-1.6, -3.8, 0, 2.4, 1.0, 1, { lamps: true, sides: 1, c: "#7b5a3c" });
      b.sofa(3.2, 2.6, PI, 2.2, "#6b4a5a");
      b.add({ t: "plant", x: -5.2, z: 4.2, w: 0.7, d: 0.7, h: 1.4, v: 6 });
      b.add({ t: "plant", x: 5.2, z: 4.3, w: 0.6, d: 0.6, h: 0.9, v: 7 });
      return finish(id, b, 3.8, { skyTop: "#ffb38a", skyBottom: "#ffe3c4", fog: "#241a18", fogDensity: 0.022, ambient: "#ffd7b0", sun: "#ffbb88", floor: "wood", floorColor: "#5a3d2a", wall: "#8a6a58", trim: "#3a2a22", lamp: "#ffb870", weather: "dust", ceiling: "flat", baseDaytime: 18 },
        [{ x: 0, z: 3.2, ry: PI }, { x: -2, z: 3, ry: PI }]);
    }
  }
}

/* ───────── movement helpers shared by client and server ───────── */
export const PLAYER_RADIUS = 0.32;
export const MAX_SPEED = 6.2; // m/s (run) — server allows margin
export const SIT_REACH = 1.9; // max distance to chair to request sit
export const WALK_SPEED = 3.2;
export const RUN_SPEED = 5.4;

export function pointBlocked(l: Layout, x: number, z: number, r = PLAYER_RADIUS): boolean {
  if (x < -l.hx + 0.5 + r || x > l.hx - 0.5 - r || z < -l.hz + 0.5 + r || z > l.hz - 0.5 - r) return true;
  for (const c of l.colliders) {
    const cx = Math.max(c.minX, Math.min(x, c.maxX));
    const cz = Math.max(c.minZ, Math.min(z, c.maxZ));
    if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return true;
  }
  return false;
}

/** Slide movement: try full move, then axis-separated moves. */
export function resolveMove(l: Layout, px: number, pz: number, nx: number, nz: number) {
  if (!pointBlocked(l, nx, nz)) return { x: nx, z: nz };
  if (!pointBlocked(l, nx, pz)) return { x: nx, z: pz };
  if (!pointBlocked(l, px, nz)) return { x: px, z: nz };
  return { x: px, z: pz };
}

export function dayFactor(hour: number) {
  // 0 at night, 1 at midday, smooth
  const h = ((hour % 24) + 24) % 24;
  const v = Math.sin(((h - 6) / 24) * Math.PI * 2) * 0.5 + 0.5;
  return Math.max(0, Math.min(1, (v - 0.15) / 0.7));
}
