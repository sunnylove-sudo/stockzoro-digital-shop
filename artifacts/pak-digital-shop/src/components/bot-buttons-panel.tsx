import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Save, Check, RotateCcw, Smile } from "lucide-react";
import { Panel, Btn, Field } from "@/components/kit";
import { EmojiRichInput, type EmojiRichInputHandle } from "@/components/emoji-rich-input";
import { EmojiInsertBar } from "@/components/emoji-bar";
import { TelegramRichText } from "@/components/emoji-visual";
import { fetchTelegramEmojis, TG_EMOJIS_QUERY_KEY } from "@/pages/emojis";
import {
  CUSTOMIZATION_QUERY_KEY,
  DEFAULT_BOT_BUTTON_LABELS,
  fetchStoreCustomization,
  saveStoreCustomization,
  type BotButtonLabelsConfig,
} from "@/lib/theme-engine";
import { useToast } from "@/hooks/use-toast";

type BtnKey = keyof BotButtonLabelsConfig;

const BUTTON_FIELDS: Array<{ key: BtnKey; label: string; hint: string }> = [
  { key: "search", label: "Search Button", hint: "Top search button in /start menu" },
  { key: "available", label: "Available Header Button", hint: "Shown above products with count e.g. (5)" },
  { key: "wallet", label: "Wallet & Deposit Button", hint: "Opens USDT BEP20 & Binance Pay wallet" },
  { key: "orders", label: "My Orders Button", hint: "Shows customer's recent orders" },
  { key: "profile", label: "My Profile Button", hint: "Shows customer profile & balance" },
  { key: "support", label: "Support Button", hint: "Opens support bot info" },
  { key: "buyNow", label: "Buy Now Button", hint: "Inside product detail screen (price appended)" },
  { key: "backToShop", label: "Back to Products Button", hint: "Returns user to main menu" },
];

export function BotButtonsPanel({
  storeName,
  welcomeMessage,
}: {
  storeName: string;
  welcomeMessage: string;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const q = useQuery({
    queryKey: CUSTOMIZATION_QUERY_KEY,
    queryFn: fetchStoreCustomization,
  });
  const tgEmojis = useQuery({
    queryKey: TG_EMOJIS_QUERY_KEY,
    queryFn: fetchTelegramEmojis,
  });

  const [btns, setBtns] = useState<BotButtonLabelsConfig>(DEFAULT_BOT_BUTTON_LABELS);
  const [initialized, setInitialized] = useState(false);
  const [activeEmojiField, setActiveEmojiField] = useState<BtnKey | null>(null);
  const [savedOk, setSavedOk] = useState(false);

  const refs: Record<BtnKey, React.RefObject<EmojiRichInputHandle | null>> = {
    search: useRef<EmojiRichInputHandle>(null),
    available: useRef<EmojiRichInputHandle>(null),
    wallet: useRef<EmojiRichInputHandle>(null),
    orders: useRef<EmojiRichInputHandle>(null),
    profile: useRef<EmojiRichInputHandle>(null),
    support: useRef<EmojiRichInputHandle>(null),
    buyNow: useRef<EmojiRichInputHandle>(null),
    backToShop: useRef<EmojiRichInputHandle>(null),
  };

  useEffect(() => {
    if (q.data?.botButtons && !initialized) {
      setBtns(q.data.botButtons);
      setInitialized(true);
    }
  }, [q.data?.botButtons, initialized]);

  const saveMut = useMutation({
    mutationFn: (botButtons: BotButtonLabelsConfig) =>
      saveStoreCustomization({ botButtons }),
    onSuccess: (data) => {
      qc.setQueryData(CUSTOMIZATION_QUERY_KEY, data);
      setSavedOk(true);
      setTimeout(() => setSavedOk(false), 1600);
      toast({ title: "Telegram bot button labels saved & live" });
    },
  });

  const emojis = tgEmojis.data ?? [];

  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-primary" />
          Telegram Bot /start Format & Editable Buttons
        </span>
      }
      action={
        <div className="flex items-center gap-2">
          <Btn
            type="button"
            variant="outline"
            className="h-8 px-2.5 text-xs"
            onClick={() => {
              setBtns(DEFAULT_BOT_BUTTON_LABELS);
              saveMut.mutate(DEFAULT_BOT_BUTTON_LABELS);
            }}
            disabled={saveMut.isPending}
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </Btn>
          <Btn
            type="button"
            className="h-8 px-3 text-xs"
            variant={savedOk ? "gold" : "primary"}
            onClick={() => saveMut.mutate(btns)}
            disabled={saveMut.isPending}
            data-testid="button-save-bot-buttons"
          >
            {savedOk ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
            {savedOk ? "Saved" : "Save Bot Buttons"}
          </Btn>
        </div>
      }
    >
      <div className="grid lg:grid-cols-[1.25fr_0.95fr] gap-4">
        <div className="grid sm:grid-cols-2 gap-3">
          {BUTTON_FIELDS.map(({ key, label, hint }) => (
            <div key={key} className={activeEmojiField === key ? "sm:col-span-2" : ""}>
              <Field label={label} hint={hint}>
                <div className="flex items-center gap-1.5">
                  <div className="flex-1 min-w-0">
                    <EmojiRichInput
                      ref={refs[key]}
                      value={btns[key]}
                      onChange={(v) => setBtns({ ...btns, [key]: v })}
                      data-testid={`input-bot-btn-${key}`}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveEmojiField(activeEmojiField === key ? null : key)}
                    title="Insert emoji into this button"
                    className={`h-[38px] px-2.5 rounded-md border text-xs flex items-center gap-1 transition shrink-0 ${
                      activeEmojiField === key
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border bg-card text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Smile className="h-3.5 w-3.5" />
                  </button>
                </div>
                {activeEmojiField === key && (
                  <EmojiInsertBar
                    value={btns[key]}
                    onChange={(v) => setBtns({ ...btns, [key]: v })}
                    richInputRef={refs[key]}
                    hidePreview
                    testIdPrefix={`emoji-bar-btn-${key}`}
                  />
                )}
              </Field>
            </div>
          ))}
        </div>

        {/* Live Telegram /start Message Preview */}
        <div className="rounded-xl border border-border bg-background/80 p-3.5 space-y-2.5" data-testid="bot-start-live-preview">
          <div className="text-[10px] uppercase tracking-[0.14em] text-primary font-semibold">
            Live Telegram /start Format Preview
          </div>
          <div className="rounded-xl border border-border bg-card p-3 text-xs space-y-2">
            <div className="font-bold text-sm text-foreground">
              Welcome to {storeName || "Pak Digital Shop"}
            </div>
            <div className="text-muted-foreground space-y-0.5 text-[11.5px]">
              <div>👤 Name: <span className="text-foreground font-semibold">Ali Khan</span></div>
              <div>🆔 User ID: <span className="num text-foreground">519283746</span></div>
              <div>💰 Wallet: <span className="num text-primary font-semibold">$0.00 USDT</span></div>
            </div>
            <div className="pt-1 border-t border-border/60 text-foreground">
              <TelegramRichText text={welcomeMessage || "Available Products — choose an item below:"} emojis={emojis} />
            </div>
          </div>

          {/* Preview of inline buttons below the message (auto random colors) */}
          <div className="space-y-1.5 text-[11.5px]">
            <div className="rounded-lg bg-sky-500/15 border border-sky-400/40 text-sky-200 px-3 py-2 text-center font-medium">
              <TelegramRichText text={btns.search} emojis={emojis} />
            </div>
            <div className="rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 px-3 py-2 text-center font-medium">
              <TelegramRichText text={`${btns.available} (Products)`} emojis={emojis} />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div className="rounded-lg bg-violet-500/15 border border-violet-400/40 text-violet-200 px-2 py-2 text-center font-medium">
                Product 1 (stock)
              </div>
              <div className="rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-200 px-2 py-2 text-center font-medium">
                Product 2 (stock)
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div className="rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 px-2 py-2 text-center font-medium">
                <TelegramRichText text={btns.wallet} emojis={emojis} />
              </div>
              <div className="rounded-lg bg-sky-500/15 border border-sky-400/40 text-sky-200 px-2 py-2 text-center font-medium">
                <TelegramRichText text={btns.orders} emojis={emojis} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div className="rounded-lg bg-rose-500/15 border border-rose-400/40 text-rose-200 px-2 py-2 text-center font-medium">
                <TelegramRichText text={btns.profile} emojis={emojis} />
              </div>
              <div className="rounded-lg bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 px-2 py-2 text-center font-medium">
                <TelegramRichText text={btns.support} emojis={emojis} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </Panel>
  );
}
