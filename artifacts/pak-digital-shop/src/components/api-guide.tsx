import { useState } from "react";
import { Copy, Check, BookOpen } from "lucide-react";
import { Panel, Seg } from "@/components/kit";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

type Lang = "curl" | "js" | "py";

function useCopy() {
  const { toast } = useToast();
  const [done, setDone] = useState<string | null>(null);
  return {
    done,
    copy: (id: string, text: string) => {
      navigator.clipboard.writeText(text);
      setDone(id);
      setTimeout(() => setDone(null), 1400);
      toast({ title: "Copied to clipboard" });
    },
  };
}

function Code({ id, code, label, c }: { id: string; code: string; label: string; c: ReturnType<typeof useCopy> }) {
  return (
    <div className="relative rounded-lg border border-border bg-background">
      <div className="flex items-center justify-between px-3 h-8 border-b border-border text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">
        <span>{label}</span>
        <button type="button" aria-label={`Copy ${label}`} onClick={() => c.copy(id, code)} data-testid={`button-copy-${id}`} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:text-foreground hover:bg-secondary transition">
          {c.done === id ? <Check className="h-3.5 w-3.5 text-primary" /> : <Copy className="h-3.5 w-3.5" />}{c.done === id ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="num text-[11.5px] leading-relaxed p-3 overflow-x-auto text-foreground/90 whitespace-pre">{code}</pre>
    </div>
  );
}

export function ApiGuide() {
  const c = useCopy();
  const [lang, setLang] = useState<Lang>("curl");
  const base = (typeof window !== "undefined" ? window.location.origin : "") + "/api/v1/reseller";
  const K = "pds_live_YOUR_KEY";

  const ex = {
    products: {
      curl: `curl -s ${base}/products \\\n  -H "X-API-Key: ${K}"`,
      js: `const res = await fetch("${base}/products", {\n  headers: { "X-API-Key": "${K}" },\n});\nconst products = await res.json();`,
      py: `import requests\n\nr = requests.get("${base}/products",\n    headers={"X-API-Key": "${K}"})\nproducts = r.json()`,
      resp: `[\n  {\n    "id": 4,\n    "name": "Netflix Premium 1 Month",\n    "wholesalePriceUsd": 3.85,\n    "retailPriceUsd": 5.40,\n    "deliveryType": "auto",\n    "availableStock": 37\n  }\n]`,
    },
    balance: {
      curl: `curl -s ${base}/balance \\\n  -H "X-API-Key: ${K}"`,
      js: `const res = await fetch("${base}/balance", {\n  headers: { "X-API-Key": "${K}" },\n});\nconst { walletBalanceUsd } = await res.json();`,
      py: `r = requests.get("${base}/balance",\n    headers={"X-API-Key": "${K}"})\nprint(r.json()["walletBalanceUsd"])`,
      resp: `{\n  "resellerId": 12,\n  "businessName": "Lahore Digital Hub",\n  "walletBalanceUsd": 284.17,\n  "totalSpentUsd": 1963.42,\n  "currency": "USDT"\n}`,
    },
    orders: {
      curl: `curl -s -X POST ${base}/orders \\\n  -H "X-API-Key: ${K}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"productId": 4, "quantity": 2}'`,
      js: `const res = await fetch("${base}/orders", {\n  method: "POST",\n  headers: {\n    "X-API-Key": "${K}",\n    "Content-Type": "application/json",\n  },\n  body: JSON.stringify({ productId: 4, quantity: 2 }),\n});\nconst order = await res.json();`,
      py: `r = requests.post("${base}/orders",\n    headers={"X-API-Key": "${K}"},\n    json={"productId": 4, "quantity": 2})\norder = r.json()`,
      resp: `{\n  "orderCode": "PDS-7K2Q9M",\n  "status": "delivered",\n  "productName": "Netflix Premium 1 Month",\n  "quantity": 2,\n  "totalChargedUsd": 7.70,\n  "remainingBalanceUsd": 276.47,\n  "credentials": [\n    "acct1@mail.com:Xr8!pq21",\n    "acct2@mail.com:Lm4#tz90"\n  ]\n}`,
    },
  };

  const webhook = `POST https://your-site.com/webhooks/pds\nContent-Type: application/json\nX-PDS-Event: product.created\n\n{\n  "event": "product.created",\n  "timestamp": "2026-12-12T09:41:07.000Z",\n  "product": {\n    "id": 19,\n    "categoryId": 1,\n    "categoryName": "Streaming",\n    "name": "Spotify Family 3 Months",\n    "description": "Instant auto-delivery subscription",\n    "customEmojiId": "5368324170671202286",\n    "wholesalePriceUsd": 6.20,\n    "retailPriceUsd": 8.75,\n    "discountPercent": 0,\n    "deliveryType": "auto",\n    "allowPrebooking": true\n  }\n}`;

  const steps = [
    ["Register", "Apply as a reseller with your business name."],
    ["Approval", "An admin reviews and activates the account."],
    ["Fund wallet", "Top up USDT via BEP20 or Binance UID."],
    ["Generate key", "Create an API key, optionally with a webhook URL."],
    ["Call the API", "Send every request with the X-API-Key header."],
  ];

  const blocks = [
    { id: "products", m: "GET", path: "/products", t: "Fetch wholesale catalog", d: "Returns id, name, wholesalePriceUsd, retailPriceUsd, deliveryType and availableStock for every active product." },
    { id: "balance", m: "GET", path: "/balance", t: "Check wallet balance", d: "Live USDT balance and lifetime spend for the key owner." },
    { id: "orders", m: "POST", path: "/orders", t: "Place a wholesale order", d: "Charges your wallet instantly. Auto-delivery items return credentials in the same response." },
  ] as const;

  const codes = [
    ["200 / 201", "Success", "Request processed. Orders return 201 with credentials."],
    ["400", "Insufficient balance / bad input", "Wallet too low, missing productId, or invalid quantity."],
    ["401", "Invalid or revoked key", "X-API-Key header missing, wrong, or revoked."],
    ["403", "Inactive reseller", "Account pending, suspended, or rejected."],
    ["404", "Product not found", "productId does not exist or is inactive."],
  ];

  return (
    <Panel className="mb-6" title={<span className="flex items-center gap-2"><BookOpen className="h-4 w-4 text-accent" />Reseller API access & integration guide</span>}
      action={<Seg testId="seg-api-lang" value={lang} onChange={(v) => setLang(v as Lang)} options={[{ value: "curl", label: "cURL" }, { value: "js", label: "JavaScript" }, { value: "py", label: "Python" }]} />}>
      <div className="space-y-6" data-testid="section-api-guide">
        <ol className="grid sm:grid-cols-2 lg:grid-cols-5 gap-px rounded-lg overflow-hidden border border-border bg-border">
          {steps.map(([t, d], i) => (
            <li key={t} className="bg-card p-3">
              <div className="num text-[11px] text-accent">{String(i + 1).padStart(2, "0")}</div>
              <div className="text-sm font-semibold mt-1">{t}</div>
              <div className="text-xs text-muted-foreground mt-0.5 leading-snug">{d}</div>
            </li>
          ))}
        </ol>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-border bg-background px-3 py-2.5">
          <span className="text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground shrink-0">Base URL</span>
          <code className="num text-sm text-foreground flex-1 break-all" data-testid="text-api-base-url">{base}</code>
          <button type="button" onClick={() => c.copy("base", base)} data-testid="button-copy-base-url" className="inline-flex items-center gap-1.5 rounded-md border border-input px-2.5 h-7 text-xs font-medium hover:bg-secondary">
            {c.done === "base" ? <Check className="h-3.5 w-3.5 text-primary" /> : <Copy className="h-3.5 w-3.5" />}Copy
          </button>
        </div>

        {blocks.map((b) => (
          <div key={b.id} className="grid lg:grid-cols-[260px_1fr] gap-4 pt-5 border-t border-border">
            <div>
              <div className="flex items-center gap-2">
                <span className={cn("num text-[10.5px] font-semibold px-1.5 py-0.5 rounded border", b.m === "GET" ? "text-primary border-primary/30 bg-primary/10" : "text-accent border-accent/30 bg-accent/10")}>{b.m}</span>
                <code className="num text-xs">/api/v1/reseller{b.path}</code>
              </div>
              <div className="font-display font-semibold mt-2">{b.t}</div>
              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{b.d}</p>
            </div>
            <div className="grid xl:grid-cols-2 gap-3 min-w-0">
              <Code id={`${b.id}-${lang}`} label={lang === "curl" ? "Request · cURL" : lang === "js" ? "Request · fetch" : "Request · requests"} code={ex[b.id][lang]} c={c} />
              <Code id={`${b.id}-resp`} label="Response" code={ex[b.id].resp} c={c} />
            </div>
          </div>
        ))}

        <div className="grid lg:grid-cols-[260px_1fr] gap-4 pt-5 border-t border-border">
          <div>
            <div className="flex items-center gap-2">
              <span className="num text-[10.5px] font-semibold px-1.5 py-0.5 rounded border text-foreground border-input bg-secondary">WEBHOOK</span>
              <code className="num text-xs">product.created</code>
            </div>
            <div className="font-display font-semibold mt-2">New-product push</div>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">Whenever the admin publishes a product, we POST this payload to the webhookUrl saved on your API key, with header <code className="num text-foreground">X-PDS-Event</code>. Respond with any 2xx.</p>
          </div>
          <Code id="webhook" label="Payload delivered to your server" code={webhook} c={c} />
        </div>

        <div className="pt-5 border-t border-border">
          <div className="font-display font-semibold mb-3">Responses & error codes</div>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-[11px] uppercase tracking-[0.1em] text-muted-foreground bg-background/40 border-b border-border"><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2 font-medium">Meaning</th><th className="px-3 py-2 font-medium">When</th></tr></thead>
              <tbody className="divide-y divide-border">
                {codes.map(([s, m, w]) => (
                  <tr key={s}>
                    <td className={cn("px-3 py-2 num font-semibold whitespace-nowrap", s.startsWith("2") ? "text-primary" : s === "400" ? "text-accent" : "text-destructive")}>{s}</td>
                    <td className="px-3 py-2">{m}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{w}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Panel>
  );
}
