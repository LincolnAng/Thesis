import { test } from "node:test";
import assert from "node:assert/strict";
import { BUILT_IN_INCOME, EXPENSE_KINDS_KEY, INCOME_KINDS_KEY, expenseKinds, incomeKinds, kindLabel, labelOfKind, newKindKey, setKindLabels, toStored } from "./categories.ts";
import { summarize } from "./ledger.ts";
import { EXPENSE_CATEGORY_LABELS } from "@/lib/format";
import type { Entry } from "@/lib/store/types";

const builtInExpense = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, EXPENSE_CATEGORY_LABELS[k] ?? k]));

test("with nothing saved, the built-in kinds and their usual names", () => {
  const list = expenseKinds({});
  assert.equal(list.find((c) => c.key === "transport")?.label, "Transport");
  assert.ok(list.every((c) => c.builtIn && !c.hidden));
  assert.deepEqual(incomeKinds({}).map((c) => c.key), BUILT_IN_INCOME.map((b) => b.key));
});

test("a rename, a hidden kind and an added one survive saving and reading back", () => {
  const list = expenseKinds({});
  const edited = [
    ...list.map((c) => (c.key === "transport" ? { ...c, label: "Fares & delivery" } : c.key === "utilities" ? { ...c, hidden: true } : c)),
    { key: newKindKey("Rent", list), label: "Rent", hidden: false, builtIn: false },
  ];
  const stored = toStored(edited, builtInExpense(list.map((c) => c.key)));
  // Only the differences are stored.
  assert.equal(JSON.parse(stored).length, 3);
  const back = expenseKinds({ [EXPENSE_KINDS_KEY]: stored });
  assert.equal(back.find((c) => c.key === "transport")?.label, "Fares & delivery");
  assert.equal(back.find((c) => c.key === "utilities")?.hidden, true);
  assert.equal(back.find((c) => c.key === "rent")?.label, "Rent");
  assert.equal(kindLabel({ [EXPENSE_KINDS_KEY]: stored }, "transport"), "Fares & delivery");
});

test("the names in use follow the settings, for records filed under old keys too", () => {
  setKindLabels({ [INCOME_KINDS_KEY]: JSON.stringify([{ key: "refund", label: "Supplier refunds" }]) });
  assert.equal(labelOfKind("refund"), "Supplier refunds");
  assert.equal(labelOfKind("labor"), "Labor");
  assert.equal(labelOfKind("something_old"), "something_old");
  setKindLabels({});
});

test("a new kind's key is unique and plain", () => {
  const list = expenseKinds({});
  assert.equal(newKindKey("Office Rent!", list), "office_rent");
  assert.equal(newKindKey("Transport", list), "transport_2");
});

test("other income counts toward money in and money earned, but not sales", () => {
  const base = { location: null, priceType: null, rawText: "", confidence: 1, quantity: null, unit: null, sku: "x", counterparty: null } as const;
  const entries = [
    { ...base, id: "s", timestamp: "2026-12-05T03:00:00.000Z", type: "SALE", amount: 1000, category: null, paymentTerm: "spot" },
    { ...base, id: "i", timestamp: "2026-12-06T03:00:00.000Z", type: "INCOME", amount: 300, category: "refund" },
    { ...base, id: "e", timestamp: "2026-12-07T03:00:00.000Z", type: "EXPENSE", amount: 400, category: "transport", paymentTerm: "spot" },
  ] as Entry[];
  const s = summarize(entries, "2026-12", new Date(2026, 11, 20));
  assert.equal(s.sales, 1000);
  assert.equal(s.otherIncome, 300);
  assert.equal(s.earned, 900);
  assert.equal(s.moneyIn, 1300);
  assert.equal(s.moneyOut, 400);
});
