import { Router, type IRouter } from "express";
import { eq, desc } from "drizzle-orm";
import {
  db,
  categoriesTable,
  productsTable,
  inventoryTable,
  accountsTable,
  broadcastsTable,
  resellerApiKeysTable,
} from "@workspace/db";
import {
  CreateCategoryBody,
  CreateProductBody,
  UpdateProductBody,
  AddInventoryBulkBody,
} from "@workspace/api-zod";
import {
  computeEffectiveRetailPrice,
  ensureSystemSettings,
  logActivity,
  sendTelegramMessage,
} from "../lib/shop-helpers";

const router: IRouter = Router();

router.get("/categories", async (_req, res) => {
  const [categories, products] = await Promise.all([
    db.select().from(categoriesTable).orderBy(categoriesTable.name),
    db.select().from(productsTable),
  ]);

  const counts = new Map<number, number>();
  for (const p of products) {
    counts.set(p.categoryId, (counts.get(p.categoryId) ?? 0) + 1);
  }

  res.json(
    categories.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      description: c.description,
      productCount: counts.get(c.id) ?? 0,
    })),
  );
});

router.post("/categories", async (req, res) => {
  const parsed = CreateCategoryBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const slug = parsed.data.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

  const [created] = await db
    .insert(categoriesTable)
    .values({
      name: parsed.data.name,
      slug: `${slug}-${Date.now().toString().slice(-4)}`,
      description: parsed.data.description ?? null,
    })
    .returning();

  await logActivity(
    "Admin",
    "CATEGORY_CREATED",
    "catalog",
    `Created category ${created.name}`,
  );

  res.status(201).json({
    id: created.id,
    name: created.name,
    slug: created.slug,
    description: created.description,
    productCount: 0,
  });
});

router.delete("/categories/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (Number.isNaN(id)) {
    res.status(400).json({ error: "Invalid category ID" });
    return;
  }

  const deleted = await db
    .delete(categoriesTable)
    .where(eq(categoriesTable.id, id))
    .returning();
  if (deleted.length === 0) {
    res.status(404).json({ error: "Category not found" });
    return;
  }

  await logActivity(
    "Admin",
    "CATEGORY_DELETED",
    "catalog",
    `Deleted category ${deleted[0].name}`,
  );

  res.json({ success: true, message: "Category deleted" });
});

router.get("/products", async (req, res) => {
  const categoryIdParam = req.query.categoryId
    ? Number(req.query.categoryId)
    : undefined;
  const searchParam =
    typeof req.query.search === "string"
      ? req.query.search.trim().toLowerCase()
      : "";

  const [products, categories, inventory] = await Promise.all([
    db.select().from(productsTable).orderBy(desc(productsTable.createdAt)),
    db.select().from(categoriesTable),
    db.select().from(inventoryTable),
  ]);

  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const stockMap = new Map<number, number>();
  for (const item of inventory) {
    if (item.status === "available") {
      stockMap.set(item.productId, (stockMap.get(item.productId) ?? 0) + 1);
    }
  }

  const filtered = products.filter((p) => {
    if (categoryIdParam && !Number.isNaN(categoryIdParam)) {
      if (p.categoryId !== categoryIdParam) return false;
    }
    if (searchParam) {
      const hay = `${p.name} ${p.description}`.toLowerCase();
      if (!hay.includes(searchParam)) return false;
    }
    return true;
  });

  res.json(
    filtered.map((p) => ({
      id: p.id,
      categoryId: p.categoryId,
      categoryName: catMap.get(p.categoryId) ?? "General",
      name: p.name,
      description: p.description,
      customEmojiId: p.customEmojiId,
      retailPrice: p.retailPrice,
      wholesalePrice: p.wholesalePrice,
      costPrice: p.costPrice,
      discountPercent: p.discountPercent,
      effectiveRetailPrice: computeEffectiveRetailPrice(
        p.retailPrice,
        p.discountPercent,
      ),
      deliveryType: p.deliveryType,
      allowPrebooking: p.allowPrebooking,
      isActive: p.isActive,
      stockCount: stockMap.get(p.id) ?? 0,
      createdAt: p.createdAt.toISOString(),
    })),
  );
});

router.post("/products", async (req, res) => {
  const parsed = CreateProductBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const data = parsed.data;
  const [cat] = await db
    .select()
    .from(categoriesTable)
    .where(eq(categoriesTable.id, data.categoryId));

  if (!cat) {
    res.status(400).json({ error: "Category does not exist" });
    return;
  }

  const nameEmojiMatch = data.name.match(/\[tg:(\d{10,25})(?:\|[^\]]+)?\]/);
  const resolvedEmojiId = data.customEmojiId?.trim() || nameEmojiMatch?.[1] || null;

  const [created] = await db
    .insert(productsTable)
    .values({
      categoryId: data.categoryId,
      name: data.name,
      description: data.description ?? "",
      customEmojiId: resolvedEmojiId,
      retailPrice: data.retailPrice,
      wholesalePrice: data.wholesalePrice,
      costPrice: data.costPrice,
      discountPercent: data.discountPercent ?? 0,
      deliveryType: data.deliveryType ?? "auto",
      allowPrebooking: data.allowPrebooking ?? true,
      isActive: true,
    })
    .returning();

  await logActivity(
    "Admin",
    "PRODUCT_CREATED",
    "catalog",
    `Added product "${created.name}" ($${created.retailPrice} retail / $${created.wholesalePrice} wholesale)`,
  );

  const settings = await ensureSystemSettings();
  const effective = computeEffectiveRetailPrice(
    created.retailPrice,
    created.discountPercent,
  );
  const emojiTag = created.customEmojiId
    ? `<tg-emoji emoji-id="${created.customEmojiId}">✨</tg-emoji> `
    : "";

  const shouldNotify =
    data.notifyCustomers !== false && settings.newProductNotifyEnabled;

  if (shouldNotify) {
    const customers = await db
      .select()
      .from(accountsTable)
      .where(eq(accountsTable.role, "customer"));
    const noticeMsg = `New Digital Product Live: ${created.name} is now available for $${effective.toFixed(2)} USDT! Order via ${settings.telegramBotUsername} or the Customer Storefront.`;

    await db.insert(broadcastsTable).values({
      title: `New Product Alert: ${created.name}`,
      message: noticeMsg,
      audience: "customers",
      recipientCount: customers.length,
      channel: "auto-product-alert",
    });

    for (const c of customers) {
      await sendTelegramMessage(c.telegramChatId, `${emojiTag}<b>New Product!</b>\n${noticeMsg}`);
    }
  }

  // Always notify ALL active Reseller API users & resellers about new products
  const [resellers, activeKeys] = await Promise.all([
    db.select().from(accountsTable).where(eq(accountsTable.role, "reseller")),
    db.select().from(resellerApiKeysTable).where(eq(resellerApiKeysTable.isActive, true)),
  ]);

  const webhookPayload = {
    event: "product.created",
    timestamp: new Date().toISOString(),
    product: {
      id: created.id,
      categoryId: created.categoryId,
      categoryName: cat.name,
      name: created.name,
      description: created.description,
      customEmojiId: created.customEmojiId,
      wholesalePriceUsd: created.wholesalePrice,
      retailPriceUsd: created.retailPrice,
      discountPercent: created.discountPercent,
      deliveryType: created.deliveryType,
      allowPrebooking: created.allowPrebooking,
    },
  };

  let webhooksDispatched = 0;
  for (const key of activeKeys) {
    if (key.webhookUrl && /^https?:\/\//i.test(key.webhookUrl)) {
      webhooksDispatched += 1;
      fetch(key.webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-PDS-Event": "product.created" },
        body: JSON.stringify(webhookPayload),
      }).catch(() => {});
    }
  }

  for (const r of resellers) {
    if (r.status === "active") {
      await sendTelegramMessage(
        r.telegramChatId,
        `${emojiTag}<b>New Wholesale Product Added (API Ready)</b>\nProduct: <b>${created.name}</b>\nCategory: ${cat.name}\nWholesale Price: <b>$${created.wholesalePrice.toFixed(2)} USDT</b>\nRetail Price: $${created.retailPrice.toFixed(2)} USDT\nProduct ID: <code>${created.id}</code>`,
      );
    }
  }

  if (resellers.length > 0 || webhooksDispatched > 0) {
    await db.insert(broadcastsTable).values({
      title: `Reseller API Push: ${created.name}`,
      message: `Dispatched new product details (Wholesale $${created.wholesalePrice.toFixed(2)}, Retail $${created.retailPrice.toFixed(2)}, ID #${created.id}) to ${resellers.length} reseller(s) and ${webhooksDispatched} API webhook(s).`,
      audience: "resellers",
      recipientCount: resellers.length + webhooksDispatched,
      channel: "reseller-api-webhook",
    });
  }

  res.status(201).json({
    id: created.id,
    categoryId: created.categoryId,
    categoryName: cat.name,
    name: created.name,
    description: created.description,
    customEmojiId: created.customEmojiId,
    retailPrice: created.retailPrice,
    wholesalePrice: created.wholesalePrice,
    costPrice: created.costPrice,
    discountPercent: created.discountPercent,
    effectiveRetailPrice: computeEffectiveRetailPrice(
      created.retailPrice,
      created.discountPercent,
    ),
    deliveryType: created.deliveryType,
    allowPrebooking: created.allowPrebooking,
    isActive: created.isActive,
    stockCount: 0,
    createdAt: created.createdAt.toISOString(),
  });
});

router.patch("/products/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (Number.isNaN(id)) {
    res.status(400).json({ error: "Invalid product ID" });
    return;
  }

  const parsed = UpdateProductBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const patchPayload = { ...parsed.data };
  if (patchPayload.name && !patchPayload.customEmojiId) {
    const nameEmojiMatch = patchPayload.name.match(/\[tg:(\d{10,25})(?:\|[^\]]+)?\]/);
    if (nameEmojiMatch?.[1]) {
      patchPayload.customEmojiId = nameEmojiMatch[1];
    }
  }

  const [updated] = await db
    .update(productsTable)
    .set(patchPayload)
    .where(eq(productsTable.id, id))
    .returning();

  if (!updated) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  const [categories, inventory] = await Promise.all([
    db
      .select()
      .from(categoriesTable)
      .where(eq(categoriesTable.id, updated.categoryId)),
    db
      .select()
      .from(inventoryTable)
      .where(eq(inventoryTable.productId, updated.id)),
  ]);

  await logActivity(
    "Admin",
    "PRODUCT_UPDATED",
    "catalog",
    `Updated product "${updated.name}"`,
  );

  res.json({
    id: updated.id,
    categoryId: updated.categoryId,
    categoryName: categories[0]?.name ?? "General",
    name: updated.name,
    description: updated.description,
    customEmojiId: updated.customEmojiId,
    retailPrice: updated.retailPrice,
    wholesalePrice: updated.wholesalePrice,
    costPrice: updated.costPrice,
    discountPercent: updated.discountPercent,
    effectiveRetailPrice: computeEffectiveRetailPrice(
      updated.retailPrice,
      updated.discountPercent,
    ),
    deliveryType: updated.deliveryType,
    allowPrebooking: updated.allowPrebooking,
    isActive: updated.isActive,
    stockCount: inventory.filter((i) => i.status === "available").length,
    createdAt: updated.createdAt.toISOString(),
  });
});

router.delete("/products/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (Number.isNaN(id)) {
    res.status(400).json({ error: "Invalid product ID" });
    return;
  }

  const deleted = await db
    .delete(productsTable)
    .where(eq(productsTable.id, id))
    .returning();

  if (deleted.length === 0) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  await logActivity(
    "Admin",
    "PRODUCT_DELETED",
    "catalog",
    `Deleted product "${deleted[0].name}"`,
  );

  res.json({ success: true, message: "Product deleted" });
});

router.get("/inventory", async (req, res) => {
  const productIdParam = req.query.productId
    ? Number(req.query.productId)
    : undefined;
  const statusParam =
    typeof req.query.status === "string" ? req.query.status : undefined;

  const [items, products] = await Promise.all([
    db.select().from(inventoryTable).orderBy(desc(inventoryTable.createdAt)),
    db.select().from(productsTable),
  ]);

  const prodMap = new Map(products.map((p) => [p.id, p.name]));

  const filtered = items.filter((item) => {
    if (productIdParam && !Number.isNaN(productIdParam)) {
      if (item.productId !== productIdParam) return false;
    }
    if (statusParam && statusParam !== "all") {
      if (item.status !== statusParam) return false;
    }
    return true;
  });

  res.json(
    filtered.map((item) => ({
      id: item.id,
      productId: item.productId,
      productName: prodMap.get(item.productId) ?? "Unknown Product",
      credentialPayload: item.credentialPayload,
      status: item.status,
      assignedOrderId: item.assignedOrderId,
      createdAt: item.createdAt.toISOString(),
    })),
  );
});

router.post("/inventory/bulk", async (req, res) => {
  const parsed = AddInventoryBulkBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [product] = await db
    .select()
    .from(productsTable)
    .where(eq(productsTable.id, parsed.data.productId));

  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  const cleanCreds = parsed.data.credentials
    .map((c) => c.trim())
    .filter((c) => c.length > 0);

  if (cleanCreds.length === 0) {
    res.status(400).json({ error: "No valid credentials provided" });
    return;
  }

  const inserted = await db
    .insert(inventoryTable)
    .values(
      cleanCreds.map((credentialPayload) => ({
        productId: product.id,
        credentialPayload,
        status: "available",
      })),
    )
    .returning();

  await logActivity(
    "Admin",
    "INVENTORY_LOADED",
    "inventory",
    `Added ${inserted.length} keys/credentials for "${product.name}"`,
  );

  res.status(201).json(
    inserted.map((item) => ({
      id: item.id,
      productId: item.productId,
      productName: product.name,
      credentialPayload: item.credentialPayload,
      status: item.status,
      assignedOrderId: item.assignedOrderId,
      createdAt: item.createdAt.toISOString(),
    })),
  );
});

router.delete("/inventory/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (Number.isNaN(id)) {
    res.status(400).json({ error: "Invalid inventory ID" });
    return;
  }

  const deleted = await db
    .delete(inventoryTable)
    .where(eq(inventoryTable.id, id))
    .returning();

  if (deleted.length === 0) {
    res.status(404).json({ error: "Inventory item not found" });
    return;
  }

  res.json({ success: true, message: "Inventory item deleted" });
});

export default router;
