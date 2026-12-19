import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { and, eq, desc } from "drizzle-orm";
import {
  db,
  accountsTable,
  productsTable,
  inventoryTable,
  ordersTable,
  walletTransactionsTable,
  resellerApiKeysTable,
  resellerProductOverridesTable,
  apiUsageLogsTable,
} from "@workspace/db";
import { CreateApiKeyBody } from "@workspace/api-zod";
import {
  generateOrderCode,
  generateResellerApiKey,
  hashApiKey,
  logActivity,
  roundMoney,
} from "../lib/shop-helpers";

const router: IRouter = Router();

router.get("/reseller/api-keys", async (req, res) => {
  const accountIdParam = req.query.accountId
    ? Number(req.query.accountId)
    : undefined;

  const [keys, accounts] = await Promise.all([
    db
      .select()
      .from(resellerApiKeysTable)
      .orderBy(desc(resellerApiKeysTable.createdAt)),
    db.select().from(accountsTable),
  ]);

  const accMap = new Map(accounts.map((a) => [a.id, a.name]));

  const filtered = keys.filter((k) => {
    if (accountIdParam && !Number.isNaN(accountIdParam)) {
      if (k.accountId !== accountIdParam) return false;
    }
    return true;
  });

  res.json(
    filtered.map((k) => ({
      id: k.id,
      accountId: k.accountId,
      accountName: accMap.get(k.accountId) ?? "Unknown",
      label: k.label,
      keyPrefix: k.keyPrefix,
      rawKey: null,
      webhookUrl: k.webhookUrl ?? null,
      isActive: k.isActive,
      requestCount: k.requestCount,
      lastUsedAt: k.lastUsedAt ? k.lastUsedAt.toISOString() : null,
      createdAt: k.createdAt.toISOString(),
    })),
  );
});

router.post("/reseller/api-keys", async (req, res) => {
  const parsed = CreateApiKeyBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [account] = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.id, parsed.data.accountId));

  if (!account || account.role !== "reseller" || account.status !== "active") {
    res.status(403).json({
      error: "API keys can only be generated for approved resellers",
    });
    return;
  }

  const { rawKey, keyPrefix, keyHash } = generateResellerApiKey();
  const [created] = await db
    .insert(resellerApiKeysTable)
    .values({
      accountId: account.id,
      label: parsed.data.label,
      keyPrefix,
      keyHash,
      webhookUrl: parsed.data.webhookUrl?.trim() || null,
      isActive: true,
      requestCount: 0,
    })
    .returning();

  await logActivity(
    account.name,
    "API_KEY_CREATED",
    "reseller",
    `Generated Reseller API key "${created.label}" (${keyPrefix}...)`,
  );

  res.status(201).json({
    id: created.id,
    accountId: created.accountId,
    accountName: account.name,
    label: created.label,
    keyPrefix: created.keyPrefix,
    rawKey,
    webhookUrl: created.webhookUrl ?? null,
    isActive: created.isActive,
    requestCount: created.requestCount,
    lastUsedAt: null,
    createdAt: created.createdAt.toISOString(),
  });
});

router.delete("/reseller/api-keys/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (Number.isNaN(id)) {
    res.status(400).json({ error: "Invalid key ID" });
    return;
  }

  const [updated] = await db
    .update(resellerApiKeysTable)
    .set({ isActive: false })
    .where(eq(resellerApiKeysTable.id, id))
    .returning();

  if (!updated) {
    res.status(404).json({ error: "API key not found" });
    return;
  }

  await logActivity(
    "Admin",
    "API_KEY_REVOKED",
    "reseller",
    `Revoked API key "${updated.label}" (${updated.keyPrefix}...)`,
  );

  res.json({ success: true, message: "API key revoked" });
});

router.get("/reseller/api-usage", async (req, res) => {
  const accountIdParam = req.query.accountId
    ? Number(req.query.accountId)
    : undefined;

  const [logs, accounts, orders] = await Promise.all([
    db
      .select()
      .from(apiUsageLogsTable)
      .orderBy(desc(apiUsageLogsTable.createdAt))
      .limit(100),
    db.select().from(accountsTable),
    db.select().from(ordersTable),
  ]);

  const accMap = new Map(accounts.map((a) => [a.id, a.name]));

  const filteredLogs = logs.filter((l) => {
    if (accountIdParam && !Number.isNaN(accountIdParam)) {
      if (l.accountId !== accountIdParam) return false;
    }
    return true;
  });

  const totalRequests = filteredLogs.length;
  const okCount = filteredLogs.filter(
    (l) => l.statusCode >= 200 && l.statusCode < 400,
  ).length;
  const successRate =
    totalRequests > 0 ? roundMoney((okCount / totalRequests) * 100) : 100;
  const avgLatencyMs =
    totalRequests > 0
      ? Math.round(
          filteredLogs.reduce((sum, l) => sum + l.latencyMs, 0) / totalRequests,
        )
      : 0;

  const ordersViaApi = orders.filter((o) => {
    if (o.channel !== "api") return false;
    if (accountIdParam && !Number.isNaN(accountIdParam)) {
      return o.accountId === accountIdParam;
    }
    return true;
  }).length;

  res.json({
    totalRequests,
    successRate,
    avgLatencyMs,
    ordersViaApi,
    recentLogs: filteredLogs.slice(0, 25).map((l) => ({
      id: l.id,
      accountId: l.accountId,
      accountName: accMap.get(l.accountId) ?? "Unknown",
      endpoint: l.endpoint,
      method: l.method,
      statusCode: l.statusCode,
      latencyMs: l.latencyMs,
      createdAt: l.createdAt.toISOString(),
    })),
  });
});

// Per-reseller product customization (custom name with premium emojis, description, custom selling price)
router.get("/reseller/product-overrides", async (req, res) => {
  const accountId = Number(req.query.accountId);
  if (!Number.isInteger(accountId) || accountId <= 0) {
    res.status(400).json({ error: "Valid accountId is required" });
    return;
  }

  const rows = await db
    .select()
    .from(resellerProductOverridesTable)
    .where(eq(resellerProductOverridesTable.accountId, accountId));

  res.json(
    rows.map((r) => ({
      id: r.id,
      accountId: r.accountId,
      productId: r.productId,
      customName: r.customName ?? "",
      customDescription: r.customDescription ?? "",
      customEmojiId: r.customEmojiId ?? null,
      customPrice: r.customPrice ?? null,
      updatedAt: r.updatedAt.toISOString(),
    })),
  );
});

router.put("/reseller/product-overrides", async (req, res) => {
  const accountId = Number(req.body?.accountId);
  const productId = Number(req.body?.productId);
  const customName = typeof req.body?.customName === "string" ? req.body.customName.trim() : "";
  const customDescription =
    typeof req.body?.customDescription === "string" ? req.body.customDescription.trim() : "";
  const customEmojiId =
    typeof req.body?.customEmojiId === "string" && req.body.customEmojiId.trim()
      ? req.body.customEmojiId.trim()
      : null;
  const rawPrice = req.body?.customPrice;
  const customPrice =
    rawPrice !== null && rawPrice !== undefined && rawPrice !== "" && Number.isFinite(Number(rawPrice)) && Number(rawPrice) > 0
      ? roundMoney(Number(rawPrice))
      : null;

  if (!Number.isInteger(accountId) || accountId <= 0 || !Number.isInteger(productId) || productId <= 0) {
    res.status(400).json({ error: "Valid accountId and productId are required" });
    return;
  }

  const [existing] = await db
    .select()
    .from(resellerProductOverridesTable)
    .where(
      and(
        eq(resellerProductOverridesTable.accountId, accountId),
        eq(resellerProductOverridesTable.productId, productId),
      ),
    )
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(resellerProductOverridesTable)
      .set({
        customName: customName || null,
        customDescription: customDescription || null,
        customEmojiId,
        customPrice,
        updatedAt: new Date(),
      })
      .where(eq(resellerProductOverridesTable.id, existing.id))
      .returning();

    res.json({
      id: updated.id,
      accountId: updated.accountId,
      productId: updated.productId,
      customName: updated.customName ?? "",
      customDescription: updated.customDescription ?? "",
      customEmojiId: updated.customEmojiId ?? null,
      customPrice: updated.customPrice ?? null,
      updatedAt: updated.updatedAt.toISOString(),
    });
    return;
  }

  const [created] = await db
    .insert(resellerProductOverridesTable)
    .values({
      accountId,
      productId,
      customName: customName || null,
      customDescription: customDescription || null,
      customEmojiId,
      customPrice,
    })
    .returning();

  res.status(201).json({
    id: created.id,
    accountId: created.accountId,
    productId: created.productId,
    customName: created.customName ?? "",
    customDescription: created.customDescription ?? "",
    customEmojiId: created.customEmojiId ?? null,
    customPrice: created.customPrice ?? null,
    updatedAt: created.updatedAt.toISOString(),
  });
});

// Live Reseller External API v1 (authenticated via X-API-Key header)
interface ResellerAuthRequest extends Request {
  resellerAccount?: typeof accountsTable.$inferSelect;
  apiStartTime?: number;
}

async function requireResellerApiKey(
  req: ResellerAuthRequest,
  res: Response,
  next: NextFunction,
) {
  req.apiStartTime = Date.now();
  const rawKey = req.header("X-API-Key") ?? req.header("x-api-key");
  if (!rawKey) {
    res.status(401).json({ error: "Missing X-API-Key header" });
    return;
  }

  const keyHash = hashApiKey(rawKey.trim());
  const [keyRow] = await db
    .select()
    .from(resellerApiKeysTable)
    .where(
      and(
        eq(resellerApiKeysTable.keyHash, keyHash),
        eq(resellerApiKeysTable.isActive, true),
      ),
    );

  if (!keyRow) {
    res.status(401).json({ error: "Invalid or revoked Reseller API key" });
    return;
  }

  const [account] = await db
    .select()
    .from(accountsTable)
    .where(eq(accountsTable.id, keyRow.accountId));

  if (!account || account.status !== "active") {
    res.status(403).json({ error: "Reseller account is not active" });
    return;
  }

  await db
    .update(resellerApiKeysTable)
    .set({
      requestCount: keyRow.requestCount + 1,
      lastUsedAt: new Date(),
    })
    .where(eq(resellerApiKeysTable.id, keyRow.id));

  req.resellerAccount = account;

  res.on("finish", () => {
    const latencyMs = Math.max(1, Date.now() - (req.apiStartTime ?? Date.now()));
    db.insert(apiUsageLogsTable)
      .values({
        accountId: account.id,
        endpoint: `/api${req.path}`,
        method: req.method,
        statusCode: res.statusCode,
        latencyMs,
      })
      .catch(() => {});
  });

  next();
}

router.get(
  "/v1/reseller/balance",
  requireResellerApiKey,
  async (req: ResellerAuthRequest, res) => {
    const acc = req.resellerAccount!;
    res.json({
      resellerId: acc.id,
      businessName: acc.businessName ?? acc.name,
      walletBalanceUsd: acc.walletBalance,
      totalSpentUsd: acc.totalSpent,
      currency: "USDT",
    });
  },
);

router.get(
  "/v1/reseller/products",
  requireResellerApiKey,
  async (req: ResellerAuthRequest, res) => {
    const acc = req.resellerAccount!;
    const [products, inventory, overrides] = await Promise.all([
      db.select().from(productsTable).where(eq(productsTable.isActive, true)),
      db.select().from(inventoryTable),
      db
        .select()
        .from(resellerProductOverridesTable)
        .where(eq(resellerProductOverridesTable.accountId, acc.id)),
    ]);

    const stockMap = new Map<number, number>();
    for (const item of inventory) {
      if (item.status === "available") {
        stockMap.set(item.productId, (stockMap.get(item.productId) ?? 0) + 1);
      }
    }

    const overrideMap = new Map(overrides.map((o) => [o.productId, o]));

    res.json(
      products.map((p) => {
        const ov = overrideMap.get(p.id);
        return {
          id: p.id,
          name: ov?.customName?.trim() || p.name,
          baseName: p.name,
          description: ov?.customDescription?.trim() || p.description,
          customEmojiId: ov?.customEmojiId ?? p.customEmojiId ?? null,
          wholesalePriceUsd: p.wholesalePrice,
          retailPriceUsd: p.retailPrice,
          customSellingPriceUsd: ov?.customPrice ?? p.retailPrice,
          deliveryType: p.deliveryType,
          availableStock: stockMap.get(p.id) ?? 0,
        };
      }),
    );
  },
);

router.post(
  "/v1/reseller/orders",
  requireResellerApiKey,
  async (req: ResellerAuthRequest, res) => {
    const acc = req.resellerAccount!;
    const productId = Number(req.body?.productId);
    const quantity = Math.max(1, Number(req.body?.quantity ?? 1));

    if (!productId || Number.isNaN(productId)) {
      res.status(400).json({ error: "productId is required" });
      return;
    }

    const [product] = await db
      .select()
      .from(productsTable)
      .where(eq(productsTable.id, productId));

    if (!product || !product.isActive) {
      res.status(404).json({ error: "Product not found or inactive" });
      return;
    }

    const totalAmount = roundMoney(product.wholesalePrice * quantity);
    const profitAmount = roundMoney(
      (product.wholesalePrice - product.costPrice) * quantity,
    );

    if (acc.walletBalance < totalAmount) {
      res.status(400).json({
        error: "Insufficient reseller wallet balance",
        requiredUsd: totalAmount,
        availableUsd: acc.walletBalance,
      });
      return;
    }

    let status: "pending" | "delivered" = "pending";
    let deliveredPayload: string | null = null;
    let assignedIds: number[] = [];

    if (product.deliveryType === "auto") {
      const stock = await db
        .select()
        .from(inventoryTable)
        .where(
          and(
            eq(inventoryTable.productId, product.id),
            eq(inventoryTable.status, "available"),
          ),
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
        accountId: acc.id,
        productId: product.id,
        quantity,
        unitPrice: product.wholesalePrice,
        totalAmount,
        profitAmount,
        channel: "api",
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

    const newBalance = roundMoney(acc.walletBalance - totalAmount);
    await db
      .update(accountsTable)
      .set({
        walletBalance: newBalance,
        totalSpent: roundMoney(acc.totalSpent + totalAmount),
      })
      .where(eq(accountsTable.id, acc.id));

    await db.insert(walletTransactionsTable).values({
      accountId: acc.id,
      type: "purchase",
      amount: -totalAmount,
      balanceAfter: newBalance,
      description: `API Order ${orderCode}: ${quantity}x ${product.name}`,
    });

    await logActivity(
      "Reseller API",
      "API_ORDER_CREATED",
      "order",
      `${acc.businessName ?? acc.name} ordered ${quantity}x ${product.name} (${orderCode}) via API`,
    );

    res.status(201).json({
      orderCode: order.orderCode,
      status: order.status,
      productName: product.name,
      quantity,
      totalChargedUsd: totalAmount,
      remainingBalanceUsd: newBalance,
      credentials: deliveredPayload ? deliveredPayload.split("\n") : [],
    });
  },
);

export default router;
