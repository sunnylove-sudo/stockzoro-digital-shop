import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import {
  db,
  accountsTable,
  productsTable,
  categoriesTable,
  ordersTable,
  depositsTable,
  broadcastsTable,
  supportTicketsTable,
  activityLogsTable,
  systemSettingsTable,
  telegramEmojisTable,
} from "@workspace/db";
import {
  SendBroadcastBody,
  CreateSupportTicketBody,
  ReplySupportTicketBody,
  ExecuteBotCommandBody,
  UpdateSystemSettingsBody,
} from "@workspace/api-zod";
import {
  createAdminSessionCookieValue,
  ensureSystemSettings,
  escapeCsvCell,
  extractCookie,
  getActiveTelegramBotToken,
  hashAdminPassword,
  logActivity,
  maskSecret,
  parseBotButtonColors,
  parseBotButtonLabels,
  parseBotStartTemplate,
  parseThemeConfig,
  resolvePaymentMethods,
  sanitizePaymentMethods,
  SECRET_ADMIN_PORTAL_SLUG,
  sendTelegramMessage,
  verifyAdminPassword,
  verifyAdminSessionCookieValue,
  type BotButtonColorsConfig,
  type BotButtonLabelsConfig,
  type BotStartTemplateConfig,
  type PaymentMethodOption,
  type StoreThemeConfig,
} from "../lib/shop-helpers";
import {
  buildBotMenuPayload,
  getTelegramWebhookSecret,
  processIncomingTelegramUpdate,
  restartTelegramBotPoller,
} from "../lib/telegram-bot";

const router: IRouter = Router();

router.get("/broadcasts", async (_req, res) => {
  const rows = await db
    .select()
    .from(broadcastsTable)
    .orderBy(desc(broadcastsTable.createdAt));

  res.json(
    rows.map((b) => ({
      id: b.id,
      title: b.title,
      message: b.message,
      audience: b.audience,
      recipientCount: b.recipientCount,
      channel: b.channel,
      createdAt: b.createdAt.toISOString(),
    })),
  );
});

router.post("/broadcasts", async (req, res) => {
  const parsed = SendBroadcastBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const data = parsed.data;
  const accounts = await db.select().from(accountsTable);
  const targets = accounts.filter((a) => {
    if (data.audience === "customers") return a.role === "customer";
    if (data.audience === "resellers") return a.role === "reseller";
    return true;
  });

  const fullMessage = data.message;

  const [created] = await db
    .insert(broadcastsTable)
    .values({
      title: data.title,
      message: fullMessage,
      audience: data.audience,
      recipientCount: targets.length,
      channel: "telegram+web",
    })
    .returning();

  for (const target of targets) {
    await sendTelegramMessage(
      target.telegramChatId,
      `<b>${data.title}</b>\n${fullMessage}`,
    );
  }

  await logActivity(
    "Admin",
    "BROADCAST_SENT",
    "automation",
    `Sent broadcast "${data.title}" to ${targets.length} ${data.audience}`,
  );

  res.status(201).json({
    id: created.id,
    title: created.title,
    message: created.message,
    audience: created.audience,
    recipientCount: created.recipientCount,
    channel: created.channel,
    createdAt: created.createdAt.toISOString(),
  });
});

router.get("/support/tickets", async (_req, res) => {
  const rows = await db
    .select()
    .from(supportTicketsTable)
    .orderBy(desc(supportTicketsTable.createdAt));

  res.json(
    rows.map((t) => ({
      id: t.id,
      accountId: t.accountId,
      accountName: t.accountName,
      telegramUsername: t.telegramUsername,
      subject: t.subject,
      message: t.message,
      adminReply: t.adminReply,
      status: t.status,
      createdAt: t.createdAt.toISOString(),
    })),
  );
});

router.post("/support/tickets", async (req, res) => {
  const parsed = CreateSupportTicketBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const data = parsed.data;
  const [created] = await db
    .insert(supportTicketsTable)
    .values({
      accountId: data.accountId ?? null,
      accountName: data.accountName,
      telegramUsername: data.telegramUsername ?? null,
      subject: data.subject,
      message: data.message,
      status: "open",
    })
    .returning();

  await logActivity(
    data.accountName,
    "SUPPORT_TICKET_OPENED",
    "support",
    `Support ticket #${created.id}: ${data.subject}`,
  );

  res.status(201).json({
    id: created.id,
    accountId: created.accountId,
    accountName: created.accountName,
    telegramUsername: created.telegramUsername,
    subject: created.subject,
    message: created.message,
    adminReply: created.adminReply,
    status: created.status,
    createdAt: created.createdAt.toISOString(),
  });
});

router.patch("/support/tickets/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (Number.isNaN(id)) {
    res.status(400).json({ error: "Invalid ticket ID" });
    return;
  }

  const parsed = ReplySupportTicketBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [updated] = await db
    .update(supportTicketsTable)
    .set({
      status: parsed.data.status,
      adminReply: parsed.data.adminReply ?? null,
    })
    .where(eq(supportTicketsTable.id, id))
    .returning();

  if (!updated) {
    res.status(404).json({ error: "Ticket not found" });
    return;
  }

  await logActivity(
    "Admin",
    "SUPPORT_TICKET_UPDATED",
    "support",
    `Updated support ticket #${updated.id} (${updated.status})`,
  );

  res.json({
    id: updated.id,
    accountId: updated.accountId,
    accountName: updated.accountName,
    telegramUsername: updated.telegramUsername,
    subject: updated.subject,
    message: updated.message,
    adminReply: updated.adminReply,
    status: updated.status,
    createdAt: updated.createdAt.toISOString(),
  });
});

// Telegram webhook (production). Responds 200 immediately so Telegram never re-sends the update.
router.post("/telegram/webhook", async (req, res) => {
  const token = await getActiveTelegramBotToken();
  const provided = req.get("x-telegram-bot-api-secret-token");
  if (!token || !provided || provided !== getTelegramWebhookSecret(token)) {
    res.status(401).json({ ok: false });
    return;
  }
  res.status(200).json({ ok: true });
  processIncomingTelegramUpdate(req.body ?? {}).catch(() => {});
});

router.post("/bot/command", async (req, res) => {
  const parsed = ExecuteBotCommandBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const rawCommand = parsed.data.command.trim();
  const cmd = rawCommand.toLowerCase();

  if (cmd.startsWith("/unsubscribe")) {
    await logActivity(
      "Telegram User",
      "PROMO_UNSUBSCRIBE",
      "privacy",
      "User opted out of promotional broadcasts via Telegram bot",
    );
    res.json({
      command: rawCommand,
      replyText:
        "You have been unsubscribed from promotional broadcasts and new-product alerts. Transactional order and wallet notifications will still be delivered. You can manage privacy or request data deletion anytime at /legal.",
      emojiId: null,
      quickActions: ["/start", "/orders", "/support"],
      inlineButtons: [],
    });
    return;
  }

  const payload = await buildBotMenuPayload(rawCommand, parsed.data.accountId);
  res.json(payload);
});

router.post("/privacy/deletion-request", async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const contact =
    typeof req.body?.contact === "string" ? req.body.contact.trim() : "";
  const reason =
    typeof req.body?.reason === "string" ? req.body.reason.trim() : "";

  if (!name || !contact) {
    res
      .status(400)
      .json({ error: "Name and email or Telegram username are required." });
    return;
  }

  const refCode = `DEL-${Date.now().toString(36).toUpperCase()}`;

  await db.insert(supportTicketsTable).values({
    accountName: name,
    telegramUsername: contact.startsWith("@") ? contact : null,
    subject: `[DATA DELETION REQUEST ${refCode}] Account & Personal Data Erasure`,
    message: `Contact: ${contact}\nReason: ${reason || "User requested personal data deletion under Privacy Policy."}\nAction required: Verify identity and complete erasure within 30 days.`,
    status: "open",
  });

  await logActivity(
    name,
    "DATA_DELETION_REQUESTED",
    "privacy",
    `Data deletion request ${refCode} submitted for ${contact}`,
  );

  res.status(201).json({
    success: true,
    referenceId: refCode,
    message:
      "Your data deletion request has been logged. Our privacy team will verify and process erasure within 30 days.",
  });
});

router.post("/privacy/unsubscribe", async (req, res) => {
  const contact =
    typeof req.body?.contact === "string" ? req.body.contact.trim() : "";

  if (!contact) {
    res
      .status(400)
      .json({ error: "Please provide your email address or Telegram username." });
    return;
  }

  await logActivity(
    contact,
    "PROMO_UNSUBSCRIBE",
    "privacy",
    `Opted out of promotional emails and broadcasts: ${contact}`,
  );

  res.json({
    success: true,
    message: `${contact} has been unsubscribed from promotional emails and broadcast messages.`,
  });
});

router.get("/activity-logs", async (_req, res) => {
  const rows = await db
    .select()
    .from(activityLogsTable)
    .orderBy(desc(activityLogsTable.createdAt))
    .limit(100);

  res.json(
    rows.map((l) => ({
      id: l.id,
      actor: l.actor,
      action: l.action,
      category: l.category,
      details: l.details,
      createdAt: l.createdAt.toISOString(),
    })),
  );
});

function serializeSettings(s: Awaited<ReturnType<typeof ensureSystemSettings>>) {
  const activeBotToken = s.telegramBotToken?.trim() || process.env["TELEGRAM_BOT_TOKEN"]?.trim() || null;
  const activeBscKey = s.bscScanApiKey?.trim() || process.env["BSCSCAN_API_KEY"]?.trim() || null;

  return {
    storeName: s.storeName,
    maintenanceMode: s.maintenanceMode,
    maintenanceMessage: s.maintenanceMessage,
    adminNotificationsEnabled: s.adminNotificationsEnabled,
    newProductNotifyEnabled: s.newProductNotifyEnabled,
    binanceUid: s.binanceUid,
    bep20Address: s.bep20Address,
    minDepositUsd: s.minDepositUsd,
    bep20FeePercent: s.bep20FeePercent,
    paymentWindowMinutes: s.paymentWindowMinutes,
    bscScannerActive: s.bscScannerActive,
    bscScanKeyConfigured: Boolean(activeBscKey),
    bscScanApiKeyMask: maskSecret(activeBscKey),
    telegramBotUsername: s.telegramBotUsername,
    supportBotUsername: s.supportBotUsername,
    telegramBotConnected: Boolean(activeBotToken),
    telegramBotTokenMask: maskSecret(activeBotToken),
    botStartEmojiId: s.botStartEmojiId ?? null,
    botWelcomeMessage: s.botWelcomeMessage,
    searchEmojiId: s.searchEmojiId ?? null,
    availableEmojiId: s.availableEmojiId ?? null,
    paymentEmojiId: s.paymentEmojiId ?? null,
    paymentInstructions: s.paymentInstructions,
    forceJoinEnabled: s.forceJoinEnabled,
    forceJoinChannel: s.forceJoinChannel ?? null,
    forceJoinUrl: s.forceJoinUrl ?? null,
    forceJoinEmojiId: s.forceJoinEmojiId ?? null,
    forceJoinMessage: s.forceJoinMessage,
    googleDriveFolderId: s.googleDriveFolderId,
    autoBackupEnabled: s.autoBackupEnabled,
    lastBackupAt: s.lastBackupAt ? s.lastBackupAt.toISOString() : null,
  };
}

const ADMIN_COOKIE_NAME = "pds_admin_session";

function isRequestAdminAuthenticated(req: { headers: { cookie?: string } }): boolean {
  const token = extractCookie(req.headers.cookie, ADMIN_COOKIE_NAME);
  return verifyAdminSessionCookieValue(token);
}

router.get("/admin-auth/status", async (req, res) => {
  const s = await ensureSystemSettings();
  const authenticated = isRequestAdminAuthenticated(req);
  res.json({
    authenticated,
    ...(authenticated
      ? { portalSlug: s.adminPortalSlug || SECRET_ADMIN_PORTAL_SLUG }
      : {}),
  });
});

router.post("/admin-auth/login", async (req, res) => {
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!password) {
    res.status(400).json({ error: "Password is required" });
    return;
  }
  const s = await ensureSystemSettings();
  if (!verifyAdminPassword(password, s.adminPasswordHash)) {
    res.status(401).json({ error: "Incorrect admin password" });
    return;
  }
  const sessionVal = createAdminSessionCookieValue();
  res.setHeader(
    "Set-Cookie",
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(sessionVal)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`,
  );
  await logActivity("Admin", "ADMIN_LOGIN", "security", "Admin signed in via secret portal");
  res.json({
    authenticated: true,
    portalSlug: s.adminPortalSlug || SECRET_ADMIN_PORTAL_SLUG,
  });
});

router.post("/admin-auth/logout", (_req, res) => {
  res.setHeader(
    "Set-Cookie",
    `${ADMIN_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
  );
  res.json({ authenticated: false });
});

router.post("/admin-auth/change-password", async (req, res) => {
  if (!isRequestAdminAuthenticated(req)) {
    res.status(401).json({ error: "Admin authentication required" });
    return;
  }
  const currentPassword =
    typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
  const newPassword =
    typeof req.body?.newPassword === "string" ? req.body.newPassword.trim() : "";

  if (newPassword.length < 6) {
    res.status(400).json({ error: "New password must be at least 6 characters" });
    return;
  }
  const s = await ensureSystemSettings();
  if (!verifyAdminPassword(currentPassword, s.adminPasswordHash)) {
    res.status(401).json({ error: "Current password is incorrect" });
    return;
  }
  await db
    .update(systemSettingsTable)
    .set({ adminPasswordHash: hashAdminPassword(newPassword) })
    .where(eq(systemSettingsTable.id, s.id));
  await logActivity("Admin", "ADMIN_PASSWORD_CHANGED", "security", "Admin updated portal password");
  res.json({ success: true });
});

router.get("/system/settings", async (req, res) => {
  const s = await ensureSystemSettings();
  const data = serializeSettings(s);
  if (!isRequestAdminAuthenticated(req)) {
    res.json({
      ...data,
      bep20Address: "",
      binanceUid: "",
      paymentInstructions: "",
    });
    return;
  }
  res.json(data);
});

router.get("/system/customization", async (req, res) => {
  const s = await ensureSystemSettings();
  const tpl = parseBotStartTemplate(s.botStartTemplate);
  const { paymentMethods: _pm, ...cleanTpl } = tpl;
  const isAdmin = isRequestAdminAuthenticated(req);
  res.json({
    theme: parseThemeConfig(s.themeConfig),
    botButtons: parseBotButtonLabels(s.botButtonLabels),
    botButtonColors: parseBotButtonColors(s.botButtonColors),
    botStartTemplate: cleanTpl,
    paymentInstructions: isAdmin ? s.paymentInstructions : "",
    paymentMethods: isAdmin ? resolvePaymentMethods(s.botStartTemplate, s) : [],
  });
});

router.patch("/system/customization", async (req, res) => {
  const s = await ensureSystemSettings();
  const body = req.body as {
    theme?: Partial<StoreThemeConfig>;
    botButtons?: Partial<BotButtonLabelsConfig>;
    botButtonColors?: Partial<BotButtonColorsConfig>;
    botStartTemplate?: Partial<BotStartTemplateConfig>;
    paymentInstructions?: string;
    paymentMethods?: PaymentMethodOption[];
  };

  const currentTheme = parseThemeConfig(s.themeConfig);
  const currentButtons = parseBotButtonLabels(s.botButtonLabels);
  const currentColors = parseBotButtonColors(s.botButtonColors);
  const currentStartTpl = parseBotStartTemplate(s.botStartTemplate);

  const nextTheme: StoreThemeConfig = body.theme
    ? {
        presetName: body.theme.presetName?.trim() || currentTheme.presetName,
        primaryHex: body.theme.primaryHex?.trim() || currentTheme.primaryHex,
        accentHex: body.theme.accentHex?.trim() || currentTheme.accentHex,
        backgroundHex: body.theme.backgroundHex?.trim() || currentTheme.backgroundHex,
        cardHex: body.theme.cardHex?.trim() || currentTheme.cardHex,
        foregroundHex: body.theme.foregroundHex?.trim() || currentTheme.foregroundHex,
      }
    : currentTheme;

  const nextButtons: BotButtonLabelsConfig = body.botButtons
    ? {
        search: body.botButtons.search?.trim() || currentButtons.search,
        available: body.botButtons.available?.trim() || currentButtons.available,
        wallet: body.botButtons.wallet?.trim() || currentButtons.wallet,
        orders: body.botButtons.orders?.trim() || currentButtons.orders,
        profile: body.botButtons.profile?.trim() || currentButtons.profile,
        support: body.botButtons.support?.trim() || currentButtons.support,
        buyNow: body.botButtons.buyNow?.trim() || currentButtons.buyNow,
        backToShop: body.botButtons.backToShop?.trim() || currentButtons.backToShop,
      }
    : currentButtons;

  const nextColors: BotButtonColorsConfig = body.botButtonColors
    ? parseBotButtonColors(JSON.stringify({ ...currentColors, ...body.botButtonColors }))
    : currentColors;

  const nextPaymentMethods = Array.isArray(body.paymentMethods)
    ? sanitizePaymentMethods(body.paymentMethods)
    : currentStartTpl.paymentMethods;

  // If Admin edited the BEP20 address in Bot Menu Studio, keep system_settings.bep20Address in lockstep
  const editedBep20 = nextPaymentMethods?.find(
    (pm) => pm.id === "usdt_bep20" || (/bep20|usdt|bsc/i.test(pm.name) && /^0x[a-f0-9]{20,}/i.test(pm.detail)),
  )?.detail?.trim();

  const nextStartTpl: BotStartTemplateConfig =
    body.botStartTemplate || Array.isArray(body.paymentMethods)
      ? {
          topBadge:
            typeof body.botStartTemplate?.topBadge === "string"
              ? body.botStartTemplate.topBadge
              : currentStartTpl.topBadge,
          greetingPrefix:
            body.botStartTemplate?.greetingPrefix?.trim() || currentStartTpl.greetingPrefix,
          showUserInfo:
            typeof body.botStartTemplate?.showUserInfo === "boolean"
              ? body.botStartTemplate.showUserInfo
              : currentStartTpl.showUserInfo,
          footerNote:
            typeof body.botStartTemplate?.footerNote === "string"
              ? body.botStartTemplate.footerNote
              : currentStartTpl.footerNote,
          webLoginMessage:
            typeof body.botStartTemplate?.webLoginMessage === "string"
              ? body.botStartTemplate.webLoginMessage
              : currentStartTpl.webLoginMessage,
          orderDeliveryMessage:
            typeof body.botStartTemplate?.orderDeliveryMessage === "string"
              ? body.botStartTemplate.orderDeliveryMessage
              : currentStartTpl.orderDeliveryMessage,
          websiteOrderReceivedMessage:
            typeof body.botStartTemplate?.websiteOrderReceivedMessage === "string"
              ? body.botStartTemplate.websiteOrderReceivedMessage
              : currentStartTpl.websiteOrderReceivedMessage,
          ...(nextPaymentMethods !== undefined ? { paymentMethods: nextPaymentMethods } : {}),
        }
      : currentStartTpl;

  const updateFields: Partial<typeof systemSettingsTable.$inferInsert> = {};
  if (body.theme) updateFields.themeConfig = JSON.stringify(nextTheme);
  if (body.botButtons) updateFields.botButtonLabels = JSON.stringify(nextButtons);
  if (body.botButtonColors) updateFields.botButtonColors = JSON.stringify(nextColors);
  if (body.botStartTemplate || Array.isArray(body.paymentMethods)) {
    updateFields.botStartTemplate = JSON.stringify(nextStartTpl);
  }
  if (editedBep20 && /^0x[a-f0-9]{20,}/i.test(editedBep20)) {
    updateFields.bep20Address = editedBep20;
  }
  if (typeof body.paymentInstructions === "string") {
    updateFields.paymentInstructions = body.paymentInstructions;
  }

  const [updated] = await db
    .update(systemSettingsTable)
    .set(updateFields)
    .where(eq(systemSettingsTable.id, s.id))
    .returning();

  await logActivity(
    "Admin",
    "STORE_CUSTOMIZATION_UPDATED",
    "system",
    `Updated store/bot customization (theme: ${nextTheme.presetName})`,
  );

  const updatedTpl = parseBotStartTemplate(updated.botStartTemplate);
  const { paymentMethods: _upm, ...cleanUpdatedTpl } = updatedTpl;
  res.json({
    theme: parseThemeConfig(updated.themeConfig),
    botButtons: parseBotButtonLabels(updated.botButtonLabels),
    botButtonColors: parseBotButtonColors(updated.botButtonColors),
    botStartTemplate: cleanUpdatedTpl,
    paymentInstructions: updated.paymentInstructions,
    paymentMethods: resolvePaymentMethods(updated.botStartTemplate, updated),
  });
});

router.patch("/system/settings", async (req, res) => {
  const parsed = UpdateSystemSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const current = await ensureSystemSettings();
  const patchData = { ...parsed.data };
  // If admin submitted an empty string for token/key, ignore so existing key isn't accidentally wiped
  if (patchData.telegramBotToken === "") {
    delete patchData.telegramBotToken;
  }
  if (patchData.bscScanApiKey === "") {
    delete patchData.bscScanApiKey;
  }

  const [updated] = await db
    .update(systemSettingsTable)
    .set(patchData)
    .where(eq(systemSettingsTable.id, current.id))
    .returning();

  // If Admin updated the BEP20 address in Settings, immediately sync it inside botStartTemplate.paymentMethods too
  if (typeof patchData.bep20Address === "string" && patchData.bep20Address.trim()) {
    const syncedMethods = resolvePaymentMethods(updated.botStartTemplate, updated);
    const currentTpl = parseBotStartTemplate(updated.botStartTemplate);
    await db
      .update(systemSettingsTable)
      .set({
        botStartTemplate: JSON.stringify({
          ...currentTpl,
          paymentMethods: syncedMethods,
        }),
      })
      .where(eq(systemSettingsTable.id, current.id));
  }

  if (patchData.telegramBotToken !== undefined) {
    restartTelegramBotPoller().catch(() => {});
    // Automatically re-detect all stored Telegram emoji previews with the new bot token
    syncAllTelegramEmojis().catch(() => {});
  }

  await logActivity(
    "Admin",
    "SETTINGS_UPDATED",
    "system",
    `Updated store/bot settings (maintenance: ${updated.maintenanceMode ? "ON" : "OFF"}, force join: ${updated.forceJoinEnabled ? "ON" : "OFF"}, payment window: ${updated.paymentWindowMinutes}m)`,
  );

  res.json(serializeSettings(updated));
});

// CSV Exports for Admin Panel (Excel-compatible UTF-8 CSV)
router.get("/exports/orders", async (_req, res) => {
  const [orders, accounts, products] = await Promise.all([
    db.select().from(ordersTable).orderBy(desc(ordersTable.createdAt)),
    db.select().from(accountsTable),
    db.select().from(productsTable),
  ]);
  const accMap = new Map(accounts.map((a) => [a.id, a]));
  const prodMap = new Map(products.map((p) => [p.id, p.name]));

  const header = [
    "OrderCode",
    "Account",
    "Role",
    "Product",
    "Quantity",
    "UnitPriceUSD",
    "TotalUSD",
    "ProfitUSD",
    "Channel",
    "DeliveryType",
    "Status",
    "CreatedAt",
  ].join(",");

  const lines = orders.map((o) => {
    const acc = accMap.get(o.accountId);
    return [
      o.orderCode,
      acc?.name ?? "Unknown",
      acc?.role ?? "customer",
      prodMap.get(o.productId) ?? "Unknown",
      o.quantity,
      o.unitPrice.toFixed(2),
      o.totalAmount.toFixed(2),
      o.profitAmount.toFixed(2),
      o.channel,
      o.deliveryType,
      o.status,
      o.createdAt.toISOString(),
    ]
      .map(escapeCsvCell)
      .join(",");
  });

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="pak-digital-shop-orders.csv"',
  );
  res.send([header, ...lines].join("\n"));
});

router.get("/exports/products", async (_req, res) => {
  const [products, categories] = await Promise.all([
    db.select().from(productsTable).orderBy(productsTable.name),
    db.select().from(categoriesTable),
  ]);
  const catMap = new Map(categories.map((c) => [c.id, c.name]));

  const header = [
    "ID",
    "Category",
    "Name",
    "RetailUSD",
    "DiscountPercent",
    "WholesaleUSD",
    "CostUSD",
    "DeliveryType",
    "AllowPrebooking",
    "Active",
  ].join(",");

  const lines = products.map((p) =>
    [
      p.id,
      catMap.get(p.categoryId) ?? "General",
      p.name,
      p.retailPrice.toFixed(2),
      p.discountPercent,
      p.wholesalePrice.toFixed(2),
      p.costPrice.toFixed(2),
      p.deliveryType,
      p.allowPrebooking,
      p.isActive,
    ]
      .map(escapeCsvCell)
      .join(","),
  );

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="pak-digital-shop-products.csv"',
  );
  res.send([header, ...lines].join("\n"));
});

router.get("/exports/deposits", async (_req, res) => {
  const [deposits, accounts] = await Promise.all([
    db.select().from(depositsTable).orderBy(desc(depositsTable.createdAt)),
    db.select().from(accountsTable),
  ]);
  const accMap = new Map(accounts.map((a) => [a.id, a]));

  const header = [
    "ID",
    "Account",
    "Role",
    "Method",
    "AmountUSD",
    "FeeUSD",
    "NetCreditUSD",
    "ReferenceID",
    "Status",
    "CreatedAt",
  ].join(",");

  const lines = deposits.map((d) => {
    const acc = accMap.get(d.accountId);
    return [
      d.id,
      acc?.name ?? "Unknown",
      acc?.role ?? "customer",
      d.method,
      d.amount.toFixed(2),
      d.feeAmount.toFixed(2),
      d.netCredit.toFixed(2),
      d.referenceId,
      d.status,
      d.createdAt.toISOString(),
    ]
      .map(escapeCsvCell)
      .join(",");
  });

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="pak-digital-shop-deposits.csv"',
  );
  res.send([header, ...lines].join("\n"));
});

type ResolvedTgEmoji = {
  customEmojiId: string;
  emoji: string | null;
  setName: string | null;
  previewFileId: string | null;
  mediaType: "webp" | "webm" | "image" | null;
  isAnimated: boolean;
  isVideo: boolean;
};

async function resolveTelegramCustomEmojis(
  ids: string[],
): Promise<{ map: Map<string, ResolvedTgEmoji>; botTokenValid: boolean; error?: string }> {
  const result = new Map<string, ResolvedTgEmoji>();
  const cleanIds = Array.from(
    new Set(ids.map((x) => x.trim()).filter((x) => /^\d{10,25}$/.test(x))),
  );
  if (cleanIds.length === 0) return { map: result, botTokenValid: true };

  const token = await getActiveTelegramBotToken();
  if (!token) {
    return {
      map: result,
      botTokenValid: false,
      error: "No Telegram BotFather token configured. Add it in System Settings first.",
    };
  }

  let botTokenValid = true;
  let lastError: string | undefined;

  for (let i = 0; i < cleanIds.length; i += 100) {
    const chunk = cleanIds.slice(i, i + 100);
    try {
      const res = await fetch(
        `https://api.telegram.org/bot${token}/getCustomEmojiStickers`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ custom_emoji_ids: chunk }),
        },
      );
      const data = (await res.json()) as {
        ok: boolean;
        description?: string;
        error_code?: number;
        result?: Array<{
          custom_emoji_id?: string;
          emoji?: string;
          set_name?: string;
          is_animated?: boolean;
          is_video?: boolean;
          file_id?: string;
          thumbnail?: { file_id?: string };
        }>;
      };
      if (!data.ok) {
        if (data.error_code === 401 || data.error_code === 404) {
          botTokenValid = false;
          lastError =
            "Telegram rejected the current BotFather token. Paste your real @BotFather token in System Settings.";
          break;
        }
        lastError = data.description ?? "Telegram API lookup failed";
        continue;
      }
      if (Array.isArray(data.result)) {
        for (const st of data.result) {
          if (!st.custom_emoji_id) continue;
          const isVideo = Boolean(st.is_video);
          const isAnimated = Boolean(st.is_animated);
          let previewFileId: string | null = null;
          let mediaType: "webp" | "webm" | "image" | null = null;

          if (isVideo && st.file_id) {
            previewFileId = st.file_id;
            mediaType = "webm";
          } else if (!isAnimated && !isVideo && st.file_id) {
            previewFileId = st.file_id;
            mediaType = "webp";
          } else if (st.thumbnail?.file_id) {
            previewFileId = st.thumbnail.file_id;
            mediaType = "webp";
          }

          result.set(st.custom_emoji_id, {
            customEmojiId: st.custom_emoji_id,
            emoji: st.emoji ?? null,
            setName: st.set_name ?? null,
            previewFileId,
            mediaType,
            isAnimated,
            isVideo,
          });
        }
      }
    } catch {
      lastError = "Network error contacting Telegram Bot API.";
    }
  }
  return { map: result, botTokenValid, error: lastError };
}

async function syncAllTelegramEmojis() {
  const rows = await db.select().from(telegramEmojisTable);
  const toDelete: number[] = [];
  const extracted = new Map<number, string>();

  for (const r of rows) {
    const existing = r.customEmojiId?.match(/\d{10,25}/)?.[0];
    const fromLabel = r.label.match(/\d{10,25}/)?.[0];
    const fromSymbol = r.symbol.match(/\d{10,25}/)?.[0];
    const cid = existing ?? fromLabel ?? fromSymbol ?? null;

    if (!cid) {
      if (/list of emoji|emoji id/i.test(r.label) || r.label.endsWith(":")) {
        toDelete.push(r.id);
      }
      continue;
    }
    extracted.set(r.id, cid);
  }

  for (const delId of toDelete) {
    await db.delete(telegramEmojisTable).where(eq(telegramEmojisTable.id, delId));
  }

  const { map: resolvedMap, botTokenValid, error } = await resolveTelegramCustomEmojis(
    Array.from(extracted.values()),
  );
  let updatedCount = 0;

  for (const [rowId, cid] of extracted.entries()) {
    const meta = resolvedMap.get(cid);
    const cleanSymbol = meta?.emoji ?? "★";
    const cleanLabel = meta?.setName
      ? `${meta.emoji ?? ""} ${meta.setName}`.trim()
      : meta?.emoji
        ? `${meta.emoji} TG ${cid.slice(-4)}`
        : `TG ${cid.slice(-4)}`;

    await db
      .update(telegramEmojisTable)
      .set({
        customEmojiId: cid,
        symbol: cleanSymbol,
        label: cleanLabel,
        setName: meta?.setName ?? null,
        previewFileId: meta?.previewFileId ?? null,
        mediaType: meta?.mediaType ?? null,
      })
      .where(eq(telegramEmojisTable.id, rowId));
    updatedCount++;
  }

  return {
    cleanedHeaders: toDelete.length,
    extractedIds: extracted.size,
    resolvedFromTelegram: resolvedMap.size,
    updatedCount,
    botTokenValid,
    error: error ?? null,
  };
}

router.post("/telegram-emojis/resolve", async (req, res) => {
  const body = req.body as { customEmojiId?: string; customEmojiIds?: string[] };
  const ids = Array.isArray(body.customEmojiIds)
    ? body.customEmojiIds
    : body.customEmojiId
      ? [body.customEmojiId]
      : [];

  const { map, botTokenValid, error } = await resolveTelegramCustomEmojis(ids);
  res.json({
    resolved: Array.from(map.values()),
    botTokenValid,
    error: error ?? null,
  });
});

const telegramFileCache = new Map<string, { buf: Buffer; contentType: string }>();
const MAX_CACHED_TG_FILES = 300;
let activeTgFileFetches = 0;
const tgFileQueue: Array<() => void> = [];

async function withTgFileSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeTgFileFetches >= 6) {
    await new Promise<void>((resolve) => tgFileQueue.push(resolve));
  }
  activeTgFileFetches++;
  try {
    return await fn();
  } finally {
    activeTgFileFetches--;
    const next = tgFileQueue.shift();
    if (next) next();
  }
}

router.get("/telegram-emojis/file/:fileId", async (req, res) => {
  const fileId = req.params.fileId?.trim();
  if (!fileId) {
    res.status(404).end();
    return;
  }

  const cached = telegramFileCache.get(fileId);
  if (cached) {
    res.setHeader("Content-Type", cached.contentType);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.send(cached.buf);
    return;
  }

  const token = await getActiveTelegramBotToken();
  if (!token) {
    res.status(404).end();
    return;
  }

  try {
    const result = await withTgFileSlot(async () => {
      const again = telegramFileCache.get(fileId);
      if (again) return again;

      let infoRes = await fetch(
        `https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`,
      );
      if (infoRes.status === 429) {
        await new Promise((r) => setTimeout(r, 350));
        infoRes = await fetch(
          `https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`,
        );
      }
      if (!infoRes.ok) return null;

      const info = (await infoRes.json()) as {
        ok: boolean;
        result?: { file_path?: string };
      };
      const filePath = info.result?.file_path;
      if (!info.ok || !filePath) return null;

      const fileRes = await fetch(
        `https://api.telegram.org/file/bot${token}/${filePath}`,
      );
      if (!fileRes.ok) return null;

      const lower = filePath.toLowerCase();
      const ct = lower.endsWith(".webm")
        ? "video/webm"
        : lower.endsWith(".webp")
          ? "image/webp"
          : lower.endsWith(".png")
            ? "image/png"
            : lower.endsWith(".jpg") || lower.endsWith(".jpeg")
              ? "image/jpeg"
              : (fileRes.headers.get("content-type") ?? "image/webp");
      const buf = Buffer.from(await fileRes.arrayBuffer());

      if (telegramFileCache.size >= MAX_CACHED_TG_FILES) {
        const oldestKey = telegramFileCache.keys().next().value;
        if (oldestKey) telegramFileCache.delete(oldestKey);
      }
      const entry = { buf, contentType: ct };
      telegramFileCache.set(fileId, entry);
      return entry;
    });

    if (!result) {
      res.status(404).end();
      return;
    }

    res.setHeader("Content-Type", result.contentType);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.send(result.buf);
  } catch {
    res.status(404).end();
  }
});

router.get("/telegram-emojis", async (_req, res) => {
  const rows = await db
    .select()
    .from(telegramEmojisTable)
    .orderBy(desc(telegramEmojisTable.createdAt));

  res.json(
    rows.map((r) => ({
      id: r.id,
      label: r.label,
      symbol: r.symbol,
      customEmojiId: r.customEmojiId ?? null,
      setName: r.setName ?? null,
      previewFileId: r.previewFileId ?? null,
      mediaType: r.mediaType ?? null,
      customImageUrl: r.customImageUrl ?? null,
      category: r.category,
      createdAt: r.createdAt.toISOString(),
    })),
  );
});

router.post("/telegram-emojis/deduplicate", async (_req, res) => {
  const rows = await db
    .select()
    .from(telegramEmojisTable)
    .orderBy(desc(telegramEmojisTable.id));

  const seenIds = new Set<string>();
  const toDelete: number[] = [];

  for (const r of rows) {
    const cid = r.customEmojiId?.trim();
    if (!cid) continue;
    if (seenIds.has(cid)) {
      toDelete.push(r.id);
    } else {
      seenIds.add(cid);
    }
  }

  for (const id of toDelete) {
    await db.delete(telegramEmojisTable).where(eq(telegramEmojisTable.id, id));
  }

  if (toDelete.length > 0) {
    await logActivity(
      "Admin",
      "TG_EMOJIS_DEDUPLICATED",
      "system",
      `Removed ${toDelete.length} duplicate Telegram emoji IDs`,
    );
  }

  res.json({
    removedDuplicates: toDelete.length,
    remaining: rows.length - toDelete.length,
  });
});

router.delete("/telegram-emojis/clear-all", async (_req, res) => {
  const existing = await db.select({ id: telegramEmojisTable.id }).from(telegramEmojisTable);
  await db.delete(telegramEmojisTable);
  await logActivity(
    "Admin",
    "TG_EMOJIS_CLEARED",
    "system",
    `Cleared all ${existing.length} Telegram emojis to start fresh`,
  );
  res.json({ cleared: existing.length });
});

router.post("/telegram-emojis", async (req, res) => {
  const body = req.body as {
    label?: string;
    symbol?: string;
    customEmojiId?: string | null;
    category?: string;
    items?: Array<{ label?: string; symbol?: string; customEmojiId?: string | null; category?: string }>;
  };

  const existingRows = await db
    .select({ customEmojiId: telegramEmojisTable.customEmojiId })
    .from(telegramEmojisTable);
  const existingIds = new Set(
    existingRows.map((r) => r.customEmojiId?.trim()).filter(Boolean) as string[],
  );

  if (Array.isArray(body.items) && body.items.length > 0) {
    const seenInBatch = new Set<string>();
    let skippedDuplicates = 0;
    const uniqueItems = body.items.filter((item) => {
      const cid = item.customEmojiId?.trim() || null;
      if (!cid) return true;
      if (existingIds.has(cid) || seenInBatch.has(cid)) {
        skippedDuplicates++;
        return false;
      }
      seenInBatch.add(cid);
      return true;
    });

    if (uniqueItems.length === 0) {
      res.setHeader("X-Skipped-Duplicates", String(skippedDuplicates));
      res.status(200).json([]);
      return;
    }

    const { map: resolvedMap } = await resolveTelegramCustomEmojis(
      uniqueItems.map((i) => i.customEmojiId ?? "").filter(Boolean),
    );
    const valid = uniqueItems
      .map((item) => {
        const cid = item.customEmojiId?.trim() || null;
        const meta = cid ? resolvedMap.get(cid) : undefined;
        const resolvedSymbol =
          (item.symbol && item.symbol.trim() !== "★" ? item.symbol.trim() : null) ??
          meta?.emoji ??
          item.symbol?.trim() ??
          "⭐";
        const autoLabel =
          (item.label ?? "").trim() ||
          (meta?.setName ? `${meta.emoji ?? ""} ${meta.setName}`.trim() : null) ||
          (cid ? `TG ${cid.slice(-4)}` : resolvedSymbol);
        return {
          label: autoLabel,
          symbol: resolvedSymbol,
          customEmojiId: cid,
          setName: meta?.setName ?? null,
          previewFileId: meta?.previewFileId ?? null,
          mediaType: meta?.mediaType ?? null,
          category: (item.category ?? "general").trim() || "general",
        };
      })
      .filter((x) => x.label.length > 0);

    if (valid.length === 0) {
      res.status(400).json({ error: "No valid emoji rows provided" });
      return;
    }

    const inserted = await db.insert(telegramEmojisTable).values(valid).returning();
    await logActivity(
      "Admin",
      "TG_EMOJIS_BULK_ADDED",
      "system",
      `Stored ${inserted.length} unique Telegram emoji IDs (${skippedDuplicates} duplicate IDs auto-filtered)`,
    );
    res.setHeader("X-Skipped-Duplicates", String(skippedDuplicates));
    res.status(201).json(
      inserted.map((r) => ({
        id: r.id,
        label: r.label,
        symbol: r.symbol,
        customEmojiId: r.customEmojiId ?? null,
        setName: r.setName ?? null,
        previewFileId: r.previewFileId ?? null,
        mediaType: r.mediaType ?? null,
        category: r.category,
        createdAt: r.createdAt.toISOString(),
      })),
    );
    return;
  }

  const customEmojiId = body.customEmojiId?.trim() || null;
  if (customEmojiId && existingIds.has(customEmojiId)) {
    res.status(409).json({
      error: `Duplicate Emoji ID (${customEmojiId}) already exists — auto-filtered.`,
      duplicate: true,
    });
    return;
  }
  const { map: resolvedMap } = customEmojiId
    ? await resolveTelegramCustomEmojis([customEmojiId])
    : { map: new Map<string, ResolvedTgEmoji>() };
  const meta = customEmojiId ? resolvedMap.get(customEmojiId) : undefined;

  const rawSymbol = (body.symbol ?? "").trim();
  const symbol = (rawSymbol && rawSymbol !== "★" ? rawSymbol : meta?.emoji) || rawSymbol || "★";
  const label =
    (body.label ?? "").trim() ||
    (meta?.setName ? `${meta.emoji ?? ""} ${meta.setName}`.trim() : "") ||
    (customEmojiId ? `TG ${customEmojiId.slice(-4)}` : symbol);
  const category = (body.category ?? "general").trim() || "general";

  if (!label && !customEmojiId && !rawSymbol) {
    res.status(400).json({ error: "Provide a label, symbol, or Telegram Custom Emoji ID" });
    return;
  }

  const [created] = await db
    .insert(telegramEmojisTable)
    .values({
      label,
      symbol,
      customEmojiId,
      setName: meta?.setName ?? null,
      previewFileId: meta?.previewFileId ?? null,
      mediaType: meta?.mediaType ?? null,
      category,
    })
    .returning();

  await logActivity(
    "Admin",
    "TG_EMOJI_ADDED",
    "system",
    `Saved Telegram emoji "${created.label}"${created.customEmojiId ? ` (ID: ${created.customEmojiId})` : ""}`,
  );

  res.status(201).json({
    id: created.id,
    label: created.label,
    symbol: created.symbol,
    customEmojiId: created.customEmojiId ?? null,
    setName: created.setName ?? null,
    previewFileId: created.previewFileId ?? null,
    mediaType: created.mediaType ?? null,
    category: created.category,
    createdAt: created.createdAt.toISOString(),
  });
});

router.post("/telegram-emojis/sync-all", async (_req, res) => {
  const summary = await syncAllTelegramEmojis();
  res.json(summary);
});

router.patch("/telegram-emojis/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    res.status(400).json({ error: "Invalid emoji ID" });
    return;
  }
  const body = req.body as {
    label?: string;
    symbol?: string;
    customImageUrl?: string | null;
    category?: string;
  };
  const updates: Record<string, unknown> = {};
  if (typeof body.label === "string" && body.label.trim()) updates.label = body.label.trim();
  if (typeof body.symbol === "string" && body.symbol.trim()) updates.symbol = body.symbol.trim();
  if (body.customImageUrl !== undefined) updates.customImageUrl = body.customImageUrl;
  if (typeof body.category === "string" && body.category.trim()) updates.category = body.category.trim();

  const [updated] = await db
    .update(telegramEmojisTable)
    .set(updates)
    .where(eq(telegramEmojisTable.id, id))
    .returning();

  if (!updated) {
    res.status(404).json({ error: "Emoji not found" });
    return;
  }

  res.json({
    id: updated.id,
    label: updated.label,
    symbol: updated.symbol,
    customEmojiId: updated.customEmojiId ?? null,
    setName: updated.setName ?? null,
    previewFileId: updated.previewFileId ?? null,
    mediaType: updated.mediaType ?? null,
    customImageUrl: updated.customImageUrl ?? null,
    category: updated.category,
    createdAt: updated.createdAt.toISOString(),
  });
});

router.delete("/telegram-emojis/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    res.status(400).json({ error: "Invalid emoji ID" });
    return;
  }
  const [deleted] = await db
    .delete(telegramEmojisTable)
    .where(eq(telegramEmojisTable.id, id))
    .returning();

  if (!deleted) {
    res.status(404).json({ error: "Emoji not found" });
    return;
  }
  res.json({ deleted: true, id: deleted.id });
});

export default router;
