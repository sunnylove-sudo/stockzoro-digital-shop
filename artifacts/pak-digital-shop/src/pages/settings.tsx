import { useEffect, useRef, useState } from "react";
import { useGetSystemSettings, getGetSystemSettingsQueryKey, useUpdateSystemSettings, type SystemSettings } from "@workspace/api-client-react";
import { Download, Save, Check, Bot, ShieldCheck, Radio, CreditCard, Lock, Copy } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { PageHeader, Panel, Rows, ErrorState, Btn, Field, inputCls, fmtDate, Pill } from "@/components/kit";
import { EmojiInsertBar } from "@/components/emoji-bar";
import { EmojiRichInput, type EmojiRichInputHandle } from "@/components/emoji-rich-input";
import { EmojiVisual } from "@/components/emoji-visual";
import { ThemeCustomizerPanel } from "@/components/theme-customizer-panel";
import { BotButtonsPanel } from "@/components/bot-buttons-panel";
import { PaymentOptionsEditor } from "@/components/payment-options-editor";
import { fetchTelegramEmojis, TG_EMOJIS_QUERY_KEY } from "@/pages/emojis";
import {
  changeAdminPassword,
  CUSTOMIZATION_QUERY_KEY,
  fetchStoreCustomization,
  saveStoreCustomization,
  SECRET_ADMIN_BASE,
  type PaymentMethodOption,
} from "@/lib/theme-engine";
import { useToast } from "@/hooks/use-toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

type BoolKey =
  | "maintenanceMode"
  | "adminNotificationsEnabled"
  | "newProductNotifyEnabled"
  | "autoBackupEnabled"
  | "bscScannerActive"
  | "forceJoinEnabled";

export default function Settings() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const s = useGetSystemSettings({ query: { queryKey: getGetSystemSettingsQueryKey() } });
  const tgEmojis = useQuery({ queryKey: TG_EMOJIS_QUERY_KEY, queryFn: fetchTelegramEmojis });
  const emojiById = new Map((tgEmojis.data ?? []).filter((e) => e.customEmojiId).map((e) => [e.customEmojiId!, e]));
  const previewEmoji = (id?: string | null) => {
    const clean = id?.trim();
    const found = clean ? emojiById.get(clean) : undefined;
    if (!found) return null;
    return (
      <EmojiVisual
        size="md"
        symbol={found.symbol}
        previewFileId={found.previewFileId}
        mediaType={found.mediaType}
        customImageUrl={found.customImageUrl}
        label={found.label}
      />
    );
  };
  const [f, setF] = useState<SystemSettings | null>(null);
  const [botTokenDraft, setBotTokenDraft] = useState("");
  const [editingBotToken, setEditingBotToken] = useState(false);
  const [bscKeyDraft, setBscKeyDraft] = useState("");
  const [editingBscKey, setEditingBscKey] = useState(false);
  const [curPwd, setCurPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [saved, setSaved] = useState(false);

  const changePwdMut = useMutation({
    mutationFn: () => changeAdminPassword(curPwd, newPwd),
    onSuccess: () => {
      setCurPwd("");
      setNewPwd("");
      toast({ title: "Admin portal password updated successfully" });
    },
    onError: (err: Error) => {
      toast({ title: err.message || "Could not update password", variant: "destructive" });
    },
  });
  const maintRef = useRef<EmojiRichInputHandle>(null);
  const welcomeRef = useRef<EmojiRichInputHandle>(null);
  const forceJoinRef = useRef<EmojiRichInputHandle>(null);
  const customQ = useQuery({
    queryKey: CUSTOMIZATION_QUERY_KEY,
    queryFn: fetchStoreCustomization,
  });
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodOption[]>([]);
  const initMethods = useRef(false);
  useEffect(() => {
    if (customQ.data && !initMethods.current) {
      initMethods.current = true;
      setPaymentMethods(customQ.data.paymentMethods ?? []);
    }
  }, [customQ.data]);
  const saveMethodsMut = useMutation({
    mutationFn: (methods: PaymentMethodOption[]) =>
      saveStoreCustomization({ paymentMethods: methods }),
    onSuccess: (data) => {
      qc.setQueryData(CUSTOMIZATION_QUERY_KEY, data);
    },
  });
  const init = useRef(false);
  useEffect(() => {
    if (s.data && !init.current) {
      init.current = true;
      setF(s.data);
    }
  }, [s.data]);

  const upd = useUpdateSystemSettings({
    mutation: {
      onSuccess: (d) => {
        qc.setQueryData(getGetSystemSettingsQueryKey(), d);
        qc.invalidateQueries();
        setF(d);
        setBotTokenDraft("");
        setEditingBotToken(false);
        setBscKeyDraft("");
        setEditingBscKey(false);
        setSaved(true);
        setTimeout(() => setSaved(false), 1600);
        toast({ title: "Settings saved & synced to live Telegram bot" });
      },
    },
  });

  const toggle = (k: BoolKey, v: boolean) => {
    if (f) {
      setF({ ...f, [k]: v });
      upd.mutate({ data: { [k]: v } });
    }
  };

  const saveAll = () => {
    if (!f) return;
    saveMethodsMut.mutate(paymentMethods);
    upd.mutate({
      data: {
        storeName: f.storeName,
        maintenanceMessage: f.maintenanceMessage,
        binanceUid: f.binanceUid,
        bep20Address: f.bep20Address,
        paymentWindowMinutes: Number(f.paymentWindowMinutes || 5),
        telegramBotUsername: f.telegramBotUsername,
        supportBotUsername: f.supportBotUsername,
        ...(botTokenDraft.trim() ? { telegramBotToken: botTokenDraft.trim() } : {}),
        ...(bscKeyDraft.trim() ? { bscScanApiKey: bscKeyDraft.trim() } : {}),
        botStartEmojiId: f.botStartEmojiId?.trim() || null,
        botWelcomeMessage: f.botWelcomeMessage,
        searchEmojiId: f.searchEmojiId?.trim() || null,
        availableEmojiId: f.availableEmojiId?.trim() || null,
        paymentEmojiId: f.paymentEmojiId?.trim() || null,
        paymentInstructions: f.paymentInstructions,
        forceJoinChannel: f.forceJoinChannel?.trim() || null,
        forceJoinUrl: f.forceJoinUrl?.trim() || null,
        forceJoinEmojiId: f.forceJoinEmojiId?.trim() || null,
        forceJoinMessage: f.forceJoinMessage,
        googleDriveFolderId: f.googleDriveFolderId ?? "",
      },
    });
  };

  if (s.isError) return <ErrorState onRetry={() => s.refetch()} />;
  if (!f) return <Rows n={10} />;

  const set =
    (k: keyof SystemSettings) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setF({ ...f, [k]: e.target.value });

  const row = (label: string, desc: string, k: BoolKey) => (
    <div className="flex items-center justify-between gap-4 py-3 border-b last:border-0">
      <div>
        <div className="font-semibold text-sm">{label}</div>
        <div className="text-xs text-muted-foreground">{desc}</div>
      </div>
      <Switch checked={Boolean(f[k])} onCheckedChange={(v) => toggle(k, v)} data-testid={`switch-${k}`} />
    </div>
  );

  return (
    <div>
      <PageHeader kicker="System & Bot Control" title="Settings, Theme, Emojis & BscScan 24/7">
        <Btn onClick={saveAll} disabled={upd.isPending} variant={saved ? "gold" : "primary"} data-testid="button-save-settings">
          {saved ? <Check className="h-4 w-4 pop" /> : <Save className="h-4 w-4" />}
          {saved ? "Saved" : "Save all changes"}
        </Btn>
      </PageHeader>

      <div className="mb-4">
        <ThemeCustomizerPanel storeName={f.storeName} />
      </div>

      <div className="grid lg:grid-cols-2 gap-4 mb-4">
        <Panel title="Store & Automation Switches">
          {row("Maintenance mode", "Pause storefront, Telegram bot, and API ordering.", "maintenanceMode")}
          {row("24/7 BscScan BEP20 Scanner", "Automatically scan bscscan.com every 15s for exact decimal USDT matches.", "bscScannerActive")}
          {row("Admin notifications", "Alert admins on deposits, orders, and reseller applications.", "adminNotificationsEnabled")}
          {row("New product notifications", "Auto-broadcast new products to customers and push webhooks to Reseller API users.", "newProductNotifyEnabled")}
          {row("Auto backup", "Track Google Drive export configuration.", "autoBackupEnabled")}
          <div className="mt-3">
            <Field label="Maintenance message (visual emojis — no raw IDs)">
              <EmojiRichInput
                ref={maintRef}
                multiline
                minRows={2}
                value={f.maintenanceMessage}
                onChange={(v) => setF({ ...f, maintenanceMessage: v })}
                data-testid="input-maintenance-message"
              />
              <EmojiInsertBar value={f.maintenanceMessage} onChange={(v) => setF({ ...f, maintenanceMessage: v })} richInputRef={maintRef} hidePreview testIdPrefix="emoji-bar-maintenance" />
            </Field>
          </div>
        </Panel>

        <Panel
          title={<span className="flex items-center gap-2"><Radio className="h-4 w-4 text-primary" />Payments & 24/7 BscScan Verification</span>}
          action={<Pill value={f.bscScannerActive ? "active" : "suspended"} />}
        >
          <div className="space-y-3">
            <Field label="Store name">
              <input className={inputCls} value={f.storeName} onChange={set("storeName")} data-testid="input-store-name" />
            </Field>
            <Field label="Binance Pay UID" hint="0% fee · manual verification">
              <input className={inputCls + " num"} value={f.binanceUid} onChange={set("binanceUid")} data-testid="input-binance-uid" />
            </Field>
            <Field label="USDT BEP20 Receiving Address (Scanned 24/7 on BscScan)" hint={`0% fee · exact decimal confirmation (e.g. $30 -> $30.10035) · min $${f.minDepositUsd}`}>
              <input className={inputCls + " num text-xs"} value={f.bep20Address} onChange={set("bep20Address")} data-testid="input-bep20" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Payment time limit (minutes)" hint="Invoices expire automatically after this limit">
                <input
                  type="number"
                  min={1}
                  max={60}
                  className={inputCls + " num"}
                  value={f.paymentWindowMinutes}
                  onChange={(e) => setF({ ...f, paymentWindowMinutes: Number(e.target.value || 5) })}
                  data-testid="input-payment-window"
                />
              </Field>
              <Field
                label="BscScan.com API Key"
                hint={f.bscScanApiKeyMask ? "Saved in database — persists across refresh" : "Optional — boosts 24/7 scan rate"}
              >
                {f.bscScanApiKeyMask && !editingBscKey ? (
                  <div className="flex items-center gap-2">
                    <div
                      className={inputCls + " num text-xs flex items-center justify-between border-primary/35 bg-primary/5"}
                      data-testid="saved-bscscan-key"
                    >
                      <span className="truncate font-semibold text-foreground">{f.bscScanApiKeyMask}</span>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-primary shrink-0 ml-2">Saved</span>
                    </div>
                    <Btn
                      type="button"
                      variant="outline"
                      className="h-9 px-3 shrink-0 text-xs"
                      onClick={() => setEditingBscKey(true)}
                    >
                      Change
                    </Btn>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <input
                      type="password"
                      autoComplete="off"
                      className={inputCls + " num text-xs"}
                      placeholder="Paste BscScan API key..."
                      value={bscKeyDraft}
                      onChange={(e) => setBscKeyDraft(e.target.value)}
                      data-testid="input-bscscan-key"
                    />
                    {f.bscScanApiKeyMask && (
                      <Btn
                        type="button"
                        variant="outline"
                        className="h-9 px-3 shrink-0 text-xs"
                        onClick={() => {
                          setBscKeyDraft("");
                          setEditingBscKey(false);
                        }}
                      >
                        Cancel
                      </Btn>
                    )}
                  </div>
                )}
              </Field>
            </div>
          </div>
        </Panel>
      </div>

      <div className="grid lg:grid-cols-2 gap-4 mb-4">
        <Panel
          title={<span className="flex items-center gap-2"><Bot className="h-4 w-4 text-primary" />Telegram Bot & Custom Premium Emoji IDs</span>}
          action={
            <span className={`text-xs font-semibold ${f.telegramBotConnected ? "text-primary" : "text-muted-foreground"}`}>
              {f.telegramBotConnected ? "Bot Live (24/7)" : "Bot Token Required"}
            </span>
          }
        >
          <div className="space-y-3">
            <Field
              label="Telegram BotFather API Token"
              hint={
                f.telegramBotTokenMask
                  ? "Saved & connected 24/7 — persists permanently across refresh"
                  : "Paste token from @BotFather and click Save all changes"
              }
            >
              {f.telegramBotTokenMask && !editingBotToken ? (
                <div className="flex items-center gap-2">
                  <div
                    className={inputCls + " num text-xs flex items-center justify-between border-primary/40 bg-primary/5"}
                    data-testid="saved-telegram-bot-token"
                  >
                    <span className="truncate font-semibold text-foreground">{f.telegramBotTokenMask}</span>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-primary shrink-0 ml-2">Saved · Live</span>
                  </div>
                  <Btn
                    type="button"
                    variant="outline"
                    className="h-9 px-3 shrink-0 text-xs"
                    onClick={() => setEditingBotToken(true)}
                    data-testid="button-change-bot-token"
                  >
                    Change
                  </Btn>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    autoComplete="off"
                    className={inputCls + " num text-xs"}
                    placeholder="1234567890:AAHxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                    value={botTokenDraft}
                    onChange={(e) => setBotTokenDraft(e.target.value)}
                    data-testid="input-telegram-bot-token"
                  />
                  {f.telegramBotTokenMask && (
                    <Btn
                      type="button"
                      variant="outline"
                      className="h-9 px-3 shrink-0 text-xs"
                      onClick={() => {
                        setBotTokenDraft("");
                        setEditingBotToken(false);
                      }}
                    >
                      Cancel
                    </Btn>
                  )}
                </div>
              )}
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Customer bot username">
                <input className={inputCls + " num"} value={f.telegramBotUsername} onChange={set("telegramBotUsername")} data-testid="input-bot-username" />
              </Field>
              <Field label="Support bot username">
                <input className={inputCls + " num"} value={f.supportBotUsername} onChange={set("supportBotUsername")} data-testid="input-support-bot" />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Bot Start Custom Emoji ID" hint="Shown when user sends /start">
                <div className="flex items-center gap-2">
                  <input className={inputCls + " num text-xs"} placeholder="e.g. 5368324170671202286" value={f.botStartEmojiId ?? ""} onChange={set("botStartEmojiId")} data-testid="input-start-emoji-id" />
                  {previewEmoji(f.botStartEmojiId)}
                </div>
              </Field>
              <Field label="Payment Screen Custom Emoji ID" hint="Shown on BEP20 invoice & confirmation">
                <div className="flex items-center gap-2">
                  <input className={inputCls + " num text-xs"} placeholder="e.g. 5368324170671202290" value={f.paymentEmojiId ?? ""} onChange={set("paymentEmojiId")} data-testid="input-payment-emoji-id" />
                  {previewEmoji(f.paymentEmojiId)}
                </div>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Search Button Custom Emoji ID" hint="Top search inline button">
                <div className="flex items-center gap-2">
                  <input className={inputCls + " num text-xs"} placeholder="19-digit emoji ID" value={f.searchEmojiId ?? ""} onChange={set("searchEmojiId")} data-testid="input-search-emoji-id" />
                  {previewEmoji(f.searchEmojiId)}
                </div>
              </Field>
              <Field label="Available Button Custom Emoji ID" hint="Available products header button">
                <div className="flex items-center gap-2">
                  <input className={inputCls + " num text-xs"} placeholder="19-digit emoji ID" value={f.availableEmojiId ?? ""} onChange={set("availableEmojiId")} data-testid="input-available-emoji-id" />
                  {previewEmoji(f.availableEmojiId)}
                </div>
              </Field>
            </div>
            <Field label="Bot /start welcome header (visual emojis — no raw IDs)">
              <EmojiRichInput
                ref={welcomeRef}
                multiline
                minRows={3}
                value={f.botWelcomeMessage}
                onChange={(v) => setF({ ...f, botWelcomeMessage: v })}
                placeholder="Write welcome message & tap emojis below..."
                data-testid="input-bot-welcome"
              />
              <EmojiInsertBar value={f.botWelcomeMessage} onChange={(v) => setF({ ...f, botWelcomeMessage: v })} richInputRef={welcomeRef} hidePreview testIdPrefix="emoji-bar-welcome" />
            </Field>
          </div>
        </Panel>

        <div className="space-y-4">
          <Panel title={<span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" />Channel Force Join</span>}>
            {row("Require channel membership", "Users must join your Telegram channel before browsing products in the bot.", "forceJoinEnabled")}
            <div className="space-y-3 mt-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Channel username or ID" hint="Bot must be admin in this channel">
                  <input className={inputCls + " num"} placeholder="@PakDigitalShopOfficial" value={f.forceJoinChannel ?? ""} onChange={set("forceJoinChannel")} data-testid="input-force-join-channel" />
                </Field>
                <Field label="Force Join Custom Emoji ID">
                  <div className="flex items-center gap-2">
                    <input className={inputCls + " num text-xs"} placeholder="19-digit emoji ID" value={f.forceJoinEmojiId ?? ""} onChange={set("forceJoinEmojiId")} data-testid="input-force-join-emoji" />
                    {previewEmoji(f.forceJoinEmojiId)}
                  </div>
                </Field>
              </div>
              <Field label="Channel invite link (URL)">
                <input className={inputCls + " num text-xs"} placeholder="https://t.me/PakDigitalShopOfficial" value={f.forceJoinUrl ?? ""} onChange={set("forceJoinUrl")} data-testid="input-force-join-url" />
              </Field>
              <Field label="Force Join prompt message (visual emojis)">
                <EmojiRichInput
                  ref={forceJoinRef}
                  multiline
                  minRows={2}
                  value={f.forceJoinMessage}
                  onChange={(v) => setF({ ...f, forceJoinMessage: v })}
                  data-testid="input-force-join-message"
                />
                <EmojiInsertBar value={f.forceJoinMessage} onChange={(v) => setF({ ...f, forceJoinMessage: v })} richInputRef={forceJoinRef} hidePreview testIdPrefix="emoji-bar-force-join" />
              </Field>
            </div>
          </Panel>

          <Panel title="Backup & CSV Exports">
            <div className="space-y-3">
              <Field label="Google Drive folder ID" hint={`Last backup: ${fmtDate(f.lastBackupAt)}`}>
                <input className={inputCls + " num"} value={f.googleDriveFolderId ?? ""} onChange={set("googleDriveFolderId")} data-testid="input-drive-folder" />
              </Field>
              <div className="grid grid-cols-3 gap-2">
                {[["products", "Products"], ["orders", "Orders"], ["deposits", "Deposits"]].map(([k, l]) => (
                  <a key={k} href={`/api/exports/${k}`} className="rounded-lg border p-3 hover:bg-secondary transition text-center" data-testid={`link-export-${k}`}>
                    <Download className="h-4 w-4 mx-auto mb-1 text-primary" />
                    <div className="text-sm font-semibold">{l}</div>
                    <div className="text-[10px] text-muted-foreground">CSV export</div>
                  </a>
                ))}
              </div>
            </div>
          </Panel>
        </div>
      </div>

      {/* Dedicated Separate Payment Instructions & Payment Options Panel */}
      <div className="mb-4">
        <Panel
          title={
            <span className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-primary" />
              Payment Options & Instructions (Address Line + Binance / Bybit / USDT / BUSD)
            </span>
          }
          action={
            <Btn onClick={saveAll} disabled={upd.isPending || saveMethodsMut.isPending} className="h-8 px-3 text-xs" data-testid="button-save-payment-instructions">
              <Save className="h-3.5 w-3.5" /> Save Payment Details
            </Btn>
          }
        >
          <PaymentOptionsEditor
            paymentInstructions={f.paymentInstructions}
            onChangeInstructions={(v) => setF({ ...f, paymentInstructions: v })}
            paymentMethods={paymentMethods}
            onChangeMethods={setPaymentMethods}
            bep20Address={f.bep20Address}
            paymentWindowMinutes={Number(f.paymentWindowMinutes || 5)}
            testIdPrefix="settings-payment-editor"
          />
        </Panel>
      </div>

      {/* Dedicated Bot /start Format & Editable Inline Buttons Panel */}
      <div className="mb-4">
        <BotButtonsPanel storeName={f.storeName} welcomeMessage={f.botWelcomeMessage} />
      </div>

      {/* Admin Portal Security: Secret URL & Password Change */}
      <div className="mb-4">
        <Panel
          title={
            <span className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-primary" />
              Private Admin Portal Security & Password
            </span>
          }
        >
          <div className="grid lg:grid-cols-2 gap-4">
            <Field
              label="Secret Admin Portal URL (Hidden from public site)"
              hint="Bookmark this private URL — public visitors only see the Storefront and cannot guess or see this link"
            >
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  className={inputCls + " num text-xs"}
                  value={`${typeof window !== "undefined" ? window.location.origin : ""}${SECRET_ADMIN_BASE}`}
                  data-testid="input-secret-admin-url"
                />
                <Btn
                  type="button"
                  variant="outline"
                  className="h-9 px-3 shrink-0 text-xs"
                  onClick={() => {
                    navigator.clipboard.writeText(`${window.location.origin}${SECRET_ADMIN_BASE}`);
                    toast({ title: "Secret Admin Portal URL copied" });
                  }}
                >
                  <Copy className="h-3.5 w-3.5" /> Copy
                </Btn>
              </div>
            </Field>

            <div className="space-y-2.5">
              <div className="grid sm:grid-cols-2 gap-2.5">
                <Field label="Current Admin Password">
                  <input
                    type="password"
                    className={inputCls + " text-xs"}
                    placeholder="Current password..."
                    value={curPwd}
                    onChange={(e) => setCurPwd(e.target.value)}
                    data-testid="input-current-admin-pwd"
                  />
                </Field>
                <Field label="New Admin Password (min 6 chars)">
                  <input
                    type="password"
                    className={inputCls + " text-xs"}
                    placeholder="New strong password..."
                    value={newPwd}
                    onChange={(e) => setNewPwd(e.target.value)}
                    data-testid="input-new-admin-pwd"
                  />
                </Field>
              </div>
              <div className="flex justify-end">
                <Btn
                  type="button"
                  disabled={!curPwd || newPwd.trim().length < 6 || changePwdMut.isPending}
                  onClick={() => changePwdMut.mutate()}
                  data-testid="button-change-admin-pwd"
                >
                  <Lock className="h-3.5 w-3.5" />
                  {changePwdMut.isPending ? "Updating..." : "Update Admin Password"}
                </Btn>
              </div>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}
