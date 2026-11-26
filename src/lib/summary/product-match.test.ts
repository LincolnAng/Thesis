import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveProductId } from "./product-match.ts";
import { fullName } from "./product-sizes.ts";
import type { Product } from "@/lib/store/types";

const p = (id: string, name: string, sizeLabel: string | null, sizeOfId: string | null = null): Product =>
  ({ id, name, sizeLabel, sizeOfId, standardPrice: 0, pricingMode: "manual", marginPercent: 0, marketPrice: 0, friendPrice: 0, wholesalePrice: 0, stockQty: 0, lowStockThreshold: 0, batchYield: 1, recipeIngredients: [], recipeLabor: [], recipeMisc: [] }) as Product;

// The shop's own catalogue: the 1 kg family head was renamed "Tablea", its sizes still say "Tableya".
const live = [
  p("1kg", "MKC Tablea", "1 kg"),
  p("500g", "MKC Tableya", "500 g", "1kg"),
  p("312g", "MKC Tableya", "312 g", "1kg"),
  p("150g", "MKC Tableya", "150 g", "1kg"),
  p("cup", "Tablea Ice Cream", "3.5 oz"),
  p("pint", "Tableya Ice Cream", "Pint", "cup"),
];

test("a size's full name finds that size, even when its own name lags behind the family's", () => {
  assert.equal(resolveProductId(live, "MKC Tablea · 150 g"), "150g");
  assert.equal(resolveProductId(live, "MKC Tablea · 312 g"), "312g");
  assert.equal(resolveProductId(live, "Tablea Ice Cream · Pint"), "pint");
  assert.equal(resolveProductId(live, "MKC Tablea · 1 kg"), "1kg");
});

test("the old spelling still finds the size", () => {
  assert.equal(resolveProductId(live, "MKC Tableya · 150 g"), "150g");
});

test("every product's full name — what stock records now save — finds itself", () => {
  for (const x of live) assert.equal(resolveProductId(live, fullName(x, live)), x.id, fullName(x, live));
  // And when every size shares the family's name, as on the demo.
  const same = [p("a", "MKC Tablea", "1 kg"), p("b", "MKC Tablea", "150 g", "a"), p("c", "MKC Tablea", "500 g", "a")];
  for (const x of same) assert.equal(resolveProductId(same, fullName(x, same)), x.id);
});
