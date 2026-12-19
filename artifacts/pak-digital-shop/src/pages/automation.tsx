import { useRef, useState } from "react";
import {
  useListBroadcasts, getListBroadcastsQueryKey, useSendBroadcast,
  useListSupportTickets, getListSupportTicketsQueryKey, useReplySupportTicket,
  useListActivityLogs, getListActivityLogsQueryKey,
} from "@workspace/api-client-react";
import { Megaphone, Send } from "lucide-react";
import { PageHeader, Panel, Rows, Empty, Pill, Btn, Seg, Field, inputCls, fmtDate, Tag, useRefreshAll } from "@/components/kit";
import { EmojiInsertBar } from "@/components/emoji-bar";
import { useToast } from "@/hooks/use-toast";

export default function Automation() {
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const broadcasts = useListBroadcasts({ query: { queryKey: getListBroadcastsQueryKey() } });
  const tickets = useListSupportTickets({ query: { queryKey: getListSupportTicketsQueryKey() } });
  const logs = useListActivityLogs({ query: { queryKey: getListActivityLogsQueryKey(), refetchInterval: 15000 } });
  const [b, setB] = useState({ title: "", message: "", audience: "all" as "all" | "customers" | "resellers" });
  const msgRef = useRef<HTMLTextAreaElement>(null);
  const [replies, setReplies] = useState<Record<number, string>>({});
  const [logCat, setLogCat] = useState("all");
  const send = useSendBroadcast({ mutation: { onSuccess: (r) => { refresh(); setB({ ...b, title: "", message: "" }); toast({ title: `Broadcast delivered to ${r.recipientCount} recipients` }); } } });
  const reply = useReplySupportTicket({ mutation: { onSuccess: () => { refresh(); toast({ title: "Ticket updated" }); } } });
  const auto = (broadcasts.data ?? []).filter((x) => /product/i.test(x.title) || x.channel !== "telegram");
  const cats = Array.from(new Set((logs.data ?? []).map((l) => l.category)));
  const shownLogs = (logs.data ?? []).filter((l) => logCat === "all" || l.category === logCat);

  return (
    <div>
      <PageHeader kicker="Automation" title="Broadcasts, support & logs" />
      <div className="grid lg:grid-cols-[380px_1fr] gap-4 mb-4">
        <Panel title={<span className="flex items-center gap-2"><Megaphone className="h-4 w-4" />Compose broadcast</span>}>
          <div className="space-y-3">
            <Seg testId="seg-audience" value={b.audience} onChange={(v) => setB({ ...b, audience: v })} options={[{ value: "all", label: "Everyone" }, { value: "customers", label: "Customers" }, { value: "resellers", label: "Resellers" }]} />
            <Field label="Title"><input className={inputCls} value={b.title} onChange={(e) => setB({ ...b, title: e.target.value })} data-testid="input-broadcast-title" /></Field>
            <Field label="Message">
              <textarea ref={msgRef} rows={5} className={inputCls + " h-auto py-2"} value={b.message} onChange={(e) => setB({ ...b, message: e.target.value })} data-testid="input-broadcast-message" />
              <EmojiInsertBar value={b.message} onChange={(v) => setB({ ...b, message: v })} textareaRef={msgRef} testIdPrefix="emoji-bar-broadcast" />
            </Field>
            <Btn className="w-full" disabled={!b.title || !b.message || send.isPending} onClick={() => send.mutate({ data: b })} data-testid="button-send-broadcast"><Send className="h-4 w-4" />{send.isPending ? "Sending..." : "Send broadcast"}</Btn>
          </div>
        </Panel>
        <Panel title="Broadcast history" action={<span className="text-xs text-muted-foreground">{auto.length} automated product alerts</span>}>
          {broadcasts.isLoading ? <Rows /> : !broadcasts.data?.length ? <Empty title="No broadcasts sent" /> : (
            <ul className="space-y-2 max-h-[400px] overflow-y-auto">
              {broadcasts.data.map((x) => (
                <li key={x.id} className="rounded-lg border p-3" data-testid={`row-broadcast-${x.id}`}>
                  <div className="flex items-center gap-2"><span className="font-semibold text-sm flex-1">{x.title}</span><Tag>{x.audience}</Tag><Tag>{x.channel}</Tag></div>
                  <div className="text-sm text-muted-foreground mt-1 line-clamp-2">{x.message}</div>
                  <div className="text-[11px] text-muted-foreground mt-1.5"><span className="num">{x.recipientCount}</span> recipients · {fmtDate(x.createdAt)}</div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel title="Support Bot tickets" className="mb-4">
        {tickets.isLoading ? <Rows /> : !tickets.data?.length ? <Empty title="Inbox zero" hint="Tickets from the Telegram Support Bot land here." /> : (
          <div className="grid md:grid-cols-2 gap-3">
            {tickets.data.map((tk) => (
              <div key={tk.id} className="rounded-lg border p-3 flex flex-col gap-2" data-testid={`card-ticket-${tk.id}`}>
                <div className="flex items-center gap-2"><div className="flex-1 min-w-0"><div className="font-semibold text-sm truncate">{tk.subject}</div><div className="text-xs text-muted-foreground">{tk.accountName}{tk.telegramUsername && ` · @${tk.telegramUsername}`} · {fmtDate(tk.createdAt)}</div></div><Pill value={tk.status} /></div>
                <div className="text-sm bg-secondary rounded-md p-2">{tk.message}</div>
                {tk.adminReply && <div className="text-sm bg-primary/10 text-primary rounded-md p-2 border-l-2 border-primary">{tk.adminReply}</div>}
                {tk.status !== "closed" && <>
                  <textarea rows={2} className={inputCls + " h-auto py-2"} placeholder="Reply via Support Bot" value={replies[tk.id] ?? ""} onChange={(e) => setReplies({ ...replies, [tk.id]: e.target.value })} data-testid={`input-reply-${tk.id}`} />
                  <div className="flex gap-2 justify-end">
                    <Btn variant="outline" className="h-8" onClick={() => reply.mutate({ id: tk.id, data: { status: "closed" } })} data-testid={`button-close-ticket-${tk.id}`}>Close</Btn>
                    <Btn className="h-8" disabled={!replies[tk.id]} onClick={() => reply.mutate({ id: tk.id, data: { status: "answered", adminReply: replies[tk.id] } })} data-testid={`button-reply-${tk.id}`}>Send reply</Btn>
                  </div>
                </>}
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Panel pad={false} title={<span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-primary live-dot" />Live activity log</span>} action={
        <select className={inputCls + " h-8 w-40"} value={logCat} onChange={(e) => setLogCat(e.target.value)} data-testid="select-log-category"><option value="all">All categories</option>{cats.map((c) => <option key={c} value={c}>{c}</option>)}</select>
      }>
        {logs.isLoading ? <div className="p-4"><Rows /></div> : !shownLogs.length ? <Empty title="No activity" /> : (
          <ul className="max-h-[440px] overflow-y-auto divide-y divide-border">
            {shownLogs.map((l) => (
              <li key={l.id} className="px-4 py-2.5 flex gap-3 text-sm" data-testid={`row-activity-${l.id}`}>
                <span className="num text-[11px] text-muted-foreground w-24 shrink-0 pt-0.5">{fmtDate(l.createdAt)}</span>
                <Tag>{l.category}</Tag>
                <div className="min-w-0"><span className="font-semibold">{l.actor}</span> <span>{l.action}</span><div className="text-xs text-muted-foreground truncate">{l.details}</div></div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
