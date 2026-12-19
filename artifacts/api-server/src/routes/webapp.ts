import crypto from "node:crypto";
import { Router, type IRouter, type Request } from "express";
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import {
  db,
  accountsTable,
  categoriesTable,
  productsTable,
  inventoryTable,
  ordersTable,
  depositsTable,
  walletTransactionsTable,
  telegramWebappLoginsTable,
} from "@workspace/db";
import {
  computeEffectiveRetailPrice,
  DEFAULT_ORDER_DELIVERY_MESSAGE,
  ensureSystemSettings,
  extractCookie,
  formatProductDisplayWithEmoji,
  generateOrderCode,
  getActiveTelegramBotToken,
  logActivity,
  parseBotStartTemplate,
  renderTelegramTemplate,
  resolvePurchasePrice,
  resolvePaymentMethods,
  roundMoney,
  sendTelegramMessage,
} from "../lib/shop-helpers";
import { generateUniqueDepositAmount } from "../lib/bsc-scanner";
import { generateBep20InvoiceQr } from "../lib/payment-qr";
import { logger } from "../lib/logger";

const router: IRouter = Router();

const WEBAPP_COOKIE_NAME = "pds_tg_webapp";
const WEBAPP_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function getSessionSecret(): string {
  return process.env["SESSION_SECRET"]?.trim() || "pds-obsidian-session-fallback-key";
}

function signWebAppSessionToken(accountId: number, telegramChatId: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      aid: accountId,
      tg: telegramChatId,
      exp: Date.now() + WEBAPP_SESSION_TTL_MS,
    }),
    "utf8",
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(`webapp:${payload}`)
    .digest("base64url");
  return `${payload}.${sig}`;
}

function verifyWebAppSessionToken(token: string | undefined): { accountId: number; telegramChatId: string } | null {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = crypto
    .createHmac("sha256", getSessionSecret())
    .update(`webapp:${payload}`)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      aid?: number;
      tg?: string;
      exp?: number;
    };
    if (!parsed.aid || !parsed.tg || !parsed.exp || Date.now() > parsed.exp) return null;
    return { accountId: parsed.aid, telegramChatId: parsed.tg };
  } catch {
    return null;
  }
}

export function extractSessionFromRequest(req: Request): { accountId: number; telegramChatId: string } | null {
  const authHeader = req.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    const verified = verifyWebAppSessionToken(token);
    if (verified) return verified;
  }
  const cookieToken = extractCookie(req.headers.cookie, WEBAPP_COOKIE_NAME);
  return verifyWebAppSessionToken(cookieToken);
}

interface VerifiedTelegramUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
}

/**
 * Verifies official Telegram Mini App `initData` HMAC-SHA256 signature.
 * Spec: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
function verifyTelegramInitData(initData: string, botToken: string): VerifiedTelegramUser | null {
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    if (!hash) return null;

    const authDate = Number(params.get("auth_date") || "0");
    if (!authDate || Math.abs(Date.now() / 1000 - authDate) > 86400) {
      return null;
    }

    const pairs: string[] = [];
    for (const [key, value] of params.entries()) {
      if (key === "hash") continue;
      pairs.push(`${key}=${value}`);
    }
    pairs.sort();
    const dataCheckString = pairs.join("\n");

    const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
    const computedHash = crypto
      .createHmac("sha256", secretKey)
      .update(dataCheckString)
      .digest("hex");

    const a = Buffer.from(computedHash, "hex");
    const b = Buffer.from(hash, "hex");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const userRaw = params.get("user");
    if (!userRaw) return null;
    const user = JSON.parse(userRaw) as VerifiedTelegramUser;
    if (!user || typeof user.id !== "number") return null;
    return user;
  } catch {
    return null;
  }
}

async function findOrCreateWebAppAccount(tgUser: VerifiedTelegramUser) {
  const chatId = String(tgUser.id);
  const existing = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.telegramChatId, chatId))
    .limit(1);

  if (existing.length > 0) {
    const acc = existing[0];
    const updates: Partial<typeof accountsTable.$inferInsert> = {};
    if (tgUser.username && acc.telegramUsername !== tgUser.username) {
      updates.telegramUsername = tgUser.username;
    }
    if (acc.status === "awaiting_name") {
      updates.status = "active";
    }
    if (Object.keys(updates).length > 0) {
      const [updated] = await db
        .update(accountsTable)
        .set(updates)
        .where(eq(accountsTable.id, acc.id))
        .returning();
      return updated ?? acc;
    }
    return acc;
  }

  const fullName = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(" ").trim();
  const displayName = fullName || tgUser.username || `User ${chatId}`;
  const [created] = await db
    .insert(accountsTable)
    .values({
      name: displayName,
      telegramUsername: tgUser.username ?? null,
      telegramChatId: chatId,
      role: "customer",
      status: "active",
      walletBalance: 0,
      totalSpent: 0,
    })
    .returning();

  await logActivity(
    created.name,
    "WEBAPP_TELEGRAM_LOGIN",
    "telegram",
    `Telegram user ${created.telegramUsername ? `@${created.telegramUsername}` : chatId} joined via Web App`,
  );
  return created;
}

function setSessionCookie(res: import("express").Response, token: string) {
  const isProd = process.env["NODE_ENV"] === "production";
  res.cookie(WEBAPP_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: isProd ? "none" : "lax",
    secure: isProd,
    maxAge: WEBAPP_SESSION_TTL_MS,
    path: "/",
  });
}

function serializeAccount(acc: typeof accountsTable.$inferSelect) {
  return {
    id: acc.id,
    name: acc.name,
    role: acc.role,
    telegramChatId: acc.telegramChatId,
    telegramUsername: acc.telegramUsername,
    walletBalance: roundMoney(acc.walletBalance),
    totalSpent: roundMoney(acc.totalSpent),
    status: acc.status,
    createdAt: acc.createdAt.toISOString(),
  };
}

// 1. Direct Telegram Mini App Authentication (zero signup — verified via Telegram initData)
router.post("/webapp/auth/telegram", async (req, res) => {
  const initData = typeof req.body?.initData === "string" ? req.body.initData.trim() : "";
  if (!initData) {
    res.status(400).json({ error: "Missing Telegram initData" });
    return;
  }

  const botToken = await getActiveTelegramBotToken();
  if (!botToken) {
    res.status(503).json({ error: "Telegram bot is not configured yet" });
    return;
  }

  const tgUser = verifyTelegramInitData(initData, botToken);
  if (!tgUser) {
    res.status(401).json({ error: "Invalid or expired Telegram authentication" });
    return;
  }

  const account = await findOrCreateWebAppAccount(tgUser);
  const token = signWebAppSessionToken(account.id, String(tgUser.id));
  setSessionCookie(res, token);
  res.json({
    token,
    account: serializeAccount(account),
  });
});

// 2. Direct Browser One-Tap Telegram Login (opens t.me/<bot>?start=login_<code> — no email/password!)
router.post("/webapp/auth/start-link", async (_req, res) => {
  const settings = await ensureSystemSettings();
  const botUsername = settings.telegramBotUsername.replace(/^@/, "").trim();
  if (!botUsername) {
    res.status(503).json({ error: "Telegram bot username not configured" });
    return;
  }

  // Cleanup expired login handshakes
  db.delete(telegramWebappLoginsTable)
    .where(lt(telegramWebappLoginsTable.expiresAt, sql`now()`))
    .catch(() => {});

  const code = crypto.randomBytes(12).toString("hex");
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
  await db.insert(telegramWebappLoginsTable).values({
    code,
    accountId: null,
    expiresAt,
  });

  res.json({
    code,
    botUsername,
    deepLink: `https://t.me/${botUsername}?start=login_${code}`,
    expiresAt: expiresAt.toISOString(),
  });
});

router.get("/webapp/auth/poll/:code", async (req, res) => {
  const code = (req.params.code || "").trim();
  if (!/^[a-f0-9]{16,64}$/.test(code)) {
    res.status(400).json({ error: "Invalid login code" });
    return;
  }

  const [row] = await db
    .select()
    .from(telegramWebappLoginsTable)
    .where(eq(telegramWebappLoginsTable.code, code))
    .limit(1);

  if (!row || row.expiresAt.getTime() < Date.now()) {
    res.json({ status: "expired" });
    return;
  }

  if (!row.accountId) {
    res.json({ status: "pending" });
    return;
  }

  const [account] = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.id, row.accountId))
    .limit(1);

  if (!account) {
    res.json({ status: "expired" });
    return;
  }

  // Consume one-time code
  await db.delete(telegramWebappLoginsTable).where(eq(telegramWebappLoginsTable.code, code));

  const token = signWebAppSessionToken(account.id, account.telegramChatId || String(account.id));
  setSessionCookie(res, token);
  res.json({
    status: "authenticated",
    token,
    account: serializeAccount(account),
  });
});

router.post("/webapp/auth/logout", (_req, res) => {
  res.clearCookie(WEBAPP_COOKIE_NAME, { path: "/" });
  res.json({ ok: true });
});

// 3. Public store info + authenticated customer profile
router.get("/webapp/me", async (req, res) => {
  const settings = await ensureSystemSettings();
  // Never expose BEP20 address before user generates an invoice
  const store = {
    storeName: settings.storeName,
    telegramBotUsername: settings.telegramBotUsername.replace(/^@/, ""),
    supportBotUsername: settings.supportBotUsername.replace(/^@/, ""),
    bep20Address: "",
    binanceUid: "",
    minDepositUsd: 0.1,
    paymentWindowMinutes: settings.paymentWindowMinutes,
    paymentInstructions: "",
    paymentMethods: [],
    maintenanceMode: settings.maintenanceMode,
    maintenanceMessage: settings.maintenanceMessage,
  };

  const session = extractSessionFromRequest(req);
  if (!session) {
    res.json({ authenticated: false, account: null, store });
    return;
  }

  const [account] = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.id, session.accountId))
    .limit(1);

  if (!account) {
    res.json({ authenticated: false, account: null, store });
    return;
  }

  res.json({
    authenticated: true,
    account: serializeAccount(account),
    store,
  });
});

// 4. Customer self-service profile edit (display name synced with Telegram Bot!)
router.patch("/webapp/profile", async (req, res) => {
  const session = extractSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: "Telegram login required" });
    return;
  }

  const rawName = typeof req.body?.name === "string" ? req.body.name : "";
  const cleanName = rawName.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
  if (cleanName.length < 2 || cleanName.length > 60) {
    res.status(400).json({ error: "Name must be between 2 and 60 characters" });
    return;
  }

  const [updated] = await db
    .update(accountsTable)
    .set({ name: cleanName, status: "active" })
    .where(eq(accountsTable.id, session.accountId))
    .returning();

  if (!updated) {
    res.status(404).json({ error: "Account not found" });
    return;
  }

  res.json({ account: serializeAccount(updated) });
});

// 5. Store catalog (strictly locked to verified Telegram WebApp sessions — no public exposure)
router.get("/webapp/catalog", async (req, res) => {
  const session = extractSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: "Open this Web App inside @StockZoroBot on Telegram" });
    return;
  }

  const [account] = await db.select().from(accountsTable).where(eq(accountsTable.id, session.accountId)).limit(1);
  if (!account || account.status !== "active") {
    res.status(403).json({ error: "Active account required" });
    return;
  }
  const [categories, products, inventory] = await Promise.all([
    db.select().from(categoriesTable),
    db.select().from(productsTable).where(eq(productsTable.isActive, true)),
    db.select().from(inventoryTable).where(eq(inventoryTable.status, "available")),
  ]);

  const stockMap = new Map<number, number>();
  for (const i of inventory) {
    stockMap.set(i.productId, (stockMap.get(i.productId) ?? 0) + 1);
  }

  res.json({
    categories: categories.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      description: c.description,
    })),
    products: products.map((p) => ({
      id: p.id,
      categoryId: p.categoryId,
      name: p.name,
      description: p.description,
      retailPrice: p.retailPrice,
      discountPercent: p.discountPercent,
      effectivePrice: resolvePurchasePrice(p, account),
      deliveryType: p.deliveryType,
      stockCount: stockMap.get(p.id) ?? 0,
    })),
  });
});

// 6. Instant Purchase from Telegram Wallet Balance (delivers on screen + copies to Telegram chat!)
router.post("/webapp/buy", async (req, res) => {
  const session = extractSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: "Telegram login required" });
    return;
  }

  const settings = await ensureSystemSettings();
  if (settings.maintenanceMode) {
    res.status(503).json({ error: settings.maintenanceMessage || "Store is currently in maintenance mode" });
    return;
  }

  const productId = Number(req.body?.productId);
  const quantity = Math.max(1, Math.min(20, Math.floor(Number(req.body?.quantity) || 1)));
  if (!Number.isInteger(productId) || productId <= 0) {
    res.status(400).json({ error: "Invalid product" });
    return;
  }

  const [account] = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.id, session.accountId))
    .limit(1);
  if (!account) {
    res.status(404).json({ error: "Account not found" });
    return;
  }

  const [product] = await db
    .select()
    .from(productsTable)
    .where(and(eq(productsTable.id, productId), eq(productsTable.isActive, true)))
    .limit(1);
  if (!product) {
    res.status(404).json({ error: "Product not found or unavailable" });
    return;
  }

  const unitPrice = resolvePurchasePrice(product, account);
  const totalAmount = roundMoney(unitPrice * quantity);
  const profitAmount = roundMoney((unitPrice - product.costPrice) * quantity);

  if (account.walletBalance < totalAmount) {
    res.status(400).json({
      error: `Insufficient wallet balance ($${account.walletBalance.toFixed(2)}). Need $${totalAmount.toFixed(2)} USDT — top up in Wallet tab.`,
      needed: roundMoney(totalAmount - account.walletBalance),
    });
    return;
  }

  let availableItems: Array<typeof inventoryTable.$inferSelect> = [];
  if (product.deliveryType === "auto") {
    availableItems = await db
      .select()
      .from(inventoryTable)
      .where(and(eq(inventoryTable.productId, product.id), eq(inventoryTable.status, "available")))
      .limit(quantity);

    if (availableItems.length < quantity) {
      res.status(400).json({
        error:
          availableItems.length === 0
            ? "Out of stock right now — please check back shortly."
            : `Only ${availableItems.length} in stock right now.`,
      });
      return;
    }
  }

  const orderCode = generateOrderCode();
  const newBalance = roundMoney(account.walletBalance - totalAmount);
  const newSpent = roundMoney(account.totalSpent + totalAmount);
  const deliveredPayload =
    availableItems.length > 0 ? availableItems.map((i) => i.credentialPayload).join("\n") : null;
  const orderStatus = product.deliveryType === "auto" ? "delivered" : "processing";

  const [order] = await db
    .insert(ordersTable)
    .values({
      orderCode,
      accountId: account.id,
      productId: product.id,
      quantity,
      unitPrice,
      totalAmount,
      profitAmount,
      channel: "telegram_webapp",
      deliveryType: product.deliveryType,
      status: orderStatus,
      deliveredPayload,
      deliveredAt: product.deliveryType === "auto" ? new Date() : null,
    })
    .returning();

  if (availableItems.length > 0) {
    await db
      .update(inventoryTable)
      .set({ status: "sold", assignedOrderId: order.id })
      .where(inArray(inventoryTable.id, availableItems.map((i) => i.id)));
  }

  const [updatedAccount] = await db
    .update(accountsTable)
    .set({ walletBalance: newBalance, totalSpent: newSpent })
    .where(eq(accountsTable.id, account.id))
    .returning();

  await db.insert(walletTransactionsTable).values({
    accountId: account.id,
    type: "debit",
    amount: -totalAmount,
    balanceAfter: newBalance,
    description: `Web App Order ${orderCode}: ${quantity}x ${product.name}`,
  });

  await logActivity(
    account.name,
    "WEBAPP_ORDER_PURCHASED",
    "orders",
    `Purchased ${quantity}x ${product.name} ($${totalAmount.toFixed(2)}) via Telegram Web App`,
  );

  // Also send a permanent copy of the order & digital key to the user's Telegram chat using Admin's editable Delivery Message!
  if (account.telegramChatId) {
    const tpl = parseBotStartTemplate(settings.botStartTemplate);
    const deliveryMsg = deliveredPayload
      ? renderTelegramTemplate(tpl.orderDeliveryMessage || DEFAULT_ORDER_DELIVERY_MESSAGE, {
          product: formatProductDisplayWithEmoji(product),
          orderCode,
          quantity,
          amount: `$${totalAmount.toFixed(2)} USDT`,
          name: account.name,
          credentials: deliveredPayload,
          balance: `$${newBalance.toFixed(2)} USDT`,
        })
      : `✅ <b>Order Confirmed (${orderCode})</b>\nProduct: <b>${formatProductDisplayWithEmoji(product)}</b> × ${quantity}\nPaid: <b>$${totalAmount.toFixed(2)} USDT</b>\nRemaining Balance: <b>$${newBalance.toFixed(2)} USDT</b>\n\nYour order is being fulfilled manually and will arrive shortly.`;
    sendTelegramMessage(account.telegramChatId, deliveryMsg).catch((err) => {
      logger.warn({ err, orderCode }, "Could not mirror Web App order to Telegram chat");
    });
  }

  res.json({
    order: {
      id: order.id,
      orderCode: order.orderCode,
      productId: order.productId,
      productName: product.name,
      quantity: order.quantity,
      unitPrice: order.unitPrice,
      totalAmount: order.totalAmount,
      status: order.status,
      deliveryType: order.deliveryType,
      deliveredPayload: order.deliveredPayload,
      createdAt: order.createdAt.toISOString(),
    },
    account: serializeAccount(updatedAccount ?? { ...account, walletBalance: newBalance, totalSpent: newSpent }),
  });
});

// 7. Customer Orders History
router.get("/webapp/orders", async (req, res) => {
  const session = extractSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: "Telegram login required" });
    return;
  }

  const [orders, products] = await Promise.all([
    db
      .select()
      .from(ordersTable)
      .where(eq(ordersTable.accountId, session.accountId))
      .orderBy(desc(ordersTable.createdAt))
      .limit(50),
    db.select({ id: productsTable.id, name: productsTable.name }).from(productsTable),
  ]);

  const prodNameMap = new Map(products.map((p) => [p.id, p.name]));

  res.json({
    orders: orders.map((o) => ({
      id: o.id,
      orderCode: o.orderCode,
      productId: o.productId,
      productName: prodNameMap.get(o.productId) ?? `Product #${o.productId}`,
      quantity: o.quantity,
      unitPrice: o.unitPrice,
      totalAmount: o.totalAmount,
      status: o.status,
      deliveryType: o.deliveryType,
      deliveredPayload: o.deliveredPayload,
      createdAt: o.createdAt.toISOString(),
    })),
  });
});

// 8. Customer Deposits History & Instant BEP20 Invoice Generation
router.get("/webapp/deposits", async (req, res) => {
  const session = extractSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: "Telegram login required" });
    return;
  }

  const rows = await db
    .select()
    .from(depositsTable)
    .where(eq(depositsTable.accountId, session.accountId))
    .orderBy(desc(depositsTable.createdAt))
    .limit(20);

  res.json({
    deposits: rows.map((d) => ({
      id: d.id,
      referenceId: d.referenceId,
      method: d.method,
      amount: d.amount,
      exactAmount: d.exactAmount,
      netCredit: d.netCredit,
      status: d.status,
      txHash: d.txHash,
      verificationNote: d.verificationNote,
      expiresAt: d.expiresAt ? d.expiresAt.toISOString() : null,
      createdAt: d.createdAt.toISOString(),
    })),
  });
});

router.post("/webapp/deposits", async (req, res) => {
  const session = extractSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: "Telegram login required" });
    return;
  }

  const settings = await ensureSystemSettings();
  const rawAmount = Number(req.body?.amount);
  if (!Number.isFinite(rawAmount) || rawAmount < 0.1) {
    res.status(400).json({
      error: "Minimum deposit is $0.10 USDT (no maximum limit)",
    });
    return;
  }

  const base = roundMoney(rawAmount);
  const exactAmount = await generateUniqueDepositAmount(base);
  const expiresAt = new Date(Date.now() + settings.paymentWindowMinutes * 60 * 1000);
  const referenceId = `WEB-${Date.now().toString(36).toUpperCase()}`;

  const [dep] = await db
    .insert(depositsTable)
    .values({
      accountId: session.accountId,
      method: "usdt_bep20",
      amount: base,
      exactAmount,
      feeAmount: 0,
      netCredit: exactAmount,
      referenceId,
      status: "pending",
      expiresAt,
      verificationNote: `Custom wallet deposit · Specific target: ${exactAmount.toFixed(2)} USDT (±$0.05 auto-confirm within ${settings.paymentWindowMinutes} mins).`,
    })
    .returning();

  const qr = await generateBep20InvoiceQr(settings.bep20Address, exactAmount);

  res.json({
    deposit: {
      id: dep.id,
      referenceId: dep.referenceId,
      method: dep.method,
      amount: dep.amount,
      exactAmount: dep.exactAmount,
      netCredit: dep.netCredit,
      status: dep.status,
      expiresAt: dep.expiresAt ? dep.expiresAt.toISOString() : null,
      createdAt: dep.createdAt.toISOString(),
    },
    bep20Address: settings.bep20Address,
    paymentWindowMinutes: settings.paymentWindowMinutes,
    paymentUri: qr.paymentUri,
    qrDataUrl: qr.qrDataUrl,
    addressQrDataUrl: qr.addressQrDataUrl,
  });
});

export default router;
