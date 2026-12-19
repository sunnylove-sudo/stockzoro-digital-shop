import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Product } from "@workspace/api-client-react";
import { Pencil, Save, Sparkles, X } from "lucide-react";
import { Panel, Btn, Field, inputCls, usd, Empty } from "@/components/kit";
import { EmojiRichInput, type EmojiRichInputHandle } from "@/components/emoji-rich-input";
import { EmojiInsertBar } from "@/components/emoji-bar";
import { TelegramRichText } from "@/components/emoji-visual";
import type { TelegramEmojiRecord } from "@/pages/emojis";
import { useToast } from "@/hooks/use-toast";

interface ProductOverride {
  id: number;
  accountId: number;
  productId: number;
  customName: string;
  customDescription: string;
  customEmojiId: string | null;
  customPrice: number | null;
}

function getResellerAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  try {
    const token = localStorage.getItem("pds_tg_webapp_token");
    if (token) headers["Authorization"] = `Bearer ${token}`;
  } catch {
    // ignore
  }
  return headers;
}

export function ResellerCatalogEditor({
  accountId,
  products,
  emojis,
}: {
  accountId: number;
  products: Product[];
  emojis: TelegramEmojiRecord[];
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftDesc, setDraftDesc] = useState("");
  const [draftPrice, setDraftPrice] = useState("");

  const nameRef = useRef<EmojiRichInputHandle>(null);
  const descRef = useRef<EmojiRichInputHandle>(null);

  const overridesQ = useQuery({
    queryKey: ["reseller-overrides", accountId],
    queryFn: async () => {
      const res = await fetch(`/api/reseller/product-overrides?accountId=${accountId}`, {
        credentials: "include",
        headers: getResellerAuthHeaders(),
      });
      if (!res.ok) return [] as ProductOverride[];
      return (await res.json()) as ProductOverride[];
    },
  });

  const overrideMap = new Map((overridesQ.data ?? []).map((o) => [o.productId, o]));

  const saveMut = useMutation({
    mutationFn: async (productId: number) => {
      const res = await fetch("/api/reseller/product-overrides", {
        method: "PUT",
        credentials: "include",
        headers: getResellerAuthHeaders(),
        body: JSON.stringify({
          accountId,
          productId,
          customName: draftName,
          customDescription: draftDesc,
          customPrice: draftPrice.trim() ? Number(draftPrice) : null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((data as { error?: string }).error || "Could not save customization");
      }
      return data as ProductOverride;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["reseller-overrides", accountId] });
      setEditingId(null);
      toast({
        title: "Product & Emojis customized!",
        description: "Your GET /api/v1/reseller/products API now returns your updated name, premium emojis, description & selling price.",
      });
    },
    onError: (err: Error) => {
      toast({ title: "Save failed", description: err.message, variant: "destructive" });
    },
  });

  const activeProducts = products.filter((p) => p.isActive);

  const startEdit = (p: Product) => {
    const ov = overrideMap.get(p.id);
    setEditingId(p.id);
    setDraftName(ov?.customName || p.name);
    setDraftDesc(ov?.customDescription || p.description || "");
    setDraftPrice(ov?.customPrice != null ? String(ov.customPrice) : String(p.retailPrice));
  };

  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" />
          My Product Catalog &amp; Premium Emojis (Synced to Your Reseller API)
        </span>
      }
    >
      <p className="text-xs text-muted-foreground mb-4 leading-relaxed">
        Customize how each product appears in your own bot or storefront. Add <b>Premium Telegram Emojis</b>, edit descriptions, and set your own selling price — your changes automatically appear in <code className="num text-primary">GET /api/v1/reseller/products</code> without affecting the main store.
      </p>

      {activeProducts.length === 0 ? (
        <Empty title="No active products available yet" />
      ) : (
        <div className="space-y-3">
          {activeProducts.map((p) => {
            const ov = overrideMap.get(p.id);
            const isEditing = editingId === p.id;
            const displayName = ov?.customName?.trim() || p.name;
            const displayDesc = ov?.customDescription?.trim() || p.description || "";
            const sellingPrice = ov?.customPrice ?? p.retailPrice;
            const profit = Math.round((sellingPrice - p.wholesalePrice) * 100) / 100;

            return (
              <div
                key={p.id}
                className="rounded-xl border border-border bg-background/60 p-4 space-y-3"
                data-testid={`reseller-custom-product-${p.id}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="font-display font-semibold text-base flex items-center gap-2 flex-wrap">
                      <TelegramRichText text={displayName} emojis={emojis} />
                      {ov && (
                        <span className="rounded-full bg-primary/15 border border-primary/30 px-2 py-0.5 text-[10px] font-bold text-primary">
                          Customized
                        </span>
                      )}
                    </div>
                    {displayDesc && (
                      <div className="text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap">
                        <TelegramRichText text={displayDesc} emojis={emojis} />
                      </div>
                    )}
                    <div className="flex flex-wrap gap-3 pt-1 text-[11px] num text-muted-foreground">
                      <span>Wholesale: <b className="text-foreground">{usd(p.wholesalePrice)}</b></span>
                      <span>My Selling Price: <b className="text-primary">{usd(sellingPrice)}</b></span>
                      <span>Profit / Sale: <b className={profit >= 0 ? "text-primary" : "text-destructive"}>{usd(profit)}</b></span>
                    </div>
                  </div>

                  {!isEditing ? (
                    <Btn
                      type="button"
                      variant="outline"
                      className="h-8 text-xs shrink-0"
                      onClick={() => startEdit(p)}
                      data-testid={`button-customize-product-${p.id}`}
                    >
                      <Pencil className="h-3.5 w-3.5" /> Edit Product &amp; Emojis
                    </Btn>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="rounded-lg p-1.5 text-muted-foreground hover:text-foreground hover:bg-secondary"
                      aria-label="Cancel edit"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {isEditing && (
                  <div className="pt-3 border-t border-border/70 space-y-3">
                    <Field label="Custom Product Name (with Premium Emojis)">
                      <EmojiRichInput
                        ref={nameRef}
                        value={draftName}
                        onChange={setDraftName}
                        placeholder="Product name with premium emojis..."
                      />
                      <EmojiInsertBar
                        value={draftName}
                        onChange={setDraftName}
                        richInputRef={nameRef}
                        hidePreview
                      />
                    </Field>

                    <Field label="Custom Product Description (with Premium Emojis)">
                      <EmojiRichInput
                        ref={descRef}
                        multiline
                        minRows={3}
                        value={draftDesc}
                        onChange={setDraftDesc}
                        placeholder="Custom product details for your customers..."
                      />
                      <EmojiInsertBar
                        value={draftDesc}
                        onChange={setDraftDesc}
                        richInputRef={descRef}
                        hidePreview
                      />
                    </Field>

                    <div className="grid sm:grid-cols-2 gap-3 items-end">
                      <Field label={`My Selling Price (USDT · Wholesale is ${usd(p.wholesalePrice)})`}>
                        <input
                          type="number"
                          step="0.01"
                          min="0.10"
                          className={inputCls + " num"}
                          value={draftPrice}
                          onChange={(e) => setDraftPrice(e.target.value)}
                        />
                      </Field>
                      <div className="flex gap-2">
                        <Btn
                          type="button"
                          className="flex-1"
                          disabled={saveMut.isPending}
                          onClick={() => saveMut.mutate(p.id)}
                          data-testid={`button-save-override-${p.id}`}
                        >
                          <Save className="h-4 w-4" />
                          {saveMut.isPending ? "Saving..." : "Save to My API"}
                        </Btn>
                        <Btn
                          type="button"
                          variant="outline"
                          onClick={() => setEditingId(null)}
                        >
                          Cancel
                        </Btn>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
}
