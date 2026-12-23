// Choices a kid can make for their own page. Shared by the page and the Worker,
// which only accepts ids listed here.

export type Background = { id: string; label: string; bg: string; ink: string; muted: string; base: string };
export type Accent = { id: string; label: string; color: string };

export const BACKGROUNDS: Background[] = [
  { id: "cream", label: "Cream", bg: "radial-gradient(circle at 50% 30%, #fff8e3, #f6f3ec 70%)", ink: "#1d2421", muted: "#6b726e", base: "#f8f3e6" },
  { id: "sky", label: "Sky", bg: "linear-gradient(180deg, #d9efff, #f3f9ff)", ink: "#13283b", muted: "#55697a", base: "#e6f4ff" },
  { id: "mint", label: "Mint", bg: "linear-gradient(180deg, #d5f5e6, #f1fbf6)", ink: "#143326", muted: "#4f6c5f", base: "#e3f8ee" },
  { id: "lavender", label: "Lavender", bg: "linear-gradient(180deg, #e9defd, #f8f4ff)", ink: "#2a1d44", muted: "#665a7e", base: "#f0e9fe" },
  { id: "peach", label: "Peach", bg: "linear-gradient(180deg, #ffe0d2, #fff5f0)", ink: "#3d1f14", muted: "#7d5f54", base: "#ffeae0" },
  { id: "sunshine", label: "Sunshine", bg: "linear-gradient(180deg, #fff1a8, #fffbe6)", ink: "#3a3108", muted: "#766c3e", base: "#fff6c8" },
  { id: "ocean", label: "Ocean", bg: "linear-gradient(180deg, #06233a, #0d3f63)", ink: "#ffffff", muted: "#cfe3f3", base: "#0a3150" },
  { id: "night", label: "Night", bg: "linear-gradient(180deg, #141a2e, #2a3354)", ink: "#ffffff", muted: "#b9c0d8", base: "#1f2741" },
  { id: "galaxy", label: "Galaxy", bg: "linear-gradient(160deg, #150a33, #36246e)", ink: "#ffffff", muted: "#dcd6f5", base: "#241850" },
  { id: "sunset", label: "Sunset", bg: "linear-gradient(180deg, #ffe0c2, #ffc9d6)", ink: "#3d1a22", muted: "#7a5560", base: "#ffd5cc" },
];

export const ACCENTS: Accent[] = [
  { id: "green", label: "Green", color: "#178a55" },
  { id: "blue", label: "Blue", color: "#2f7de1" },
  { id: "purple", label: "Purple", color: "#8a4fe0" },
  { id: "pink", label: "Pink", color: "#e0448f" },
  { id: "red", label: "Red", color: "#e2413b" },
  { id: "orange", label: "Orange", color: "#e06a0a" },
  { id: "gold", label: "Gold", color: "#e8b100" },
  { id: "teal", label: "Teal", color: "#0b8a8a" },
  { id: "white", label: "White", color: "#ffffff" },
  { id: "black", label: "Black", color: "#16181d" },
];

export const EMOJIS = ["🦖", "🚀", "⚽", "🏀", "🎮", "🦄", "🐶", "🐱", "🐔", "🦈", "🐉", "🌈", "⭐", "🔥", "💎", "🍕", "🎨", "🎸", "👑"];

export type KidTheme = { bg: string; accent: string; emoji: string | null };

export const DEFAULT_THEME: KidTheme = { bg: "cream", accent: "green", emoji: null };

/** Keep only known ids; anything else falls back to the default. */
export function cleanTheme(raw: unknown): KidTheme {
  const t = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    bg: BACKGROUNDS.some((b) => b.id === t.bg) ? (t.bg as string) : DEFAULT_THEME.bg,
    accent: ACCENTS.some((a) => a.id === t.accent) ? (t.accent as string) : DEFAULT_THEME.accent,
    emoji: typeof t.emoji === "string" && EMOJIS.includes(t.emoji) ? t.emoji : null,
  };
}

export function parseTheme(json: string | null | undefined): KidTheme {
  try {
    return cleanTheme(json ? JSON.parse(json) : null);
  } catch {
    return DEFAULT_THEME;
  }
}

export const backgroundOf = (t: KidTheme) => BACKGROUNDS.find((b) => b.id === t.bg) ?? BACKGROUNDS[0];
export const accentOf = (t: KidTheme) => ACCENTS.find((a) => a.id === t.accent) ?? ACCENTS[0];

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two #rrggbb colors (1–21). */
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** Big numbers stay readable at 3:1; below that we use the background's text color instead. */
export const readable = (accent: Accent, bg: Background) => contrast(accent.color, bg.base) >= 3;
