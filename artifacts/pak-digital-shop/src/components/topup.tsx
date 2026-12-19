import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useCreateDeposit, useGetSystemSettings, getGetSystemSettingsQueryKey, type WalletDeposit } from "@workspace/api-client-react";
import { Copy, Clock, CheckCircle2 } from "lucide-react";
import { Btn, Field, inputCls, usd, useRefreshAll } from "@/components/kit";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

export function TopUp({ accountId }: { accountId?: number }) {
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const settings = useGetSystemSettings({ query: { queryKey: getGetSystemSettingsQueryKey() } });
  const [method, setMethod] = useState<"binance_uid" | "usdt_bep20">("usdt_bep20");
  const [amount, setAmount] = useState("30");
  const [ref, setRef] = useState("");
  const [feeAgreed, setFeeAgreed] = useState(false);
  const [activeInvoice, setActiveInvoice] = useState<WalletDeposit | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const min = settings.data?.minDepositUsd ?? 5;
  const windowMins = settings.data?.paymentWindowMinutes ?? 5;
  const feePct = 0;
  const amt = Number(amount || 0);
  const fee = 0;

  useEffect(() => {
    if (!activeInvoice?.expiresAt || activeInvoice.status !== "pending") return;
    const tick = () => {
      const diff = Math.max(0, Math.floor((new Date(activeInvoice.expiresAt!).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [activeInvoice]);

  const dep = useCreateDeposit({
    mutation: {
      onSuccess: (d) => {
        refresh();
        setRef("");
        setFeeAgreed(false);
        if (d.method === "usdt_bep20" && d.status === "pending") {
          setActiveInvoice(d);
          toast({
            title: `Send exact ${d.exactAmount?.toFixed(2)} USDT within ${windowMins} min`,
            description: "24/7 BscScan watcher is monitoring your exact transfer.",
          });
        } else {
          setActiveInvoice(null);
          toast({
            title: d.status === "verified" ? "Deposit verified on-chain" : "Deposit submitted for verification",
            description: `${usd(d.netCredit)} will be credited`,
          });
        }
      },
    },
  });

  const target = method === "binance_uid" ? settings.data?.binanceUid : settings.data?.bep20Address;
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const ss = String(secondsLeft % 60).padStart(2, "0");

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {([
          ["usdt_bep20", "USDT BEP20", "0% fee · 24/7 BscScan auto"],
          ["binance_uid", "Binance UID", "0% fee · manual check"],
        ] as const).map(([v, l, s]) => (
          <button
            key={v}
            type="button"
            onClick={() => {
              setMethod(v);
              setActiveInvoice(null);
            }}
            data-testid={`button-method-${v}`}
            className={cn(
              "rounded-lg border p-3 text-left transition",
              method === v ? "border-primary bg-primary/8 ring-2 ring-primary/20" : "hover:bg-secondary",
            )}
          >
            <div className="text-sm font-semibold">{l}</div>
            <div className="text-[11px] text-muted-foreground">{s}</div>
          </button>
        ))}
      </div>

      {activeInvoice && activeInvoice.method === "usdt_bep20" && (
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 space-y-2.5" data-testid="card-bep20-invoice">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-primary flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4" /> Live BEP20 Auto-Match Invoice
            </span>
            <span className={cn("num text-xs font-bold flex items-center gap-1", secondsLeft === 0 ? "text-destructive" : "text-foreground")}>
              <Clock className="h-3.5 w-3.5" /> {secondsLeft === 0 ? "Expired" : `${mm}:${ss}`}
            </span>
          </div>
          <div className="rounded-lg bg-card border p-2.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Send EXACT USDT Amount</div>
              <div className="num text-lg font-bold text-primary" data-testid="text-exact-bep20-amount">
                {activeInvoice.exactAmount?.toFixed(2)} USDT
              </div>
            </div>
            <button
              type="button"
              aria-label="Copy exact USDT amount"
              onClick={() => {
                navigator.clipboard.writeText(activeInvoice.exactAmount?.toFixed(2) ?? "");
                toast({ title: "Exact amount copied" });
              }}
              className="rounded-md border px-2.5 py-1.5 text-xs font-semibold hover:bg-secondary flex items-center gap-1"
            >
              <Copy className="h-3.5 w-3.5" /> Copy
            </button>
          </div>
          <div className="text-[11px] text-muted-foreground leading-relaxed">
            Transfer this exact decimal amount to <span className="num text-foreground break-all">{target}</span> on <strong>BNB Smart Chain (BEP20)</strong> within {windowMins} minutes. BscScan auto-verification runs 24/7 and credits <strong>{usd(activeInvoice.netCredit)}</strong> automatically.
          </div>
          <Btn variant="outline" className="w-full h-8 text-xs" onClick={() => setActiveInvoice(null)}>
            Create another invoice
          </Btn>
        </div>
      )}

      {!activeInvoice && (
        <>
          <div className="rounded-lg bg-sidebar text-sidebar-foreground px-3 py-2 flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-[10px] uppercase tracking-widest opacity-80">Send USDT to</div>
              <div className="num text-xs truncate" data-testid="text-deposit-target">
                {target ?? "..."}
              </div>
            </div>
            <button
              type="button"
              aria-label="Copy payment address or UID"
              onClick={() => {
                navigator.clipboard.writeText(target ?? "");
                toast({ title: "Copied" });
              }}
              data-testid="button-copy-target"
              className="rounded p-1 hover:bg-sidebar-accent"
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className={method === "binance_uid" ? "grid grid-cols-2 gap-2" : "space-y-2"}>
            <Field label={`Amount (min $${min})`}>
              <input type="number" min={min} className={inputCls + " num"} value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="input-deposit-amount" />
            </Field>
            {method === "binance_uid" && (
              <Field label="Binance Order ID">
                <input className={inputCls + " num"} value={ref} onChange={(e) => setRef(e.target.value)} data-testid="input-deposit-ref" />
              </Field>
            )}
          </div>

          <div className="rounded-lg bg-secondary p-3 text-xs num space-y-1">
            <div className="flex justify-between"><span>Deposit amount</span><span>{usd(amt)}</span></div>
            <div className="flex justify-between"><span>Platform fee</span><span className="text-primary">0% (Free)</span></div>
            <div className="flex justify-between font-semibold text-sm border-t border-border pt-1">
              <span>Main amount credited</span>
              <span className="text-primary" data-testid="text-net-credit">{usd(amt)}</span>
            </div>
            {method === "usdt_bep20" && (
              <div className="text-[11px] font-sans text-muted-foreground pt-1">
                A tiny unique decimal (e.g. ${amt > 0 ? amt.toFixed(0) : "30"}.10035) is added only for instant 24/7 BscScan confirmation within {windowMins} min. Your full {usd(amt)} main amount is credited with 0% fee.
              </div>
            )}
          </div>

          {amt > 0 && amt < min && <div className="text-xs text-destructive">Minimum deposit is ${min} USDT.</div>}

          <label className="flex items-start gap-2 text-xs text-muted-foreground cursor-pointer">
            <input type="checkbox" checked={feeAgreed} onChange={(e) => setFeeAgreed(e.target.checked)} className="mt-0.5 h-4 w-4 accent-primary" data-testid="checkbox-deposit-consent" />
            <span>
              I confirm 0% platform fee and agree to the{" "}
              <Link href="/legal#refund" className="underline text-primary">Refund Policy</Link> and{" "}
              <Link href="/legal#terms" className="underline text-primary">Terms of Service</Link>.
            </span>
          </label>

          <Btn
            className="w-full"
            disabled={!accountId || amt < min || (method === "binance_uid" && ref.length < 4) || !feeAgreed || dep.isPending}
            onClick={() =>
              accountId &&
              dep.mutate({
                data: {
                  accountId,
                  method,
                  amount: amt,
                  referenceId: method === "binance_uid" ? ref : undefined,
                },
              })
            }
            data-testid="button-submit-deposit"
          >
            {dep.isPending
              ? "Processing..."
              : method === "usdt_bep20"
                ? `Generate ${windowMins}-Min BEP20 Invoice`
                : "Submit Binance UID Top-Up"}
          </Btn>
        </>
      )}
    </div>
  );
}
