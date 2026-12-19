import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles, Plus, Copy, Check, Trash2, Search, Upload, Loader2, RefreshCw, AlertTriangle, ImagePlus } from "lucide-react";
import { PageHeader, Panel, Rows, Empty, Btn, Field, inputCls, selectCls, Tag, Stat, Seg } from "@/components/kit";
import { EmojiVisual } from "@/components/emoji-visual";
import { useToast } from "@/hooks/use-toast";

export type TelegramEmojiRecord = {
  id: number;
  label: string;
  symbol: string;
  customEmojiId: string | null;
  setName: string | null;
  previewFileId: string | null;
  mediaType: string | null;
  customImageUrl: string | null;
  category: string;
  createdAt: string;
};

type ResolvedPreview = {
  customEmojiId: string;
  emoji: string | null;
  setName: string | null;
  previewFileId: string | null;
  mediaType: "webp" | "webm" | "image" | null;
  isAnimated: boolean;
  isVideo: boolean;
};

const CATEGORIES = [
  { value: "general", label: "General" },
  { value: "products", label: "Products" },
  { value: "payments", label: "Payments" },
  { value: "buttons", label: "Bot Buttons" },
  { value: "alerts", label: "Alerts & Force Join" },
];

export const TG_EMOJIS_QUERY_KEY = ["/api/telegram-emojis"];

export async function fetchTelegramEmojis(): Promise<TelegramEmojiRecord[]> {
  const res = await fetch("/api/telegram-emojis", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to load Telegram emojis");
  return res.json();
}

function extractEmojiId(raw: string): string {
  const m = raw.match(/\d{10,25}/);
  return m ? m[0] : raw.trim();
}

export default function Emojis() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [mode, setMode] = useState<"single" | "bulk">("single");
  const [form, setForm] = useState({ label: "", customEmojiId: "", symbol: "", category: "general" });
  const [bulkText, setBulkText] = useState("");
  const [bulkCategory, setBulkCategory] = useState("products");
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [resolving, setResolving] = useState(false);
  const [livePreview, setLivePreview] = useState<ResolvedPreview | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const q = useQuery({
    queryKey: TG_EMOJIS_QUERY_KEY,
    queryFn: fetchTelegramEmojis,
  });

  // Auto-resolve Telegram Custom Emoji ID as soon as Admin pastes/enters a 10-25 digit ID
  useEffect(() => {
    const cleanId = extractEmojiId(form.customEmojiId);
    if (!/^\d{10,25}$/.test(cleanId)) {
      setLivePreview(null);
      setLookupError(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setResolving(true);
      setLookupError(null);
      try {
        const res = await fetch("/api/telegram-emojis/resolve", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ customEmojiId: cleanId }),
        });
        if (!res.ok) throw new Error("Lookup failed");
        const data = (await res.json()) as { resolved?: ResolvedPreview[] };
        const hit = data.resolved?.[0] ?? null;
        if (!cancelled) {
          setLivePreview(hit);
          if (hit) {
            setForm((prev) => ({
              ...prev,
              symbol: prev.symbol.trim() ? prev.symbol : (hit.emoji ?? "★"),
              label: prev.label.trim()
                ? prev.label
                : hit.setName
                  ? `${hit.emoji ?? ""} ${hit.setName}`.trim()
                  : hit.emoji ?? prev.label,
            }));
          } else {
            setLookupError("ID not found on Telegram — check the 19-digit ID or BotFather token.");
          }
        }
      } catch {
        if (!cancelled) setLookupError("Could not reach Telegram lookup.");
      } finally {
        if (!cancelled) setResolving(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [form.customEmojiId]);

  const addSingle = useMutation({
    mutationFn: async () => {
      const cleanId = /^\d{10,25}$/.test(extractEmojiId(form.customEmojiId))
        ? extractEmojiId(form.customEmojiId)
        : form.customEmojiId.trim() || null;
      const res = await fetch("/api/telegram-emojis", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: form.label.trim(),
          symbol: form.symbol.trim() || livePreview?.emoji || "★",
          customEmojiId: cleanId,
          category: form.category,
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: TG_EMOJIS_QUERY_KEY });
      setForm({ label: "", customEmojiId: "", symbol: "", category: form.category });
      setLivePreview(null);
      setLookupError(null);
      toast({ title: "Telegram emoji saved to library" });
    },
    onError: () => toast({ title: "Could not save emoji", variant: "destructive" }),
  });

  const addBulk = useMutation({
    mutationFn: async () => {
      const lines = bulkText
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      const items = lines
        .filter((line) => !/^list of emoji/i.test(line) && !line.endsWith(":"))
        .map((line) => {
          const parts = line.split("|").map((p) => p.trim());
          if (parts.length === 1) {
            const maybeId = extractEmojiId(parts[0]);
            const isNumericId = /^\d{10,25}$/.test(maybeId);
            return {
              label: isNumericId ? "" : parts[0],
              customEmojiId: isNumericId ? maybeId : null,
              symbol: isNumericId ? "" : parts[0],
              category: bulkCategory,
            };
          }
          return {
            label: parts[0] || "",
            customEmojiId: parts[1] ? extractEmojiId(parts[1]) : null,
            symbol: parts[2] || "",
            category: bulkCategory,
          };
        });
      const res = await fetch("/api/telegram-emojis", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      if (!res.ok) throw new Error(await res.text());
      const skipped = Number(res.headers.get("X-Skipped-Duplicates") || "0");
      const created = await res.json();
      return { created, skipped };
    },
    onSuccess: ({ created, skipped }) => {
      qc.invalidateQueries({ queryKey: TG_EMOJIS_QUERY_KEY });
      setBulkText("");
      const count = Array.isArray(created) ? created.length : 1;
      toast({
        title: `Saved ${count} unique Telegram emojis`,
        description: skipped > 0 ? `${skipped} duplicate emoji ID(s) auto-filtered & skipped.` : undefined,
      });
    },
    onError: () => toast({ title: "Bulk import failed", variant: "destructive" }),
  });

  const deduplicate = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/telegram-emojis/deduplicate", {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Deduplicate failed");
      return res.json() as Promise<{ removedDuplicates: number; remaining: number }>;
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: TG_EMOJIS_QUERY_KEY });
      toast({
        title:
          r.removedDuplicates > 0
            ? `Cleaned ${r.removedDuplicates} duplicate emoji ID(s)`
            : "No duplicate emoji IDs found — vault is clean",
        description: `${r.remaining} unique emojis remaining.`,
      });
    },
  });

  const clearAll = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/telegram-emojis/clear-all", {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Clear all failed");
      return res.json() as Promise<{ cleared: number }>;
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: TG_EMOJIS_QUERY_KEY });
      toast({ title: `Cleared all ${r.cleared} emojis — ready to start fresh` });
    },
  });

  const del = useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(`/api/telegram-emojis/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Delete failed");
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: TG_EMOJIS_QUERY_KEY });
      toast({ title: "Emoji removed" });
    },
  });

  const attachImage = useMutation({
    mutationFn: async ({ id, dataUrl }: { id: number; dataUrl: string }) => {
      const res = await fetch(`/api/telegram-emojis/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customImageUrl: dataUrl }),
      });
      if (!res.ok) throw new Error("Image update failed");
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: TG_EMOJIS_QUERY_KEY });
      toast({ title: "Custom emoji image saved" });
    },
  });

  const handleUploadCardImage = (id: number, file?: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        attachImage.mutate({ id, dataUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const [syncWarning, setSyncWarning] = useState<string | null>(null);

  const syncAll = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/telegram-emojis/sync-all", {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Sync failed");
      return res.json() as Promise<{
        cleanedHeaders: number;
        extractedIds: number;
        resolvedFromTelegram: number;
        updatedCount: number;
        botTokenValid?: boolean;
        error?: string | null;
      }>;
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: TG_EMOJIS_QUERY_KEY });
      if (r.botTokenValid === false || r.error) {
        setSyncWarning(r.error ?? "BotFather token was rejected by Telegram.");
      } else {
        setSyncWarning(null);
      }
      toast({
        title: `Auto-filtered ${r.extractedIds} IDs (${r.resolvedFromTelegram} detected on Telegram)`,
        description: r.error ?? (r.cleanedHeaders > 0 ? `Removed ${r.cleanedHeaders} header line(s).` : undefined),
      });
    },
  });

  const copy = (key: string, text: string, msg: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1400);
    toast({ title: msg });
  };

  const list = q.data ?? [];
  const extractedSearchId = extractEmojiId(search);
  const filtered = list.filter((e) => {
    if (catFilter !== "all" && e.category !== catFilter) return false;
    if (!search.trim()) return true;
    const s = search.toLowerCase();
    return (
      e.label.toLowerCase().includes(s) ||
      (e.customEmojiId ?? "").toLowerCase().includes(s) ||
      (extractedSearchId.length >= 4 && (e.customEmojiId ?? "").includes(extractedSearchId)) ||
      (e.setName ?? "").toLowerCase().includes(s) ||
      e.symbol.toLowerCase().includes(s) ||
      e.category.toLowerCase().includes(s)
    );
  });

  const premiumCount = list.filter((e) => Boolean(e.customEmojiId)).length;
  const unresolvedCount = list.filter((e) => e.customEmojiId && !e.previewFileId && !e.customImageUrl).length;

  return (
    <div>
      <PageHeader kicker="Telegram Assets" title="All TG Emojis">
        <Btn
          variant="outline"
          onClick={() => deduplicate.mutate()}
          disabled={deduplicate.isPending}
          data-testid="button-dedupe-tg-emojis"
        >
          <Sparkles className="h-4 w-4" />
          {deduplicate.isPending ? "Cleaning..." : "Clean Duplicates"}
        </Btn>
        <Btn
          variant="outline"
          className="text-destructive"
          onClick={() => confirm("Remove ALL stored emojis and start completely fresh?") && clearAll.mutate()}
          disabled={clearAll.isPending || list.length === 0}
          data-testid="button-clear-all-tg-emojis"
        >
          <Trash2 className="h-4 w-4" />
          Clear All
        </Btn>
        <Btn variant="outline" onClick={() => syncAll.mutate()} disabled={syncAll.isPending} data-testid="button-sync-all-tg-emojis">
          <RefreshCw className={`h-4 w-4 ${syncAll.isPending ? "animate-spin" : ""}`} />
          {syncAll.isPending ? "Syncing..." : "Auto-Filter & Detect All"}
        </Btn>
        <Seg
          testId="seg-emoji-add-mode"
          value={mode}
          onChange={(v) => setMode(v as "single" | "bulk")}
          options={[
            { value: "single", label: "Single add" },
            { value: "bulk", label: "Bulk import" },
          ]}
        />
      </PageHeader>

      {(syncWarning || unresolvedCount > 0) && (
        <div className="mb-4 rounded-xl border border-accent/35 bg-accent/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-foreground">
            <AlertTriangle className="h-4 w-4 text-accent shrink-0" />
            <span>
              {syncWarning ||
                `${unresolvedCount} Telegram emoji IDs need your real @BotFather token in System Settings to auto-fetch their exact visual images (or upload an image on any card below).`}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link href="/settings" className="rounded-md bg-accent text-accent-foreground px-3 py-1.5 font-semibold hover:opacity-90">
              Set Bot Token
            </Link>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Stat tone="ink" label="Total stored emojis" value={list.length} sub="Synced to all admin text boxes" />
        <Stat tone="green" label="Premium TG IDs" value={premiumCount} sub="Auto-resolved via Telegram API" />
        <Stat tone="gold" label="Unicode symbols" value={list.length - premiumCount} sub="Standard inline symbols" />
        <Stat label="Categories used" value={new Set(list.map((e) => e.category)).size} sub="Organized for quick reuse" />
      </div>

      <div className="grid lg:grid-cols-[380px_1fr] gap-4">
        <Panel
          title={
            <span className="flex items-center gap-2">
              {mode === "single" ? <Plus className="h-4 w-4 text-primary" /> : <Upload className="h-4 w-4 text-accent" />}
              {mode === "single" ? "Store Telegram Emoji ID" : "Bulk Import Emoji IDs"}
            </span>
          }
        >
          {mode === "single" ? (
            <div className="space-y-3">
              <Field
                label="Telegram Premium Custom Emoji ID"
                hint="Paste any 19-digit ID — we auto-detect the exact emoji & pack name live"
              >
                <input
                  className={inputCls + " num text-xs"}
                  placeholder="e.g. 5368324170671202286"
                  value={form.customEmojiId}
                  onChange={(e) => setForm({ ...form, customEmojiId: e.target.value })}
                  data-testid="input-tg-emoji-id"
                />
              </Field>

              {(resolving || livePreview || lookupError) && (
                <div
                  className="rounded-lg border border-border bg-background/80 p-2.5 flex items-center gap-3"
                  data-testid="card-emoji-auto-preview"
                >
                  {resolving ? (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin text-primary" />
                      Detecting emoji from Telegram...
                    </div>
                  ) : livePreview ? (
                    <>
                      <EmojiVisual
                        size="lg"
                        symbol={livePreview.emoji ?? "★"}
                        previewFileId={livePreview.previewFileId}
                        mediaType={livePreview.mediaType}
                        label={livePreview.setName ?? "Telegram Emoji"}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-primary">
                          Detected: {livePreview.emoji ?? "Custom Emoji"}
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate">
                          {livePreview.setName ? `Pack: ${livePreview.setName}` : "Telegram Custom Emoji"}
                          {livePreview.isAnimated ? " · Animated" : livePreview.isVideo ? " · Video" : " · Static"}
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="text-xs text-accent">{lookupError}</div>
                  )}
                </div>
              )}

              <Field label="Emoji name / label" hint="Auto-filled from Telegram pack, or type your own name">
                <input
                  className={inputCls}
                  placeholder="e.g. Verified Check"
                  value={form.label}
                  onChange={(e) => setForm({ ...form, label: e.target.value })}
                  data-testid="input-tg-emoji-label"
                />
              </Field>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Detected / fallback symbol" hint="Auto-filled when ID is resolved">
                  <input
                    className={inputCls}
                    placeholder="★"
                    value={form.symbol}
                    onChange={(e) => setForm({ ...form, symbol: e.target.value })}
                    data-testid="input-tg-emoji-symbol"
                  />
                </Field>
                <Field label="Category">
                  <select
                    className={selectCls}
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    data-testid="select-tg-emoji-category"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <Btn
                className="w-full"
                disabled={(!form.label.trim() && !form.customEmojiId.trim() && !form.symbol.trim()) || addSingle.isPending}
                onClick={() => addSingle.mutate()}
                data-testid="button-save-tg-emoji"
              >
                <Sparkles className="h-4 w-4" />
                {addSingle.isPending ? "Saving..." : "Save to All TG Emojis"}
              </Btn>
            </div>
          ) : (
            <div className="space-y-3">
              <Field label="Default category">
                <select className={selectCls} value={bulkCategory} onChange={(e) => setBulkCategory(e.target.value)}>
                  {CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>{c.label}</option>
                  ))}
                </select>
              </Field>
              <Field
                label="Paste Emoji IDs (one per line)"
                hint="Raw 19-digit IDs are auto-resolved via Telegram to detect each emoji & pack name"
              >
                <textarea
                  rows={6}
                  className={inputCls + " h-auto py-2 num text-xs"}
                  placeholder={"5368324170671202286\n5368324170671202290\nNetflix | 5368324170671202299"}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  data-testid="input-tg-emoji-bulk"
                />
              </Field>
              <Btn
                variant="gold"
                className="w-full"
                disabled={!bulkText.trim() || addBulk.isPending}
                onClick={() => addBulk.mutate()}
                data-testid="button-bulk-save-tg-emoji"
              >
                <Upload className="h-4 w-4" />
                {addBulk.isPending ? "Auto-detecting & Importing..." : "Auto-Detect & Import All"}
              </Btn>
            </div>
          )}
        </Panel>

        <Panel
          title="Stored Telegram Emoji Vault"
          action={
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                <input
                  className={inputCls + " pl-8 h-8 w-48"}
                  placeholder="Paste ID, pack, or name"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  data-testid="input-search-tg-emojis"
                />
              </div>
              <select
                className={selectCls + " h-8 w-36"}
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                data-testid="select-filter-tg-emojis"
              >
                <option value="all">All categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </div>
          }
        >
          {q.isLoading ? (
            <Rows n={5} />
          ) : filtered.length === 0 ? (
            <Empty
              title={search.trim() ? "No matching emoji ID found" : "No Telegram emojis stored yet"}
              hint={
                search.trim()
                  ? "Paste this ID into the Store Telegram Emoji ID box on the left to auto-detect which emoji it is."
                  : "Paste your Telegram Premium Custom Emoji IDs on the left. We automatically detect each emoji, show its preview, and sync it under every Admin text box."
              }
            />
          ) : (
            <div className="grid sm:grid-cols-2 gap-2.5" data-testid="grid-tg-emojis">
              {filtered.map((e) => {
                const token = e.customEmojiId ? `[tg:${e.customEmojiId}|${e.symbol}]` : e.symbol;
                return (
                  <div
                    key={e.id}
                    className="rounded-lg border border-border bg-background/70 p-3 flex flex-col gap-2"
                    data-testid={`card-tg-emoji-${e.id}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <EmojiVisual
                          size="lg"
                          symbol={e.symbol}
                          previewFileId={e.previewFileId}
                          mediaType={e.mediaType}
                          customImageUrl={e.customImageUrl}
                          label={e.label}
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-sm truncate">{e.label}</div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            <Tag>{e.category}</Tag>
                            {e.setName && (
                              <span className="text-[10px] text-muted-foreground truncate max-w-[110px]">
                                {e.setName}
                              </span>
                            )}
                            {e.customEmojiId && (
                              <span className="num text-[10px] rounded bg-primary/15 text-primary px-1.5 py-0.5 font-semibold">
                                TG
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <label
                          title="Upload custom emoji image (.png / .webp / .gif)"
                          className="p-1.5 rounded text-muted-foreground hover:text-primary hover:bg-primary/10 transition cursor-pointer"
                        >
                          <ImagePlus className="h-3.5 w-3.5" />
                          <input
                            type="file"
                            accept="image/png,image/webp,image/gif,image/jpeg"
                            className="hidden"
                            onChange={(ev) => handleUploadCardImage(e.id, ev.target.files?.[0])}
                          />
                        </label>
                        <button
                          type="button"
                          aria-label={`Delete ${e.label}`}
                          onClick={() => del.mutate(e.id)}
                          className="p-1.5 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition"
                          data-testid={`button-delete-tg-emoji-${e.id}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {e.customEmojiId && (
                      <div className="rounded bg-card border border-border px-2.5 py-1.5 flex items-center justify-between gap-2">
                        <span className="num text-[11px] text-muted-foreground truncate">{e.customEmojiId}</span>
                        <button
                          type="button"
                          onClick={() => copy(`id-${e.id}`, e.customEmojiId!, "Emoji ID copied")}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:opacity-80 shrink-0"
                        >
                          {copiedKey === `id-${e.id}` ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          ID
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => copy(`tok-${e.id}`, token, "Inline token copied")}
                      className="rounded border border-border bg-secondary/50 hover:bg-secondary px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] transition"
                    >
                      <span className="num text-muted-foreground truncate">{token}</span>
                      <span className="inline-flex items-center gap-1 font-medium text-foreground shrink-0">
                        {copiedKey === `tok-${e.id}` ? <Check className="h-3 w-3 text-primary" /> : <Copy className="h-3 w-3" />}
                        Token
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
