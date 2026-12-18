"use client";

import { useState } from "react";
import { UserPlus, Users } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useStore } from "@/lib/store/use-store";
import { formatPeso, pluralize } from "@/lib/format";
import { customerKey, deriveCustomers, suggestCustomers } from "@/lib/summary/customers";
import { cn } from "@/lib/utils";

/**
 * Buyer name field with like-spelling suggestions from past sales. Typing "aling nina" when
 * "Aling Nena" already exists surfaces her instead of quietly starting a second customer —
 * but any new name can still be typed straight in, since the list is only a suggestion.
 */
export function CustomerNameInput({
  value,
  onChange,
  className,
  inputClassName,
  placeholder = "Buyer name",
}: {
  value: string | null;
  onChange: (name: string | null) => void;
  className?: string;
  /** Styles the text box itself. `className` is only the wrapper the suggestion list hangs from. */
  inputClassName?: string;
  placeholder?: string;
}) {
  const { entries, customers: saved } = useStore();
  const [open, setOpen] = useState(false);
  // Buyers from past sales, plus customers saved on the Customers tab who haven't bought yet.
  const derived = deriveCustomers(entries);
  const customers = [
    ...derived,
    ...saved
      .filter((c) => !derived.some((d) => d.key === customerKey(c.name)))
      .map((c) => ({ key: customerKey(c.name), name: c.name, spellings: [c.name], orderCount: 0, totalSpent: 0, avgUnitPrice: null, avgOrderValue: 0, avgOrderQty: 0, lastOrderAt: null, firstOrderAt: null, purchases: [] })),
  ];
  const contactOf = (key: string) => saved.find((c) => customerKey(c.name) === key);
  const suggestions = suggestCustomers(value ?? "", customers);

  const typed = (value ?? "").trim();
  const picked = typed ? contactOf(customerKey(typed)) : undefined;
  const isKnown = customers.some((c) => c.key === customerKey(typed));
  const showNewHint = typed !== "" && !isKnown;

  return (
    <div className={cn("relative", className)}>
      <Input
        className={cn("h-9", inputClassName)}
        value={value ?? ""}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value || null)}
        onFocus={() => setOpen(true)}
        // Delayed so a click on a suggestion registers before the list unmounts.
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />

      {open && (suggestions.length > 0 || showNewHint) && (
        <div className="absolute z-50 mt-1 w-full overflow-hidden rounded-lg border border-border bg-card shadow-md">
          {showNewHint && (
            <div className="flex items-center gap-2 border-b border-border px-3 py-2 text-xs text-muted-foreground">
              <UserPlus className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                New customer: <span className="font-medium text-foreground">{typed}</span>
              </span>
            </div>
          )}
          {suggestions.map((c) => (
            <button
              key={c.key}
              type="button"
              // onMouseDown fires before the input's blur, so the pick isn't lost.
              onMouseDown={() => {
                onChange(c.name);
                setOpen(false);
              }}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-accent"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Users className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate text-foreground">{c.name}</span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {c.orderCount > 0 ? `${pluralize(c.orderCount, "order")} · ${formatPeso(c.totalSpent)}` : (contactOf(c.key)?.mobile ?? "Saved customer")}
              </span>
            </button>
          ))}
        </div>
      )}
      {/* A saved customer's details, so the right person is confirmed at a glance. */}
      {picked && (picked.mobile || picked.address) && (
        <p className="mt-1 truncate text-[12px] text-muted-foreground">{[picked.mobile, picked.address].filter(Boolean).join(" · ")}</p>
      )}
    </div>
  );
}
