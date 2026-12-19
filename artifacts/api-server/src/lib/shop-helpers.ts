import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  db,
  pool,
  accountsTable,
  activityLogsTable,
  inventoryTable,
  ordersTable,
  productsTable,
  systemSettingsTable,
  walletTransactionsTable,
} from "@workspace/db";
import { logger } from "./logger";

export interface StoreThemeConfig {
  presetName: string;
  primaryHex: string;
  accentHex: string;
  backgroundHex: string;
  cardHex: string;
  foregroundHex: string;
}

export const DEFAULT_THEME_CONFIG: StoreThemeConfig = {
  presetName: "Obsidian Emerald",
  primaryHex: "#38b288",
  accentHex: "#d4b06a",
  backgroundHex: "#090a0c",
  cardHex: "#101216",
  foregroundHex: "#f7f5f0",
};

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

export function parseThemeConfig(raw: string | null | undefined): StoreThemeConfig {
  if (!raw) return { ...DEFAULT_THEME_CONFIG };
  try {
    const parsed = JSON.parse(raw) as Partial<StoreThemeConfig>;
    return {
      presetName: parsed.presetName || DEFAULT_THEME_CONFIG.presetName,
      primaryHex: parsed.primaryHex || DEFAULT_THEME_CONFIG.primaryHex,
      accentHex: parsed.accentHex || DEFAULT_THEME_CONFIG.accentHex,
      backgroundHex: parsed.backgroundHex || DEFAULT_THEME_CONFIG.backgroundHex,
      cardHex: parsed.cardHex || DEFAULT_THEME_CONFIG.cardHex,
      foregroundHex: parsed.foregroundHex || DEFAULT_THEME_CONFIG.foregroundHex,
    };
  } catch {
    return { ...DEFAULT_THEME_CONFIG };
  }
}

export function parseBotButtonLabels(
  raw: string | null | undefined,
): BotButtonLabelsConfig {
  if (!raw) return { ...DEFAULT_BOT_BUTTON_LABELS };
  try {
    const parsed = JSON.parse(raw) as Partial<BotButtonLabelsConfig>;
    return {
      search: parsed.search?.trim() || DEFAULT_BOT_BUTTON_LABELS.search,
      available: parsed.available?.trim() || DEFAULT_BOT_BUTTON_LABELS.available,
      wallet: parsed.wallet?.trim() || DEFAULT_BOT_BUTTON_LABELS.wallet,
      orders: parsed.orders?.trim() || DEFAULT_BOT_BUTTON_LABELS.orders,
      profile: parsed.profile?.trim() || DEFAULT_BOT_BUTTON_LABELS.profile,
      support: parsed.support?.trim() || DEFAULT_BOT_BUTTON_LABELS.support,
      buyNow: parsed.buyNow?.trim() || DEFAULT_BOT_BUTTON_LABELS.buyNow,
      backToShop: parsed.backToShop?.trim() || DEFAULT_BOT_BUTTON_LABELS.backToShop,
    };
  } catch {
    return { ...DEFAULT_BOT_BUTTON_LABELS };
  }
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
  paymentMethods?: PaymentMethodOption[];
}

export const DEFAULT_WEB_LOGIN_MESSAGE =
  "✅ <b>Web Store Login Confirmed!</b>\n\n👤 Account: <b>{name}</b>\n🆔 Telegram ID: <code>{telegram_id}</code>\n💰 Wallet: <b>{balance}</b>\n\nYou can return to the website now — you are automatically signed in.";

export const DEFAULT_ORDER_DELIVERY_MESSAGE =
  "✅ <b>Order Delivered!</b>\n\n📦 Product: <b>{product}</b> × {quantity}\n🧾 Order ID: <code>{order_code}</code>\n💰 Paid: <b>{amount}</b>\n\n🔐 <b>Your Key / Details:</b>\n<code>{credentials}</code>\n\nThank you for shopping with us, {name}!";

export const DEFAULT_WEBSITE_ORDER_RECEIVED_MESSAGE =
  "🧾 <b>Website Order Received!</b>\n\n👤 Name: <b>{name}</b>\n📦 Order: <b>{product}</b>\n💰 Amount: <b>{amount}</b>\n🆔 Invoice: <code>{order_code}</code>\n🔗 TxID: <code>{tx_hash}</code>\n\nYour payment is being verified — your delivery will arrive right here in Telegram once approved!";

export const DEFAULT_BOT_START_TEMPLATE: BotStartTemplateConfig = {
  topBadge: "✦ PREMIUM DIGITAL STORE ✦",
  greetingPrefix: "Welcome to",
  showUserInfo: true,
  footerNote: "⚡ Instant 24/7 Auto-Delivery · 0% Fee USDT BEP20",
  webLoginMessage: DEFAULT_WEB_LOGIN_MESSAGE,
  orderDeliveryMessage: DEFAULT_ORDER_DELIVERY_MESSAGE,
  websiteOrderReceivedMessage: DEFAULT_WEBSITE_ORDER_RECEIVED_MESSAGE,
};

export function sanitizePaymentMethods(raw: unknown): PaymentMethodOption[] {
  if (!Array.isArray(raw)) return [];
  const out: PaymentMethodOption[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as Partial<PaymentMethodOption> | null | undefined;
    if (!item || typeof item !== "object") continue;
    const name = typeof item.name === "string" ? item.name.trim() : "";
    const detail = typeof item.detail === "string" ? item.detail.trim() : "";
    if (!name && !detail) continue;
    const id =
      typeof item.id === "string" && item.id.trim()
        ? item.id.trim()
        : `pm_${i + 1}_${Date.now().toString(36)}`;
    out.push({ id, name, detail });
  }
  return out;
}

export function getDefaultPaymentMethods(settings: {
  binanceUid?: string | null;
  bep20Address?: string | null;
}): PaymentMethodOption[] {
  const list: PaymentMethodOption[] = [];
  if (settings.bep20Address?.trim()) {
    list.push({
      id: "usdt_bep20",
      name: "USDT (BEP20)",
      detail: settings.bep20Address.trim(),
    });
  }
  return list;
}

export function resolvePaymentMethods(
  rawTemplate: string | null | undefined,
  settings: { binanceUid?: string | null; bep20Address?: string | null },
): PaymentMethodOption[] {
  const liveBep20 = settings.bep20Address?.trim() ?? "";
  if (rawTemplate) {
    try {
      const parsed = JSON.parse(rawTemplate) as { paymentMethods?: unknown };
      if (Array.isArray(parsed.paymentMethods)) {
        const sanitized = sanitizePaymentMethods(parsed.paymentMethods);
        // Always keep ONLY ONE live BEP20 address (settings.bep20Address) — never show stale/test addresses
        const out: PaymentMethodOption[] = [];
        let seenBep20 = false;
        for (const pm of sanitized) {
          const isBep20 =
            pm.id === "usdt_bep20" ||
            /bep20|usdt|bsc/i.test(pm.name) ||
            /^0x[a-f0-9]{20,}/i.test(pm.detail);
          if (isBep20) {
            if (!seenBep20 && liveBep20) {
              out.push({ id: "usdt_bep20", name: pm.name || "USDT (BEP20)", detail: liveBep20 });
              seenBep20 = true;
            }
          } else {
            out.push(pm);
          }
        }
        if (!seenBep20 && liveBep20) {
          out.unshift({ id: "usdt_bep20", name: "USDT (BEP20)", detail: liveBep20 });
        }
        return out;
      }
    } catch {
      // fall through to defaults
    }
  }
  return getDefaultPaymentMethods(settings);
}

export const SECRET_ADMIN_PORTAL_SLUG = "ctrl-vault-9x7k2m4q";
export const INITIAL_ADMIN_PASSWORD = "ZoroAdmin#2026!";

export function hashAdminPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyAdminPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.includes(":")) return false;
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function getSessionSecret(): string {
  return process.env["SESSION_SECRET"]?.trim() || "pds-obsidian-session-fallback-key";
}

export function createAdminSessionCookieValue(): string {
  const payload = Buffer.from(
    JSON.stringify({ role: "admin", iat: Date.now() }),
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyAdminSessionCookieValue(rawCookie: string | undefined): boolean {
  if (!rawCookie || !rawCookie.includes(".")) return false;
  const [payload, sig] = rawCookie.split(".");
  if (!payload || !sig) return false;
  const expected = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      role?: string;
      iat?: number;
    };
    const maxAgeMs = 7 * 24 * 60 * 60 * 1000;
    return data.role === "admin" && typeof data.iat === "number" && Date.now() - data.iat < maxAgeMs;
  } catch {
    return false;
  }
}

export function extractCookie(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

export function parseBotButtonColors(raw: string | null | undefined): BotButtonColorsConfig {
  if (!raw) return { ...DEFAULT_BOT_BUTTON_COLORS };
  const valid = new Set<BotButtonColorChoice>(["auto", "primary", "success", "danger", "default"]);
  const pick = (v: unknown, fb: BotButtonColorChoice): BotButtonColorChoice =>
    typeof v === "string" && valid.has(v as BotButtonColorChoice) ? (v as BotButtonColorChoice) : fb;
  try {
    const parsed = JSON.parse(raw) as Partial<BotButtonColorsConfig>;
    return {
      search: pick(parsed.search, DEFAULT_BOT_BUTTON_COLORS.search),
      available: pick(parsed.available, DEFAULT_BOT_BUTTON_COLORS.available),
      products: pick(parsed.products, DEFAULT_BOT_BUTTON_COLORS.products),
      wallet: pick(parsed.wallet, DEFAULT_BOT_BUTTON_COLORS.wallet),
      orders: pick(parsed.orders, DEFAULT_BOT_BUTTON_COLORS.orders),
      profile: pick(parsed.profile, DEFAULT_BOT_BUTTON_COLORS.profile),
      support: pick(parsed.support, DEFAULT_BOT_BUTTON_COLORS.support),
      buyNow: pick(parsed.buyNow, DEFAULT_BOT_BUTTON_COLORS.buyNow),
      backToShop: pick(parsed.backToShop, DEFAULT_BOT_BUTTON_COLORS.backToShop),
    };
  } catch {
    return { ...DEFAULT_BOT_BUTTON_COLORS };
  }
}

export function parseBotStartTemplate(raw: string | null | undefined): BotStartTemplateConfig {
  if (!raw) return { ...DEFAULT_BOT_START_TEMPLATE };
  try {
    const parsed = JSON.parse(raw) as Partial<BotStartTemplateConfig>;
    return {
      topBadge: typeof parsed.topBadge === "string" ? parsed.topBadge : DEFAULT_BOT_START_TEMPLATE.topBadge,
      greetingPrefix: parsed.greetingPrefix?.trim() || DEFAULT_BOT_START_TEMPLATE.greetingPrefix,
      showUserInfo: parsed.showUserInfo !== false,
      footerNote: typeof parsed.footerNote === "string" ? parsed.footerNote : DEFAULT_BOT_START_TEMPLATE.footerNote,
      webLoginMessage:
        typeof parsed.webLoginMessage === "string" && parsed.webLoginMessage.trim()
          ? parsed.webLoginMessage
          : DEFAULT_WEB_LOGIN_MESSAGE,
      orderDeliveryMessage:
        typeof parsed.orderDeliveryMessage === "string" && parsed.orderDeliveryMessage.trim()
          ? parsed.orderDeliveryMessage
          : DEFAULT_ORDER_DELIVERY_MESSAGE,
      websiteOrderReceivedMessage:
        typeof parsed.websiteOrderReceivedMessage === "string" && parsed.websiteOrderReceivedMessage.trim()
          ? parsed.websiteOrderReceivedMessage
          : DEFAULT_WEBSITE_ORDER_RECEIVED_MESSAGE,
      ...(Array.isArray(parsed.paymentMethods)
        ? { paymentMethods: sanitizePaymentMethods(parsed.paymentMethods) }
        : {}),
    };
  } catch {
    return { ...DEFAULT_BOT_START_TEMPLATE };
  }
}

/** The buyer's role determines the charge, not the purchase channel. */
export function resolvePurchasePrice(
  product: { wholesalePrice: number; retailPrice: number; discountPercent: number },
  account?: { role: string } | null,
): number {
  return account?.role === "reseller"
    ? roundMoney(product.wholesalePrice)
    : computeEffectiveRetailPrice(product.retailPrice, product.discountPercent);
}

function escapePlainHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Guarantees a product's exact Telegram customEmojiId is always placed right in front
 * of its name on order & delivery messages (without duplicating if the name already
 * contains a `[tg:...]` or `<tg-emoji>` token).
 */
export function formatProductDisplayWithEmoji(product: {
  name: string;
  customEmojiId?: string | null;
}): string {
  const cleanName = (product.name ?? "").trim();
  const hasInlineEmoji =
    /\[tg:\d{10,25}(?:\|[^\]]+)?\]|<tg-emoji\s+emoji-id="\d{10,25}">/.test(cleanName);
  const cid = product.customEmojiId?.trim() ?? "";
  if (!hasInlineEmoji && /^\d{10,25}$/.test(cid)) {
    return `[tg:${cid}|⭐] ${cleanName}`;
  }
  return cleanName;
}

/**
 * When a Website BEP20 invoice deposit is verified (auto 24/7 via BscScan OR manually by Admin),
 * automatically creates & delivers the linked product order using the EXACT same
 * `orderDeliveryMessage` template + product Telegram emoji ID as Bot / Mini App orders.
 */
export async function fulfillWebsiteInvoiceOrderIfLinked(params: {
  account: typeof accountsTable.$inferSelect;
  originalNote: string | null;
  newBalanceAfterDeposit: number;
}): Promise<{ fulfilled: boolean; orderCode?: string }> {
  const note = params.originalNote ?? "";
  const pidMatch = note.match(/ProductID:\s*(\d+)/i);
  if (!pidMatch) return { fulfilled: false };

  const productId = Number(pidMatch[1]);
  const qtyMatch = note.match(/Qty:\s*(\d+)/i);
  const quantity = Math.max(1, Number(qtyMatch?.[1] ?? 1));

  const [product] = await db
    .select()
    .from(productsTable)
    .where(eq(productsTable.id, productId))
    .limit(1);

  if (!product) return { fulfilled: false };

  const unitPrice = resolvePurchasePrice(product, params.account);
  const totalAmount = roundMoney(unitPrice * quantity);
  const profitAmount = roundMoney((unitPrice - product.costPrice) * quantity);

  if (params.newBalanceAfterDeposit + 0.01 < totalAmount) {
    return { fulfilled: false };
  }

  let status: "delivered" | "pending" = "pending";
  let deliveredPayload: string | null = null;
  let assignedIds: number[] = [];

  if (product.deliveryType === "auto") {
    const stock = await db
      .select()
      .from(inventoryTable)
      .where(
        and(eq(inventoryTable.productId, product.id), eq(inventoryTable.status, "available")),
      )
      .limit(quantity);

    if (stock.length >= quantity) {
      assignedIds = stock.map((s) => s.id);
      deliveredPayload = stock.map((s) => s.credentialPayload).join("\n");
      status = "delivered";
    }
  }

  const orderCode = generateOrderCode();
  const [order] = await db
    .insert(ordersTable)
    .values({
      orderCode,
      accountId: params.account.id,
      productId: product.id,
      quantity,
      unitPrice,
      totalAmount,
      profitAmount,
      channel: "web",
      deliveryType: product.deliveryType,
      status,
      deliveredPayload,
      deliveredAt: status === "delivered" ? new Date() : null,
    })
    .returning();

  for (const invId of assignedIds) {
    await db
      .update(inventoryTable)
      .set({ status: "assigned", assignedOrderId: order.id })
      .where(eq(inventoryTable.id, invId));
  }

  const finalBalance = roundMoney(Math.max(0, params.newBalanceAfterDeposit - totalAmount));
  await db
    .update(accountsTable)
    .set({
      walletBalance: finalBalance,
      totalSpent: roundMoney(params.account.totalSpent + totalAmount),
    })
    .where(eq(accountsTable.id, params.account.id));

  await db.insert(walletTransactionsTable).values({
    accountId: params.account.id,
    type: "purchase",
    amount: -totalAmount,
    balanceAfter: finalBalance,
    description: `Web Order ${orderCode}: ${quantity}x ${product.name}`,
  });

  if (params.account.telegramChatId) {
    const sysSettings = await ensureSystemSettings();
    const tpl = parseBotStartTemplate(sysSettings.botStartTemplate);
    const productDisplay = formatProductDisplayWithEmoji(product);
    const msg =
      status === "delivered"
        ? renderTelegramTemplate(tpl.orderDeliveryMessage || DEFAULT_ORDER_DELIVERY_MESSAGE, {
            product: productDisplay,
            orderCode,
            quantity,
            amount: `$${totalAmount.toFixed(2)} USDT`,
            name: params.account.name,
            credentials: deliveredPayload ?? "Delivered",
            balance: `$${finalBalance.toFixed(2)} USDT`,
          })
        : `<b>Order Confirmed (${orderCode})</b>\nProduct: ${productDisplay} x${quantity}\nTotal Paid: $${totalAmount.toFixed(2)} USDT\nStatus: Queued for manual delivery — you will receive your credentials here shortly.`;

    sendTelegramMessage(params.account.telegramChatId, msg).catch(() => {});
  }

  await logActivity(
    params.account.name,
    status === "delivered" ? "WEB_ORDER_AUTO_DELIVERED" : "WEB_ORDER_CREATED",
    "order",
    `Website order ${orderCode}: ${quantity}x ${product.name} ($${totalAmount.toFixed(2)} USDT, ${status})`,
  );

  return { fulfilled: true, orderCode };
}

/**
 * Renders an Admin-editable Telegram HTML template with premium emojis intact.
 * Preserves `{product}`'s own `<tg-emoji>` tags while safely escaping plain values.
 */
export function renderTelegramTemplate(
  template: string,
  vars: {
    product?: string;
    orderCode?: string;
    quantity?: number | string;
    amount?: string;
    name?: string;
    credentials?: string;
    balance?: string;
    telegramId?: string;
    txHash?: string;
  },
): string {
  const safeProduct = vars.product ?? "";
  const safeName = escapePlainHtml(vars.name ?? "Customer");
  const safeOrderCode = escapePlainHtml(vars.orderCode ?? "");
  const safeQty = escapePlainHtml(String(vars.quantity ?? 1));
  const safeAmount = escapePlainHtml(vars.amount ?? "$0.00 USDT");
  const safeCreds = escapePlainHtml(vars.credentials ?? "Delivered");
  const safeBalance = escapePlainHtml(vars.balance ?? "$0.00 USDT");
  const safeTgId = escapePlainHtml(vars.telegramId ?? "");
  const safeTxHash = escapePlainHtml(vars.txHash ?? "Pending");

  return template
    .replace(/\{product\}/gi, safeProduct)
    .replace(/\{order_code\}/gi, safeOrderCode)
    .replace(/\{quantity\}/gi, safeQty)
    .replace(/\{amount\}/gi, safeAmount)
    .replace(/\{name\}/gi, safeName)
    .replace(/\{credentials\}/gi, safeCreds)
    .replace(/\{balance\}/gi, safeBalance)
    .replace(/\{telegram_id\}/gi, safeTgId)
    .replace(/\{tx_hash\}/gi, safeTxHash);
}

let customColumnsEnsured = false;

export async function ensureSystemSettingsColumns() {
  if (customColumnsEnsured) return;
  try {
    await pool.query(`ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS theme_config text`);
    await pool.query(`ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS bot_button_labels text`);
    await pool.query(`ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS bot_button_colors text`);
    await pool.query(`ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS bot_start_template text`);
    await pool.query(`ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS admin_password_hash text`);
    await pool.query(`ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS admin_portal_slug text`);
    customColumnsEnsured = true;
  } catch (err) {
    logger.warn({ err }, "Could not ensure system_settings customization columns");
  }
}

const USDT_BEP20_CONTRACT = "0x55d398326f99059ff775485246999027b3197955";
const ERC20_TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

export function roundMoney(val: number): number {
  return Math.round(val * 100) / 100;
}

export function computeEffectiveRetailPrice(
  retailPrice: number,
  discountPercent: number,
): number {
  const discount = Math.max(0, Math.min(90, discountPercent || 0));
  return roundMoney(retailPrice * (1 - discount / 100));
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey).digest("hex");
}

export function generateResellerApiKey(): {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const secret = crypto.randomBytes(24).toString("hex");
  const rawKey = `pds_live_${secret}`;
  const keyPrefix = rawKey.slice(0, 16);
  const keyHash = hashApiKey(rawKey);
  return { rawKey, keyPrefix, keyHash };
}

export function generateOrderCode(): string {
  const randomPart = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `PDS-${randomPart}`;
}

export async function ensureSystemSettings() {
  await ensureSystemSettingsColumns();
  const existing = await db.select().from(systemSettingsTable).limit(1);
  if (existing.length > 0) {
    const row = existing[0];
    if (!row.adminPasswordHash || !row.adminPortalSlug) {
      const [patched] = await db
        .update(systemSettingsTable)
        .set({
          adminPasswordHash: row.adminPasswordHash || hashAdminPassword(INITIAL_ADMIN_PASSWORD),
          adminPortalSlug: row.adminPortalSlug || SECRET_ADMIN_PORTAL_SLUG,
        })
        .where(eq(systemSettingsTable.id, row.id))
        .returning();
      return patched ?? row;
    }
    return row;
  }
  const [inserted] = await db
    .insert(systemSettingsTable)
    .values({
      storeName: "Pak Digital Shop",
      maintenanceMode: false,
      maintenanceMessage:
        "Store is currently undergoing scheduled maintenance. Please check back shortly.",
      adminNotificationsEnabled: true,
      newProductNotifyEnabled: true,
      binanceUid: "482910537",
      bep20Address: "0x742d35Cc6634C0532925a3b844Bc454e4438f44e",
      minDepositUsd: 5,
      bep20FeePercent: 0,
      telegramBotUsername: "@StockZoroBot",
      supportBotUsername: "@PakDigitalSupportBot",
      googleDriveFolderId: "1PakDigitalShop_AutoBackup",
      autoBackupEnabled: true,
      adminPasswordHash: hashAdminPassword(INITIAL_ADMIN_PASSWORD),
      adminPortalSlug: SECRET_ADMIN_PORTAL_SLUG,
    })
    .returning();
  return inserted;
}

export async function logActivity(
  actor: string,
  action: string,
  category: string,
  details: string,
) {
  try {
    await db.insert(activityLogsTable).values({
      actor,
      action,
      category,
      details,
    });
  } catch (err) {
    logger.error({ err }, "Failed to write activity log");
  }
}

export function maskSecret(val: string | null | undefined): string | null {
  if (!val || val.trim().length === 0) return null;
  const clean = val.trim();
  if (clean.length <= 8) return "••••••••";
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

export async function getActiveTelegramBotToken(): Promise<string | null> {
  const s = await ensureSystemSettings();
  const dbToken = s.telegramBotToken?.trim();
  if (dbToken) return dbToken;
  const envToken = process.env["TELEGRAM_BOT_TOKEN"]?.trim();
  return envToken || null;
}

export async function getActiveBscScanApiKey(): Promise<string | null> {
  const s = await ensureSystemSettings();
  const dbKey = s.bscScanApiKey?.trim();
  if (dbKey) return dbKey;
  const envKey = process.env["BSCSCAN_API_KEY"]?.trim();
  return envKey || null;
}

const SINGLE_TG_EMOJI_RE =
  /(?:[\u{1F1E6}-\u{1F1FF}]{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)/u;

export function sanitizeTelegramEmojiFallback(
  raw: string | null | undefined,
  defaultEmoji = "⭐",
): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || trimmed === "★") {
    return defaultEmoji;
  }
  const m = trimmed.match(SINGLE_TG_EMOJI_RE);
  return m ? m[0] : defaultEmoji;
}

const ALLOWED_TG_HTML_TAG_RE =
  /^<\/?(?:b|strong|i|em|u|ins|s|strike|del|code|pre|tg-spoiler|blockquote|tg-emoji(?:\s+emoji-id="\d{10,25}")?|a(?:\s+href="[^"]+")?)>$/i;

/**
 * Escapes stray `&`, `<`, `>` in user text so Telegram HTML parse_mode never fails
 * and falls back to plain text (which would strip `<tg-emoji>` tags), while keeping
 * valid Telegram HTML tags and `[tg:ID|emoji]` tokens intact.
 */
function escapeStrayTelegramHtml(text: string): string {
  // Split on existing tags and [tg:...] tokens so only plain text segments are escaped
  const parts = text.split(/(<[^<>]+>|\[tg:\d{10,25}(?:\|[^\]]+)?\])/g);
  return parts
    .map((part) => {
      if (!part) return "";
      if (/^\[tg:\d{10,25}(?:\|[^\]]+)?\]$/.test(part)) {
        return part;
      }
      if (part.startsWith("<") && part.endsWith(">") && ALLOWED_TG_HTML_TAG_RE.test(part)) {
        return part;
      }
      return part
        .replace(/&(?!(?:amp|lt|gt|quot);)/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
    })
    .join("");
}

export function formatTelegramCustomEmojis(
  text: string,
  emojiSymbolMap?: Map<string, string>,
): string {
  const resolveFallback = (id: string, raw?: string) => {
    const trimmed = (raw ?? "").trim();
    if (trimmed && trimmed !== "★") {
      const m = trimmed.match(SINGLE_TG_EMOJI_RE);
      if (m) return m[0];
    }
    const mapped = emojiSymbolMap?.get(id);
    if (mapped && mapped !== "★") {
      const m = mapped.match(SINGLE_TG_EMOJI_RE);
      if (m) return m[0];
    }
    return "⭐";
  };

  return escapeStrayTelegramHtml(text)
    .replace(
      /\[tg:(\d{10,25})(?:\|([^\]]+))?\]/g,
      (_m, id: string, fallback?: string) =>
        `<tg-emoji emoji-id="${id}">${resolveFallback(id, fallback)}</tg-emoji>`,
    )
    .replace(
      /<tg-emoji\s+emoji-id="(\d{10,25})">([^<]*)<\/tg-emoji>/g,
      (_m, id: string, fallback?: string) =>
        `<tg-emoji emoji-id="${id}">${resolveFallback(id, fallback)}</tg-emoji>`,
    );
}

export function stripTelegramCustomEmojiTags(text: string): string {
  return text.replace(
    /<tg-emoji\s+emoji-id="\d{10,25}">([^<]*)<\/tg-emoji>/g,
    (_m, fallback: string) => fallback || "⭐",
  );
}

export async function sendTelegramMessage(
  chatId: string | null | undefined,
  text: string,
): Promise<boolean> {
  const token = await getActiveTelegramBotToken();
  if (!token || !chatId) {
    return false;
  }
  const formattedText = formatTelegramCustomEmojis(text);
  const attempts: Array<{ text: string; parse_mode?: string }> = [
    { text: formattedText, parse_mode: "HTML" },
    { text: stripTelegramCustomEmojiTags(formattedText), parse_mode: "HTML" },
    { text: stripTelegramCustomEmojiTags(formattedText) },
  ];

  for (let i = 0; i < attempts.length; i++) {
    try {
      const res = await fetch(
        `https://api.telegram.org/bot${token}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            ...attempts[i],
          }),
        },
      );
      if (res.ok) return true;
      const errBody = await res.text().catch(() => "");
      logger.warn(
        { chatId, attempt: i + 1, status: res.status, errBody },
        "Telegram sendMessage rejected, trying fallback",
      );
    } catch (err) {
      logger.warn({ err, chatId, attempt: i + 1 }, "Telegram sendMessage failed");
      return false;
    }
  }
  return false;
}

export async function verifyBep20OnChain(
  txHash: string,
  expectedToAddress: string,
): Promise<{ verified: boolean; note: string }> {
  const normalizedHash = txHash.trim();
  if (!/^0x[a-fA-F0-9]{64}$/.test(normalizedHash)) {
    return {
      verified: false,
      note: "Queued for manual review: transaction hash does not match 66-character BSC format.",
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch("https://bsc-dataseed.binance.org/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "eth_getTransactionReceipt",
        params: [normalizedHash],
      }),
    });
    clearTimeout(timer);

    if (!res.ok) {
      return {
        verified: false,
        note: "BSC RPC unavailable; queued for manual verification.",
      };
    }

    const payload = (await res.json()) as {
      result?: {
        status?: string;
        logs?: Array<{ address?: string; topics?: string[]; data?: string }>;
      } | null;
    };

    const receipt = payload.result;
    if (!receipt || receipt.status !== "0x1") {
      return {
        verified: false,
        note: "Transaction not yet confirmed on BSC Mainnet; queued for verification.",
      };
    }

    const cleanTarget = expectedToAddress.toLowerCase().replace(/^0x/, "");
    const matchingLog = (receipt.logs ?? []).find((log) => {
      const addrMatch = log.address?.toLowerCase() === USDT_BEP20_CONTRACT;
      const topic0Match = log.topics?.[0]?.toLowerCase() === ERC20_TRANSFER_TOPIC;
      const toTopic = log.topics?.[2]?.toLowerCase() ?? "";
      return addrMatch && topic0Match && toTopic.endsWith(cleanTarget);
    });

    if (matchingLog) {
      return {
        verified: true,
        note: "Auto-verified on-chain via BSC Mainnet USDT BEP20 Transfer log.",
      };
    }

    return {
      verified: false,
      note: "BSC transaction confirmed, but recipient or USDT BEP20 contract did not match store wallet; queued for admin review.",
    };
  } catch (err) {
    logger.warn({ err, txHash }, "BSC RPC check failed");
    return {
      verified: false,
      note: "BSC RPC timeout; queued for manual admin verification.",
    };
  }
}

export function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
