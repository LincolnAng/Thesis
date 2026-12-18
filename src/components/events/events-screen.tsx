"use client";

import { useMemo, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, CalendarDays, Plus, Store, TriangleAlert } from "lucide-react";
import { Page } from "@/components/layout/page";
import { BUTTON } from "@/components/ui/kit";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDeleteButton } from "@/components/data-table/confirm-delete-button";
import { useStore } from "@/lib/store/use-store";
import { addEvent, deleteEvent, sendStockBackFromEvent, sendStockToEvent, updateEvent } from "@/lib/store/store";
import { useCurrentUser } from "@/lib/auth/current-user";
import { summarizeEvents, type EventSummary } from "@/lib/summary/events";
import { fullName } from "@/lib/summary/product-sizes";
import { formatDate, formatNumber, formatPeso, pluralize } from "@/lib/format";
import type { BusinessEvent, Product } from "@/lib/store/types";

const KIND_LABELS: Record<BusinessEvent["kind"], string> = { event: "Event or bazaar", distributor: "Shop or distributor" };

/**
 * Events: bazaars, fairs, and shops that hold some of the stock.
 *
 * Stock sent to an event leaves Inventory the moment it goes; sales logged "at the event" come
 * out of what's there, not the main shelf; whatever comes back unsold goes back into Inventory.
 * What an event holds is always worked out from those movements and its sales
 * (lib/summary/events), so the count can't drift from the records.
 */
export function EventsScreen() {
  const { events, eventStock, entries, products } = useStore();
  const me = useCurrentUser();
  const canDelete = me?.role === "executive" || me?.role === "admin";
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const summaries = useMemo(() => summarizeEvents(events, eventStock, entries, products), [events, eventStock, entries, products]);
  // Read live, so the dialog follows stock as it moves.
  const open = summaries.find((s) => s.event.id === openId) ?? null;
  const running = summaries.filter((s) => s.event.status === "open");
  const stockOut = running.reduce((n, s) => n + s.totalOnHand, 0);
  const sales = summaries.reduce((n, s) => n + s.revenue, 0);

  return (
    <Page
      title="Events"
      right={
        <button type="button" className={BUTTON.primary} onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" /> New event
        </button>
      }
    >
      <div className="flex w-full max-w-5xl flex-col gap-5">
        <div className="grid grid-cols-1 gap-3 min-[560px]:grid-cols-3">
          <Stat label="Running now" value={String(running.length)} note={running.length ? running.map((s) => s.event.name).slice(0, 2).join(", ") : "None"} />
          <Stat label="Stock out at events" value={formatNumber(stockOut)} note="Not in Inventory until it's sold or brought back" />
          <Stat label="Sold at events" value={formatPeso(Math.round(sales))} note="Every event, all time" />
        </div>

        {summaries.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line/20 px-6 py-12 text-center">
            <Store className="h-8 w-8 text-muted-foreground" />
            <p className="font-semibold">No events yet</p>
            <p className="max-w-md text-[13.5px] text-muted-foreground">
              A weekend bazaar, a trade fair, or a shop that keeps some of your stock. Send stock there and it leaves Inventory until it sells or comes back.
            </p>
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-3 min-[760px]:grid-cols-2">
            {summaries.map((s) => (
              <li key={s.event.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(s.event.id)}
                  className="flex w-full flex-col gap-2 rounded-2xl border border-line/10 bg-card p-4 text-left transition hover:border-cacao/40 active:scale-[0.99]"
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block truncate text-[16px] font-semibold">{s.event.name}</span>
                      <span className="flex items-center gap-1 text-[12.5px] text-muted-foreground">
                        <CalendarDays className="h-3.5 w-3.5" />
                        {datesOf(s.event)} · {KIND_LABELS[s.event.kind]}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${
                        s.event.status === "open" ? "bg-success/10 text-success" : "bg-secondary text-muted-foreground"
                      }`}
                    >
                      {s.event.status === "open" ? "Running" : "Finished"}
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
                    <span>
                      <b className="tabular-nums">{formatNumber(s.totalOnHand)}</b> <span className="text-muted-foreground">still there</span>
                    </span>
                    <span>
                      <b className="tabular-nums">{formatNumber(s.totalSold)}</b> <span className="text-muted-foreground">sold</span>
                    </span>
                    <span>
                      <b className="tabular-nums">{formatPeso(Math.round(s.revenue))}</b> <span className="text-muted-foreground">in sales</span>
                    </span>
                  </span>
                  {s.event.status === "closed" && s.totalOnHand > 0 && (
                    <span className="flex items-center gap-1 text-[12.5px] font-semibold text-[var(--status-warning)]">
                      <TriangleAlert className="h-3.5 w-3.5" /> Finished with {formatNumber(s.totalOnHand)} not brought back
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {creating && (
        <NewEventDialog
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            setOpenId(id);
          }}
        />
      )}
      {open && <EventDialog summary={open} products={products} canDelete={canDelete} onClose={() => setOpenId(null)} />}
    </Page>
  );
}

function datesOf(e: BusinessEvent): string {
  if (!e.startDate) return e.kind === "distributor" ? "Ongoing" : "No date yet";
  const from = formatDate(e.startDate);
  return e.endDate && e.endDate !== e.startDate ? `${from} – ${formatDate(e.endDate)}` : from;
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-2xl border border-line/10 bg-card px-4 py-3">
      <div className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="font-display text-[24px] font-semibold tabular-nums">{value}</div>
      <div className="truncate text-[12px] text-muted-foreground">{note}</div>
    </div>
  );
}

const field = "h-10 w-full rounded-lg border border-input bg-transparent px-3 text-[14.5px] outline-none focus:border-cacao";
const label = "text-[13px] font-semibold text-muted-foreground";
const qtyOf = (text: string) => {
  const n = Number(text);
  return Number.isFinite(n) && n > 0 ? n : null;
};

function NewEventDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<BusinessEvent["kind"]>("event");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [notes, setNotes] = useState("");

  function create() {
    if (!name.trim()) return;
    const created = addEvent({ name: name.trim(), kind, startDate: startDate || null, endDate: endDate || startDate || null, status: "open", notes: notes.trim() });
    onCreated(created.id);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="font-display text-[22px]">New event</DialogTitle>
          <DialogDescription>Then send stock to it from its page.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className={label}>Name</span>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} className={field} placeholder="e.g. Christmas bazaar at the mall" />
          </label>
          <label className="flex flex-col gap-1">
            <span className={label}>What is it?</span>
            <select value={kind} onChange={(e) => setKind(e.target.value as BusinessEvent["kind"])} className={field}>
              <option value="event">Event or bazaar — a few days</option>
              <option value="distributor">Shop or distributor — keeps stock for a while</option>
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className={label}>From</span>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={field} />
            </label>
            <label className="flex flex-col gap-1">
              <span className={label}>To</span>
              <input type="date" value={endDate} min={startDate || undefined} onChange={(e) => setEndDate(e.target.value)} className={field} />
            </label>
          </div>
          <label className="flex flex-col gap-1">
            <span className={label}>Notes</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className={field} placeholder="Booth number, contact person…" />
          </label>
          <div className="mt-1 flex justify-end gap-2">
            <button type="button" className={BUTTON.secondary} onClick={onClose}>
              Cancel
            </button>
            <button type="button" className={BUTTON.primary} onClick={create} disabled={!name.trim()}>
              Create event
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function EventDialog({ summary, products, canDelete, onClose }: { summary: EventSummary; products: Product[]; canDelete: boolean; onClose: () => void }) {
  const { event, holdings } = summary;
  const nameOf = (id: string) => {
    const p = products.find((x) => x.id === id);
    return p ? fullName(p, products) : "Unknown product";
  };
  const sorted = [...products].sort((a, b) => fullName(a, products).localeCompare(fullName(b, products)));
  const [sendId, setSendId] = useState(sorted.find((p) => p.stockQty > 0)?.id ?? sorted[0]?.id ?? "");
  const [sendQty, setSendQty] = useState("");
  const [back, setBack] = useState<Record<string, string>>({});
  const [confirmClose, setConfirmClose] = useState(false);

  const sendProduct = products.find((p) => p.id === sendId);
  const requested = qtyOf(sendQty);
  // Stock can only go out from what Inventory has: asking for more is stopped, not quietly cut.
  const tooMuch = requested !== null && sendProduct != null && requested > sendProduct.stockQty;

  function send() {
    if (!sendProduct || requested === null || tooMuch) return;
    sendStockToEvent(event.id, sendProduct.id, requested);
    setSendQty("");
  }
  function bringBack(productId: string, onHand: number) {
    const q = qtyOf(back[productId] ?? "");
    if (q === null || q > onHand) return;
    sendStockBackFromEvent(event.id, productId, q);
    setBack((b) => ({ ...b, [productId]: "" }));
  }
  function bringAllBack() {
    for (const h of holdings) if (h.onHand > 0) sendStockBackFromEvent(event.id, h.productId, h.onHand);
  }
  function finish() {
    // Finishing returns whatever is left, so nothing sent out stays missing from Inventory.
    bringAllBack();
    updateEvent(event.id, { status: "closed" });
    setConfirmClose(false);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle className="font-display text-[22px]">{event.name}</DialogTitle>
          <DialogDescription>
            {datesOf(event)} · {KIND_LABELS[event.kind]}
            {event.notes ? ` · ${event.notes}` : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              ["Still there", formatNumber(summary.totalOnHand)],
              ["Sold", formatNumber(summary.totalSold)],
              ["Sales", formatPeso(Math.round(summary.revenue))],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-secondary/60 px-2 py-2.5">
                <div className="text-[11.5px] font-semibold text-muted-foreground">{k}</div>
                <div className="font-display text-[19px] font-semibold tabular-nums">{v}</div>
              </div>
            ))}
          </div>

          {event.status === "open" && (
            <div className="flex flex-col gap-2">
              <h3 className="text-[14px] font-semibold">Send stock out</h3>
              <p className="-mt-1 text-[12.5px] text-muted-foreground">Taken off Inventory now. Sales logged at this event come out of it.</p>
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex min-w-[200px] flex-1 flex-col gap-1">
                  <span className={label}>Product</span>
                  <select value={sendId} onChange={(e) => setSendId(e.target.value)} className={field}>
                    {sorted.map((p) => (
                      <option key={p.id} value={p.id}>
                        {fullName(p, products)} — {formatNumber(p.stockQty)} in stock
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex w-28 flex-col gap-1">
                  <span className={label}>How many</span>
                  <input inputMode="decimal" value={sendQty} onChange={(e) => setSendQty(e.target.value.replace(/[^0-9.]/g, ""))} className={field} aria-invalid={tooMuch} />
                </label>
                <button type="button" className={`${BUTTON.primary} h-10`} disabled={requested === null || tooMuch} onClick={send}>
                  <ArrowUpRight className="h-4 w-4" /> Send
                </button>
              </div>
              {tooMuch && sendProduct && (
                <p className="text-[12.5px] font-semibold text-danger">
                  Inventory has only {formatNumber(sendProduct.stockQty)} of {fullName(sendProduct, products)}.
                </p>
              )}
            </div>
          )}

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[14px] font-semibold">At the event</h3>
              {summary.totalOnHand > 0 && (
                <button type="button" onClick={bringAllBack} className="inline-flex items-center gap-1 text-[13px] font-semibold text-cacao">
                  <ArrowDownLeft className="h-4 w-4" /> Bring everything back
                </button>
              )}
            </div>
            {holdings.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line/20 px-3 py-6 text-center text-[13.5px] text-muted-foreground">Nothing sent here yet.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {holdings.map((h) => (
                  <li key={h.productId} className="rounded-xl border border-line/10 px-3 py-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold">{nameOf(h.productId)}</span>
                      <span className="text-[13px] text-muted-foreground">
                        <b className="text-foreground tabular-nums">{formatNumber(h.onHand)}</b> left
                      </span>
                    </div>
                    <p className="text-[12px] text-muted-foreground">
                      {formatNumber(h.sentOut)} sent · {formatNumber(h.sold)} sold
                      {h.lost > 0 && ` · ${formatNumber(h.lost)} spoiled`}
                      {h.broughtBack > 0 && ` · ${formatNumber(h.broughtBack)} brought back`}
                      {h.revenue > 0 && ` · ${formatPeso(Math.round(h.revenue))}`}
                    </p>
                    {h.oversold && (
                      <p className="mt-1 flex items-center gap-1 text-[12px] text-[var(--status-warning)]">
                        <TriangleAlert className="h-3.5 w-3.5" /> More was sold here than was sent — check the counts.
                      </p>
                    )}
                    {h.onHand > 0 && (
                      <div className="mt-2 flex items-center gap-2">
                        <input
                          inputMode="decimal"
                          placeholder="How many"
                          value={back[h.productId] ?? ""}
                          onChange={(e) => setBack((b) => ({ ...b, [h.productId]: e.target.value.replace(/[^0-9.]/g, "") }))}
                          className="h-9 w-28 rounded-lg border border-input bg-transparent px-3 text-[14px] outline-none focus:border-cacao"
                        />
                        <button type="button" className={`${BUTTON.secondary} h-9`} onClick={() => bringBack(h.productId, h.onHand)}>
                          <ArrowDownLeft className="h-4 w-4" /> Bring back
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {confirmClose ? (
            <div className="flex flex-col gap-2 rounded-xl border border-cacao/30 bg-cacao/[0.06] p-3">
              <p className="text-[13.5px]">
                Finish <b>{event.name}</b>? The {pluralize(summary.totalOnHand, "unsold item")} still there go back into Inventory.
              </p>
              <div className="flex justify-end gap-2">
                <button type="button" className={BUTTON.secondary} onClick={() => setConfirmClose(false)}>
                  Not yet
                </button>
                <button type="button" className={BUTTON.primary} onClick={finish}>
                  Bring back and finish
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 border-t border-line/10 pt-4">
              {event.status === "open" ? (
                <button type="button" className={BUTTON.secondary} onClick={() => (summary.totalOnHand > 0 ? setConfirmClose(true) : finish())}>
                  Finish event
                </button>
              ) : (
                <button type="button" className={BUTTON.secondary} onClick={() => updateEvent(event.id, { status: "open" })}>
                  Reopen
                </button>
              )}
              {canDelete && (
                <span className="flex items-center gap-1 text-[12.5px] text-muted-foreground">
                  <ConfirmDeleteButton
                    label="Delete event"
                    onConfirm={() => {
                      bringAllBack();
                      deleteEvent(event.id);
                      onClose();
                    }}
                  />
                  Delete
                </span>
              )}
              <button type="button" className={`${BUTTON.primary} ml-auto`} onClick={onClose}>
                Done
              </button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
