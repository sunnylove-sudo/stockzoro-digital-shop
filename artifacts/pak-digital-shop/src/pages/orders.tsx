import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useListOrders, getListOrdersQueryKey, useDeliverOrderManually, type Order } from "@workspace/api-client-react";
import { Download, Send, Undo2, Eye, Copy } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader, Panel, Rows, Empty, ErrorState, Pill, Tag, Btn, Seg, inputCls, usd, Table, fmtDate, useRefreshAll } from "@/components/kit";
import { TelegramRichText } from "@/components/emoji-visual";
import { fetchTelegramEmojis, TG_EMOJIS_QUERY_KEY } from "@/pages/emojis";
import { useToast } from "@/hooks/use-toast";

export default function Orders() {
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const [status, setStatus] = useState("all");
  const [channel, setChannel] = useState("all");
  const [sel, setSel] = useState<Order | null>(null);
  const [payload, setPayload] = useState("");
  const params = { status: status === "all" ? undefined : status, channel: channel === "all" ? undefined : channel };
  const orders = useListOrders(params, { query: { queryKey: getListOrdersQueryKey(params) } });
  const tgEmojis = useQuery({ queryKey: TG_EMOJIS_QUERY_KEY, queryFn: fetchTelegramEmojis });
  const emojiList = tgEmojis.data ?? [];
  const deliver = useDeliverOrderManually({ mutation: { onSuccess: (o) => { refresh(); setSel(null); setPayload(""); toast({ title: `Order ${o.orderCode} ${o.status}` }); } } });
  const list = orders.data ?? [];
  const total = list.reduce((a, o) => a + o.totalAmount, 0);

  return (
    <div>
      <PageHeader kicker="Fulfillment" title="Orders & delivery">
        <a href="/api/exports/orders" className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border bg-card text-sm font-semibold hover:bg-secondary" data-testid="link-export-orders"><Download className="h-4 w-4" />Export CSV</a>
      </PageHeader>
      <div className="flex flex-wrap gap-3 mb-4 items-center">
        <Seg testId="seg-status" value={status} onChange={setStatus} options={[{ value: "all", label: "All" }, { value: "pending", label: "Pending" }, { value: "delivered", label: "Delivered" }, { value: "refunded", label: "Refunded" }, { value: "cancelled", label: "Cancelled" }]} />
        <Seg testId="seg-channel" value={channel} onChange={setChannel} options={[{ value: "all", label: "Every channel" }, { value: "web", label: "Web" }, { value: "telegram", label: "Telegram" }, { value: "api", label: "API" }]} />
        <div className="ml-auto text-sm text-muted-foreground"><span className="num font-semibold text-foreground">{list.length}</span> orders · <span className="num font-semibold text-foreground">{usd(total)}</span></div>
      </div>
      <Panel pad={false}>
        {orders.isLoading ? <div className="p-4"><Rows n={8} /></div> : orders.isError ? <ErrorState onRetry={() => orders.refetch()} /> : !list.length ? <Empty title="No orders match" hint="Try another status or channel filter." /> : (
          <Table head={["Order", "Buyer", "Product", "Qty", "Total", "Profit", "Channel", "Status", ""]}>
            {list.map((o) => (
              <tr key={o.id} data-testid={`row-order-${o.id}`}>
                <td><div className="num font-semibold text-xs">{o.orderCode}</div><div className="text-[11px] text-muted-foreground">{fmtDate(o.createdAt)}</div></td>
                <td><div className="text-sm">{o.accountName}</div><div className="text-[11px] text-muted-foreground capitalize">{o.accountRole}</div></td>
                <td className="text-sm"><TelegramRichText text={o.productName} emojis={emojiList} /> <span className="text-[10px] text-muted-foreground uppercase">{o.deliveryType}</span></td>
                <td className="num">{o.quantity}</td>
                <td className="num font-semibold">{usd(o.totalAmount)}</td>
                <td className="num text-primary">{usd(o.profitAmount)}</td>
                <td><Tag>{o.channel}</Tag></td>
                <td><Pill value={o.status} testId={`status-order-${o.id}`} /></td>
                <td className="text-right"><Btn variant={o.status === "pending" ? "gold" : "outline"} className="h-8" onClick={() => { setSel(o); setPayload(""); }} data-testid={`button-open-order-${o.id}`}>{o.status === "pending" ? <><Send className="h-3.5 w-3.5" />Fulfill</> : <><Eye className="h-3.5 w-3.5" />View</>}</Btn></td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <Dialog open={!!sel} onOpenChange={(v) => !v && setSel(null)}>
        <DialogContent className="max-w-lg">
          {sel && <>
            <DialogHeader><DialogTitle className="font-display text-xl">Order <span className="num">{sel.orderCode}</span></DialogTitle></DialogHeader>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="text-muted-foreground">Buyer</div><div>{sel.accountName}</div>
              <div className="text-muted-foreground">Product</div><div><TelegramRichText text={sel.productName} emojis={emojiList} /> x{sel.quantity}</div>
              <div className="text-muted-foreground">Total</div><div className="num">{usd(sel.totalAmount)}</div>
              <div className="text-muted-foreground">Status</div><div><Pill value={sel.status} /></div>
            </div>
            {sel.deliveredPayload && (
              <div className="rounded-lg bg-sidebar text-sidebar-foreground p-3 num text-xs whitespace-pre-wrap relative" data-testid="text-delivered-payload">
                {sel.deliveredPayload}
                <button className="absolute top-2 right-2 opacity-70 hover:opacity-100" onClick={() => { navigator.clipboard.writeText(sel.deliveredPayload ?? ""); toast({ title: "Copied" }); }} data-testid="button-copy-payload"><Copy className="h-3.5 w-3.5" /></button>
              </div>
            )}
            {sel.status === "pending" && <>
              <textarea rows={4} className={inputCls + " h-auto py-2 num text-xs"} placeholder="Paste credentials to deliver manually" value={payload} onChange={(e) => setPayload(e.target.value)} data-testid="input-deliver-payload" />
              <div className="flex justify-end gap-2">
                <Btn variant="outline" className="text-destructive" disabled={deliver.isPending} onClick={() => deliver.mutate({ id: sel.id, data: { status: "refunded" } })} data-testid="button-refund-order"><Undo2 className="h-4 w-4" />Refund to wallet</Btn>
                <Btn disabled={!payload.trim() || deliver.isPending} onClick={() => deliver.mutate({ id: sel.id, data: { status: "delivered", deliveredPayload: payload } })} data-testid="button-deliver-order"><Send className="h-4 w-4" />Deliver</Btn>
              </div>
            </>}
          </>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
