/** Shared catalogs: avatar items, achievements, levels, reward rules. */
export type Slot = "hair" | "top" | "bottom" | "accessory";

export interface AvatarConfig {
  skin: string;
  hair: string;
  hairColor: string;
  top: string;
  topColor: string;
  bottom: string;
  bottomColor: string;
  accessory: string;
  accentColor: string;
}

export const DEFAULT_AVATAR: AvatarConfig = {
  skin: "#e0b08a",
  hair: "short",
  hairColor: "#2b1e18",
  top: "tee",
  topColor: "#7CC7EE",
  bottom: "jeans",
  bottomColor: "#2c3a55",
  accessory: "none",
  accentColor: "#DFC184",
};

export interface CatalogItem {
  key: string;
  slot: Slot;
  name: string;
  price: number;
  unlockLevel: number;
}

export const CATALOG: CatalogItem[] = [
  { key: "hair:short", slot: "hair", name: "کوتاه", price: 0, unlockLevel: 1 },
  { key: "hair:long", slot: "hair", name: "بلند", price: 0, unlockLevel: 1 },
  { key: "hair:bald", slot: "hair", name: "بدون مو", price: 0, unlockLevel: 1 },
  { key: "hair:bun", slot: "hair", name: "پیچ‌خورده (باکلی)", price: 40, unlockLevel: 1 },
  { key: "hair:curly", slot: "hair", name: "فِر", price: 60, unlockLevel: 2 },
  { key: "hair:ponytail", slot: "hair", name: "دم‌اسبی", price: 60, unlockLevel: 2 },
  { key: "top:tee", slot: "top", name: "تی‌شرت", price: 0, unlockLevel: 1 },
  { key: "top:shirt", slot: "top", name: "پیراهن", price: 60, unlockLevel: 1 },
  { key: "top:hoodie", slot: "top", name: "هودی", price: 80, unlockLevel: 2 },
  { key: "top:sweater", slot: "top", name: "پلیور", price: 120, unlockLevel: 3 },
  { key: "top:jacket", slot: "top", name: "کاپشن", price: 200, unlockLevel: 5 },
  { key: "bottom:jeans", slot: "bottom", name: "شلوار جین", price: 0, unlockLevel: 1 },
  { key: "bottom:trousers", slot: "bottom", name: "شلوار پارچه‌ای", price: 0, unlockLevel: 1 },
  { key: "bottom:shorts", slot: "bottom", name: "شلوارک", price: 40, unlockLevel: 1 },
  { key: "bottom:skirt", slot: "bottom", name: "دامن", price: 60, unlockLevel: 2 },
  { key: "accessory:none", slot: "accessory", name: "بدون اکسسوری", price: 0, unlockLevel: 1 },
  { key: "accessory:glasses", slot: "accessory", name: "عینک مطالعه", price: 50, unlockLevel: 1 },
  { key: "accessory:headphones", slot: "accessory", name: "هدفون", price: 150, unlockLevel: 3 },
  { key: "accessory:hat", slot: "accessory", name: "کلاه", price: 100, unlockLevel: 2 },
  { key: "accessory:scarf", slot: "accessory", name: "شال‌گردن", price: 90, unlockLevel: 2 },
  { key: "accessory:backpack", slot: "accessory", name: "کوله‌پشتی", price: 130, unlockLevel: 4 },
];
export const FREE_ITEM_KEYS = CATALOG.filter((i) => i.price === 0).map((i) => i.key);
export const SKIN_COLORS = ["#f3cfb3", "#e0b08a", "#c68c63", "#a06a45", "#7a4a2f", "#563421"];
export const HAIR_COLORS = ["#16110e", "#2b1e18", "#5a3a22", "#9a6a3a", "#c9a24a", "#b8493a", "#7a7f8a", "#6b4ab8"];
export const CLOTH_COLORS = ["#7CC7EE", "#A99BE8", "#DFC184", "#8AC8AC", "#E9959E", "#e6edf7", "#2c3a55", "#1a2233", "#5a6b86", "#8a4b3a"];

export function itemKeysOf(a: AvatarConfig) {
  return [`hair:${a.hair}`, `top:${a.top}`, `bottom:${a.bottom}`, `accessory:${a.accessory}`];
}

/* ───────── levels / rewards ───────── */
export const levelFromXp = (xp: number) => Math.floor(Math.sqrt(Math.max(0, xp) / 60)) + 1;
export const xpForLevel = (level: number) => 60 * (level - 1) ** 2;

export const REWARD_RULES = {
  minRewardSeconds: 5 * 60, // sessions shorter than this earn nothing
  maxRewardSecondsPerSession: 4 * 3600, // single-session credit cap
  xpPerMinute: 1,
  coinsPerFiveMinutes: 1,
  dailyFocusXpCap: 480,
  dailyFocusCoinCap: 90,
  streakMinSeconds: 10 * 60, // daily focus needed to extend a streak
  reviewXp: 1,
  dailyReviewXpCap: 50,
  goalCoins: 15,
  goalXp: 20,
} as const;

export interface AchievementDef {
  key: string;
  title: string;
  desc: string;
  coins: number;
  xp: number;
}
export const ACHIEVEMENTS: AchievementDef[] = [
  { key: "first_session", title: "نخستین گام", desc: "اولین جلسه مطالعه معتبر خود را کامل کنید.", coins: 10, xp: 20 },
  { key: "sessions_10", title: "ده جلسه", desc: "۱۰ جلسه مطالعه معتبر کامل کنید.", coins: 25, xp: 50 },
  { key: "sessions_50", title: "پنجاه جلسه", desc: "۵۰ جلسه مطالعه معتبر کامل کنید.", coins: 80, xp: 150 },
  { key: "focus_10h", title: "ده ساعت تمرکز", desc: "در مجموع ۱۰ ساعت تمرکز واقعی ثبت کنید.", coins: 40, xp: 100 },
  { key: "focus_50h", title: "پنجاه ساعت تمرکز", desc: "در مجموع ۵۰ ساعت تمرکز واقعی ثبت کنید.", coins: 150, xp: 300 },
  { key: "streak_3", title: "سه روز پیوسته", desc: "سه روز پشت‌سرهم مطالعه کنید.", coins: 15, xp: 30 },
  { key: "streak_7", title: "یک هفته پیوسته", desc: "هفت روز پشت‌سرهم مطالعه کنید.", coins: 40, xp: 80 },
  { key: "streak_30", title: "یک ماه پیوسته", desc: "سی روز پشت‌سرهم مطالعه کنید.", coins: 200, xp: 400 },
  { key: "reviews_50", title: "حافظه فعال", desc: "۵۰ مرور فلش‌کارت انجام دهید.", coins: 25, xp: 50 },
  { key: "reviews_500", title: "استاد مرور", desc: "۵۰۰ مرور فلش‌کارت انجام دهید.", coins: 120, xp: 250 },
  { key: "goal_first", title: "هدف‌گذار", desc: "اولین هدف خود را کامل کنید.", coins: 10, xp: 20 },
  { key: "friend_first", title: "هم‌درس", desc: "اولین دوست خود را اضافه کنید.", coins: 10, xp: 20 },
  { key: "level_5", title: "سطح ۵", desc: "به سطح ۵ برسید.", coins: 50, xp: 0 },
  { key: "group_session", title: "مطالعه گروهی", desc: "یک جلسه تمرکز را در یک اتاق مطالعه کامل کنید.", coins: 20, xp: 40 },
];

/** Persian week: 0 = Saturday … 6 = Friday */
export const WEEKDAYS_FA = ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه"];
export const WEEKDAYS_SHORT = ["شن", "یک", "دو", "سه", "چه", "پن", "جم"];

export interface AudioMix {
  ambience: string; // rain | wind | library | fireplace | ocean | white | pink | brown | none
  ambienceVolume: number;
  music: string; // instrumental | none
  musicVolume: number;
}
export const AMBIENCES = [
  { key: "rain", name: "باران" },
  { key: "wind", name: "باد" },
  { key: "library", name: "فضای کتابخانه" },
  { key: "fireplace", name: "شومینه" },
  { key: "ocean", name: "اقیانوس" },
  { key: "white", name: "نویز سفید" },
  { key: "pink", name: "نویز صورتی" },
  { key: "brown", name: "نویز قهوه‌ای" },
  { key: "none", name: "سکوت کامل" },
] as const;

export interface UserPrefs {
  quality: "auto" | "low" | "medium" | "high";
  timeOfDay: number | null; // null = environment default
  lightIntensity: number; // 0.4 – 1.6
  effects: number; // 0 – 1
  ambientAnimation: boolean;
  cameraSensitivity: number; // 0.4 – 2
  invertY: boolean;
  srs: { startEase: number; easyBonus: number; hardFactor: number; maxIntervalDays: number; firstIntervals: [number, number] };
  pomodoro: { focus: number; short: number; long: number; cycles: number };
  lastMix: AudioMix;
}
export const DEFAULT_PREFS: UserPrefs = {
  quality: "auto",
  timeOfDay: null,
  lightIntensity: 1,
  effects: 0.7,
  ambientAnimation: true,
  cameraSensitivity: 1,
  invertY: false,
  srs: { startEase: 2.5, easyBonus: 1.3, hardFactor: 1.2, maxIntervalDays: 365, firstIntervals: [1, 3] },
  pomodoro: { focus: 25, short: 5, long: 15, cycles: 4 },
  lastMix: { ambience: "none", ambienceVolume: 0.5, music: "none", musicVolume: 0.35 },
};
