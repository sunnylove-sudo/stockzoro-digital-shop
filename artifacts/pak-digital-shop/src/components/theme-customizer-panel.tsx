import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Palette, RotateCcw, Save, Check, Sparkles } from "lucide-react";
import { Panel, Btn, Field, inputCls } from "@/components/kit";
import {
  applyStoreTheme,
  CUSTOMIZATION_QUERY_KEY,
  DEFAULT_THEME_CONFIG,
  fetchStoreCustomization,
  saveStoreCustomization,
  THEME_PRESETS,
  type StoreThemeConfig,
} from "@/lib/theme-engine";
import { useToast } from "@/hooks/use-toast";

export function ThemeCustomizerPanel({ storeName }: { storeName: string }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const q = useQuery({
    queryKey: CUSTOMIZATION_QUERY_KEY,
    queryFn: fetchStoreCustomization,
  });

  const [draft, setDraft] = useState<StoreThemeConfig>(DEFAULT_THEME_CONFIG);
  const [initialized, setInitialized] = useState(false);
  const [savedOk, setSavedOk] = useState(false);

  useEffect(() => {
    if (q.data?.theme && !initialized) {
      setDraft(q.data.theme);
      setInitialized(true);
    }
  }, [q.data?.theme, initialized]);

  const saveMut = useMutation({
    mutationFn: (theme: StoreThemeConfig) => saveStoreCustomization({ theme }),
    onSuccess: (data) => {
      qc.setQueryData(CUSTOMIZATION_QUERY_KEY, data);
      applyStoreTheme(data.theme);
      setSavedOk(true);
      setTimeout(() => setSavedOk(false), 1600);
      toast({ title: "Custom theme colors saved & applied across site" });
    },
  });

  const updateColor = (key: keyof StoreThemeConfig, val: string) => {
    const next = { ...draft, [key]: val, presetName: key === "presetName" ? val : "Custom" };
    setDraft(next);
    applyStoreTheme(next);
  };

  const applyPreset = (preset: StoreThemeConfig) => {
    setDraft(preset);
    applyStoreTheme(preset);
  };

  const resetDefault = () => {
    setDraft(DEFAULT_THEME_CONFIG);
    applyStoreTheme(DEFAULT_THEME_CONFIG);
    saveMut.mutate(DEFAULT_THEME_CONFIG);
  };

  const colorFields: Array<{ key: keyof StoreThemeConfig; label: string; desc: string }> = [
    { key: "primaryHex", label: "Primary Button & Brand Color", desc: "Buttons, active tabs, live indicators" },
    { key: "accentHex", label: "Accent & Highlight Color", desc: "Badges, highlights, secondary actions" },
    { key: "backgroundHex", label: "Page Background Color", desc: "Main obsidian canvas background" },
    { key: "cardHex", label: "Card & Panel Surface Color", desc: "Containers, modals, input boxes" },
    { key: "foregroundHex", label: "Main Text Color", desc: "Headings and primary labels" },
  ];

  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <Palette className="h-4 w-4 text-primary" />
          Website Theme & Custom Colors (Live Preview)
        </span>
      }
      action={
        <div className="flex items-center gap-2">
          <Btn
            type="button"
            variant="outline"
            className="h-8 px-2.5 text-xs"
            onClick={resetDefault}
            disabled={saveMut.isPending}
            data-testid="button-reset-theme"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </Btn>
          <Btn
            type="button"
            className="h-8 px-3 text-xs"
            variant={savedOk ? "gold" : "primary"}
            onClick={() => saveMut.mutate(draft)}
            disabled={saveMut.isPending}
            data-testid="button-save-theme"
          >
            {savedOk ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
            {savedOk ? "Theme Saved" : "Save Theme"}
          </Btn>
        </div>
      }
    >
      <div className="space-y-4">
        <div>
          <div className="text-xs font-semibold text-muted-foreground mb-2">
            Quick 1-Click Color Presets
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {THEME_PRESETS.map((p) => {
              const active =
                draft.primaryHex.toLowerCase() === p.primaryHex.toLowerCase() &&
                draft.backgroundHex.toLowerCase() === p.backgroundHex.toLowerCase();
              return (
                <button
                  key={p.presetName}
                  type="button"
                  onClick={() => applyPreset(p)}
                  data-testid={`preset-${p.presetName.toLowerCase().replace(/\s+/g, "-")}`}
                  className={`rounded-lg border p-2 text-left transition ${
                    active
                      ? "border-primary bg-primary/10"
                      : "border-border bg-background/60 hover:border-primary/40"
                  }`}
                >
                  <div className="flex items-center gap-1 mb-1.5">
                    <span className="h-4 w-4 rounded-full border border-white/15" style={{ background: p.backgroundHex }} />
                    <span className="h-4 w-4 rounded-full border border-white/15" style={{ background: p.cardHex }} />
                    <span className="h-4 w-4 rounded-full border border-white/15" style={{ background: p.primaryHex }} />
                    <span className="h-4 w-4 rounded-full border border-white/15" style={{ background: p.accentHex }} />
                  </div>
                  <div className="text-[11px] font-semibold truncate">{p.presetName}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid lg:grid-cols-[1.2fr_1fr] gap-4">
          <div className="grid sm:grid-cols-2 gap-3">
            {colorFields.map(({ key, label, desc }) => (
              <Field key={key} label={label} hint={desc}>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={draft[key]}
                    onChange={(e) => updateColor(key, e.target.value)}
                    className="h-9 w-11 rounded-md border border-input bg-card p-0.5 cursor-pointer shrink-0"
                    data-testid={`color-picker-${key}`}
                  />
                  <input
                    type="text"
                    value={draft[key]}
                    onChange={(e) => updateColor(key, e.target.value)}
                    className={inputCls + " num text-xs uppercase"}
                    maxLength={7}
                    data-testid={`color-hex-${key}`}
                  />
                </div>
              </Field>
            ))}
          </div>

          {/* Live Preview Card showing exact chosen colors */}
          <div
            className="rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors"
            style={{
              backgroundColor: draft.backgroundHex,
              color: draft.foregroundHex,
              borderColor: `${draft.primaryHex}40`,
            }}
            data-testid="theme-live-preview"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  className="h-7 w-7 rounded-lg flex items-center justify-center text-xs font-bold"
                  style={{ backgroundColor: draft.primaryHex, color: draft.backgroundHex }}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                </span>
                <div>
                  <div className="text-xs font-bold leading-tight">{storeName || "Pak Digital Shop"}</div>
                  <div className="text-[10px] opacity-65">Live Theme Preview · {draft.presetName}</div>
                </div>
              </div>
              <span
                className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                style={{
                  backgroundColor: `${draft.accentHex}24`,
                  color: draft.accentHex,
                  border: `1px solid ${draft.accentHex}55`,
                }}
              >
                0% FEE
              </span>
            </div>

            <div
              className="rounded-lg p-3 border space-y-2"
              style={{
                backgroundColor: draft.cardHex,
                borderColor: `${draft.foregroundHex}18`,
              }}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold">Instant Digital Product</span>
                <span className="font-mono font-bold" style={{ color: draft.accentHex }}>
                  $12.00 USDT
                </span>
              </div>
              <div className="text-[11px] opacity-70">
                Preview how your cards, headings, accent tags, and buttons will appear to visitors.
              </div>
              <div className="flex items-center gap-2 pt-1">
                <span
                  className="inline-flex items-center justify-center rounded-md px-3 py-1.5 text-[11px] font-semibold"
                  style={{ backgroundColor: draft.primaryHex, color: draft.backgroundHex }}
                >
                  Primary Action
                </span>
                <span
                  className="inline-flex items-center justify-center rounded-md px-3 py-1.5 text-[11px] font-semibold border"
                  style={{ borderColor: `${draft.accentHex}66`, color: draft.accentHex }}
                >
                  Accent Button
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Panel>
  );
}
