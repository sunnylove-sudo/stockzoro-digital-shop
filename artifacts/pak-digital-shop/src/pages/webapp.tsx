import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ShoppingBag,
  Wallet,
  Package,
  User,
  Search,
  Copy,
  Check,
  Sparkles,
  Send,
  RefreshCw,
  ShieldCheck,
  Clock,
  ExternalLink,
  Pencil,
  LogOut,
  Zap,
  X,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { TelegramRichText } from "@/components/emoji-visual";
import { fetchTelegramEmojis, TG_EMOJIS_QUERY_KEY } from "@/pages/emojis";
import type { PaymentMethodOption } from "@/lib/theme-engine";

interface TelegramWebAppGlobal {
  initData?: string;
  initDataUnsafe?: { user?: { id?: number; first_name?: string; username?: string } };
  ready?: () => void;
  expand?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  openTelegramLink?: (url: string) => void;
  HapticFeedback?: {
    impactOccurred?: (style: "light" | "medium" | "heavy") => void;
    notificationOccurred?: (type: "success" | "warning" | "error") => void;
  };
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebAppGlobal };
  }
}

interface WebAppAccount {
  id: number;
  name: string;
  role: string;
  telegramChatId: string | null;
  telegramUsername: string | null;
  walletBalance: number;
  totalSpent: number;
  status: string;
  createdAt: string;
}

interface WebAppStore {
  storeName: string;
  telegramBotUsername: string;
  supportBotUsername: string;
  bep20Address: string;
  binanceUid: string;
  minDepositUsd: number;
  paymentWindowMinutes: number;
  paymentInstructions: string;
  paymentMethods: PaymentMethodOption[];
  maintenanceMode: boolean;
  maintenanceMessage: string;
}

interface WebAppMeResponse {
  authenticated: boolean;
  account: WebAppAccount | null;
  store: WebAppStore;
}

interface CatalogCategory {
  id: number;
  name: string;
  slug: string;
  description: string | null;
}

interface CatalogProduct {
  id: number;
  categoryId: number;
  name: string;
  description: string;
  retailPrice: number;
  discountPercent: number;
  effectivePrice: number;
  deliveryType: string;
  stockCount: number;
}

interface WebAppOrder {
  id: number;
  orderCode: string;
  productId: number;
  productName: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  status: string;
  deliveryType: string;
  deliveredPayload: string | null;
  createdAt: string;
}

interface WebAppDeposit {
  id: number;
  referenceId: string;
  method: string;
  amount: number;
  exactAmount: number | null;
  netCredit: number;
  status: string;
  txHash?: string | null;
  verificationNote?: string | null;
  expiresAt: string | null;
  createdAt: string;
}

const TOKEN_STORAGE_KEY = "pds_tg_webapp_token";

function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function setStoredToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors inside restricted WebViews
  }
}

async function webappFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init?.headers ?? {});
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(url, { ...init, credentials: "include", headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

type TabKey = "shop" | "wallet" | "orders" | "profile";

const fmtDepositAmt = (n: number) =>
  Math.abs(n * 100 - Math.round(n * 100)) > 0.001 ? n.toFixed(3) : n.toFixed(2);

export default function TelegramWebApp() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [tab, setTab] = useState<TabKey>("shop");
  const [authAttempted, setAuthAttempted] = useState(false);
  const [tgAuthError, setTgAuthError] = useState<string | null>(null);
  const [loginLink, setLoginLink] = useState<{ code: string; deepLink: string; botUsername: string } | null>(null);
  const [search, setSearch] = useState("");
  const [selectedCat, setSelectedCat] = useState<number | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<CatalogProduct | null>(null);
  const [buyQty, setBuyQty] = useState(1);
  const [recentOrder, setRecentOrder] = useState<WebAppOrder | null>(null);
  const [customDepositAmt, setCustomDepositAmt] = useState("");
  const [activeInvoice, setActiveInvoice] = useState<{
    deposit: WebAppDeposit;
    bep20Address: string;
    paymentWindowMinutes: number;
    qrDataUrl?: string;
    addressQrDataUrl?: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const pollTimerRef = useRef<number | null>(null);

  const isInsideTelegram = Boolean(window.Telegram?.WebApp?.initData);

  // Initialize Telegram WebApp SDK theme & auto-authenticate with initData
  useEffect(() => {
    const tg = window.Telegram?.WebApp;
    if (tg) {
      try {
        tg.ready?.();
        tg.expand?.();
        tg.setHeaderColor?.("#090a0c");
        tg.setBackgroundColor?.("#090a0c");
      } catch {
        // ignore SDK version differences
      }
    }

    const initData = tg?.initData?.trim();
    if (initData) {
      webappFetch<{ token: string; account: WebAppAccount }>("/api/webapp/auth/telegram", {
        method: "POST",
        body: JSON.stringify({ initData }),
      })
        .then((res) => {
          setStoredToken(res.token);
          qc.invalidateQueries({ queryKey: ["webapp-me"] });
          qc.invalidateQueries({ queryKey: ["webapp-orders"] });
          qc.invalidateQueries({ queryKey: ["webapp-deposits"] });
        })
        .catch((err: Error) => {
          setTgAuthError(err.message);
        })
        .finally(() => setAuthAttempted(true));
    } else {
      setAuthAttempted(true);
    }
  }, [qc]);

  // Countdown tick for active deposit invoice
  useEffect(() => {
    if (!activeInvoice) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeInvoice]);

  const meQ = useQuery({
    queryKey: ["webapp-me"],
    queryFn: () => webappFetch<WebAppMeResponse>("/api/webapp/me"),
    enabled: authAttempted,
    refetchInterval: activeInvoice ? 10_000 : 30_000,
  });

  const authenticated = Boolean(meQ.data?.authenticated && meQ.data?.account);
  const account = meQ.data?.account ?? null;
  const store = meQ.data?.store;

  const catalogQ = useQuery({
    queryKey: ["webapp-catalog"],
    queryFn: () => webappFetch<{ categories: CatalogCategory[]; products: CatalogProduct[] }>("/api/webapp/catalog"),
    enabled: authenticated,
  });

  const emojisQ = useQuery({
    queryKey: TG_EMOJIS_QUERY_KEY,
    queryFn: fetchTelegramEmojis,
    enabled: authenticated,
  });

  const ordersQ = useQuery({
    queryKey: ["webapp-orders"],
    queryFn: () => webappFetch<{ orders: WebAppOrder[] }>("/api/webapp/orders"),
    enabled: authenticated,
  });

  const depositsQ = useQuery({
    queryKey: ["webapp-deposits"],
    queryFn: () => webappFetch<{ deposits: WebAppDeposit[] }>("/api/webapp/deposits"),
    enabled: authenticated,
    refetchInterval: activeInvoice ? 10_000 : false,
  });

  // Poll browser-to-Telegram login handshake when loginLink is active
  useEffect(() => {
    if (!loginLink || authenticated) {
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
      return;
    }
    const poll = async () => {
      try {
        const res = await webappFetch<{ status: string; token?: string; account?: WebAppAccount }>(
          `/api/webapp/auth/poll/${encodeURIComponent(loginLink.code)}`,
        );
        if (res.status === "authenticated" && res.token) {
          setStoredToken(res.token);
          setLoginLink(null);
          qc.invalidateQueries({ queryKey: ["webapp-me"] });
          qc.invalidateQueries({ queryKey: ["webapp-orders"] });
          qc.invalidateQueries({ queryKey: ["webapp-deposits"] });
          toast({ title: `Welcome, ${res.account?.name ?? "User"}! Connected via Telegram.` });
        } else if (res.status === "expired") {
          setLoginLink(null);
        }
      } catch {
        // ignore transient poll error
      }
    };
    pollTimerRef.current = window.setInterval(poll, 2000);
    return () => {
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
    };
  }, [loginLink, authenticated, qc, toast]);

  const startLoginMut = useMutation({
    mutationFn: () =>
      webappFetch<{ code: string; deepLink: string; botUsername: string }>("/api/webapp/auth/start-link", {
        method: "POST",
      }),
    onSuccess: (data) => {
      setLoginLink(data);
      window.open(data.deepLink, "_blank", "noopener,noreferrer");
    },
    onError: (err: Error) => {
      toast({ title: "Could not start Telegram login", description: err.message, variant: "destructive" });
    },
  });

  const buyMut = useMutation({
    mutationFn: ({ productId, quantity }: { productId: number; quantity: number }) =>
      webappFetch<{ order: WebAppOrder; account: WebAppAccount }>("/api/webapp/buy", {
        method: "POST",
        body: JSON.stringify({ productId, quantity }),
      }),
    onSuccess: (data) => {
      window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.("success");
      setSelectedProduct(null);
      setBuyQty(1);
      setRecentOrder(data.order);
      qc.invalidateQueries({ queryKey: ["webapp-me"] });
      qc.invalidateQueries({ queryKey: ["webapp-catalog"] });
      qc.invalidateQueries({ queryKey: ["webapp-orders"] });
      toast({ title: `Order ${data.order.orderCode} delivered!` });
    },
    onError: (err: Error) => {
      window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.("error");
      toast({ title: "Purchase failed", description: err.message, variant: "destructive" });
    },
  });

  const depositMut = useMutation({
    mutationFn: (amount: number) =>
      webappFetch<{
        deposit: WebAppDeposit;
        bep20Address: string;
        paymentWindowMinutes: number;
        qrDataUrl?: string;
        addressQrDataUrl?: string;
      }>(
        "/api/webapp/deposits",
        {
          method: "POST",
          body: JSON.stringify({ amount }),
        },
      ),
    onSuccess: (data) => {
      window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.("medium");
      setActiveInvoice(data);
      setCustomDepositAmt("");
      qc.invalidateQueries({ queryKey: ["webapp-deposits"] });
      toast({ title: "Exact-decimal USDT BEP20 invoice created!" });
    },
    onError: (err: Error) => {
      toast({ title: "Could not create deposit", description: err.message, variant: "destructive" });
    },
  });

  const updateNameMut = useMutation({
    mutationFn: (name: string) =>
      webappFetch<{ account: WebAppAccount }>("/api/webapp/profile", {
        method: "PATCH",
        body: JSON.stringify({ name }),
      }),
    onSuccess: () => {
      setEditingName(false);
      qc.invalidateQueries({ queryKey: ["webapp-me"] });
      toast({ title: "Profile name updated & synced with Telegram bot!" });
    },
    onError: (err: Error) => {
      toast({ title: "Could not update name", description: err.message, variant: "destructive" });
    },
  });

  const copyText = (text: string, key: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.("light");
    setTimeout(() => setCopiedKey(null), 1500);
    toast({ title: "Copied to clipboard" });
  };

  const handleLogout = async () => {
    await webappFetch("/api/webapp/auth/logout", { method: "POST" }).catch(() => {});
    setStoredToken(null);
    setActiveInvoice(null);
    setRecentOrder(null);
    qc.invalidateQueries({ queryKey: ["webapp-me"] });
    toast({ title: "Signed out" });
  };

  const categories = catalogQ.data?.categories ?? [];
  const allProducts = catalogQ.data?.products ?? [];
  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allProducts.filter((p) => {
      if (selectedCat !== null && p.categoryId !== selectedCat) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q);
    });
  }, [allProducts, selectedCat, search]);

  const emojis = emojisQ.data ?? [];

  const invoiceRemainingSec = activeInvoice?.deposit.expiresAt
    ? Math.max(0, Math.floor((new Date(activeInvoice.deposit.expiresAt).getTime() - nowMs) / 1000))
    : 0;
  const invoiceMins = Math.floor(invoiceRemainingSec / 60);
  const invoiceSecs = invoiceRemainingSec % 60;

  const botHandle = (store?.telegramBotUsername || "StockZoroBot").replace(/^@/, "");

  // Strictly lock /app to verified Telegram users — no public catalog or store access on the open web
  if (!authAttempted || meQ.isLoading) {
    return (
      <div className="min-h-[100dvh] bg-background text-foreground flex items-center justify-center p-6">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <RefreshCw className="h-4 w-4 animate-spin text-primary" />
          Connecting to Telegram...
        </div>
      </div>
    );
  }

  if (!authenticated || !account) {
    return (
      <div className="min-h-[100dvh] bg-background text-foreground flex items-center justify-center p-6" data-testid="webapp-telegram-gate">
        <div className="w-full max-w-sm rounded-2xl border border-primary/30 bg-card p-6 text-center space-y-4 shadow-2xl">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-primary/15 border border-primary/30 flex items-center justify-center text-primary">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <div className="text-[10.5px] uppercase tracking-[0.16em] text-primary font-bold">
              Telegram Mini App Only
            </div>
            <h1 className="font-display font-bold text-xl">
              Open inside @{botHandle}
            </h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              This Web Store is private to verified Telegram users. Open <b>@{botHandle}</b> in Telegram and tap <b>Open Store</b> to access your account and wallet.
            </p>
          </div>
          {tgAuthError && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11px] text-destructive">
              {tgAuthError}
            </div>
          )}
          <a
            href={`https://t.me/${botHandle}`}
            target="_blank"
            rel="noreferrer"
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-primary text-primary-foreground px-4 py-3 text-sm font-semibold hover:opacity-90 transition"
            data-testid="webapp-open-bot-btn"
          >
            <Send className="h-4 w-4" /> Open @{botHandle} in Telegram
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-background text-foreground flex flex-col max-w-2xl mx-auto">
      {/* Top Sticky App Header */}
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/95 backdrop-blur px-4 py-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-primary animate-pulse shrink-0" />
            <h1 className="font-display font-bold text-base truncate">
              <TelegramRichText text={store?.storeName || "Pak Digital Shop"} emojis={emojis} />
            </h1>
          </div>
          {account ? (
            <div className="text-[11px] text-muted-foreground flex items-center gap-2 truncate">
              <span className="truncate font-medium text-foreground/90">{account.name}</span>
              <span className="num text-primary/90">ID: {account.telegramChatId ?? account.id}</span>
            </div>
          ) : (
            <div className="text-[11px] text-muted-foreground">Direct Telegram Web Store · 0% Fee</div>
          )}
        </div>

        {account ? (
          <button
            type="button"
            onClick={() => setTab("wallet")}
            className="shrink-0 rounded-full border border-primary/40 bg-primary/15 px-3 py-1.5 text-xs font-bold text-primary num flex items-center gap-1.5 hover:bg-primary/25 transition"
            data-testid="webapp-balance-pill"
          >
            <Wallet className="h-3.5 w-3.5" />
            ${account.walletBalance.toFixed(2)}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => startLoginMut.mutate()}
            disabled={startLoginMut.isPending}
            className="shrink-0 rounded-full bg-primary text-primary-foreground px-3.5 py-1.5 text-xs font-semibold flex items-center gap-1.5 hover:opacity-90 transition"
            data-testid="webapp-header-login"
          >
            <Send className="h-3.5 w-3.5" />
            Login with Telegram
          </button>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 px-4 py-4 pb-24 space-y-4">
        {tgAuthError && !authenticated && (
          <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
            Telegram auto-login could not verify session ({tgAuthError}). Tap <b>Login with Telegram</b> below.
          </div>
        )}

        {/* Direct Telegram Login Banner when opened in a normal browser */}
        {!authenticated && authAttempted && !meQ.isLoading && (
          <div className="rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/10 via-card to-card p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[10.5px] uppercase tracking-[0.16em] text-primary font-bold flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" /> Direct Telegram Account
                </div>
                <h2 className="font-display font-bold text-lg mt-0.5">
                  No Email. No Password. 1-Tap Telegram Login.
                </h2>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Connect your Telegram account to access your unique Telegram ID, live USDT wallet balance, instant product delivery, and synced order history.
                </p>
              </div>
            </div>

            {loginLink ? (
              <div className="rounded-xl border border-primary/40 bg-background/80 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  Waiting for Telegram confirmation...
                </div>
                <p className="text-[11.5px] text-muted-foreground">
                  Tap <b>Start</b> in <b>@{loginLink.botUsername}</b> to sign in instantly. This page will unlock automatically.
                </p>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={loginLink.deepLink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-3.5 py-2 text-xs font-semibold hover:opacity-90 transition"
                  >
                    <Send className="h-3.5 w-3.5" /> Open @{loginLink.botUsername}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setLoginLink(null)}
                    className="rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground hover:text-foreground"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => startLoginMut.mutate()}
                  disabled={startLoginMut.isPending}
                  className="inline-flex items-center gap-2 rounded-xl bg-primary text-primary-foreground px-4 py-2.5 text-sm font-semibold hover:opacity-90 transition"
                  data-testid="webapp-telegram-login-btn"
                >
                  <Send className="h-4 w-4" />
                  {startLoginMut.isPending ? "Opening Telegram..." : "Continue with Telegram"}
                </button>
                {store?.telegramBotUsername && (
                  <a
                    href={`https://t.me/${store.telegramBotUsername}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs font-medium text-muted-foreground hover:text-foreground transition"
                  >
                    Open Bot @{store.telegramBotUsername}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </div>
        )}

        {/* Recently Purchased Delivered Key Banner */}
        {recentOrder && (
          <div className="rounded-2xl border border-primary/50 bg-primary/10 p-4 space-y-2.5" data-testid="webapp-delivered-card">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-primary">
                <Check className="h-4 w-4" /> Order {recentOrder.orderCode} Confirmed!
              </div>
              <button
                type="button"
                onClick={() => setRecentOrder(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="text-xs text-foreground">
              <b>{recentOrder.productName}</b> × {recentOrder.quantity} — Paid{" "}
              <span className="num font-semibold">${recentOrder.totalAmount.toFixed(2)} USDT</span>
            </div>
            {recentOrder.deliveredPayload ? (
              <div className="space-y-1.5">
                <div className="text-[11px] text-muted-foreground">
                  Your digital key / credentials (also sent to your Telegram chat):
                </div>
                <div className="rounded-lg border border-primary/30 bg-background p-3 flex items-start justify-between gap-2">
                  <code className="text-xs num text-foreground whitespace-pre-wrap break-all">
                    {recentOrder.deliveredPayload}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText(recentOrder.deliveredPayload!, `recent-${recentOrder.id}`)}
                    className="shrink-0 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-medium hover:border-primary/50 flex items-center gap-1"
                  >
                    {copiedKey === `recent-${recentOrder.id}` ? <Check className="h-3 w-3 text-primary" /> : <Copy className="h-3 w-3" />}
                    Copy
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-xs text-muted-foreground">
                Manual delivery order received — our team will fulfill it shortly and notify you on Telegram.
              </div>
            )}
          </div>
        )}

        {/* TAB 1: SHOP */}
        {tab === "shop" && (
          <div className="space-y-3.5">
            <div className="relative">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                className="w-full h-10 rounded-xl border border-border bg-card pl-9 pr-3 text-sm focus:outline-none focus:border-primary transition"
                placeholder="Search digital products..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                data-testid="webapp-search"
              />
            </div>

            {categories.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedCat(null)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold border transition ${
                    selectedCat === null
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  All ({allProducts.length})
                </button>
                {categories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCat(c.id)}
                    className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold border transition ${
                      selectedCat === c.id
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border bg-card text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            )}

            {catalogQ.isLoading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-36 rounded-2xl border border-border bg-card/50 animate-pulse" />
                ))}
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-card/40 p-8 text-center space-y-1.5">
                <ShoppingBag className="h-7 w-7 mx-auto text-muted-foreground/60" />
                <div className="text-sm font-semibold">No products available yet</div>
                <div className="text-xs text-muted-foreground">
                  Products added in the Admin Panel appear here automatically in real time.
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredProducts.map((p) => {
                  const outOfStock = p.deliveryType === "auto" && p.stockCount <= 0;
                  return (
                    <div
                      key={p.id}
                      className="rounded-2xl border border-border bg-card p-3.5 flex flex-col justify-between gap-3 hover:border-primary/40 transition"
                      data-testid={`webapp-product-${p.id}`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-semibold text-sm leading-snug">
                            <TelegramRichText text={p.name} emojis={emojis} />
                          </div>
                          {p.discountPercent > 0 && (
                            <span className="shrink-0 rounded-full bg-accent/20 text-accent px-2 py-0.5 text-[10px] font-bold">
                              -{p.discountPercent}%
                            </span>
                          )}
                        </div>
                        {p.description && (
                          <div className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                            <TelegramRichText text={p.description} emojis={emojis} />
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/60">
                        <div>
                          <div className="font-display font-bold text-base num text-primary">
                            ${p.effectivePrice.toFixed(2)}
                            <span className="text-[10.5px] font-normal text-muted-foreground ml-1">USDT</span>
                          </div>
                          <div className="text-[10.5px] text-muted-foreground">
                            {p.deliveryType === "auto"
                              ? outOfStock
                                ? "Out of stock"
                                : `⚡ ${p.stockCount} in stock`
                              : "Manual delivery"}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={outOfStock}
                          onClick={() => {
                            if (!authenticated) {
                              startLoginMut.mutate();
                              return;
                            }
                            setBuyQty(1);
                            setSelectedProduct(p);
                          }}
                          className="rounded-xl bg-primary text-primary-foreground px-3.5 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-40 transition flex items-center gap-1"
                        >
                          <Zap className="h-3.5 w-3.5" />
                          {outOfStock ? "Sold Out" : "Buy Now"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: WALLET & DEPOSITS */}
        {tab === "wallet" && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-primary/35 bg-gradient-to-br from-primary/15 via-card to-card p-5 space-y-2">
              <div className="text-[11px] uppercase tracking-[0.15em] text-primary font-semibold">
                Telegram Wallet Balance (0% Fee)
              </div>
              <div className="font-display font-bold text-3xl num">
                ${account ? account.walletBalance.toFixed(2) : "0.00"}{" "}
                <span className="text-sm font-normal text-muted-foreground">USDT</span>
              </div>
              <div className="text-xs text-muted-foreground">
                Synced live with your Telegram Bot account · Min $0.10 USDT · Unlimited max
              </div>
            </div>

            {/* Active Exact-Decimal Invoice */}
            {activeInvoice && (
              <div className="rounded-2xl border border-accent/50 bg-accent/10 p-4 space-y-3" data-testid="webapp-active-invoice">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-accent flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" />
                    Active BEP20 Invoice ({invoiceMins}:{String(invoiceSecs).padStart(2, "0")})
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveInvoice(null)}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="rounded-xl border border-border bg-background/80 p-3 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Send Exact Amount:</span>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          fmtDepositAmt(activeInvoice.deposit.exactAmount ?? activeInvoice.deposit.amount),
                          "inv-amt",
                        )
                      }
                      className="font-bold num text-sm text-primary flex items-center gap-1"
                    >
                      {fmtDepositAmt(activeInvoice.deposit.exactAmount ?? activeInvoice.deposit.amount)} USDT
                      {copiedKey === "inv-amt" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  {activeInvoice.qrDataUrl && (
                    <div className="flex flex-col items-center gap-1.5 py-2">
                      <div className="rounded-xl bg-white p-2.5 shadow">
                        <img
                          src={activeInvoice.qrDataUrl}
                          alt="USDT BEP20 Payment QR"
                          className="h-44 w-44 object-contain"
                        />
                      </div>
                      <span className="text-[10.5px] text-muted-foreground">
                        Scan QR to pay exact {fmtDepositAmt(activeInvoice.deposit.exactAmount ?? activeInvoice.deposit.amount)} USDT (BEP20)
                      </span>
                    </div>
                  )}
                  <div className="space-y-1">
                    <div className="text-muted-foreground">BEP20 Address (tap to copy):</div>
                    <button
                      type="button"
                      onClick={() => copyText(activeInvoice.bep20Address, "inv-addr")}
                      className="w-full rounded-lg border border-border bg-card px-2.5 py-2 text-left num text-[11.5px] break-all flex items-center justify-between gap-2 hover:border-primary/50"
                    >
                      <span>{activeInvoice.bep20Address}</span>
                      {copiedKey === "inv-addr" ? (
                        <Check className="h-3.5 w-3.5 text-primary shrink-0" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      )}
                    </button>
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    BscScan checks every 15 seconds and credits <b>${activeInvoice.deposit.netCredit.toFixed(2)} USDT</b> automatically.
                  </div>
                </div>
              </div>
            )}

            {/* Quick Deposit Generator */}
            <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
              <div className="text-sm font-semibold">Instant USDT BEP20 Top-Up</div>
              <div className="grid grid-cols-4 gap-2">
                {[10, 30, 50, 100].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    disabled={!authenticated || depositMut.isPending}
                    onClick={() => depositMut.mutate(amt)}
                    className="rounded-xl border border-border bg-background py-2.5 text-sm font-bold num hover:border-primary hover:text-primary disabled:opacity-40 transition"
                  >
                    ${amt}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="number"
                  min="0.10"
                  step="any"
                  placeholder="Custom USDT (min $0.10, unlimited)"
                  value={customDepositAmt}
                  onChange={(e) => setCustomDepositAmt(e.target.value)}
                  className="flex-1 h-10 rounded-xl border border-border bg-background px-3 text-sm num focus:outline-none focus:border-primary"
                />
                <button
                  type="button"
                  disabled={!authenticated || depositMut.isPending || !customDepositAmt}
                  onClick={() => {
                    const n = Number(customDepositAmt);
                    if (Number.isFinite(n) && n > 0) depositMut.mutate(n);
                  }}
                  className="rounded-xl bg-primary text-primary-foreground px-4 h-10 text-xs font-semibold hover:opacity-90 disabled:opacity-40"
                >
                  Generate
                </button>
              </div>
            </div>

            {/* Editable Payment Options (Binance, Bybit, USDT, BUSD, etc.) */}
            {store && (store.paymentMethods.length > 0 || store.bep20Address) && (
              <div className="rounded-2xl border border-border bg-card p-4 space-y-2.5">
                <div className="text-sm font-semibold">Payment Options (Tap to Copy)</div>
                <div className="space-y-2">
                  {store.paymentMethods.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => copyText(m.detail || m.name, `pm-${m.id}`)}
                      className="w-full rounded-xl border border-border bg-background/70 px-3 py-2.5 text-left flex items-center justify-between gap-2 hover:border-primary/50 transition"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-foreground">{m.name}</div>
                        <div className="text-[11.5px] text-muted-foreground num truncate">{m.detail}</div>
                      </div>
                      {copiedKey === `pm-${m.id}` ? (
                        <Check className="h-4 w-4 text-primary shrink-0" />
                      ) : (
                        <Copy className="h-4 w-4 text-muted-foreground shrink-0" />
                      )}
                    </button>
                  ))}
                </div>
                {store.paymentInstructions && (
                  <div className="pt-2 border-t border-border/60 text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap">
                    <TelegramRichText
                      text={store.paymentInstructions
                        .replace(/\{address\}/gi, store.bep20Address || "")
                        .replace(/\{window\}/gi, `${store.paymentWindowMinutes} minutes`)
                        .replace(/\{amount\}/gi, `$${store.minDepositUsd.toFixed(2)}+ USDT`)
                        .replace(
                          /\{methods\}/gi,
                          store.paymentMethods.map((m) => `• ${m.name}: ${m.detail}`).join("\n"),
                        )}
                      emojis={emojis}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Recent Deposits */}
            {authenticated && (depositsQ.data?.deposits?.length ?? 0) > 0 && (
              <div className="rounded-2xl border border-border bg-card p-4 space-y-2.5">
                <div className="text-sm font-semibold">Recent Deposits</div>
                <div className="space-y-2">
                  {depositsQ.data!.deposits.slice(0, 6).map((d) => (
                    <div
                      key={d.id}
                      className="rounded-xl border border-border/70 bg-background/60 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-semibold num">
                          ${d.amount.toFixed(2)} USDT{" "}
                          {d.exactAmount ? (
                            <span className="text-[10.5px] text-muted-foreground">
                              ({fmtDepositAmt(d.exactAmount)})
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[10.5px] text-muted-foreground">{d.referenceId}</div>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold uppercase ${
                          d.status === "confirmed"
                            ? "bg-primary/15 text-primary"
                            : d.status === "pending"
                              ? "bg-accent/15 text-accent"
                              : "bg-secondary text-muted-foreground"
                        }`}
                      >
                        {d.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: ORDERS */}
        {tab === "orders" && (
          <div className="space-y-3">
            {!authenticated ? (
              <div className="rounded-2xl border border-border bg-card p-6 text-center space-y-3">
                <Package className="h-7 w-7 mx-auto text-muted-foreground" />
                <div className="text-sm font-semibold">Login with Telegram to view your orders</div>
                <button
                  type="button"
                  onClick={() => startLoginMut.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary text-primary-foreground px-4 py-2 text-xs font-semibold"
                >
                  <Send className="h-3.5 w-3.5" /> Continue with Telegram
                </button>
              </div>
            ) : (ordersQ.data?.orders?.length ?? 0) === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-card/40 p-8 text-center space-y-2">
                <Package className="h-7 w-7 mx-auto text-muted-foreground/60" />
                <div className="text-sm font-semibold">No orders yet</div>
                <div className="text-xs text-muted-foreground">
                  Orders placed here or in the Telegram Bot will show up here with your digital keys.
                </div>
              </div>
            ) : (
              ordersQ.data!.orders.map((o) => (
                <div key={o.id} className="rounded-2xl border border-border bg-card p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-sm">
                        <TelegramRichText text={o.productName} emojis={emojis} /> × {o.quantity}
                      </div>
                      <div className="text-[11px] text-muted-foreground num">
                        {o.orderCode} · ${o.totalAmount.toFixed(2)} USDT
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold uppercase ${
                        o.status === "delivered"
                          ? "bg-primary/15 text-primary"
                          : "bg-accent/15 text-accent"
                      }`}
                    >
                      {o.status}
                    </span>
                  </div>
                  {o.deliveredPayload && (
                    <div className="rounded-xl border border-border bg-background p-2.5 flex items-start justify-between gap-2">
                      <code className="text-xs num whitespace-pre-wrap break-all text-foreground">
                        {o.deliveredPayload}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyText(o.deliveredPayload!, `ord-${o.id}`)}
                        className="shrink-0 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-medium hover:border-primary/50 flex items-center gap-1"
                      >
                        {copiedKey === `ord-${o.id}` ? <Check className="h-3 w-3 text-primary" /> : <Copy className="h-3 w-3" />}
                        Copy
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 4: PROFILE (Self-Edit Display Name + Unique Telegram ID) */}
        {tab === "profile" && (
          <div className="space-y-3.5">
            {!authenticated || !account ? (
              <div className="rounded-2xl border border-border bg-card p-6 text-center space-y-3">
                <User className="h-7 w-7 mx-auto text-muted-foreground" />
                <div className="text-sm font-semibold">Connect Telegram to view & edit your profile</div>
                <button
                  type="button"
                  onClick={() => startLoginMut.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary text-primary-foreground px-4 py-2 text-xs font-semibold"
                >
                  <Send className="h-3.5 w-3.5" /> Continue with Telegram
                </button>
              </div>
            ) : (
              <>
                <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] uppercase tracking-wider text-primary font-semibold flex items-center gap-1">
                        <ShieldCheck className="h-3.5 w-3.5" /> Verified Telegram Identity
                      </div>
                      <div className="font-display font-bold text-xl mt-0.5">{account.name}</div>
                      {account.telegramUsername && (
                        <div className="text-xs text-muted-foreground">@{account.telegramUsername}</div>
                      )}
                    </div>
                    {!editingName && (
                      <button
                        type="button"
                        onClick={() => {
                          setNameDraft(account.name);
                          setEditingName(true);
                        }}
                        className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium hover:border-primary/50 flex items-center gap-1.5"
                        data-testid="webapp-edit-name-btn"
                      >
                        <Pencil className="h-3 w-3" /> Edit Name
                      </button>
                    )}
                  </div>

                  {editingName && (
                    <div className="pt-2 border-t border-border/60 space-y-2">
                      <input
                        className="w-full h-9 rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:border-primary"
                        placeholder="Enter your display name"
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        data-testid="webapp-name-input"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={updateNameMut.isPending}
                          onClick={() => updateNameMut.mutate(nameDraft)}
                          className="rounded-lg bg-primary text-primary-foreground px-3.5 py-1.5 text-xs font-semibold"
                          data-testid="webapp-save-name-btn"
                        >
                          {updateNameMut.isPending ? "Saving..." : "Save Name"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingName(false)}
                          className="rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/60 text-xs">
                    <div className="rounded-xl border border-border/70 bg-background/60 p-3">
                      <div className="text-[10.5px] text-muted-foreground">Unique Telegram ID</div>
                      <button
                        type="button"
                        onClick={() => copyText(account.telegramChatId || String(account.id), "tg-id")}
                        className="font-bold num text-sm mt-0.5 flex items-center gap-1 text-foreground"
                      >
                        {account.telegramChatId ?? account.id}
                        {copiedKey === "tg-id" ? <Check className="h-3 w-3 text-primary" /> : <Copy className="h-3 w-3 text-muted-foreground" />}
                      </button>
                    </div>
                    <div className="rounded-xl border border-border/70 bg-background/60 p-3">
                      <div className="text-[10.5px] text-muted-foreground">Total Spent</div>
                      <div className="font-bold num text-sm mt-0.5 text-primary">
                        ${account.totalSpent.toFixed(2)} USDT
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-border bg-card p-4 flex flex-wrap items-center justify-between gap-2">
                  {account.role === "reseller" && account.status === "active" && (
                    <a
                      href="/reseller"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-primary/15 border border-primary/40 text-primary px-3.5 py-2 text-xs font-semibold hover:bg-primary/25"
                    >
                      <Sparkles className="h-3.5 w-3.5" /> Open Reseller Portal
                    </a>
                  )}
                  {store?.supportBotUsername && (
                    <a
                      href={`https://t.me/${store.supportBotUsername}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-semibold hover:border-primary/50"
                    >
                      <Send className="h-3.5 w-3.5 text-primary" /> Contact Support (@{store.supportBotUsername})
                    </a>
                  )}
                  {!isInsideTelegram && (
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3.5 py-2 text-xs font-medium text-muted-foreground hover:text-destructive hover:border-destructive/40"
                    >
                      <LogOut className="h-3.5 w-3.5" /> Sign Out
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </main>

      {/* Instant Purchase Confirmation Sheet */}
      {selectedProduct && account && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[10.5px] uppercase tracking-wider text-primary font-semibold">
                  Confirm Instant Purchase
                </div>
                <h3 className="font-display font-bold text-lg mt-0.5">
                  <TelegramRichText text={selectedProduct.name} emojis={emojis} />
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedProduct(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {selectedProduct.description && (
              <div className="text-xs text-muted-foreground leading-relaxed">
                <TelegramRichText text={selectedProduct.description} emojis={emojis} />
              </div>
            )}

            <div className="rounded-xl border border-border bg-background/70 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Quantity</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBuyQty((q) => Math.max(1, q - 1))}
                    className="h-7 w-7 rounded-md border border-border bg-card font-bold"
                  >
                    −
                  </button>
                  <span className="w-6 text-center font-bold num">{buyQty}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setBuyQty((q) =>
                        selectedProduct.deliveryType === "auto"
                          ? Math.min(selectedProduct.stockCount, q + 1)
                          : Math.min(20, q + 1),
                      )
                    }
                    className="h-7 w-7 rounded-md border border-border bg-card font-bold"
                  >
                    +
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Total Price</span>
                <span className="font-bold num text-sm text-primary">
                  ${(selectedProduct.effectivePrice * buyQty).toFixed(2)} USDT
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Your Wallet Balance</span>
                <span className="font-semibold num">${account.walletBalance.toFixed(2)} USDT</span>
              </div>
            </div>

            {account.walletBalance < selectedProduct.effectivePrice * buyQty ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedProduct(null);
                  setTab("wallet");
                }}
                className="w-full rounded-xl bg-accent text-accent-foreground py-3 text-sm font-bold hover:opacity-90 transition"
              >
                Insufficient Balance — Top Up Wallet
              </button>
            ) : (
              <button
                type="button"
                disabled={buyMut.isPending}
                onClick={() => buyMut.mutate({ productId: selectedProduct.id, quantity: buyQty })}
                className="w-full rounded-xl bg-primary text-primary-foreground py-3 text-sm font-bold hover:opacity-90 disabled:opacity-50 transition flex items-center justify-center gap-2"
                data-testid="webapp-confirm-buy"
              >
                <Zap className="h-4 w-4" />
                {buyMut.isPending
                  ? "Delivering..."
                  : `Pay $${(selectedProduct.effectivePrice * buyQty).toFixed(2)} USDT & Get Instant Key`}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Bottom Native-Style Navigation Bar */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-border/80 bg-background/95 backdrop-blur">
        <div className="max-w-2xl mx-auto grid grid-cols-4 h-16">
          {(
            [
              { key: "shop", label: "Shop", icon: ShoppingBag },
              { key: "wallet", label: "Wallet", icon: Wallet },
              { key: "orders", label: "Orders", icon: Package },
              { key: "profile", label: "Profile", icon: User },
            ] as const
          ).map(({ key, label, icon: Icon }) => {
            const active = tab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground"
                }`}
                data-testid={`webapp-tab-${key}`}
              >
                <Icon className="h-5 w-5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
