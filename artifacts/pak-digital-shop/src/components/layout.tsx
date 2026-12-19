import { type ReactNode, useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { useHealthCheck, getHealthCheckQueryKey, useGetSystemSettings, getGetSystemSettingsQueryKey } from "@workspace/api-client-react";
import {
  LayoutDashboard,
  Sparkles,
  Package,
  Receipt,
  Wallet,
  Users,
  Network,
  Store,
  Megaphone,
  Settings,
  Menu,
  X,
  Wrench,
  ShieldCheck,
  Bot,
  LogOut,
  Lock,
} from "lucide-react";
import { CookieBanner, openCookiePreferences } from "@/components/cookie-banner";
import { WebTelegramAccountBar } from "@/components/web-telegram-auth";
import { ADMIN_AUTH_QUERY_KEY, logoutAdmin, SECRET_ADMIN_BASE } from "@/lib/theme-engine";
import { cn } from "@/lib/utils";

const PUBLIC_WORKSPACES = [
  { label: "Shop", href: "/" },
];

const PUBLIC_GROUPS = [
  {
    label: "Digital Shop",
    items: [
      { href: "/", label: "Storefront", icon: Store },
    ],
  },
];

const ADMIN_GROUPS = [
  {
    label: "Admin Operations",
    items: [
      { href: SECRET_ADMIN_BASE, label: "Overview", icon: LayoutDashboard },
      { href: `${SECRET_ADMIN_BASE}/bot-studio`, label: "Bot Menu Studio", icon: Bot },
      { href: `${SECRET_ADMIN_BASE}/emojis`, label: "All TG Emojis", icon: Sparkles },
      { href: `${SECRET_ADMIN_BASE}/products`, label: "Products & Inventory", icon: Package },
      { href: `${SECRET_ADMIN_BASE}/orders`, label: "Orders & Delivery", icon: Receipt },
      { href: `${SECRET_ADMIN_BASE}/payments`, label: "Wallets & Payments", icon: Wallet },
      { href: `${SECRET_ADMIN_BASE}/accounts`, label: "Customers & Resellers", icon: Users },
      { href: `${SECRET_ADMIN_BASE}/automation`, label: "Broadcasts & Support", icon: Megaphone },
      { href: `${SECRET_ADMIN_BASE}/settings`, label: "System Settings", icon: Settings },
    ],
  },
  {
    label: "Public Storefront",
    items: [
      { href: "/", label: "Customer Storefront", icon: Store },
      { href: "/reseller", label: "Reseller Hub", icon: Network },
      { href: "/legal", label: "Privacy & Legal", icon: ShieldCheck },
    ],
  },
];

export function Layout({
  children,
  isAdminMode = false,
}: {
  children: ReactNode;
  isAdminMode?: boolean;
}) {
  const [loc, setLoc] = useLocation();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const health = useHealthCheck({ query: { queryKey: getHealthCheckQueryKey(), refetchInterval: 30000 } });
  const settings = useGetSystemSettings({ query: { queryKey: getGetSystemSettingsQueryKey() } });
  const ok = health.data?.status === "ok";

  const groups = isAdminMode ? ADMIN_GROUPS : PUBLIC_GROUPS;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const handleLogout = async () => {
    await logoutAdmin();
    qc.setQueryData(ADMIN_AUTH_QUERY_KEY, { authenticated: false });
    qc.invalidateQueries({ queryKey: ADMIN_AUTH_QUERY_KEY });
    setLoc("/");
  };

  const nav = (
    <nav className="flex flex-col gap-5" aria-label="Main navigation">
      {groups.map((g) => (
        <div key={g.label}>
          <div className="px-3 mb-1.5 text-[10.5px] uppercase tracking-[0.16em] text-sidebar-foreground/75 font-medium">
            {g.label}
          </div>
          {g.items.map((it) => {
            const active = loc === it.href || (it.href === "/" && loc === "/store");
            const Icon = it.icon;
            return (
              <Link
                key={it.href}
                href={it.href}
                onClick={() => setOpen(false)}
                aria-current={active ? "page" : undefined}
                data-testid={`link-nav-${it.href.split("/").filter(Boolean).pop() || "home"}`}
                className={cn(
                  "relative flex items-center gap-2.5 rounded-md px-3 py-[7px] text-[13.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-primary",
                  active
                    ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-[inset_0_0_0_1px_hsl(var(--sidebar-border))]"
                    : "text-sidebar-foreground/85 hover:text-sidebar-foreground hover:bg-sidebar-accent/60",
                )}
              >
                {active && (
                  <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-sidebar-primary" aria-hidden="true" />
                )}
                <Icon className={cn("h-4 w-4", active && "text-sidebar-primary")} aria-hidden="true" />
                {it.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );

  const brand = (
    <div className="flex items-center gap-2.5 px-2">
      <div
        role="img"
        aria-label="Pak Digital Shop crescent emblem"
        className="relative h-9 w-9 rounded-lg border border-accent/40 bg-gradient-to-br from-[hsl(228_8%_14%)] to-[hsl(228_10%_5%)] grid place-items-center shadow-[inset_0_1px_0_hsl(0_0%_100%/0.25)]"
      >
        <div className="h-4 w-4 rounded-full border-[2.5px] border-accent border-r-transparent rotate-45" aria-hidden="true" />
      </div>
      <div>
        <div className="font-display font-semibold text-[15px] leading-none tracking-tight text-sidebar-accent-foreground">
          {settings.data?.storeName ?? "Pak Digital Shop"}
        </div>
        <div className="text-[10px] uppercase tracking-[0.2em] text-sidebar-foreground/80 mt-1">
          {isAdminMode ? "Private Admin Vault" : "Digital Store"}
        </div>
      </div>
    </div>
  );

  const status = (
    <div className="space-y-2">
      <div className="rounded-lg border border-sidebar-border bg-sidebar-accent/50 p-3 text-xs space-y-1.5 num" aria-live="polite">
        <div className="flex items-center gap-2">
          <span className={cn("h-2 w-2 rounded-full live-dot", ok ? "bg-primary" : "bg-destructive")} aria-hidden="true" />
          <span data-testid="status-api">API {ok ? "online" : health.isLoading ? "checking" : "offline"}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className={cn("h-2 w-2 rounded-full", settings.data?.telegramBotConnected ? "bg-primary" : "bg-sidebar-foreground/50")} aria-hidden="true" />
          <span>Telegram bot {settings.data?.telegramBotConnected ? "linked" : "idle"}</span>
        </div>
      </div>
      {isAdminMode && (
        <button
          type="button"
          onClick={handleLogout}
          data-testid="button-admin-logout"
          className="w-full flex items-center justify-center gap-2 rounded-lg border border-border bg-card/80 px-3 py-2 text-xs font-semibold text-muted-foreground hover:text-destructive hover:border-destructive/40 transition"
        >
          <LogOut className="h-3.5 w-3.5" /> Lock & Sign Out
        </button>
      )}
    </div>
  );

  if (!isAdminMode) {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-background text-foreground selection:bg-primary/25 selection:text-foreground">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground focus:shadow-lg"
        >
          Skip to main content
        </a>

        {settings.data?.maintenanceMode && (
          <div
            role="status"
            className="bg-accent text-accent-foreground px-4 py-2 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 text-center"
            data-testid="banner-maintenance"
          >
            <Wrench className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Maintenance mode is ON — {settings.data.maintenanceMessage}</span>
          </div>
        )}

        {/* Sleek Full-Width Storefront Top Navbar (No Admin Sidebar!) */}
        <header className="sticky top-0 z-40 border-b border-border/70 bg-background/80 backdrop-blur-xl">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
            <Link href="/" className="flex items-center gap-3 group focus-visible:outline-none">
              <div
                role="img"
                aria-label="Store emblem"
                className="relative h-9 w-9 rounded-xl border border-primary/35 bg-gradient-to-br from-primary/20 via-card to-background grid place-items-center shadow-[0_0_24px_-6px_hsl(var(--primary)/0.45)] group-hover:border-primary/60 transition"
              >
                <div className="h-4 w-4 rounded-full border-[2.5px] border-primary border-r-transparent rotate-45" aria-hidden="true" />
              </div>
              <div>
                <div className="font-display font-bold text-[15.5px] leading-none tracking-tight text-foreground">
                  {settings.data?.storeName ?? "Pak Digital Shop"}
                </div>
                <div className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground mt-1">
                  Automated Digital Store
                </div>
              </div>
            </Link>

            <div className="flex items-center gap-2 sm:gap-2.5">
              <div className="hidden md:inline-flex items-center gap-2 rounded-full border border-border/80 bg-card/80 px-3 py-1.5 text-[11px] font-medium text-muted-foreground">
                <span className={cn("h-2 w-2 rounded-full live-dot", ok ? "bg-primary" : "bg-destructive")} />
                <span>{ok ? "24/7 Live" : "Connecting"}</span>
              </div>
              <div className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1.5 text-[11px] font-semibold text-primary num">
                USDT · BEP20
              </div>
              <WebTelegramAccountBar />
            </div>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-9 focus:outline-none">
          {children}
        </main>

        <footer className="mt-auto border-t border-border/70 bg-card/40">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-xs text-muted-foreground">
            <div className="space-y-1">
              <div className="font-display font-semibold text-foreground">
                {settings.data?.storeName ?? "Pak Digital Shop"}
              </div>
              <div>
                Automated Digital Commerce · 18+ · Instant BEP20 Invoice Checkout
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Link href="/legal#privacy" className="hover:text-primary transition">Privacy Policy</Link>
              <Link href="/legal#terms" className="hover:text-primary transition">Terms of Service</Link>
              <Link href="/legal#refund" className="hover:text-primary transition">Refund Policy</Link>
              <Link href="/legal#cookies" className="hover:text-primary transition">Cookie Policy</Link>
              <Link href="/legal#deletion" className="hover:text-primary transition">Delete My Data</Link>
              <button type="button" onClick={openCookiePreferences} className="hover:text-primary transition">Cookie Preferences</button>
            </div>
          </div>
        </footer>

        <CookieBanner />
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] flex bg-background">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground focus:shadow-lg"
      >
        Skip to main content
      </a>

      <aside className="hidden lg:flex w-64 shrink-0 flex-col gap-6 bg-sidebar text-sidebar-foreground p-4 sticky top-0 h-[100dvh] overflow-y-auto border-r border-sidebar-border">
        {brand}
        {nav}
        <div className="mt-auto">{status}</div>
      </aside>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Mobile navigation menu">
          <div className="absolute inset-0 bg-[hsl(224_42%_6%/0.6)] backdrop-blur-sm" onClick={() => setOpen(false)} aria-hidden="true" />
          <aside className="absolute left-0 top-0 bottom-0 w-72 bg-sidebar text-sidebar-foreground p-4 flex flex-col gap-6 overflow-y-auto">
            <div className="flex justify-between items-center">
              {brand}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close navigation menu"
                data-testid="button-close-nav"
                className="rounded-md p-1.5 hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-primary"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            {nav}
            {status}
          </aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="lg:hidden flex items-center justify-between bg-sidebar text-sidebar-foreground px-4 h-14 sticky top-0 z-40">
          {brand}
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={open}
            data-testid="button-open-nav"
            className="rounded-md p-1.5 hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-primary"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        {settings.data?.maintenanceMode && (
          <div
            role="status"
            className="bg-accent text-accent-foreground px-6 py-2 text-sm font-semibold flex items-center gap-2"
            data-testid="banner-maintenance"
          >
            <Wrench className="h-4 w-4" aria-hidden="true" /> Maintenance mode is ON — {settings.data.maintenanceMessage}
          </div>
        )}

        <div className="hidden lg:flex items-center gap-4 h-14 px-8 border-b border-border bg-background/80 backdrop-blur sticky top-0 z-30">
          {isAdminMode ? (
            <div className="inline-flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/10 px-3 h-7 text-xs font-semibold text-primary">
              <Lock className="h-3.5 w-3.5" /> Private Admin Session Active
            </div>
          ) : (
            <nav aria-label="Workspace switcher" className="inline-flex rounded-lg border border-border bg-secondary p-0.5">
              {PUBLIC_WORKSPACES.map((w) => {
                const on = w.href === "/" ? loc === "/" || loc === "/store" : loc === w.href;
                return (
                  <Link
                    key={w.href}
                    href={w.href}
                    aria-current={on ? "page" : undefined}
                    data-testid={`link-workspace-${w.label.toLowerCase()}`}
                    className={cn(
                      "px-3 h-7 inline-flex items-center rounded-md text-xs font-medium transition",
                      on
                        ? "bg-card text-foreground shadow-[inset_0_0_0_1px_hsl(var(--border))]"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {w.label}
                  </Link>
                );
              })}
            </nav>
          )}
          <div className="ml-auto flex items-center gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2 h-7 num">
              <span className={cn("h-1.5 w-1.5 rounded-full", ok ? "bg-primary" : "bg-destructive")} aria-hidden="true" />
              {ok ? "All systems normal" : "Degraded"}
            </span>
            <span className="num">USDT · BEP20</span>
          </div>
        </div>

        <main id="main-content" tabIndex={-1} className="flex-1 px-4 md:px-8 py-6 md:py-8 max-w-[1440px] w-full mx-auto focus:outline-none">
          {children}
        </main>

        <footer className="border-t border-border bg-sidebar px-4 md:px-8 py-6 text-xs text-muted-foreground" aria-label="Business details and legal links">
          <div className="max-w-[1440px] mx-auto flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <span className="font-semibold text-foreground">{settings.data?.storeName ?? "Pak Digital Shop"}</span>
              {" · "}Lahore, Punjab, Pakistan{" · "}
              <a href="mailto:support@pakdigitalshop.pk" className="underline hover:text-foreground">support@pakdigitalshop.pk</a>
              {" · "}18+ Digital Commerce Platform
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <Link href="/legal#privacy" className="hover:text-foreground underline">Privacy Policy</Link>
              <Link href="/legal#terms" className="hover:text-foreground underline">Terms of Service</Link>
              <Link href="/legal#refund" className="hover:text-foreground underline">Refund Policy</Link>
              <Link href="/legal#cookies" className="hover:text-foreground underline">Cookie Policy</Link>
              <Link href="/legal#deletion" className="hover:text-foreground underline">Delete My Data</Link>
              <Link href="/legal#unsubscribe" className="hover:text-foreground underline">Unsubscribe</Link>
              <button
                type="button"
                onClick={openCookiePreferences}
                className="hover:text-foreground underline cursor-pointer"
                data-testid="button-footer-cookie-prefs"
              >
                Cookie Preferences
              </button>
            </div>
          </div>
        </footer>
      </div>

      <CookieBanner />
    </div>
  );
}
