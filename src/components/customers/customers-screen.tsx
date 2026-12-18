"use client";

import { useMemo, useState } from "react";
import { Mail, MapPin, Phone, Plus, Search, UserRound } from "lucide-react";
import { Page } from "@/components/layout/page";
import { BUTTON } from "@/components/ui/kit";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDeleteButton } from "@/components/data-table/confirm-delete-button";
import { useStore } from "@/lib/store/use-store";
import { addCustomer, deleteCustomer, updateCustomer } from "@/lib/store/store";
import { useCurrentUser } from "@/lib/auth/current-user";
import { customerKey, deriveCustomers, entriesForCustomer, type DerivedCustomer } from "@/lib/summary/customers";
import { outstanding } from "@/lib/transactions/ledger";
import { formatDate, formatPeso, pluralize } from "@/lib/format";
import type { Customer, CustomerType, Entry } from "@/lib/store/types";

export const CUSTOMER_TYPE_LABELS: Record<CustomerType, string> = {
  walk_in: "Walk-in",
  reseller: "Reseller",
  distributor: "Distributor",
  business: "Business",
  other: "Other",
};
const TYPES = Object.keys(CUSTOMER_TYPE_LABELS) as CustomerType[];

/** One row of the list: a saved customer, a buyer seen only on sales so far, or both. */
interface Row {
  key: string;
  name: string;
  saved: Customer | null;
  derived: DerivedCustomer | null;
  owed: number;
}

/**
 * Customers: who buys, how to reach them, and what they've bought.
 *
 * Saved details (address, mobile…) are kept here; orders are never stored twice — they're the
 * sales recorded under the customer's name. So every buyer on a sale is listed, saved or not, and
 * a buyer with no details yet can have them added in one tap.
 */
export function CustomersScreen() {
  const { customers, entries } = useStore();
  const me = useCurrentUser();
  const canEdit = me?.role === "executive" || me?.role === "admin";
  const [query, setQuery] = useState("");
  const [type, setType] = useState<CustomerType | "all">("all");
  const [open, setOpen] = useState<{ row: Row | null; fresh?: string } | null>(null);

  const rows = useMemo<Row[]>(() => {
    const derived = deriveCustomers(entries);
    const owedBy = new Map<string, number>();
    for (const e of entries) {
      if (e.type !== "SALE") continue;
      const k = customerKey(e.counterparty);
      const o = outstanding(e);
      if (k && o > 0) owedBy.set(k, (owedBy.get(k) ?? 0) + o);
    }
    const byKey = new Map<string, Row>();
    for (const c of customers) {
      const key = customerKey(c.name);
      byKey.set(key, { key, name: c.name, saved: c, derived: null, owed: 0 });
    }
    for (const d of derived) {
      const row = byKey.get(d.key);
      if (row) row.derived = d;
      else byKey.set(d.key, { key: d.key, name: d.name, saved: null, derived: d, owed: 0 });
    }
    for (const row of byKey.values()) row.owed = owedBy.get(row.key) ?? 0;
    return [...byKey.values()].sort((a, b) => (b.derived?.totalSpent ?? 0) - (a.derived?.totalSpent ?? 0) || a.name.localeCompare(b.name));
  }, [customers, entries]);

  const q = query.trim().toLowerCase();
  const shown = rows.filter((r) => {
    if (type !== "all" && r.saved?.customerType !== type) return false;
    if (!q) return true;
    return [r.name, r.saved?.mobile, r.saved?.address, r.saved?.email].some((v) => (v ?? "").toLowerCase().includes(q));
  });
  const savedCount = rows.filter((r) => r.saved).length;

  return (
    <Page
      title="Customers"
      right={
        <button type="button" className={BUTTON.primary} onClick={() => setOpen({ row: null, fresh: "" })}>
          <Plus className="h-4 w-4" /> Add customer
        </button>
      }
    >
      <div className="flex w-full max-w-5xl flex-col gap-4">
        <p className="text-[13.5px] text-muted-foreground">
          {pluralize(rows.length, "buyer")} · {savedCount} with saved details. Everyone who appears on a sale is listed; tap one to add their address and number.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, number or address"
              className="h-10 w-full rounded-full border border-line/15 bg-card pl-9 pr-3 text-[14px] outline-none focus:border-cacao"
            />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {(["all", ...TYPES] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setType(t)}
                aria-pressed={type === t}
                className={`h-9 rounded-full border px-3.5 text-[13px] transition active:scale-[0.97] ${
                  type === t ? "border-cacao bg-cacao font-semibold text-ivory" : "border-line/15 bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                {t === "all" ? "All" : CUSTOMER_TYPE_LABELS[t]}
              </button>
            ))}
          </div>
        </div>

        {shown.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line/20 px-4 py-10 text-center text-[14px] text-muted-foreground">
            {rows.length === 0 ? "No customers yet — they appear here as sales are logged, or add one now." : "No customer matches that."}
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-line/10 overflow-hidden rounded-2xl border border-line/10 bg-card">
            {shown.map((r) => (
              <li key={r.key}>
                <button type="button" onClick={() => setOpen({ row: r })} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-secondary/50 active:bg-secondary">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground">
                    <UserRound className="h-5 w-5" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-[15px] font-semibold">{r.name}</span>
                      {r.saved && <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">{CUSTOMER_TYPE_LABELS[r.saved.customerType]}</span>}
                    </span>
                    <span className="truncate text-[12.5px] text-muted-foreground">
                      {r.saved ? [r.saved.mobile, r.saved.address].filter(Boolean).join(" · ") || "No contact details yet" : "Seen on sales — tap to add their details"}
                    </span>
                  </span>
                  <span className="hidden shrink-0 flex-col items-end text-right min-[560px]:flex">
                    <span className="text-[14px] font-semibold tabular-nums">{r.derived ? formatPeso(Math.round(r.derived.totalSpent)) : "—"}</span>
                    <span className="text-[12px] text-muted-foreground">
                      {r.derived ? `${pluralize(r.derived.orderCount, "order")} · last ${formatDate(r.derived.lastOrderAt ?? "")}` : "No orders yet"}
                    </span>
                  </span>
                  {canEdit && r.owed > 0 && <span className="shrink-0 rounded-full bg-[var(--status-warning)]/10 px-2 py-0.5 text-[11.5px] font-semibold text-[var(--status-warning)]">Owes {formatPeso(Math.round(r.owed))}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {open && <CustomerDialog row={open.row} canEdit={canEdit} entries={entries} onClose={() => setOpen(null)} allNames={rows.map((r) => r.key)} />}
    </Page>
  );
}

function CustomerDialog({ row, canEdit, entries, onClose, allNames }: { row: Row | null; canEdit: boolean; entries: Entry[]; onClose: () => void; allNames: string[] }) {
  const saved = row?.saved ?? null;
  // Anyone can save a new buyer's details; changing saved ones is an Executive's or the Admin's.
  const editable = !saved || canEdit;
  const [name, setName] = useState(saved?.name ?? row?.name ?? "");
  const [mobile, setMobile] = useState(saved?.mobile ?? "");
  const [address, setAddress] = useState(saved?.address ?? "");
  const [email, setEmail] = useState(saved?.email ?? "");
  const [customerType, setCustomerType] = useState<CustomerType>(saved?.customerType ?? "walk_in");
  const [notes, setNotes] = useState(saved?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const sales = row ? entriesForCustomer(row.key, entries) : [];

  function save() {
    const trimmed = name.trim();
    if (!trimmed) return setError("Enter the customer's name.");
    const key = customerKey(trimmed);
    if (key !== row?.key && allNames.includes(key) && !(row && !saved)) return setError(`“${trimmed}” is already on the list.`);
    const fields = { name: trimmed, mobile: mobile.trim(), address: address.trim(), email: email.trim(), customerType, notes: notes.trim() };
    if (saved) updateCustomer(saved.id, fields);
    else addCustomer(fields);
    onClose();
  }

  const field = "h-11 w-full rounded-lg border border-input bg-transparent px-3 text-[15px] outline-none focus:border-cacao disabled:opacity-70";
  const label = "text-[13px] font-semibold text-muted-foreground";

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle className="font-display text-[22px]">{saved ? saved.name : row ? row.name : "New customer"}</DialogTitle>
          <DialogDescription>
            {row?.derived
              ? `${pluralize(row.derived.orderCount, "order")}, ${formatPeso(Math.round(row.derived.totalSpent))} in all · first ${formatDate(row.derived.firstOrderAt ?? "")}`
              : "Saved details show here and on the buyer box when logging a sale."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className={label}>
              Name <span className="text-danger">*</span>
            </span>
            <input value={name} onChange={(e) => setName(e.target.value)} disabled={!editable} className={field} placeholder="e.g. Aling Nena's Store" />
          </label>
          <div className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className={label}>
                <Phone className="mr-1 inline h-3.5 w-3.5" />
                Mobile number
              </span>
              <input value={mobile} onChange={(e) => setMobile(e.target.value)} disabled={!editable} inputMode="tel" className={field} placeholder="0917 123 4567" />
            </label>
            <label className="flex flex-col gap-1">
              <span className={label}>Type</span>
              <select value={customerType} onChange={(e) => setCustomerType(e.target.value as CustomerType)} disabled={!editable} className={field}>
                {TYPES.map((t) => (
                  <option key={t} value={t}>
                    {CUSTOMER_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1">
            <span className={label}>
              <MapPin className="mr-1 inline h-3.5 w-3.5" />
              Address
            </span>
            <input value={address} onChange={(e) => setAddress(e.target.value)} disabled={!editable} className={field} placeholder="Street, barangay, city" />
          </label>
          <label className="flex flex-col gap-1">
            <span className={label}>
              <Mail className="mr-1 inline h-3.5 w-3.5" />
              Email (optional)
            </span>
            <input value={email} onChange={(e) => setEmail(e.target.value)} disabled={!editable} inputMode="email" className={field} />
          </label>
          <label className="flex flex-col gap-1">
            <span className={label}>Notes</span>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} disabled={!editable} rows={2} className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-[15px] outline-none focus:border-cacao disabled:opacity-70" />
          </label>
          {!editable && <p className="text-[12.5px] text-muted-foreground">Only an Executive or the Admin can change a saved customer.</p>}
          {error && <p className="text-[13px] font-semibold text-danger">{error}</p>}

          {sales.length > 0 && (
            <div className="mt-1 flex flex-col gap-1.5">
              <span className={label}>Recent orders</span>
              <ul className="flex flex-col divide-y divide-line/10 rounded-xl border border-line/10">
                {sales.slice(0, 8).map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-3 px-3 py-2 text-[13.5px]">
                    <span className="min-w-0">
                      <span className="block truncate">{e.sku}</span>
                      <span className="text-[12px] text-muted-foreground">{formatDate(e.timestamp)}</span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">{formatPeso(e.amount ?? 0)}</span>
                  </li>
                ))}
              </ul>
              {sales.length > 8 && <span className="text-[12px] text-muted-foreground">…and {pluralize(sales.length - 8, "older order")}, on Transactions.</span>}
            </div>
          )}
        </div>

        <div className="mt-2 flex items-center justify-between gap-2">
          {saved && canEdit ? (
            <ConfirmDeleteButton
              label="Remove customer"
              onConfirm={() => {
                deleteCustomer(saved.id);
                onClose();
              }}
            />
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" className={BUTTON.secondary} onClick={onClose}>
              {editable ? "Cancel" : "Close"}
            </button>
            {editable && (
              <button type="button" className={BUTTON.primary} onClick={save}>
                {saved ? "Save" : "Save customer"}
              </button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
