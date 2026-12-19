import { useEffect, useState } from "react";
import { useGetSystemSettings, getGetSystemSettingsQueryKey } from "@workspace/api-client-react";
import { Shield, FileText, RefreshCw, Cookie, Trash2, Building2, CheckCircle2, MailX } from "lucide-react";
import { PageHeader, Panel, Btn, Field, inputCls } from "@/components/kit";
import { openCookiePreferences } from "@/components/cookie-banner";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

type TabId = "privacy" | "terms" | "refund" | "cookies" | "deletion" | "compliance";

const TABS: Array<{ id: TabId; label: string; icon: typeof Shield }> = [
  { id: "privacy", label: "Privacy Policy", icon: Shield },
  { id: "terms", label: "Terms of Service", icon: FileText },
  { id: "refund", label: "Refund Policy", icon: RefreshCw },
  { id: "cookies", label: "Cookie Policy", icon: Cookie },
  { id: "deletion", label: "Data Deletion & Unsubscribe", icon: Trash2 },
  { id: "compliance", label: "Business & Compliance", icon: Building2 },
];

export default function Legal() {
  const { toast } = useToast();
  const settings = useGetSystemSettings({ query: { queryKey: getGetSystemSettingsQueryKey() } });
  const [tab, setTab] = useState<TabId>("privacy");

  const [delName, setDelName] = useState("");
  const [delContact, setDelContact] = useState("");
  const [delReason, setDelReason] = useState("");
  const [delConfirm, setDelConfirm] = useState(false);
  const [delRef, setDelRef] = useState<string | null>(null);
  const [delBusy, setDelBusy] = useState(false);

  const [unsubContact, setUnsubContact] = useState("");
  const [unsubDone, setUnsubDone] = useState<string | null>(null);
  const [unsubBusy, setUnsubBusy] = useState(false);

  useEffect(() => {
    const syncHash = () => {
      const hash = window.location.hash.replace("#", "").toLowerCase();
      if (hash === "unsubscribe") {
        setTab("deletion");
      } else if (TABS.some((t) => t.id === hash)) {
        setTab(hash as TabId);
      }
    };
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  const selectTab = (id: TabId) => {
    setTab(id);
    window.history.replaceState(null, "", `#${id}`);
  };

  const submitDeletion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!delName.trim() || !delContact.trim() || !delConfirm) return;
    setDelBusy(true);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/privacy/deletion-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: delName, contact: delContact, reason: delReason }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Request failed");
      setDelRef(body.referenceId);
      setDelName("");
      setDelContact("");
      setDelReason("");
      setDelConfirm(false);
      toast({ title: "Data deletion request logged", description: `Reference: ${body.referenceId}` });
    } catch (err) {
      toast({ title: "Could not submit request", description: err instanceof Error ? err.message : "Try again", variant: "destructive" });
    } finally {
      setDelBusy(false);
    }
  };

  const submitUnsubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unsubContact.trim()) return;
    setUnsubBusy(true);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/privacy/unsubscribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contact: unsubContact }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Unsubscribe failed");
      setUnsubDone(body.message);
      setUnsubContact("");
      toast({ title: "Unsubscribed from promotional alerts" });
    } catch (err) {
      toast({ title: "Unsubscribe failed", description: err instanceof Error ? err.message : "Try again", variant: "destructive" });
    } finally {
      setUnsubBusy(false);
    }
  };

  const storeName = settings.data?.storeName ?? "Pak Digital Shop";
  const supportBot = settings.data?.supportBotUsername ?? "@PakDigitalSupportBot";

  return (
    <div>
      <PageHeader kicker="Legal, Privacy & Trust" title="Policies, compliance & data rights">
        <Btn variant="outline" onClick={openCookiePreferences} data-testid="button-open-cookie-prefs">
          <Cookie className="h-4 w-4" /> Cookie Preferences
        </Btn>
      </PageHeader>

      <div
        role="tablist"
        aria-label="Legal and compliance sections"
        className="flex flex-wrap gap-2 mb-5"
      >
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => selectTab(t.id)}
              data-testid={`tab-legal-${t.id}`}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg border px-3.5 h-9 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card text-foreground hover:bg-secondary",
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === "privacy" && (
        <Panel title="Privacy Policy">
          <div className="prose prose-sm max-w-none space-y-4 text-foreground">
            <p className="text-xs text-muted-foreground">Effective December 12, 2026 — Data Minimization &amp; User Rights</p>
            <p>
              <strong>{storeName}</strong> respects your privacy and follows strict data minimization. We collect only the minimum details needed to deliver digital goods, manage customer and reseller wallets, verify USDT deposits, and provide support.
            </p>
            <h3 className="font-display font-semibold text-base">1. What Data We Collect (and What We Do Not)</h3>
            <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
              <li><strong>Account basics:</strong> Display name, role (customer or reseller), and optional email or Telegram username.</li>
              <li><strong>Transaction records:</strong> Order history, wallet balance ledger, Binance UID reference numbers, or public BSC BEP20 transaction hashes submitted for deposit verification.</li>
              <li><strong>We do not collect:</strong> Government IDs, home addresses, phone numbers, credit card numbers, precise GPS location, or behavioral ad profiles.</li>
            </ul>
            <h3 className="font-display font-semibold text-base">2. Age Requirement (18+ / Children&apos;s Privacy)</h3>
            <p className="text-muted-foreground">
              This platform involves cryptocurrency wallet top-ups (USDT) and digital commerce. Users must be at least <strong>18 years old</strong> (or have verifiable parent/guardian consent where permitted by law). We do not knowingly collect personal data from children under 13 (or 16 in the EEA). If you believe a minor has submitted data, submit an immediate deletion request on the Data Deletion tab.
            </p>
            <h3 className="font-display font-semibold text-base">3. How We Use Your Data &amp; Retention</h3>
            <p className="text-muted-foreground">
              Data is used strictly to fulfill orders, verify deposits, prevent fraud, and send transactional order notifications. Promotional broadcasts are opt-out at any time via <code>/unsubscribe</code> in Telegram or the Unsubscribe form here. Financial audit logs are retained only as required for accounting and dispute resolution, and personal identifiers are erased upon a verified deletion request.
            </p>
            <h3 className="font-display font-semibold text-base">4. Your Rights</h3>
            <p className="text-muted-foreground">
              You have the right to access, correct, export, or request permanent deletion of your personal data, and to opt out of promotional messages at any time without penalty.
            </p>
          </div>
        </Panel>
      )}

      {tab === "terms" && (
        <Panel title="Terms of Service">
          <div className="prose prose-sm max-w-none space-y-4 text-foreground">
            <p className="text-xs text-muted-foreground">Effective December 12, 2026 — Storefront, Wallet &amp; Reseller API</p>
            <h3 className="font-display font-semibold text-base">1. Eligibility &amp; Account Responsibility</h3>
            <p className="text-muted-foreground">
              By registering a customer or reseller account on {storeName}, you confirm that you are at least 18 years old (or acting with parent/guardian consent) and agree to keep your credentials and Reseller API keys confidential.
            </p>
            <h3 className="font-display font-semibold text-base">2. Transparent Pricing &amp; Zero Hidden Fees</h3>
            <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
              <li>Minimum wallet deposit is <strong>${settings.data?.minDepositUsd ?? 5} USDT</strong>.</li>
              <li><strong>Binance Pay UID deposits:</strong> 0% platform fee, verified manually by our team.</li>
              <li><strong>USDT BEP20 deposits:</strong> 0% platform fee — the extra micro-decimal is used purely for automatic BscScan confirmation and your full main deposit amount is credited.</li>
              <li>All retail discounts and wholesale reseller prices are displayed upfront before checkout. No hidden surcharges are ever added.</li>
            </ul>
            <h3 className="font-display font-semibold text-base">3. Digital Delivery &amp; Pre-Bookings</h3>
            <p className="text-muted-foreground">
              In-stock automated items are assigned from the inventory pool upon wallet checkout. Manual-delivery items are fulfilled by our support team. Reseller pre-bookings reserve wholesale funds until stock is delivered or cancelled for a full wallet refund.
            </p>
            <h3 className="font-display font-semibold text-base">4. Reseller API Fair Use</h3>
            <p className="text-muted-foreground">
              Reseller accounts require admin approval. API keys must not be shared publicly or used for automated abuse. We reserve the right to revoke compromised keys to protect wallet balances.
            </p>
          </div>
        </Panel>
      )}

      {tab === "refund" && (
        <Panel title="Refund & Replacement Policy">
          <div className="prose prose-sm max-w-none space-y-4 text-foreground">
            <p className="text-xs text-muted-foreground">Clear, fair rules for digital credentials and wallet funds</p>
            <h3 className="font-display font-semibold text-base">1. Invalid or Non-Working Digital Credentials</h3>
            <p className="text-muted-foreground">
              If an auto-delivered or manually delivered voucher, license key, or subscription credential does not work as described, contact {supportBot} or open a support ticket within <strong>24 hours</strong> of delivery with your Order Code. Verified invalid items receive an immediate replacement or a 100% refund back to your {storeName} wallet.
            </p>
            <h3 className="font-display font-semibold text-base">2. Redeemed Digital Codes</h3>
            <p className="text-muted-foreground">
              Because digital keys and gift codes cannot be deactivated once redeemed, successfully delivered and working digital credentials cannot be refunded after redemption.
            </p>
            <h3 className="font-display font-semibold text-base">3. Pending Manual Orders &amp; Pre-Bookings</h3>
            <p className="text-muted-foreground">
              Any pending manual-delivery order or unfulfilled reseller pre-booking may be cancelled before delivery for a <strong>full 100% refund</strong> to your wallet balance.
            </p>
            <h3 className="font-display font-semibold text-base">4. Deposit Discrepancies</h3>
            <p className="text-muted-foreground">
              If a Binance UID or USDT BEP20 transfer is sent with an incorrect reference or fails automatic on-chain verification, open a ticket with your transaction ID/hash and our team will reconcile it within 24 hours.
            </p>
          </div>
        </Panel>
      )}

      {tab === "cookies" && (
        <Panel title="Cookie & Browser Storage Policy">
          <div className="space-y-4 text-sm text-foreground">
            <p className="text-muted-foreground">
              {storeName} keeps browser storage minimal and transparent. We do not embed third-party advertising pixels, cross-site trackers, or retargeting cookies.
            </p>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-secondary/70 text-foreground">
                  <tr>
                    <th className="p-3 font-semibold">Storage Key</th>
                    <th className="p-3 font-semibold">Category</th>
                    <th className="p-3 font-semibold">Purpose</th>
                    <th className="p-3 font-semibold">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-muted-foreground">
                  <tr>
                    <td className="p-3 num text-foreground">pds_cookie_consent</td>
                    <td className="p-3">Strictly Necessary</td>
                    <td className="p-3">Saves your cookie consent choices so the banner does not reappear.</td>
                    <td className="p-3">Until cleared</td>
                  </tr>
                  <tr>
                    <td className="p-3 num text-foreground">Session / API cache</td>
                    <td className="p-3">Strictly Necessary</td>
                    <td className="p-3">In-memory React Query cache for fast navigation; cleared when tab closes.</td>
                    <td className="p-3">Session only</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div>
              <Btn variant="outline" onClick={openCookiePreferences}>
                <Cookie className="h-4 w-4" /> Update Cookie Preferences
              </Btn>
            </div>
          </div>
        </Panel>
      )}

      {tab === "deletion" && (
        <div className="grid lg:grid-cols-2 gap-4">
          <Panel title="Request Personal Data Deletion">
            {delRef ? (
              <div className="rounded-lg bg-primary/10 border border-primary/25 p-4 space-y-2" data-testid="box-deletion-confirmed">
                <div className="flex items-center gap-2 text-primary font-semibold text-sm">
                  <CheckCircle2 className="h-4 w-4" /> Deletion Request Recorded
                </div>
                <p className="text-xs text-foreground">
                  Reference ID: <span className="num font-bold">{delRef}</span>. Our privacy team will verify ownership and erase your personal data within 30 days.
                </p>
                <Btn variant="outline" className="h-8 text-xs" onClick={() => setDelRef(null)}>Submit another request</Btn>
              </div>
            ) : (
              <form className="space-y-3" onSubmit={submitDeletion}>
                <Field label="Full name">
                  <input required className={inputCls} value={delName} onChange={(e) => setDelName(e.target.value)} placeholder="Your registered name" data-testid="input-delete-name" />
                </Field>
                <Field label="Registered email or @Telegram username">
                  <input required className={inputCls} value={delContact} onChange={(e) => setDelContact(e.target.value)} placeholder="name@example.com or @username" data-testid="input-delete-contact" />
                </Field>
                <Field label="Reason (optional)">
                  <textarea rows={3} className={inputCls + " h-auto py-2"} value={delReason} onChange={(e) => setDelReason(e.target.value)} placeholder="Optional details for our privacy officer" data-testid="input-delete-reason" />
                </Field>
                <label className="flex items-start gap-2.5 text-xs text-muted-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={delConfirm}
                    onChange={(e) => setDelConfirm(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-primary"
                    data-testid="checkbox-delete-confirm"
                  />
                  <span>I understand that erasing my personal account data is permanent and any remaining wallet balance should be used or resolved before closure.</span>
                </label>
                <Btn type="submit" variant="danger" className="w-full" disabled={!delName || !delContact || !delConfirm || delBusy} data-testid="button-submit-deletion">
                  <Trash2 className="h-4 w-4" /> {delBusy ? "Submitting..." : "Submit Data Deletion Request"}
                </Btn>
              </form>
            )}
          </Panel>

          <Panel title="Unsubscribe from Emails & Broadcasts">
            <div id="unsubscribe" className="space-y-3">
              {unsubDone ? (
                <div className="rounded-lg bg-primary/10 border border-primary/25 p-4 space-y-2" data-testid="box-unsub-confirmed">
                  <div className="flex items-center gap-2 text-primary font-semibold text-sm">
                    <CheckCircle2 className="h-4 w-4" /> Unsubscribed
                  </div>
                  <p className="text-xs text-foreground">{unsubDone}</p>
                  <Btn variant="outline" className="h-8 text-xs" onClick={() => setUnsubDone(null)}>Unsubscribe another contact</Btn>
                </div>
              ) : (
                <form className="space-y-3" onSubmit={submitUnsubscribe}>
                  <p className="text-xs text-muted-foreground">
                    Enter your email address or Telegram username below to opt out of promotional broadcasts and new-product notifications. You can also send <code>/unsubscribe</code> anytime in {settings.data?.telegramBotUsername ?? "@StockZoroBot"}.
                  </p>
                  <Field label="Email address or @Telegram username">
                    <input required className={inputCls} value={unsubContact} onChange={(e) => setUnsubContact(e.target.value)} placeholder="name@example.com or @username" data-testid="input-unsub-contact" />
                  </Field>
                  <Btn type="submit" variant="outline" className="w-full" disabled={!unsubContact || unsubBusy} data-testid="button-submit-unsub">
                    <MailX className="h-4 w-4" /> {unsubBusy ? "Processing..." : "Unsubscribe from Promotional Messages"}
                  </Btn>
                </form>
              )}
            </div>
          </Panel>
        </div>
      )}

      {tab === "compliance" && (
        <div className="grid lg:grid-cols-2 gap-4">
          <Panel title="Business & Contact Details">
            <dl className="text-sm space-y-2.5">
              <div className="flex justify-between gap-4 border-b border-border pb-2">
                <dt className="text-muted-foreground">Business Name</dt>
                <dd className="font-semibold text-right">{storeName}</dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-border pb-2">
                <dt className="text-muted-foreground">Operating Location</dt>
                <dd className="font-semibold text-right">Lahore, Punjab, Pakistan</dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-border pb-2">
                <dt className="text-muted-foreground">Customer Support</dt>
                <dd className="num text-right">support@pakdigitalshop.pk · {supportBot}</dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-border pb-2">
                <dt className="text-muted-foreground">Privacy &amp; Data Officer</dt>
                <dd className="num text-right">privacy@pakdigitalshop.pk</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Support Response Target</dt>
                <dd className="font-semibold text-right">Within 24 hours</dd>
              </div>
            </dl>
          </Panel>

          <Panel title="SDK Audit, Licenses & Accessibility">
            <div className="space-y-3 text-xs text-muted-foreground leading-relaxed">
              <div>
                <div className="font-semibold text-foreground text-sm">Third-Party SDK Audit</div>
                <p className="mt-0.5">
                  Zero advertising networks, zero social tracking pixels, and zero third-party session recorders. External network calls are limited strictly to the optional Telegram Bot API (when configured) and public BSC Mainnet RPC (<code>bsc-dataseed.binance.org</code>) for on-chain USDT BEP20 receipt verification.
                </p>
              </div>
              <div>
                <div className="font-semibold text-foreground text-sm">Font &amp; Asset Licenses</div>
                <ul className="list-disc pl-4 mt-0.5 space-y-0.5">
                  <li><strong>Geist, Geist Mono, Instrument Serif</strong> — Licensed under SIL Open Font License 1.1 (free for commercial use).</li>
                  <li><strong>Lucide Icons</strong> — Licensed under ISC License.</li>
                  <li><strong>Brand Mark &amp; Graphics</strong> — Original CSS/SVG artwork; zero unlicensed stock images.</li>
                </ul>
              </div>
              <div>
                <div className="font-semibold text-foreground text-sm">Fair UX &amp; Accessibility</div>
                <p className="mt-0.5">
                  No fake reviews, no dark patterns, no hidden fees, and no unsupported guarantees. Includes skip-to-content keyboard navigation, visible focus rings, ARIA labels for icon buttons, and WCAG AA color contrast ratios.
                </p>
              </div>
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
