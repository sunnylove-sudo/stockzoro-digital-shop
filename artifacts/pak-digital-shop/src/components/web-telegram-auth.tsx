import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  LogIn,
  LogOut,
  Package,
  Send,
  Wallet,
  X,
} from "lucide-react";
import { Btn, usd } from "@/components/kit";
import { useToast } from "@/hooks/use-toast";

export const WEB_TG_TOKEN_KEY = "pds_tg_webapp_token";
export const WEB_TG_ME_QUERY_KEY = ["web-telegram-me"];

export interface WebTelegramAccount {
  id: number;
  name: string;
  telegramUsername: string | null;
  telegramChatId: string | null;
  role: string;
  walletBalance: number;
  totalSpent: number;
}

export interface WebTelegramOrder {
  id: number;
  orderCode: string;
  productId: number;
  productName: string;
  quantity: number;
  totalAmount: number;
  status: string;
  deliveredPayload: string | null;
  createdAt: string;
}

export interface WebTelegramMeResponse {
  authenticated: boolean;
  account?: WebTelegramAccount;
  orders?: WebTelegramOrder[];
}

export function getWebTelegramHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  try {
    const token = localStorage.getItem(WEB_TG_TOKEN_KEY);
    if (token) headers["Authorization"] = `Bearer ${token}`;
  } catch {
    // ignore storage errors
  }
  return headers;
}

export function useWebTelegramAuth() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [loginDeepLink, setLoginDeepLink] = useState<string | null>(null);
  const [loginCode, setLoginCode] = useState<string | null>(null);
  const [startingLogin, setStartingLogin] = useState(false);

  const meQuery = useQuery<WebTelegramMeResponse>({
    queryKey: WEB_TG_ME_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch("/api/webapp/me", {
        credentials: "include",
        headers: getWebTelegramHeaders(),
      });
      if (!res.ok) return { authenticated: false };
      const me = (await res.json()) as WebTelegramMeResponse;
      if (!me.authenticated || !me.account) return { authenticated: false };

      let orders: WebTelegramOrder[] = [];
      try {
        const ordRes = await fetch("/api/webapp/orders", {
          credentials: "include",
          headers: getWebTelegramHeaders(),
        });
        if (ordRes.ok) {
          const ordJson = (await ordRes.json()) as WebTelegramOrder[] | { orders?: WebTelegramOrder[] };
          orders = Array.isArray(ordJson) ? ordJson : (ordJson.orders ?? []);
        }
      } catch {
        // ignore orders fetch error
      }
      return { ...me, orders };
    },
    staleTime: 15_000,
    retry: false,
  });

  // Poll unique one-time login token until user taps Start in @StockZoroBot
  useEffect(() => {
    if (!loginCode) return;
    let active = true;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/webapp/auth/poll/${encodeURIComponent(loginCode)}`, {
          credentials: "include",
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          status: string;
          token?: string;
          account?: WebTelegramAccount;
        };
        if (!active) return;
        if (data.status === "authenticated") {
          if (data.token) {
            try {
              localStorage.setItem(WEB_TG_TOKEN_KEY, data.token);
            } catch {
              // ignore
            }
          }
          setLoginCode(null);
          setLoginDeepLink(null);
          await qc.invalidateQueries({ queryKey: WEB_TG_ME_QUERY_KEY });
          toast({
            title: `Welcome, ${data.account?.name || "Customer"}!`,
            description: "Telegram login verified — orders & coupons will deliver directly to your DM and Website.",
          });
        } else if (data.status === "expired") {
          setLoginCode(null);
          setLoginDeepLink(null);
        }
      } catch {
        // retry next tick
      }
    }, 2000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [loginCode, qc, toast]);

  const startTelegramLogin = async () => {
    setStartingLogin(true);
    try {
      const res = await fetch("/api/webapp/auth/start-link", {
        method: "POST",
        credentials: "include",
      });
      const data = (await res.json().catch(() => ({}))) as {
        code?: string;
        deepLink?: string;
        error?: string;
      };
      if (!res.ok || !data.code || !data.deepLink) {
        throw new Error(data.error || "Could not start Telegram login");
      }
      setLoginCode(data.code);
      setLoginDeepLink(data.deepLink);
      window.open(data.deepLink, "_blank", "noopener,noreferrer");
    } catch (err) {
      toast({
        title: "Login failed",
        description: err instanceof Error ? err.message : "Could not connect to Telegram bot",
        variant: "destructive",
      });
    } finally {
      setStartingLogin(false);
    }
  };

  const logout = async () => {
    try {
      localStorage.removeItem(WEB_TG_TOKEN_KEY);
    } catch {
      // ignore
    }
    await fetch("/api/webapp/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
    qc.setQueryData(WEB_TG_ME_QUERY_KEY, { authenticated: false });
    toast({ title: "Logged out" });
  };

  return {
    authenticated: Boolean(meQuery.data?.authenticated && meQuery.data?.account),
    account: meQuery.data?.account ?? null,
    orders: meQuery.data?.orders ?? [],
    isLoading: meQuery.isLoading,
    loginDeepLink,
    waitingForTelegram: Boolean(loginCode),
    startingLogin,
    startTelegramLogin,
    cancelLogin: () => {
      setLoginCode(null);
      setLoginDeepLink(null);
    },
    logout,
    refresh: () => qc.invalidateQueries({ queryKey: WEB_TG_ME_QUERY_KEY }),
  };
}

export function WebTelegramAccountBar() {
  const auth = useWebTelegramAuth();
  const { toast } = useToast();
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [modalTab, setModalTab] = useState<"orders" | "deposit">("orders");
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [customAmt, setCustomAmt] = useState("10");
  const [depositLoading, setDepositLoading] = useState(false);
  const [depositInvoice, setDepositInvoice] = useState<{
    referenceId: string;
    exactAmount: number;
    bep20Address: string;
    qrDataUrl: string;
    paymentWindowMinutes: number;
  } | null>(null);

  const generateCustomDeposit = async (amountOverride?: string) => {
    const val = Number(amountOverride ?? customAmt);
    if (!Number.isFinite(val) || val < 0.1) {
      toast({
        title: "Invalid amount",
        description: "Minimum deposit is $0.10 USDT (any random amount allowed).",
        variant: "destructive",
      });
      return;
    }
    setDepositLoading(true);
    try {
      const res = await fetch("/api/webapp/deposits", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", ...getWebTelegramHeaders() },
        body: JSON.stringify({ amount: val }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((data as { error?: string }).error || "Could not generate deposit invoice");
      }
      const d = data as {
        deposit: { referenceId: string; exactAmount: number };
        bep20Address: string;
        qrDataUrl: string;
        paymentWindowMinutes: number;
      };
      setDepositInvoice({
        referenceId: d.deposit.referenceId,
        exactAmount: d.deposit.exactAmount,
        bep20Address: d.bep20Address,
        qrDataUrl: d.qrDataUrl,
        paymentWindowMinutes: d.paymentWindowMinutes,
      });
      toast({
        title: `Pay ${d.deposit.exactAmount.toFixed(2)} USDT (BEP20)`,
        description: "Unique deposit amount generated — auto-confirms even if slightly above/below (±$0.05).",
      });
    } catch (err) {
      toast({
        title: "Deposit error",
        description: err instanceof Error ? err.message : "Failed to generate deposit",
        variant: "destructive",
      });
    } finally {
      setDepositLoading(false);
    }
  };

  const copyPayload = (id: number, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    toast({ title: "Coupon / Credentials copied!" });
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
  };

  return (
    <>
      {auth.authenticated && auth.account ? (
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setOrdersOpen(true)}
            data-testid="button-my-orders"
            className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20 transition"
          >
            <Wallet className="h-3.5 w-3.5" />
            <span className="num">{usd(auth.account.walletBalance)}</span>
            <span className="hidden sm:inline text-primary/70">·</span>
            <span className="hidden sm:inline">My Orders ({auth.orders.length})</span>
          </button>
          <button
            type="button"
            onClick={() => auth.logout()}
            title={`Logout (${auth.account.name})`}
            data-testid="button-web-logout"
            className="inline-flex items-center justify-center rounded-lg border border-border/80 bg-card/80 p-1.5 text-muted-foreground hover:text-foreground hover:border-foreground/30 transition"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-1.5">
          {auth.waitingForTelegram && auth.loginDeepLink ? (
            <div className="flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
              <a
                href={auth.loginDeepLink}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-primary underline inline-flex items-center gap-1"
              >
                Tap Start in Bot <ExternalLink className="h-3 w-3" />
              </a>
              <button
                type="button"
                onClick={auth.cancelLogin}
                className="text-muted-foreground hover:text-foreground ml-0.5"
                aria-label="Cancel login"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={auth.startingLogin}
              onClick={auth.startTelegramLogin}
              data-testid="button-web-telegram-login"
              className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/15 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/25 transition"
            >
              {auth.startingLogin ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <LogIn className="h-3.5 w-3.5" />
              )}
              <span>Login with Telegram</span>
            </button>
          )}
        </div>
      )}

      {/* My Orders & Delivered Coupons Modal */}
      {ordersOpen && auth.account && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
          onClick={() => setOrdersOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[85vh] overflow-hidden rounded-2xl border border-border bg-card shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border/80">
              <div>
                <h2 className="font-display font-bold text-base flex items-center gap-2">
                  {modalTab === "orders" ? (
                    <Package className="h-4 w-4 text-primary" />
                  ) : (
                    <Wallet className="h-4 w-4 text-primary" />
                  )}
                  {modalTab === "orders" ? "My Orders & Delivered Coupons" : "Deposit Custom Amount (BEP20)"}
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Logged in as <b>{auth.account.name}</b>
                  {auth.account.telegramUsername ? ` (@${auth.account.telegramUsername})` : ""} · Balance:{" "}
                  <b className="text-primary num">{usd(auth.account.walletBalance)} USDT</b>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOrdersOpen(false)}
                className="rounded-lg p-1.5 text-muted-foreground hover:text-foreground hover:bg-secondary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 px-4 pt-3">
              <button
                type="button"
                onClick={() => setModalTab("orders")}
                className={`rounded-lg py-1.5 text-xs font-semibold border transition ${
                  modalTab === "orders"
                    ? "border-primary/40 bg-primary/15 text-primary"
                    : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                }`}
              >
                My Orders ({auth.orders.length})
              </button>
              <button
                type="button"
                onClick={() => setModalTab("deposit")}
                data-testid="button-tab-custom-deposit"
                className={`rounded-lg py-1.5 text-xs font-semibold border transition ${
                  modalTab === "deposit"
                    ? "border-primary/40 bg-primary/15 text-primary"
                    : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                }`}
              >
                + Deposit Other Amount
              </button>
            </div>

            {modalTab === "deposit" ? (
              <div className="p-4 overflow-y-auto space-y-4 flex-1">
                <div className="space-y-2">
                  <div className="text-xs font-medium text-muted-foreground">
                    Enter any random / custom USDT amount (min $0.10, no max limit):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {["5", "10", "25", "50", "100"].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setCustomAmt(preset);
                          generateCustomDeposit(preset);
                        }}
                        className="rounded-md border border-border bg-background px-2.5 py-1 text-xs font-semibold num hover:border-primary/50 hover:text-primary transition"
                      >
                        ${preset}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      step="0.01"
                      min="0.10"
                      value={customAmt}
                      onChange={(e) => setCustomAmt(e.target.value)}
                      placeholder="Other amount (e.g. 7.50, 13, 42.25)"
                      data-testid="input-custom-deposit-amount"
                      className="flex-1 h-10 rounded-lg border border-input bg-background px-3 text-sm num focus:outline-none focus:border-primary"
                    />
                    <Btn
                      type="button"
                      disabled={depositLoading}
                      onClick={() => generateCustomDeposit()}
                      data-testid="button-generate-custom-deposit"
                    >
                      {depositLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Get Amount"}
                    </Btn>
                  </div>
                </div>

                {depositInvoice && (
                  <div className="rounded-2xl border-2 border-primary/60 bg-primary/10 p-4 space-y-3.5 text-center shadow-[0_0_28px_-8px_hsl(var(--primary)/0.45)]">
                    <div className="text-[11px] uppercase tracking-[0.18em] font-bold text-primary">
                      ⚡ PAY THIS EXACT SPECIFIC AMOUNT (BEP20)
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const amtStr =
                          Math.abs(depositInvoice.exactAmount * 100 - Math.round(depositInvoice.exactAmount * 100)) > 0.001
                            ? depositInvoice.exactAmount.toFixed(3)
                            : depositInvoice.exactAmount.toFixed(2);
                        navigator.clipboard.writeText(amtStr);
                        toast({ title: `Copied ${amtStr} USDT!` });
                      }}
                      data-testid="button-copy-specific-amount"
                      className="inline-flex items-center gap-2 rounded-xl border border-primary/50 bg-card px-5 py-2.5 text-2xl font-extrabold num text-primary hover:bg-primary/15 transition"
                    >
                      <span>
                        {Math.abs(depositInvoice.exactAmount * 100 - Math.round(depositInvoice.exactAmount * 100)) > 0.001
                          ? depositInvoice.exactAmount.toFixed(3)
                          : depositInvoice.exactAmount.toFixed(2)}{" "}
                        USDT
                      </span>
                      <Copy className="h-4 w-4" />
                    </button>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      Tap the highlighted amount above to copy. Valid for <b>{depositInvoice.paymentWindowMinutes} mins</b> · <b>0% fee</b> · Tiny micro-decimal for instant BscScan verification (auto-confirms even with small ±$0.01 rounding).
                    </p>
                    {depositInvoice.qrDataUrl && (
                      <div className="inline-block rounded-xl bg-white p-2.5 shadow">
                        <img
                          src={depositInvoice.qrDataUrl}
                          alt="BEP20 Deposit QR"
                          className="h-40 w-40 object-contain"
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(depositInvoice.bep20Address);
                        toast({ title: "BEP20 address copied!" });
                      }}
                      className="w-full rounded-lg border border-border bg-card px-3 py-2 text-left flex items-center justify-between gap-2 hover:border-primary/50 transition"
                    >
                      <span className="num text-[11px] text-primary break-all">{depositInvoice.bep20Address}</span>
                      <Copy className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    </button>
                  </div>
                )}
              </div>
            ) : (
            <div className="p-4 overflow-y-auto space-y-3 flex-1">
              {auth.orders.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                  No orders yet. Purchase any product to see your delivered coupons &amp; credentials here and in Telegram.
                </div>
              ) : (
                auth.orders.map((o) => (
                  <div
                    key={o.id}
                    className="rounded-xl border border-border bg-background/70 p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-foreground">{o.productName} × {o.quantity}</span>
                      <span className="num text-muted-foreground">{o.orderCode}</span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>Paid: <b className="text-foreground num">{usd(o.totalAmount)} USDT</b></span>
                      <span
                        className={`rounded-full px-2 py-0.5 font-semibold uppercase tracking-wide text-[10px] ${
                          o.status === "delivered"
                            ? "bg-primary/15 text-primary border border-primary/30"
                            : "bg-accent/15 text-accent border border-accent/30"
                        }`}
                      >
                        {o.status}
                      </span>
                    </div>
                    {o.deliveredPayload ? (
                      <div className="rounded-lg border border-primary/30 bg-primary/5 p-2.5 flex items-start justify-between gap-2">
                        <pre className="num text-xs text-foreground whitespace-pre-wrap break-all flex-1">
                          {o.deliveredPayload}
                        </pre>
                        <button
                          type="button"
                          onClick={() => copyPayload(o.id, o.deliveredPayload!)}
                          className="shrink-0 inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/15 px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary/25 transition"
                        >
                          {copiedId === o.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          {copiedId === o.id ? "Copied" : "Copy"}
                        </button>
                      </div>
                    ) : (
                      <div className="text-[11px] text-muted-foreground">
                        Queued for manual delivery — will arrive here &amp; in your Telegram DM.
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
            )}

            <div className="px-5 py-3 border-t border-border/80 flex items-center justify-between gap-2">
              <span className="text-[11px] text-muted-foreground inline-flex items-center gap-1">
                <Send className="h-3 w-3 text-primary" /> Synced with Telegram DM
              </span>
              <Btn type="button" variant="outline" className="h-8 text-xs" onClick={() => setOrdersOpen(false)}>
                Close
              </Btn>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
