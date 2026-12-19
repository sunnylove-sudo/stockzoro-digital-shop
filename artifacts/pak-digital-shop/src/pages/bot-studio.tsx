import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useGetSystemSettings,
  getGetSystemSettingsQueryKey,
  useUpdateSystemSettings,
  useListCategories,
  getListCategoriesQueryKey,
  useCreateCategory,
  useDeleteCategory,
  useListProducts,
  getListProductsQueryKey,
  useUpdateProduct,
  type Product,
} from "@workspace/api-client-react";
import {
  Bot,
  Sparkles,
  Palette,
  Layers,
  CreditCard,
  Save,
  Check,
  Smile,
  Plus,
  Trash2,
  Pencil,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { PageHeader, Panel, Btn, Field, inputCls, selectCls, Seg, usd, Rows, Empty } from "@/components/kit";
import { EmojiRichInput, type EmojiRichInputHandle } from "@/components/emoji-rich-input";
import { EmojiInsertBar } from "@/components/emoji-bar";
import { TelegramRichText } from "@/components/emoji-visual";
import { PaymentOptionsEditor } from "@/components/payment-options-editor";
import { fetchTelegramEmojis, TG_EMOJIS_QUERY_KEY } from "@/pages/emojis";
import {
  CUSTOMIZATION_QUERY_KEY,
  DEFAULT_BOT_BUTTON_COLORS,
  DEFAULT_BOT_BUTTON_LABELS,
  DEFAULT_BOT_START_TEMPLATE,
  fetchStoreCustomization,
  saveStoreCustomization,
  type BotButtonColorChoice,
  type BotButtonColorsConfig,
  type BotButtonLabelsConfig,
  type BotStartTemplateConfig,
  type PaymentMethodOption,
} from "@/lib/theme-engine";
import { useToast } from "@/hooks/use-toast";

type StudioTab = "start" | "buttons" | "catalog" | "details";
type BtnKey = keyof BotButtonLabelsConfig;

const COLOR_OPTIONS: Array<{ value: BotButtonColorChoice; label: string; dot: string }> = [
  { value: "auto", label: "Auto Random", dot: "bg-gradient-to-r from-sky-400 via-emerald-400 to-rose-400" },
  { value: "primary", label: "Blue (Primary)", dot: "bg-sky-400" },
  { value: "success", label: "Green (Success)", dot: "bg-emerald-400" },
  { value: "danger", label: "Red (Danger)", dot: "bg-rose-400" },
  { value: "default", label: "Neutral", dot: "bg-zinc-400" },
];

const BUTTON_ITEMS: Array<{ key: BtnKey; colorKey: keyof BotButtonColorsConfig; label: string }> = [
  { key: "search", colorKey: "search", label: "Search Button" },
  { key: "available", colorKey: "available", label: "Available Products Header" },
  { key: "wallet", colorKey: "wallet", label: "Wallet & Deposit Button" },
  { key: "orders", colorKey: "orders", label: "My Orders Button" },
  { key: "profile", colorKey: "profile", label: "My Profile Button" },
  { key: "support", colorKey: "support", label: "Support Button" },
  { key: "buyNow", colorKey: "buyNow", label: "Buy Now Button" },
  { key: "backToShop", colorKey: "backToShop", label: "Back to Shop Button" },
];

function previewBtnCls(choice: BotButtonColorChoice, idx: number): string {
  const autoPalette = [
    "bg-sky-500/20 border-sky-400/50 text-sky-200",
    "bg-emerald-500/20 border-emerald-400/50 text-emerald-200",
    "bg-rose-500/20 border-rose-400/50 text-rose-200",
  ];
  if (choice === "primary") return "bg-sky-500/20 border-sky-400/50 text-sky-200";
  if (choice === "success") return "bg-emerald-500/20 border-emerald-400/50 text-emerald-200";
  if (choice === "danger") return "bg-rose-500/20 border-rose-400/50 text-rose-200";
  if (choice === "default") return "bg-secondary/80 border-border text-foreground";
  return autoPalette[idx % autoPalette.length];
}

export default function BotStudio() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [tab, setTab] = useState<StudioTab>("start");

  const s = useGetSystemSettings({ query: { queryKey: getGetSystemSettingsQueryKey() } });
  const customQ = useQuery({ queryKey: CUSTOMIZATION_QUERY_KEY, queryFn: fetchStoreCustomization });
  const tgEmojis = useQuery({ queryKey: TG_EMOJIS_QUERY_KEY, queryFn: fetchTelegramEmojis });
  const cats = useListCategories({ query: { queryKey: getListCategoriesQueryKey() } });
  const prods = useListProducts({}, { query: { queryKey: getListProductsQueryKey({}) } });

  const [storeName, setStoreName] = useState("Pak Digital Shop");
  const [welcomeMsg, setWelcomeMsg] = useState("Available Products — choose an item below:");
  const [paymentInstr, setPaymentInstr] = useState("");
  const [forceJoinMsg, setForceJoinMsg] = useState("");
  const [maintMsg, setMaintMsg] = useState("");
  const [supportBot, setSupportBot] = useState("@PakDigitalSupportBot");

  const [startTpl, setStartTpl] = useState<BotStartTemplateConfig>(DEFAULT_BOT_START_TEMPLATE);
  const [btns, setBtns] = useState<BotButtonLabelsConfig>(DEFAULT_BOT_BUTTON_LABELS);
  const [btnColors, setBtnColors] = useState<BotButtonColorsConfig>(DEFAULT_BOT_BUTTON_COLORS);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodOption[]>([]);
  const [activeEmojiKey, setActiveEmojiKey] = useState<string | null>(null);
  const [savedOk, setSavedOk] = useState(false);

  // Quick category & product inline edit state
  const [newCatName, setNewCatName] = useState("");
  const [editingProd, setEditingProd] = useState<Product | null>(null);
  const [prodDraft, setProdDraft] = useState({ name: "", description: "", retailPrice: "", wholesalePrice: "" });
  const prodNameRef = useRef<EmojiRichInputHandle>(null);
  const prodDescRef = useRef<EmojiRichInputHandle>(null);

  const greetingRef = useRef<EmojiRichInputHandle>(null);
  const storeNameRef = useRef<EmojiRichInputHandle>(null);
  const badgeRef = useRef<EmojiRichInputHandle>(null);
  const webLoginRef = useRef<EmojiRichInputHandle>(null);
  const deliveryRef = useRef<EmojiRichInputHandle>(null);
  const webOrderRef = useRef<EmojiRichInputHandle>(null);
  const welcomeRef = useRef<EmojiRichInputHandle>(null);
  const footerRef = useRef<EmojiRichInputHandle>(null);
  const fjRef = useRef<EmojiRichInputHandle>(null);
  const maintRef = useRef<EmojiRichInputHandle>(null);

  const btnRefs: Record<BtnKey, React.RefObject<EmojiRichInputHandle | null>> = {
    search: useRef<EmojiRichInputHandle>(null),
    available: useRef<EmojiRichInputHandle>(null),
    wallet: useRef<EmojiRichInputHandle>(null),
    orders: useRef<EmojiRichInputHandle>(null),
    profile: useRef<EmojiRichInputHandle>(null),
    support: useRef<EmojiRichInputHandle>(null),
    buyNow: useRef<EmojiRichInputHandle>(null),
    backToShop: useRef<EmojiRichInputHandle>(null),
  };

  const initSettings = useRef(false);
  useEffect(() => {
    if (s.data && !initSettings.current) {
      initSettings.current = true;
      setStoreName(s.data.storeName);
      setWelcomeMsg(s.data.botWelcomeMessage);
      setPaymentInstr(s.data.paymentInstructions);
      setForceJoinMsg(s.data.forceJoinMessage);
      setMaintMsg(s.data.maintenanceMessage);
      setSupportBot(s.data.supportBotUsername);
    }
  }, [s.data]);

  const initCustom = useRef(false);
  useEffect(() => {
    if (customQ.data && !initCustom.current) {
      initCustom.current = true;
      setStartTpl(customQ.data.botStartTemplate);
      setBtns(customQ.data.botButtons);
      setBtnColors(customQ.data.botButtonColors);
      setPaymentMethods(customQ.data.paymentMethods ?? []);
    }
  }, [customQ.data]);

  const updSettings = useUpdateSystemSettings({
    mutation: {
      onSuccess: (d) => {
        qc.setQueryData(getGetSystemSettingsQueryKey(), d);
      },
    },
  });

  const updCustom = useMutation({
    mutationFn: () =>
      saveStoreCustomization({
        botStartTemplate: startTpl,
        botButtons: btns,
        botButtonColors: btnColors,
        paymentInstructions: paymentInstr,
        paymentMethods,
      }),
    onSuccess: (data) => {
      qc.setQueryData(CUSTOMIZATION_QUERY_KEY, data);
    },
  });

  const createCat = useCreateCategory({
    mutation: {
      onSuccess: () => {
        setNewCatName("");
        qc.invalidateQueries({ queryKey: getListCategoriesQueryKey() });
        toast({ title: "Category added" });
      },
    },
  });

  const delCat = useDeleteCategory({
    mutation: {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getListCategoriesQueryKey() });
        toast({ title: "Category deleted" });
      },
    },
  });

  const updProd = useUpdateProduct({
    mutation: {
      onSuccess: () => {
        setEditingProd(null);
        qc.invalidateQueries({ queryKey: getListProductsQueryKey({}) });
        toast({ title: "Product updated & synced to bot" });
      },
    },
  });

  const saveAllStudio = async () => {
    try {
      await updSettings.mutateAsync({
        data: {
          storeName,
          botWelcomeMessage: welcomeMsg,
          paymentInstructions: paymentInstr,
          forceJoinMessage: forceJoinMsg,
          maintenanceMessage: maintMsg,
          supportBotUsername: supportBot,
        },
      });
      await updCustom.mutateAsync();
      setSavedOk(true);
      setTimeout(() => setSavedOk(false), 1600);
      toast({ title: "Bot Menu Studio saved & synced live to Telegram bot!" });
    } catch (err) {
      toast({
        title: "Save failed — please try again",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      });
    }
  };

  const emojis = tgEmojis.data ?? [];
  const productList = prods.data ?? [];
  const saving = updSettings.isPending || updCustom.isPending;

  return (
    <div>
      <PageHeader kicker="Telegram Bot Command Center" title="Bot Menu & Flow Studio">
        <Btn
          onClick={saveAllStudio}
          disabled={saving}
          variant={savedOk ? "gold" : "primary"}
          data-testid="button-save-bot-studio"
        >
          {savedOk ? <Check className="h-4 w-4 pop" /> : <Save className="h-4 w-4" />}
          {savedOk ? "Synced Live" : "Save & Sync Bot"}
        </Btn>
      </PageHeader>

      <div className="mb-4">
        <Seg
          testId="seg-bot-studio-tab"
          value={tab}
          onChange={(v) => setTab(v as StudioTab)}
          options={[
            { value: "start", label: "Premium /start Screen" },
            { value: "buttons", label: "Buttons & Button Colors" },
            { value: "catalog", label: "Categories & Products" },
            { value: "details", label: "Payments & Other Details" },
          ]}
        />
      </div>

      <div className="grid xl:grid-cols-[1.3fr_0.85fr] gap-4 items-start">
        <div className="space-y-4">
          {tab === "start" && (
            <Panel
              title={
                <span className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary" />
                  Premium /start Layout Editor
                </span>
              }
            >
              <div className="space-y-4">
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Greeting Prefix (visual emojis)" hint='Shown before Store Name (e.g. "Welcome to")'>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <EmojiRichInput
                          ref={greetingRef}
                          value={startTpl.greetingPrefix}
                          onChange={(v) => setStartTpl({ ...startTpl, greetingPrefix: v })}
                          placeholder="Welcome to"
                          data-testid="input-studio-greeting"
                        />
                      </div>
                      <Btn
                        type="button"
                        variant="outline"
                        className="h-[38px] px-2.5 text-xs shrink-0"
                        onClick={() => setActiveEmojiKey(activeEmojiKey === "greeting" ? null : "greeting")}
                      >
                        <Smile className="h-3.5 w-3.5" />
                      </Btn>
                    </div>
                    {activeEmojiKey === "greeting" && (
                      <EmojiInsertBar
                        value={startTpl.greetingPrefix}
                        onChange={(v) => setStartTpl({ ...startTpl, greetingPrefix: v })}
                        richInputRef={greetingRef}
                        hidePreview
                      />
                    )}
                  </Field>
                  <Field label="Store Name (Top Header · visual emojis)">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <EmojiRichInput
                          ref={storeNameRef}
                          value={storeName}
                          onChange={setStoreName}
                          placeholder="Pak Digital Shop"
                          data-testid="input-studio-store-name"
                        />
                      </div>
                      <Btn
                        type="button"
                        variant="outline"
                        className="h-[38px] px-2.5 text-xs shrink-0"
                        onClick={() => setActiveEmojiKey(activeEmojiKey === "storeName" ? null : "storeName")}
                      >
                        <Smile className="h-3.5 w-3.5" />
                      </Btn>
                    </div>
                    {activeEmojiKey === "storeName" && (
                      <EmojiInsertBar
                        value={storeName}
                        onChange={setStoreName}
                        richInputRef={storeNameRef}
                        hidePreview
                      />
                    )}
                  </Field>
                </div>

                <Field label="Top Premium Badge Line (supports visual emojis)" hint="Displayed right above Welcome to Store Name — leave blank to hide">
                  <div className="flex items-center gap-2">
                    <div className="flex-1">
                      <EmojiRichInput
                        ref={badgeRef}
                        value={startTpl.topBadge}
                        onChange={(v) => setStartTpl({ ...startTpl, topBadge: v })}
                        placeholder="✦ PREMIUM DIGITAL STORE ✦"
                        data-testid="input-studio-top-badge"
                      />
                    </div>
                    <Btn
                      type="button"
                      variant="outline"
                      className="h-[38px] px-2.5 text-xs shrink-0"
                      onClick={() => setActiveEmojiKey(activeEmojiKey === "badge" ? null : "badge")}
                    >
                      <Smile className="h-3.5 w-3.5" />
                    </Btn>
                  </div>
                  {activeEmojiKey === "badge" && (
                    <EmojiInsertBar
                      value={startTpl.topBadge}
                      onChange={(v) => setStartTpl({ ...startTpl, topBadge: v })}
                      richInputRef={badgeRef}
                      hidePreview
                    />
                  )}
                </Field>

                <div className="flex items-center justify-between rounded-lg border border-border bg-background/60 px-3.5 py-2.5">
                  <div>
                    <div className="text-sm font-semibold">Show User Card (Name, User ID & Wallet)</div>
                    <div className="text-xs text-muted-foreground">Displays the bordered user info block right below Welcome to Store Name</div>
                  </div>
                  <Switch
                    checked={startTpl.showUserInfo}
                    onCheckedChange={(v) => setStartTpl({ ...startTpl, showUserInfo: v })}
                  />
                </div>

                <Field label="Main Welcome Message (visual emojis — no raw IDs)">
                  <EmojiRichInput
                    ref={welcomeRef}
                    multiline
                    minRows={3}
                    value={welcomeMsg}
                    onChange={setWelcomeMsg}
                    data-testid="input-studio-welcome"
                  />
                  <EmojiInsertBar
                    value={welcomeMsg}
                    onChange={setWelcomeMsg}
                    richInputRef={welcomeRef}
                    hidePreview
                  />
                </Field>

                <Field label="Premium Footer Note (visual emojis)" hint="Shown neatly at the bottom of /start right above the buttons">
                  <div className="flex items-center gap-2">
                    <div className="flex-1">
                      <EmojiRichInput
                        ref={footerRef}
                        value={startTpl.footerNote}
                        onChange={(v) => setStartTpl({ ...startTpl, footerNote: v })}
                        placeholder="⚡ Instant 24/7 Auto-Delivery · 0% Fee USDT BEP20"
                        data-testid="input-studio-footer"
                      />
                    </div>
                    <Btn
                      type="button"
                      variant="outline"
                      className="h-[38px] px-2.5 text-xs shrink-0"
                      onClick={() => setActiveEmojiKey(activeEmojiKey === "footer" ? null : "footer")}
                    >
                      <Smile className="h-3.5 w-3.5" />
                    </Btn>
                  </div>
                  {activeEmojiKey === "footer" && (
                    <EmojiInsertBar
                      value={startTpl.footerNote}
                      onChange={(v) => setStartTpl({ ...startTpl, footerNote: v })}
                      richInputRef={footerRef}
                      hidePreview
                    />
                  )}
                </Field>
              </div>
            </Panel>
          )}

          {tab === "buttons" && (
            <Panel
              title={
                <span className="flex items-center gap-2">
                  <Palette className="h-4 w-4 text-primary" />
                  Inline Menu Buttons & Per-Button Colors
                </span>
              }
            >
              <div className="space-y-4">
                <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-foreground">Product Grid Buttons Color</div>
                    <div className="text-[11px] text-muted-foreground">Color style for all 2-column product buttons below /start</div>
                  </div>
                  <select
                    className={selectCls + " w-44 h-8 text-xs"}
                    value={btnColors.products}
                    onChange={(e) =>
                      setBtnColors({ ...btnColors, products: e.target.value as BotButtonColorChoice })
                    }
                    data-testid="select-color-products"
                  >
                    {COLOR_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-3">
                  {BUTTON_ITEMS.map(({ key, colorKey, label }) => (
                    <div key={key} className="rounded-lg border border-border bg-background/50 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">{label}</span>
                        <div className="flex items-center gap-1.5">
                          {COLOR_OPTIONS.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => setBtnColors({ ...btnColors, [colorKey]: opt.value })}
                              title={opt.label}
                              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10.5px] border transition ${
                                btnColors[colorKey] === opt.value
                                  ? "border-primary bg-primary/15 text-foreground font-semibold"
                                  : "border-border text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              <span className={`h-2 w-2 rounded-full ${opt.dot}`} />
                              <span className="hidden sm:inline">{opt.label.split(" ")[0]}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 min-w-0">
                          <EmojiRichInput
                            ref={btnRefs[key]}
                            value={btns[key]}
                            onChange={(v) => setBtns({ ...btns, [key]: v })}
                            data-testid={`studio-btn-${key}`}
                          />
                        </div>
                        <Btn
                          type="button"
                          variant="outline"
                          className="h-[38px] px-2.5 text-xs shrink-0"
                          onClick={() => setActiveEmojiKey(activeEmojiKey === key ? null : key)}
                        >
                          <Smile className="h-3.5 w-3.5" />
                        </Btn>
                      </div>
                      {activeEmojiKey === key && (
                        <EmojiInsertBar
                          value={btns[key]}
                          onChange={(v) => setBtns({ ...btns, [key]: v })}
                          richInputRef={btnRefs[key]}
                          hidePreview
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </Panel>
          )}

          {tab === "catalog" && (
            <div className="space-y-4">
              <Panel
                title={
                  <span className="flex items-center gap-2">
                    <Layers className="h-4 w-4 text-primary" />
                    Categories Quick Manager
                  </span>
                }
              >
                <div className="flex gap-2 mb-3">
                  <input
                    className={inputCls}
                    placeholder="New category name (e.g. Streaming, VPN, AI Tools)"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                  />
                  <Btn
                    disabled={!newCatName.trim() || createCat.isPending}
                    onClick={() => createCat.mutate({ data: { name: newCatName.trim() } })}
                  >
                    <Plus className="h-4 w-4" /> Add
                  </Btn>
                </div>
                {cats.isLoading ? (
                  <Rows n={3} />
                ) : !cats.data?.length ? (
                  <Empty title="No categories yet" />
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {cats.data.map((c) => (
                      <div
                        key={c.id}
                        className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-xs"
                      >
                        <span className="font-semibold">{c.name}</span>
                        <span className="num text-muted-foreground">({c.productCount})</span>
                        <button
                          type="button"
                          onClick={() => confirm(`Delete category ${c.name}?`) && delCat.mutate({ id: c.id })}
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>

              <Panel title="Products Quick Editor (Name, Emojis, Description & Price)">
                {prods.isLoading ? (
                  <Rows n={4} />
                ) : !productList.length ? (
                  <Empty title="No products yet" hint="Create products in Products & Inventory, then fine-tune them here." />
                ) : (
                  <div className="space-y-2.5">
                    {productList.map((p) => {
                      const isEd = editingProd?.id === p.id;
                      return (
                        <div key={p.id} className="rounded-lg border border-border bg-background/50 p-3 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-semibold text-sm">
                                <TelegramRichText text={p.name} emojis={emojis} />
                              </div>
                              <div className="text-[11px] text-muted-foreground">
                                {p.categoryName} · Retail {usd(p.retailPrice)} · Stock {p.stockCount}
                              </div>
                            </div>
                            <Btn
                              type="button"
                              variant="outline"
                              className="h-8 px-2.5 text-xs"
                              onClick={() => {
                                if (isEd) {
                                  setEditingProd(null);
                                } else {
                                  setEditingProd(p);
                                  setProdDraft({
                                    name: p.name,
                                    description: p.description,
                                    retailPrice: String(p.retailPrice),
                                    wholesalePrice: String(p.wholesalePrice),
                                  });
                                }
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" /> {isEd ? "Close" : "Edit"}
                            </Btn>
                          </div>

                          {isEd && (
                            <div className="pt-2 border-t border-border space-y-3">
                              <Field label="Product Name (visual emojis)">
                                <EmojiRichInput
                                  ref={prodNameRef}
                                  value={prodDraft.name}
                                  onChange={(v) => setProdDraft({ ...prodDraft, name: v })}
                                />
                                <EmojiInsertBar
                                  value={prodDraft.name}
                                  onChange={(v) => setProdDraft({ ...prodDraft, name: v })}
                                  richInputRef={prodNameRef}
                                  hidePreview
                                />
                              </Field>
                              <Field label="Product Description (visual emojis)">
                                <EmojiRichInput
                                  ref={prodDescRef}
                                  multiline
                                  minRows={2}
                                  value={prodDraft.description}
                                  onChange={(v) => setProdDraft({ ...prodDraft, description: v })}
                                />
                                <EmojiInsertBar
                                  value={prodDraft.description}
                                  onChange={(v) => setProdDraft({ ...prodDraft, description: v })}
                                  richInputRef={prodDescRef}
                                  hidePreview
                                />
                              </Field>
                              <div className="grid grid-cols-2 gap-2">
                                <Field label="Retail Price ($)">
                                  <input
                                    type="number"
                                    step="0.01"
                                    className={inputCls + " num"}
                                    value={prodDraft.retailPrice}
                                    onChange={(e) => setProdDraft({ ...prodDraft, retailPrice: e.target.value })}
                                  />
                                </Field>
                                <Field label="Wholesale Price ($)">
                                  <input
                                    type="number"
                                    step="0.01"
                                    className={inputCls + " num"}
                                    value={prodDraft.wholesalePrice}
                                    onChange={(e) => setProdDraft({ ...prodDraft, wholesalePrice: e.target.value })}
                                  />
                                </Field>
                              </div>
                              <div className="flex justify-end">
                                <Btn
                                  disabled={updProd.isPending}
                                  onClick={() =>
                                    updProd.mutate({
                                      id: p.id,
                                      data: {
                                        name: prodDraft.name,
                                        description: prodDraft.description,
                                        retailPrice: Number(prodDraft.retailPrice || p.retailPrice),
                                        wholesalePrice: Number(prodDraft.wholesalePrice || p.wholesalePrice),
                                      },
                                    })
                                  }
                                >
                                  <Save className="h-3.5 w-3.5" /> Save Product
                                </Btn>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </Panel>
            </div>
          )}

          {tab === "details" && (
            <Panel
              title={
                <span className="flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-primary" />
                  Payment Instructions, Force Join, Support & Maintenance
                </span>
              }
            >
              <div className="space-y-4">
                <PaymentOptionsEditor
                  paymentInstructions={paymentInstr}
                  onChangeInstructions={setPaymentInstr}
                  paymentMethods={paymentMethods}
                  onChangeMethods={setPaymentMethods}
                  bep20Address={s.data?.bep20Address}
                  paymentWindowMinutes={s.data?.paymentWindowMinutes ?? 5}
                  testIdPrefix="studio-payment-editor"
                />
                <Field
                  label="Premium Order Delivery Message (Website, Mini App & Bot)"
                  hint="Product name keeps its own premium emojis automatically via {product}. Place placeholders anywhere in your design."
                >
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {["{product}", "{order_code}", "{quantity}", "{amount}", "{credentials}", "{name}", "{balance}"].map((ph) => (
                      <button
                        key={ph}
                        type="button"
                        onClick={() => {
                          const cur = startTpl.orderDeliveryMessage ?? DEFAULT_BOT_START_TEMPLATE.orderDeliveryMessage ?? "";
                          setStartTpl({ ...startTpl, orderDeliveryMessage: `${cur}${cur.endsWith(" ") || !cur ? "" : " "}${ph}` });
                        }}
                        className="rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold num text-primary hover:bg-primary/20 transition"
                      >
                        + {ph}
                      </button>
                    ))}
                  </div>
                  <EmojiRichInput
                    ref={deliveryRef}
                    multiline
                    minRows={5}
                    value={startTpl.orderDeliveryMessage ?? DEFAULT_BOT_START_TEMPLATE.orderDeliveryMessage ?? ""}
                    onChange={(v) => setStartTpl({ ...startTpl, orderDeliveryMessage: v })}
                    data-testid="input-studio-delivery-msg"
                  />
                  <EmojiInsertBar
                    value={startTpl.orderDeliveryMessage ?? DEFAULT_BOT_START_TEMPLATE.orderDeliveryMessage ?? ""}
                    onChange={(v) => setStartTpl({ ...startTpl, orderDeliveryMessage: v })}
                    richInputRef={deliveryRef}
                    hidePreview
                  />
                </Field>

                <Field
                  label="Website Order Received Telegram Message"
                  hint="Sent automatically to the customer's Telegram DM when they submit a website order/TxID."
                >
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {["{name}", "{product}", "{amount}", "{order_code}", "{tx_hash}"].map((ph) => (
                      <button
                        key={ph}
                        type="button"
                        onClick={() => {
                          const cur = startTpl.websiteOrderReceivedMessage ?? DEFAULT_BOT_START_TEMPLATE.websiteOrderReceivedMessage ?? "";
                          setStartTpl({ ...startTpl, websiteOrderReceivedMessage: `${cur}${cur.endsWith(" ") || !cur ? "" : " "}${ph}` });
                        }}
                        className="rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold num text-primary hover:bg-primary/20 transition"
                      >
                        + {ph}
                      </button>
                    ))}
                  </div>
                  <EmojiRichInput
                    ref={webOrderRef}
                    multiline
                    minRows={4}
                    value={startTpl.websiteOrderReceivedMessage ?? DEFAULT_BOT_START_TEMPLATE.websiteOrderReceivedMessage ?? ""}
                    onChange={(v) => setStartTpl({ ...startTpl, websiteOrderReceivedMessage: v })}
                    data-testid="input-studio-web-order-msg"
                  />
                  <EmojiInsertBar
                    value={startTpl.websiteOrderReceivedMessage ?? DEFAULT_BOT_START_TEMPLATE.websiteOrderReceivedMessage ?? ""}
                    onChange={(v) => setStartTpl({ ...startTpl, websiteOrderReceivedMessage: v })}
                    richInputRef={webOrderRef}
                    hidePreview
                  />
                </Field>

                <Field
                  label="Web Store Login Confirmed Message"
                  hint="Sent by @StockZoroBot when a user confirms Telegram login for the website / reseller portal."
                >
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {["{name}", "{telegram_id}", "{balance}"].map((ph) => (
                      <button
                        key={ph}
                        type="button"
                        onClick={() => {
                          const cur = startTpl.webLoginMessage ?? DEFAULT_BOT_START_TEMPLATE.webLoginMessage ?? "";
                          setStartTpl({ ...startTpl, webLoginMessage: `${cur}${cur.endsWith(" ") || !cur ? "" : " "}${ph}` });
                        }}
                        className="rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold num text-primary hover:bg-primary/20 transition"
                      >
                        + {ph}
                      </button>
                    ))}
                  </div>
                  <EmojiRichInput
                    ref={webLoginRef}
                    multiline
                    minRows={4}
                    value={startTpl.webLoginMessage ?? DEFAULT_BOT_START_TEMPLATE.webLoginMessage ?? ""}
                    onChange={(v) => setStartTpl({ ...startTpl, webLoginMessage: v })}
                    data-testid="input-studio-web-login-msg"
                  />
                  <EmojiInsertBar
                    value={startTpl.webLoginMessage ?? DEFAULT_BOT_START_TEMPLATE.webLoginMessage ?? ""}
                    onChange={(v) => setStartTpl({ ...startTpl, webLoginMessage: v })}
                    richInputRef={webLoginRef}
                    hidePreview
                  />
                </Field>

                <Field label="Support Bot Username">
                  <input
                    className={inputCls + " num"}
                    value={supportBot}
                    onChange={(e) => setSupportBot(e.target.value)}
                  />
                </Field>
                <Field label="Channel Force Join Message">
                  <EmojiRichInput
                    ref={fjRef}
                    multiline
                    minRows={2}
                    value={forceJoinMsg}
                    onChange={setForceJoinMsg}
                  />
                  <EmojiInsertBar
                    value={forceJoinMsg}
                    onChange={setForceJoinMsg}
                    richInputRef={fjRef}
                    hidePreview
                  />
                </Field>
                <Field label="Maintenance Mode Message">
                  <EmojiRichInput
                    ref={maintRef}
                    multiline
                    minRows={2}
                    value={maintMsg}
                    onChange={setMaintMsg}
                  />
                  <EmojiInsertBar
                    value={maintMsg}
                    onChange={setMaintMsg}
                    richInputRef={maintRef}
                    hidePreview
                  />
                </Field>
              </div>
            </Panel>
          )}
        </div>

        {/* Always-Visible Premium Live Telegram /start Preview */}
        <div className="xl:sticky xl:top-20">
          <Panel
            title={
              <span className="flex items-center gap-2">
                <Bot className="h-4 w-4 text-primary" />
                Live Premium /start Preview
              </span>
            }
          >
            <div className="space-y-2.5" data-testid="studio-live-preview">
              <div className="rounded-2xl border border-primary/30 bg-gradient-to-b from-card to-background p-4 text-xs space-y-2.5 shadow-lg">
                {startTpl.topBadge.trim() && (
                  <div className="text-[10.5px] font-bold tracking-[0.16em] text-primary text-center">
                    <TelegramRichText text={startTpl.topBadge} emojis={emojis} />
                  </div>
                )}
                <div className="font-display font-bold text-base text-foreground text-center">
                  <TelegramRichText
                    text={`${startTpl.greetingPrefix} ${storeName || "Pak Digital Shop"}`}
                    emojis={emojis}
                  />
                </div>

                {startTpl.showUserInfo && (
                  <div className="rounded-lg border border-border/80 bg-secondary/40 px-3 py-2 space-y-1 text-[11.5px]">
                    <div>👤 Name: <span className="font-semibold text-foreground">Ali Khan</span></div>
                    <div>🆔 User ID: <span className="num text-foreground">519283746</span></div>
                    <div>💰 Wallet: <span className="num font-semibold text-primary">$0.00 USDT</span></div>
                  </div>
                )}

                <div className="text-foreground leading-relaxed">
                  <TelegramRichText text={welcomeMsg} emojis={emojis} />
                </div>

                {startTpl.footerNote.trim() && (
                  <div className="text-[11px] italic text-muted-foreground pt-1 border-t border-border/50">
                    <TelegramRichText text={startTpl.footerNote} emojis={emojis} />
                  </div>
                )}
              </div>

              {/* Live Button Color Preview */}
              <div className="space-y-1.5 text-[11.5px]">
                <div className={`rounded-lg border px-3 py-2 text-center font-semibold ${previewBtnCls(btnColors.search, 0)}`}>
                  <TelegramRichText text={btns.search} emojis={emojis} />
                </div>
                <div className={`rounded-lg border px-3 py-2 text-center font-semibold ${previewBtnCls(btnColors.available, 1)}`}>
                  <TelegramRichText text={`${btns.available} (${productList.length})`} emojis={emojis} />
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(productList.length > 0 ? productList.slice(0, 4) : [{ id: 1, name: "Product 1", stockCount: 5 }, { id: 2, name: "Product 2", stockCount: 3 }]).map((p, idx) => (
                    <div
                      key={p.id}
                      className={`rounded-lg border px-2 py-2 text-center font-semibold truncate ${previewBtnCls(btnColors.products, idx + 2)}`}
                    >
                      <TelegramRichText text={`${p.name} (${p.stockCount})`} emojis={emojis} />
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div className={`rounded-lg border px-2 py-2 text-center font-semibold ${previewBtnCls(btnColors.wallet, 10)}`}>
                    <TelegramRichText text={btns.wallet} emojis={emojis} />
                  </div>
                  <div className={`rounded-lg border px-2 py-2 text-center font-semibold ${previewBtnCls(btnColors.orders, 11)}`}>
                    <TelegramRichText text={btns.orders} emojis={emojis} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div className={`rounded-lg border px-2 py-2 text-center font-semibold ${previewBtnCls(btnColors.profile, 12)}`}>
                    <TelegramRichText text={btns.profile} emojis={emojis} />
                  </div>
                  <div className={`rounded-lg border px-2 py-2 text-center font-semibold ${previewBtnCls(btnColors.support, 13)}`}>
                    <TelegramRichText text={btns.support} emojis={emojis} />
                  </div>
                </div>
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
