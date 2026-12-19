import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { TelegramEmojiRecord } from "@/pages/emojis";

export function EmojiVisual({
  symbol,
  previewFileId,
  mediaType,
  customImageUrl,
  label,
  size = "md",
  inline = false,
}: {
  symbol: string;
  previewFileId?: string | null;
  mediaType?: string | null;
  customImageUrl?: string | null;
  label?: string;
  size?: "xs" | "sm" | "md" | "lg";
  inline?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [inView, setInView] = useState(inline);
  const hostRef = useRef<HTMLDivElement & HTMLSpanElement>(null);

  const src =
    customImageUrl?.trim() ||
    (previewFileId ? `/api/telegram-emojis/file/${encodeURIComponent(previewFileId)}` : null);

  const isVideo =
    !customImageUrl &&
    (mediaType === "webm" || Boolean(src && src.toLowerCase().endsWith(".webm")));

  useEffect(() => {
    if (inline || !src) {
      setInView(true);
      return;
    }
    const node = hostRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (isVideo) {
          setInView(entry.isIntersecting);
        } else if (entry.isIntersecting) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [inline, isVideo, src]);

  const boxCls =
    size === "xs"
      ? "h-5 w-5 text-sm"
      : size === "sm"
        ? "h-[22px] w-[22px] text-base"
        : size === "lg"
          ? "h-12 w-12 text-2xl rounded-lg border border-border bg-card"
          : "h-9 w-9 text-lg rounded-lg border border-border bg-card";

  const mediaCls =
    size === "xs"
      ? "h-5 w-5"
      : size === "sm"
        ? "h-[22px] w-[22px]"
        : size === "lg"
          ? "h-10 w-10"
          : "h-7 w-7";

  const showMedia = Boolean(src && !failed && inView);
  const fallbackSymbol = symbol && symbol !== "★" ? symbol : "⭐";

  const inner = (
    <>
      {(!showMedia || !loaded) && (
        <span className="leading-none">{fallbackSymbol}</span>
      )}
      {showMedia &&
        (isVideo ? (
          <video
            src={src!}
            autoPlay
            loop
            muted
            playsInline
            preload="metadata"
            className={cn(mediaCls, "object-contain", !loaded && "absolute opacity-0 pointer-events-none")}
            onLoadedData={() => setLoaded(true)}
            onError={() => setFailed(true)}
          />
        ) : (
          <img
            src={src!}
            alt={label ?? fallbackSymbol}
            loading="lazy"
            className={cn(mediaCls, "object-contain", !loaded && "absolute opacity-0 pointer-events-none")}
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
          />
        ))}
    </>
  );

  const sharedClass = cn(
    "relative",
    inline ? "inline-flex align-middle mx-0.5 -mt-0.5" : "flex shrink-0",
    "items-center justify-center overflow-hidden select-none",
    boxCls,
  );

  if (inline) {
    return (
      <span ref={hostRef} className={sharedClass} title={label}>
        {inner}
      </span>
    );
  }

  return (
    <div ref={hostRef} className={sharedClass} title={label}>
      {inner}
    </div>
  );
}

export function hasInlineTgEmoji(text: string): boolean {
  return /\[tg:\d{10,25}(?:\|[^\]]+)?\]|<tg-emoji\s+emoji-id="\d{10,25}">/.test(text);
}

export function formatPlainEmojiText(
  text: string,
  emojis?: TelegramEmojiRecord[],
): string {
  const byId = new Map<string, TelegramEmojiRecord>();
  for (const e of emojis ?? []) {
    if (e.customEmojiId) byId.set(e.customEmojiId, e);
  }
  return text
    .replace(
      /\[tg:(\d{10,25})(?:\|([^\]]+))?\]|<tg-emoji\s+emoji-id="(\d{10,25})">([^<]*)<\/tg-emoji>/g,
      (_m, id1?: string, fb1?: string, id2?: string, fb2?: string) => {
        const id = id1 || id2 || "";
        const found = byId.get(id);
        const sym =
          (found?.symbol && found.symbol !== "★" ? found.symbol : null) ||
          (fb1 && fb1 !== "★" ? fb1 : null) ||
          (fb2 && fb2 !== "★" ? fb2 : null) ||
          "⭐";
        return `${sym} `;
      },
    )
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Renders any message containing [tg:ID|symbol] or raw <tg-emoji emoji-id="ID">...</tg-emoji>
 * tokens as a full visual Telegram bubble preview with real inline emoji images —
 * zero raw ID numbers shown so visual confirmation is effortless.
 */
export function TelegramRichText({
  text,
  emojis,
}: {
  text: string;
  emojis: TelegramEmojiRecord[];
}) {
  const byId = new Map<string, TelegramEmojiRecord>();
  for (const e of emojis) {
    if (e.customEmojiId) byId.set(e.customEmojiId, e);
  }

  const parts: ReactNode[] = [];
  const regex =
    /\[tg:(\d{10,25})(?:\|([^\]]+))?\]|<tg-emoji\s+emoji-id="(\d{10,25})">([^<]*)<\/tg-emoji>/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const id = match[1] || match[3];
    const fallback = match[2] || match[4] || "★";
    const found = byId.get(id);
    parts.push(
      <EmojiVisual
        key={`tg-${idx++}-${id}`}
        inline
        size="sm"
        symbol={found?.symbol || fallback}
        previewFileId={found?.previewFileId}
        mediaType={found?.mediaType}
        customImageUrl={found?.customImageUrl}
        label={found?.label || "Telegram Emoji"}
      />,
    );
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return <span className="whitespace-pre-wrap break-words leading-relaxed">{parts}</span>;
}
