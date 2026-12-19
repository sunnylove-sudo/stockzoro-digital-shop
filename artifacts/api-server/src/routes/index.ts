import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import healthRouter from "./health";
import analyticsRouter from "./analytics";
import catalogRouter from "./catalog";
import accountsRouter from "./accounts";
import walletsRouter from "./wallets";
import ordersRouter from "./orders";
import resellerRouter from "./reseller";
import automationRouter from "./automation";
import webappRouter, { extractSessionFromRequest } from "./webapp";
import { verifyAdminSessionCookieValue } from "../lib/shop-helpers";
import { db, accountsTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const router: IRouter = Router();

function parseCookieValue(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return undefined;
}

function isAdminRequest(req: Request): boolean {
  const token = parseCookieValue(req.headers.cookie, "pds_admin_session");
  return verifyAdminSessionCookieValue(token);
}

// Strict server-side access guard: block public access to any user accounts, orders, wallets, or admin mutations
async function enforceApiAccessControl(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (isAdminRequest(req)) {
    next();
    return;
  }

  const method = req.method.toUpperCase();
  const path = req.path;

  // Always-public read-only storefront & auth/webhook routes
  if (
    path === "/" ||
    path === "/healthz" ||
    path === "/telegram/webhook" ||
    path === "/admin-auth/status" ||
    path === "/admin-auth/login" ||
    path === "/admin-auth/logout" ||
    path === "/admin/login" ||
    path === "/admin/logout" ||
    path === "/admin/me" ||
    path === "/public/checkout-quote" ||
    path === "/public/payment-transaction" ||
    path === "/public/invoices" ||
    path.startsWith("/public/invoices/") ||
    path === "/compliance/deletion-requests" ||
    path === "/compliance/unsubscribe" ||
    path.startsWith("/webapp/") ||
    path.startsWith("/v1/reseller/")
  ) {
    next();
    return;
  }

  // Public read-only catalog, theme, premium emojis & sanitized store settings
  if (
    method === "GET" &&
    (path === "/categories" ||
      path === "/products" ||
      path === "/system/settings" ||
      path === "/system/customization" ||
      path === "/telegram-emojis" ||
      path.startsWith("/telegram-emojis/") ||
      path === "/telegram/emojis" ||
      path.startsWith("/telegram/emojis/") ||
      path === "/emojis" ||
      path.startsWith("/emojis/media/"))
  ) {
    next();
    return;
  }

  // Allow Approved Resellers (authenticated via Telegram WebApp session) to use their own Reseller Portal endpoints
  const tgSession = extractSessionFromRequest(req);
  if (tgSession) {
    const [acc] = await db
      .select({ id: accountsTable.id, role: accountsTable.role, status: accountsTable.status })
      .from(accountsTable)
      .where(eq(accountsTable.id, tgSession.accountId))
      .limit(1);

    if (acc && acc.role === "reseller" && acc.status === "active") {
      const isResellerRoute =
        (method === "GET" && path === "/accounts" && req.query.role === "reseller") ||
        path === "/orders" ||
        path === "/prebookings" ||
        path.startsWith("/prebookings/") ||
        path === "/wallets/deposits" ||
        path.startsWith("/reseller/");
      if (isResellerRoute) {
        next();
        return;
      }
    }
  }

  res.status(401).json({ error: "Unauthorized — Admin authentication required" });
}

router.get("/", (_req, res) => {
  res.json({ status: "ok" });
});

router.use(enforceApiAccessControl);

router.use(healthRouter);
router.use(analyticsRouter);
router.use(catalogRouter);
router.use(accountsRouter);
router.use(walletsRouter);
router.use(ordersRouter);
router.use(resellerRouter);
router.use(automationRouter);
router.use(webappRouter);

export default router;
