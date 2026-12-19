import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  useListCategories, getListCategoriesQueryKey, useCreateCategory, useDeleteCategory,
  useListProducts, getListProductsQueryKey, useCreateProduct, useUpdateProduct, useDeleteProduct,
  useListInventory, getListInventoryQueryKey, useAddInventoryBulk, useDeleteInventoryItem,
  type Product,
} from "@workspace/api-client-react";
import { Plus, Pencil, Trash2, Search, Layers, KeyRound } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { PageHeader, Panel, Rows, Empty, ErrorState, Pill, Tag, Btn, Field, inputCls, selectCls, usd, Table, fmtDate, useRefreshAll } from "@/components/kit";
import { EmojiInsertBar } from "@/components/emoji-bar";
import { EmojiRichInput, type EmojiRichInputHandle } from "@/components/emoji-rich-input";
import { EmojiVisual, TelegramRichText, formatPlainEmojiText, hasInlineTgEmoji } from "@/components/emoji-visual";
import { fetchTelegramEmojis, TG_EMOJIS_QUERY_KEY } from "@/pages/emojis";
import { useToast } from "@/hooks/use-toast";

type Form = { categoryId: string; name: string; description: string; customEmojiId: string; retailPrice: string; wholesalePrice: string; costPrice: string; discountPercent: string; deliveryType: "auto" | "manual"; allowPrebooking: boolean; notifyCustomers: boolean; isActive: boolean };
const blank: Form = { categoryId: "", name: "", description: "", customEmojiId: "", retailPrice: "", wholesalePrice: "", costPrice: "", discountPercent: "0", deliveryType: "auto", allowPrebooking: false, notifyCustomers: true, isActive: true };

export default function Products() {
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const [catId, setCatId] = useState<number | undefined>();
  const [search, setSearch] = useState("");
  const [edit, setEdit] = useState<Product | null>(null);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<Form>(blank);
  const nameRef = useRef<EmojiRichInputHandle>(null);
  const descRef = useRef<EmojiRichInputHandle>(null);
  const [showNameEmojis, setShowNameEmojis] = useState(false);
  const [catName, setCatName] = useState("");
  const [catDesc, setCatDesc] = useState("");
  const [invProduct, setInvProduct] = useState<number | undefined>();
  const [invStatus, setInvStatus] = useState("");
  const [bulk, setBulk] = useState("");
  const [bulkProduct, setBulkProduct] = useState("");

  const cats = useListCategories({ query: { queryKey: getListCategoriesQueryKey() } });
  const pp = { categoryId: catId, search: search || undefined };
  const products = useListProducts(pp, { query: { queryKey: getListProductsQueryKey(pp) } });
  const allP = useListProducts({}, { query: { queryKey: getListProductsQueryKey({}) } });
  const ip = { productId: invProduct, status: invStatus || undefined };
  const inv = useListInventory(ip, { query: { queryKey: getListInventoryQueryKey(ip) } });
  const tgEmojis = useQuery({ queryKey: TG_EMOJIS_QUERY_KEY, queryFn: fetchTelegramEmojis });
  const emojiById = new Map((tgEmojis.data ?? []).filter((e) => e.customEmojiId).map((e) => [e.customEmojiId!, e]));

  const done = (t: string) => () => { refresh(); toast({ title: t }); };
  const createCat = useCreateCategory({ mutation: { onSuccess: () => { setCatName(""); setCatDesc(""); done("Category created")(); } } });
  const delCat = useDeleteCategory({ mutation: { onSuccess: done("Category deleted") } });
  const createP = useCreateProduct({ mutation: { onSuccess: () => { setOpen(false); done("Product published")(); } } });
  const updateP = useUpdateProduct({ mutation: { onSuccess: () => { setOpen(false); done("Product saved")(); } } });
  const delP = useDeleteProduct({ mutation: { onSuccess: done("Product deleted") } });
  const addInv = useAddInventoryBulk({ mutation: { onSuccess: () => { setBulk(""); done("Credentials loaded into pool")(); } } });
  const delInv = useDeleteInventoryItem({ mutation: { onSuccess: done("Credential removed") } });

  const openNew = () => { setEdit(null); setF({ ...blank, categoryId: String(cats.data?.[0]?.id ?? "") }); setOpen(true); };
  const openEdit = (p: Product) => {
    setEdit(p);
    setF({ categoryId: String(p.categoryId), name: p.name, description: p.description, customEmojiId: p.customEmojiId ?? "", retailPrice: String(p.retailPrice), wholesalePrice: String(p.wholesalePrice), costPrice: String(p.costPrice), discountPercent: String(p.discountPercent), deliveryType: p.deliveryType, allowPrebooking: p.allowPrebooking, notifyCustomers: false, isActive: p.isActive });
    setOpen(true);
  };
  const save = () => {
    const base = { categoryId: Number(f.categoryId), name: f.name, description: f.description, customEmojiId: f.customEmojiId.trim() || undefined, retailPrice: Number(f.retailPrice), wholesalePrice: Number(f.wholesalePrice), costPrice: Number(f.costPrice), discountPercent: Number(f.discountPercent), deliveryType: f.deliveryType, allowPrebooking: f.allowPrebooking };
    if (!base.name || !base.categoryId || !base.retailPrice) { toast({ title: "Name, category and retail price are required", variant: "destructive" }); return; }
    if (edit) updateP.mutate({ id: edit.id, data: { ...base, customEmojiId: f.customEmojiId.trim() || null, isActive: f.isActive } });
    else createP.mutate({ data: { ...base, notifyCustomers: f.notifyCustomers } });
  };
  const eff = Number(f.retailPrice || 0) * (1 - Number(f.discountPercent || 0) / 100);
  const margin = eff - Number(f.costPrice || 0);

  return (
    <div>
      <PageHeader kicker="Catalog" title="Products & inventory">
        <Btn onClick={openNew} data-testid="button-new-product"><Plus className="h-4 w-4" /> New product</Btn>
      </PageHeader>

      <div className="grid lg:grid-cols-[260px_1fr] gap-4 mb-4">
        <Panel title={<span className="flex items-center gap-2"><Layers className="h-4 w-4" />Categories</span>}>
          <div className="space-y-1 mb-4">
            <button onClick={() => setCatId(undefined)} data-testid="button-cat-all" className={`w-full text-left px-2.5 py-1.5 rounded-md text-sm ${catId === undefined ? "bg-primary text-primary-foreground" : "hover:bg-secondary"}`}>All products</button>
            {cats.isLoading ? <Rows n={4} /> : cats.data?.map((c) => (
              <div key={c.id} className={`group flex items-center rounded-md ${catId === c.id ? "bg-primary text-primary-foreground" : "hover:bg-secondary"}`}>
                <button onClick={() => setCatId(c.id)} data-testid={`button-cat-${c.id}`} className="flex-1 text-left px-2.5 py-1.5 text-sm">{c.name} <span className="num opacity-60 text-xs">{c.productCount}</span></button>
                <button className="opacity-0 group-hover:opacity-100 p-1.5" data-testid={`button-delete-cat-${c.id}`} onClick={() => confirm(`Delete category ${c.name}?`) && delCat.mutate({ id: c.id })}><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            ))}
          </div>
          <div className="space-y-2 border-t pt-3">
            <input className={inputCls} placeholder="New category name" value={catName} onChange={(e) => setCatName(e.target.value)} data-testid="input-category-name" />
            <input className={inputCls} placeholder="Description (optional)" value={catDesc} onChange={(e) => setCatDesc(e.target.value)} data-testid="input-category-desc" />
            <Btn variant="outline" className="w-full" disabled={!catName || createCat.isPending} onClick={() => createCat.mutate({ data: { name: catName, description: catDesc || undefined } })} data-testid="button-add-category"><Plus className="h-4 w-4" />Add category</Btn>
          </div>
        </Panel>

        <Panel pad={false} title="Product catalog" action={
          <div className="relative"><Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" /><input className={inputCls + " pl-8 h-8 w-48"} placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} data-testid="input-search-products" /></div>
        }>
          {products.isLoading ? <div className="p-4"><Rows /></div> : products.isError ? <ErrorState onRetry={() => products.refetch()} /> : !products.data?.length ? <Empty title="No products here" hint="Create a product to start selling across web, Telegram and API." /> : (
            <Table head={["Product", "Retail", "Wholesale", "Cost", "Delivery", "Stock", ""]}>
              {products.data.map((p) => (
                <tr key={p.id} data-testid={`row-product-${p.id}`}>
                  <td>
                    <div className="font-semibold flex items-center gap-1.5">
                      {p.customEmojiId && !hasInlineTgEmoji(p.name) && (
                        <EmojiVisual
                          size="xs"
                          symbol={emojiById.get(p.customEmojiId)?.symbol ?? "⭐"}
                          previewFileId={emojiById.get(p.customEmojiId)?.previewFileId}
                          mediaType={emojiById.get(p.customEmojiId)?.mediaType}
                          customImageUrl={emojiById.get(p.customEmojiId)?.customImageUrl}
                          label={emojiById.get(p.customEmojiId)?.label ?? p.name}
                        />
                      )}
                      <span><TelegramRichText text={p.name} emojis={tgEmojis.data ?? []} /></span>
                      {!p.isActive && <Pill value="suspended" />}
                    </div>
                    <div className="text-xs text-muted-foreground">{p.categoryName}{p.allowPrebooking && " · pre-booking"}</div>
                  </td>
                  <td className="num">{p.discountPercent > 0 ? <><span className="line-through text-muted-foreground text-xs mr-1">{usd(p.retailPrice)}</span>{usd(p.effectiveRetailPrice)} <span className="text-[10px] font-bold text-accent">-{p.discountPercent}%</span></> : usd(p.retailPrice)}</td>
                  <td className="num">{usd(p.wholesalePrice)}</td>
                  <td className="num text-muted-foreground">{usd(p.costPrice)}</td>
                  <td><Tag>{p.deliveryType}</Tag></td>
                  <td className={`num font-semibold ${p.stockCount === 0 ? "text-destructive" : p.stockCount < 5 ? "text-accent" : ""}`}>{p.stockCount}</td>
                  <td className="text-right whitespace-nowrap">
                    <button className="p-1.5 rounded hover:bg-secondary" onClick={() => openEdit(p)} data-testid={`button-edit-product-${p.id}`}><Pencil className="h-4 w-4" /></button>
                    <button className="p-1.5 rounded hover:bg-destructive/10 text-destructive" onClick={() => confirm(`Delete ${formatPlainEmojiText(p.name, tgEmojis.data)}?`) && delP.mutate({ id: p.id })} data-testid={`button-delete-product-${p.id}`}><Trash2 className="h-4 w-4" /></button>
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Panel>
      </div>

      <div className="grid lg:grid-cols-[360px_1fr] gap-4">
        <Panel title={<span className="flex items-center gap-2"><KeyRound className="h-4 w-4" />Bulk load credentials</span>}>
          <div className="space-y-3">
            <Field label="Product">
              <select className={selectCls} value={bulkProduct} onChange={(e) => setBulkProduct(e.target.value)} data-testid="select-bulk-product">
                <option value="">Select product</option>
                {allP.data?.map((p) => <option key={p.id} value={p.id}>{formatPlainEmojiText(p.name, tgEmojis.data)}</option>)}
              </select>
            </Field>
            <Field label="Credentials" hint={`One per line · ${bulk.split("\n").filter((l) => l.trim()).length} ready`}>
              <textarea rows={7} className={inputCls + " h-auto py-2 num text-xs"} placeholder={"user@mail.com:pass123\nKEY-XXXX-YYYY"} value={bulk} onChange={(e) => setBulk(e.target.value)} data-testid="input-bulk-credentials" />
            </Field>
            <Btn className="w-full" disabled={!bulkProduct || !bulk.trim() || addInv.isPending} onClick={() => addInv.mutate({ data: { productId: Number(bulkProduct), credentials: bulk.split("\n").map((l) => l.trim()).filter(Boolean) } })} data-testid="button-load-inventory">Load into pool</Btn>
          </div>
        </Panel>
        <Panel pad={false} title="Inventory pool" action={
          <div className="flex gap-2">
            <select className={selectCls + " h-8 w-40"} value={invProduct ?? ""} onChange={(e) => setInvProduct(e.target.value ? Number(e.target.value) : undefined)} data-testid="select-inv-product">
              <option value="">All products</option>{allP.data?.map((p) => <option key={p.id} value={p.id}>{formatPlainEmojiText(p.name, tgEmojis.data)}</option>)}
            </select>
            <select className={selectCls + " h-8 w-32"} value={invStatus} onChange={(e) => setInvStatus(e.target.value)} data-testid="select-inv-status">
              <option value="">Any status</option><option value="available">Available</option><option value="assigned">Assigned</option><option value="revoked">Revoked</option>
            </select>
          </div>
        }>
          {inv.isLoading ? <div className="p-4"><Rows /></div> : !inv.data?.length ? <Empty title="Pool is empty" hint="Bulk load credentials to enable auto-delivery." /> : (
            <div className="max-h-[420px] overflow-y-auto">
              <Table head={["Credential", "Product", "Status", "Order", "Added", ""]}>
                {inv.data.map((i) => (
                  <tr key={i.id} data-testid={`row-inventory-${i.id}`}>
                    <td className="num text-xs max-w-[240px] truncate">{i.credentialPayload}</td>
                    <td className="text-xs"><TelegramRichText text={i.productName} emojis={tgEmojis.data ?? []} /></td>
                    <td><Pill value={i.status} /></td>
                    <td className="num text-xs">{i.assignedOrderId ? `#${i.assignedOrderId}` : "—"}</td>
                    <td className="text-xs text-muted-foreground">{fmtDate(i.createdAt)}</td>
                    <td className="text-right">{i.status !== "assigned" && <button className="p-1.5 text-destructive" onClick={() => delInv.mutate({ id: i.id })} data-testid={`button-delete-inventory-${i.id}`}><Trash2 className="h-4 w-4" /></button>}</td>
                  </tr>
                ))}
              </Table>
            </div>
          )}
        </Panel>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle className="font-display text-xl">{edit ? "Edit product" : "New digital product"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <Field
                label="Product Name (supports visual emojis)"
                hint="Click Add Emoji below to insert Telegram custom emojis directly inside the name"
              >
                <div className="flex items-start gap-2">
                  <div className="flex-1">
                    <EmojiRichInput
                      ref={nameRef}
                      value={f.name}
                      onChange={(v) => setF({ ...f, name: v })}
                      placeholder="e.g. Netflix 4K UHD (1 Month)"
                      data-testid="input-product-name"
                    />
                  </div>
                  <Btn
                    type="button"
                    variant="outline"
                    className="h-[38px] px-3 text-xs shrink-0"
                    onClick={() => setShowNameEmojis((v) => !v)}
                    data-testid="button-toggle-name-emojis"
                  >
                    {showNameEmojis ? "Hide Emojis" : "Add Emoji"}
                  </Btn>
                </div>
                {showNameEmojis && (
                  <EmojiInsertBar
                    value={f.name}
                    onChange={(v) => setF({ ...f, name: v })}
                    richInputRef={nameRef}
                    hidePreview
                    testIdPrefix="emoji-bar-product-name"
                  />
                )}
              </Field>
            </div>
            <div className="col-span-2"><Field label="Category"><select className={selectCls} value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })} data-testid="select-product-category">{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field></div>
            <div className="col-span-2">
              <Field label="Description (visual emojis — no raw IDs)">
                <EmojiRichInput
                  ref={descRef}
                  multiline
                  minRows={3}
                  value={f.description}
                  onChange={(v) => setF({ ...f, description: v })}
                  placeholder="Write product details & click emojis below to insert them visually..."
                  data-testid="input-product-description"
                />
                <EmojiInsertBar
                  value={f.description}
                  onChange={(v) => setF({ ...f, description: v })}
                  richInputRef={descRef}
                  hidePreview
                  testIdPrefix="emoji-bar-product-desc"
                />
              </Field>
            </div>
            <div className="col-span-2">
              <Field label="Telegram Premium Custom Emoji ID" hint="19-digit Telegram custom emoji ID shown on the bot product button and description">
                <div className="flex items-center gap-2">
                  <input className={inputCls + " num"} placeholder="e.g. 5368324170671202286" value={f.customEmojiId} onChange={(e) => setF({ ...f, customEmojiId: e.target.value })} data-testid="input-product-emoji-id" />
                  {f.customEmojiId.trim() && emojiById.get(f.customEmojiId.trim()) && (
                    <EmojiVisual
                      size="md"
                      symbol={emojiById.get(f.customEmojiId.trim())!.symbol}
                      previewFileId={emojiById.get(f.customEmojiId.trim())!.previewFileId}
                      mediaType={emojiById.get(f.customEmojiId.trim())!.mediaType}
                      customImageUrl={emojiById.get(f.customEmojiId.trim())!.customImageUrl}
                      label={emojiById.get(f.customEmojiId.trim())!.label}
                    />
                  )}
                </div>
              </Field>
            </div>
            <Field label="Retail price (USD)"><input type="number" step="0.01" className={inputCls + " num"} value={f.retailPrice} onChange={(e) => setF({ ...f, retailPrice: e.target.value })} data-testid="input-retail-price" /></Field>
            <Field label="Wholesale price"><input type="number" step="0.01" className={inputCls + " num"} value={f.wholesalePrice} onChange={(e) => setF({ ...f, wholesalePrice: e.target.value })} data-testid="input-wholesale-price" /></Field>
            <Field label="Cost price"><input type="number" step="0.01" className={inputCls + " num"} value={f.costPrice} onChange={(e) => setF({ ...f, costPrice: e.target.value })} data-testid="input-cost-price" /></Field>
            <Field label="Discount %"><input type="number" min={0} max={90} className={inputCls + " num"} value={f.discountPercent} onChange={(e) => setF({ ...f, discountPercent: e.target.value })} data-testid="input-discount" /></Field>
            <div className="col-span-2 rounded-lg bg-secondary px-3 py-2 text-xs flex justify-between num"><span>Customer pays {usd(eff)}</span><span className={margin < 0 ? "text-destructive" : "text-primary font-semibold"}>Margin {usd(margin)}</span></div>
            <Field label="Delivery"><select className={selectCls} value={f.deliveryType} onChange={(e) => setF({ ...f, deliveryType: e.target.value as "auto" | "manual" })} data-testid="select-delivery-type"><option value="auto">Auto (from pool)</option><option value="manual">Manual</option></select></Field>
            <div className="space-y-2 pt-5">
              <label className="flex items-center justify-between text-sm">Allow pre-booking <Switch checked={f.allowPrebooking} onCheckedChange={(v) => setF({ ...f, allowPrebooking: v })} data-testid="switch-prebooking" /></label>
              {edit ? <label className="flex items-center justify-between text-sm">Active <Switch checked={f.isActive} onCheckedChange={(v) => setF({ ...f, isActive: v })} data-testid="switch-active" /></label>
                : <label className="flex items-center justify-between text-sm">Notify customers <Switch checked={f.notifyCustomers} onCheckedChange={(v) => setF({ ...f, notifyCustomers: v })} data-testid="switch-notify" /></label>}
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-2">
            <Btn variant="ghost" onClick={() => setOpen(false)} data-testid="button-cancel-product">Cancel</Btn>
            <Btn onClick={save} disabled={createP.isPending || updateP.isPending} data-testid="button-save-product">{edit ? "Save changes" : "Publish product"}</Btn>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
