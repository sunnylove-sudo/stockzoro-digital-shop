import { Router, type IRouter } from "express";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import {
  db,
  accountsTable,
  depositsTable,
  ordersTable,
  productsTable,
  walletTransactionsTable,
} from "@workspace/db";
import {
  CreateDepositBody,
  VerifyDepositBody,
  AdjustWalletBalanceBody,
} from "@workspace/api-zod";
import {
  computeEffectiveRetailPrice,
  DEFAULT_WEBSITE_ORDER_RECEIVED_MESSAGE,
  ensureSystemSettings,
  formatProductDisplayWithEmoji,
  fulfillWebsiteInvoiceOrderIfLinked,
  logActivity,
  parseBotStartTemplate,
  renderTelegramTemplate,
  resolvePurchasePrice,
  roundMoney,
  sendTelegramMessage,
  verifyBep20OnChain,
} from "../lib/shop-helpers";
import {
  generateUniqueExactAmount,
  scanBscDepositsOnce,
} from "../lib/bsc-scanner";
import { generateBep20InvoiceQr } from "../lib/payment-qr";
import { extractSessionFromRequest } from "./webapp";

const router: IRouter = Router();

router.get("/wallets/deposits", async (req, res) => {
  const statusParam =
    typeof req.query.status === "string" ? req.query.status : "";
  const accountIdParam = req.query.accountId
    ? Number(req.query.accountId)
    : undefined;

  const [deposits, accounts] = await Promise.all([
    db.select().from(depositsTable).orderBy(desc(depositsTable.createdAt)),
    db.select().from(accountsTable),
  ]);

  const accMap = new Map(accounts.map((a) => [a.id, a]));

  const filtered = deposits.filter((d) => {
    if (statusParam && statusParam !== "all" && d.status !== statusParam)
      return false;
    if (accountIdParam && !Number.isNaN(accountIdParam)) {
      if (d.accountId !== accountIdParam) return false;
    }
    return true;
  });

  res.json(
    filtered.map((d) => {
      const acc = accMap.get(d.accountId);
      return {
        id: d.id,
        accountId: d.accountId,
        accountName: acc?.name ?? "Unknown",
        accountRole: acc?.role ?? "customer",
        method: d.method,
        amount: d.amount,
        exactAmount: d.exactAmount ?? null,
        feeAmount: d.feeAmount,
        netCredit: d.netCredit,
        referenceId: d.referenceId,
        txHash: d.txHash ?? null,
        status: d.status,
        verificationNote: d.verificationNote,
        expiresAt: d.expiresAt ? d.expiresAt.toISOString() : null,
        createdAt: d.createdAt.toISOString(),
        verifiedAt: d.verifiedAt ? d.verifiedAt.toISOString() : null,
      };
    }),
  );
});

router.post("/wallets/deposits", async (req, res) => {
  const parsed = CreateDepositBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const settings = await ensureSystemSettings();
  const data = parsed.data;

  if (!Number.isFinite(data.amount) || data.amount < 0.1) {
    res.status(400).json({
      error: "Minimum deposit is $0.10 USDT (no maximum limit)",
    });
    return;
  }

  const [account] = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.id, data.accountId));

  if (!account) {
    res.status(404).json({ error: "Account not found" });
    return;
  }

  const feeAmount = 0;
  const netCredit = roundMoney(data.amount);

  if (data.method === "binance_uid" && (!data.referenceId || data.referenceId.trim().length < 4)) {
    res.status(400).json({ error: "Binance Order ID / Reference (min 4 chars) is required for Binance UID deposits." });
    return;
  }

  let status: "pending" | "verified" = "pending";
  let verificationNote =
    data.method === "binance_uid"
      ? "Submitted via Binance UID (0% fee). Awaiting admin manual verification."
      : `Awaiting exact BEP20 USDT transfer within ${settings.paymentWindowMinutes} minutes (24/7 BscScan watcher active).`;
  let verifiedAt: Date | null = null;
  let exactAmount: number | null = null;
  let expiresAt: Date | null = null;
  let txHash: string | null = null;
  const refClean = data.referenceId?.trim() || `INV-${Date.now().toString(36).toUpperCase()}`;

  if (data.method === "usdt_bep20") {
    exactAmount = await generateUniqueExactAmount(data.amount);
    expiresAt = new Date(Date.now() + settings.paymentWindowMinutes * 60 * 1000);
    verificationNote = `Pay exact ${exactAmount.toFixed(2)} USDT (BEP20) within ${settings.paymentWindowMinutes} min. 24/7 BscScan scanner watching ${settings.bep20Address}.`;

    // If user also pasted a 0x64 tx hash, check it immediately on-chain
    if (/^0x[a-fA-F0-9]{64}$/.test(refClean)) {
      const check = await verifyBep20OnChain(refClean, settings.bep20Address);
      verificationNote = check.note;
      if (check.verified) {
        status = "verified";
        verifiedAt = new Date();
        txHash = refClean;
      }
    }
  }

  const [created] = await db
    .insert(depositsTable)
    .values({
      accountId: account.id,
      method: data.method,
      amount: data.amount,
      exactAmount,
      feeAmount,
      netCredit,
      referenceId: refClean,
      txHash,
      status,
      verificationNote,
      expiresAt,
      verifiedAt,
    })
    .returning();

  if (data.method === "usdt_bep20" && status === "pending") {
    scanBscDepositsOnce().catch(() => {});
  }

  if (status === "verified") {
    const newBalance = roundMoney(account.walletBalance + netCredit);
    await db
      .update(accountsTable)
      .set({ walletBalance: newBalance })
      .where(eq(accountsTable.id, account.id));

    await db.insert(walletTransactionsTable).values({
      accountId: account.id,
      type: "deposit",
      amount: netCredit,
      balanceAfter: newBalance,
      description: `USDT BEP20 Auto-Verified ($${data.amount.toFixed(2)} — 0% fee)`,
    });

    await sendTelegramMessage(
      account.telegramChatId,
      `<b>Wallet Credited!</b>\nYour BEP20 deposit of $${netCredit.toFixed(2)} USDT was verified on-chain. New balance: $${newBalance.toFixed(2)}`,
    );
  }

  await logActivity(
    account.name,
    status === "verified" ? "BEP20_AUTO_VERIFIED" : "DEPOSIT_SUBMITTED",
    "payment",
    `${account.role} submitted $${data.amount.toFixed(2)} via ${data.method} (net $${netCredit.toFixed(2)}, status: ${status})`,
  );

  res.status(201).json({
    id: created.id,
    accountId: created.accountId,
    accountName: account.name,
    accountRole: account.role,
    method: created.method,
    amount: created.amount,
    exactAmount: created.exactAmount ?? null,
    feeAmount: created.feeAmount,
    netCredit: created.netCredit,
    referenceId: created.referenceId,
    txHash: created.txHash ?? null,
    status: created.status,
    verificationNote: created.verificationNote,
    expiresAt: created.expiresAt ? created.expiresAt.toISOString() : null,
    createdAt: created.createdAt.toISOString(),
    verifiedAt: created.verifiedAt ? created.verifiedAt.toISOString() : null,
  });
});

router.patch("/wallets/deposits/:id/verify", async (req, res) => {
  const id = Number(req.params.id);
  if (Number.isNaN(id)) {
    res.status(400).json({ error: "Invalid deposit ID" });
    return;
  }

  const parsed = VerifyDepositBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [deposit] = await db
    .select()
    .from(depositsTable)
    .where(eq(depositsTable.id, id));

  if (!deposit) {
    res.status(404).json({ error: "Deposit not found" });
    return;
  }

  if (deposit.status !== "pending") {
    res
      .status(400)
      .json({ error: `Deposit has already been ${deposit.status}` });
    return;
  }

  const [account] = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.id, deposit.accountId));

  if (!account) {
    res.status(404).json({ error: "Account not found" });
    return;
  }

  const now = new Date();
  const [updated] = await db
    .update(depositsTable)
    .set({
      status: parsed.data.status,
      verificationNote:
        parsed.data.verificationNote ??
        (parsed.data.status === "verified"
          ? "Verified by admin"
          : "Rejected by admin"),
      verifiedAt: now,
    })
    .where(eq(depositsTable.id, id))
    .returning();

  if (parsed.data.status === "verified") {
    const newBalance = roundMoney(account.walletBalance + deposit.netCredit);
    await db
      .update(accountsTable)
      .set({ walletBalance: newBalance })
      .where(eq(accountsTable.id, account.id));

    await db.insert(walletTransactionsTable).values({
      accountId: account.id,
      type: "deposit",
      amount: deposit.netCredit,
      balanceAfter: newBalance,
      description: `${deposit.method === "binance_uid" ? "Binance UID" : "USDT BEP20"} Deposit verified (Ref: ${deposit.referenceId})`,
    });

    // If this BEP20 invoice came from a Website product checkout, automatically create & deliver the exact order with the product's Telegram emoji ID + delivery template!
    const linked = await fulfillWebsiteInvoiceOrderIfLinked({
      account,
      originalNote: deposit.verificationNote,
      newBalanceAfterDeposit: newBalance,
    });

    if (!linked.fulfilled) {
      await sendTelegramMessage(
        account.telegramChatId,
        `<b>Deposit Approved!</b>\n$${deposit.netCredit.toFixed(2)} USDT has been added to your wallet. New balance: $${newBalance.toFixed(2)}`,
      );
    }
  }

  await logActivity(
    "Admin",
    parsed.data.status === "verified" ? "DEPOSIT_APPROVED" : "DEPOSIT_REJECTED",
    "payment",
    `${parsed.data.status.toUpperCase()} $${deposit.amount.toFixed(2)} ${deposit.method} deposit for ${account.name}`,
  );

  res.json({
    id: updated.id,
    accountId: updated.accountId,
    accountName: account.name,
    accountRole: account.role,
    method: updated.method,
    amount: updated.amount,
    exactAmount: updated.exactAmount ?? null,
    feeAmount: updated.feeAmount,
    netCredit: updated.netCredit,
    referenceId: updated.referenceId,
    txHash: updated.txHash ?? null,
    status: updated.status,
    verificationNote: updated.verificationNote,
    expiresAt: updated.expiresAt ? updated.expiresAt.toISOString() : null,
    createdAt: updated.createdAt.toISOString(),
    verifiedAt: updated.verifiedAt ? updated.verifiedAt.toISOString() : null,
  });
});

router.post("/wallets/adjust", async (req, res) => {
  const parsed = AdjustWalletBalanceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const data = parsed.data;
  const [account] = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.id, data.accountId));

  if (!account) {
    res.status(404).json({ error: "Account not found" });
    return;
  }

  const delta = data.type === "credit" ? data.amount : -data.amount;
  const newBalance = roundMoney(account.walletBalance + delta);
  if (newBalance < 0) {
    res
      .status(400)
      .json({ error: "Insufficient wallet balance for debit adjustment" });
    return;
  }

  const [updated] = await db
    .update(accountsTable)
    .set({ walletBalance: newBalance })
    .where(eq(accountsTable.id, account.id))
    .returning();

  await db.insert(walletTransactionsTable).values({
    accountId: account.id,
    type: data.type === "credit" ? "admin_credit" : "admin_debit",
    amount: delta,
    balanceAfter: newBalance,
    description: `Admin ${data.type}: ${data.reason}`,
  });

  await logActivity(
    "Admin",
    data.type === "credit" ? "WALLET_CREDITED" : "WALLET_DEBITED",
    "wallet",
    `${data.type === "credit" ? "Credited" : "Debited"} $${data.amount.toFixed(2)} for ${account.name} (${account.role}): ${data.reason}`,
  );

  res.json({
    id: updated.id,
    name: updated.name,
    email: updated.email,
    telegramUsername: updated.telegramUsername,
    telegramChatId: updated.telegramChatId,
    role: updated.role,
    status: updated.status,
    walletBalance: updated.walletBalance,
    totalSpent: updated.totalSpent,
    ordersCount: 0,
    businessName: updated.businessName,
    createdAt: updated.createdAt.toISOString(),
  });
});

router.get("/wallets/transactions", async (req, res) => {
  const accountIdParam = req.query.accountId
    ? Number(req.query.accountId)
    : undefined;

  const [txs, accounts] = await Promise.all([
    db
      .select()
      .from(walletTransactionsTable)
      .orderBy(desc(walletTransactionsTable.createdAt)),
    db.select().from(accountsTable),
  ]);

  const accMap = new Map(accounts.map((a) => [a.id, a]));

  const filtered = txs.filter((t) => {
    if (accountIdParam && !Number.isNaN(accountIdParam)) {
      if (t.accountId !== accountIdParam) return false;
    }
    return true;
  });

  res.json(
    filtered.map((t) => {
      const acc = accMap.get(t.accountId);
      return {
        id: t.id,
        accountId: t.accountId,
        accountName: acc?.name ?? "Unknown",
        accountRole: acc?.role ?? "customer",
        type: t.type,
        amount: t.amount,
        balanceAfter: t.balanceAfter,
        description: t.description,
        createdAt: t.createdAt.toISOString(),
      };
    }),
  );
});

// Public BEP20 Invoice Generation — ONLY here is the BEP20 address revealed, along with a backend-generated QR code
router.post("/public/invoices", async (req, res) => {
  const productId = Number(req.body?.productId);
  const quantity = Math.max(1, Math.floor(Number(req.body?.quantity) || 1));
  const session = extractSessionFromRequest(req);
  let sessionAccount: typeof accountsTable.$inferSelect | undefined;
  if (session) {
    const [found] = await db
      .select()
      .from(accountsTable)
      .where(eq(accountsTable.id, session.accountId))
      .limit(1);
    sessionAccount = found;
  }

  const rawCustomerName = typeof req.body?.customerName === "string" ? req.body.customerName.trim() : "";
  const customerName = rawCustomerName || sessionAccount?.name || "";
  const rawTgUser =
    typeof req.body?.telegramUsername === "string"
      ? req.body.telegramUsername.replace(/^@/, "").trim()
      : "";
  const telegramUsername = rawTgUser || sessionAccount?.telegramUsername || "";

  if (customerName.length < 2) {
    res.status(400).json({ error: "Please log in with Telegram or enter your name before generating an invoice" });
    return;
  }

  let productName = typeof req.body?.productName === "string" ? req.body.productName.trim() : "";
  let baseAmount = Number(req.body?.amount);

  if (Number.isInteger(productId) && productId > 0) {
    const [product] = await db
      .select()
      .from(productsTable)
      .where(eq(productsTable.id, productId))
      .limit(1);
    if (!product || !product.isActive) {
      res.status(404).json({ error: "Product not found or unavailable" });
      return;
    }
    const unitPrice = resolvePurchasePrice(product, sessionAccount);
    baseAmount = roundMoney(unitPrice * quantity);
    productName = `${product.name} x${quantity}`;
  } else {
    baseAmount = roundMoney(baseAmount);
  }

  if (!Number.isFinite(baseAmount) || baseAmount < 0.1) {
    res.status(400).json({ error: "Minimum payment amount is $0.10 USDT (no maximum limit)" });
    return;
  }

  const settings = await ensureSystemSettings();
  if (!settings.bep20Address?.trim()) {
    res.status(503).json({ error: "Store BEP20 address is not configured yet" });
    return;
  }

  let account: typeof accountsTable.$inferSelect | undefined = sessionAccount;
  if (!account && telegramUsername) {
    const found = await db
      .select()
      .from(accountsTable)
      .where(sql`lower(${accountsTable.telegramUsername}) = ${telegramUsername.toLowerCase()}`)
      .limit(1);
    account = found[0];
  }
  if (!account) {
    const [created] = await db
      .insert(accountsTable)
      .values({
        name: customerName,
        telegramUsername: telegramUsername || null,
        role: "customer",
        status: "active",
        walletBalance: 0,
        totalSpent: 0,
      })
      .returning();
    account = created;
  }

  const exactAmount = await generateUniqueExactAmount(baseAmount);
  const windowMins = settings.paymentWindowMinutes || 5;
  const expiresAt = new Date(Date.now() + windowMins * 60 * 1000);
  const referenceId = `INV-${Date.now().toString(36).toUpperCase()}`;

  const noteParts = [
    `Invoice ${referenceId} · Exact BEP20: ${exactAmount.toFixed(2)} USDT`,
    productId ? `ProductID: ${productId} · Qty: ${quantity}` : null,
    productName ? `Order: ${productName}` : null,
    telegramUsername ? `Telegram: @${telegramUsername}` : null,
  ].filter(Boolean);

  const [dep] = await db
    .insert(depositsTable)
    .values({
      accountId: account.id,
      method: "usdt_bep20",
      amount: baseAmount,
      exactAmount,
      feeAmount: 0,
      netCredit: baseAmount,
      referenceId,
      status: "pending",
      expiresAt,
      verificationNote: noteParts.join(" · "),
    })
    .returning();

  const qr = await generateBep20InvoiceQr(settings.bep20Address, exactAmount);

  const renderedInstructions = (settings.paymentInstructions ?? "")
    .replace(/\{address\}/gi, settings.bep20Address)
    .replace(/\{window\}/gi, `${windowMins} minutes`)
    .replace(/\{amount\}/gi, `${exactAmount.toFixed(2)} USDT`)
    .replace(/\{methods\}/gi, `• USDT (BEP20): ${settings.bep20Address}`);

  await logActivity(
    customerName,
    "INVOICE_GENERATED",
    "payment",
    `Generated BEP20 invoice ${referenceId} for ${exactAmount.toFixed(2)} USDT${productName ? ` (${productName})` : ""}`,
  );

  res.status(201).json({
    invoice: {
      id: dep.id,
      referenceId: dep.referenceId,
      productName,
      baseAmount: dep.amount,
      exactAmount: dep.exactAmount,
      status: dep.status,
      expiresAt: dep.expiresAt ? dep.expiresAt.toISOString() : null,
      paymentWindowMinutes: windowMins,
      createdAt: dep.createdAt.toISOString(),
    },
    bep20Address: settings.bep20Address,
    paymentUri: qr.paymentUri,
    qrDataUrl: qr.qrDataUrl,
    addressQrDataUrl: qr.addressQrDataUrl,
    paymentInstructions: renderedInstructions,
  });
});

// Live status polling for a generated invoice
router.get("/public/invoices/:referenceId", async (req, res) => {
  const ref = req.params.referenceId?.trim();
  if (!ref) {
    res.status(400).json({ error: "Missing invoice reference" });
    return;
  }

  const [dep] = await db
    .select()
    .from(depositsTable)
    .where(eq(depositsTable.referenceId, ref))
    .limit(1);

  if (!dep) {
    res.status(404).json({ error: "Invoice not found" });
    return;
  }

  let status = dep.status;
  if (status === "pending" && dep.expiresAt && dep.expiresAt.getTime() < Date.now()) {
    status = "expired";
  }

  // If this invoice was verified and auto-delivered a linked website order, return the credentials/coupon too!
  let deliveredOrder: {
    orderCode: string;
    status: string;
    deliveredPayload: string | null;
    quantity: number;
    totalAmount: number;
  } | null = null;

  if (status === "verified") {
    const pidMatch = (dep.verificationNote ?? "").match(/ProductID:\s*(\d+)/i);
    const recentOrders = await db
      .select()
      .from(ordersTable)
      .where(
        and(
          eq(ordersTable.accountId, dep.accountId),
          gte(ordersTable.createdAt, new Date(dep.createdAt.getTime() - 5000)),
        ),
      )
      .orderBy(desc(ordersTable.createdAt))
      .limit(5);

    const matched = pidMatch
      ? recentOrders.find((o) => o.productId === Number(pidMatch[1])) ?? recentOrders[0]
      : recentOrders[0];

    if (matched) {
      deliveredOrder = {
        orderCode: matched.orderCode,
        status: matched.status,
        deliveredPayload: matched.deliveredPayload ?? null,
        quantity: matched.quantity,
        totalAmount: matched.totalAmount,
      };
    }
  }

  res.json({
    referenceId: dep.referenceId,
    status,
    exactAmount: dep.exactAmount,
    baseAmount: dep.amount,
    txHash: dep.txHash,
    expiresAt: dep.expiresAt ? dep.expiresAt.toISOString() : null,
    verifiedAt: dep.verifiedAt ? dep.verifiedAt.toISOString() : null,
    deliveredOrder,
  });
});

// Attach BEP20 Transaction Hash to an existing generated invoice for Admin approval
router.post("/public/invoices/:referenceId/tx", async (req, res) => {
  const ref = req.params.referenceId?.trim();
  const txReference = typeof req.body?.txReference === "string" ? req.body.txReference.trim() : "";

  if (!ref || txReference.length < 4) {
    res.status(400).json({ error: "Please enter a valid BEP20 Transaction Hash (TxID)" });
    return;
  }

  const [dep] = await db
    .select()
    .from(depositsTable)
    .where(eq(depositsTable.referenceId, ref))
    .limit(1);

  if (!dep) {
    res.status(404).json({ error: "Invoice not found" });
    return;
  }

  const baseNote = dep.verificationNote ?? "";
  const updatedNote = baseNote.includes("TxID:")
    ? baseNote
    : `${baseNote} · TxID: ${txReference}`;

  const [updated] = await db
    .update(depositsTable)
    .set({
      txHash: txReference,
      verificationNote: updatedNote,
    })
    .where(eq(depositsTable.id, dep.id))
    .returning();

  await logActivity(
    "Customer",
    "INVOICE_TX_SUBMITTED",
    "payment",
    `Submitted TxID ${txReference} for invoice ${dep.referenceId} (${(dep.exactAmount ?? dep.amount).toFixed(2)} USDT)`,
  );

  // Send Website Order Received notification to the customer's Telegram DM if linked!
  const [acct] = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.id, dep.accountId))
    .limit(1);
  if (acct?.telegramChatId) {
    const sysSettings = await ensureSystemSettings();
    const tpl = parseBotStartTemplate(sysSettings.botStartTemplate);
    const pidMatch = (dep.verificationNote ?? "").match(/ProductID:\s*(\d+)/i);
    let productDisplay = "Digital Order";
    if (pidMatch) {
      const [prod] = await db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, Number(pidMatch[1])))
        .limit(1);
      if (prod) {
        productDisplay = formatProductDisplayWithEmoji(prod);
      }
    } else {
      const orderMatch = (dep.verificationNote ?? "").match(/Order:\s*([^·]+)/i);
      if (orderMatch) productDisplay = orderMatch[1].trim();
    }
    const msg = renderTelegramTemplate(
      tpl.websiteOrderReceivedMessage || DEFAULT_WEBSITE_ORDER_RECEIVED_MESSAGE,
      {
        name: acct.name,
        product: productDisplay,
        amount: `$${(dep.exactAmount ?? dep.amount).toFixed(2)} USDT`,
        orderCode: dep.referenceId,
        txHash: txReference,
        balance: `$${acct.walletBalance.toFixed(2)} USDT`,
      },
    );
    sendTelegramMessage(acct.telegramChatId, msg).catch(() => {});
  }

  res.json({
    referenceId: updated.referenceId,
    status: updated.status,
    txHash: updated.txHash,
    exactAmount: updated.exactAmount,
  });
});

// Public quote for sequential +0.01/+0.02 BEP20 exact payment amount
router.post("/public/checkout-quote", async (req, res) => {
  const rawAmount = Number(req.body?.amount);
  if (!Number.isFinite(rawAmount) || rawAmount < 0.1) {
    res.status(400).json({ error: "Minimum payment amount is $0.10 USDT" });
    return;
  }
  const base = roundMoney(rawAmount);
  const exactAmount = await generateUniqueExactAmount(base);
  res.json({ baseAmount: base, exactAmount });
});

// Public homepage direct payment transaction submission (min $0.10, unlimited max — goes to Admin for approval)
router.post("/public/payment-transaction", async (req, res) => {
  const customerName = typeof req.body?.customerName === "string" ? req.body.customerName.trim() : "";
  const telegramUsername =
    typeof req.body?.telegramUsername === "string"
      ? req.body.telegramUsername.replace(/^@/, "").trim()
      : "";
  const productName = typeof req.body?.productName === "string" ? req.body.productName.trim() : "";
  const paymentMethod = typeof req.body?.paymentMethod === "string" ? req.body.paymentMethod.trim() : "USDT (BEP20)";
  const txReference = typeof req.body?.txReference === "string" ? req.body.txReference.trim() : "";
  const rawAmount = Number(req.body?.amount);

  if (customerName.length < 2) {
    res.status(400).json({ error: "Please enter your name" });
    return;
  }
  if (!Number.isFinite(rawAmount) || rawAmount < 0.1) {
    res.status(400).json({ error: "Minimum payment amount is $0.10 USDT (no maximum limit)" });
    return;
  }
  if (txReference.length < 3) {
    res.status(400).json({ error: "Please enter your Transaction ID / UTR / Tx Hash" });
    return;
  }

  let account: typeof accountsTable.$inferSelect | undefined;
  if (telegramUsername) {
    const found = await db
      .select()
      .from(accountsTable)
      .where(eq(accountsTable.telegramUsername, telegramUsername))
      .limit(1);
    account = found[0];
  }
  if (!account) {
    const [created] = await db
      .insert(accountsTable)
      .values({
        name: customerName,
        telegramUsername: telegramUsername || null,
        role: "customer",
        status: "active",
        walletBalance: 0,
        totalSpent: 0,
      })
      .returning();
    account = created;
  }

  const amount = roundMoney(rawAmount);
  const exactAmount = amount;
  const referenceId = `PAY-${Date.now().toString(36).toUpperCase()}`;
  const noteParts = [
    `Exact BEP20: ${exactAmount.toFixed(2)} USDT`,
    productName ? `Product: ${productName}` : null,
    telegramUsername ? `Telegram: @${telegramUsername}` : null,
    `TxID: ${txReference}`,
  ].filter(Boolean);

  const [dep] = await db
    .insert(depositsTable)
    .values({
      accountId: account.id,
      method: "usdt_bep20",
      amount,
      exactAmount,
      feeAmount: 0,
      netCredit: amount,
      referenceId,
      txHash: txReference,
      status: "pending",
      verificationNote: noteParts.join(" · "),
    })
    .returning();

  await logActivity(
    customerName,
    "PUBLIC_PAYMENT_SUBMITTED",
    "payment",
    `Submitted ${paymentMethod} payment of ${amount} (Ref: ${referenceId}, Tx: ${txReference})${productName ? ` for ${productName}` : ""}`,
  );

  res.status(201).json({
    id: dep.id,
    referenceId: dep.referenceId,
    amount: dep.amount,
    method: dep.method,
    txHash: dep.txHash,
    status: dep.status,
    createdAt: dep.createdAt.toISOString(),
  });
});

export default router;
