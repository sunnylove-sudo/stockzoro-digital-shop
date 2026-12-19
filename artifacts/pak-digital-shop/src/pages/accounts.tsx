import { useState } from "react";
import { Link } from "wouter";
import { useListAccounts, getListAccountsQueryKey, useRegisterAccount, useUpdateAccountApproval, type Account } from "@workspace/api-client-react";
import { UserPlus } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader, Panel, Rows, Empty, ErrorState, Pill, Btn, Seg, Field, inputCls, usd, fmtDate, useRefreshAll } from "@/components/kit";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

export default function Accounts() {
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const [role, setRole] = useState("all");
  const [status, setStatus] = useState("all");
  const [sel, setSel] = useState<Account | null>(null);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", email: "", telegramUsername: "", role: "customer" as "customer" | "reseller", businessName: "" });
  const [ageConsent, setAgeConsent] = useState(false);
  const [termsConsent, setTermsConsent] = useState(false);
  const params = { role: role === "all" ? undefined : role, status: status === "all" ? undefined : status };
  const accts = useListAccounts(params, { query: { queryKey: getListAccountsQueryKey(params) } });
  const reg = useRegisterAccount({ mutation: { onSuccess: (a) => { refresh(); setOpen(false); setAgeConsent(false); setTermsConsent(false); setF({ name: "", email: "", telegramUsername: "", role: "customer", businessName: "" }); toast({ title: `${a.name} registered`, description: a.status === "pending" ? "Reseller awaiting approval" : undefined }); } } });
  const upd = useUpdateAccountApproval({ mutation: { onSuccess: (a) => { refresh(); setSel(a); toast({ title: `${a.name} is now ${a.status}` }); } } });
  const list = accts.data ?? [];
  const current = sel ? list.find((a) => a.id === sel.id) ?? sel : list[0];

  const actions = (a: Account) => (
    <div className="flex flex-wrap gap-2">
      {a.status !== "active" && <Btn className="h-8" onClick={() => upd.mutate({ id: a.id, data: { status: "active" } })} data-testid={`button-activate-${a.id}`}>{a.status === "pending" ? "Approve" : "Activate"}</Btn>}
      {a.status === "pending" && <Btn variant="outline" className="h-8 text-destructive" onClick={() => upd.mutate({ id: a.id, data: { status: "rejected" } })} data-testid={`button-reject-${a.id}`}>Reject</Btn>}
      {a.status === "active" && <Btn variant="outline" className="h-8 text-destructive" onClick={() => upd.mutate({ id: a.id, data: { status: "suspended" } })} data-testid={`button-suspend-${a.id}`}>Suspend</Btn>}
    </div>
  );

  return (
    <div>
      <PageHeader kicker="People" title="Customers & resellers">
        <Btn onClick={() => setOpen(true)} data-testid="button-register-account"><UserPlus className="h-4 w-4" />Register account</Btn>
      </PageHeader>
      <div className="flex flex-wrap gap-3 mb-4">
        <Seg testId="seg-role" value={role} onChange={setRole} options={[{ value: "all", label: "Everyone" }, { value: "customer", label: "Customers" }, { value: "reseller", label: "Resellers" }]} />
        <Seg testId="seg-account-status" value={status} onChange={setStatus} options={[{ value: "all", label: "Any" }, { value: "pending", label: "Pending" }, { value: "active", label: "Active" }, { value: "suspended", label: "Suspended" }, { value: "rejected", label: "Rejected" }]} />
      </div>
      <div className="grid lg:grid-cols-[1fr_360px] gap-4">
        <Panel pad={false}>
          {accts.isLoading ? <div className="p-4"><Rows n={8} /></div> : accts.isError ? <ErrorState onRetry={() => accts.refetch()} /> : !list.length ? <Empty title="No accounts match" /> : (
            <ul className="divide-y divide-border">
              {list.map((a) => (
                <li key={a.id}>
                  <button onClick={() => setSel(a)} data-testid={`row-account-${a.id}`} className={cn("w-full flex items-center gap-3 px-4 py-3 text-left transition hover:bg-secondary/60", current?.id === a.id && "bg-primary/6")}>
                    <div className={cn("h-9 w-9 shrink-0 rounded-full grid place-items-center font-display font-semibold text-xs", a.role === "reseller" ? "bg-sidebar text-sidebar-primary" : "bg-primary/10 text-primary")}>{a.name.slice(0, 2).toUpperCase()}</div>
                    <div className="flex-1 min-w-0"><div className="font-semibold text-sm truncate">{a.name}{a.businessName && <span className="text-muted-foreground font-normal"> · {a.businessName}</span>}</div><div className="text-xs text-muted-foreground truncate">{a.role} · {a.telegramUsername ? "@" + a.telegramUsername : a.email ?? "no contact"}</div></div>
                    <div className="text-right hidden sm:block"><div className="num text-sm font-semibold">{usd(a.walletBalance)}</div><div className="text-[11px] text-muted-foreground">wallet</div></div>
                    <Pill value={a.status} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Account profile">
          {!current ? <Empty title="Select an account" /> : (
            <div className="space-y-4" data-testid="panel-account-detail">
              <div>
                <div className="font-display text-xl font-bold">{current.name}</div>
                <div className="text-sm text-muted-foreground">{current.businessName ?? current.email ?? ""}</div>
                <div className="mt-2 flex gap-2"><Pill value={current.status} /><span className="text-xs uppercase font-bold text-muted-foreground self-center">{current.role}</span></div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-lg bg-primary text-primary-foreground p-3"><div className="text-[10px] uppercase opacity-70">Wallet</div><div className="num font-semibold" data-testid="text-account-wallet">{usd(current.walletBalance)}</div></div>
                <div className="rounded-lg bg-secondary p-3"><div className="text-[10px] uppercase opacity-70">Spent</div><div className="num font-semibold">{usd(current.totalSpent)}</div></div>
                <div className="rounded-lg bg-secondary p-3"><div className="text-[10px] uppercase opacity-70">Orders</div><div className="num font-semibold">{current.ordersCount}</div></div>
              </div>
              <dl className="text-sm grid grid-cols-2 gap-y-1.5">
                <dt className="text-muted-foreground">Email</dt><dd className="truncate">{current.email ?? "—"}</dd>
                <dt className="text-muted-foreground">Telegram</dt><dd>{current.telegramUsername ? "@" + current.telegramUsername : "—"}</dd>
                <dt className="text-muted-foreground">Chat ID</dt><dd className="num text-xs">{current.telegramChatId ?? "—"}</dd>
                <dt className="text-muted-foreground">Joined</dt><dd>{fmtDate(current.createdAt)}</dd>
              </dl>
              {actions(current)}
            </div>
          )}
        </Panel>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle className="font-display text-xl">Register account</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Seg testId="seg-new-role" value={f.role} onChange={(v) => setF({ ...f, role: v })} options={[{ value: "customer", label: "Customer" }, { value: "reseller", label: "Reseller" }]} />
            <Field label="Full name"><input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} data-testid="input-account-name" /></Field>
            <Field label="Email (optional — only if you want email notices)"><input type="email" className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} data-testid="input-account-email" /></Field>
            <Field label="Telegram username (optional)"><input className={inputCls} value={f.telegramUsername} onChange={(e) => setF({ ...f, telegramUsername: e.target.value.replace("@", "") })} data-testid="input-account-telegram" /></Field>
            {f.role === "reseller" && <Field label="Business name"><input className={inputCls} value={f.businessName} onChange={(e) => setF({ ...f, businessName: e.target.value })} data-testid="input-account-business" /></Field>}
            <div className="space-y-2 rounded-lg bg-secondary/60 p-3 text-xs text-muted-foreground">
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="checkbox" checked={ageConsent} onChange={(e) => setAgeConsent(e.target.checked)} className="mt-0.5 h-4 w-4 accent-primary" data-testid="checkbox-age-consent" />
                <span>I confirm I am at least 18 years old (or have verifiable parent/guardian consent).</span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="checkbox" checked={termsConsent} onChange={(e) => setTermsConsent(e.target.checked)} className="mt-0.5 h-4 w-4 accent-primary" data-testid="checkbox-terms-consent" />
                <span>
                  I agree to the{" "}
                  <Link href="/legal#terms" className="underline text-primary" onClick={() => setOpen(false)}>Terms of Service</Link>,{" "}
                  <Link href="/legal#privacy" className="underline text-primary" onClick={() => setOpen(false)}>Privacy Policy</Link>, and{" "}
                  <Link href="/legal#refund" className="underline text-primary" onClick={() => setOpen(false)}>Refund Policy</Link>.
                </span>
              </label>
            </div>
            <Btn className="w-full" disabled={!f.name || !ageConsent || !termsConsent || reg.isPending} onClick={() => reg.mutate({ data: { name: f.name, role: f.role, email: f.email || undefined, telegramUsername: f.telegramUsername || undefined, businessName: f.businessName || undefined } })} data-testid="button-submit-account">Register</Btn>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
