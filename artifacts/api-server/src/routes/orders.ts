import { Router, type IRouter } from "express";
import { and, eq, desc } from "drizzle-orm";
import {
  db,
  accountsTable,
  productsTable,
  inventoryTable,
  ordersTable,
  walletTransactionsTable,
  prebookingsTable,
} from "@workspace/db";
import {
  CreateOrderBody,
  DeliverOrderManuallyBody,
  CreatePrebookingBody,
  FulfillPrebookingBody,
} from "@workspace/api-zod";
import {
  computeEffectiveRetailPrice,
  DEFAULT_ORDER_DELIVERY_MESSAGE,
  ensureSystemSettings,
  formatProductDisplayWithEmoji,
  generateOrderCode,
  logActivity,
  parseBotStartTemplate,
  renderTelegramTemplate,
  resolvePurchasePrice,
  roundMoney,
  sendTelegramMessage,
} from "../lib/shop-helpers";

const router: IRouter = Router();

router.get("/orders", async (req, res) => {
  const accountIdParam = req.query.accountId
    ? Number(req.query.accountId)
    : undefined;
  const statusParam =
    typeof req.query.status === "string" ? req.query.status : "";
  const channelParam =
    typeof req.query.channel === "string" ? req.query.channel : "";

  const [orders, accounts, products] = await Promise.all([
    db.select().from(ordersTable).orderBy(desc(ordersTable.createdAt)),
    db.select().from(accountsTable),
    db.select().from(productsTable),
  ]);

  const accMap = new Map(accounts.map((a) => [a.id, a]));
  const prodMap = new Map(products.map((p) => [p.id, p]));

  const filtered = orders.filter((o) => {
    if (accountIdParam && !Number.isNaN(accountIdParam)) {
      if (o.accountId !== accountIdParam) return false;
    }
    if (statusParam && statusParam !== "all" && o.status !== statusParam)
      return false;
    if (channelParam && channelParam !== "all" && o.channel !== channelParam)
      return false;
    return true;
  });

  res.json(
    filtered.map((o) => {
      const acc = accMap.get(o.accountId);
      const prod = prodMap.get(o.productId);
      return {
        id: o.id,
        orderCode: o.orderCode,
        accountId: o.accountId,
        accountName: acc?.name ?? "Unknown",
        accountRole: acc?.role ?? "customer",
        productId: o.productId,
        productName: prod?.name ?? "Deleted Product",
        quantity: o.quantity,
        unitPrice: o.unitPrice,
        totalAmount: o.totalAmount,
        profitAmount: o.profitAmount,
        channel: o.channel,
        deliveryType: o.deliveryType,
        status: o.status,
        deliveredPayload: o.deliveredPayload,
        createdAt: o.createdAt.toISOString(),
        deliveredAt: o.deliveredAt ? o.deliveredAt.toISOString() : null,
      };
    }),
  );
});

router.post("/orders", async (req, res) => {
  const parsed = CreateOrderBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const settings = await ensureSystemSettings();
  if (settings.maintenanceMode) {
    res.status(503).json({
      error: settings.maintenanceMessage || "Store is in maintenance mode",
    });
    return;
  }

  const data = parsed.data;
  const [[account], [product]] = await Promise.all([
    db.select().from(accountsTable).where(eq(accountsTable.id, data.accountId)),
    db.select().from(productsTable).where(eq(productsTable.id, data.productId)),
  ]);

  if (!account) {
    res.status(404).json({ error: "Account not found" });
    return;
  }
  if (account.status !== "active") {
    res
      .status(403)
      .json({ error: `Account is ${account.status} and cannot place orders` });
    return;
  }
  if (!product || !product.isActive) {
    res.status(404).json({ error: "Product not available" });
    return;
  }

  const unitPrice = resolvePurchasePrice(product, account);
  const totalAmount = roundMoney(unitPrice * data.quantity);
  const profitAmount = roundMoney((unitPrice - product.costPrice) * data.quantity);

  if (account.walletBalance < totalAmount) {
    res.status(400).json({
      error: `Insufficient wallet balance. Required $${totalAmount.toFixed(2)}, available $${account.walletBalance.toFixed(2)}.`,
    });
    return;
  }

  let status: "pending" | "delivered" = "pending";
  let deliveredPayload: string | null = null;
  let deliveredAt: Date | null = null;
  let assignedIds: number[] = [];

  if (product.deliveryType === "auto") {
    const availableStock = await db
      .select()
      .from(inventoryTable)
      .where(
        and(
          eq(inventoryTable.productId, product.id),
          eq(inventoryTable.status, "available"),
        ),
      )
      .limit(data.quantity);

    if (availableStock.length >= data.quantity) {
      assignedIds = availableStock.map((s) => s.id);
      deliveredPayload = availableStock
        .map((s) => s.credentialPayload)
        .join("\n");
      status = "delivered";
      deliveredAt = new Date();
    }
  }

  const orderCode = generateOrderCode();
  const [createdOrder] = await db
    .insert(ordersTable)
    .values({
      orderCode,
      accountId: account.id,
      productId: product.id,
      quantity: data.quantity,
      unitPrice,
      totalAmount,
      profitAmount,
      channel: data.channel ?? "web",
      deliveryType: product.deliveryType,
      status,
      deliveredPayload,
      deliveredAt,
    })
    .returning();

  for (const invId of assignedIds) {
    await db
      .update(inventoryTable)
      .set({ status: "assigned", assignedOrderId: createdOrder.id })
      .where(eq(inventoryTable.id, invId));
  }

  const newBalance = roundMoney(account.walletBalance - totalAmount);
  const newSpent = roundMoney(account.totalSpent + totalAmount);
  await db
    .update(accountsTable)
    .set({ walletBalance: newBalance, totalSpent: newSpent })
    .where(eq(accountsTable.id, account.id));

  await db.insert(walletTransactionsTable).values({
    accountId: account.id,
    type: "purchase",
    amount: -totalAmount,
    balanceAfter: newBalance,
    description: `Order ${orderCode}: ${data.quantity}x ${product.name}`,
  });

  await logActivity(
    account.name,
    status === "delivered" ? "ORDER_AUTO_DELIVERED" : "ORDER_PLACED_PENDING",
    "order",
    `Order ${orderCode} (${data.quantity}x ${product.name}, $${totalAmount.toFixed(2)} via ${createdOrder.channel})`,
  );

  const sysSettings = await ensureSystemSettings();
  const tpl = parseBotStartTemplate(sysSettings.botStartTemplate);
  await sendTelegramMessage(
    account.telegramChatId,
    status === "delivered"
      ? renderTelegramTemplate(tpl.orderDeliveryMessage || DEFAULT_ORDER_DELIVERY_MESSAGE, {
          product: formatProductDisplayWithEmoji(product),
          orderCode,
          quantity: data.quantity,
          amount: `$${totalAmount.toFixed(2)} USDT`,
          name: account.name,
          credentials: deliveredPayload ?? "Delivered",
          balance: `$${newBalance.toFixed(2)} USDT`,
        })
      : `<b>Order Received (${orderCode})</b>\nProduct: ${formatProductDisplayWithEmoji(product)} × ${data.quantity}\nOur team will deliver your credentials shortly.`,
  );

  res.status(201).json({
    id: createdOrder.id,
    orderCode: createdOrder.orderCode,
    accountId: createdOrder.accountId,
    accountName: account.name,
    accountRole: account.role,
    productId: createdOrder.productId,
    productName: product.name,
    quantity: createdOrder.quantity,
    unitPrice: createdOrder.unitPrice,
    totalAmount: createdOrder.totalAmount,
    profitAmount: createdOrder.profitAmount,
    channel: createdOrder.channel,
    deliveryType: createdOrder.deliveryType,
    status: createdOrder.status,
    deliveredPayload: createdOrder.deliveredPayload,
    createdAt: createdOrder.createdAt.toISOString(),
    deliveredAt: createdOrder.deliveredAt
      ? createdOrder.deliveredAt.toISOString()
      : null,
  });
});

router.patch("/orders/:id/deliver", async (req, res) => {
  const id = Number(req.params.id);
  if (Number.isNaN(id)) {
    res.status(400).json({ error: "Invalid order ID" });
    return;
  }

  const parsed = DeliverOrderManuallyBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [order] = await db
    .select()
    .from(ordersTable)
    .where(eq(ordersTable.id, id));

  if (!order) {
    res.status(404).json({ error: "Order not found" });
    return;
  }

  const [[account], [product]] = await Promise.all([
    db.select().from(accountsTable).where(eq(accountsTable.id, order.accountId)),
    db.select().from(productsTable).where(eq(productsTable.id, order.productId)),
  ]);

  const now = new Date();
  const [updated] = await db
    .update(ordersTable)
    .set({
      status: parsed.data.status,
      deliveredPayload:
        parsed.data.deliveredPayload ?? order.deliveredPayload ?? null,
      deliveredAt: parsed.data.status === "delivered" ? now : order.deliveredAt,
    })
    .where(eq(ordersTable.id, id))
    .returning();

  if (parsed.data.status === "refunded" && order.status !== "refunded" && account) {
    const newBalance = roundMoney(account.walletBalance + order.totalAmount);
    await db
      .update(accountsTable)
      .set({ walletBalance: newBalance })
      .where(eq(accountsTable.id, account.id));

    await db.insert(walletTransactionsTable).values({
      accountId: account.id,
      type: "refund",
      amount: order.totalAmount,
      balanceAfter: newBalance,
      description: `Refund for Order ${order.orderCode}`,
    });
  }

  if (account) {
    const sysSettings = await ensureSystemSettings();
    const tpl = parseBotStartTemplate(sysSettings.botStartTemplate);
    await sendTelegramMessage(
      account.telegramChatId,
      parsed.data.status === "delivered"
        ? renderTelegramTemplate(tpl.orderDeliveryMessage || DEFAULT_ORDER_DELIVERY_MESSAGE, {
            product: product ? formatProductDisplayWithEmoji(product) : `Product #${order.productId}`,
            orderCode: order.orderCode,
            quantity: order.quantity,
            amount: `$${order.totalAmount.toFixed(2)} USDT`,
            name: account.name,
            credentials: updated.deliveredPayload ?? "Delivered by admin",
            balance: `$${account.walletBalance.toFixed(2)} USDT`,
          })
        : `<b>Order Update (${order.orderCode})</b>\nStatus changed to: ${parsed.data.status}`,
    );
  }

  await logActivity(
    "Admin",
    `ORDER_${parsed.data.status.toUpperCase()}`,
    "order",
    `Updated order ${order.orderCode} to ${parsed.data.status}`,
  );

  res.json({
    id: updated.id,
    orderCode: updated.orderCode,
    accountId: updated.accountId,
    accountName: account?.name ?? "Unknown",
    accountRole: account?.role ?? "customer",
    productId: updated.productId,
    productName: product?.name ?? "Unknown",
    quantity: updated.quantity,
    unitPrice: updated.unitPrice,
    totalAmount: updated.totalAmount,
    profitAmount: updated.profitAmount,
    channel: updated.channel,
    deliveryType: updated.deliveryType,
    status: updated.status,
    deliveredPayload: updated.deliveredPayload,
    createdAt: updated.createdAt.toISOString(),
    deliveredAt: updated.deliveredAt ? updated.deliveredAt.toISOString() : null,
  });
});

router.get("/prebookings", async (req, res) => {
  const accountIdParam = req.query.accountId
    ? Number(req.query.accountId)
    : undefined;

  const [prebookings, accounts, products] = await Promise.all([
    db.select().from(prebookingsTable).orderBy(desc(prebookingsTable.createdAt)),
    db.select().from(accountsTable),
    db.select().from(productsTable),
  ]);

  const accMap = new Map(accounts.map((a) => [a.id, a.name]));
  const prodMap = new Map(products.map((p) => [p.id, p.name]));

  const filtered = prebookings.filter((pb) => {
    if (accountIdParam && !Number.isNaN(accountIdParam)) {
      if (pb.accountId !== accountIdParam) return false;
    }
    return true;
  });

  res.json(
    filtered.map((pb) => ({
      id: pb.id,
      accountId: pb.accountId,
      accountName: accMap.get(pb.accountId) ?? "Unknown",
      productId: pb.productId,
      productName: prodMap.get(pb.productId) ?? "Unknown",
      quantity: pb.quantity,
      unitWholesalePrice: pb.unitWholesalePrice,
      reservedAmount: pb.reservedAmount,
      status: pb.status,
      notes: pb.notes,
      createdAt: pb.createdAt.toISOString(),
    })),
  );
});

router.post("/prebookings", async (req, res) => {
  const parsed = CreatePrebookingBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const data = parsed.data;
  const [[account], [product]] = await Promise.all([
    db.select().from(accountsTable).where(eq(accountsTable.id, data.accountId)),
    db.select().from(productsTable).where(eq(productsTable.id, data.productId)),
  ]);

  if (!account || account.role !== "reseller" || account.status !== "active") {
    res.status(403).json({
      error: "Only approved resellers can place wholesale pre-bookings",
    });
    return;
  }
  if (!product || !product.allowPrebooking) {
    res.status(400).json({ error: "Product does not allow pre-booking" });
    return;
  }

  const reservedAmount = roundMoney(product.wholesalePrice * data.quantity);
  if (account.walletBalance < reservedAmount) {
    res.status(400).json({
      error: `Insufficient reseller wallet balance for pre-booking ($${reservedAmount.toFixed(2)} required)`,
    });
    return;
  }

  const newBalance = roundMoney(account.walletBalance - reservedAmount);
  await db
    .update(accountsTable)
    .set({ walletBalance: newBalance })
    .where(eq(accountsTable.id, account.id));

  await db.insert(walletTransactionsTable).values({
    accountId: account.id,
    type: "prebooking",
    amount: -reservedAmount,
    balanceAfter: newBalance,
    description: `Pre-booking reserved: ${data.quantity}x ${product.name}`,
  });

  const [created] = await db
    .insert(prebookingsTable)
    .values({
      accountId: account.id,
      productId: product.id,
      quantity: data.quantity,
      unitWholesalePrice: product.wholesalePrice,
      reservedAmount,
      status: "reserved",
      notes: data.notes ?? null,
    })
    .returning();

  await logActivity(
    account.name,
    "PREBOOKING_CREATED",
    "reseller",
    `Pre-booked ${data.quantity}x ${product.name} ($${reservedAmount.toFixed(2)} reserved)`,
  );

  res.status(201).json({
    id: created.id,
    accountId: created.accountId,
    accountName: account.name,
    productId: created.productId,
    productName: product.name,
    quantity: created.quantity,
    unitWholesalePrice: created.unitWholesalePrice,
    reservedAmount: created.reservedAmount,
    status: created.status,
    notes: created.notes,
    createdAt: created.createdAt.toISOString(),
  });
});

router.patch("/prebookings/:id/fulfill", async (req, res) => {
  const id = Number(req.params.id);
  if (Number.isNaN(id)) {
    res.status(400).json({ error: "Invalid pre-booking ID" });
    return;
  }

  const parsed = FulfillPrebookingBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [pb] = await db
    .select()
    .from(prebookingsTable)
    .where(eq(prebookingsTable.id, id));

  if (!pb) {
    res.status(404).json({ error: "Pre-booking not found" });
    return;
  }

  const [[account], [product]] = await Promise.all([
    db.select().from(accountsTable).where(eq(accountsTable.id, pb.accountId)),
    db.select().from(productsTable).where(eq(productsTable.id, pb.productId)),
  ]);

  const [updated] = await db
    .update(prebookingsTable)
    .set({ status: parsed.data.status })
    .where(eq(prebookingsTable.id, id))
    .returning();

  if (parsed.data.status === "cancelled" && pb.status === "reserved" && account) {
    const newBalance = roundMoney(account.walletBalance + pb.reservedAmount);
    await db
      .update(accountsTable)
      .set({ walletBalance: newBalance })
      .where(eq(accountsTable.id, account.id));

    await db.insert(walletTransactionsTable).values({
      accountId: account.id,
      type: "refund",
      amount: pb.reservedAmount,
      balanceAfter: newBalance,
      description: `Pre-booking #${pb.id} cancelled & refunded`,
    });
  } else if (
    parsed.data.status === "fulfilled" &&
    pb.status === "reserved" &&
    account &&
    product
  ) {
    const orderCode = generateOrderCode();
    const profitAmount = roundMoney(
      (pb.unitWholesalePrice - product.costPrice) * pb.quantity,
    );
    await db.insert(ordersTable).values({
      orderCode,
      accountId: account.id,
      productId: product.id,
      quantity: pb.quantity,
      unitPrice: pb.unitWholesalePrice,
      totalAmount: pb.reservedAmount,
      profitAmount,
      channel: "web",
      deliveryType: "manual",
      status: "delivered",
      deliveredPayload:
        parsed.data.deliveredPayload ??
        `Pre-booking #${pb.id} fulfilled (${pb.quantity}x ${product.name})`,
      deliveredAt: new Date(),
    });
  }

  await logActivity(
    "Admin",
    `PREBOOKING_${parsed.data.status.toUpperCase()}`,
    "reseller",
    `Pre-booking #${pb.id} marked as ${parsed.data.status}`,
  );

  res.json({
    id: updated.id,
    accountId: updated.accountId,
    accountName: account?.name ?? "Unknown",
    productId: updated.productId,
    productName: product?.name ?? "Unknown",
    quantity: updated.quantity,
    unitWholesalePrice: updated.unitWholesalePrice,
    reservedAmount: updated.reservedAmount,
    status: updated.status,
    notes: updated.notes,
    createdAt: updated.createdAt.toISOString(),
  });
});

export default router;
