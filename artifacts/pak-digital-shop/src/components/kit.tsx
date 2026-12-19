import { type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Inbox, RotateCw } from "lucide-react";
import { cn } from "@/lib/utils";

export const usd = (n: number | undefined | null) =>
  "$" + (n ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtDate = (s?: string | null) =>
  s ? new Date(s).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

export function useRefreshAll() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}

export function PageHeader({ kicker, title, children }: { kicker: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6 pb-5 border-b border-border rise">
      <div>
        <div className="inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-muted-foreground font-medium"><span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />{kicker}</div>
        <h1 className="font-display text-2xl md:text-[32px] font-semibold mt-2 leading-tight">{title}</h1>
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function Panel({ title, action, children, className, pad = true }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cn("rounded-xl border border-card-border bg-card hairline shadow-[0_24px_48px_-32px_hsl(0_0%_0%/0.8)] rise", className)}>
      {title && (
        <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border">
          <h2 className="font-display font-semibold text-sm tracking-tight">{title}</h2>
          {action}
        </header>
      )}
      <div className={pad ? "p-4" : ""}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, sub, tone = "default", testId }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "default" | "green" | "gold" | "ink"; testId?: string }) {
  const tones = {
    default: "bg-card border-card-border",
    green: "bg-card border-primary/40 [&>div:nth-child(2)]:text-primary hairline",
    gold: "bg-card border-card-border border-l-[3px] border-l-accent",
    ink: "bg-sidebar text-sidebar-accent-foreground border-sidebar crescent-bg",
  };
  return (
    <div className={cn("rounded-xl border p-4 rise transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-foreground/20", tones[tone])}>
      <div className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground font-medium">{label}</div>
      <div className="num text-[26px] font-medium mt-2 tracking-tight" data-testid={testId}>{value}</div>
      {sub && <div className="text-xs mt-1 opacity-70">{sub}</div>}
    </div>
  );
}

const pill: Record<string, string> = {
  active: "bg-primary/10 text-primary border-primary/25",
  delivered: "bg-primary/10 text-primary border-primary/25",
  verified: "bg-primary/10 text-primary border-primary/25",
  fulfilled: "bg-primary/10 text-primary border-primary/25",
  available: "bg-primary/10 text-primary border-primary/25",
  answered: "bg-primary/10 text-primary border-primary/25",
  pending: "bg-accent/10 text-accent border-accent/25",
  reserved: "bg-accent/10 text-accent border-accent/25",
  open: "bg-accent/10 text-accent border-accent/25",
  assigned: "bg-secondary text-secondary-foreground border-border",
  refunded: "bg-secondary text-secondary-foreground border-border",
  closed: "bg-secondary text-secondary-foreground border-border",
  cancelled: "bg-destructive/10 text-destructive border-destructive/25",
  rejected: "bg-destructive/10 text-destructive border-destructive/25",
  suspended: "bg-destructive/10 text-destructive border-destructive/25",
  revoked: "bg-destructive/10 text-destructive border-destructive/25",
};
export function Pill({ value, testId }: { value: string; testId?: string }) {
  return (
    <span data-testid={testId} className={cn("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium capitalize before:h-1.5 before:w-1.5 before:rounded-full before:bg-current before:opacity-80", pill[value] ?? "bg-secondary border-border")}>
      {value.replace(/_/g, " ")}
    </span>
  );
}

export function Tag({ children }: { children: ReactNode }) {
  return <span className="inline-flex rounded border border-border bg-secondary px-1.5 py-0.5 text-[10.5px] font-medium uppercase tracking-wider text-secondary-foreground num">{children}</span>;
}

export function Rows({ n = 5 }: { n?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="h-9 rounded-md bg-muted animate-pulse" style={{ animationDelay: `${i * 80}ms` }} />
      ))}
    </div>
  );
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-10 px-4">
      <div className="h-12 w-12 rounded-xl border border-dashed border-input bg-secondary/60 grid place-items-center mb-3"><Inbox className="h-5 w-5 text-muted-foreground" /></div>
      <div className="font-display font-semibold">{title}</div>
      {hint && <div className="text-sm text-muted-foreground mt-1 max-w-xs">{hint}</div>}
    </div>
  );
}

export function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center py-8 text-center">
      <AlertTriangle className="h-6 w-6 text-destructive mb-2" />
      <div className="font-semibold">Could not load this data.</div>
      <button onClick={onRetry} data-testid="button-retry" className="mt-3 inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-secondary">
        <RotateCw className="h-3.5 w-3.5" /> Retry
      </button>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-foreground/80">{label}</span>
      <div className="mt-1.5">{children}</div>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

export const inputCls =
  "w-full h-9 rounded-md border border-input bg-card px-3 text-sm bg-background/60 outline-none placeholder:text-muted-foreground/70 hover:border-foreground/25 focus:ring-[3px] focus:ring-ring/20 focus:border-ring transition";
export const selectCls = inputCls + " pr-8";

export function Btn({ children, variant = "primary", className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "gold" | "ghost" | "danger" | "outline" }) {
  const v = {
    primary: "bg-primary text-primary-foreground shadow-[inset_0_1px_0_hsl(0_0%_100%/0.2)] hover:brightness-110",
    gold: "bg-accent text-accent-foreground shadow-[inset_0_1px_0_hsl(0_0%_100%/0.25)] hover:brightness-110",
    ghost: "hover:bg-secondary",
    outline: "border border-input bg-card hover:bg-secondary hover:border-foreground/25",
    danger: "bg-destructive text-destructive-foreground hover:brightness-110",
  };
  return (
    <button {...p} className={cn("inline-flex items-center justify-center gap-1.5 h-9 rounded-md px-3.5 text-sm font-medium transition-all duration-150 active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none", v[variant], className)}>
      {children}
    </button>
  );
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-[0.1em] text-muted-foreground bg-background/40 border-b border-border">
            {head.map((h) => <th key={h} className="px-3 py-2.5 font-medium whitespace-nowrap">{h}</th>)}
          </tr>
        </thead>
        <tbody className="[&>tr]:border-b [&>tr]:border-border/60 [&>tr]:transition-colors [&>tr:hover]:bg-foreground/[0.025] [&>tr:last-child]:border-0 [&_td]:px-3 [&_td]:py-2.5 [&_td]:align-middle">{children}</tbody>
      </table>
    </div>
  );
}

export function Seg<T extends string>({ value, onChange, options, testId }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; testId?: string }) {
  return (
    <div className="inline-flex rounded-lg border border-border bg-secondary p-0.5" data-testid={testId}>
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)} data-testid={`${testId}-${o.value}`}
          className={cn("px-3 h-7 rounded-md text-xs font-medium transition", value === o.value ? "bg-card shadow-[inset_0_0_0_1px_hsl(var(--border))] text-foreground" : "text-muted-foreground hover:text-foreground")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
