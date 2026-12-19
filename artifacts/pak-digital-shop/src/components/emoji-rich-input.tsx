import { forwardRef, useImperativeHandle, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Eye } from "lucide-react";
import { cn } from "@/lib/utils";
import { fetchTelegramEmojis, TG_EMOJIS_QUERY_KEY, type TelegramEmojiRecord } from "@/pages/emojis";
import { TelegramRichText } from "@/components/emoji-visual";

export interface EmojiRichInputHandle {
  insertToken: (token: string, mode?: "cursor" | "newline") => void;
  focus: () => void;
}

const HAS_TG_TOKEN_RE = /\[tg:\d{10,25}(?:\|[^\]]+)?\]|<tg-emoji\s+emoji-id="\d{10,25}">/;

export const EmojiRichInput = forwardRef<
  EmojiRichInputHandle,
  {
    value: string;
    onChange: (next: string) => void;
    multiline?: boolean;
    placeholder?: string;
    className?: string;
    minRows?: number;
    "data-testid"?: string;
  }
>(function EmojiRichInput(
  {
    value,
    onChange,
    multiline = false,
    placeholder,
    className,
    minRows = 2,
    "data-testid": testId,
  },
  ref,
) {
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const valueRef = useRef<string>(value);
  valueRef.current = value;

  const selectionRef = useRef<{ start: number; end: number }>({
    start: value.length,
    end: value.length,
  });

  const q = useQuery({
    queryKey: TG_EMOJIS_QUERY_KEY,
    queryFn: fetchTelegramEmojis,
  });
  const emojis: TelegramEmojiRecord[] = q.data ?? [];

  const syncSelection = () => {
    const el = inputRef.current;
    if (!el) return;
    if (typeof el.selectionStart === "number" && typeof el.selectionEnd === "number") {
      selectionRef.current = { start: el.selectionStart, end: el.selectionEnd };
    }
  };

  useImperativeHandle(ref, () => ({
    focus: () => {
      inputRef.current?.focus();
    },
    insertToken: (token: string, mode: "cursor" | "newline" = "cursor") => {
      const el = inputRef.current;
      const current = valueRef.current;

      // Always prefer live selection when element is focused; fallback to last saved caret
      let start = selectionRef.current.start;
      let end = selectionRef.current.end;
      if (
        el &&
        document.activeElement === el &&
        typeof el.selectionStart === "number" &&
        typeof el.selectionEnd === "number"
      ) {
        start = el.selectionStart;
        end = el.selectionEnd;
      }

      // Clamp safely within current string bounds
      start = Math.max(0, Math.min(start, current.length));
      end = Math.max(start, Math.min(end, current.length));

      let next = "";
      let nextCaret = 0;

      if (mode === "newline" && multiline) {
        const prefix = current.length > 0 && !current.endsWith("\n") ? "\n" : "";
        const inserted = `${prefix}${token} `;
        next = `${current}${inserted}`;
        nextCaret = next.length;
      } else {
        const before = current.slice(0, start);
        const after = current.slice(end);
        // Add a clean trailing space after an emoji/token only if next char is non-space text
        const needsTrailingSpace =
          token.startsWith("[tg:") && after.length > 0 && !/^\s/.test(after);
        const inserted = needsTrailingSpace ? `${token} ` : token;
        next = `${before}${inserted}${after}`;
        nextCaret = before.length + inserted.length;
      }

      valueRef.current = next;
      selectionRef.current = { start: nextCaret, end: nextCaret };
      onChange(next);

      requestAnimationFrame(() => {
        const node = inputRef.current;
        if (!node) return;
        node.focus();
        try {
          node.setSelectionRange(nextCaret, nextCaret);
        } catch {
          // ignore if element does not support setSelectionRange
        }
      });
    },
  }));

  const hasPremiumEmoji = HAS_TG_TOKEN_RE.test(value);

  const sharedClassName = cn(
    "w-full rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground leading-relaxed focus:outline-none focus:ring-2 focus:ring-ring/40 focus:border-primary transition placeholder:text-muted-foreground",
    hasPremiumEmoji && "rounded-b-none border-b-0",
    className,
  );

  return (
    <div className="w-full">
      {multiline ? (
        <textarea
          ref={(node) => {
            inputRef.current = node;
          }}
          rows={Math.max(2, minRows)}
          value={value}
          placeholder={placeholder}
          data-testid={testId}
          spellCheck
          onChange={(e) => {
            const next = e.target.value;
            valueRef.current = next;
            selectionRef.current = {
              start: e.target.selectionStart ?? next.length,
              end: e.target.selectionEnd ?? next.length,
            };
            onChange(next);
          }}
          onSelect={syncSelection}
          onKeyUp={syncSelection}
          onClick={syncSelection}
          onFocus={syncSelection}
          onBlur={syncSelection}
          className={cn(sharedClassName, "resize-y min-h-[72px] block")}
        />
      ) : (
        <input
          ref={(node) => {
            inputRef.current = node;
          }}
          type="text"
          value={value}
          placeholder={placeholder}
          data-testid={testId}
          spellCheck
          onChange={(e) => {
            const next = e.target.value.replace(/\r?\n/g, " ");
            valueRef.current = next;
            selectionRef.current = {
              start: e.target.selectionStart ?? next.length,
              end: e.target.selectionEnd ?? next.length,
            };
            onChange(next);
          }}
          onSelect={syncSelection}
          onKeyUp={syncSelection}
          onClick={syncSelection}
          onFocus={syncSelection}
          onBlur={syncSelection}
          className={cn(sharedClassName, "h-10 block")}
        />
      )}

      {/* Unified Live Visual Preview attached directly under the native input whenever premium emojis are present */}
      {hasPremiumEmoji && (
        <div
          className="rounded-b-md border border-input border-t-border/60 bg-secondary/40 px-3 py-2 text-sm text-foreground"
          data-testid={testId ? `${testId}-preview` : undefined}
        >
          <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.12em] text-primary font-semibold mb-1">
            <Eye className="h-3 w-3" /> Live Preview
          </div>
          <div className="whitespace-pre-wrap break-words leading-relaxed">
            <TelegramRichText text={value} emojis={emojis} />
          </div>
        </div>
      )}
    </div>
  );
});
