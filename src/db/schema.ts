import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const uid = (name = "user_id") => uuid(name).notNull().references(() => users.id, { onDelete: "cascade" });

/* ───────── Identity ───────── */
export const users = pgTable(
  "users",
  {
    id: id(),
    username: varchar("username", { length: 24 }).notNull(),
    displayName: varchar("display_name", { length: 40 }).notNull(),
    passwordHash: text("password_hash").notNull(),
    role: varchar("role", { length: 10 }).notNull().default("user"),
    xp: integer("xp").notNull().default(0),
    coins: integer("coins").notNull().default(0),
    streak: integer("streak").notNull().default(0),
    bestStreak: integer("best_streak").notNull().default(0),
    lastStreakDay: varchar("last_streak_day", { length: 10 }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("users_username_uq").on(sql`lower(${t.username})`),
    check("users_coins_nonneg", sql`${t.coins} >= 0`),
    check("users_xp_nonneg", sql`${t.xp} >= 0`),
  ],
);

export const authSessions = pgTable(
  "auth_sessions",
  {
    id: id(),
    userId: uid(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    userAgent: varchar("user_agent", { length: 200 }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("auth_sessions_token_uq").on(t.tokenHash), index("auth_sessions_user_idx").on(t.userId)],
);

export const profiles = pgTable("profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  bio: varchar("bio", { length: 200 }).notNull().default(""),
  isPrivate: boolean("is_private").notNull().default(false),
  showOnline: boolean("show_online").notNull().default(true),
  allowFriendRequests: boolean("allow_friend_requests").notNull().default(true),
});

export const preferences = pgTable("preferences", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  data: jsonb("data").notNull().default({}),
});

export const avatars = pgTable("avatars", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  config: jsonb("config").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ───────── Social ───────── */
export const friendships = pgTable(
  "friendships",
  {
    id: id(),
    requesterId: uid("requester_id"),
    addresseeId: uid("addressee_id"),
    status: varchar("status", { length: 10 }).notNull().default("pending"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("friendships_pair_uq").on(sql`least(${t.requesterId}, ${t.addresseeId})`, sql`greatest(${t.requesterId}, ${t.addresseeId})`),
    index("friendships_addressee_idx").on(t.addresseeId),
    check("friendships_not_self", sql`${t.requesterId} <> ${t.addresseeId}`),
  ],
);

export const blocks = pgTable(
  "blocks",
  {
    blockerId: uid("blocker_id"),
    blockedId: uid("blocked_id"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.blockerId, t.blockedId] })],
);

export const parties = pgTable("parties", {
  id: id(),
  name: varchar("name", { length: 40 }).notNull(),
  leaderId: uid("leader_id"),
  roomId: uuid("room_id"),
  createdAt: createdAt(),
});

export const partyMembers = pgTable(
  "party_members",
  {
    partyId: uuid("party_id").notNull().references(() => parties.id, { onDelete: "cascade" }),
    userId: uid(),
    joinedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.partyId, t.userId] }), index("party_members_user_idx").on(t.userId)],
);

export const invitations = pgTable(
  "invitations",
  {
    id: id(),
    kind: varchar("kind", { length: 8 }).notNull(), // room | party
    targetId: uuid("target_id").notNull(),
    fromUserId: uid("from_user_id"),
    toUserId: uid("to_user_id"),
    status: varchar("status", { length: 10 }).notNull().default("pending"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("invitations_uq").on(t.kind, t.targetId, t.toUserId),
    index("invitations_to_idx").on(t.toUserId, t.status),
  ],
);

/* ───────── Rooms ───────── */
export const rooms = pgTable(
  "rooms",
  {
    id: id(),
    name: varchar("name", { length: 48 }).notNull(),
    ownerId: uid("owner_id"),
    environment: varchar("environment", { length: 24 }).notNull(),
    visibility: varchar("visibility", { length: 8 }).notNull().default("public"),
    maxMembers: integer("max_members").notNull().default(12),
    code: varchar("code", { length: 8 }).notNull(),
    isPersonal: boolean("is_personal").notNull().default(false),
    timer: jsonb("timer").notNull().default({ status: "idle", durationSec: 1500, startedAtMs: 0, elapsedBeforeMs: 0 }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("rooms_code_uq").on(t.code), index("rooms_visibility_idx").on(t.visibility, t.closedAt)],
);

export const roomMembers = pgTable(
  "room_members",
  {
    roomId: uuid("room_id").notNull().references(() => rooms.id, { onDelete: "cascade" }),
    userId: uid(),
    role: varchar("role", { length: 10 }).notNull().default("member"), // owner | moderator | member
    status: varchar("status", { length: 8 }).notNull().default("active"), // active | banned
    mutedUntil: timestamp("muted_until", { withTimezone: true }),
    joinedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.userId] }), index("room_members_user_idx").on(t.userId)],
);

export const roomSeats = pgTable(
  "room_seats",
  {
    roomId: uuid("room_id").notNull().references(() => rooms.id, { onDelete: "cascade" }),
    seatId: varchar("seat_id", { length: 24 }).notNull(),
    userId: uid(),
    takenAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.seatId] }), uniqueIndex("room_seats_user_uq").on(t.roomId, t.userId)],
);

export const messages = pgTable(
  "messages",
  {
    id: id(),
    roomId: uuid("room_id").notNull().references(() => rooms.id, { onDelete: "cascade" }),
    userId: uid(),
    body: varchar("body", { length: 500 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("messages_room_idx").on(t.roomId, t.createdAt)],
);

export const reports = pgTable(
  "reports",
  {
    id: id(),
    reporterId: uid("reporter_id"),
    targetUserId: uid("target_user_id"),
    roomId: uuid("room_id"),
    reason: varchar("reason", { length: 300 }).notNull(),
    status: varchar("status", { length: 10 }).notNull().default("open"),
    resolution: varchar("resolution", { length: 300 }),
    createdAt: createdAt(),
  },
  (t) => [index("reports_status_idx").on(t.status)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    userId: uuid("user_id"),
    action: varchar("action", { length: 48 }).notNull(),
    detail: jsonb("detail"),
    ip: varchar("ip", { length: 64 }),
    createdAt: createdAt(),
  },
  (t) => [index("audit_user_idx").on(t.userId, t.createdAt)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uid(),
    kind: varchar("kind", { length: 20 }).notNull(),
    title: varchar("title", { length: 120 }).notNull(),
    body: varchar("body", { length: 300 }).notNull().default(""),
    link: varchar("link", { length: 120 }),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)],
);

/* ───────── Learning ───────── */
export const subjects = pgTable(
  "subjects",
  {
    id: id(),
    userId: uid(),
    name: varchar("name", { length: 60 }).notNull(),
    color: varchar("color", { length: 9 }).notNull().default("#7CC7EE"),
    archived: boolean("archived").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("subjects_user_name_uq").on(t.userId, sql`lower(${t.name})`)],
);

export const topics = pgTable(
  "topics",
  {
    id: id(),
    userId: uid(),
    subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 80 }).notNull(),
    difficult: boolean("difficult").notNull().default(false),
    needsReview: boolean("needs_review").notNull().default(false),
    understanding: integer("understanding").notNull().default(0), // 0-5 self rating
    createdAt: createdAt(),
  },
  (t) => [index("topics_subject_idx").on(t.subjectId), uniqueIndex("topics_subject_name_uq").on(t.subjectId, sql`lower(${t.name})`)],
);

export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    userId: uid(),
    subjectId: uuid("subject_id").references(() => subjects.id, { onDelete: "set null" }),
    topicId: uuid("topic_id").references(() => topics.id, { onDelete: "set null" }),
    title: varchar("title", { length: 120 }).notNull(),
    done: boolean("done").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("tasks_user_idx").on(t.userId, t.done)],
);

export const goals = pgTable(
  "goals",
  {
    id: id(),
    userId: uid(),
    title: varchar("title", { length: 100 }).notNull(),
    kind: varchar("kind", { length: 10 }).notNull(), // daily | weekly | long_term
    metric: varchar("metric", { length: 14 }).notNull(), // focus_minutes | sessions | reviews | manual
    target: integer("target").notNull(),
    subjectId: uuid("subject_id").references(() => subjects.id, { onDelete: "set null" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("goals_user_idx").on(t.userId, t.endsAt), check("goals_target_pos", sql`${t.target} > 0`)],
);

export const planItems = pgTable(
  "plan_items",
  {
    id: id(),
    userId: uid(),
    weekday: integer("weekday").notNull(), // 0 = Saturday … 6 = Friday (Persian week)
    subjectId: uuid("subject_id").references(() => subjects.id, { onDelete: "set null" }),
    minutes: integer("minutes").notNull(),
    note: varchar("note", { length: 120 }).notNull().default(""),
  },
  (t) => [index("plan_user_idx").on(t.userId), check("plan_weekday", sql`${t.weekday} between 0 and 6`)],
);

export const notes = pgTable(
  "notes",
  {
    id: id(),
    userId: uid(),
    subjectId: uuid("subject_id").references(() => subjects.id, { onDelete: "set null" }),
    topicId: uuid("topic_id").references(() => topics.id, { onDelete: "set null" }),
    kind: varchar("kind", { length: 12 }).notNull().default("note"), // note | explanation
    title: varchar("title", { length: 100 }).notNull(),
    body: text("body").notNull().default(""),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notes_user_idx").on(t.userId, t.updatedAt)],
);

export const flashcards = pgTable(
  "flashcards",
  {
    id: id(),
    userId: uid(),
    subjectId: uuid("subject_id").references(() => subjects.id, { onDelete: "set null" }),
    topicId: uuid("topic_id").references(() => topics.id, { onDelete: "set null" }),
    front: varchar("front", { length: 500 }).notNull(),
    back: varchar("back", { length: 1000 }).notNull(),
    ease: real("ease").notNull().default(2.5),
    intervalDays: real("interval_days").notNull().default(0),
    reps: integer("reps").notNull().default(0),
    lapses: integer("lapses").notNull().default(0),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull().defaultNow(),
    difficult: boolean("difficult").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("flashcards_due_idx").on(t.userId, t.dueAt)],
);

export const reviews = pgTable(
  "reviews",
  {
    id: id(),
    userId: uid(),
    cardId: uuid("card_id").notNull().references(() => flashcards.id, { onDelete: "cascade" }),
    rating: integer("rating").notNull(), // 1 again, 2 hard, 3 good, 4 easy
    selfExplanation: varchar("self_explanation", { length: 600 }),
    intervalAfterDays: real("interval_after_days").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("reviews_user_idx").on(t.userId, t.createdAt), check("reviews_rating", sql`${t.rating} between 1 and 4`)],
);

/* ───────── Focus ───────── */
export const studySessions = pgTable(
  "study_sessions",
  {
    id: id(),
    userId: uid(),
    kind: varchar("kind", { length: 6 }).notNull().default("focus"), // focus | break
    mode: varchar("mode", { length: 10 }).notNull(), // pomodoro | stopwatch | countdown | custom
    status: varchar("status", { length: 10 }).notNull(), // running | paused | completed | stopped
    plannedSeconds: integer("planned_seconds"), // null for stopwatch
    accumulatedMs: integer("accumulated_ms").notNull().default(0),
    lastResumedAt: timestamp("last_resumed_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    focusSeconds: integer("focus_seconds").notNull().default(0), // final measured value, set at finish
    intention: varchar("intention", { length: 160 }).notNull().default(""),
    subjectId: uuid("subject_id").references(() => subjects.id, { onDelete: "set null" }),
    topicId: uuid("topic_id").references(() => topics.id, { onDelete: "set null" }),
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
    roomId: uuid("room_id"),
    xpAwarded: integer("xp_awarded").notNull().default(0),
    coinsAwarded: integer("coins_awarded").notNull().default(0),
  },
  (t) => [
    index("sessions_user_idx").on(t.userId, t.startedAt),
    uniqueIndex("sessions_one_active_uq").on(t.userId).where(sql`${t.status} in ('running','paused')`),
  ],
);

export const timerPresets = pgTable("timer_presets", {
  id: id(),
  userId: uid(),
  name: varchar("name", { length: 40 }).notNull(),
  mode: varchar("mode", { length: 10 }).notNull(),
  focusMinutes: integer("focus_minutes").notNull(),
  breakMinutes: integer("break_minutes").notNull().default(5),
  longBreakMinutes: integer("long_break_minutes").notNull().default(15),
});

/* ───────── Economy ───────── */
export const transactions = pgTable(
  "transactions",
  {
    id: id(),
    userId: uid(),
    kind: varchar("kind", { length: 16 }).notNull(), // focus | review | goal | achievement | purchase
    refId: varchar("ref_id", { length: 80 }).notNull(),
    coins: integer("coins").notNull().default(0),
    xp: integer("xp").notNull().default(0),
    note: varchar("note", { length: 120 }).notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("transactions_idem_uq").on(t.userId, t.kind, t.refId), index("transactions_user_idx").on(t.userId, t.createdAt)],
);

export const userAchievements = pgTable(
  "user_achievements",
  {
    userId: uid(),
    key: varchar("key", { length: 32 }).notNull(),
    unlockedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] })],
);

export const inventory = pgTable(
  "inventory",
  {
    userId: uid(),
    itemKey: varchar("item_key", { length: 32 }).notNull(),
    acquiredAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.itemKey] })],
);

export const audioPresets = pgTable(
  "audio_presets",
  {
    id: id(),
    userId: uid(),
    name: varchar("name", { length: 40 }).notNull(),
    mix: jsonb("mix").notNull(),
  },
  (t) => [index("audio_presets_user_idx").on(t.userId)],
);
