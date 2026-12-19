import { useEffect, useState } from "react";
import { Link } from "wouter";
import { ShieldCheck, SlidersHorizontal, X } from "lucide-react";
import { Btn } from "@/components/kit";

const STORAGE_KEY = "pds_cookie_consent";
const OPEN_EVENT = "pds:open-cookie-prefs";

export interface CookieConsent {
  essential: true;
  preferences: boolean;
  analytics: boolean;
  updatedAt: string;
}

export function openCookiePreferences() {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT));
}

export function CookieBanner() {
  const [visible, setVisible] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const [preferences, setPreferences] = useState(false);
  const [analytics, setAnalytics] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) {
        setVisible(true);
      } else {
        const parsed = JSON.parse(saved) as CookieConsent;
        setPreferences(Boolean(parsed.preferences));
        setAnalytics(Boolean(parsed.analytics));
      }
    } catch {
      setVisible(true);
    }

    const onOpen = () => {
      setVisible(true);
      setCustomizing(true);
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  const saveConsent = (prefs: boolean, an: boolean) => {
    const payload: CookieConsent = {
      essential: true,
      preferences: prefs,
      analytics: an,
      updatedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota issues
    }
    setPreferences(prefs);
    setAnalytics(an);
    setVisible(false);
    setCustomizing(false);
  };

  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label="Cookie consent preferences"
      data-testid="banner-cookie-consent"
      className="fixed bottom-3 right-3 left-3 sm:left-auto z-50 sm:w-[340px] rounded-xl border border-popover-border bg-popover/95 backdrop-blur text-popover-foreground shadow-[0_24px_60px_-20px_hsl(0_0%_0%/0.9)] p-3 pop"
    >
      <div className="flex items-start gap-3">
        <div className="h-7 w-7 shrink-0 rounded-md bg-primary/10 text-primary grid place-items-center" aria-hidden="true">
          <ShieldCheck className="h-4 w-4" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display font-semibold text-[13px]">Cookie &amp; Privacy Preferences</h2>
            <button
              type="button"
              onClick={() => saveConsent(false, false)}
              aria-label="Dismiss and use essential cookies only"
              className="rounded-md p-1 text-muted-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
            Pak Digital Shop uses strictly necessary browser storage to keep your session and selections working. We do not load third-party ad trackers. Review our{" "}
            <Link href="/legal#cookies" className="underline text-foreground font-medium hover:opacity-80">
              Cookie Policy
            </Link>{" "}
            and{" "}
            <Link href="/legal#privacy" className="underline text-foreground font-medium hover:opacity-80">
              Privacy Policy
            </Link>
            .
          </p>

          {customizing && (
            <div className="mt-2 space-y-2 rounded-lg bg-secondary/70 p-2.5 text-[11px] max-h-48 overflow-y-auto">
              <label className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold text-foreground">Strictly Necessary Storage</div>
                  <div className="text-muted-foreground">Required for core navigation, security, and saving your cookie choice. Always active.</div>
                </div>
                <input type="checkbox" checked disabled aria-label="Strictly necessary storage (always enabled)" className="mt-1 h-4 w-4 accent-primary" />
              </label>
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="font-semibold text-foreground">Interface Preferences</div>
                  <div className="text-muted-foreground">Remembers your selected workspace filters and display preferences.</div>
                </div>
                <input
                  type="checkbox"
                  checked={preferences}
                  onChange={(e) => setPreferences(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-primary"
                />
              </label>
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="font-semibold text-foreground">First-Party Diagnostics</div>
                  <div className="text-muted-foreground">Helps us monitor page reliability without sharing data with third parties.</div>
                </div>
                <input
                  type="checkbox"
                  checked={analytics}
                  onChange={(e) => setAnalytics(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-primary"
                />
              </label>
            </div>
          )}

          <div className="mt-2.5 grid grid-cols-2 gap-1.5 [&>button]:h-7 [&>button]:text-xs [&>button]:px-2">
            <Btn
              type="button"
              variant="outline"
              onClick={() => saveConsent(false, false)}
              data-testid="button-cookie-essential"
            >
              Essential only
            </Btn>
            <Btn
              type="button"
              variant="outline"
              onClick={() => saveConsent(true, true)}
              data-testid="button-cookie-accept"
            >
              Accept all
            </Btn>
            {customizing ? (
              <Btn
                type="button"
                variant="gold"
                className="col-span-2"
                onClick={() => saveConsent(preferences, analytics)}
                data-testid="button-cookie-save-custom"
              >
                Save choices
              </Btn>
            ) : (
              <Btn
                type="button"
                variant="ghost"
                className="col-span-2"
                onClick={() => setCustomizing(true)}
                data-testid="button-cookie-customize"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Customize
              </Btn>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
