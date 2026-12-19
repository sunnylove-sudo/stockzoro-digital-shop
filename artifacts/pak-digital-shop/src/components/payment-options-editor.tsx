import { useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2, Copy, Eye } from "lucide-react";
import { Field, inputCls } from "@/components/kit";
import { EmojiRichInput, type EmojiRichInputHandle } from "@/components/emoji-rich-input";
import { EmojiInsertBar } from "@/components/emoji-bar";
import { TelegramRichText } from "@/components/emoji-visual";
import { fetchTelegramEmojis, TG_EMOJIS_QUERY_KEY } from "@/pages/emojis";
import type { PaymentMethodOption } from "@/lib/theme-engine";

const PRESET_OPTIONS: Array<{ label: string; name: string; detailPlaceholder: string }> = [
  { label: "USDT (BEP20)", name: "USDT (BEP20)", detailPlaceholder: "0x..." },
  { label: "BUSD (BEP20)", name: "BUSD (BEP20)", detailPlaceholder: "0x..." },
  { label: "Bybit", name: "Bybit Pay", detailPlaceholder: "UID: 987654321" },
];

export function PaymentOptionsEditor({
  paymentInstructions,
  onChangeInstructions,
  paymentMethods,
  onChangeMethods,
  bep20Address,
  paymentWindowMinutes = 5,
  testIdPrefix = "payment-editor",
}: {
  paymentInstructions: string;
  onChangeInstructions: (next: string) => void;
  paymentMethods: PaymentMethodOption[];
  onChangeMethods: (next: PaymentMethodOption[]) => void;
  bep20Address?: string;
  paymentWindowMinutes?: number;
  testIdPrefix?: string;
}) {
  const instrRef = useRef<EmojiRichInputHandle>(null);
  const tgEmojis = useQuery({
    queryKey: TG_EMOJIS_QUERY_KEY,
    queryFn: fetchTelegramEmojis,
  });
  const emojis = tgEmojis.data ?? [];

  const addOption = (name = "", detail = "") => {
    onChangeMethods([
      ...paymentMethods,
      {
        id: `pm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name,
        detail,
      },
    ]);
  };

  const updateOption = (id: string, field: "name" | "detail", val: string) => {
    onChangeMethods(
      paymentMethods.map((m) => (m.id === id ? { ...m, [field]: val } : m)),
    );
  };

  const removeOption = (id: string) => {
    onChangeMethods(paymentMethods.filter((m) => m.id !== id));
  };

  const insertPlaceholder = (token: string) => {
    if (instrRef.current) {
      instrRef.current.insertToken(token, "cursor");
    } else {
      onChangeInstructions(
        paymentInstructions ? `${paymentInstructions}\n${token}` : token,
      );
    }
  };

  const addrDisplay = bep20Address?.trim() || "0xYourConfiguredBEP20Address";
  const methodsPreviewLines = paymentMethods
    .filter((m) => m.name.trim() || m.detail.trim())
    .map((m) =>
      m.name.trim() && m.detail.trim()
        ? `• ${m.name.trim()}: ${m.detail.trim()}`
        : `• ${m.name.trim() || m.detail.trim()}`,
    )
    .join("\n");

  const previewText = paymentInstructions
    .replace(/\{address\}/gi, addrDisplay)
    .replace(/\{amount\}/gi, "10.00421 USDT")
    .replace(/\{window\}/gi, `${paymentWindowMinutes} minutes`)
    .replace(/\{methods\}/gi, methodsPreviewLines || "• Binance Pay: UID");

  const hasAddressTag = /\{address\}/i.test(paymentInstructions);
  const hasMethodsTag = /\{methods\}/i.test(paymentInstructions);

  return (
    <div className="space-y-4" data-testid={testIdPrefix}>
      {/* Section 1: Editable Payment Options (Name + Detail) */}
      <div className="rounded-xl border border-border bg-background/60 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-semibold text-foreground">
              Payment Options (Binance, Bybit, USDT, BUSD, etc.)
            </div>
            <div className="text-xs text-muted-foreground">
              Write the option name on the left and its UID / wallet address / detail on the right.
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {PRESET_OPTIONS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() =>
                  addOption(
                    p.name,
                    p.label.includes("BEP20") && bep20Address?.trim()
                      ? bep20Address.trim()
                      : "",
                  )
                }
                className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-medium text-foreground hover:border-primary/50 hover:text-primary transition"
                data-testid={`${testIdPrefix}-preset-${p.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              >
                <Plus className="h-3 w-3" /> {p.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => addOption("", "")}
              className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-primary/20 transition"
              data-testid={`${testIdPrefix}-add-custom`}
            >
              <Plus className="h-3 w-3" /> Add Option
            </button>
          </div>
        </div>

        {paymentMethods.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
            No custom payment options yet. Click Binance, Bybit, USDT (BEP20), BUSD (BEP20), or Add Option above.
          </div>
        ) : (
          <div className="space-y-2">
            {paymentMethods.map((m, idx) => (
              <div
                key={m.id}
                className="grid sm:grid-cols-[0.9fr_1.4fr_auto] gap-2 items-center"
                data-testid={`${testIdPrefix}-option-${idx}`}
              >
                <input
                  className={inputCls + " h-9 text-xs font-medium"}
                  placeholder="Option Name (e.g. Binance Pay, Bybit)"
                  value={m.name}
                  onChange={(e) => updateOption(m.id, "name", e.target.value)}
                />
                <input
                  className={inputCls + " h-9 text-xs num"}
                  placeholder="Detail / UID / Address (e.g. UID: 123456789 or 0x...)"
                  value={m.detail}
                  onChange={(e) => updateOption(m.id, "detail", e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => removeOption(m.id)}
                  title="Remove payment option"
                  className="h-9 w-9 rounded-md border border-border bg-card text-muted-foreground hover:text-destructive hover:border-destructive/40 flex items-center justify-center transition"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section 2: Full Editable Payment Instructions with {address} & visual emojis */}
      <Field
        label="Full Payment Instructions (edit freely — place {address} anywhere)"
        hint="Click a tag below to drop your configured address or payment options right at your cursor inside the instructions."
      >
        <div className="flex flex-wrap items-center gap-1.5 mb-2">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertPlaceholder("Address: {address}")}
            className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-primary/20 transition"
            data-testid={`${testIdPrefix}-insert-address`}
          >
            <Copy className="h-3 w-3" /> + Insert Address Line
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertPlaceholder("{address}")}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-medium text-foreground hover:border-primary/50 transition"
          >
            + {"{address}"}
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertPlaceholder("{methods}")}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-medium text-foreground hover:border-primary/50 transition"
          >
            + {"{methods}"}
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertPlaceholder("{amount}")}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-medium text-foreground hover:border-primary/50 transition"
          >
            + {"{amount}"}
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => insertPlaceholder("{window}")}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-medium text-foreground hover:border-primary/50 transition"
          >
            + {"{window}"}
          </button>
        </div>

        <EmojiRichInput
          ref={instrRef}
          multiline
          minRows={5}
          value={paymentInstructions}
          onChange={onChangeInstructions}
          placeholder="Write your full payment instructions here. Click '+ Insert Address Line' wherever you want your wallet address to appear..."
          data-testid={`${testIdPrefix}-instructions`}
        />
        <EmojiInsertBar
          value={paymentInstructions}
          onChange={onChangeInstructions}
          richInputRef={instrRef}
          hidePreview
          testIdPrefix={`${testIdPrefix}-emoji-bar`}
        />
      </Field>

      {/* Section 3: Live Telegram Preview */}
      <div className="rounded-xl border border-primary/25 bg-card/80 p-3.5 space-y-2 text-xs">
        <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-primary font-semibold">
          <Eye className="h-3 w-3" /> Live Telegram Payment Message Preview
        </div>
        {!hasAddressTag && (
          <div className="text-foreground">
            Address: <code className="rounded bg-secondary px-1.5 py-0.5 text-[11px] num">{addrDisplay}</code>
          </div>
        )}
        {paymentInstructions.trim() && (
          <div className="text-foreground leading-relaxed whitespace-pre-wrap">
            <TelegramRichText text={previewText} emojis={emojis} />
          </div>
        )}
        {!hasMethodsTag && methodsPreviewLines && (
          <div className="pt-1.5 border-t border-border/60 space-y-0.5">
            <div className="font-semibold text-foreground">Payment Options:</div>
            <div className="text-muted-foreground whitespace-pre-wrap num">{methodsPreviewLines}</div>
          </div>
        )}
      </div>
    </div>
  );
}
