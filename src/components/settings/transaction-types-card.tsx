"use client";

import { useState } from "react";
import { Eye, EyeOff, Plus, Tags, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useStore } from "@/lib/store/use-store";
import { setBusinessSetting } from "@/lib/store/store";
import { EXPENSE_CATEGORY_LABELS, pluralize } from "@/lib/format";
import { BUILT_IN_EXPENSE_CATEGORIES } from "@/lib/store/types";
import {
  BUILT_IN_INCOME,
  EXPENSE_KINDS_KEY,
  INCOME_KINDS_KEY,
  expenseKinds,
  incomeKinds,
  newKindKey,
  toStored,
  type CategoryDef,
} from "@/lib/transactions/categories";

/**
 * Settings → Transaction types: the kinds of expense and of other income the shop files
 * things under. Add one, rename one, or hide one from the pickers.
 *
 * A record keeps the kind's key, so a new name shows on every record already filed under it.
 * A kind with records can only be hidden, never removed, so nothing is left pointing nowhere.
 */
export function TransactionTypesCard() {
  const { businessSettings, categoryBudgets, entries } = useStore();
  // Kinds that only exist on older records (or a budget) are listed too, so they can be renamed.
  const budgetKeys = [...new Set([...Object.keys(categoryBudgets), ...entries.filter((e) => e.type === "EXPENSE" && e.category).map((e) => e.category as string)])];
  const used = (type: "EXPENSE" | "INCOME", key: string) => entries.filter((e) => e.type === type && (e.category ?? (type === "EXPENSE" ? "misc" : "other_income")) === key).length;

  const expenseBuiltIn = Object.fromEntries([...new Set([...BUILT_IN_EXPENSE_CATEGORIES, ...budgetKeys])].map((k) => [k, EXPENSE_CATEGORY_LABELS[k] ?? k]));
  const incomeBuiltIn = Object.fromEntries(BUILT_IN_INCOME.map((b) => [b.key, b.label]));

  return (
    <div className="flex flex-col gap-4">
      <KindList
        title="Expense categories"
        hint="What money going out is filed under. Ingredients and Packaging also ask which material was bought."
        list={expenseKinds(businessSettings, budgetKeys)}
        uses={(key) => used("EXPENSE", key)}
        onSave={(next) => setBusinessSetting(EXPENSE_KINDS_KEY, toStored(next, expenseBuiltIn))}
        placeholder="e.g. Rent"
      />
      <KindList
        title="Kinds of other income"
        hint="Money in that isn't a sale or capital. It counts toward money received and money earned, but not toward sales."
        list={incomeKinds(businessSettings)}
        uses={(key) => used("INCOME", key)}
        onSave={(next) => setBusinessSetting(INCOME_KINDS_KEY, toStored(next, incomeBuiltIn))}
        placeholder="e.g. Rental income"
      />
    </div>
  );
}

function KindList({
  title,
  hint,
  list,
  uses,
  onSave,
  placeholder,
}: {
  title: string;
  hint: string;
  list: CategoryDef[];
  uses: (key: string) => number;
  onSave: (next: CategoryDef[]) => void;
  placeholder: string;
}) {
  const [adding, setAdding] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);

  function rename(key: string) {
    const name = (drafts[key] ?? "").trim();
    setDrafts(({ [key]: _gone, ...rest }) => rest);
    const current = list.find((c) => c.key === key);
    if (!current || !name || name === current.label) return;
    if (list.some((c) => c.key !== key && c.label.toLowerCase() === name.toLowerCase())) return setMessage(`There's already one called “${name}”.`);
    onSave(list.map((c) => (c.key === key ? { ...c, label: name } : c)));
    setMessage(`Renamed to “${name}” — on every record filed under it too.`);
  }

  function add() {
    const name = adding.trim();
    if (!name) return;
    if (list.some((c) => c.label.toLowerCase() === name.toLowerCase())) return setMessage(`There's already one called “${name}”.`);
    onSave([...list, { key: newKindKey(name, list), label: name, hidden: false, builtIn: false }]);
    setAdding("");
    setMessage(`Added “${name}”.`);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Tags className="h-4 w-4" /> {title}
        </CardTitle>
        <p className="text-[13px] text-muted-foreground">{hint}</p>
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        <ul className="flex flex-col divide-y divide-line/10">
          {list.map((c) => {
            const n = uses(c.key);
            return (
              <li key={c.key} className={`flex items-center gap-2 py-1.5 ${c.hidden ? "opacity-55" : ""}`}>
                <input
                  aria-label={`Name of ${c.label}`}
                  value={drafts[c.key] ?? c.label}
                  onChange={(ev) => setDrafts((d) => ({ ...d, [c.key]: ev.target.value }))}
                  onBlur={() => rename(c.key)}
                  onKeyDown={(ev) => ev.key === "Enter" && (ev.currentTarget as HTMLInputElement).blur()}
                  className="h-10 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 text-[14.5px] outline-none hover:border-line/20 focus:border-cacao"
                />
                <span className="hidden shrink-0 text-[12px] text-muted-foreground min-[480px]:inline">
                  {n ? pluralize(n, "record") : "Not used yet"}
                  {c.hidden && " · hidden"}
                </span>
                <button
                  type="button"
                  onClick={() => onSave(list.map((x) => (x.key === c.key ? { ...x, hidden: !x.hidden } : x)))}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
                  title={c.hidden ? "Show it on the pickers again" : "Hide it from the pickers (records keep it)"}
                  aria-label={c.hidden ? `Show ${c.label}` : `Hide ${c.label}`}
                >
                  {c.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
                {!c.builtIn && n === 0 ? (
                  <button
                    type="button"
                    onClick={() => onSave(list.filter((x) => x.key !== c.key))}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-danger/10 hover:text-danger"
                    title="Remove it — nothing is filed under it"
                    aria-label={`Remove ${c.label}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                ) : (
                  <span className="w-9 shrink-0" />
                )}
              </li>
            );
          })}
        </ul>
        <div className="mt-2 flex gap-2">
          <input
            value={adding}
            onChange={(ev) => setAdding(ev.target.value)}
            onKeyDown={(ev) => ev.key === "Enter" && add()}
            placeholder={placeholder}
            aria-label={`New ${title.toLowerCase()}`}
            className="h-10 min-w-0 flex-1 rounded-lg border border-input bg-transparent px-3 text-[14.5px] outline-none focus:border-cacao"
          />
          <button type="button" onClick={add} className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-cacao px-4 text-[14px] font-semibold text-ivory active:scale-[0.97]">
            <Plus className="h-4 w-4" /> Add
          </button>
        </div>
        {message && <p className="mt-1 text-[12.5px] text-muted-foreground">{message}</p>}
      </CardContent>
    </Card>
  );
}
