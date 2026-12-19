import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  useListCategories,
  getListCategoriesQueryKey,
  useListProducts,
  getListProductsQueryKey,
  useGetSystemSettings,
  getGetSystemSettingsQueryKey,
  type Product,
} from "@workspace/api-client-react";
import {
  Copy,
  Check,
  CheckCircle2,
  Package,
  ShoppingBag,
  X,
  Minus,
  Plus,
  ArrowRight,
  ShieldCheck,
  Sparkles,
  Zap,
  Clock,
  QrCode,
  RefreshCw,
  LogIn,
  Wallet,
  ExternalLink,
  Loader2,
} from "lucide-react";
import { Panel, Rows, Empty, Btn, Field, inputCls, usd } from "@/components/kit";
import { EmojiVisual, TelegramRichText, hasInlineTgEmoji } from "@/components/emoji-visual";
import { fetchTelegramEmojis, TG_EMOJIS_QUERY_KEY } from "@/pages/emojis";
import { useWebTelegramAuth, getWebTelegramHeaders } from "@/components/web-telegram-auth";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

interface GeneratedInvoiceResponse {
  invoice: {
    id: number;
    referenceId: string;
    productName: string;
    baseAmount: number;
    exactAmount: number;
    status: string;
    expiresAt: string | null;
    paymentWindowMinutes: number;
    createdAt: string;
  };
  bep20Address: string;
  paymentUri: string;
  qrDataUrl: string;
  addressQrDataUrl: string;
  paymentInstructions: string;
}

export default function Store() {
  const { toast } = useToast();
  const webAuth = useWebTelegramAuth();
  const buyerPrice = (product: Product) =>
    webAuth.account?.role === "reseller" ? product.wholesalePrice : product.effectiveRetailPrice;

  const [cat, setCat] = useState<number | undefined>();
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Buy Now -> Instant Wallet Delivery OR Generate BEP20 Invoice & QR Checkout Modal
  const [checkoutProduct, setCheckoutProduct] = useState<Product | null>(null);
  const [checkoutStep, setCheckoutStep] = useState<"details" | "invoice" | "done">("details");
  const [quantity, setQuantity] = useState(1);
  const [customerName, setCustomerName] = useState("");
  const [telegramUsername, setTelegramUsername] = useState("");
  const [activeInvoice, setActiveInvoice] = useState<GeneratedInvoiceResponse | null>(null);
  const [walletDeliveredOrder, setWalletDeliveredOrder] = useState<{
    orderCode: string;
    productName: string;
    quantity: number;
    totalAmount: number;
    status: string;
    deliveredPayload: string | null;
  } | null>(null);
  const [qrMode, setQrMode] = useState<"amount" | "address">("amount");
  const [txReference, setTxReference] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Auto-fill customer name & Telegram username whenever logged in via Telegram
  useEffect(() => {
    if (webAuth.authenticated && webAuth.account) {
      if (!customerName.trim() && webAuth.account.name) {
        setCustomerName(webAuth.account.name);
      }
      if (!telegramUsername.trim() && webAuth.account.telegramUsername) {
        setTelegramUsername(webAuth.account.telegramUsername);
      }
    }
  }, [webAuth.authenticated, webAuth.account, customerName, telegramUsername]);

  const cats = useListCategories({ query: { queryKey: getListCategoriesQueryKey() } });
  const allProductsQ = useListProducts({}, { query: { queryKey: getListProductsQueryKey({}) } });
  const settings = useGetSystemSettings({ query: { queryKey: getGetSystemSettingsQueryKey() } });
  const tgEmojis = useQuery({ queryKey: TG_EMOJIS_QUERY_KEY, queryFn: fetchTelegramEmojis });

  const emojiList = tgEmojis.data ?? [];
  const emojiById = new Map(emojiList.filter((e) => e.customEmojiId).map((e) => [e.customEmojiId!, e]));

  // Live 1s countdown ticker while an invoice is active
  useEffect(() => {
    if (!activeInvoice || checkoutStep !== "invoice") return;
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [activeInvoice, checkoutStep]);

  // Poll invoice status every 5s (even after TxID submission) so auto-verified BscScan & Admin approvals deliver coupons live on-screen!
  const invoiceStatusQ = useQuery({
    queryKey: ["public-invoice-status", activeInvoice?.invoice.referenceId],
    queryFn: async () => {
      const ref = activeInvoice?.invoice.referenceId;
      if (!ref) return null;
      const res = await fetch(`/api/public/invoices/${encodeURIComponent(ref)}`, {
        credentials: "include",
        headers: getWebTelegramHeaders(),
      });
      if (!res.ok) return null;
      return (await res.json()) as {
        referenceId: string;
        status: string;
        txHash?: string | null;
        deliveredOrder?: {
          orderCode: string;
          status: string;
          deliveredPayload: string | null;
          quantity: number;
          totalAmount: number;
        } | null;
      };
    },
    enabled: Boolean(
      activeInvoice &&
        (checkoutStep === "invoice" || (checkoutStep === "done" && !walletDeliveredOrder)),
    ),
    refetchInterval: (query) =>
      query.state.data?.deliveredOrder?.deliveredPayload ? false : 5_000,
  });

  useEffect(() => {
    if (invoiceStatusQ.data?.status === "verified" && checkoutStep === "invoice") {
      setCheckoutStep("done");
      webAuth.refresh();
      allProductsQ.refetch();
      toast({
        title: "Payment Confirmed & Order Delivered!",
        description: `Invoice ${activeInvoice?.invoice.referenceId} verified — check your coupon below & in Telegram DM.`,
      });
    }
  }, [invoiceStatusQ.data?.status, checkoutStep, activeInvoice?.invoice.referenceId, toast]);

  const allActive = useMemo(
    () => (allProductsQ.data ?? []).filter((p) => p.isActive),
    [allProductsQ.data],
  );

  const isInStock = (p: Product) => !(p.stockCount === 0 && p.deliveryType === "auto");

  const availableCount = useMemo(
    () => allActive.filter(isInStock).length,
    [allActive],
  );

  const visibleProducts = useMemo(() => {
    return allActive.filter((p) => {
      if (cat !== undefined && p.categoryId !== cat) return false;
      if (onlyAvailable && !isInStock(p)) return false;
      return true;
    });
  }, [allActive, cat, onlyAvailable]);

  const countForCategory = (categoryId: number) =>
    allActive.filter((p) => p.categoryId === categoryId && (!onlyAvailable || isInStock(p))).length;

  const maxQty =
    checkoutProduct && checkoutProduct.deliveryType === "auto" && checkoutProduct.stockCount > 0
      ? checkoutProduct.stockCount
      : 9999;

  const totalAmount = checkoutProduct
    ? Math.round(buyerPrice(checkoutProduct) * quantity * 100) / 100
    : 0;

  const openCheckout = (product: Product) => {
    setCheckoutProduct(product);
    setQuantity(1);
    setActiveInvoice(null);
    setWalletDeliveredOrder(null);
    setQrMode("amount");
    setCheckoutStep("details");
    setTxReference("");
  };

  const closeCheckout = () => {
    setCheckoutProduct(null);
    setActiveInvoice(null);
    setWalletDeliveredOrder(null);
    setCheckoutStep("details");
    setTxReference("");
  };

  const walletPayMut = useMutation({
    mutationFn: async () => {
      if (!checkoutProduct) throw new Error("No product selected");
      const res = await fetch("/api/webapp/buy", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", ...getWebTelegramHeaders() },
        body: JSON.stringify({ productId: checkoutProduct.id, quantity }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((data as { error?: string }).error || "Could not complete wallet purchase");
      }
      return data as {
        order: {
          orderCode: string;
          productName: string;
          quantity: number;
          totalAmount: number;
          status: string;
          deliveredPayload: string | null;
        };
      };
    },
    onSuccess: (data) => {
      setWalletDeliveredOrder(data.order);
      setCheckoutStep("done");
      webAuth.refresh();
      allProductsQ.refetch();
      toast({
        title: "Order Delivered Instantly!",
        description: "Your coupon/credentials are shown below and sent to your Telegram DM.",
      });
    },
    onError: (err: Error) => {
      toast({ title: "Purchase failed", description: err.message, variant: "destructive" });
    },
  });

  const generateInvoiceMut = useMutation({
    mutationFn: async () => {
      if (!checkoutProduct) throw new Error("No product selected");
      const res = await fetch("/api/public/invoices", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", ...getWebTelegramHeaders() },
        body: JSON.stringify({
          productId: checkoutProduct.id,
          quantity,
          customerName: customerName || webAuth.account?.name || "",
          telegramUsername: telegramUsername || webAuth.account?.telegramUsername || "",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((data as { error?: string }).error || "Could not generate invoice");
      }
      return data as GeneratedInvoiceResponse;
    },
    onSuccess: (data) => {
      setActiveInvoice(data);
      setQrMode("amount");
      setNowMs(Date.now());
      setCheckoutStep("invoice");
      toast({
        title: `Invoice ${data.invoice.referenceId} generated!`,
        description: `Send exact ${data.invoice.exactAmount.toFixed(2)} USDT (BEP20).`,
      });
    },
    onError: (err: Error) => {
      toast({ title: "Invoice error", description: err.message, variant: "destructive" });
    },
  });

  const submitTxMut = useMutation({
    mutationFn: async () => {
      if (!activeInvoice) throw new Error("No active invoice");
      const res = await fetch(
        `/api/public/invoices/${encodeURIComponent(activeInvoice.invoice.referenceId)}/tx`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ txReference }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((data as { error?: string }).error || "Could not submit transaction");
      }
      return data as { referenceId: string; status: string };
    },
    onSuccess: (data) => {
      setCheckoutStep("done");
      setTxReference("");
      toast({
        title: "Transaction Hash submitted!",
        description: `Invoice ${data.referenceId} sent for Admin approval.`,
      });
    },
    onError: (err: Error) => {
      toast({ title: "Submission failed", description: err.message, variant: "destructive" });
    },
  });

  const copyText = (text: string, key: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
    toast({ title: "Copied to clipboard" });
  };

  const remainingSec = activeInvoice?.invoice.expiresAt
    ? Math.max(0, Math.floor((new Date(activeInvoice.invoice.expiresAt).getTime() - nowMs) / 1000))
    : 0;
  const remMins = Math.floor(remainingSec / 60);
  const remSecs = remainingSec % 60;
  const isExpired =
    Boolean(activeInvoice) &&
    (remainingSec === 0 || invoiceStatusQ.data?.status === "expired");

  return (
    <div className="space-y-7">
      {/* Flagship Obsidian Hero + Standalone Available Toggle + Categories Rail */}
      <section className="relative overflow-hidden rounded-3xl border border-border/80 bg-gradient-to-br from-card via-card/95 to-background p-6 sm:p-8 shadow-[0_24px_80px_-32px_rgba(0,0,0,0.85)]">
        {/* Subtle ambient emerald radial accent */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-primary/15 blur-3xl"
        />

        <div className="relative flex flex-col md:flex-row md:items-end md:justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
              <Sparkles className="h-3.5 w-3.5" />
              {settings.data?.storeName ?? "Digital Store"}
            </div>
            <h1 className="font-display font-bold text-3xl sm:text-4xl tracking-tight text-foreground leading-[1.12]">
              Premium Digital Goods,{" "}
              <span className="text-primary">Delivered Instantly.</span>
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Browse verified digital products by category. Click <b className="text-foreground">Buy Now</b> to generate a dedicated USDT (BEP20) invoice &amp; QR code.
            </p>

            {/* Trust Micro-Pills */}
            <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-background/70 px-2.5 py-1">
                <Zap className="h-3 w-3 text-primary" /> Instant Auto-Delivery
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-background/70 px-2.5 py-1">
                <QrCode className="h-3 w-3 text-primary" /> Dynamic Invoice + QR
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-background/70 px-2.5 py-1">
                <ShieldCheck className="h-3 w-3 text-primary" /> 0% Platform Fee
              </span>
            </div>
          </div>

          {/* Standalone Available Filter Toggle (Zero Overlap) */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setOnlyAvailable((v) => !v)}
              data-testid="button-toggle-available"
              className={cn(
                "inline-flex items-center gap-3 rounded-2xl border px-4 h-11 text-xs font-semibold transition-all select-none",
                onlyAvailable
                  ? "bg-primary text-primary-foreground border-primary shadow-[0_0_28px_-6px_hsl(var(--primary)/0.65)]"
                  : "bg-background/90 text-foreground border-border hover:border-primary/50 hover:bg-background",
              )}
            >
              <span
                className={cn(
                  "h-2.5 w-2.5 rounded-full",
                  onlyAvailable ? "bg-primary-foreground" : "bg-primary live-dot",
                )}
              />
              <span>Available Only</span>
              <span
                className={cn(
                  "num rounded-lg px-2 py-0.5 text-[11px] font-bold",
                  onlyAvailable
                    ? "bg-black/20 text-primary-foreground"
                    : "bg-secondary text-foreground",
                )}
              >
                {availableCount}
              </span>
            </button>
          </div>
        </div>

        {/* Categories Rail Inside Hero Card */}
        <div className="relative mt-6 pt-5 border-t border-border/70">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-[10.5px] uppercase tracking-[0.18em] text-muted-foreground font-semibold">
              Browse Categories
            </span>
            <span className="text-[11px] text-muted-foreground num">
              {visibleProducts.length} {visibleProducts.length === 1 ? "product" : "products"} shown
            </span>
          </div>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Product categories">
            <button
              type="button"
              role="tab"
              aria-selected={cat === undefined}
              onClick={() => setCat(undefined)}
              data-testid="button-store-cat-all"
              className={cn(
                "inline-flex items-center gap-2 rounded-xl px-4 h-9 text-xs font-semibold border transition-all select-none",
                cat === undefined
                  ? "bg-primary text-primary-foreground border-primary shadow-sm"
                  : "bg-background/75 text-muted-foreground border-border/80 hover:text-foreground hover:border-primary/40",
              )}
            >
              <span>All Products</span>
              <span
                className={cn(
                  "num text-[10.5px] rounded-md px-1.5 py-0.5",
                  cat === undefined
                    ? "bg-black/20 text-primary-foreground"
                    : "bg-secondary text-muted-foreground",
                )}
              >
                {onlyAvailable ? availableCount : allActive.length}
              </span>
            </button>

            {cats.data?.map((c) => {
              const selected = cat === c.id;
              const cnt = countForCategory(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setCat(c.id)}
                  data-testid={`button-store-cat-${c.id}`}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-xl px-4 h-9 text-xs font-semibold border transition-all select-none",
                    selected
                      ? "bg-primary text-primary-foreground border-primary shadow-sm"
                      : "bg-background/75 text-muted-foreground border-border/80 hover:text-foreground hover:border-primary/40",
                  )}
                >
                  <span>
                    <TelegramRichText text={c.name} emojis={emojiList} />
                  </span>
                  <span
                    className={cn(
                      "num text-[10.5px] rounded-md px-1.5 py-0.5",
                      selected
                        ? "bg-black/20 text-primary-foreground"
                        : "bg-secondary text-muted-foreground",
                    )}
                  >
                    {cnt}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Elevated Products Grid — ZERO pre-exposed payment address anywhere on the page */}
      {allProductsQ.isLoading ? (
        <Rows n={4} />
      ) : visibleProducts.length === 0 ? (
        <Panel>
          <Empty
            title={onlyAvailable ? "No available products in this category" : "No products listed yet"}
            hint={
              onlyAvailable
                ? "Turn off the Available Only filter or select another category."
                : "Products added in the Admin Panel will appear here with full details."
            }
          />
        </Panel>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {visibleProducts.map((p, i) => {
            const inStock = isInStock(p);
            return (
              <div
                key={p.id}
                className="group relative overflow-hidden rounded-2xl border border-border/85 bg-gradient-to-b from-card to-card/70 p-5 sm:p-6 flex flex-col justify-between gap-5 rise hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-[0_18px_50px_-20px_hsl(var(--primary)/0.28)] transition-all duration-200"
                style={{ animationDelay: `${i * 30}ms` }}
                data-testid={`card-product-${p.id}`}
              >
                {/* Top subtle accent shimmer on hover */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-primary/70 to-transparent opacity-0 group-hover:opacity-100 transition-opacity"
                />

                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 rounded-lg bg-primary/10 border border-primary/20 px-2.5 py-0.5 text-[10.5px] uppercase tracking-wider text-primary font-semibold">
                      <TelegramRichText text={p.categoryName || "Digital Product"} emojis={emojiList} />
                    </span>
                    <div className="flex items-center gap-1.5">
                      {webAuth.account?.role !== "reseller" && p.discountPercent > 0 && (
                        <span className="rounded-lg bg-accent/20 border border-accent/30 text-accent text-[10px] font-bold px-2 py-0.5">
                          -{p.discountPercent}%
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 rounded-lg border border-border/80 bg-background/70 px-2 py-0.5 text-[10px] text-muted-foreground font-medium">
                        {p.deliveryType === "auto" ? (
                          <>
                            <Zap className="h-2.5 w-2.5 text-primary" /> Instant
                          </>
                        ) : (
                          "Manual"
                        )}
                      </span>
                    </div>
                  </div>

                  <div className="font-display font-bold text-xl leading-snug flex items-center gap-2 text-foreground">
                    {p.customEmojiId && !hasInlineTgEmoji(p.name) && (
                      <EmojiVisual
                        size="sm"
                        symbol={emojiById.get(p.customEmojiId)?.symbol ?? "⭐"}
                        previewFileId={emojiById.get(p.customEmojiId)?.previewFileId}
                        mediaType={emojiById.get(p.customEmojiId)?.mediaType}
                        customImageUrl={emojiById.get(p.customEmojiId)?.customImageUrl}
                        label={emojiById.get(p.customEmojiId)?.label ?? p.name}
                      />
                    )}
                    <span className="break-words">
                      <TelegramRichText text={p.name} emojis={emojiList} />
                    </span>
                  </div>

                  {p.description && (
                    <div className="text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap">
                      <TelegramRichText text={p.description} emojis={emojiList} />
                    </div>
                  )}
                </div>

                <div className="pt-4 border-t border-border/60 space-y-3.5">
                  <div className="flex items-end justify-between gap-2">
                    <div>
                      {p.discountPercent > 0 && (
                        <div className="num text-xs line-through text-muted-foreground">
                          {usd(p.retailPrice)}
                        </div>
                      )}
                      <div className="flex items-baseline gap-1">
                        <span className="num text-2xl font-bold text-foreground group-hover:text-primary transition-colors">
                          {usd(buyerPrice(p))}
                        </span>
                        <span className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                          USDT
                        </span>
                      </div>
                    </div>
                    <div
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold",
                        inStock
                          ? "bg-primary/10 text-primary border border-primary/20"
                          : "bg-secondary text-muted-foreground border border-border",
                      )}
                    >
                      <span className={cn("h-1.5 w-1.5 rounded-full", inStock ? "bg-primary" : "bg-muted-foreground")} />
                      {inStock ? `${p.stockCount} left` : "Out of stock"}
                    </div>
                  </div>

                  <Btn
                    type="button"
                    className="w-full h-11 rounded-xl font-semibold shadow-sm"
                    disabled={!inStock}
                    onClick={() => openCheckout(p)}
                    data-testid={`button-buy-product-${p.id}`}
                  >
                    <ShoppingBag className="h-4 w-4" />
                    <span>{inStock ? "Buy Now" : "Out of Stock"}</span>
                    {inStock && <ArrowRight className="h-4 w-4 ml-auto opacity-75 group-hover:translate-x-0.5 transition-transform" />}
                  </Btn>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Invoice & QR Checkout Modal: Step 1 (Quantity + Name) -> Step 2 (Generated Invoice + QR + Address) -> Done */}
      {checkoutProduct && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={closeCheckout}
          data-testid="modal-checkout"
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-2xl max-h-[92dvh] overflow-y-auto space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[10.5px] uppercase tracking-widest text-primary font-bold">
                  {checkoutStep === "details"
                    ? "Step 1 of 2 · Generate Payment Invoice"
                    : checkoutStep === "invoice"
                      ? `Invoice ${activeInvoice?.invoice.referenceId ?? ""} · Scan QR & Pay`
                      : "Invoice Submitted"}
                </div>
                <h2 className="font-display font-bold text-xl mt-0.5 flex items-center gap-2">
                  {checkoutProduct.customEmojiId && !hasInlineTgEmoji(checkoutProduct.name) && (
                    <EmojiVisual
                      size="sm"
                      symbol={emojiById.get(checkoutProduct.customEmojiId)?.symbol ?? "⭐"}
                      previewFileId={emojiById.get(checkoutProduct.customEmojiId)?.previewFileId}
                      mediaType={emojiById.get(checkoutProduct.customEmojiId)?.mediaType}
                      customImageUrl={emojiById.get(checkoutProduct.customEmojiId)?.customImageUrl}
                      label={emojiById.get(checkoutProduct.customEmojiId)?.label ?? checkoutProduct.name}
                    />
                  )}
                  <TelegramRichText text={checkoutProduct.name} emojis={emojiList} />
                </h2>
              </div>
              <button
                type="button"
                onClick={closeCheckout}
                className="rounded-lg p-1.5 text-muted-foreground hover:text-foreground hover:bg-secondary"
                aria-label="Close checkout"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {checkoutStep === "details" && (
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  generateInvoiceMut.mutate();
                }}
              >
                {/* 1-Tap Telegram Login / Connected Account Banner inside Checkout */}
                {webAuth.authenticated && webAuth.account ? (
                  <div className="rounded-xl border border-primary/35 bg-primary/10 p-3.5 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="text-xs">
                      <div className="font-semibold text-primary flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Telegram Linked: {webAuth.account.name}
                        {webAuth.account.telegramUsername ? ` (@${webAuth.account.telegramUsername})` : ""}
                      </div>
                      <div className="text-muted-foreground mt-0.5">
                        Wallet Balance: <b className="text-foreground num">{usd(webAuth.account.walletBalance)} USDT</b> · Coupons deliver here &amp; to your Telegram DM.
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="text-xs text-muted-foreground flex-1 min-w-[200px]">
                      <b className="text-foreground">Login with Telegram</b> for instant coupon delivery to your Telegram DM + Website &amp; 1-click Wallet checkout.
                    </div>
                    {webAuth.waitingForTelegram && webAuth.loginDeepLink ? (
                      <a
                        href={webAuth.loginDeepLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
                      >
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Tap Start in Bot <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <Btn
                        type="button"
                        className="h-8 text-xs shrink-0"
                        disabled={webAuth.startingLogin}
                        onClick={webAuth.startTelegramLogin}
                        data-testid="button-checkout-telegram-login"
                      >
                        <LogIn className="h-3.5 w-3.5" />
                        {webAuth.startingLogin ? "Opening Bot..." : "Login with Telegram"}
                      </Btn>
                    )}
                  </div>
                )}

                {checkoutProduct.description && (
                  <div className="rounded-xl border border-border/70 bg-background/60 p-3.5 text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap">
                    <TelegramRichText text={checkoutProduct.description} emojis={emojiList} />
                  </div>
                )}

                <div className="rounded-xl border border-border bg-background/60 p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Unit Price</span>
                    <span className="num font-semibold">{usd(buyerPrice(checkoutProduct))} USDT</span>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-muted-foreground">Quantity</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                        className="h-9 w-9 rounded-lg border border-border bg-card flex items-center justify-center hover:border-primary/50"
                        data-testid="button-qty-minus"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={maxQty}
                        value={quantity}
                        onChange={(e) =>
                          setQuantity(Math.max(1, Math.min(maxQty, Number(e.target.value) || 1)))
                        }
                        className="w-16 h-9 rounded-lg border border-border bg-card text-center text-sm font-semibold num focus:outline-none focus:border-primary"
                        data-testid="input-checkout-qty"
                      />
                      <button
                        type="button"
                        onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                        className="h-9 w-9 rounded-lg border border-border bg-card flex items-center justify-center hover:border-primary/50"
                        data-testid="button-qty-plus"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-border/70 flex items-center justify-between">
                    <span className="text-sm font-semibold">Order Total</span>
                    <span className="num text-2xl font-bold text-primary" data-testid="text-checkout-total">
                      ${totalAmount.toFixed(2)} USDT
                    </span>
                  </div>
                </div>

                {/* Instant 1-Click Wallet Checkout if logged in with enough balance */}
                {webAuth.authenticated && webAuth.account && webAuth.account.walletBalance >= totalAmount && (
                  <Btn
                    type="button"
                    className="w-full h-11 text-sm"
                    disabled={walletPayMut.isPending}
                    onClick={() => walletPayMut.mutate()}
                    data-testid="button-pay-from-wallet"
                  >
                    <Wallet className="h-4 w-4" />
                    {walletPayMut.isPending
                      ? "Delivering Instantly..."
                      : `Pay from Wallet ($${totalAmount.toFixed(2)} USDT) · Instant Delivery`}
                  </Btn>
                )}

                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Your Name">
                    <input
                      required
                      className={inputCls}
                      placeholder="Enter your name"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      data-testid="input-pay-name"
                    />
                  </Field>
                  <Field label="Telegram @username (for delivery)">
                    <input
                      className={inputCls + " num"}
                      placeholder="@username"
                      value={telegramUsername}
                      onChange={(e) => setTelegramUsername(e.target.value)}
                      data-testid="input-pay-telegram"
                    />
                  </Field>
                </div>

                <div className="rounded-xl border border-border/70 bg-secondary/30 px-3.5 py-2.5 text-[11.5px] text-muted-foreground flex items-center gap-2">
                  <QrCode className="h-4 w-4 text-primary shrink-0" />
                  <span>
                    Your unique BEP20 payment address, exact verification amount, and QR code will be generated on the next step.
                  </span>
                </div>

                <Btn
                  type="submit"
                  className="w-full"
                  disabled={generateInvoiceMut.isPending || customerName.trim().length < 2}
                  data-testid="button-generate-invoice"
                >
                  {generateInvoiceMut.isPending ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" /> Generating Invoice &amp; QR...
                    </>
                  ) : (
                    <>
                      Generate Invoice &amp; QR <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </Btn>
              </form>
            )}

            {checkoutStep === "invoice" && activeInvoice && (
              <div className="space-y-4">
                {/* Timer + Exact Amount Header */}
                <div className="rounded-xl border border-primary/40 bg-primary/10 p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[10.5px] uppercase tracking-wider text-primary font-semibold">
                      Send Exact USDT (BEP20)
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText(activeInvoice.invoice.exactAmount.toFixed(2), "exact-amt")}
                      className="inline-flex items-center gap-1.5 num text-2xl font-bold text-foreground mt-0.5 hover:text-primary transition"
                      data-testid="button-copy-exact-amount"
                    >
                      {activeInvoice.invoice.exactAmount.toFixed(2)} USDT
                      {copiedKey === "exact-amt" ? (
                        <Check className="h-4 w-4 text-primary" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                      )}
                    </button>
                    <div className="text-[11px] text-muted-foreground">
                      Order: ${activeInvoice.invoice.baseAmount.toFixed(2)} · Unique +$0.01 verification
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold num",
                        isExpired
                          ? "bg-destructive/15 text-destructive"
                          : "bg-background/90 text-primary border border-primary/30",
                      )}
                    >
                      <Clock className="h-3.5 w-3.5" />
                      {isExpired
                        ? "Expired"
                        : `${String(remMins).padStart(2, "0")}:${String(remSecs).padStart(2, "0")}`}
                    </div>
                  </div>
                </div>

                {/* Backend-Generated QR Code Card */}
                <div className="rounded-2xl border border-border bg-background/80 p-4 flex flex-col items-center gap-3">
                  <div className="flex items-center gap-1.5 rounded-xl bg-secondary p-1 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setQrMode("amount")}
                      className={cn(
                        "rounded-lg px-3 py-1 transition",
                        qrMode === "amount"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Exact Amount QR ({activeInvoice.invoice.exactAmount.toFixed(2)} USDT)
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrMode("address")}
                      className={cn(
                        "rounded-lg px-3 py-1 transition",
                        qrMode === "address"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Address Only QR
                    </button>
                  </div>

                  <div className="rounded-2xl bg-white p-3 shadow-md">
                    <img
                      src={qrMode === "amount" ? activeInvoice.qrDataUrl : activeInvoice.addressQrDataUrl}
                      alt="USDT BEP20 Payment QR Code"
                      className="h-52 w-52 object-contain"
                      data-testid="img-invoice-qr"
                    />
                  </div>
                  <div className="text-[11px] text-muted-foreground text-center">
                    {qrMode === "amount"
                      ? "Scan with Trust Wallet, MetaMask, or Web3 Wallet — exact USDT BEP20 amount is pre-filled."
                      : "Scan with any exchange withdrawal app (BNB Smart Chain / BEP20) and enter the exact amount above."}
                  </div>
                </div>

                {/* BEP20 Address (ONLY revealed after invoice generation) */}
                <button
                  type="button"
                  onClick={() => copyText(activeInvoice.bep20Address, "bep20-addr")}
                  className="w-full rounded-xl border border-border bg-background/80 px-3.5 py-3 text-left flex items-center justify-between gap-3 hover:border-primary/50 transition"
                  data-testid="button-copy-invoice-address"
                >
                  <div className="min-w-0">
                    <div className="text-[10.5px] uppercase tracking-wider text-muted-foreground font-semibold">
                      USDT (BEP20 · BNB Smart Chain) Address
                    </div>
                    <div className="text-xs text-primary num break-all mt-0.5">
                      {activeInvoice.bep20Address}
                    </div>
                  </div>
                  {copiedKey === "bep20-addr" ? (
                    <Check className="h-4 w-4 text-primary shrink-0" />
                  ) : (
                    <Copy className="h-4 w-4 text-muted-foreground shrink-0" />
                  )}
                </button>

                {activeInvoice.paymentInstructions.trim() && (
                  <div className="rounded-xl border border-border/70 bg-secondary/40 p-3 text-xs text-foreground leading-relaxed whitespace-pre-wrap">
                    <TelegramRichText text={activeInvoice.paymentInstructions} emojis={emojiList} />
                  </div>
                )}

                {isExpired ? (
                  <Btn
                    type="button"
                    className="w-full"
                    disabled={generateInvoiceMut.isPending}
                    onClick={() => generateInvoiceMut.mutate()}
                  >
                    <RefreshCw className="h-4 w-4" /> Invoice Expired — Generate Fresh Invoice &amp; QR
                  </Btn>
                ) : (
                  <form
                    className="space-y-3 pt-1 border-t border-border/70"
                    onSubmit={(e) => {
                      e.preventDefault();
                      submitTxMut.mutate();
                    }}
                  >
                    <Field label="Already sent? Paste BEP20 Transaction Hash (TxID)">
                      <input
                        required
                        className={inputCls + " num"}
                        placeholder="0x... (required to match your payment)"
                        value={txReference}
                        onChange={(e) => setTxReference(e.target.value)}
                        data-testid="input-pay-txref"
                      />
                    </Field>
                    <Btn
                      type="submit"
                      className="w-full"
                      disabled={submitTxMut.isPending || txReference.trim().length < 4}
                      data-testid="button-submit-payment-tx"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      {submitTxMut.isPending ? "Submitting..." : "Submit Transaction for Approval"}
                    </Btn>
                  </form>
                )}
              </div>
            )}

            {checkoutStep === "done" && (walletDeliveredOrder || activeInvoice) && (() => {
              const delivered = walletDeliveredOrder ?? invoiceStatusQ.data?.deliveredOrder ?? null;
              const isConfirmed = Boolean(walletDeliveredOrder || invoiceStatusQ.data?.status === "verified");
              return (
                <div className="rounded-xl border border-primary/40 bg-primary/10 p-5 space-y-3.5 text-center" data-testid="box-tx-submitted">
                  <CheckCircle2 className="h-8 w-8 text-primary mx-auto" />
                  <div className="font-display font-bold text-lg">
                    {delivered?.deliveredPayload
                      ? "Order Delivered — Here Is Your Coupon / Key!"
                      : isConfirmed
                        ? "Payment Confirmed!"
                        : "Payment Submitted for Approval!"}
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {walletDeliveredOrder ? (
                      <>
                        Order: <span className="num font-bold text-foreground">{walletDeliveredOrder.orderCode}</span>
                        <br />
                        Paid: <b>{walletDeliveredOrder.totalAmount.toFixed(2)} USDT</b> ({walletDeliveredOrder.productName} × {walletDeliveredOrder.quantity})
                      </>
                    ) : activeInvoice ? (
                      <>
                        Invoice: <span className="num font-bold text-foreground">{activeInvoice.invoice.referenceId}</span>
                        <br />
                        Amount: <b>{activeInvoice.invoice.exactAmount.toFixed(2)} USDT</b> ({activeInvoice.invoice.productName})
                      </>
                    ) : null}
                  </p>

                  {delivered?.deliveredPayload ? (
                    <div className="rounded-xl border border-primary/40 bg-card p-3.5 text-left space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-primary uppercase tracking-wider">
                        <span>Delivered Coupon / Credentials</span>
                        <button
                          type="button"
                          onClick={() => copyText(delivered.deliveredPayload!, "delivered-payload")}
                          className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/15 px-2 py-0.5 text-[11px] text-primary hover:bg-primary/25"
                        >
                          {copiedKey === "delivered-payload" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          {copiedKey === "delivered-payload" ? "Copied" : "Copy"}
                        </button>
                      </div>
                      <pre className="num text-xs text-foreground whitespace-pre-wrap break-all select-all">
                        {delivered.deliveredPayload}
                      </pre>
                      <div className="text-[11px] text-muted-foreground">
                        A permanent copy has also been sent to your linked Telegram DM &amp; saved under My Orders.
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {isConfirmed
                        ? "Your order is queued for manual delivery — your coupon/credentials will arrive in Telegram DM & My Orders shortly."
                        : "Waiting for payment verification — keep this open or check Telegram DM & My Orders once approved."}
                    </p>
                  )}

                  <Btn type="button" onClick={closeCheckout} className="mx-auto">
                    Back to Shop
                  </Btn>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
