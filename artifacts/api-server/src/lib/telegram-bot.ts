import { createHash } from "node:crypto";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import {
  db,
  accountsTable,
  productsTable,
  inventoryTable,
  ordersTable,
  depositsTable,
  walletTransactionsTable,
  systemSettingsTable,
  telegramEmojisTable,
  telegramProcessedUpdatesTable,
  telegramWebappLoginsTable,
  pool,
} from "@workspace/db";
import {
  computeEffectiveRetailPrice,
  ensureSystemSettings,
  formatTelegramCustomEmojis,
  generateOrderCode,
  getActiveTelegramBotToken,
  logActivity,
  parseBotButtonColors,
  parseBotButtonLabels,
  parseBotStartTemplate,
  renderTelegramTemplate,
  resolvePurchasePrice,
  formatProductDisplayWithEmoji,
  DEFAULT_WEB_LOGIN_MESSAGE,
  DEFAULT_ORDER_DELIVERY_MESSAGE,
  resolvePaymentMethods,
  sendTelegramMessage,
  roundMoney,
  sanitizeTelegramEmojiFallback,
  stripTelegramCustomEmojiTags,
  type BotButtonColorChoice,
  type PaymentMethodOption,
} from "./shop-helpers";
import { generateUniqueDepositAmount } from "./bsc-scanner";
import { logger } from "./logger";

export type TelegramButtonStyle = "primary" | "success" | "danger";

const TG_BTN_STYLES: TelegramButtonStyle[] = ["primary", "success", "danger"];

function pickAutoButtonStyle(seed: number): TelegramButtonStyle {
  const idx = Math.abs(Math.floor(seed + Math.random() * TG_BTN_STYLES.length)) % TG_BTN_STYLES.length;
  return TG_BTN_STYLES[idx];
}

function resolveButtonStyle(
  choice: BotButtonColorChoice | undefined,
  seed: number,
): TelegramButtonStyle | null {
  if (choice === "default") return null;
  if (choice === "primary" || choice === "success" || choice === "danger") {
    return choice;
  }
  return pickAutoButtonStyle(seed);
}

export interface InlineBtn {
  text: string;
  fallbackText?: string;
  callbackData: string;
  customEmojiId: string | null;
  url: string | null;
  webAppUrl?: string | null;
  style?: TelegramButtonStyle | null;
}

export interface BotMenuResult {
  command: string;
  replyText: string;
  emojiId: string | null;
  quickActions: string[];
  inlineButtons: InlineBtn[][];
}

function escapeHtmlText(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatPaymentMethodsBlock(methods: PaymentMethodOption[]): string {
  return methods
    .filter((m) => m.name.trim() || m.detail.trim())
    .map((m) => {
      const name = m.name.trim();
      const detail = m.detail.trim();
      if (name && detail) {
        return `• <b>${name}:</b> <code>${escapeHtmlText(detail)}</code>`;
      }
      if (name) return `• <b>${name}</b>`;
      return `• <code>${escapeHtmlText(detail)}</code>`;
    })
    .join("\n");
}

function renderPaymentInstructionsTemplate(opts: {
  template: string;
  address: string;
  amountText: string;
  windowMinutes: number;
  methodsBlock: string;
}): string {
  const addrHtml = opts.address?.trim()
    ? `<code>${escapeHtmlText(opts.address.trim())}</code>`
    : "";
  return opts.template
    .replace(/\u00a0/g, " ")
    .replace(/\{address\}/gi, addrHtml)
    .replace(/\{amount\}/gi, `<b>${escapeHtmlText(opts.amountText)}</b>`)
    .replace(/\{window\}/gi, `<b>${opts.windowMinutes} minutes</b>`)
    .replace(/\{methods\}/gi, opts.methodsBlock);
}

function tgEmoji(emojiId: string | null | undefined, fallback: string): string {
  const safeFallback = sanitizeTelegramEmojiFallback(fallback, "✨");
  if (emojiId && /^\d+$/.test(emojiId.trim())) {
    return `<tg-emoji emoji-id="${emojiId.trim()}">${safeFallback}</tg-emoji>`;
  }
  return safeFallback;
}

function formatButtonLabel(
  raw: string,
  explicitEmojiId?: string | null,
): { text: string; fallbackText: string; customEmojiId: string | null } {
  const normalized = raw.replace(/\u00a0/g, " ");
  let inlineId: string | null = null;

  const fallbackText = normalized
    .replace(/\[tg:(\d{10,25})(?:\|([^\]]+))?\]/g, (_m, id: string, sym?: string) => {
      if (!inlineId) inlineId = id;
      const safe = sanitizeTelegramEmojiFallback(sym, "⭐");
      return `${safe} `;
    })
    .replace(/<tg-emoji\s+emoji-id="(\d{10,25})">([^<]*)<\/tg-emoji>/g, (_m, id: string, sym?: string) => {
      if (!inlineId) inlineId = id;
      const safe = sanitizeTelegramEmojiFallback(sym, "⭐");
      return `${safe} `;
    })
    .replace(/\s+/g, " ")
    .trim();

  // Inline custom emoji inside the button label takes priority over legacy settings emoji ID
  const detectedId =
    inlineId ||
    (explicitEmojiId && /^\d+$/.test(explicitEmojiId.trim()) ? explicitEmojiId.trim() : null);

  // When icon_custom_emoji_id is attached, strip the first custom-emoji token from button text
  // so Telegram displays the animated premium icon cleanly without a duplicate Unicode emoji next to it.
  let consumedFirst = false;
  const cleanText = detectedId
    ? normalized
        .replace(/\[tg:(\d{10,25})(?:\|([^\]]+))?\]/g, (_m, _id: string, sym?: string) => {
          if (!consumedFirst) {
            consumedFirst = true;
            return "";
          }
          return `${sanitizeTelegramEmojiFallback(sym, "⭐")} `;
        })
        .replace(/<tg-emoji\s+emoji-id="(\d{10,25})">([^<]*)<\/tg-emoji>/g, (_m, _id: string, sym?: string) => {
          if (!consumedFirst) {
            consumedFirst = true;
            return "";
          }
          return `${sanitizeTelegramEmojiFallback(sym, "⭐")} `;
        })
        .replace(/\s+/g, " ")
        .trim()
    : fallbackText;

  return {
    text: cleanText || fallbackText || normalized.trim(),
    fallbackText: fallbackText || normalized.trim(),
    customEmojiId: detectedId,
  };
}

async function getProductsWithStock(account?: { role: string } | null) {
  const [products, inventory] = await Promise.all([
    db.select().from(productsTable).where(eq(productsTable.isActive, true)),
    db.select().from(inventoryTable),
  ]);
  const stockMap = new Map<number, number>();
  for (const i of inventory) {
    if (i.status === "available") {
      stockMap.set(i.productId, (stockMap.get(i.productId) ?? 0) + 1);
    }
  }
  return products.map((p) => ({
    ...p,
    stockCount: stockMap.get(p.id) ?? 0,
    effectivePrice: resolvePurchasePrice(p, account),
  }));
}

export async function buildBotMenuPayload(
  rawCommand: string,
  accountId?: number,
): Promise<BotMenuResult> {
  const cmd = rawCommand.trim();
  const lower = cmd.toLowerCase();
  const settings = await ensureSystemSettings();
  const btnLabels = parseBotButtonLabels(settings.botButtonLabels);
  const btnColors = parseBotButtonColors(settings.botButtonColors);
  const startTpl = parseBotStartTemplate(settings.botStartTemplate);

  if (settings.maintenanceMode) {
    return {
      command: cmd,
      replyText: `Maintenance Mode Active:\n${settings.maintenanceMessage}`,
      emojiId: settings.botStartEmojiId ?? null,
      quickActions: ["/start", "/support"],
      inlineButtons: [],
    };
  }

  let account = null;
  if (accountId) {
    const rows = await db
      .select()
      .from(accountsTable)
      .where(eq(accountsTable.id, accountId));
    account = rows[0] ?? null;
  }

  // Force Join preview command
  if (lower === "/forcejoin" || (lower === "/start" && settings.forceJoinEnabled && !account)) {
    return {
      command: cmd,
      replyText: `${settings.forceJoinMessage}\n\nChannel: ${settings.forceJoinChannel ?? "@PakDigitalShopOfficial"}`,
      emojiId: settings.forceJoinEmojiId ?? null,
      quickActions: ["/shop", "/start"],
      inlineButtons: [
        [
          {
            text: `Join ${settings.forceJoinChannel ?? "Official Channel"}`,
            callbackData: "join_channel",
            customEmojiId: settings.forceJoinEmojiId ?? null,
            url: settings.forceJoinUrl ?? "https://t.me/",
          },
        ],
        [
          {
            text: "I Joined — Continue to Shop",
            callbackData: "/shop",
            customEmojiId: settings.availableEmojiId ?? null,
            url: null,
          },
        ],
      ],
    };
  }

  // Product detail callback: prod:<id>
  if (lower.startsWith("prod:")) {
    const prodId = Number(lower.split(":")[1]);
    const items = await getProductsWithStock(account);
    const p = items.find((x) => x.id === prodId);
    if (!p) {
      return {
        command: cmd,
        replyText: "Product not found or currently unavailable.",
        emojiId: null,
        quickActions: ["/shop"],
        inlineButtons: [],
      };
    }

    const buyBtn = formatButtonLabel(
      `${btnLabels.buyNow} ($${p.effectivePrice.toFixed(2)} USDT)`,
      p.customEmojiId ?? settings.paymentEmojiId ?? null,
    );
    const backBtn = formatButtonLabel(btnLabels.backToShop, settings.availableEmojiId ?? null);

    const hasNameEmoji = /\[tg:\d{10,25}|<tg-emoji\s+emoji-id="\d{10,25}"/.test(p.name);
    return {
      command: cmd,
      replyText: `<b>${p.name}</b>\n\n${p.description || "Instant digital delivery."}\n\n💰 Price: <b>$${p.effectivePrice.toFixed(2)} USDT</b>${p.discountPercent > 0 ? ` (${p.discountPercent}% OFF)` : ""}\n📦 Available Stock: <b>${p.stockCount}</b>\n⚡ Delivery: ${p.deliveryType === "auto" ? "Instant Auto-Delivery" : "Manual Fulfillment"}`,
      emojiId: hasNameEmoji ? null : (p.customEmojiId ?? null),
      quickActions: ["/shop", "/wallet"],
      inlineButtons: [
        [
          {
            text: buyBtn.text,
            callbackData: `buy:${p.id}`,
            customEmojiId: buyBtn.customEmojiId,
            url: null,
          },
        ],
        [
          {
            text: backBtn.text,
            callbackData: "/shop",
            customEmojiId: backBtn.customEmojiId,
            url: null,
          },
        ],
      ],
    };
  }

  // Instant buy callback: buy:<id>
  if (lower.startsWith("buy:")) {
    const prodId = Number(lower.split(":")[1]);
    if (!account) {
      return {
        command: cmd,
        replyText: "Please register or select an active customer account first to purchase.",
        emojiId: settings.paymentEmojiId ?? null,
        quickActions: ["/wallet", "/shop"],
        inlineButtons: [],
      };
    }

    const items = await getProductsWithStock(account);
    const p = items.find((x) => x.id === prodId);
    if (!p) {
      return {
        command: cmd,
        replyText: "Product not found.",
        emojiId: null,
        quickActions: ["/shop"],
        inlineButtons: [],
      };
    }

    if (account.walletBalance < p.effectivePrice) {
      return {
        command: cmd,
        replyText: `Insufficient wallet balance ($${account.walletBalance.toFixed(2)} USDT). You need $${p.effectivePrice.toFixed(2)} USDT.\nTap below to generate a 5-minute BEP20 payment invoice:`,
        emojiId: settings.paymentEmojiId ?? null,
        quickActions: ["/wallet", "/shop"],
        inlineButtons: [
          [
            {
              text: `Deposit $${roundMoney(p.effectivePrice - account.walletBalance).toFixed(2)} USDT (BEP20)`,
              callbackData: `dep:${roundMoney(p.effectivePrice - account.walletBalance)}`,
              customEmojiId: settings.paymentEmojiId ?? null,
              url: null,
            },
          ],
        ],
      };
    }

    let status: "pending" | "delivered" = "pending";
    let payload: string | null = null;
    if (p.deliveryType === "auto") {
      const stock = await db
        .select()
        .from(inventoryTable)
        .where(and(eq(inventoryTable.productId, p.id), eq(inventoryTable.status, "available")))
        .limit(1);
      if (stock.length > 0) {
        status = "delivered";
        payload = stock[0].credentialPayload;
        const orderCode = generateOrderCode();
        const [order] = await db
          .insert(ordersTable)
          .values({
            orderCode,
            accountId: account.id,
            productId: p.id,
            quantity: 1,
            unitPrice: p.effectivePrice,
            totalAmount: p.effectivePrice,
            profitAmount: roundMoney(p.effectivePrice - p.costPrice),
            channel: "telegram",
            deliveryType: "auto",
            status: "delivered",
            deliveredPayload: payload,
            deliveredAt: new Date(),
          })
          .returning();

        await db
          .update(inventoryTable)
          .set({ status: "assigned", assignedOrderId: order.id })
          .where(eq(inventoryTable.id, stock[0].id));

        const newBal = roundMoney(account.walletBalance - p.effectivePrice);
        await db
          .update(accountsTable)
          .set({ walletBalance: newBal, totalSpent: roundMoney(account.totalSpent + p.effectivePrice) })
          .where(eq(accountsTable.id, account.id));

        await db.insert(walletTransactionsTable).values({
          accountId: account.id,
          type: "purchase",
          amount: -p.effectivePrice,
          balanceAfter: newBal,
          description: `Telegram Order ${orderCode}: 1x ${p.name}`,
        });

        const deliveryTpl = parseBotStartTemplate(settings.botStartTemplate);
        const deliveryHtml = renderTelegramTemplate(
          deliveryTpl.orderDeliveryMessage || DEFAULT_ORDER_DELIVERY_MESSAGE,
          {
            product: formatProductDisplayWithEmoji(p),
            orderCode,
            quantity: 1,
            amount: `$${p.effectivePrice.toFixed(2)} USDT`,
            name: account.name,
            credentials: payload,
            balance: `$${newBal.toFixed(2)} USDT`,
          },
        );
        return {
          command: cmd,
          replyText: deliveryHtml,
          emojiId: null,
          quickActions: ["/shop", "/orders"],
          inlineButtons: [
            [{ text: "Back to Products", callbackData: "/shop", customEmojiId: settings.availableEmojiId ?? null, url: null }],
          ],
        };
      }
    }

    return {
      command: cmd,
      replyText: "Currently out of instant stock. Please try another item or check back soon.",
      emojiId: null,
      quickActions: ["/shop"],
      inlineButtons: [],
    };
  }

  // Attach a transaction to the authenticated buyer's own invoice.
  if (lower.startsWith("/tx ")) {
    const parts = cmd.split(/\s+/);
    const invoiceRef = parts[1] ?? "";
    const hash = parts[2] ?? "";
    const [invoice] = account && /^0x[a-f0-9]{64}$/i.test(hash)
      ? await db.select().from(depositsTable).where(and(
          eq(depositsTable.referenceId, invoiceRef),
          eq(depositsTable.accountId, account.id),
          eq(depositsTable.status, "pending"),
        )).limit(1)
      : [];
    if (invoice) {
      await db.update(depositsTable).set({ txHash: hash }).where(eq(depositsTable.id, invoice.id));
    }
    return {
      command: cmd,
      replyText: invoice
        ? "Transaction submitted for on-chain verification. No extra amount is required."
        : "Use /tx INVOICE_REFERENCE 0xTRANSACTION_HASH with your pending invoice.",
      emojiId: null,
      quickActions: ["/wallet"],
      inlineButtons: [],
    };
  }

  // Prompt user to enter any custom / random deposit amount
  if (lower === "dep:custom" || lower === "/deposit") {
    return {
      command: cmd,
      replyText:
        `💵 <b>Deposit Other / Custom Amount</b>\n\n` +
        `Type and send <b>any USDT amount</b> you want to deposit (minimum <b>$0.10 USDT</b>, no maximum limit).\n\n` +
        `Example: <code>/deposit 12.50</code> or simply send <code>12.50</code>`,
      emojiId: settings.paymentEmojiId ?? null,
      quickActions: ["/wallet", "/shop"],
      inlineButtons: [
        [{ text: "Back to Wallet", callbackData: "/wallet", customEmojiId: settings.paymentEmojiId ?? null, url: null }],
      ],
    };
  }

  // Generate a unique specific BEP20 wallet deposit invoice: dep:<amount> or /deposit <amount> or plain number
  const cleanNumCandidate = lower
    .replace(/^(?:dep:|\/deposit\s+|deposit\s+)/i, "")
    .replace(/usdt/gi, "")
    .replace(/^\$/, "")
    .trim();
  const customDepositMatch =
    lower.startsWith("dep:") ||
    lower.startsWith("/deposit ") ||
    lower.startsWith("deposit ") ||
    /^\d+(?:\.\d{1,4})?$/.test(cleanNumCandidate)
      ? cleanNumCandidate
      : null;

  if (customDepositMatch !== null) {
    const parsedAmt = Number(customDepositMatch);
    if (!Number.isFinite(parsedAmt) || parsedAmt < 0.1) {
      return {
        command: cmd,
        replyText: "Minimum deposit is <b>$0.10 USDT</b>. Please send a valid amount (e.g. <code>5</code> or <code>12.50</code>).",
        emojiId: settings.paymentEmojiId ?? null,
        quickActions: ["/wallet"],
        inlineButtons: [],
      };
    }
    const base = roundMoney(parsedAmt);
    if (!account) {
      return {
        command: cmd,
        replyText: "Select or register a customer account first to generate a BEP20 deposit invoice.",
        emojiId: settings.paymentEmojiId ?? null,
        quickActions: ["/wallet"],
        inlineButtons: [],
      };
    }

    const exactAmount = await generateUniqueDepositAmount(base);
    const feeAmount = 0;
    const netCredit = exactAmount;
    const expiresAt = new Date(Date.now() + settings.paymentWindowMinutes * 60 * 1000);

    const referenceId = `INV-${Date.now().toString(36).toUpperCase()}`;
    await db.insert(depositsTable).values({
      accountId: account.id,
      method: "usdt_bep20",
      amount: base,
      exactAmount,
      feeAmount,
      netCredit,
      referenceId,
      status: "pending",
      expiresAt,
      verificationNote: `Custom wallet deposit · Specific target: ${exactAmount.toFixed(2)} USDT (±$0.05 auto-confirm within ${settings.paymentWindowMinutes} mins).`,
    });

    const paymentMethods = resolvePaymentMethods(settings.botStartTemplate, settings);
    const methodsBlock = formatPaymentMethodsBlock(paymentMethods);
    const renderedInstructions = renderPaymentInstructionsTemplate({
      template: settings.paymentInstructions,
      address: settings.bep20Address,
      amountText: `${exactAmount.toFixed(2)} USDT`,
      windowMinutes: settings.paymentWindowMinutes,
      methodsBlock,
    });
    const hasAddressInTpl = /\{address\}/i.test(settings.paymentInstructions);
    const hasMethodsInTpl = /\{methods\}/i.test(settings.paymentInstructions);

    const exactLabel = Number.isInteger(Math.round(exactAmount * 1000) / 10)
      ? exactAmount.toFixed(2)
      : exactAmount.toFixed(3);
    const liveAddr = settings.bep20Address?.trim() ?? "";
    const invoiceParts: string[] = [
      `<b>⚡ USDT (BEP20) DEPOSIT INVOICE</b>\n` +
        `Invoice ID: <code>${referenceId}</code>\n\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `💰 <b>PAY THIS EXACT AMOUNT:</b>\n` +
        `👉 <code>${exactLabel} USDT</code>\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `<i>(Tap the amount above to copy · Valid for ${settings.paymentWindowMinutes} mins · 0% fee · Auto-confirms even with tiny ±$0.01 rounding)</i>`,
    ];
    if (liveAddr) {
      invoiceParts.push(`🏦 <b>USDT (BEP20) Address (Tap to Copy):</b>\n<code>${escapeHtmlText(liveAddr)}</code>`);
    }
    if (renderedInstructions.trim() && !renderedInstructions.includes(liveAddr)) {
      invoiceParts.push(renderedInstructions.trim());
    }
    invoiceParts.push(`Optional manual match: <code>/tx ${referenceId} YOUR_TX_HASH</code>`);

    return {
      command: cmd,
      replyText: invoiceParts.join("\n\n"),
      emojiId: settings.paymentEmojiId ?? null,
      quickActions: ["/wallet", "/shop"],
      inlineButtons: [
        [{ text: "Back to Shop", callbackData: "/shop", customEmojiId: settings.availableEmojiId ?? null, url: null }],
      ],
    };
  }

  if (lower.startsWith("/wallet")) {
    const paymentMethods = resolvePaymentMethods(settings.botStartTemplate, settings);
    const methodsBlock = formatPaymentMethodsBlock(paymentMethods);
    const renderedInstructions = renderPaymentInstructionsTemplate({
      template: settings.paymentInstructions,
      address: settings.bep20Address,
      amountText: `$${settings.minDepositUsd.toFixed(2)}+ USDT`,
      windowMinutes: settings.paymentWindowMinutes,
      methodsBlock,
    });
    const hasAddressInTpl = /\{address\}/i.test(settings.paymentInstructions);
    const hasMethodsInTpl = /\{methods\}/i.test(settings.paymentInstructions);

    const liveWalletAddr = settings.bep20Address?.trim() ?? "";
    const walletParts: string[] = [
      `<b>Wallet Balance:</b> $${account ? account.walletBalance.toFixed(2) : "0.00"} USDT`,
    ];
    if (liveWalletAddr) {
      walletParts.push(`🏦 <b>USDT (BEP20) Address:</b>\n<code>${escapeHtmlText(liveWalletAddr)}</code>`);
    }
    if (renderedInstructions.trim() && !renderedInstructions.includes(liveWalletAddr)) {
      walletParts.push(renderedInstructions.trim());
    }
    walletParts.push("Choose a deposit amount below or tap <b>Other Amount</b>:");

    return {
      command: cmd,
      replyText: walletParts.join("\n\n"),
      emojiId: settings.paymentEmojiId ?? null,
      quickActions: ["/shop", "/orders", "/profile"],
      inlineButtons: [
        [
          { text: "Deposit $10 BEP20", callbackData: "dep:10", customEmojiId: settings.paymentEmojiId ?? null, url: null },
          { text: "Deposit $30 BEP20", callbackData: "dep:30", customEmojiId: settings.paymentEmojiId ?? null, url: null },
        ],
        [
          { text: "Deposit $50 BEP20", callbackData: "dep:50", customEmojiId: settings.paymentEmojiId ?? null, url: null },
          { text: "Deposit $100 BEP20", callbackData: "dep:100", customEmojiId: settings.paymentEmojiId ?? null, url: null },
        ],
        [
          { text: "💵 Other Amount (Custom Deposit)", callbackData: "dep:custom", customEmojiId: settings.paymentEmojiId ?? null, url: null },
        ],
      ],
    };
  }

  if (lower.startsWith("/orders")) {
    const orders = account
      ? await db
          .select()
          .from(ordersTable)
          .where(eq(ordersTable.accountId, account.id))
          .orderBy(desc(ordersTable.createdAt))
          .limit(5)
      : [];
    const text =
      orders.length === 0
        ? "No orders yet. Choose a product from the menu below."
        : orders
            .map((o) => `• ${o.orderCode} | $${o.totalAmount.toFixed(2)} | ${o.status.toUpperCase()}`)
            .join("\n");
    return {
      command: cmd,
      replyText: `Recent Orders:\n${text}`,
      emojiId: settings.botStartEmojiId ?? null,
      quickActions: ["/shop", "/wallet"],
      inlineButtons: [],
    };
  }

  if (lower.startsWith("/profile")) {
    return {
      command: cmd,
      replyText: account
        ? `Profile: ${account.name}\nRole: ${account.role.toUpperCase()}\nWallet: $${account.walletBalance.toFixed(2)} USDT\nTotal Spent: $${account.totalSpent.toFixed(2)} USDT`
        : "No active profile yet. Register an account in the Admin or Customer portal.",
      emojiId: settings.botStartEmojiId ?? null,
      quickActions: ["/shop", "/wallet", "/orders"],
      inlineButtons: [],
    };
  }

  if (lower.startsWith("/support")) {
    return {
      command: cmd,
      replyText: `Support Bot (${settings.supportBotUsername})\nSubmit a ticket in the Support panel or message ${settings.supportBotUsername}.`,
      emojiId: null,
      quickActions: ["/shop", "/orders"],
      inlineButtons: [],
    };
  }

  if (lower.startsWith("/help")) {
    return {
      command: cmd,
      replyText: `Available Commands:\n• /start — Open the store menu\n• /shop — Browse all available products\n• /wallet — Check balance & deposit USDT (BEP20)\n• /orders — View your recent orders\n• /profile — View your account profile\n• /myid — Show your Telegram Chat ID\n• /changename — Update your display name\n• /support — Contact support (${settings.supportBotUsername})`,
      emojiId: settings.botStartEmojiId ?? null,
      quickActions: ["/shop", "/wallet", "/orders"],
      inlineButtons: [
        [
          {
            text: "Open Store Menu",
            callbackData: "/shop",
            customEmojiId: settings.availableEmojiId ?? null,
            url: null,
          },
        ],
      ],
    };
  }

  if (lower.startsWith("/myid")) {
    return {
      command: cmd,
      replyText: account
        ? `Your Telegram Chat ID: <code>${account.telegramChatId ?? "N/A"}</code>\nAccount: ${account.name}\nRole: ${account.role.toUpperCase()}\nWallet: $${account.walletBalance.toFixed(2)} USDT`
        : "Your Telegram Chat ID could not be resolved yet. Send /start first.",
      emojiId: null,
      quickActions: ["/shop", "/wallet"],
      inlineButtons: [],
    };
  }

  // Default (/start, /shop, or search):
  // Format: Welcome to Store Name (top) -> User ID & Name -> Welcome message -> Editable Inline Buttons + Products
  const items = await getProductsWithStock(account);
  const searchBtn = formatButtonLabel(btnLabels.search, settings.searchEmojiId ?? null);
  const availBtn = formatButtonLabel(
    `${btnLabels.available} (${items.length})`,
    settings.availableEmojiId ?? null,
  );
  const walletBtn = formatButtonLabel(btnLabels.wallet, settings.paymentEmojiId ?? null);
  const ordersBtn = formatButtonLabel(btnLabels.orders, null);
  const profileBtn = formatButtonLabel(btnLabels.profile, null);
  const supportBtn = formatButtonLabel(btnLabels.support, null);

  const publicDomain = resolvePublicDomain();
  const isProdRuntime =
    process.env["NODE_ENV"] === "production";
  const webAppUrl = isProdRuntime && publicDomain ? `https://${publicDomain}/app` : null;

  const rows: InlineBtn[][] = [
    ...(webAppUrl
      ? [
          [
            {
              text: "🌐 Open Web Store App",
              fallbackText: "🌐 Open Web Store App",
              callbackData: "/shop",
              customEmojiId: settings.botStartEmojiId ?? null,
              url: null,
              webAppUrl,
              style: "primary" as TelegramButtonStyle,
            },
          ],
        ]
      : []),
    [
      {
        text: searchBtn.text,
        fallbackText: searchBtn.fallbackText,
        callbackData: "/shop",
        customEmojiId: searchBtn.customEmojiId,
        url: null,
        style: resolveButtonStyle(btnColors.search, 0),
      },
    ],
    [
      {
        text: availBtn.text,
        fallbackText: availBtn.fallbackText,
        callbackData: "/shop",
        customEmojiId: availBtn.customEmojiId,
        url: null,
        style: resolveButtonStyle(btnColors.available, 1),
      },
    ],
  ];

  // Build 2-column grid of products with stock count & custom emoji ID (Stock Lara layout)
  for (let i = 0; i < items.length; i += 2) {
    const row: InlineBtn[] = [];
    const first = items[i];
    const firstBtn = formatButtonLabel(
      `${first.name} (${first.stockCount})`,
      first.customEmojiId ?? null,
    );
    row.push({
      text: firstBtn.text,
      fallbackText: firstBtn.fallbackText,
      callbackData: `prod:${first.id}`,
      customEmojiId: firstBtn.customEmojiId,
      url: null,
      style: resolveButtonStyle(btnColors.products, i + 2),
    });
    if (items[i + 1]) {
      const second = items[i + 1];
      const secondBtn = formatButtonLabel(
        `${second.name} (${second.stockCount})`,
        second.customEmojiId ?? null,
      );
      row.push({
        text: secondBtn.text,
        fallbackText: secondBtn.fallbackText,
        callbackData: `prod:${second.id}`,
        customEmojiId: secondBtn.customEmojiId,
        url: null,
        style: resolveButtonStyle(btnColors.products, i + 3),
      });
    }
    rows.push(row);
  }

  rows.push([
    {
      text: walletBtn.text,
      fallbackText: walletBtn.fallbackText,
      callbackData: "/wallet",
      customEmojiId: walletBtn.customEmojiId,
      url: null,
      style: resolveButtonStyle(btnColors.wallet, 10),
    },
    {
      text: ordersBtn.text,
      fallbackText: ordersBtn.fallbackText,
      callbackData: "/orders",
      customEmojiId: ordersBtn.customEmojiId,
      url: null,
      style: resolveButtonStyle(btnColors.orders, 11),
    },
  ]);

  rows.push([
    {
      text: profileBtn.text,
      fallbackText: profileBtn.fallbackText,
      callbackData: "/profile",
      customEmojiId: profileBtn.customEmojiId,
      url: null,
      style: resolveButtonStyle(btnColors.profile, 12),
    },
    {
      text: supportBtn.text,
      fallbackText: supportBtn.fallbackText,
      callbackData: "/support",
      customEmojiId: supportBtn.customEmojiId,
      url: null,
      style: resolveButtonStyle(btnColors.support, 13),
    },
  ]);

  const safeAccountName = account ? escapeHtmlText(account.name) : "";
  const userInfoBlock = account
    ? `━━━━━━━━━━━━━━━━━━━━\n👤 Name: <b>${safeAccountName}</b>\n🆔 User ID: <code>${account.telegramChatId ?? account.id}</code>\n💰 Wallet: <b>$${account.walletBalance.toFixed(2)} USDT</b>\n━━━━━━━━━━━━━━━━━━━━`
    : `━━━━━━━━━━━━━━━━━━━━\n👤 Guest Session\n━━━━━━━━━━━━━━━━━━━━`;

  const topSections: string[] = [];
  if (startTpl.topBadge.trim()) {
    topSections.push(`<b>${startTpl.topBadge.replace(/\u00a0/g, " ").trim()}</b>`);
  }
  topSections.push(`<b>${startTpl.greetingPrefix.replace(/\u00a0/g, " ").trim()} ${settings.storeName.replace(/\u00a0/g, " ").trim()}</b>`);
  if (startTpl.showUserInfo) {
    topSections.push(userInfoBlock);
  }
  topSections.push(
    `${settings.botWelcomeMessage.replace(/\u00a0/g, " ")}${items.length === 0 ? "\n\n(No products added yet — add products in Admin Panel to see them as inline buttons below.)" : ""}`,
  );
  if (startTpl.footerNote.trim()) {
    topSections.push(`<i>${startTpl.footerNote.replace(/\u00a0/g, " ").trim()}</i>`);
  }

  const topHeader = topSections.join("\n\n");

  return {
    command: cmd,
    replyText: topHeader,
    emojiId: settings.botStartEmojiId ?? null,
    quickActions: ["/start", "/shop", "/wallet", "/orders", "/profile", "/support"],
    inlineButtons: rows,
  };
}

// Live 24/7 Telegram Bot Long-Polling Runner (uses token from Website Settings or TELEGRAM_BOT_TOKEN secret)
let pollingOffset = 0;
let activePollGeneration = 0;
const processedUpdateIds = new Set<number>();
const recentChatCommands = new Map<string, number>();

function markAndCheckDuplicateUpdate(updateId: number): boolean {
  if (processedUpdateIds.has(updateId)) return true;
  processedUpdateIds.add(updateId);
  if (processedUpdateIds.size > 1500) {
    const first = processedUpdateIds.values().next().value;
    if (typeof first === "number") processedUpdateIds.delete(first);
  }
  return false;
}

function isDuplicateRecentCommand(chatId: number, command: string): boolean {
  const key = `${chatId}:${command.trim().toLowerCase()}`;
  const now = Date.now();
  const prev = recentChatCommands.get(key);
  if (prev && now - prev < 1500) {
    return true;
  }
  recentChatCommands.set(key, now);
  if (recentChatCommands.size > 1000) {
    for (const [k, ts] of recentChatCommands.entries()) {
      if (now - ts > 10_000) recentChatCommands.delete(k);
    }
  }
  return false;
}

let emojiSymbolCache: { map: Map<string, string>; fetchedAt: number } | null = null;

async function getEmojiSymbolMap(): Promise<Map<string, string>> {
  const now = Date.now();
  if (emojiSymbolCache && now - emojiSymbolCache.fetchedAt < 30_000) {
    return emojiSymbolCache.map;
  }
  try {
    const rows = await db
      .select({
        customEmojiId: telegramEmojisTable.customEmojiId,
        symbol: telegramEmojisTable.symbol,
      })
      .from(telegramEmojisTable);
    const map = new Map<string, string>();
    for (const r of rows) {
      if (r.customEmojiId && r.symbol) {
        map.set(r.customEmojiId.trim(), r.symbol.trim());
      }
    }
    emojiSymbolCache = { map, fetchedAt: now };
    return map;
  } catch {
    return new Map<string, string>();
  }
}

type TgInlineButtonPayload = Record<string, unknown> & {
  text: string;
  _fallbackText?: string;
  icon_custom_emoji_id?: string;
  style?: string;
};

function serializeInlineKeyboard(
  replyMarkup: unknown,
  opts: { keepIcon: boolean; keepStyle: boolean },
): { markup: unknown; changed: boolean } {
  if (!replyMarkup || typeof replyMarkup !== "object") {
    return { markup: replyMarkup, changed: false };
  }
  const rm = replyMarkup as { inline_keyboard?: Array<Array<TgInlineButtonPayload>> };
  if (!Array.isArray(rm.inline_keyboard)) {
    return { markup: replyMarkup, changed: false };
  }
  let changed = false;
  const inline_keyboard = rm.inline_keyboard.map((row) =>
    row.map((btn) => {
      const { _fallbackText, icon_custom_emoji_id, style, ...rest } = btn;
      const next: Record<string, unknown> = { ...rest };
      if (opts.keepIcon && icon_custom_emoji_id) {
        next.icon_custom_emoji_id = icon_custom_emoji_id;
      } else if (icon_custom_emoji_id) {
        changed = true;
        if (_fallbackText) {
          next.text = _fallbackText;
        }
      }
      if (opts.keepStyle && style) {
        next.style = style;
      } else if (style) {
        changed = true;
      }
      return next;
    }),
  );
  return { markup: { ...rm, inline_keyboard }, changed };
}

async function postTelegramApi(
  token: string,
  method: string,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; data?: { ok: boolean; result?: unknown; description?: string } }> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  let data: { ok: boolean; result?: unknown; description?: string } | undefined;
  try {
    data = (await res.json()) as { ok: boolean; result?: unknown; description?: string };
  } catch {
    data = undefined;
  }
  return { ok: res.ok && Boolean(data?.ok), status: res.status, data };
}

async function callTelegramApi(method: string, body: Record<string, unknown>) {
  const token = await getActiveTelegramBotToken();
  if (!token) return null;

  const emojiMap = typeof body.text === "string" ? await getEmojiSymbolMap() : undefined;
  const formattedText =
    typeof body.text === "string"
      ? formatTelegramCustomEmojis(body.text, emojiMap)
      : undefined;

  const fullButtons = serializeInlineKeyboard(body.reply_markup, { keepIcon: true, keepStyle: true });
  const primaryPayload: Record<string, unknown> = {
    ...body,
    ...(formattedText !== undefined ? { text: formattedText } : {}),
    ...(body.reply_markup ? { reply_markup: fullButtons.markup } : {}),
  };

  // Tier 1: Full Premium — BOTH <tg-emoji> in top message AND icon_custom_emoji_id + style on bottom buttons
  const attempt1 = await postTelegramApi(token, method, primaryPayload);
  if (attempt1.ok) {
    return attempt1.data ?? null;
  }

  logger.warn(
    {
      method,
      status: attempt1.status,
      description: attempt1.data?.description,
    },
    "Telegram API call Tier 1 failed",
  );

  if (method !== "sendMessage" || formattedText === undefined) {
    return null;
  }

  const noStyleButtons = serializeInlineKeyboard(body.reply_markup, { keepIcon: true, keepStyle: false });
  const noIconButtons = serializeInlineKeyboard(body.reply_markup, { keepIcon: false, keepStyle: true });
  const plainButtons = serializeInlineKeyboard(body.reply_markup, { keepIcon: false, keepStyle: false });
  const fallbackText = stripTelegramCustomEmojiTags(formattedText);
  const textHadCustomEmoji = fallbackText !== formattedText;

  // Tier 2: Keep BOTH top <tg-emoji> AND bottom icon_custom_emoji_id, strip only button `style`
  if (noStyleButtons.changed) {
    const attempt2 = await postTelegramApi(token, method, {
      ...primaryPayload,
      reply_markup: noStyleButtons.markup,
    });
    if (attempt2.ok) {
      logger.info("Telegram sendMessage succeeded (Tier 2: kept both top & button custom emojis, stripped style)");
      return attempt2.data ?? null;
    }
    logger.warn({ status: attempt2.status, description: attempt2.data?.description }, "Telegram sendMessage Tier 2 failed");
  }

  // Tier 3: Keep bottom icon_custom_emoji_id + style, fallback only top <tg-emoji>
  if (textHadCustomEmoji) {
    const attempt3 = await postTelegramApi(token, method, {
      ...primaryPayload,
      text: fallbackText,
    });
    if (attempt3.ok) {
      logger.info("Telegram sendMessage succeeded (Tier 3: kept button custom emojis, Unicode top text)");
      return attempt3.data ?? null;
    }
    logger.warn({ status: attempt3.status, description: attempt3.data?.description }, "Telegram sendMessage Tier 3 failed");
  }

  // Tier 4: Keep top <tg-emoji> + button colors, fallback only button icon_custom_emoji_id
  if (noIconButtons.changed) {
    const attempt4 = await postTelegramApi(token, method, {
      ...primaryPayload,
      reply_markup: noIconButtons.markup,
    });
    if (attempt4.ok) {
      logger.info("Telegram sendMessage succeeded (Tier 4: kept top custom emojis + button colors)");
      return attempt4.data ?? null;
    }
    logger.warn({ status: attempt4.status, description: attempt4.data?.description }, "Telegram sendMessage Tier 4 failed");
  }

  // Tier 5: Keep top <tg-emoji>, plain buttons
  if (plainButtons.changed) {
    const attempt5 = await postTelegramApi(token, method, {
      ...primaryPayload,
      reply_markup: plainButtons.markup,
    });
    if (attempt5.ok) {
      logger.info("Telegram sendMessage succeeded (Tier 5: kept top custom emojis, plain buttons)");
      return attempt5.data ?? null;
    }
    logger.warn({ status: attempt5.status, description: attempt5.data?.description }, "Telegram sendMessage Tier 5 failed");
  }

  // Tier 6: Unicode fallback text + plain buttons (keep HTML)
  const attempt6Payload: Record<string, unknown> = {
    ...primaryPayload,
    text: fallbackText,
    ...(body.reply_markup ? { reply_markup: plainButtons.markup } : {}),
  };
  const attempt6 = await postTelegramApi(token, method, attempt6Payload);
  if (attempt6.ok) {
    logger.info("Telegram sendMessage succeeded (Tier 6: Unicode HTML fallback)");
    return attempt6.data ?? null;
  }

  // Tier 7: Plain text without parse_mode so unescaped HTML characters can never block replies
  const { parse_mode: _omittedParseMode, ...plainPayload } = attempt6Payload;
  const attempt7 = await postTelegramApi(token, method, plainPayload);
  if (attempt7.ok) {
    logger.info("Telegram sendMessage succeeded (Tier 7: plain text fallback)");
    return attempt7.data ?? null;
  }
  logger.error(
    { status: attempt7.status, description: attempt7.data?.description },
    "Telegram sendMessage failed on all fallback tiers",
  );
  return null;
}

async function checkForceJoinMembership(
  channel: string,
  userId: number,
): Promise<boolean> {
  const res = await callTelegramApi("getChatMember", {
    chat_id: channel,
    user_id: userId,
  });
  if (!res?.ok || !res.result) return true; // Fail open if bot isn't admin of channel yet
  const status = (res.result as { status?: string }).status;
  return status !== "left" && status !== "kicked";
}

async function findOrCreateTelegramAccount(tgUser: {
  id: number;
  first_name?: string;
  username?: string;
}) {
  const chatId = String(tgUser.id);
  const existing = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.telegramChatId, chatId))
    .limit(1);
  if (existing.length > 0) return { account: existing[0], isNew: false };

  const [created] = await db
    .insert(accountsTable)
    .values({
      name: tgUser.first_name || tgUser.username || `User ${chatId}`,
      telegramUsername: tgUser.username ?? null,
      telegramChatId: chatId,
      role: "customer",
      status: "awaiting_name",
      walletBalance: 0,
      totalSpent: 0,
    })
    .returning();
  return { account: created, isNew: true };
}

async function handleTelegramUpdate(update: {
  message?: { chat: { id: number }; from?: { id: number; first_name?: string; username?: string }; text?: string };
  callback_query?: { id: string; from: { id: number; first_name?: string; username?: string }; message?: { chat: { id: number } }; data?: string };
}) {
  const settings = await ensureSystemSettings();
  const isCallback = Boolean(update.callback_query);
  const from = update.callback_query?.from ?? update.message?.from;
  const chatId = update.callback_query?.message?.chat.id ?? update.message?.chat.id;
  const text = update.callback_query?.data ?? update.message?.text ?? "/start";

  if (!from || !chatId) return;

  if (update.callback_query) {
    await callTelegramApi("answerCallbackQuery", {
      callback_query_id: update.callback_query.id,
    });
  }

  // Prevent double-sending the exact same reply on rapid duplicate taps or retries
  if (isDuplicateRecentCommand(chatId, text)) {
    return;
  }

  // Channel Force Join enforcement
  if (settings.forceJoinEnabled && settings.forceJoinChannel) {
    const isMember = await checkForceJoinMembership(
      settings.forceJoinChannel,
      from.id,
    );
    if (!isMember) {
      const fjEmoji = tgEmoji(settings.forceJoinEmojiId, "📢");
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        parse_mode: "HTML",
        text: `${fjEmoji} <b>Join Required</b>\n\n${settings.forceJoinMessage}`,
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: `Join ${settings.forceJoinChannel}`,
                url: settings.forceJoinUrl || `https://t.me/${settings.forceJoinChannel.replace(/^@/, "")}`,
                ...(settings.forceJoinEmojiId ? { icon_custom_emoji_id: settings.forceJoinEmojiId } : {}),
              },
            ],
            [
              {
                text: "I Joined — Verify",
                callback_data: "/start",
                ...(settings.availableEmojiId ? { icon_custom_emoji_id: settings.availableEmojiId } : {}),
              },
            ],
          ],
        },
      });
      return;
    }
  }

  const { account: initialAccount } = await findOrCreateTelegramAccount(from);
  let account = initialAccount;
  const trimmedText = text.trim();
  const lowerText = trimmedText.toLowerCase();

  // Direct Telegram-to-Website one-tap login handshake: /start login_<code>
  const loginMatch = !isCallback ? trimmedText.match(/^\/start\s+login_([a-f0-9]{16,64})$/i) : null;
  if (loginMatch) {
    const code = loginMatch[1];
    if (account.status === "awaiting_name") {
      const [activated] = await db
        .update(accountsTable)
        .set({ status: "active" })
        .where(eq(accountsTable.id, account.id))
        .returning();
      if (activated) account = activated;
    }
    const [existingLogin] = await db
      .select()
      .from(telegramWebappLoginsTable)
      .where(eq(telegramWebappLoginsTable.code, code))
      .limit(1);

    if (existingLogin && existingLogin.expiresAt.getTime() > Date.now()) {
      await db
        .update(telegramWebappLoginsTable)
        .set({ accountId: account.id })
        .where(eq(telegramWebappLoginsTable.code, code));

      const startTpl = parseBotStartTemplate(settings.botStartTemplate);
      const loginHtml = renderTelegramTemplate(
        startTpl.webLoginMessage || DEFAULT_WEB_LOGIN_MESSAGE,
        {
          name: account.name,
          telegramId: String(chatId),
          balance: `$${account.walletBalance.toFixed(2)} USDT`,
        },
      );
      await sendTelegramMessage(String(chatId), loginHtml);
    } else {
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        parse_mode: "HTML",
        text: `⚠️ That Web Store login link has expired. Please tap <b>Continue with Telegram</b> on the website again to get a fresh link.`,
      });
    }
    return;
  }

  // Reseller Access Request via Bot: /reseller or /start reseller_apply
  if (!isCallback && (lowerText === "/reseller" || lowerText.startsWith("/start reseller_apply"))) {
    const publicDomain = resolvePublicDomain();
    const isProd =
      process.env["NODE_ENV"] === "production";
    const resellerUrl = isProd && publicDomain ? `https://${publicDomain}/reseller` : null;

    if (account.role === "reseller" && account.status === "active") {
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        parse_mode: "HTML",
        text: `✅ <b>Approved Reseller Account</b>\n\n👤 Name: <b>${escapeHtmlText(account.name)}</b>\n🆔 Telegram ID: <code>${chatId}</code>\n💰 Wallet: <b>$${account.walletBalance.toFixed(2)} USDT</b>\n\nYou have full access to wholesale pricing and the Reseller Portal.`,
        ...(resellerUrl
          ? {
              reply_markup: {
                inline_keyboard: [[{ text: "🤝 Open Reseller Portal", url: resellerUrl }]],
              },
            }
          : {}),
      });
      return;
    }

    if (account.role === "reseller" && account.status === "pending") {
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        parse_mode: "HTML",
        text: `⏳ <b>Reseller Request Pending</b>\n\nYour reseller access request is already waiting for Admin approval. You will receive a message here as soon as Admin approves your account.`,
      });
      return;
    }

    await db
      .update(accountsTable)
      .set({ role: "reseller", status: "pending" })
      .where(eq(accountsTable.id, account.id));

    await logActivity(
      account.name,
      "RESELLER_REQUEST_SUBMITTED",
      "account",
      `Telegram user ${account.telegramUsername ? `@${account.telegramUsername}` : chatId} requested Reseller access via bot`,
    );

    await callTelegramApi("sendMessage", {
      chat_id: chatId,
      parse_mode: "HTML",
      text: `📩 <b>Reseller Access Requested!</b>\n\n👤 Account: <b>${escapeHtmlText(account.name)}</b>\n🆔 Telegram ID: <code>${chatId}</code>\n\nYour request has been sent to Admin for review. Once approved, you will automatically receive a notification here and unlock the Reseller Portal.`,
    });
    return;
  }

  // Allow user to change their saved name anytime via /changename
  if (!isCallback && lowerText.startsWith("/changename")) {
    await db
      .update(accountsTable)
      .set({ status: "awaiting_name" })
      .where(eq(accountsTable.id, account.id));
    await callTelegramApi("sendMessage", {
      chat_id: chatId,
      parse_mode: "HTML",
      text: `✏️ <b>Update Your Name</b>\n\nPlease type and send your new name (e.g. Ali Khan):`,
    });
    return;
  }

  // Name Onboarding Gate: new users must enter their name before using the bot
  if (account.status === "awaiting_name") {
    const isCommandOrCallback = isCallback || trimmedText.startsWith("/");
    if (isCommandOrCallback) {
      const startEmoji = tgEmoji(settings.botStartEmojiId, "👋");
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        parse_mode: "HTML",
        text: `${startEmoji} <b>Welcome to ${settings.storeName}!</b>\n\nBot use karne se pehle please apna <b>Full Name</b> type karke bhejein (for example: <code>Ali Khan</code>):`,
      });
      return;
    }

    const cleanName = trimmedText.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
    if (cleanName.length < 2 || cleanName.length > 60) {
      await callTelegramApi("sendMessage", {
        chat_id: chatId,
        parse_mode: "HTML",
        text: `⚠️ Please enter a valid name between <b>2 and 60 characters</b> (e.g. <code>Ali Khan</code>):`,
      });
      return;
    }

    const [updatedAccount] = await db
      .update(accountsTable)
      .set({ name: cleanName, status: "active" })
      .where(eq(accountsTable.id, account.id))
      .returning();
    account = updatedAccount ?? { ...account, name: cleanName, status: "active" };

    await logActivity(
      cleanName,
      "TELEGRAM_USER_REGISTERED",
      "telegram",
      `Telegram user ${account.telegramUsername ? `@${account.telegramUsername}` : chatId} completed name onboarding as "${cleanName}"`,
    );

    const welcomePayload = await buildBotMenuPayload("/start", account.id);
    const headerEmoji = welcomePayload.emojiId ? tgEmoji(welcomePayload.emojiId, "✨") + " " : "";
    const inline_keyboard = welcomePayload.inlineButtons.map((row, rIdx) =>
      row.map((btn, bIdx) => ({
        text: btn.text,
        ...(btn.fallbackText ? { _fallbackText: btn.fallbackText } : {}),
        ...(btn.webAppUrl
          ? { web_app: { url: btn.webAppUrl } }
          : btn.url
            ? { url: btn.url }
            : { callback_data: btn.callbackData }),
        ...(btn.style ? { style: btn.style } : btn.style === undefined ? { style: pickAutoButtonStyle(rIdx * 3 + bIdx) } : {}),
        ...(btn.customEmojiId && /^\d+$/.test(btn.customEmojiId)
          ? { icon_custom_emoji_id: btn.customEmojiId }
          : {}),
      })),
    );

    await callTelegramApi("sendMessage", {
      chat_id: chatId,
      parse_mode: "HTML",
      text: `✅ <b>Welcome, ${escapeHtmlText(cleanName)}!</b> Your account is ready.\n\n${headerEmoji}${welcomePayload.replyText}`,
      ...(inline_keyboard.length > 0 ? { reply_markup: { inline_keyboard } } : {}),
    });
    return;
  }

  const payload = await buildBotMenuPayload(text, account.id);

  const headerEmoji = payload.emojiId ? tgEmoji(payload.emojiId, "✨") + " " : "";
  const inline_keyboard = payload.inlineButtons.map((row, rIdx) =>
    row.map((btn, bIdx) => ({
      text: btn.text,
      ...(btn.fallbackText ? { _fallbackText: btn.fallbackText } : {}),
      ...(btn.webAppUrl
        ? { web_app: { url: btn.webAppUrl } }
        : btn.url
          ? { url: btn.url }
          : { callback_data: btn.callbackData }),
      ...(btn.style ? { style: btn.style } : btn.style === undefined ? { style: pickAutoButtonStyle(rIdx * 3 + bIdx) } : {}),
      ...(btn.customEmojiId && /^\d+$/.test(btn.customEmojiId)
        ? { icon_custom_emoji_id: btn.customEmojiId }
        : {}),
    })),
  );

  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    parse_mode: "HTML",
    text: `${headerEmoji}${payload.replyText}`,
    ...(inline_keyboard.length > 0 ? { reply_markup: { inline_keyboard } } : {}),
  });

  if (!isCallback && text.startsWith("/start")) {
    await logActivity(
      account.name,
      "TELEGRAM_BOT_START",
      "telegram",
      `Telegram user ${account.telegramUsername ?? chatId} opened the store bot`,
    );
  }
}

// ---- Exactly-once delivery across all production instances ----
// Autoscale can run several containers at once; each update_id is claimed atomically in PostgreSQL
// so only one instance ever replies to a given Telegram update.
let lastProcessedCleanupAt = 0;

async function claimTelegramUpdateId(updateId: number): Promise<boolean> {
  if (markAndCheckDuplicateUpdate(updateId)) return false;
  try {
    const rows = await db
      .insert(telegramProcessedUpdatesTable)
      .values({ updateId })
      .onConflictDoNothing()
      .returning({ updateId: telegramProcessedUpdatesTable.updateId });
    const now = Date.now();
    if (now - lastProcessedCleanupAt > 60 * 60 * 1000) {
      lastProcessedCleanupAt = now;
      db.delete(telegramProcessedUpdatesTable)
        .where(lt(telegramProcessedUpdatesTable.createdAt, sql`now() - interval '2 days'`))
        .catch(() => {});
    }
    return rows.length > 0;
  } catch (err) {
    logger.error({ err, updateId }, "Failed to claim Telegram update id; skipping to avoid duplicate replies");
    return false;
  }
}

export function getTelegramWebhookSecret(token: string): string {
  const base = process.env["SESSION_SECRET"]?.trim() || "pds-obsidian-session-fallback-key";
  return createHash("sha256").update(`${token}:${base}:tg-webhook`).digest("hex").slice(0, 48);
}

type TelegramUpdate = Parameters<typeof handleTelegramUpdate>[0] & { update_id?: number };

export async function processIncomingTelegramUpdate(update: TelegramUpdate): Promise<void> {
  const updateId = update.update_id;
  if (typeof updateId !== "number" || !Number.isFinite(updateId)) return;
  const claimed = await claimTelegramUpdateId(updateId);
  if (!claimed) return;
  try {
    await handleTelegramUpdate(update);
  } catch (err) {
    logger.error({ err, updateId }, "Error handling Telegram update");
  }
}

function resolvePublicDomain(): string | null {
  const raw = (
    process.env["PUBLIC_APP_URL"] ||
    process.env["APP_URL"] ||
    process.env["RAILWAY_PUBLIC_DOMAIN"] ||
    process.env["RENDER_EXTERNAL_HOSTNAME"] ||
    ""
  ).trim();
  if (!raw) return null;
  return raw.replace(/^https?:\/\//i, "").replace(/\/+$/, "") || null;
}

async function registerTelegramWebhook(token: string): Promise<boolean> {
  const domain = resolvePublicDomain();
  if (!domain) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: `https://${domain}/api/telegram/webhook`,
        secret_token: getTelegramWebhookSecret(token),
        allowed_updates: ["message", "callback_query"],
        max_connections: 40,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (data.ok) {
      logger.info({ domain }, "Telegram webhook registered — bot receives each update once via HTTPS");
      // Also register the native Telegram "Open Store" Mini App menu button
      fetch(`https://api.telegram.org/bot${token}/setChatMenuButton`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          menu_button: {
            type: "web_app",
            text: "Open Store",
            web_app: { url: `https://${domain}/app` },
          },
        }),
      }).catch(() => {});
      return true;
    }
    logger.warn({ description: data.description }, "Telegram setWebhook failed; falling back to single-leader polling");
    return false;
  } catch (err) {
    logger.warn({ err }, "Telegram setWebhook error; falling back to single-leader polling");
    return false;
  }
}

const POLL_LEADER_LOCK_KEY = 88421901;

export async function startTelegramBotPoller() {
  const isProduction =
    process.env["NODE_ENV"] === "production";
  if (!isProduction && process.env["ENABLE_DEV_BOT_POLLING"] !== "1") {
    logger.info(
      "Telegram Bot live poller paused in development (runs exclusively in published production to prevent duplicate messages).",
    );
    return;
  }

  const token = await getActiveTelegramBotToken();
  if (!token) {
    logger.info("No Telegram Bot token configured yet — set it in Website System Settings or Secrets.");
    return;
  }

  // Auto-sync the live bot's real @username from Telegram getMe if DB still holds the old default
  try {
    const meRes = await fetch(`https://api.telegram.org/bot${token}/getMe`);
    const meData = (await meRes.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: { username?: string };
    };
    const liveUsername = meData.result?.username?.trim();
    if (meData.ok && liveUsername) {
      const settings = await ensureSystemSettings();
      const cur = settings.telegramBotUsername.replace(/^@/, "").trim().toLowerCase();
      if (!cur || cur === "pakdigitalshopbot") {
        await db
          .update(systemSettingsTable)
          .set({ telegramBotUsername: `@${liveUsername}` })
          .where(eq(systemSettingsTable.id, settings.id));
        logger.info({ username: `@${liveUsername}` }, "Synced telegramBotUsername from Telegram getMe");
      }
    }
  } catch {
    // ignore transient getMe errors
  }

  const myGen = ++activePollGeneration;

  // Production: webhook mode (Telegram pushes each update once; also stops any stray getUpdates pollers)
  if (isProduction && process.env["TELEGRAM_FORCE_POLLING"] !== "1") {
    if (await registerTelegramWebhook(token)) return;
  } else {
    await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`).catch(() => {});
  }

  // Fallback: only ONE instance (PostgreSQL advisory-lock leader) polls getUpdates
  const leaderLoop = async () => {
    while (activePollGeneration === myGen) {
      try {
        const client = await pool.connect();
        let locked = false;
        try {
          const lockRes = await client.query<{ locked: boolean }>(
            "SELECT pg_try_advisory_lock($1) AS locked",
            [POLL_LEADER_LOCK_KEY],
          );
          locked = Boolean(lockRes.rows[0]?.locked);
          if (locked) {
            logger.info("Telegram polling leader acquired — starting getUpdates loop");
            await pollUpdates(myGen);
          }
        } finally {
          if (locked) {
            await client.query("SELECT pg_advisory_unlock($1)", [POLL_LEADER_LOCK_KEY]).catch(() => {});
          }
          client.release();
        }
        if (!locked) await new Promise((r) => setTimeout(r, 15000));
      } catch (err) {
        logger.warn({ err }, "Telegram polling leader error, retrying in 5s");
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  };

  leaderLoop().catch(() => {});
}

async function pollUpdates(myGen: number) {
  while (activePollGeneration === myGen) {
    const currentToken = await getActiveTelegramBotToken();
    if (!currentToken) return;
    try {
      const res = await fetch(
        `https://api.telegram.org/bot${currentToken}/getUpdates?offset=${pollingOffset}&timeout=20`,
      );
      if (res.ok) {
        const data = (await res.json()) as { ok: boolean; result?: TelegramUpdate[] };
        if (data.ok && Array.isArray(data.result)) {
          for (const upd of data.result) {
            if (typeof upd.update_id === "number") {
              pollingOffset = Math.max(pollingOffset, upd.update_id + 1);
            }
            await processIncomingTelegramUpdate(upd);
          }
        }
      } else if (res.status === 409) {
        logger.warn("Telegram getUpdates 409 conflict (webhook active or another poller), backing off 10s");
        await new Promise((r) => setTimeout(r, 10000));
      } else {
        await new Promise((r) => setTimeout(r, 4000));
      }
    } catch (err) {
      logger.warn({ err }, "Telegram poll error, retrying in 5s");
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

export async function restartTelegramBotPoller() {
  activePollGeneration++;
  await startTelegramBotPoller();
}
