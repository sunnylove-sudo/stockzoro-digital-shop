import { useState, type RefObject } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, CornerDownLeft, Type, Search, Eye } from "lucide-react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";
import { fetchTelegramEmojis, TG_EMOJIS_QUERY_KEY, type TelegramEmojiRecord } from "@/pages/emojis";
import { EmojiVisual, TelegramRichText } from "@/components/emoji-visual";
import type { EmojiRichInputHandle } from "@/components/emoji-rich-input";
import { SECRET_ADMIN_BASE } from "@/lib/theme-engine";

const QUICK_FALLBACKS: Array<{
  id: string;
  label: string;
  symbol: string;
  customEmojiId?: string | null;
  previewFileId?: string | null;
  mediaType?: string | null;
  customImageUrl?: string | null;
}> = [
  { id: "fb1", label: "Check", symbol: "✓" },
  { id: "fb2", label: "Star", symbol: "★" },
  { id: "fb3", label: "Bolt", symbol: "⚡" },
  { id: "fb4", label: "Spark", symbol: "✦" },
  { id: "fb5", label: "Arrow", symbol: "▸" },
  { id: "fb6", label: "Diamond", symbol: "◆" },
];

export function EmojiInsertBar({
  value,
  onChange,
  textareaRef,
  richInputRef,
  hidePreview = false,
  testIdPrefix = "emoji-bar",
}: {
  value: string;
  onChange: (next: string) => void;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  richInputRef?: RefObject<EmojiRichInputHandle | null>;
  hidePreview?: boolean;
  testIdPrefix?: string;
}) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<"cursor" | "newline">("cursor");
  const [adding, setAdding] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState("");
  const [draft, setDraft] = useState({ label: "", symbol: "", customEmojiId: "" });

  const q = useQuery({
    queryKey: TG_EMOJIS_QUERY_KEY,
    queryFn: fetchTelegramEmojis,
  });

  const addEmoji = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/telegram-emojis", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: draft.label.trim() || undefined,
          symbol: draft.symbol.trim() || "★",
          customEmojiId: draft.customEmojiId.trim() || null,
          category: "general",
        }),
      });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: TG_EMOJIS_QUERY_KEY });
      setDraft({ label: "", symbol: "", customEmojiId: "" });
      setAdding(false);
    },
  });

  const stored: TelegramEmojiRecord[] = q.data ?? [];
  const baseItems = stored.length > 0 ? stored : QUICK_FALLBACKS;
  const items = filter.trim()
    ? baseItems.filter((e) => {
        const s = filter.toLowerCase();
        return (
          e.label.toLowerCase().includes(s) ||
          (e.customEmojiId ?? "").includes(filter.trim()) ||
          e.symbol.toLowerCase().includes(s)
        );
      })
    : baseItems;

  const insert = (e: { symbol: string; customEmojiId?: string | null }) => {
    const safeSym = e.symbol && e.symbol.trim() !== "★" ? e.symbol.trim() : "⭐";
    const token = e.customEmojiId?.trim()
      ? `[tg:${e.customEmojiId.trim()}|${safeSym}]`
      : safeSym;

    if (richInputRef?.current) {
      richInputRef.current.insertToken(token, mode);
      return;
    }

    if (mode === "newline") {
      const sep = value.length > 0 && !value.endsWith("\n") ? "\n" : "";
      onChange(`${value}${sep}${token} `);
      return;
    }

    const el = textareaRef?.current;
    if (el && typeof el.selectionStart === "number") {
      const start = el.selectionStart;
      const end = el.selectionEnd ?? start;
      const next = `${value.slice(0, start)}${token}${value.slice(end)}`;
      onChange(next);
      requestAnimationFrame(() => {
        el.focus();
        const pos = start + token.length;
        el.setSelectionRange(pos, pos);
      });
    } else {
      onChange(`${value}${value && !value.endsWith(" ") ? " " : ""}${token}`);
    }
  };

  return (
    <div className="mt-1.5 rounded-lg border border-border bg-background/70 p-2.5 space-y-2.5" data-testid={testIdPrefix}>
      {/* Visual Confirmation Preview — shown for plain textareas (EmojiRichInput renders its own inline preview) */}
      {!hidePreview && !richInputRef && value.trim().length > 0 && (
        <div
          className="rounded-lg border border-primary/25 bg-card px-3 py-2.5 text-sm"
          data-testid={`${testIdPrefix}-visual-preview`}
        >
          <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-primary font-semibold mb-1.5">
            <Eye className="h-3 w-3" /> Live Visual Confirmation (Exact Telegram View)
          </div>
          <div className="text-foreground">
            <TelegramRichText text={value} emojis={stored} />
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="text-muted-foreground font-medium">
          Tap an emoji image to insert {mode === "cursor" ? "at cursor (start / middle)" : "on new line below"} ·{" "}
          <Link href={`${SECRET_ADMIN_BASE}/emojis`} className="underline text-primary hover:opacity-80">
            All TG Emojis ({stored.length})
          </Link>
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => setMode("cursor")}
            className={cn(
              "inline-flex items-center gap-1 rounded px-2 py-0.5 border text-[10.5px] font-medium transition",
              mode === "cursor"
                ? "border-primary/40 bg-primary/15 text-primary"
                : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            <Type className="h-3 w-3" /> At cursor
          </button>
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => setMode("newline")}
            className={cn(
              "inline-flex items-center gap-1 rounded px-2 py-0.5 border text-[10.5px] font-medium transition",
              mode === "newline"
                ? "border-accent/40 bg-accent/15 text-accent"
                : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            <CornerDownLeft className="h-3 w-3" /> Below line
          </button>
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            data-testid={`${testIdPrefix}-add-toggle`}
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 border border-border text-[10.5px] font-medium text-foreground hover:bg-secondary transition"
          >
            <Plus className="h-3 w-3" /> Add
          </button>
        </div>
      </div>

      {stored.length > 10 && (
        <div className="relative">
          <Search className="h-3 w-3 absolute left-2 top-2 text-muted-foreground" />
          <input
            className="w-full h-7 rounded border border-input bg-card pl-7 pr-2 text-xs"
            placeholder="Search emojis by name, pack, or ID..."
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
      )}

      {/* Clean Visual Emoji Image Grid — shows ALL stored emojis, click any image to insert */}
      <div className="space-y-1.5">
        <div
          className={cn(
            "flex flex-wrap gap-1.5 pr-1",
            expanded ? "max-h-[460px] overflow-y-auto" : "max-h-56 overflow-y-auto",
          )}
        >
          {items.map((e) => (
            <button
              key={e.id}
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => insert(e)}
              title={e.customEmojiId ? `${e.label} (${e.customEmojiId})` : e.label}
              className="h-9 w-9 rounded-lg border border-border bg-card hover:border-primary/50 hover:bg-secondary/80 transition flex items-center justify-center touch-manipulation"
            >
              <EmojiVisual
                size="sm"
                symbol={e.symbol}
                previewFileId={e.previewFileId}
                mediaType={e.mediaType}
                customImageUrl={e.customImageUrl}
                label={e.label}
              />
            </button>
          ))}
        </div>
        {items.length > 24 && (
          <div className="flex items-center justify-between text-[10.5px] text-muted-foreground pt-0.5">
            <span>Showing all {items.length} emojis</span>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="text-primary hover:underline font-medium"
            >
              {expanded ? "Compact view" : `Expand all (${items.length})`}
            </button>
          </div>
        )}
      </div>

      {adding && (
        <div className="grid sm:grid-cols-[1fr_90px_1.4fr_auto] gap-1.5 pt-2 border-t border-border">
          <input
            className="h-7 rounded border border-input bg-card px-2 text-xs"
            placeholder="Label (e.g. Fire)"
            value={draft.label}
            onChange={(e) => setDraft({ ...draft, label: e.target.value })}
          />
          <input
            className="h-7 rounded border border-input bg-card px-2 text-xs"
            placeholder="Symbol"
            value={draft.symbol}
            onChange={(e) => setDraft({ ...draft, symbol: e.target.value })}
          />
          <input
            className="h-7 rounded border border-input bg-card px-2 text-xs num"
            placeholder="Telegram Emoji ID (optional)"
            value={draft.customEmojiId}
            onChange={(e) => setDraft({ ...draft, customEmojiId: e.target.value })}
          />
          <button
            type="button"
            disabled={(!draft.symbol.trim() && !draft.customEmojiId.trim()) || addEmoji.isPending}
            onClick={() => addEmoji.mutate()}
            className="h-7 px-2.5 rounded bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-40"
          >
            Save
          </button>
        </div>
      )}
    </div>
  );
}
