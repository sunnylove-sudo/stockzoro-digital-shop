import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  useListAccounts, getListAccountsQueryKey, useRegisterAccount, useListProducts, getListProductsQueryKey, useCreateOrder,
  useListPrebookings, getListPrebookingsQueryKey, useCreatePrebooking, useFulfillPrebooking,
  useListApiKeys, getListApiKeysQueryKey, useCreateApiKey, useRevokeApiKey,
  useGetApiUsageStats, getGetApiUsageStatsQueryKey, useListOrders, getListOrdersQueryKey,
} from "@workspace/api-client-react";
import { KeyRound, Copy, Play, Ban, CalendarClock, Zap, Lock, UserPlus, CheckCircle2, Send, RefreshCw, ExternalLink } from "lucide-react";
import { PageHeader, Panel, Rows, Empty, Pill, Btn, Field, inputCls, selectCls, usd, Table, fmtDate, Stat, Tag, useRefreshAll } from "@/components/kit";
import { TelegramRichText, formatPlainEmojiText } from "@/components/emoji-visual";
import { fetchTelegramEmojis, TG_EMOJIS_QUERY_KEY } from "@/pages/emojis";
import { ADMIN_AUTH_QUERY_KEY, fetchAdminAuthStatus } from "@/lib/theme-engine";
import { TopUp } from "@/components/topup";
import { ApiGuide } from "@/components/api-guide";
import { ResellerCatalogEditor } from "@/components/reseller-catalog-editor";
import { useToast } from "@/hooks/use-toast";

const endpoints = [
  { method: "GET", path: "/api/v1/reseller/products", body: "" },
  { method: "GET", path: "/api/v1/reseller/balance", body: "" },
  { method: "POST", path: "/api/v1/reseller/orders", body: '{\n  "productId": 1,\n  "quantity": 1\n}' },
];

export default function Reseller() {
  const qc = useQueryClient();
  const refresh = useRefreshAll();
  const { toast } = useToast();

  // Check Admin session OR approved Telegram Reseller session
  const adminAuthQ = useQuery({
    queryKey: ADMIN_AUTH_QUERY_KEY,
    queryFn: fetchAdminAuthStatus,
    staleTime: 30_000,
  });

  const tgMeQ = useQuery({
    queryKey: ["reseller-tg-me"],
    queryFn: async () => {
      const token = (() => {
        try {
          return localStorage.getItem("pds_tg_webapp_token");
        } catch {
          return null;
        }
      })();
      const headers: Record<string, string> = {};
      if (token) headers["Authorization"] = `Bearer ${token}`;
      const res = await fetch("/api/webapp/me", { credentials: "include", headers });
      if (!res.ok) return null;
      return (await res.json()) as {
        authenticated: boolean;
        account: { id: number; name: string; role: string; status: string; telegramUsername?: string | null } | null;
        store: { telegramBotUsername?: string };
      };
    },
  });

  const [loginLink, setLoginLink] = useState<{ code: string; deepLink: string; botUsername: string } | null>(null);
  const pollRef = useRef<number | null>(null);

  const isAdmin = Boolean(adminAuthQ.data?.authenticated);
  const tgAccount = tgMeQ.data?.authenticated ? tgMeQ.data.account : null;
  const isApprovedReseller = Boolean(
    tgAccount && tgAccount.role === "reseller" && tgAccount.status === "active",
  );
  const isPendingReseller = Boolean(
    tgAccount && tgAccount.role === "reseller" && tgAccount.status === "pending",
  );
  const hasPortalAccess = isAdmin || isApprovedReseller;
  const botHandle = (tgMeQ.data?.store?.telegramBotUsername || "StockZoroBot").replace(/^@/, "");

  const startResellerLogin = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/webapp/auth/start-link", { method: "POST", credentials: "include" });
      if (!res.ok) throw new Error("Could not start Telegram login");
      return (await res.json()) as { code: string; deepLink: string; botUsername: string };
    },
    onSuccess: (data) => {
      setLoginLink(data);
      window.open(data.deepLink, "_blank", "noopener,noreferrer");
    },
    onError: (err: Error) => {
      toast({ title: "Login error", description: err.message, variant: "destructive" });
    },
  });

  useEffect(() => {
    if (!loginLink || hasPortalAccess) {
      if (pollRef.current) window.clearInterval(pollRef.current);
      return;
    }
    const poll = async () => {
      try {
        const res = await fetch(`/api/webapp/auth/poll/${encodeURIComponent(loginLink.code)}`, { credentials: "include" });
        const data = (await res.json()) as { status: string; token?: string };
        if (data.status === "authenticated" && data.token) {
          try {
            localStorage.setItem("pds_tg_webapp_token", data.token);
          } catch {
            // ignore
          }
          setLoginLink(null);
          qc.invalidateQueries({ queryKey: ["reseller-tg-me"] });
        } else if (data.status === "expired") {
          setLoginLink(null);
        }
      } catch {
        // ignore
      }
    };
    pollRef.current = window.setInterval(poll, 2000);
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [loginLink, hasPortalAccess, qc]);

  const tgEmojis = useQuery({ queryKey: TG_EMOJIS_QUERY_KEY, queryFn: fetchTelegramEmojis, enabled: hasPortalAccess });
  const emojiList = tgEmojis.data ?? [];
  const allRp = { role: "reseller" };
  const allResellers = useListAccounts(allRp, { query: { enabled: hasPortalAccess, queryKey: getListAccountsQueryKey(allRp) } });
  const approvedResellers = (allResellers.data ?? []).filter((a) => a.status === "active");
  const pendingOrRejected = (allResellers.data ?? []).filter((a) => a.status !== "active");

  const [showApply, setShowApply] = useState(false);
  const [appForm, setAppForm] = useState({ name: "", businessName: "", telegramUsername: "", email: "" });
  const [ageOk, setAgeOk] = useState(false);
  const [termsOk, setTermsOk] = useState(false);

  const applyReseller = useRegisterAccount({
    mutation: {
      onSuccess: (a) => {
        refresh();
        setAppForm({ name: "", businessName: "", telegramUsername: "", email: "" });
        setAgeOk(false);
        setTermsOk(false);
        toast({
          title: "Reseller access requested",
          description: `${a.businessName || a.name} is pending Admin approval. Once approved, your API key and wholesale pricing will unlock.`,
        });
      },
    },
  });

  const [pick, setPick] = useState<number | undefined>();
  const acct = isAdmin
    ? approvedResellers.find((a) => a.id === pick) ?? approvedResellers[0]
    : approvedResellers.find((a) => a.id === tgAccount?.id);
  const id = acct?.id;
  const q = { accountId: id };
  const en = hasPortalAccess && !!id;
  const products = useListProducts({}, { query: { enabled: hasPortalAccess, queryKey: getListProductsQueryKey({}) } });
  const pbs = useListPrebookings(q, { query: { enabled: en, queryKey: getListPrebookingsQueryKey(q) } });
  const keys = useListApiKeys(q, { query: { enabled: en, queryKey: getListApiKeysQueryKey(q) } });
  const usage = useGetApiUsageStats(q, { query: { enabled: en, queryKey: getGetApiUsageStatsQueryKey(q) } });
  const orders = useListOrders(q, { query: { enabled: en, queryKey: getListOrdersQueryKey(q) } });
  const [qty, setQty] = useState<Record<number, number>>({});
  const [pb, setPb] = useState({ productId: "", quantity: "1", notes: "" });
  const [label, setLabel] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [newKey, setNewKey] = useState<string | null>(null);
  const [ep, setEp] = useState(0);
  const [apiKey, setApiKey] = useState("");
  const [body, setBody] = useState("");
  const [resp, setResp] = useState<string>("");
  const [running, setRunning] = useState(false);

  const order = useCreateOrder({ mutation: { onSuccess: (o) => { refresh(); toast({ title: `Order ${o.orderCode} ${o.status === "delivered" ? "delivered instantly" : "queued"}` }); } } });
  const createPb = useCreatePrebooking({ mutation: { onSuccess: () => { refresh(); setPb({ productId: "", quantity: "1", notes: "" }); toast({ title: "Pre-booking reserved" }); } } });
  const fulfill = useFulfillPrebooking({ mutation: { onSuccess: () => { refresh(); toast({ title: "Pre-booking updated" }); } } });
  const createKey = useCreateApiKey({ mutation: { onSuccess: (k) => { refresh(); setLabel(""); setWebhookUrl(""); setNewKey(k.rawKey ?? null); if (k.rawKey) setApiKey(k.rawKey); toast({ title: "API key generated" }); } } });
  const revoke = useRevokeApiKey({ mutation: { onSuccess: () => { refresh(); toast({ title: "Key revoked" }); } } });

  const run = async () => {
    setRunning(true);
    const e = endpoints[ep];
    try {
      const r = await fetch(e.path, { method: e.method, credentials: "include", headers: { "X-API-Key": apiKey, "Content-Type": "application/json" }, body: e.method === "POST" ? body || e.body : undefined });
      const t = await r.text();
      let pretty = t; try { pretty = JSON.stringify(JSON.parse(t), null, 2); } catch { /* raw */ }
      setResp(`HTTP ${r.status}\n\n${pretty}`);
      refresh();
    } catch (err) { setResp(String(err)); }
    setRunning(false);
  };

  if (adminAuthQ.isLoading || tgMeQ.isLoading) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <RefreshCw className="h-4 w-4 animate-spin text-primary" />
        Verifying reseller access...
      </div>
    );
  }

  if (!hasPortalAccess) {
    return (
      <div className="max-w-lg mx-auto py-10 px-4" data-testid="reseller-access-gate">
        <div className="rounded-2xl border border-primary/30 bg-card p-6 space-y-4 text-center shadow-xl">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-primary/15 border border-primary/30 flex items-center justify-center text-primary">
            <Lock className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <div className="text-[10.5px] uppercase tracking-[0.16em] text-primary font-bold">
              Approved Resellers Only
            </div>
            <h1 className="font-display font-bold text-2xl">Reseller Portal</h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {isPendingReseller
                ? `Your reseller request (${tgAccount?.name}) is currently pending Admin approval. You will get a message on @${botHandle} as soon as it is approved.`
                : `This portal is private to approved resellers. Send /reseller to @${botHandle} on Telegram to request access — once Admin approves, you can sign in here with Telegram.`}
            </p>
          </div>

          {loginLink ? (
            <div className="rounded-xl border border-primary/40 bg-background/80 p-3.5 space-y-2.5 text-left">
              <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                Waiting for Telegram confirmation...
              </div>
              <p className="text-[11.5px] text-muted-foreground">
                Tap <b>Start</b> in <b>@{loginLink.botUsername}</b> to verify your reseller account.
              </p>
              <div className="flex flex-wrap gap-2">
                <a
                  href={loginLink.deepLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-3.5 py-2 text-xs font-semibold hover:opacity-90"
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
            <div className="flex flex-col sm:flex-row gap-2 justify-center pt-1">
              <a
                href={`https://t.me/${botHandle}?start=reseller_apply`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary text-primary-foreground px-4 py-2.5 text-xs font-semibold hover:opacity-90 transition"
                data-testid="button-apply-reseller-bot"
              >
                <Send className="h-3.5 w-3.5" /> Request Access on @{botHandle}
              </a>
              <button
                type="button"
                disabled={startResellerLogin.isPending}
                onClick={() => startResellerLogin.mutate()}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 py-2.5 text-xs font-semibold hover:border-primary/50 transition"
                data-testid="button-reseller-tg-login"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                {startResellerLogin.isPending ? "Opening..." : "Already Approved? Login"}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader kicker="Reseller Portal" title="Wholesale & API hub">
        {isAdmin && approvedResellers.length > 0 && (
          <select className={selectCls + " w-64"} value={id ?? ""} onChange={(e) => { setPick(Number(e.target.value)); setShowApply(false); }} data-testid="select-active-reseller">
            {approvedResellers.map((a) => <option key={a.id} value={a.id}>{a.businessName || a.name} (Approved)</option>)}
          </select>
        )}
        {isAdmin && (
          <Btn variant={showApply || !acct ? "gold" : "outline"} onClick={() => setShowApply((v) => !v)} data-testid="button-toggle-reseller-apply">
            <UserPlus className="h-4 w-4" />
            {showApply && acct ? "Back to Approved Portal" : "Register Reseller"}
          </Btn>
        )}
      </PageHeader>

      {allResellers.isLoading ? <Rows /> : (!acct || showApply) ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-accent/30 bg-accent/10 px-4 py-3.5 flex items-start gap-3">
            <Lock className="h-5 w-5 text-accent shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-sm">
              <div className="font-semibold text-foreground">Admin Approval Required for Wholesale Pricing &amp; Reseller API</div>
              <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                Submit a reseller access request below. Once an Admin approves your application in Customers &amp; Resellers, your unique Reseller API Key, wholesale pricing catalog, wallet top-up, and full API integration guide unlock automatically.
              </p>
            </div>
          </div>

          <div className="grid lg:grid-cols-[1fr_420px] gap-4">
            <Panel title="Request Reseller Access">
              <div className="space-y-3">
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Full name">
                    <input className={inputCls} placeholder="Your name" value={appForm.name} onChange={(e) => setAppForm({ ...appForm, name: e.target.value })} data-testid="input-reseller-req-name" />
                  </Field>
                  <Field label="Business / Store name">
                    <input className={inputCls} placeholder="e.g. Lahore Digital Hub" value={appForm.businessName} onChange={(e) => setAppForm({ ...appForm, businessName: e.target.value })} data-testid="input-reseller-req-business" />
                  </Field>
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Telegram username (for approval & key alerts)">
                    <input className={inputCls + " num"} placeholder="username (without @)" value={appForm.telegramUsername} onChange={(e) => setAppForm({ ...appForm, telegramUsername: e.target.value.replace("@", "") })} data-testid="input-reseller-req-telegram" />
                  </Field>
                  <Field label="Email (optional)">
                    <input type="email" className={inputCls} placeholder="ops@store.pk" value={appForm.email} onChange={(e) => setAppForm({ ...appForm, email: e.target.value })} data-testid="input-reseller-req-email" />
                  </Field>
                </div>
                <div className="space-y-2 rounded-lg bg-secondary/70 p-3 text-xs text-muted-foreground">
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input type="checkbox" checked={ageOk} onChange={(e) => setAgeOk(e.target.checked)} className="mt-0.5 h-4 w-4 accent-primary" data-testid="checkbox-reseller-age" />
                    <span>I confirm I am at least 18 years old and authorized to represent this business.</span>
                  </label>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input type="checkbox" checked={termsOk} onChange={(e) => setTermsOk(e.target.checked)} className="mt-0.5 h-4 w-4 accent-primary" data-testid="checkbox-reseller-terms" />
                    <span>
                      I agree to the <Link href="/legal#terms" className="underline text-primary">Terms of Service</Link> and <Link href="/legal#privacy" className="underline text-primary">Privacy Policy</Link>.
                    </span>
                  </label>
                </div>
                <Btn
                  className="w-full"
                  disabled={!appForm.name || !appForm.businessName || !ageOk || !termsOk || applyReseller.isPending}
                  onClick={() =>
                    applyReseller.mutate({
                      data: {
                        name: appForm.name,
                        businessName: appForm.businessName,
                        telegramUsername: appForm.telegramUsername || undefined,
                        email: appForm.email || undefined,
                        role: "reseller",
                      },
                    })
                  }
                  data-testid="button-submit-reseller-request"
                >
                  {applyReseller.isPending ? "Submitting Request..." : "Submit Reseller Access Request"}
                </Btn>
              </div>
            </Panel>

            <Panel title="Application Status Tracker">
              {allResellers.data?.length === 0 ? (
                <Empty title="No reseller requests yet" hint="Submit the form on the left. Admin can approve or reject requests from Customers & Resellers." />
              ) : (
                <ul className="divide-y divide-border">
                  {(allResellers.data ?? []).map((a) => (
                    <li key={a.id} className="py-3 flex items-center gap-3" data-testid={`row-reseller-status-${a.id}`}>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold truncate">{a.businessName || a.name}</div>
                        <div className="text-xs text-muted-foreground truncate">
                          {a.name} · {a.telegramUsername ? `@${a.telegramUsername}` : a.email ?? "Web request"}
                        </div>
                      </div>
                      <Pill value={a.status} />
                      {a.status === "active" && (
                        <Btn className="h-7 text-xs" onClick={() => { setPick(a.id); setShowApply(false); }}>
                          <CheckCircle2 className="h-3.5 w-3.5" /> Open
                        </Btn>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {pendingOrRejected.length > 0 && (
                <div className="mt-3 pt-3 border-t border-border text-xs text-muted-foreground">
                  Admins can approve or reject pending applications in{" "}
                  <Link href="/accounts" className="underline text-primary">Customers &amp; Resellers</Link>.
                </div>
              )}
            </Panel>
          </div>
        </div>
      ) : <>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          <Stat tone="ink" label="Reseller wallet" value={usd(acct.walletBalance)} sub={acct.businessName ?? acct.name} testId="stat-reseller-wallet" />
          <Stat label="Lifetime spend" value={usd(acct.totalSpent)} sub={`${acct.ordersCount} orders`} />
          <Stat tone="green" label="API requests" value={usage.data?.totalRequests ?? 0} sub={`${(usage.data?.successRate ?? 0).toFixed(1)}% success`} />
          <Stat tone="gold" label="Avg latency" value={`${Math.round(usage.data?.avgLatencyMs ?? 0)}ms`} sub={`${usage.data?.ordersViaApi ?? 0} orders via API`} />
        </div>

        <ApiGuide />

        <div className="grid lg:grid-cols-[1fr_360px] gap-4 mb-4">
          <Panel pad={false} title="Wholesale catalog">
            {products.isLoading ? <div className="p-4"><Rows /></div> : (
              <Table head={["Product", "Retail", "Your price", "Stock", "Qty", ""]}>
                {products.data?.filter((p) => p.isActive).map((p) => (
                  <tr key={p.id} data-testid={`row-wholesale-${p.id}`}>
                    <td><div className="font-semibold"><TelegramRichText text={p.name} emojis={emojiList} /></div><div className="text-xs text-muted-foreground">{p.categoryName}</div></td>
                    <td className="num text-muted-foreground line-through text-xs">{usd(p.effectiveRetailPrice)}</td>
                    <td className="num font-semibold text-primary">{usd(p.wholesalePrice)}</td>
                    <td className="num">{p.stockCount}</td>
                    <td><input type="number" min={1} className={inputCls + " h-8 w-16 num"} value={qty[p.id] ?? 1} onChange={(e) => setQty({ ...qty, [p.id]: Math.max(1, Number(e.target.value)) })} data-testid={`input-qty-${p.id}`} /></td>
                    <td className="text-right"><Btn className="h-8" disabled={order.isPending || (p.stockCount === 0 && p.deliveryType === "auto")} onClick={() => order.mutate({ data: { accountId: acct.id, productId: p.id, quantity: qty[p.id] ?? 1, channel: "web" } })} data-testid={`button-buy-${p.id}`}><Zap className="h-3.5 w-3.5" />Buy</Btn></td>
                  </tr>
                ))}
              </Table>
            )}
          </Panel>
          <Panel title="Top up reseller wallet"><TopUp accountId={acct.id} /></Panel>
        </div>

        <div className="grid lg:grid-cols-2 gap-4 mb-4">
          <Panel title={<span className="flex items-center gap-2"><CalendarClock className="h-4 w-4" />Pre-bookings</span>}>
            <div className="grid grid-cols-[1fr_70px_auto] gap-2 mb-3">
              <select className={selectCls} value={pb.productId} onChange={(e) => setPb({ ...pb, productId: e.target.value })} data-testid="select-prebook-product">
                <option value="">Product open for pre-booking</option>
                {products.data?.filter((p) => p.allowPrebooking).map((p) => <option key={p.id} value={p.id}>{formatPlainEmojiText(p.name, emojiList)} · {usd(p.wholesalePrice)}</option>)}
              </select>
              <input type="number" min={1} className={inputCls + " num"} value={pb.quantity} onChange={(e) => setPb({ ...pb, quantity: e.target.value })} data-testid="input-prebook-qty" />
              <Btn disabled={!pb.productId || createPb.isPending} onClick={() => createPb.mutate({ data: { accountId: acct.id, productId: Number(pb.productId), quantity: Number(pb.quantity), notes: pb.notes || undefined } })} data-testid="button-create-prebooking">Reserve</Btn>
              <input className={inputCls + " col-span-3"} placeholder="Notes (optional)" value={pb.notes} onChange={(e) => setPb({ ...pb, notes: e.target.value })} data-testid="input-prebook-notes" />
            </div>
            {pbs.isLoading ? <Rows n={3} /> : !pbs.data?.length ? <Empty title="No pre-bookings" /> : (
              <ul className="divide-y divide-border">
                {pbs.data.map((b) => (
                  <li key={b.id} className="py-2.5 flex items-center gap-3" data-testid={`row-prebooking-${b.id}`}>
                    <div className="flex-1 min-w-0"><div className="text-sm font-semibold"><TelegramRichText text={b.productName} emojis={emojiList} /> x{b.quantity}</div><div className="text-xs text-muted-foreground">{usd(b.reservedAmount)} reserved · {fmtDate(b.createdAt)}</div></div>
                    <Pill value={b.status} />
                    {b.status === "reserved" && <>
                      <Btn className="h-7 text-xs" onClick={() => fulfill.mutate({ id: b.id, data: { status: "fulfilled" } })} data-testid={`button-fulfill-${b.id}`}>Fulfill</Btn>
                      <Btn variant="outline" className="h-7 text-xs text-destructive" onClick={() => fulfill.mutate({ id: b.id, data: { status: "cancelled" } })} data-testid={`button-cancel-prebooking-${b.id}`}>Cancel</Btn>
                    </>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title={<span className="flex items-center gap-2"><KeyRound className="h-4 w-4" />API keys</span>}>
            <div className="space-y-2 mb-3">
              <div className="flex gap-2">
                <input className={inputCls} placeholder="Key label, e.g. Production store" value={label} onChange={(e) => setLabel(e.target.value)} data-testid="input-key-label" />
                <Btn disabled={!label || createKey.isPending} onClick={() => createKey.mutate({ data: { accountId: acct.id, label, webhookUrl: webhookUrl.trim() || undefined } })} data-testid="button-generate-key">Generate</Btn>
              </div>
              <input className={inputCls + " num text-xs"} placeholder="New-product webhook URL (optional, e.g. https://your-site.com/webhooks/pds)" value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} data-testid="input-key-webhook" />
            </div>
            {newKey && (
              <div className="pop rounded-lg bg-accent/10 border border-accent/30 p-3 mb-3">
                <div className="text-xs font-semibold mb-1">Copy this key now. It will not be shown again.</div>
                <div className="flex items-center gap-2"><code className="num text-xs break-all flex-1" data-testid="text-new-key">{newKey}</code><button onClick={() => { navigator.clipboard.writeText(newKey); toast({ title: "Key copied" }); }} data-testid="button-copy-key"><Copy className="h-4 w-4" /></button></div>
              </div>
            )}
            {keys.isLoading ? <Rows n={2} /> : !keys.data?.length ? <Empty title="No API keys yet" /> : (
              <ul className="divide-y divide-border">
                {keys.data.map((k) => (
                  <li key={k.id} className="py-2.5 flex items-center gap-3" data-testid={`row-key-${k.id}`}>
                    <div className="flex-1 min-w-0"><div className="text-sm font-semibold">{k.label}</div><div className="text-xs text-muted-foreground"><span className="num">{k.keyPrefix}...</span> · {k.requestCount} calls · last {fmtDate(k.lastUsedAt)}</div></div>
                    <Pill value={k.isActive ? "active" : "revoked"} />
                    {k.isActive && <button className="text-destructive p-1.5" onClick={() => revoke.mutate({ id: k.id })} data-testid={`button-revoke-${k.id}`}><Ban className="h-4 w-4" /></button>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="grid lg:grid-cols-2 gap-4 mb-4">
          <Panel title="Interactive API docs">
            <div className="space-y-2 mb-3">
              {endpoints.map((e, i) => (
                <button key={e.path + e.method} onClick={() => { setEp(i); setBody(e.body); setResp(""); }} data-testid={`button-endpoint-${i}`}
                  className={`w-full flex items-center gap-2 rounded-md border px-3 py-2 text-left transition ${ep === i ? "border-primary bg-primary/6" : "hover:bg-secondary"}`}>
                  <span className={`num text-[11px] font-bold px-1.5 py-0.5 rounded ${e.method === "GET" ? "bg-primary text-primary-foreground" : "bg-accent text-accent-foreground"}`}>{e.method}</span>
                  <span className="num text-xs">{e.path}</span>
                </button>
              ))}
            </div>
            <Field label="X-API-Key header"><input className={inputCls + " num text-xs"} value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="pds_live_..." data-testid="input-api-key" /></Field>
            {endpoints[ep].method === "POST" && <div className="mt-2"><Field label="JSON body"><textarea rows={4} className={inputCls + " h-auto py-2 num text-xs"} value={body || endpoints[ep].body} onChange={(e) => setBody(e.target.value)} data-testid="input-api-body" /></Field></div>}
            <Btn className="mt-3 w-full" variant="gold" disabled={!apiKey || running} onClick={run} data-testid="button-send-request"><Play className="h-4 w-4" />{running ? "Sending..." : "Send request"}</Btn>
            <pre className="mt-3 rounded-lg bg-sidebar text-sidebar-foreground p-3 num text-[11px] max-h-64 overflow-auto whitespace-pre-wrap" data-testid="text-api-response">{resp || `curl -H "X-API-Key: <key>" ${endpoints[ep].path}`}</pre>
          </Panel>
          <Panel pad={false} title="API call log">
            {usage.isLoading ? <div className="p-4"><Rows /></div> : !usage.data?.recentLogs.length ? <Empty title="No API calls yet" /> : (
              <div className="max-h-[480px] overflow-y-auto">
                <Table head={["Method", "Endpoint", "Status", "Latency", "When"]}>
                  {usage.data.recentLogs.map((l) => (
                    <tr key={l.id} data-testid={`row-log-${l.id}`}>
                      <td><Tag>{l.method}</Tag></td>
                      <td className="num text-xs">{l.endpoint}</td>
                      <td className={`num font-semibold ${l.statusCode < 400 ? "text-primary" : "text-destructive"}`}>{l.statusCode}</td>
                      <td className="num text-xs">{l.latencyMs}ms</td>
                      <td className="text-xs text-muted-foreground">{fmtDate(l.createdAt)}</td>
                    </tr>
                  ))}
                </Table>
              </div>
            )}
          </Panel>
        </div>

        <div className="mb-4">
          <ResellerCatalogEditor
            accountId={acct.id}
            products={products.data ?? []}
            emojis={emojiList}
          />
        </div>

        <Panel pad={false} title="Recent wholesale orders">
          {orders.isLoading ? <div className="p-4"><Rows /></div> : !orders.data?.length ? <Empty title="No orders yet" /> : (
            <Table head={["Order", "Product", "Qty", "Total", "Channel", "Status", "Credentials"]}>
              {orders.data.slice(0, 15).map((o) => (
                <tr key={o.id} data-testid={`row-reseller-order-${o.id}`}>
                  <td className="num text-xs">{o.orderCode}</td><td><TelegramRichText text={o.productName} emojis={emojiList} /></td><td className="num">{o.quantity}</td><td className="num">{usd(o.totalAmount)}</td><td><Tag>{o.channel}</Tag></td><td><Pill value={o.status} /></td>
                  <td className="num text-[11px] max-w-[220px] truncate">{o.deliveredPayload ?? "—"}</td>
                </tr>
              ))}
            </Table>
          )}
        </Panel>
      </>}
    </div>
  );
}
