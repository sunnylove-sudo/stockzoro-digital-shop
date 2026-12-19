import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Lock, ShieldCheck, Eye, EyeOff, ArrowRight } from "lucide-react";
import { Btn, inputCls } from "@/components/kit";
import { ADMIN_AUTH_QUERY_KEY, loginAdmin } from "@/lib/theme-engine";

export default function AdminLogin() {
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: () => loginAdmin(password),
    onSuccess: (data) => {
      setErrorMsg(null);
      qc.setQueryData(ADMIN_AUTH_QUERY_KEY, data);
      qc.invalidateQueries({ queryKey: ADMIN_AUTH_QUERY_KEY });
    },
    onError: (err: Error) => {
      setErrorMsg(err.message || "Incorrect password");
    },
  });

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim() || mut.isPending) return;
    mut.mutate();
  };

  return (
    <div className="min-h-[100dvh] bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-7 shadow-2xl space-y-6">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl border border-primary/40 bg-primary/10 flex items-center justify-center text-primary">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-[0.2em] text-primary font-semibold">
              Restricted Access
            </div>
            <h1 className="font-display text-xl font-bold text-foreground">
              Private Admin Vault
            </h1>
          </div>
        </div>

        <p className="text-xs text-muted-foreground leading-relaxed">
          This control portal is password-protected and hidden from the public storefront. Enter your Admin Password to unlock operations, Bot Menu Studio, Emoji Vault, and Settings.
        </p>

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground block">
              Admin Password
            </label>
            <div className="relative">
              <input
                type={show ? "text" : "password"}
                autoFocus
                autoComplete="current-password"
                className={inputCls + " pr-10"}
                placeholder="Enter admin password..."
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                data-testid="input-admin-password"
              />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                aria-label={show ? "Hide password" : "Show password"}
              >
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errorMsg && (
              <div className="text-xs text-destructive font-medium" data-testid="text-admin-login-error">
                {errorMsg}
              </div>
            )}
          </div>

          <Btn
            type="submit"
            className="w-full h-10"
            disabled={!password.trim() || mut.isPending}
            data-testid="button-admin-login"
          >
            <ShieldCheck className="h-4 w-4" />
            {mut.isPending ? "Verifying..." : "Unlock Admin Portal"}
            <ArrowRight className="h-4 w-4 ml-auto" />
          </Btn>
        </form>
      </div>
    </div>
  );
}
