import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  useGetAnalyticsSummary, getGetAnalyticsSummaryQueryKey, useGetSalesChart, getGetSalesChartQueryKey,
  useGetTopProducts, getGetTopProductsQueryKey, useListDeposits, getListDepositsQueryKey,
  useListAccounts, getListAccountsQueryKey, useGetSystemSettings, getGetSystemSettingsQueryKey,
  useVerifyDeposit, useUpdateAccountApproval,
} from "@workspace/api-client-react";
import { Check, X, ArrowUpRight, ShieldCheck, Wrench } from "lucide-react";
import { PageHeader, Panel, Stat, usd, Rows, Empty, ErrorState, Tag, fmtDate, useRefreshAll } from "@/components/kit";
import { TelegramRichText } from "@/components/emoji-visual";
import { fetchTelegramEmojis, TG_EMOJIS_QUERY_KEY } from "@/pages/emojis";
import { SECRET_ADMIN_BASE } from "@/lib/theme-engine";
import { useToast } from "@/hooks/use-toast";

export default function Overview() {
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const tgEmojis = useQuery({ queryKey: TG_EMOJIS_QUERY_KEY, queryFn: fetchTelegramEmojis });
  const emojiList = tgEmojis.data ?? [];
  const sum = useGetAnalyticsSummary({ query: { queryKey: getGetAnalyticsSummaryQueryKey(), refetchInterval: 20000 } });
  const chart = useGetSalesChart({ query: { queryKey: getGetSalesChartQueryKey() } });
  const top = useGetTopProducts({ query: { queryKey: getGetTopProductsQueryKey() } });
  const dp = { status: "pending" };
  const deps = useListDeposits(dp, { query: { queryKey: getListDepositsQueryKey(dp) } });
  const ap = { role: "reseller", status: "pending" };
  const res = useListAccounts(ap, { query: { queryKey: getListAccountsQueryKey(ap) } });
  const settings = useGetSystemSettings({ query: { queryKey: getGetSystemSettingsQueryKey() } });
  const verify = useVerifyDeposit({ mutation: { onSuccess: () => { refresh(); toast({ title: "Deposit processed" }); } } });
  const approve = useUpdateAccountApproval({ mutation: { onSuccess: () => { refresh(); toast({ title: "Reseller updated" }); } } });
  const s = sum.data;
  const maxUnits = Math.max(1, ...(top.data ?? []).map((t) => t.unitsSold));

  return (
    <div>
      <PageHeader kicker="Admin Operations" title="Live store overview" />
      <div className={`mb-6 rounded-xl px-4 py-3 flex items-center gap-3 text-sm font-medium rise ${settings.data?.maintenanceMode ? "bg-accent text-accent-foreground" : "bg-primary/10 text-primary"}`} data-testid="banner-system-status">
        {settings.data?.maintenanceMode ? <Wrench className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
        {settings.isLoading ? "Checking system status..." : settings.data?.maintenanceMode ? `Maintenance mode active: ${settings.data.maintenanceMessage}` : "All systems operational. Storefront, Telegram bot and reseller API are accepting orders."}
        <Link href={`${SECRET_ADMIN_BASE}/settings`} className="ml-auto text-xs underline underline-offset-2" data-testid="link-settings-banner">Settings</Link>
      </div>

      {sum.isError ? <ErrorState onRetry={() => sum.refetch()} /> : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
          <Stat tone="green" label="Total revenue" value={s ? usd(s.totalRevenue) : "..."} sub={`${s?.totalOrders ?? 0} orders`} testId="stat-revenue" />
          <Stat tone="gold" label="Net profit" value={s ? usd(s.totalProfit) : "..."} sub={s && s.totalRevenue ? `${((s.totalProfit / s.totalRevenue) * 100).toFixed(1)}% margin` : ""} testId="stat-profit" />
          <Stat label="Pending orders" value={s?.pendingOrders ?? "..."} sub={`${s?.pendingDeposits ?? 0} deposits awaiting`} testId="stat-pending-orders" />
          <Stat tone="ink" label="API calls today" value={s?.apiCallsToday ?? "..."} sub={`${s?.availableInventoryCount ?? 0} credentials in stock`} testId="stat-api" />
          <Stat label="Customer wallets" value={s ? usd(s.totalCustomerWalletBalance) : "..."} sub={`${s?.activeCustomers ?? 0} active customers`} />
          <Stat label="Reseller wallets" value={s ? usd(s.totalResellerWalletBalance) : "..."} sub={`${s?.approvedResellers ?? 0} approved resellers`} />
          <Stat label="Reseller applications" value={s?.pendingResellers ?? "..."} sub="awaiting review" />
          <Stat label="Inventory pool" value={s?.availableInventoryCount ?? "..."} sub="available credentials" />
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-4 mb-4">
        <Panel title="Revenue vs profit" className="lg:col-span-2">
          {chart.isLoading ? <Rows n={6} /> : chart.isError ? <ErrorState onRetry={() => chart.refetch()} /> : !chart.data?.length ? <Empty title="No sales yet" /> : (
            <div className="h-72">
              <ResponsiveContainer>
                <AreaChart data={chart.data} margin={{ left: -10, right: 8, top: 8 }}>
                  <defs>
                    <linearGradient id="gr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="hsl(var(--chart-1))" stopOpacity={0.35} /><stop offset="1" stopColor="hsl(var(--chart-1))" stopOpacity={0} /></linearGradient>
                    <linearGradient id="gp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="hsl(var(--chart-2))" stopOpacity={0.45} /><stop offset="1" stopColor="hsl(var(--chart-2))" stopOpacity={0} /></linearGradient>
                  </defs>
                  <CartesianGrid stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(d: string) => d.slice(5)} stroke="hsl(var(--muted-foreground))" />
                  <YAxis tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
                  <Tooltip contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12, color: "hsl(var(--foreground))" }} itemStyle={{ color: "hsl(var(--foreground))" }} labelStyle={{ color: "hsl(var(--muted-foreground))" }} cursor={{ stroke: "hsl(var(--input))" }} formatter={(v: number) => usd(v)} />
                  <Area type="monotone" dataKey="revenue" stroke="hsl(var(--chart-1))" strokeWidth={2} fill="url(#gr)" />
                  <Area type="monotone" dataKey="profit" stroke="hsl(var(--chart-2))" strokeWidth={2} fill="url(#gp)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>
        <Panel title="Top sellers">
          {top.isLoading ? <Rows /> : !top.data?.length ? <Empty title="No product sales yet" /> : (
            <ol className="space-y-3">
              {top.data.slice(0, 6).map((t, i) => (
                <li key={t.productId} data-testid={`row-top-${t.productId}`}>
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="truncate"><span className="num text-muted-foreground mr-2">{String(i + 1).padStart(2, "0")}</span><TelegramRichText text={t.productName} emojis={emojiList} /></span>
                    <span className="num font-semibold">{usd(t.revenue)}</span>
                  </div>
                  <div className="h-1.5 mt-1.5 rounded-full bg-secondary overflow-hidden"><div className="h-full bg-primary rounded-full origin-left transition-transform duration-700" style={{ transform: `scaleX(${t.unitsSold / maxUnits})` }} /></div>
                  <div className="text-[11px] text-muted-foreground mt-1">{t.categoryName} · {t.unitsSold} sold · profit <span className="num">{usd(t.profit)}</span></div>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Panel title="Pending payment verifications" action={<Link href={`${SECRET_ADMIN_BASE}/payments`} className="text-xs text-primary inline-flex items-center gap-1" data-testid="link-payments">All <ArrowUpRight className="h-3 w-3" /></Link>}>
          {deps.isLoading ? <Rows n={3} /> : !deps.data?.length ? <Empty title="Queue is clear" hint="New Binance UID and BEP20 deposits appear here." /> : (
            <ul className="divide-y divide-border">
              {deps.data.slice(0, 6).map((d) => (
                <li key={d.id} className="py-2.5 flex items-center gap-3" data-testid={`row-deposit-${d.id}`}>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold">{d.accountName} <Tag>{d.method === "binance_uid" ? "Binance UID" : "BEP20"}</Tag></div>
                    <div className="text-xs text-muted-foreground num truncate">{d.referenceId} · {fmtDate(d.createdAt)}</div>
                  </div>
                  <div className="num font-semibold">{usd(d.amount)}</div>
                  <button className="h-8 w-8 grid place-items-center rounded-md bg-primary text-primary-foreground active:scale-90 transition" data-testid={`button-approve-deposit-${d.id}`} onClick={() => verify.mutate({ id: d.id, data: { status: "verified" } })}><Check className="h-4 w-4" /></button>
                  <button className="h-8 w-8 grid place-items-center rounded-md border hover:bg-destructive/10 text-destructive active:scale-90 transition" data-testid={`button-reject-deposit-${d.id}`} onClick={() => verify.mutate({ id: d.id, data: { status: "rejected", verificationNote: "Rejected from overview" } })}><X className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Pending reseller approvals" action={<Link href="/accounts" className="text-xs text-primary inline-flex items-center gap-1" data-testid="link-accounts">All <ArrowUpRight className="h-3 w-3" /></Link>}>
          {res.isLoading ? <Rows n={3} /> : !res.data?.length ? <Empty title="No applications waiting" /> : (
            <ul className="divide-y divide-border">
              {res.data.map((a) => (
                <li key={a.id} className="py-2.5 flex items-center gap-3" data-testid={`row-reseller-${a.id}`}>
                  <div className="h-9 w-9 rounded-full bg-primary/10 text-primary grid place-items-center font-display font-semibold text-sm">{a.name.slice(0, 2).toUpperCase()}</div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold truncate">{a.businessName || a.name}</div>
                    <div className="text-xs text-muted-foreground truncate">{a.name} · {a.telegramUsername ? "@" + a.telegramUsername : a.email}</div>
                  </div>
                  <button className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-xs font-semibold active:scale-95 transition" data-testid={`button-approve-reseller-${a.id}`} onClick={() => approve.mutate({ id: a.id, data: { status: "active" } })}>Approve</button>
                  <button className="h-8 px-3 rounded-md border text-xs font-semibold text-destructive active:scale-95" data-testid={`button-reject-reseller-${a.id}`} onClick={() => approve.mutate({ id: a.id, data: { status: "rejected" } })}>Reject</button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
