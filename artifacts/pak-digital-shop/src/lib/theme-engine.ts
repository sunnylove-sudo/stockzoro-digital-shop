export interface StoreThemeConfig {
  presetName: string;
  primaryHex: string;
  accentHex: string;
  backgroundHex: string;
  cardHex: string;
  foregroundHex: string;
}

export interface BotButtonLabelsConfig {
  search: string;
  available: string;
  wallet: string;
  orders: string;
  profile: string;
  support: string;
  buyNow: string;
  backToShop: string;
}

export type BotButtonColorChoice = "auto" | "primary" | "success" | "danger" | "default";

export interface BotButtonColorsConfig {
  search: BotButtonColorChoice;
  available: BotButtonColorChoice;
  products: BotButtonColorChoice;
  wallet: BotButtonColorChoice;
  orders: BotButtonColorChoice;
  profile: BotButtonColorChoice;
  support: BotButtonColorChoice;
  buyNow: BotButtonColorChoice;
  backToShop: BotButtonColorChoice;
}

export interface PaymentMethodOption {
  id: string;
  name: string;
  detail: string;
}

export interface BotStartTemplateConfig {
  topBadge: string;
  greetingPrefix: string;
  showUserInfo: boolean;
  footerNote: string;
  webLoginMessage?: string;
  orderDeliveryMessage?: string;
  websiteOrderReceivedMessage?: string;
}

export interface StoreCustomizationData {
  theme: StoreThemeConfig;
  botButtons: BotButtonLabelsConfig;
  botButtonColors: BotButtonColorsConfig;
  botStartTemplate: BotStartTemplateConfig;
  paymentInstructions: string;
  paymentMethods: PaymentMethodOption[];
}

export const SECRET_ADMIN_SLUG = "ctrl-vault-9x7k2m4q";
export const SECRET_ADMIN_BASE = `/${SECRET_ADMIN_SLUG}`;

export const DEFAULT_BOT_BUTTON_COLORS: BotButtonColorsConfig = {
  search: "primary",
  available: "success",
  products: "auto",
  wallet: "success",
  orders: "primary",
  profile: "default",
  support: "danger",
  buyNow: "success",
  backToShop: "default",
};

export const DEFAULT_BOT_START_TEMPLATE: BotStartTemplateConfig = {
  topBadge: "✦ PREMIUM DIGITAL STORE ✦",
  greetingPrefix: "Welcome to",
  showUserInfo: true,
  footerNote: "⚡ Instant 24/7 Auto-Delivery · 0% Fee USDT BEP20",
  webLoginMessage:
    "✅ <b>Web Store Login Confirmed!</b>\n\n👤 Account: <b>{name}</b>\n🆔 Telegram ID: <code>{telegram_id}</code>\n💰 Wallet: <b>{balance}</b>\n\nYou can return to the website now — you are automatically signed in.",
  orderDeliveryMessage:
    "✅ <b>Order Delivered!</b>\n\n📦 Product: <b>{product}</b> × {quantity}\n🧾 Order ID: <code>{order_code}</code>\n💰 Paid: <b>{amount}</b>\n\n🔐 <b>Your Key / Details:</b>\n<code>{credentials}</code>\n\nThank you for shopping with us, {name}!",
  websiteOrderReceivedMessage:
    "🧾 <b>Website Order Received!</b>\n\n👤 Name: <b>{name}</b>\n📦 Order: <b>{product}</b>\n💰 Amount: <b>{amount}</b>\n🆔 Invoice: <code>{order_code}</code>\n🔗 TxID: <code>{tx_hash}</code>\n\nYour payment is being verified — your delivery will arrive right here in Telegram once approved!",
};

export const ADMIN_AUTH_QUERY_KEY = ["admin-auth-status"] as const;

export async function fetchAdminAuthStatus(): Promise<{
  authenticated: boolean;
  portalSlug?: string;
}> {
  const res = await fetch("/api/admin-auth/status", { credentials: "include" });
  if (!res.ok) return { authenticated: false };
  return (await res.json()) as { authenticated: boolean; portalSlug?: string };
}

export async function loginAdmin(password: string): Promise<{ authenticated: boolean; portalSlug?: string }> {
  const res = await fetch("/api/admin-auth/login", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || "Invalid password");
  }
  return (await res.json()) as { authenticated: boolean; portalSlug?: string };
}

export async function logoutAdmin(): Promise<void> {
  await fetch("/api/admin-auth/logout", { method: "POST", credentials: "include" });
}

export async function changeAdminPassword(currentPassword: string, newPassword: string): Promise<void> {
  const res = await fetch("/api/admin-auth/change-password", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || "Could not update password");
  }
}

export const DEFAULT_THEME_CONFIG: StoreThemeConfig = {
  presetName: "Obsidian Emerald",
  primaryHex: "#38b288",
  accentHex: "#d4b06a",
  backgroundHex: "#090a0c",
  cardHex: "#101216",
  foregroundHex: "#f7f5f0",
};

export const DEFAULT_BOT_BUTTON_LABELS: BotButtonLabelsConfig = {
  search: "🔍 Search for product",
  available: "📦 Available",
  wallet: "💳 Wallet & Deposit",
  orders: "🧾 My Orders",
  profile: "👤 My Profile",
  support: "💬 Support",
  buyNow: "⚡ Buy Now",
  backToShop: "⬅️ Back to Products",
};

export const THEME_PRESETS: StoreThemeConfig[] = [
  DEFAULT_THEME_CONFIG,
  {
    presetName: "Royal Gold Noir",
    primaryHex: "#e5b84b",
    accentHex: "#38b288",
    backgroundHex: "#08080a",
    cardHex: "#121216",
    foregroundHex: "#faf7f0",
  },
  {
    presetName: "Cyber Cyan",
    primaryHex: "#22d3ee",
    accentHex: "#818cf8",
    backgroundHex: "#060a10",
    cardHex: "#0d1420",
    foregroundHex: "#f1f5f9",
  },
  {
    presetName: "Violet Pulse",
    primaryHex: "#a855f7",
    accentHex: "#f472b6",
    backgroundHex: "#09070f",
    cardHex: "#130f1e",
    foregroundHex: "#f8f7fc",
  },
  {
    presetName: "Crimson Carbon",
    primaryHex: "#f43f5e",
    accentHex: "#f59e0b",
    backgroundHex: "#0a0709",
    cardHex: "#151013",
    foregroundHex: "#faf5f6",
  },
  {
    presetName: "Clean Daylight",
    primaryHex: "#0f766e",
    accentHex: "#d97706",
    backgroundHex: "#f8fafc",
    cardHex: "#ffffff",
    foregroundHex: "#0f172a",
  },
];

const THEME_STORAGE_KEY = "pds_custom_theme_v1";
export const CUSTOMIZATION_QUERY_KEY = ["system-customization"] as const;

function parseHex(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }
  return {
    h: Math.round(h),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

export function hexToHslCss(hex: string, fallback: string): string {
  const rgb = parseHex(hex);
  if (!rgb) return fallback;
  const { h, s, l } = rgbToHsl(rgb.r, rgb.g, rgb.b);
  return `${h} ${s}% ${l}%`;
}

function isLightHex(hex: string): boolean {
  const rgb = parseHex(hex);
  if (!rgb) return false;
  const luminance = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
  return luminance > 0.6;
}

export function applyStoreTheme(theme: StoreThemeConfig) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const primary = hexToHslCss(theme.primaryHex, "158 52% 46%");
  const accent = hexToHslCss(theme.accentHex, "42 52% 64%");
  const bg = hexToHslCss(theme.backgroundHex, "228 10% 4%");
  const card = hexToHslCss(theme.cardHex, "228 9% 7%");
  const fg = hexToHslCss(theme.foregroundHex, "40 20% 96%");

  const bgLight = isLightHex(theme.backgroundHex);
  const primaryFg = isLightHex(theme.primaryHex) ? "228 12% 6%" : "0 0% 98%";
  const accentFg = isLightHex(theme.accentHex) ? "228 12% 6%" : "0 0% 98%";

  const bgRgb = parseHex(theme.backgroundHex);
  const bgHsl = bgRgb ? rgbToHsl(bgRgb.r, bgRgb.g, bgRgb.b) : { h: 228, s: 10, l: 4 };
  const borderL = bgLight ? Math.max(82, bgHsl.l - 10) : Math.min(24, bgHsl.l + 10);
  const secondaryL = bgLight ? Math.max(88, bgHsl.l - 5) : Math.min(18, bgHsl.l + 7);
  const sidebarL = bgLight ? Math.max(92, bgHsl.l - 2) : Math.max(2, bgHsl.l - 1);
  const mutedFg = bgLight ? "220 12% 42%" : "228 6% 66%";

  root.style.colorScheme = bgLight ? "light" : "dark";
  root.style.setProperty("--primary", primary);
  root.style.setProperty("--primary-foreground", primaryFg);
  root.style.setProperty("--ring", primary);
  root.style.setProperty("--chart-1", primary);
  root.style.setProperty("--accent", accent);
  root.style.setProperty("--accent-foreground", accentFg);
  root.style.setProperty("--sidebar-primary", accent);
  root.style.setProperty("--sidebar-ring", accent);
  root.style.setProperty("--chart-2", accent);
  root.style.setProperty("--background", bg);
  root.style.setProperty("--foreground", fg);
  root.style.setProperty("--card", card);
  root.style.setProperty("--card-foreground", fg);
  root.style.setProperty("--popover", card);
  root.style.setProperty("--popover-foreground", fg);
  root.style.setProperty("--border", `${bgHsl.h} ${Math.min(bgHsl.s, 18)}% ${borderL}%`);
  root.style.setProperty("--card-border", `${bgHsl.h} ${Math.min(bgHsl.s, 18)}% ${borderL}%`);
  root.style.setProperty("--input", `${bgHsl.h} ${Math.min(bgHsl.s, 18)}% ${bgLight ? borderL - 4 : borderL + 6}%`);
  root.style.setProperty("--secondary", `${bgHsl.h} ${Math.min(bgHsl.s, 16)}% ${secondaryL}%`);
  root.style.setProperty("--secondary-foreground", fg);
  root.style.setProperty("--muted", `${bgHsl.h} ${Math.min(bgHsl.s, 16)}% ${secondaryL}%`);
  root.style.setProperty("--muted-foreground", mutedFg);
  root.style.setProperty("--sidebar", `${bgHsl.h} ${Math.min(bgHsl.s, 18)}% ${sidebarL}%`);
  root.style.setProperty("--sidebar-foreground", mutedFg);
  root.style.setProperty("--sidebar-accent", `${bgHsl.h} ${Math.min(bgHsl.s, 16)}% ${secondaryL}%`);
  root.style.setProperty("--sidebar-accent-foreground", fg);

  try {
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(theme));
  } catch {
    // ignore storage quota errors
  }
}

export function loadCachedTheme(): StoreThemeConfig | null {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StoreThemeConfig;
  } catch {
    return null;
  }
}

export async function fetchStoreCustomization(): Promise<StoreCustomizationData> {
  const res = await fetch("/api/system/customization", { credentials: "include" });
  if (!res.ok) {
    return {
      theme: DEFAULT_THEME_CONFIG,
      botButtons: DEFAULT_BOT_BUTTON_LABELS,
      botButtonColors: DEFAULT_BOT_BUTTON_COLORS,
      botStartTemplate: DEFAULT_BOT_START_TEMPLATE,
      paymentInstructions: "",
      paymentMethods: [],
    };
  }
  const data = (await res.json()) as Partial<StoreCustomizationData>;
  return {
    theme: data.theme ?? DEFAULT_THEME_CONFIG,
    botButtons: data.botButtons ?? DEFAULT_BOT_BUTTON_LABELS,
    botButtonColors: data.botButtonColors ?? DEFAULT_BOT_BUTTON_COLORS,
    botStartTemplate: data.botStartTemplate ?? DEFAULT_BOT_START_TEMPLATE,
    paymentInstructions: data.paymentInstructions ?? "",
    paymentMethods: Array.isArray(data.paymentMethods) ? data.paymentMethods : [],
  };
}

export async function saveStoreCustomization(
  patch: Partial<StoreCustomizationData>,
): Promise<StoreCustomizationData> {
  const res = await fetch("/api/system/customization", {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error("Failed to save customization");
  return (await res.json()) as StoreCustomizationData;
}
