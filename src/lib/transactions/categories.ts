import { EXPENSE_CATEGORY_LABELS } from "@/lib/format";
import { BUILT_IN_EXPENSE_CATEGORIES } from "@/lib/store/types";

/**
 * The kinds of expense and of other income, as the owners have named them.
 *
 * Each list is the built-in kinds plus whatever was added under Settings → Transaction types,
 * with the owners' own names over the built-in ones and any they've hidden. A record stores
 * the kind's key, never its name, so renaming a kind renames it on every record at once, and
 * hiding one only takes it off the pickers — records already filed under it keep it.
 *
 * Kept in the shop's settings (Shop Setup tab) as one JSON value per list.
 */
export interface CategoryDef {
  key: string;
  label: string;
  hidden: boolean;
  builtIn: boolean;
}

/** What's stored: every change from the built-in list, in order. */
interface StoredItem {
  key: string;
  label?: string;
  hidden?: boolean;
}

export const EXPENSE_KINDS_KEY = "expenseCategories";
export const INCOME_KINDS_KEY = "incomeCategories";

/** The kinds of other income to start with. */
export const BUILT_IN_INCOME: { key: string; label: string }[] = [
  { key: "refund", label: "Refunds" },
  { key: "interest", label: "Interest" },
  { key: "grant", label: "Grants & subsidies" },
  { key: "other_income", label: "Other income" },
];

function readStored(settings: Record<string, string>, key: string): StoredItem[] {
  try {
    const raw = JSON.parse(settings[key] ?? "[]");
    return Array.isArray(raw) ? raw.filter((x): x is StoredItem => x && typeof x.key === "string" && x.key.trim() !== "") : [];
  } catch {
    return [];
  }
}

function merge(builtIn: { key: string; label: string }[], stored: StoredItem[]): CategoryDef[] {
  const out: CategoryDef[] = builtIn.map((b) => ({ key: b.key, label: b.label, hidden: false, builtIn: true }));
  for (const s of stored) {
    const found = out.find((c) => c.key === s.key);
    if (found) {
      if (s.label?.trim()) found.label = s.label.trim();
      found.hidden = Boolean(s.hidden);
    } else {
      out.push({ key: s.key, label: s.label?.trim() || s.key, hidden: Boolean(s.hidden), builtIn: false });
    }
  }
  return out;
}

/**
 * Every kind of expense: the built-in ones, any that only exist because a budget names them
 * (how custom kinds were added before this list), and the owners' own.
 */
export function expenseKinds(settings: Record<string, string>, budgetCategories: string[] = []): CategoryDef[] {
  const builtIn = [...new Set([...BUILT_IN_EXPENSE_CATEGORIES, ...budgetCategories])].map((key) => ({ key, label: EXPENSE_CATEGORY_LABELS[key] ?? key }));
  return merge(builtIn, readStored(settings, EXPENSE_KINDS_KEY));
}

export function incomeKinds(settings: Record<string, string>): CategoryDef[] {
  return merge(BUILT_IN_INCOME, readStored(settings, INCOME_KINDS_KEY));
}

/** A kind's name as the owners call it, for any record (an expense's or an income's). */
export function kindLabel(settings: Record<string, string>, key: string | null | undefined, budgetCategories: string[] = []): string {
  if (!key) return EXPENSE_CATEGORY_LABELS.misc;
  return (
    expenseKinds(settings, budgetCategories).find((c) => c.key === key)?.label ??
    incomeKinds(settings).find((c) => c.key === key)?.label ??
    EXPENSE_CATEGORY_LABELS[key] ??
    key
  );
}

/** What to store for a list as edited: only what differs from the built-in kinds. */
export function toStored(list: CategoryDef[], builtInLabels: Record<string, string>): string {
  const items: StoredItem[] = list.flatMap((c) => {
    if (!c.builtIn) return [{ key: c.key, label: c.label, ...(c.hidden ? { hidden: true } : {}) }];
    const renamed = c.label !== builtInLabels[c.key];
    return renamed || c.hidden ? [{ key: c.key, ...(renamed ? { label: c.label } : {}), ...(c.hidden ? { hidden: true } : {}) }] : [];
  });
  return JSON.stringify(items);
}

/** A new kind's key from its name, unique within the list. */
export function newKindKey(label: string, existing: CategoryDef[]): string {
  const base =
    label
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "") || "kind";
  let key = base;
  for (let i = 2; existing.some((c) => c.key === key); i++) key = `${base}_${i}`;
  return key;
}

// ── The names in use right now ─────────────────────────────────────────────────────────
// Reports, the table, the charts and BAi all print a kind's name from its key. Rather than pass
// the settings down to each, the store keeps this up to date as the settings change
// (lib/store/store.ts), and the server sets it from the settings it loaded (lib/ai/agent-tools).

let current: Record<string, string> = {};

export function setKindLabels(settings: Record<string, string>, budgetCategories: string[] = []) {
  current = Object.fromEntries([...expenseKinds(settings, budgetCategories), ...incomeKinds(settings)].map((c) => [c.key, c.label]));
}

/** A kind's name, as the owners call it now. */
export function labelOfKind(key: string | null | undefined): string {
  if (!key) return EXPENSE_CATEGORY_LABELS.misc;
  return current[key] ?? EXPENSE_CATEGORY_LABELS[key] ?? BUILT_IN_INCOME.find((b) => b.key === key)?.label ?? key;
}

/** Every kind's name, for pickers that take a key → name map. */
export function kindLabelMap(): Record<string, string> {
  return { ...EXPENSE_CATEGORY_LABELS, ...Object.fromEntries(BUILT_IN_INCOME.map((b) => [b.key, b.label])), ...current };
}
