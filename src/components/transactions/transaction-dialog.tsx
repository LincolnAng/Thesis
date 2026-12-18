"use client";

import { useMemo, useState } from "react";
import { Coins, MapPin, Trash2, Banknote, Check, CircleCheck, Clock, FileText, Smartphone, CalendarRange, CalendarCheck, HandCoins, Heart, Boxes, Landmark, Minus, PackageX, Plus, Receipt, Search, ShoppingBag, Tag, Wrench, X, type LucideIcon } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Segmented, type Choice } from "@/components/ui/segmented";
import { SearchSelect } from "@/components/ui/search-select";
import { CustomerNameInput } from "@/components/customers/customer-name-input";
import { SupplierNameInput } from "@/components/suppliers/supplier-name-input";
import { ConfirmDeleteButton } from "@/components/data-table/confirm-delete-button";
import { useStore } from "@/lib/store/use-store";
import { useCostContext } from "@/lib/summary/use-cost-context";
import { effectiveProductPrice, productCostPerJar } from "@/lib/summary/recipe-cost";
import { spoiledValue } from "@/lib/summary/spoilage";
import { expenseKinds, incomeKinds } from "@/lib/transactions/categories";
import { familiesOf, fullName, sizeName } from "@/lib/summary/product-sizes";
import { findProduct } from "@/lib/summary/product-match";
import { addPayment, dueFromTerms, FREQUENCY_LABELS, frequencyLabel, installmentSchedule, outstanding, paidSoFar, PAYMENT_TERMS, UNIT_WORDS } from "@/lib/transactions/ledger";
import { describeOrder, lineSubtotal, orderQuantity, orderTotal } from "@/lib/transactions/order-lines";
import { COMMON_BANKS, COMMON_EWALLETS, describePaymentMethod, formatDate, formatPeso, namesProvider } from "@/lib/format";
import { PAYROLL_CATEGORIES } from "@/lib/auth/permissions";
import { isMaterialWaste, MATERIAL_WASTE } from "@/lib/transactions/waste";
import { groupOf, materialStanding } from "@/lib/summary/material-stock";
import { cacaoUtilizationPct } from "@/lib/summary/business-config";
import { branchesOf, mainBranch } from "@/lib/inventory/branches";
import { suggestedPriceAtBranch as priceAtBranch } from "@/lib/inventory/branch-prices";
import { currentUser } from "@/lib/auth/current-user";
import Link from "next/link";
import { addSupplierPrice, updateRawMaterial } from "@/lib/store/store";
import type { Entry, InstallmentFrequency, InstallmentUnit, OrderLine, PaymentMethod, PriceType, Product } from "@/lib/store/types";
import type { EntryDraft } from "@/lib/home/describe-entry";

/** The big decisions: equal tiles, icon over label, one row. */
function Tiles<T extends string>({ choices, value, onChange, ariaLabel }: { choices: Choice<T>[]; value: T; onChange: (v: T) => void; ariaLabel: string }) {
  return (
    <div
      // Six kinds don't fit one row on a phone: three a row there, all six from tablet width.
      className={`grid gap-2 ${choices.length > 5 ? "grid-cols-3 min-[560px]:grid-cols-6" : ""}`}
      style={choices.length > 5 ? undefined : { gridTemplateColumns: `repeat(${choices.length}, minmax(0, 1fr))` }}
      role="radiogroup"
      aria-label={ariaLabel}
    >
      {choices.map(({ value: v, label, icon: Icon }) => {
        const on = value === v;
        return (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(v)}
            className={`flex h-[68px] flex-col items-center justify-center gap-1 rounded-xl border text-[13px] font-semibold transition active:scale-[0.97] ${
              on ? "border-cacao bg-cacao text-ivory shadow-sm" : "border-line/20 bg-card hover:border-cacao/50 hover:bg-secondary/50"
            }`}
          >
            <Icon className="h-5 w-5" strokeWidth={1.9} />
            {label}
          </button>
        );
      })}
    </div>
  );
}

const KIND_ICON: Record<Kind, LucideIcon> = { sale: ShoppingBag, income: Coins, expense: Receipt, investment: Landmark, spoilage: PackageX, waste: Trash2 };
const PRICE_CHOICES: Choice<Exclude<PriceType, null>>[] = [
  { value: "standard", label: "Regular", icon: Tag },
  { value: "friend", label: "Friend", icon: Heart },
  { value: "wholesale", label: "Wholesale", icon: Boxes },
];
const METHOD_CHOICES: Choice<PaymentMethod>[] = [
  { value: "cash", label: "Cash", icon: Banknote },
  { value: "bank_transfer", label: "Bank transfer", icon: Landmark },
  { value: "ewallet", label: "E-wallet", icon: Smartphone },
  { value: "check", label: "Cheque", icon: FileText },
];
const FREQUENCIES: InstallmentFrequency[] = ["weekly", "monthly", "quarterly", "yearly", "custom"];
const UNITS: InstallmentUnit[] = ["day", "week", "month"];

/** A payment the ledger refused (more than is owed, a future date…), shown to the person as is. */
class PaymentRefused extends Error {}

/**
 * Add or change a transaction — one compact form, laid out by what kind of transaction it is:
 *
 *   Sale         tick the products in the order and how many of each; the total adds itself up
 *   Other income money in that isn't a sale — a refund, interest, a grant — and what kind
 *   Expense      what it was for, its category, how much, and whether it's paid yet
 *   Investment   money put in (capital) or something bought to keep (a long-term asset)
 *   Spoilage     what was lost and how many
 *
 * Paying later turns a sale into a receivable and an expense or asset into a payable; a bank
 * transfer asks which bank (only the bank — never an account). Choosing how something will be
 * paid never marks it paid: payments are recorded, with their date, when they happen — here,
 * under "Record a payment", when the transaction is opened again.
 *
 * Save checks the form, saves once, and closes. Cancel closes without saving, and asks first if
 * anything was typed.
 */

type Kind = "sale" | "income" | "expense" | "investment" | "spoilage" | "waste";
type InvestmentKind = "capital" | "asset";
type When = "now" | "later";

const KIND_LABEL: Record<Kind, string> = { sale: "Sale", income: "Other income", expense: "Expense", investment: "Investment", spoilage: "Spoilage", waste: "Waste" };

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function dayOf(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
/** A date picked in the form, keeping the original time of day so ordering within a day holds. */
function stamp(day: string, original?: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = original ? new Date(original) : new Date();
  return new Date(y, m - 1, d, t.getHours(), t.getMinutes(), t.getSeconds()).toISOString();
}
const num = (raw: string) => {
  const n = Number(raw.replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

function kindOf(e: Entry | null): Kind {
  if (!e) return "sale";
  if (e.type === "EXPENSE") return "expense";
  if (e.type === "INCOME") return "income";
  if (e.type === "CAPITAL" || e.type === "ASSET") return "investment";
  if (e.type === "WASTE") return isMaterialWaste(e) ? "waste" : "spoilage";
  return "sale";
}

interface Line {
  /** Product id, or a key for a line whose product no longer exists. */
  key: string;
  productId: string | null;
  name: string;
  qty: string;
  price: string;
}

/** An existing sale as order lines — its own lines, or its single product as one line. */
function linesOf(e: Entry | null, products: Product[]): Line[] {
  if (!e || e.type !== "SALE") return [];
  if (e.lineItems?.length) {
    return e.lineItems.map((l, i) => ({
      key: l.productId ?? `gone-${i}`,
      productId: l.productId,
      name: l.name,
      qty: String(l.quantity),
      price: String(l.unitPrice),
    }));
  }
  if (!e.sku) return [];
  const product = findProduct(products, e.sku);
  const qty = e.quantity && e.quantity > 0 ? e.quantity : 1;
  const unit = e.amount != null ? Math.round((e.amount / qty) * 100) / 100 : 0;
  return [{ key: product?.id ?? "gone-0", productId: product?.id ?? null, name: product ? fullName(product, products) : e.sku, qty: String(qty), price: String(unit) }];
}

/** Expense categories that buy something on the materials list in Costing: an expense in one of
 * these names the material and how much, so it adds to that material's stock. */
const MATERIAL_CATEGORIES = new Set(["raw_materials", "packaging"]);
const isMaterialCategory = (c: string | null | undefined) => MATERIAL_CATEGORIES.has(c ?? "");

export function TransactionDialog({
  open,
  onOpenChange,
  existing,
  exec,
  onSave,
  onDelete,
  title,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The transaction being changed; null to add a new one. */
  existing: Entry | null;
  exec: boolean;
  onSave: (draft: EntryDraft) => void;
  onDelete?: () => void;
  /** Overrides the heading, e.g. when a prefilled draft is really a new transaction. */
  title?: string;
}) {
  const { products, categoryBudgets, rawMaterials, entries, businessSettings, suppliers, events } = useStore();
  const costCtx = useCostContext();
  const e = existing;

  // --- form state -----------------------------------------------------------------------
  const [kind, setKind] = useState<Kind>(kindOf(e));
  const [invKind, setInvKind] = useState<InvestmentKind>(e?.type === "CAPITAL" ? "capital" : "asset");
  const [date, setDate] = useState(e ? dayOf(e.timestamp) : today());
  const [notes, setNotes] = useState(e?.notes ?? "");
  // Which branch it happened at (CDO, Manila…). Prices and stock follow the branch.
  const branches = branchesOf(businessSettings);
  const [branch, setBranch] = useState(e?.branch && branches.some((b) => b.id === e.branch) ? e.branch : mainBranch(branches).id);
  // Sale
  const [priceType, setPriceType] = useState<Exclude<PriceType, null>>(e?.priceType ?? "standard");
  const [lines, setLines] = useState<Line[]>(() => linesOf(e, products));
  const [customer, setCustomer] = useState<string | null>(e?.type === "SALE" ? e.counterparty : null);
  // Sold at an event: it comes out of what was sent there, not the main shelf (lib/summary/events).
  const [saleEvent, setSaleEvent] = useState(e?.type === "SALE" ? (e.eventId ?? "") : "");
  const eventChoices = events.filter((ev) => ev.status === "open" || ev.id === saleEvent);
  // Expense / asset / capital
  const [what, setWhat] = useState(e && e.type !== "SALE" && e.type !== "WASTE" && e.type !== "CAPITAL" ? (e.sku ?? "") : "");
  // An expense's or other income's kind, as the owners have named and ordered them in Settings.
  const budgetKeys = [...new Set([...Object.keys(categoryBudgets), ...entries.filter((x) => x.type === "EXPENSE" && x.category).map((x) => x.category as string)])];
  const expenseKindList = expenseKinds(businessSettings, budgetKeys);
  const incomeKindList = incomeKinds(businessSettings);
  const [category, setCategory] = useState(e?.type === "EXPENSE" ? (e.category ?? "misc") : "misc");
  const [incomeKind, setIncomeKind] = useState(e?.type === "INCOME" ? (e.category ?? "other_income") : "other_income");
  const [amount, setAmount] = useState(e && e.type !== "SALE" && e.type !== "WASTE" && e.amount != null ? String(e.amount) : "");
  const [party, setParty] = useState<string | null>(e && e.type !== "SALE" ? e.counterparty : null);
  // Ingredients and packaging: which material on the Costing list was bought, and how much.
  const boughtMaterial = e?.type === "EXPENSE" && isMaterialCategory(e.category);
  const [matId, setMatId] = useState(
    boughtMaterial ? (rawMaterials.find((m) => m.name.trim().toLowerCase() === (e?.sku ?? "").trim().toLowerCase())?.id ?? "") : "",
  );
  const [matQty, setMatQty] = useState(boughtMaterial && e?.quantity ? String(e.quantity) : "");
  // Spoilage
  const [lostProduct, setLostProduct] = useState(e?.type === "WASTE" && !isMaterialWaste(e) ? (findProduct(products, e.sku)?.id ?? "") : "");
  // Waste: which raw material or packaging was lost.
  const [lostMaterial, setLostMaterial] = useState(
    e && isMaterialWaste(e) ? (rawMaterials.find((m) => m.name.trim().toLowerCase() === (e.sku ?? "").trim().toLowerCase())?.id ?? "") : "",
  );
  const [lostQty, setLostQty] = useState(e?.type === "WASTE" && e.quantity ? String(e.quantity) : "");
  // Payment
  const [when, setWhen] = useState<When>(e && (e.paymentTerm === "receivable" || e.paymentTerm === "payable") ? "later" : "now");
  const [method, setMethod] = useState<PaymentMethod>(e?.paymentMethod ?? "cash");
  const [bank, setBank] = useState(e?.bankName ?? "");
  const [dueDate, setDueDate] = useState(e?.installments ? "" : (e?.dueDate ?? ""));
  // Paid in one go by a due date, or in installments (monthly, yearly…), each with its own date.
  const [schedule, setSchedule] = useState<"once" | "installments">(e?.installments ? "installments" : "once");
  // The arrangement (within 30 days…), which sets the deadline from the transaction's date.
  const [terms, setTerms] = useState(e?.paymentTerms && PAYMENT_TERMS.some(([k]) => k === e.paymentTerms) ? e.paymentTerms : "date");
  const [frequency, setFrequency] = useState<InstallmentFrequency>(e?.installments?.frequency ?? "monthly");
  const [instCount, setInstCount] = useState(e?.installments ? String(e.installments.count) : "3");
  // A custom schedule: every N days, weeks or months.
  const [every, setEvery] = useState(String(e?.installments?.every ?? 2));
  const [unit, setUnit] = useState<InstallmentUnit>(e?.installments?.unit ?? "week");
  const [firstDue, setFirstDue] = useState(e?.installments?.firstDue ?? "");
  const [defaulted, setDefaulted] = useState(e?.paymentStatus === "defaulted");
  // A payment made now, against something owed
  const [payAmount, setPayAmount] = useState("");
  const [payDate, setPayDate] = useState(today());
  const [payMethod, setPayMethod] = useState<PaymentMethod>("cash");
  const [payBank, setPayBank] = useState("");
  // Until someone picks otherwise, a payment made now is made the way the order said it would be.
  const [payMethodPicked, setPayMethodPicked] = useState(false);
  const effPayMethod: PaymentMethod = payMethodPicked ? payMethod : method;
  const effPayBank = payMethodPicked ? payBank : bank;

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const kinds: Kind[] = exec ? ["sale", "income", "expense", "investment", "spoilage", "waste"] : ["sale", "expense", "spoilage", "waste"];
  const owedKind = kind === "sale" || kind === "expense" || (kind === "investment" && invKind === "asset");
  const showPayment = exec && (owedKind || kind === "income" || (kind === "investment" && invKind === "capital"));
  // Everyone records how a sale or expense was paid; terms and debts stay with Executives.
  const showMethodOnly = !exec && (kind === "sale" || kind === "expense");

  // --- materials bought ------------------------------------------------------------------
  // Only what's already on the materials list in Costing can be picked: a material is added
  // there, with its unit and cost, before its purchases are tracked here.
  const tracksMaterial = kind === "expense" && isMaterialCategory(category);
  const bought = rawMaterials.find((m) => m.id === matId);
  const materialOptions = rawMaterials
    .filter((m) => (category === "packaging" ? m.kind === "packaging" : m.kind !== "packaging"))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((m) => ({ value: m.id, label: `${m.name} (${m.unit})` }));
  const perUnit = bought && num(matQty) > 0 && num(amount) > 0 ? num(amount) / num(matQty) : null;

  /** What this purchase cost goes into Costing: against the supplier when they're on the list,
   * otherwise as the material's own cost per unit. */
  function recordPurchasePrice(materialId: string, price: number, quantity: number, unit: string) {
    if (!(price > 0) || !(quantity > 0)) return;
    const who = (party ?? "").trim().toLowerCase();
    const supplier = who ? suppliers.find((s) => s.name.trim().toLowerCase() === who) : undefined;
    if (supplier) addSupplierPrice({ supplierId: supplier.id, materialId, price, quantity, unit });
    else updateRawMaterial(materialId, { unitCost: Math.round((price / quantity) * 100) / 100 });
  }

  // --- products --------------------------------------------------------------------------
  const priceOf = (p: Product, type: Exclude<PriceType, null>, at: string = branch) => {
    if (type === "friend" && p.friendPrice > 0) return p.friendPrice;
    if (type === "wholesale" && p.wholesalePrice > 0) return p.wholesalePrice;
    // At another branch, its own price (Manila's includes freight) when one is set.
    return priceAtBranch(businessSettings, branches, p.id, at, effectiveProductPrice(p, productCostPerJar(p, costCtx)));
  };
  function changeBranch(next: string) {
    setBranch(next);
    setLines((prev) =>
      prev.map((l) => {
        const p = l.productId ? products.find((x) => x.id === l.productId) : undefined;
        return p ? { ...l, price: String(priceOf(p, priceType, next)) } : l;
      }),
    );
  }
  const catalog = useMemo(
    () => [...products].map((p) => ({ product: p, name: fullName(p, products) })).sort((a, b) => a.name.localeCompare(b.name)),
    [products],
  );
  // Products are added only through the search bar: type, then pick. A product and its sizes are
  // one result, with the size picked inside it. What's in the order is listed under the bar.
  const [productSearch, setProductSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const families = useMemo(
    () => familiesOf(products).sort((a, b) => a.head.name.localeCompare(b.head.name)),
    [products],
  );
  const shownFamilies = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return families;
    return families.filter((f) => f.all.some((p) => fullName(p, products).toLowerCase().includes(q)));
  }, [families, productSearch, products]);
  const lineFor = (id: string) => lines.find((l) => l.key === id);
  function lineControls(p: Product, line: Line, name: string) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={`Fewer ${name}`}
            onClick={() => patchLine(p.id, { qty: String(Math.max(1, num(line.qty) - 1)) })}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-line/20 transition hover:border-cacao hover:text-cacao active:scale-90"
          >
            <Minus className="h-4 w-4" />
          </button>
          <input
            inputMode="decimal"
            aria-label={`How many ${name}`}
            value={line.qty}
            onChange={(ev) => patchLine(p.id, { qty: ev.target.value.replace(/[^0-9.]/g, "") })}
            className="h-9 w-14 rounded-lg border border-input bg-transparent text-center text-[15px]"
          />
          <button
            type="button"
            aria-label={`More ${name}`}
            onClick={() => patchLine(p.id, { qty: String(num(line.qty) + 1) })}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-line/20 transition hover:border-cacao hover:text-cacao active:scale-90"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
        <span className="text-[13px] text-muted-foreground">at ₱</span>
        <input
          inputMode="decimal"
          aria-label={`Price per ${name}`}
          value={line.price}
          onChange={(ev) => patchLine(p.id, { price: ev.target.value.replace(/[^0-9.]/g, "") })}
          className="h-11 w-24 rounded-lg border border-input bg-transparent px-2 text-right text-[15px]"
        />
        <span className="ml-auto text-[14px] font-semibold tabular-nums">
          {formatPeso(lineSubtotal({ productId: null, name, quantity: num(line.qty), unitPrice: num(line.price) }))}
        </span>
      </div>
    );
  }
  /** Adds a product to the order, or — if it's already there — one more of it. */
  function addProduct(p: Product) {
    setLines((prev) =>
      prev.some((l) => l.key === p.id)
        ? prev.map((l) => (l.key === p.id ? { ...l, qty: String(num(l.qty) + 1) } : l))
        : [...prev, { key: p.id, productId: p.id, name: fullName(p, products), qty: "1", price: String(priceOf(p, priceType)) }],
    );
    setProductSearch("");
    setSearchOpen(false);
  }
  function patchLine(key: string, patch: Partial<Line>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }
  function changePriceType(next: Exclude<PriceType, null>) {
    setPriceType(next);
    // The prices of products still in the catalog follow the price type; a price typed by hand
    // for this one customer is replaced too, since the price type was the point of the change.
    setLines((prev) =>
      prev.map((l) => {
        const p = l.productId ? products.find((x) => x.id === l.productId) : undefined;
        return p ? { ...l, price: String(priceOf(p, next)) } : l;
      }),
    );
  }
  const orderLines: OrderLine[] = lines.map((l) => ({ productId: l.productId, name: l.name, quantity: num(l.qty), unitPrice: num(l.price) }));
  const saleTotal = orderTotal(orderLines);

  const material = rawMaterials.find((m) => m.id === lostMaterial);
  const wasteValue = (() => {
    if (!material || !(num(lostQty) > 0)) return null;
    const standing = materialStanding(entries, products, material, cacaoUtilizationPct(businessSettings) / 100);
    const cost = standing.avgCost ?? (material.unitCost > 0 ? material.unitCost : null);
    return cost == null ? null : Math.round(cost * num(lostQty) * 100) / 100;
  })();
  const materialGroups = {
    ingredient: rawMaterials.filter((m) => groupOf(m) === "ingredient").sort((a, b) => a.name.localeCompare(b.name)),
    supply: rawMaterials.filter((m) => groupOf(m) === "supply").sort((a, b) => a.name.localeCompare(b.name)),
  };

  const lostValue = (() => {
    const p = products.find((x) => x.id === lostProduct);
    return p ? spoiledValue(p.name, num(lostQty), products, costCtx) : null;
  })();

  // --- what has been paid, and what this payment leaves ----------------------------------
  const total = kind === "sale" ? saleTotal : num(amount);
  const wasOwed = !!e && (e.paymentTerm === "receivable" || e.paymentTerm === "payable");
  const paidBefore = wasOwed && e ? paidSoFar(e) : 0;
  const leftBefore = Math.max(0, Math.round((total - paidBefore) * 100) / 100);
  const payNum = num(payAmount);
  const leftAfter = Math.max(0, Math.round((leftBefore - payNum) * 100) / 100);

  // --- saving ----------------------------------------------------------------------------
  const snapshot = JSON.stringify([kind, invKind, branch, date, notes, priceType, lines, customer, what, category, amount, party, lostProduct, lostMaterial, lostQty, matId, matQty, incomeKind, saleEvent, when, method, bank, dueDate, schedule, terms, frequency, instCount, firstDue, defaulted, payAmount, payDate, payMethodPicked, payMethod, payBank]);
  // A "within N days" arrangement counts its deadline from the transaction's date.
  const termsDue = dueFromTerms(terms, date);
  const effectiveDue = termsDue ?? dueDate;
  const custom = frequency === "custom";
  const everyN = Math.min(365, Math.max(1, Math.floor(Number(every) || 1)));
  const plan =
    schedule === "installments" && Number(instCount) >= 1 && firstDue
      ? { frequency, count: Math.floor(Number(instCount)), firstDue, ...(custom ? { every: everyN, unit } : {}) }
      : null;
  const planPreview = plan ? installmentSchedule({ amount: total, amountPaid: null, paymentStatus: null, installments: plan, payments: [] }) : [];
  const [initialSnapshot] = useState(snapshot);
  const dirty = snapshot !== initialSnapshot;

  function validate(): string | null {
    if (!date) return "Pick the date.";
    if (kind === "sale") {
      if (lines.length === 0) return "Tick at least one product.";
      if (orderLines.some((l) => !(l.quantity > 0))) return "Each ticked product needs a quantity above zero.";
      if (orderLines.some((l) => !(l.unitPrice >= 0))) return "Check the prices — they must be numbers.";
      if (!(customer ?? "").trim()) return "Enter the buyer's name.";
    }
    if (tracksMaterial) {
      if (!bought) return "Pick which material was bought. Only materials on the Costing list can be picked.";
      if (!(num(matQty) > 0)) return `Enter how much ${bought.name} was bought.`;
    } else if (kind === "expense" && !what.trim()) return "Say what the expense was for.";
    if (kind === "expense" && !(party ?? "").trim()) return "Enter who was paid.";
    if (kind === "investment" && invKind === "asset" && !what.trim()) return "Name the asset — for example, Freezer.";
    if (kind === "investment" && invKind === "capital" && !(party ?? "").trim()) return "Who put the money in?";
    if ((kind === "expense" || kind === "investment" || kind === "income") && !(num(amount) > 0)) return "Enter the amount in pesos.";
    if (kind === "income" && !what.trim()) return "Say what the money was for — for example, Refund from PackRight.";
    if (kind === "spoilage") {
      if (!lostProduct) return "Pick what was lost.";
      if (!(num(lostQty) > 0)) return "How many were lost?";
    }
    if (kind === "waste") {
      if (!lostMaterial) return "Pick the raw material or packaging that was lost.";
      if (!(num(lostQty) > 0)) return "How much was lost?";
    }
    if ((showPayment || showMethodOnly) && method === "bank_transfer" && !bank.trim()) return "Which bank? Pick or type the bank name.";
    if (showPayment && when === "later" && owedKind && schedule === "installments") {
      if (!(Number(instCount) >= 1 && Number(instCount) <= 240)) return "How many payments? Between 1 and 240.";
      if (!firstDue) return "When is the first payment due?";
    }
    if (showPayment && when === "later" && owedKind && payNum > 0) {
      if (!(total > 0)) return "Enter the amount first, so we know how much is left after this payment.";
      if (payNum > leftBefore + 0.005) return `That payment is more than the ${formatPeso(leftBefore)} still owed.`;
      if (!payDate) return "Pick the day the payment was made.";
      if (payDate > today()) return "The payment date can't be in the future.";
      if (payDate < date) return `The payment can't be dated before the transaction (${formatDate(date)}).`;
      if (effPayMethod === "bank_transfer" && !effPayBank.trim()) return "Which bank was the payment sent through?";
    }
    return null;
  }

  function build(): EntryDraft {
    const base: EntryDraft = e
      ? (() => {
          const { id: _id, ...rest } = e;
          void _id;
          return rest;
        })()
      : {
          timestamp: "",
          type: "SALE",
          amount: null,
          quantity: null,
          unit: null,
          sku: null,
          counterparty: null,
          location: null,
          priceType: null,
          category: null,
          rawText: "Manual entry",
          confidence: 1,
          notes: null,
        };
    const d: EntryDraft = {
      ...base,
      timestamp: stamp(date, e?.timestamp),
      notes: notes.trim() || null,
      // Stock moves at the branch it happened at; blank means the main branch.
      branch: (kind === "sale" || kind === "spoilage") && branch !== mainBranch(branches).id ? branch : null,
    };

    if (kind === "sale") {
      Object.assign(d, {
        type: "SALE",
        priceType,
        category: null,
        counterparty: customer?.trim() || null,
        amount: saleTotal,
        quantity: orderQuantity(orderLines),
        unit: orderLines.length === 1 ? (products.find((p) => p.id === orderLines[0].productId)?.unit ?? null) : null,
        sku: orderLines.length === 1 ? orderLines[0].name : describeOrder(orderLines),
        lineItems: orderLines,
        eventId: saleEvent || null,
      });
    } else if (kind === "expense") {
      Object.assign(d, { type: "EXPENSE", sku: what.trim(), category, amount: num(amount), quantity: null, unit: null, counterparty: party?.trim() || null, priceType: null, lineItems: null });
      // Named exactly as on the materials list, with the amount bought, so the stock goes up.
      if (tracksMaterial && bought) Object.assign(d, { sku: bought.name, quantity: num(matQty), unit: bought.unit });
    } else if (kind === "income") {
      Object.assign(d, { type: "INCOME", sku: what.trim(), category: incomeKind, amount: num(amount), quantity: null, unit: null, counterparty: party?.trim() || null, priceType: null, lineItems: null });
    } else if (kind === "investment" && invKind === "capital") {
      Object.assign(d, { type: "CAPITAL", sku: "Capital put in", category: null, amount: num(amount), quantity: null, unit: null, counterparty: party?.trim() || null, priceType: null, lineItems: null });
    } else if (kind === "investment") {
      Object.assign(d, { type: "ASSET", sku: what.trim(), category: null, amount: num(amount), quantity: null, unit: null, counterparty: party?.trim() || null, priceType: null, lineItems: null });
    } else if (kind === "waste") {
      Object.assign(d, {
        type: "WASTE",
        sku: material?.name ?? null,
        quantity: num(lostQty),
        unit: material?.unit ?? null,
        amount: exec ? wasteValue : (e?.amount ?? null),
        category: MATERIAL_WASTE,
        priceType: null,
        counterparty: null,
        lineItems: null,
      });
    } else {
      const p = products.find((x) => x.id === lostProduct);
      Object.assign(d, {
        type: "WASTE",
        // The size too: sizes share a family name, and the bare name matches whichever comes first.
        sku: p ? fullName(p, products) : null,
        quantity: num(lostQty),
        unit: p?.unit ?? null,
        amount: exec ? lostValue : (e?.amount ?? null),
        category: null,
        priceType: null,
        counterparty: null,
        lineItems: null,
      });
    }

    if (!showPayment) {
      // Employees and the Admin record how it was paid — on the spot; payment terms are an
      // Executive's, and the server keeps the real ones on an edit.
      if (!exec) {
        if (showMethodOnly) Object.assign(d, { paymentMethod: method, bankName: namesProvider(method) ? bank.trim() || null : null });
        return d;
      }
      Object.assign(d, { paymentTerm: null, dueDate: null, amountPaid: null, paymentStatus: null, settledAt: null, paymentMethod: null, bankName: null, payments: null });
      return d;
    }

    const bankName = namesProvider(method) ? bank.trim() || null : null;
    if (kind === "income" || (kind === "investment" && invKind === "capital")) {
      // Capital and other income are recorded when the money arrives, so always received in full.
      Object.assign(d, { paymentTerm: null, dueDate: null, amountPaid: null, paymentStatus: null, settledAt: null, paymentMethod: method, bankName, payments: null });
      return d;
    }
    if (when === "now") {
      Object.assign(d, { paymentTerm: "spot", dueDate: null, installments: null, amountPaid: null, paymentStatus: null, settledAt: null, paymentMethod: method, bankName, payments: null });
    } else {
      const term = kind === "sale" ? "receivable" : "payable";
      const wasOwed = e?.paymentTerm === term;
      Object.assign(d, {
        paymentTerm: term,
        // With installments, the due date is the last one's; each installment has its own date.
        dueDate: plan ? (planPreview.at(-1)?.date ?? null) : effectiveDue || null,
        paymentTerms: plan ? null : terms,
        installments: plan,
        paymentMethod: method,
        bankName,
        payments: wasOwed ? (e?.payments ?? null) : null,
        amountPaid: wasOwed ? (e?.amountPaid ?? null) : null,
        paymentStatus: wasOwed ? (e?.paymentStatus === "defaulted" ? null : (e?.paymentStatus ?? null)) : null,
        settledAt: wasOwed ? (e?.settledAt ?? null) : null,
      });
      const pay = num(payAmount);
      if (pay > 0) {
        const who = currentUser();
        const r = addPayment(
          { ...(d as Entry), id: e?.id ?? "new" },
          { date: payDate || today(), amount: pay, method: effPayMethod, bankName: namesProvider(effPayMethod) ? effPayBank.trim() || null : null },
          { id: who?.id, name: who?.name },
          new Date(),
        );
        if (!r.ok) throw new PaymentRefused(r.reason);
        Object.assign(d, r.patch);
      }
      if (defaulted && d.paymentStatus !== "settled") Object.assign(d, { paymentStatus: "defaulted", defaultedAt: e?.defaultedAt ?? new Date().toISOString() });
      else if (!defaulted && d.paymentStatus === "defaulted") Object.assign(d, { paymentStatus: null, defaultedAt: null });
    }
    return d;
  }

  function save() {
    if (saving) return;
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    try {
      onSave(build());
      if (exec && !e && tracksMaterial && bought) recordPurchasePrice(bought.id, num(amount), num(matQty), bought.unit);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof PaymentRefused ? err.message : "That didn't save. Check your connection and try again.");
      setSaving(false);
    }
  }

  function requestClose() {
    if (dirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    onOpenChange(false);
  }

  // --- pieces ----------------------------------------------------------------------------
  const field = "h-11 w-full rounded-lg border border-input bg-transparent px-3 text-[15px] outline-none focus:border-cacao";
  const label = "text-[13px] font-semibold text-muted-foreground";

  // Plain render helpers, not components: a component defined in here would be a new type on
  // every keystroke, and React would remount its input and drop the cursor.
  const bankPicker = (value: string, onChange: (v: string) => void) => (
    <label className="flex flex-col gap-1">
      <span className={label}>Bank</span>
      <input list="transaction-banks" value={value} onChange={(ev) => onChange(ev.target.value)} placeholder="e.g. BDO or BPI" className={field} />
    </label>
  );

  const walletPicker = (value: string, onChange: (v: string) => void) => (
    <label className="flex flex-col gap-1">
      <span className={label}>Which e-wallet</span>
      <input list="transaction-ewallets" value={value} onChange={(ev) => onChange(ev.target.value)} placeholder="e.g. GCash or Maya" className={field} />
    </label>
  );
  /** The bank, wallet or nothing a method asks for. */
  const providerPicker = (m: PaymentMethod, value: string, onChange: (v: string) => void) =>
    m === "bank_transfer" || m === "check" ? bankPicker(value, onChange) : m === "ewallet" ? walletPicker(value, onChange) : null;

  const methodPicker = (value: PaymentMethod, onChange: (m: PaymentMethod) => void) => (
    <Segmented ariaLabel="How it was paid" value={value} onChange={onChange} choices={METHOD_CHOICES} />
  );

  const owedSoFar = e ? outstanding(e) : 0;

  return (
    <Dialog open={open} onOpenChange={(v) => (v ? onOpenChange(true) : requestClose())}>
      <DialogContent className="flex max-h-[92svh] flex-col gap-0 overflow-hidden rounded-2xl border border-border p-0 ring-0 sm:max-w-lg">
        <DialogHeader className="border-b border-line/10 px-5 py-4">
          <DialogTitle className="text-[18px]">{title ?? (e ? "Change transaction" : "Add transaction")}</DialogTitle>
          <DialogDescription className="sr-only">Fill in the details, then press Save.</DialogDescription>
        </DialogHeader>

        <datalist id="transaction-banks">
          {COMMON_BANKS.map((b) => (
            <option key={b} value={b} />
          ))}
        </datalist>
        <datalist id="transaction-ewallets">
          {COMMON_EWALLETS.map((w) => (
            <option key={w} value={w} />
          ))}
        </datalist>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
          {/* What kind */}
          <div className="flex flex-col gap-1.5">
            <span className={label}>What happened?</span>
            <Tiles
              ariaLabel="Kind of transaction"
              value={kind}
              onChange={setKind}
              choices={kinds.map((k) => ({ value: k, label: KIND_LABEL[k], icon: KIND_ICON[k] }))}
            />
          </div>

          {kind === "investment" && (
            <div className="flex flex-col gap-1.5">
              <span className={label}>What kind of investment?</span>
              <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
                {(
                  [
                    ["capital", "Money put in", "An owner or investor adds money to the business", HandCoins],
                    ["asset", "Something bought to keep", "Machinery, a freezer, equipment", Wrench],
                  ] as const
                ).map(([k, title, hint, Icon]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setInvKind(k)}
                    aria-pressed={invKind === k}
                    className={`flex min-h-[68px] items-center gap-3 rounded-xl border p-3 text-left transition active:scale-[0.98] ${
                      invKind === k ? "border-cacao bg-cacao/[0.08] shadow-sm" : "border-line/20 bg-card hover:border-cacao/50"
                    }`}
                  >
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${invKind === k ? "bg-cacao text-ivory" : "bg-secondary text-muted-foreground"}`}>
                      <Icon className="h-5 w-5" strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[14px] font-semibold">{title}</span>
                      <span className="block text-[12px] text-muted-foreground">{hint}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {(kind === "sale" || kind === "spoilage") && branches.length > 1 && (
            <div className="flex flex-col gap-1.5">
              <span className={label}>{kind === "sale" ? "Sold at" : "At"}</span>
              <Segmented
                ariaLabel="Branch"
                value={branch}
                onChange={changeBranch}
                choices={branches.map((b) => ({ value: b.id, label: b.name, icon: MapPin }))}
              />
            </div>
          )}

          {/* Sale: the order */}
          {kind === "sale" && (
            <>
              {eventChoices.length > 0 && (
                <label className="flex flex-col gap-1">
                  <span className={label}>Sold at an event?</span>
                  <select value={saleEvent} onChange={(ev) => setSaleEvent(ev.target.value)} className={field}>
                    <option value="">No — from the shop&apos;s own stock</option>
                    {eventChoices.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.name}
                        {ev.status === "closed" ? " (finished)" : ""}
                      </option>
                    ))}
                  </select>
                  {saleEvent && <span className="text-[12.5px] text-muted-foreground">Comes out of the stock sent to this event, not Inventory.</span>}
                </label>
              )}
              <div className="flex flex-col gap-1.5">
                <span className={label}>Price type</span>
                <Segmented ariaLabel="Price type" value={priceType} onChange={changePriceType} choices={PRICE_CHOICES} />
              </div>
              <div className="flex flex-col gap-1.5">
                <span className={label}>Products in this order</span>
                {catalog.length === 0 && lines.length === 0 && (
                  <p className="text-[13px] text-muted-foreground">No products yet — add them in Costing first.</p>
                )}
                {/* The only way in: search, then pick */}
                <div className="relative">
                  <label className="flex items-center gap-2 rounded-xl border border-line/20 px-3 focus-within:border-cacao">
                    <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="sr-only">Search products to add</span>
                    <input
                      value={productSearch}
                      onChange={(ev) => {
                        setProductSearch(ev.target.value);
                        setSearchOpen(true);
                      }}
                      onFocus={() => setSearchOpen(true)}
                      onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
                      onKeyDown={(ev) => {
                        if (ev.key === "Escape") setSearchOpen(false);
                        if (ev.key === "Enter") {
                          ev.preventDefault();
                          const only = shownFamilies.length === 1 && shownFamilies[0].all.length === 1 ? shownFamilies[0].head : null;
                          if (only) addProduct(only);
                        }
                      }}
                      placeholder={lines.length ? "Add another product" : "Search products to add"}
                      className="h-11 w-full bg-transparent text-[14px] outline-none placeholder:text-muted-foreground"
                    />
                    {productSearch && (
                      <button type="button" onClick={() => setProductSearch("")} aria-label="Clear search" className="text-muted-foreground hover:text-foreground">
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </label>
                  {searchOpen && (
                    <ul className="absolute left-0 right-0 top-12 z-30 max-h-72 overflow-y-auto rounded-xl border border-line/20 bg-card py-1 shadow-lg">
                      {shownFamilies.length === 0 ? (
                        <li className="px-3 py-2.5 text-[13px] text-muted-foreground">No product matches “{productSearch.trim()}”.</li>
                      ) : (
                        shownFamilies.map(({ head, all }) =>
                          all.length === 1 ? (
                            <li key={head.id}>
                              <button
                                type="button"
                                onMouseDown={(ev) => ev.preventDefault()}
                                onClick={() => addProduct(head)}
                                className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-[14px] hover:bg-secondary"
                              >
                                <span className="font-medium">{fullName(head, products)}</span>
                                <span className="flex shrink-0 items-center gap-2 text-[13px] text-muted-foreground tabular-nums">
                                  {lineFor(head.id) && <Check className="h-3.5 w-3.5 text-cacao" strokeWidth={3} />}
                                  {formatPeso(priceOf(head, priceType))}
                                </span>
                              </button>
                            </li>
                          ) : (
                            <li key={head.id} className="flex flex-col gap-1.5 px-3 py-2">
                              <span className="text-[14px] font-medium">{head.name}</span>
                              <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Sizes of ${head.name}`}>
                                {all.map((p) => (
                                  <button
                                    key={p.id}
                                    type="button"
                                    onMouseDown={(ev) => ev.preventDefault()}
                                    onClick={() => addProduct(p)}
                                    className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] transition active:scale-95 ${
                                      lineFor(p.id) ? "border-cacao bg-cacao/10 font-semibold text-cacao" : "border-line/25 hover:border-cacao"
                                    }`}
                                  >
                                    {lineFor(p.id) && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                                    {sizeName(p)}
                                    <span className="text-muted-foreground">{formatPeso(priceOf(p, priceType))}</span>
                                  </button>
                                ))}
                              </div>
                            </li>
                          ),
                        )
                      )}
                    </ul>
                  )}
                </div>

                {/* What's in the order */}
                {lines.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-line/25 px-3 py-3 text-[13px] text-muted-foreground">
                    Nothing in this order yet — search above and pick a product.
                  </p>
                ) : (
                  <ul className="flex flex-col divide-y divide-line/10 rounded-xl border border-line/15">
                    {lines.map((l) => {
                      const p = l.productId ? products.find((x) => x.id === l.productId) : undefined;
                      return (
                        <li key={l.key} className="flex flex-col gap-2 px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="min-w-0 flex-1 text-[14px] font-medium">
                              {l.name}
                              {!p && <span className="ml-1 text-[12px] font-normal text-muted-foreground">(no longer in Costing)</span>}
                            </span>
                            <button
                              type="button"
                              onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
                              aria-label={`Remove ${l.name}`}
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-danger"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                          {p ? (
                            lineControls(p, l, l.name)
                          ) : (
                            <span className="text-[13px] tabular-nums">
                              {l.qty} × {formatPeso(num(l.price))}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                <div className="flex items-baseline justify-between rounded-xl bg-secondary px-3 py-2.5">
                  <span className="text-[14px] font-semibold">
                    Total · {orderQuantity(orderLines)} {orderQuantity(orderLines) === 1 ? "unit" : "units"}
                  </span>
                  <span className="font-display text-[20px] font-bold">{formatPeso(saleTotal)}</span>
                </div>
              </div>
              <label className="flex flex-col gap-1">
                <span className={label}>
                  Buyer name <span className="text-danger">*</span>
                </span>
                <CustomerNameInput value={customer} onChange={setCustomer} inputClassName={field} placeholder="Who bought it" />
              </label>
            </>
          )}

          {/* Other income */}
          {kind === "income" && (
            <>
              <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <span className={label}>Kind of income</span>
                  <SearchSelect
                    value={incomeKind}
                    onChange={setIncomeKind}
                    ariaLabel="Kind of income"
                    options={incomeKindList.filter((c) => !c.hidden || c.key === incomeKind).map((c) => ({ value: c.key, label: c.label }))}
                  />
                </div>
                <label className="flex flex-col gap-1">
                  <span className={label}>Amount received (₱)</span>
                  <input inputMode="decimal" value={amount} onChange={(ev) => setAmount(ev.target.value.replace(/[^0-9.]/g, ""))} placeholder="0" className={field} />
                </label>
              </div>
              <label className="flex flex-col gap-1">
                <span className={label}>What was it for?</span>
                <input value={what} onChange={(ev) => setWhat(ev.target.value)} placeholder="e.g. Refund for damaged pouches" className={field} />
              </label>
              <label className="flex flex-col gap-1">
                <span className={label}>From (optional)</span>
                <input value={party ?? ""} onChange={(ev) => setParty(ev.target.value)} placeholder="Who paid it" className={field} />
              </label>
              <p className="-mt-1 text-[12.5px] leading-snug text-muted-foreground">
                Counted in money received and money earned, but not in sales.{" "}
                <Link href="/settings?tab=types" className="font-semibold text-cacao" onClick={() => onOpenChange(false)}>
                  Edit the kinds
                </Link>
              </p>
            </>
          )}

          {/* Expense */}
          {kind === "expense" && (
            <>
              {/* Category first: Ingredients and Packaging ask which material instead of "what for". */}
              <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <span className={label}>Category</span>
                  <SearchSelect
                    value={category}
                    onChange={setCategory}
                    ariaLabel="Category"
                    options={expenseKindList
                      // Hidden kinds stay off the list, except on a record already filed under one.
                      .filter((c) => !c.hidden || c.key === category)
                      // Salaries are the owners' to record.
                      .filter((c) => exec || !PAYROLL_CATEGORIES.has(c.key.toLowerCase()))
                      .map((c) => ({ value: c.key, label: c.label }))}
                  />
                </div>
                <label className="flex flex-col gap-1">
                  <span className={label}>Amount (₱)</span>
                  <input inputMode="decimal" value={amount} onChange={(ev) => setAmount(ev.target.value.replace(/[^0-9.]/g, ""))} placeholder="0" className={field} />
                </label>
              </div>
              {tracksMaterial ? (
                <>
                  <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-[1.6fr_1fr]">
                    <div className="flex flex-col gap-1">
                      <span className={label}>
                        Which {category === "packaging" ? "packaging" : "ingredient"}? <span className="text-danger">*</span>
                      </span>
                      <SearchSelect
                        value={matId}
                        onChange={setMatId}
                        ariaLabel={category === "packaging" ? "Packaging bought" : "Ingredient bought"}
                        placeholder={materialOptions.length ? "Pick from the list…" : "Nothing on the list yet"}
                        options={materialOptions}
                        disabled={materialOptions.length === 0}
                      />
                    </div>
                    <label className="flex flex-col gap-1">
                      <span className={label}>
                        How much{bought ? ` (${bought.unit})` : ""}? <span className="text-danger">*</span>
                      </span>
                      <input inputMode="decimal" value={matQty} onChange={(ev) => setMatQty(ev.target.value.replace(/[^0-9.]/g, ""))} placeholder="0" className={field} />
                    </label>
                  </div>
                  <p className="-mt-1 text-[12.5px] leading-snug text-muted-foreground">
                    {perUnit !== null && bought && <>That&apos;s {formatPeso(Math.round(perUnit * 100) / 100)} per {bought.unit}, and adds {matQty} {bought.unit} to its stock. </>}
                    Only {category === "packaging" ? "packaging" : "ingredients"} on the Costing list can be picked.{" "}
                    {exec ? (
                      <Link href={`/costing?view=${category === "packaging" ? "packaging" : "materials"}`} className="font-semibold text-cacao" onClick={() => onOpenChange(false)}>
                        Add it in Costing first
                      </Link>
                    ) : (
                      "Ask an Executive to add a missing one in Costing."
                    )}
                  </p>
                </>
              ) : (
                <label className="flex flex-col gap-1">
                  <span className={label}>What was it for?</span>
                  <input value={what} onChange={(ev) => setWhat(ev.target.value)} placeholder="e.g. Electricity bill" className={field} />
                </label>
              )}
              <label className="flex flex-col gap-1">
                <span className={label}>
                  Paid to <span className="text-danger">*</span>
                </span>
                <SupplierNameInput value={party} onChange={setParty} inputClassName={field} placeholder="Shop or supplier" />
              </label>
            </>
          )}

          {/* Investment */}
          {kind === "investment" && invKind === "capital" && (
            <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span className={label}>Who put the money in?</span>
                <input value={party ?? ""} onChange={(ev) => setParty(ev.target.value)} placeholder="Owner or investor" className={field} />
              </label>
              <label className="flex flex-col gap-1">
                <span className={label}>Amount received (₱)</span>
                <input inputMode="decimal" value={amount} onChange={(ev) => setAmount(ev.target.value.replace(/[^0-9.]/g, ""))} placeholder="0" className={field} />
              </label>
            </div>
          )}
          {kind === "investment" && invKind === "asset" && (
            <>
              <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className={label}>What was bought?</span>
                  <input value={what} onChange={(ev) => setWhat(ev.target.value)} placeholder="e.g. Freezer" className={field} />
                </label>
                <label className="flex flex-col gap-1">
                  <span className={label}>Price (₱)</span>
                  <input inputMode="decimal" value={amount} onChange={(ev) => setAmount(ev.target.value.replace(/[^0-9.]/g, ""))} placeholder="0" className={field} />
                </label>
              </div>
              <label className="flex flex-col gap-1">
                <span className={label}>Bought from</span>
                <SupplierNameInput value={party} onChange={setParty} inputClassName={field} placeholder="Seller (optional)" />
              </label>
            </>
          )}

          {/* Spoilage */}
          {kind === "spoilage" && (
            <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-[1fr_120px]">
              <div className="flex flex-col gap-1">
                <span className={label}>What was lost?</span>
                <SearchSelect
                  value={lostProduct}
                  onChange={(v) => {
                    // A raw material or packaging picked here is waste, recorded under Waste.
                    if (v.startsWith("m:")) {
                      setLostMaterial(v.slice(2));
                      setKind("waste");
                    } else setLostProduct(v);
                  }}
                  placeholder="Pick a product"
                  ariaLabel="What was lost"
                  options={[
                    ...catalog.map(({ product: p, name }) => ({ value: p.id, label: name, group: "Products" })),
                    ...materialGroups.ingredient.map((m) => ({ value: `m:${m.id}`, label: m.name, group: "Raw materials (recorded as waste)" })),
                    ...materialGroups.supply.map((m) => ({ value: `m:${m.id}`, label: m.name, group: "Packaging (recorded as waste)" })),
                  ]}
                />
              </div>
              <label className="flex flex-col gap-1">
                <span className={label}>How many?</span>
                <input inputMode="decimal" value={lostQty} onChange={(ev) => setLostQty(ev.target.value.replace(/[^0-9.]/g, ""))} placeholder="0" className={field} />
              </label>
              {exec && (
                <p className="text-[13px] text-muted-foreground min-[420px]:col-span-2">
                  {lostValue != null ? `Worth ${formatPeso(lostValue)} at cost.` : "Its value can't be worked out until the recipe is fully priced."}
                </p>
              )}
            </div>
          )}

          {/* Waste: raw materials and packaging */}
          {kind === "waste" && (
            <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-[1fr_140px]">
              <div className="flex flex-col gap-1">
                <span className={label}>What was lost?</span>
                <SearchSelect
                  value={lostMaterial}
                  onChange={setLostMaterial}
                  placeholder="Pick a raw material or packaging"
                  ariaLabel="What was lost"
                  options={[
                    ...materialGroups.ingredient.map((m) => ({ value: m.id, label: m.name, group: "Raw materials" })),
                    ...materialGroups.supply.map((m) => ({ value: m.id, label: m.name, group: "Packaging" })),
                  ]}
                />
              </div>
              <label className="flex flex-col gap-1">
                <span className={label}>How much?{material ? ` (${material.unit})` : ""}</span>
                <input inputMode="decimal" value={lostQty} onChange={(ev) => setLostQty(ev.target.value.replace(/[^0-9.]/g, ""))} placeholder="0" className={field} />
              </label>
              {rawMaterials.length === 0 && <p className="text-[13px] text-muted-foreground min-[420px]:col-span-2">No raw materials or packaging yet — add them in Costing.</p>}
              {exec && material && (
                <p className="text-[13px] text-muted-foreground min-[420px]:col-span-2">
                  {wasteValue != null ? `Worth ${formatPeso(wasteValue)} at cost — already counted as an expense when bought, so it isn't taken off earnings again.` : "Its value isn't known yet — no purchase of it has been recorded."}
                </p>
              )}
            </div>
          )}

          {/* How it was paid — everyone */}
          {showMethodOnly && (
            <fieldset className="flex flex-col gap-3 rounded-xl border border-line/15 p-3.5">
              <legend className="px-1 text-[13px] font-semibold">Mode of payment</legend>
              <div className="flex flex-col gap-1">
                <span className={label}>Paid by</span>
                {methodPicker(method, setMethod)}
              </div>
              {providerPicker(method, bank, setBank)}
            </fieldset>
          )}

          {/* Payment */}
          {showPayment && (
            <fieldset className="flex flex-col gap-3 rounded-xl border border-line/15 p-3.5">
              <legend className="px-1 text-[13px] font-semibold">Payment</legend>
              {owedKind && (
                <Segmented
                  ariaLabel="When it is paid"
                  value={when}
                  onChange={setWhen}
                  choices={[
                    { value: "now", label: "Paid now", icon: CircleCheck },
                    { value: "later", label: kind === "sale" ? "Receivable — pays later" : "Payable — we pay later", icon: Clock },
                  ]}
                />
              )}
              <div className="flex flex-col gap-1">
                <span className={label}>{when === "later" && owedKind ? "Will be paid by" : "Paid by"}</span>
                {methodPicker(method, setMethod)}
              </div>
              {providerPicker(method, bank, setBank)}
              {method === "check" && (
                <p className="-mt-1 text-[12.5px] text-muted-foreground">
                  {when === "later" ? "Post-dated cheques: one per payment below, each dated for its deadline." : "The bank the cheque is drawn on."}
                </p>
              )}

              {when === "later" && owedKind && (
                <>
                  <div className="flex flex-col gap-1">
                    <span className={label}>{kind === "sale" ? "How will they pay?" : "How will we pay?"}</span>
                    <Segmented
                      ariaLabel="One payment or installments"
                      value={schedule}
                      onChange={setSchedule}
                      choices={[
                        { value: "once", label: "One payment", icon: CalendarCheck },
                        { value: "installments", label: "Installments", icon: CalendarRange },
                      ]}
                    />
                  </div>
                  {schedule === "once" ? (
                    <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                      <label className="flex flex-col gap-1">
                        <span className={label}>Payment terms</span>
                        <select value={terms} onChange={(ev) => setTerms(ev.target.value)} className={field}>
                          {PAYMENT_TERMS.map(([k, l]) => (
                            <option key={k} value={k}>
                              {l}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className={label}>Deadline</span>
                        <input
                          type="date"
                          value={effectiveDue}
                          onChange={(ev) => {
                            setDueDate(ev.target.value);
                            // Picking a day by hand makes it "a specific date".
                            if (termsDue) setTerms("date");
                          }}
                          className={field}
                        />
                      </label>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2.5 rounded-lg bg-secondary/60 p-3">
                      <div className="grid grid-cols-2 gap-2">
                        <label className="flex flex-col gap-1">
                          <span className={label}>How often</span>
                          <select value={frequency} onChange={(ev) => setFrequency(ev.target.value as InstallmentFrequency)} className={field}>
                            {FREQUENCIES.map((f) => (
                              <option key={f} value={f}>
                                {FREQUENCY_LABELS[f]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className={label}>Number of payments</span>
                          <input inputMode="numeric" value={instCount} onChange={(ev) => setInstCount(ev.target.value.replace(/[^0-9]/g, ""))} className={field} />
                        </label>
                        {custom && (
                          <div className="col-span-2 flex flex-col gap-1">
                            <span className={label}>One payment every</span>
                            <div className="grid grid-cols-2 gap-2">
                              <input inputMode="numeric" aria-label="How many" value={every} onChange={(ev) => setEvery(ev.target.value.replace(/[^0-9]/g, ""))} className={field} />
                              <select value={unit} onChange={(ev) => setUnit(ev.target.value as InstallmentUnit)} aria-label="Days, weeks or months" className={field}>
                                {UNITS.map((u) => (
                                  <option key={u} value={u}>
                                    {UNIT_WORDS[u][everyN === 1 ? 0 : 1]}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        )}
                        <label className="col-span-2 flex flex-col gap-1">
                          <span className={label}>First deadline</span>
                          <input type="date" value={firstDue} onChange={(ev) => setFirstDue(ev.target.value)} className={field} />
                        </label>
                      </div>
                      {Number(instCount) >= 1 && (
                        <p className="text-[13px] font-semibold">
                          {instCount} payments, {frequencyLabel({ frequency, every: everyN, unit }).toLowerCase()}
                          {planPreview.length > 1 && `, until ${formatDate(planPreview.at(-1)!.date)}`}
                          {total > 0 && ` · about ${formatPeso(Math.round((total / Number(instCount)) * 100) / 100)} each`}
                        </p>
                      )}
                      {planPreview.length > 0 && (
                        <ul className="flex flex-col gap-0.5 text-[13px] tabular-nums text-muted-foreground">
                          {planPreview.slice(0, 6).map((i) => (
                            <li key={i.n} className="flex justify-between gap-3">
                              <span>
                                {i.n}. {formatDate(i.date)}
                              </span>
                              <span>{formatPeso(i.amount)}</span>
                            </li>
                          ))}
                          {planPreview.length > 6 && <li>…and {planPreview.length - 6} more, to {formatDate(planPreview.at(-1)!.date)}</li>}
                        </ul>
                      )}
                      <p className="text-[12px] text-muted-foreground">Each payment shows on the Calendar and on Home on its due date.</p>
                    </div>
                  )}
                  {e && (e.paymentTerm === "receivable" || e.paymentTerm === "payable") && (
                    <p className="text-[13px]">
                      Paid so far <span className="font-semibold">{formatPeso(paidSoFar(e))}</span> · still owed{" "}
                      <span className="font-semibold">{formatPeso(owedSoFar)}</span>
                    </p>
                  )}
                  <div className="flex flex-col gap-2.5 rounded-lg bg-secondary/60 p-3">
                    <span className="text-[13px] font-semibold">{e ? "Record a payment" : "Paid anything already?"}</span>
                    <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
                      <label className="flex flex-col gap-1">
                        <span className={label}>Amount paid (₱)</span>
                        <input inputMode="decimal" value={payAmount} onChange={(ev) => setPayAmount(ev.target.value.replace(/[^0-9.]/g, ""))} placeholder="0" className={field} />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className={label}>Paid on</span>
                        <input type="date" value={payDate} max={today()} min={date || undefined} onChange={(ev) => setPayDate(ev.target.value)} className={field} />
                      </label>
                    </div>
                    {leftBefore > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {(
                          [
                            ["Full amount", leftBefore],
                            ["Half", Math.round((leftBefore / 2) * 100) / 100],
                          ] as const
                        ).map(([text, v]) => (
                          <button
                            key={text}
                            type="button"
                            onClick={() => setPayAmount(String(v))}
                            className="min-h-8 rounded-lg border border-line/25 bg-card px-3 text-[12.5px] font-semibold transition hover:border-cacao hover:text-cacao active:scale-95"
                          >
                            {text} · {formatPeso(v)}
                          </button>
                        ))}
                        {payAmount && (
                          <button type="button" onClick={() => setPayAmount("")} className="min-h-8 px-2 text-[12.5px] font-semibold text-muted-foreground hover:text-danger">
                            Clear
                          </button>
                        )}
                      </div>
                    )}
                    {payNum > 0 && (
                      <>
                        <div className="flex flex-col gap-1">
                          <span className={label}>How was it paid?</span>
                          <Segmented
                            ariaLabel="How the payment was made"
                            value={effPayMethod}
                            onChange={(m) => {
                              setPayMethod(m);
                              setPayMethodPicked(true);
                            }}
                            choices={METHOD_CHOICES}
                          />
                        </div>
                        {providerPicker(effPayMethod, effPayBank, (b) => {
                          setPayBank(b);
                          setPayMethod(effPayMethod);
                          setPayMethodPicked(true);
                        })}
                        {total > 0 && (
                          <p className={`text-[13px] ${payNum > leftBefore + 0.005 ? "font-semibold text-danger" : ""}`}>
                            {payNum > leftBefore + 0.005
                              ? `More than the ${formatPeso(leftBefore)} still owed.`
                              : leftAfter === 0
                                ? "This covers everything — it will be marked paid in full."
                                : (
                                    <>
                                      <span className="font-semibold">{formatPeso(leftAfter)}</span> will still be {kind === "sale" ? "owed to you" : "owed by you"} after this.
                                    </>
                                  )}
                          </p>
                        )}
                      </>
                    )}
                  </div>
                  {e?.payments?.length ? (
                    <ul className="flex flex-col gap-0.5 text-[13px] text-muted-foreground">
                      {e.payments.map((p, i) => (
                        <li key={i}>
                          {formatDate(p.date)} — {formatPeso(p.amount)} · {describePaymentMethod(p.method, p.bankName) || "Not recorded"}
                          {p.note && <span className="block pl-3 italic">“{p.note}”</span>}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {e && (
                    <label className="flex min-h-11 items-center gap-2 text-[14px]">
                      <input type="checkbox" checked={defaulted} onChange={(ev) => setDefaulted(ev.target.checked)} className="h-5 w-5 accent-[#B3261E]" />
                      Mark as defaulted — not expected to be paid. It stays counted as still owed.
                    </label>
                  )}
                </>
              )}
            </fieldset>
          )}

          <label className="flex flex-col gap-1">
            <span className={label}>Date</span>
            <input type="date" value={date} onChange={(ev) => setDate(ev.target.value)} className={field} />
          </label>

          <label className="flex flex-col gap-1">
            <span className={label}>Notes</span>
            <textarea value={notes} onChange={(ev) => setNotes(ev.target.value)} rows={2} placeholder="Optional" className="rounded-lg border border-input bg-transparent px-3 py-2 text-[15px] outline-none focus:border-cacao" />
          </label>

          {e && onDelete && (
            <div className="flex justify-start">
              <ConfirmDeleteButton
                label="Delete this transaction"
                onConfirm={() => {
                  onDelete();
                  onOpenChange(false);
                }}
              />
            </div>
          )}
        </div>

        {/* Always in view */}
        <div className="border-t border-line/10 bg-card px-5 py-3">
          {error && (
            <p role="alert" className="mb-2 text-[14px] font-semibold text-danger">
              {error}
            </p>
          )}
          {confirmDiscard ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[14px]">Close without saving what you typed?</span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setConfirmDiscard(false)} className="min-h-11 rounded-[10px] border border-line/20 px-4 text-[14px] font-semibold">
                  Keep editing
                </button>
                <button type="button" onClick={() => onOpenChange(false)} className="min-h-11 rounded-[10px] bg-danger px-4 text-[14px] font-semibold text-white">
                  Discard
                </button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={requestClose}
                className="min-h-10 flex-1 rounded-[10px] border border-line/20 px-4 text-[14px] font-semibold transition hover:bg-secondary active:scale-[0.98]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={save}
                disabled={saving}
                className="flex min-h-10 flex-1 items-center justify-center gap-2 rounded-[10px] bg-cacao px-4 text-[14px] font-semibold text-ivory transition hover:brightness-110 active:scale-[0.98] disabled:opacity-50"
              >
                <Check className="h-4 w-4" strokeWidth={2.2} />
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
