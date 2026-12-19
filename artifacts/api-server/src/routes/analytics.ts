import { Router, type IRouter } from "express";
import {
  db,
  ordersTable,
  depositsTable,
  accountsTable,
  inventoryTable,
  apiUsageLogsTable,
  productsTable,
  categoriesTable,
} from "@workspace/db";
import { roundMoney } from "../lib/shop-helpers";

const router: IRouter = Router();

router.get("/analytics/summary", async (_req, res) => {
  const [orders, deposits, accounts, inventory, apiLogs] = await Promise.all([
    db.select().from(ordersTable),
    db.select().from(depositsTable),
    db.select().from(accountsTable),
    db.select().from(inventoryTable),
    db.select().from(apiUsageLogsTable),
  ]);

  const completedOrders = orders.filter((o) => o.status !== "refunded" && o.status !== "cancelled");
  const totalRevenue = roundMoney(
    completedOrders.reduce((sum, o) => sum + o.totalAmount, 0),
  );
  const totalProfit = roundMoney(
    completedOrders.reduce((sum, o) => sum + o.profitAmount, 0),
  );
  const pendingOrders = orders.filter((o) => o.status === "pending").length;
  const pendingDeposits = deposits.filter((d) => d.status === "pending").length;

  const activeCustomers = accounts.filter(
    (a) => a.role === "customer" && a.status === "active",
  ).length;
  const approvedResellers = accounts.filter(
    (a) => a.role === "reseller" && a.status === "active",
  ).length;
  const pendingResellers = accounts.filter(
    (a) => a.role === "reseller" && a.status === "pending",
  ).length;

  const totalCustomerWalletBalance = roundMoney(
    accounts
      .filter((a) => a.role === "customer")
      .reduce((sum, a) => sum + a.walletBalance, 0),
  );
  const totalResellerWalletBalance = roundMoney(
    accounts
      .filter((a) => a.role === "reseller")
      .reduce((sum, a) => sum + a.walletBalance, 0),
  );

  const availableInventoryCount = inventory.filter(
    (i) => i.status === "available",
  ).length;

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const apiCallsToday = apiLogs.filter(
    (l) => new Date(l.createdAt).getTime() >= startOfDay.getTime(),
  ).length;

  res.json({
    totalRevenue,
    totalProfit,
    totalOrders: orders.length,
    pendingOrders,
    pendingDeposits,
    activeCustomers,
    approvedResellers,
    pendingResellers,
    totalCustomerWalletBalance,
    totalResellerWalletBalance,
    availableInventoryCount,
    apiCallsToday,
  });
});

router.get("/analytics/sales-chart", async (_req, res) => {
  const orders = await db.select().from(ordersTable);
  const dayMap = new Map<
    string,
    { date: string; revenue: number; profit: number; orders: number }
  >();

  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    dayMap.set(key, { date: key, revenue: 0, profit: 0, orders: 0 });
  }

  for (const order of orders) {
    if (order.status === "refunded" || order.status === "cancelled") continue;
    const key = new Date(order.createdAt).toISOString().slice(0, 10);
    const existing = dayMap.get(key) ?? {
      date: key,
      revenue: 0,
      profit: 0,
      orders: 0,
    };
    existing.revenue = roundMoney(existing.revenue + order.totalAmount);
    existing.profit = roundMoney(existing.profit + order.profitAmount);
    existing.orders += 1;
    dayMap.set(key, existing);
  }

  const points = Array.from(dayMap.values()).sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  res.json(points);
});

router.get("/analytics/top-products", async (_req, res) => {
  const [orders, products, categories] = await Promise.all([
    db.select().from(ordersTable),
    db.select().from(productsTable),
    db.select().from(categoriesTable),
  ]);

  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const prodMap = new Map(products.map((p) => [p.id, p]));

  const agg = new Map<
    number,
    {
      productId: number;
      productName: string;
      categoryName: string;
      unitsSold: number;
      revenue: number;
      profit: number;
    }
  >();

  for (const order of orders) {
    if (order.status === "refunded" || order.status === "cancelled") continue;
    const prod = prodMap.get(order.productId);
    if (!prod) continue;
    const entry = agg.get(prod.id) ?? {
      productId: prod.id,
      productName: prod.name,
      categoryName: catMap.get(prod.categoryId) ?? "General",
      unitsSold: 0,
      revenue: 0,
      profit: 0,
    };
    entry.unitsSold += order.quantity;
    entry.revenue = roundMoney(entry.revenue + order.totalAmount);
    entry.profit = roundMoney(entry.profit + order.profitAmount);
    agg.set(prod.id, entry);
  }

  const top = Array.from(agg.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 8);
  res.json(top);
});

export default router;
