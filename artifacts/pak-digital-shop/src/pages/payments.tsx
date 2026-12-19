import { useState } from "react";
import {
  useListDeposits, getListDepositsQueryKey, useVerifyDeposit, useAdjustWalletBalance,
  useListWalletTransactions, getListWalletTransactionsQueryKey, useListAccounts, getListAccountsQueryKey,
} from "@workspace/api-client-react";
import { Download, Check, X, ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { PageHeader, Panel, Rows, Empty, ErrorState, Pill, Tag, Btn, Seg, Field, inputCls, selectCls, usd, Table, fmtDate, useRefreshAll } from "@/components/kit";
import { useToast } from "@/hooks/use-toast";

export default function Payments() {
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const [status, setStatus] = useState("pending");
  const [ledgerRole, setLedgerRole] = useState<"customer" | "reseller">("customer");
  const [adj, setAdj] = useState({ accountId: "", type: "credit" as "credit" | "debit", amount: "", reason: "" });
  const [notes, setNotes] = useState<Record<number, string>>({});
  const dp = { status: status === "all" ? undefined : status };
  const deps = useListDeposits(dp, { query: { queryKey: getListDepositsQueryKey(dp) } });
  const tx = useListWalletTransactions({}, { query: { queryKey: getListWalletTransactionsQueryKey({}) } });
  const accts = useListAccounts({}, { query: { queryKey: getListAccountsQueryKey({}) } });
  const verify = useVerifyDeposit({ mutation: { onSuccess: (d) => { refresh(); toast({ title: d.status === "verified" ? `Credited ${usd(d.netCredit)} to ${d.accountName}` : "Deposit rejected" }); } } });
  const adjust = useAdjustWalletBalance({ mutation: { onSuccess: () => { refresh(); setAdj({ ...adj, amount: "", reason: "" }); toast({ title: "Wallet adjusted" }); } } });
  const ledger = (tx.data ?? []).filter((t) => t.accountRole === ledgerRole);
  const selAcct = accts.data?.find((a) => a.id === Number(adj.accountId));

  return (
    <div>
      <PageHeader kicker="Treasury" title="Wallets & payment verification">
        <a href="/api/exports/deposits" className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border bg-card text-sm font-semibold hover:bg-secondary" data-testid="link-export-deposits"><Download className="h-4 w-4" />Export deposits</a>
      </PageHeader>
      <div className="grid md:grid-cols-2 gap-3 mb-4">
        <div className="rounded-xl border bg-card p-4 flex gap-3 items-center rise"><Tag>Binance UID</Tag><span className="text-sm">0% fee · admin verifies the Binance Pay order ID manually.</span></div>
        <div className="rounded-xl border bg-card p-4 flex gap-3 items-center rise"><Tag>USDT BEP20</Tag><span className="text-sm">0% fee · 24/7 BscScan auto-verified on-chain. Full main amount credited. Min deposit $5 USDT.</span></div>
      </div>
      <Panel pad={false} title="Deposit queue" action={<Seg testId="seg-deposit-status" value={status} onChange={setStatus} options={[{ value: "pending", label: "Pending" }, { value: "verified", label: "Verified" }, { value: "rejected", label: "Rejected" }, { value: "all", label: "All" }]} />} className="mb-4">
        {deps.isLoading ? <div className="p-4"><Rows /></div> : deps.isError ? <ErrorState onRetry={() => deps.refetch()} /> : !deps.data?.length ? <Empty title="Nothing in this queue" /> : (
          <Table head={["Account", "Method", "Reference", "Amount", "Fee", "Net", "Status", "Action"]}>
            {deps.data.map((d) => (
              <tr key={d.id} data-testid={`row-deposit-${d.id}`}>
                <td><div className="font-semibold">{d.accountName}</div><div className="text-[11px] text-muted-foreground capitalize">{d.accountRole} · {fmtDate(d.createdAt)}</div></td>
                <td><Tag>{d.method === "binance_uid" ? "Binance" : "BEP20"}</Tag></td>
                <td className="num text-xs max-w-[160px] truncate">{d.referenceId}</td>
                <td className="num">{usd(d.amount)}</td>
                <td className="num text-muted-foreground">{usd(d.feeAmount)}</td>
                <td className="num font-semibold">{usd(d.netCredit)}</td>
                <td><Pill value={d.status} />{d.verificationNote && <div className="text-[11px] text-muted-foreground mt-0.5 max-w-[140px] truncate">{d.verificationNote}</div>}</td>
                <td>{d.status === "pending" ? (
                  <div className="flex items-center gap-1.5">
                    <input className={inputCls + " h-8 w-32 text-xs"} placeholder="Note" value={notes[d.id] ?? ""} onChange={(e) => setNotes({ ...notes, [d.id]: e.target.value })} data-testid={`input-note-${d.id}`} />
                    <button className="h-8 w-8 grid place-items-center rounded-md bg-primary text-primary-foreground active:scale-90 transition" onClick={() => verify.mutate({ id: d.id, data: { status: "verified", verificationNote: notes[d.id] } })} data-testid={`button-verify-${d.id}`}><Check className="h-4 w-4" /></button>
                    <button className="h-8 w-8 grid place-items-center rounded-md border text-destructive active:scale-90 transition" onClick={() => verify.mutate({ id: d.id, data: { status: "rejected", verificationNote: notes[d.id] } })} data-testid={`button-reject-${d.id}`}><X className="h-4 w-4" /></button>
                  </div>) : <span className="text-xs text-muted-foreground">{fmtDate(d.verifiedAt)}</span>}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <div className="grid lg:grid-cols-[340px_1fr] gap-4">
        <Panel title="Manual wallet adjustment">
          <div className="space-y-3">
            <Field label="Account"><select className={selectCls} value={adj.accountId} onChange={(e) => setAdj({ ...adj, accountId: e.target.value })} data-testid="select-adjust-account">
              <option value="">Select account</option>{accts.data?.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.role})</option>)}
            </select></Field>
            {selAcct && <div className="text-xs text-muted-foreground">Current balance <span className="num font-semibold text-foreground">{usd(selAcct.walletBalance)}</span></div>}
            <Seg testId="seg-adjust-type" value={adj.type} onChange={(v) => setAdj({ ...adj, type: v })} options={[{ value: "credit", label: "Credit" }, { value: "debit", label: "Debit" }]} />
            <Field label="Amount"><input type="number" step="0.01" className={inputCls + " num"} value={adj.amount} onChange={(e) => setAdj({ ...adj, amount: e.target.value })} data-testid="input-adjust-amount" /></Field>
            <Field label="Reason"><input className={inputCls} value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} data-testid="input-adjust-reason" /></Field>
            <Btn variant={adj.type === "credit" ? "primary" : "danger"} className="w-full" disabled={!adj.accountId || !Number(adj.amount) || !adj.reason || adjust.isPending}
              onClick={() => adjust.mutate({ data: { accountId: Number(adj.accountId), type: adj.type, amount: Number(adj.amount), reason: adj.reason } })} data-testid="button-apply-adjustment">
              Apply {adj.type}
            </Btn>
          </div>
        </Panel>
        <Panel pad={false} title="Wallet ledgers" action={<Seg testId="seg-ledger" value={ledgerRole} onChange={(v) => setLedgerRole(v as "customer" | "reseller")} options={[{ value: "customer", label: "Customer" }, { value: "reseller", label: "Reseller" }]} />}>
          {tx.isLoading ? <div className="p-4"><Rows /></div> : !ledger.length ? <Empty title="No ledger entries" /> : (
            <div className="max-h-[440px] overflow-y-auto">
              <Table head={["", "Account", "Description", "Amount", "Balance after", "When"]}>
                {ledger.map((t) => {
                  const pos = t.amount >= 0;
                  return (
                    <tr key={t.id} data-testid={`row-tx-${t.id}`}>
                      <td>{pos ? <ArrowDownLeft className="h-4 w-4 text-primary" /> : <ArrowUpRight className="h-4 w-4 text-destructive" />}</td>
                      <td className="text-sm">{t.accountName}</td>
                      <td className="text-xs"><span className="uppercase text-[10px] font-bold text-muted-foreground mr-1">{t.type}</span>{t.description}</td>
                      <td className={`num font-semibold ${pos ? "text-primary" : "text-destructive"}`}>{pos ? "+" : ""}{usd(t.amount)}</td>
                      <td className="num">{usd(t.balanceAfter)}</td>
                      <td className="text-xs text-muted-foreground">{fmtDate(t.createdAt)}</td>
                    </tr>
                  );
                })}
              </Table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
