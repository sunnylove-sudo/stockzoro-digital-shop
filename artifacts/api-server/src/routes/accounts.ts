import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import { db, accountsTable, ordersTable, resellerApiKeysTable } from "@workspace/db";
import {
  RegisterAccountBody,
  UpdateAccountApprovalBody,
} from "@workspace/api-zod";
import { generateResellerApiKey, logActivity, sendTelegramMessage } from "../lib/shop-helpers";

const router: IRouter = Router();

router.get("/accounts", async (req, res) => {
  const roleParam = typeof req.query.role === "string" ? req.query.role : "";
  const statusParam =
    typeof req.query.status === "string" ? req.query.status : "";

  const [accounts, orders] = await Promise.all([
    db.select().from(accountsTable).orderBy(desc(accountsTable.createdAt)),
    db.select().from(ordersTable),
  ]);

  const orderCountMap = new Map<number, number>();
  for (const o of orders) {
    orderCountMap.set(o.accountId, (orderCountMap.get(o.accountId) ?? 0) + 1);
  }

  const filtered = accounts.filter((a) => {
    if (roleParam && roleParam !== "all" && a.role !== roleParam) return false;
    if (statusParam && statusParam !== "all" && a.status !== statusParam)
      return false;
    return true;
  });

  res.json(
    filtered.map((a) => ({
      id: a.id,
      name: a.name,
      email: a.email,
      telegramUsername: a.telegramUsername,
      telegramChatId: a.telegramChatId,
      role: a.role,
      status: a.status,
      walletBalance: a.walletBalance,
      totalSpent: a.totalSpent,
      ordersCount: orderCountMap.get(a.id) ?? 0,
      businessName: a.businessName,
      createdAt: a.createdAt.toISOString(),
    })),
  );
});

router.post("/accounts", async (req, res) => {
  const parsed = RegisterAccountBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const data = parsed.data;
  const initialStatus = data.role === "reseller" ? "pending" : "active";

  const [created] = await db
    .insert(accountsTable)
    .values({
      name: data.name,
      email: data.email ?? null,
      telegramUsername: data.telegramUsername ?? null,
      telegramChatId: data.telegramChatId ?? null,
      role: data.role,
      status: initialStatus,
      walletBalance: 0,
      totalSpent: 0,
      businessName: data.businessName ?? null,
    })
    .returning();

  await logActivity(
    data.role === "reseller" ? "Reseller Portal" : "Customer Bot",
    data.role === "reseller" ? "RESELLER_APPLIED" : "CUSTOMER_REGISTERED",
    "account",
    `${created.name} registered as ${created.role} (${created.status})`,
  );

  res.status(201).json({
    id: created.id,
    name: created.name,
    email: created.email,
    telegramUsername: created.telegramUsername,
    telegramChatId: created.telegramChatId,
    role: created.role,
    status: created.status,
    walletBalance: created.walletBalance,
    totalSpent: created.totalSpent,
    ordersCount: 0,
    businessName: created.businessName,
    createdAt: created.createdAt.toISOString(),
  });
});

router.patch("/accounts/:id/approval", async (req, res) => {
  const id = Number(req.params.id);
  if (Number.isNaN(id)) {
    res.status(400).json({ error: "Invalid account ID" });
    return;
  }

  const parsed = UpdateAccountApprovalBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [updated] = await db
    .update(accountsTable)
    .set({ status: parsed.data.status })
    .where(eq(accountsTable.id, id))
    .returning();

  if (!updated) {
    res.status(404).json({ error: "Account not found" });
    return;
  }

  // Notify reseller on Telegram when Admin approves or rejects their request
  if (updated.role === "reseller" && updated.telegramChatId) {
    if (parsed.data.status === "active") {
      sendTelegramMessage(
        updated.telegramChatId,
        `✅ <b>Reseller Access Approved!</b>\n\nCongratulations <b>${updated.name}</b> — your Reseller account is now active. Send /reseller anytime to open your Reseller Portal and access wholesale pricing & API keys.`,
      ).catch(() => {});
    } else if (parsed.data.status === "rejected") {
      sendTelegramMessage(
        updated.telegramChatId,
        `❌ <b>Reseller Request Not Approved</b>\n\nYour reseller access request was not approved at this time. Contact support if you have questions.`,
      ).catch(() => {});
    }
  }

  const orders = await db
    .select()
    .from(ordersTable)
    .where(eq(ordersTable.accountId, updated.id));

  await logActivity(
    "Admin",
    "ACCOUNT_STATUS_CHANGED",
    "account",
    `Set ${updated.role} "${updated.name}" status to ${updated.status}`,
  );

  if (updated.role === "reseller" && updated.status === "active") {
    const existingKeys = await db
      .select()
      .from(resellerApiKeysTable)
      .where(eq(resellerApiKeysTable.accountId, updated.id));

    let keyNotice = "";
    if (existingKeys.length === 0) {
      const { rawKey, keyPrefix, keyHash } = generateResellerApiKey();
      await db.insert(resellerApiKeysTable).values({
        accountId: updated.id,
        label: "Primary Reseller API Key",
        keyPrefix,
        keyHash,
        isActive: true,
        requestCount: 0,
      });
      keyNotice = `\nInitial API Key: <code>${rawKey}</code>`;
    }

    await sendTelegramMessage(
      updated.telegramChatId,
      `<b>Reseller Approved!</b>\nWelcome to Pak Digital Shop Wholesale, ${updated.name}. Your wholesale pricing, reseller wallet, and API access are now unlocked.${keyNotice}`,
    );
  }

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
    ordersCount: orders.length,
    businessName: updated.businessName,
    createdAt: updated.createdAt.toISOString(),
  });
});

export default router;
