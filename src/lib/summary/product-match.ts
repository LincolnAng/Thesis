import type { Product } from "@/lib/store/types";

function normalize(text: string | null | undefined): string {
  return (text ?? "").trim().toLowerCase();
}

/**
 * Entries name products by free text (the AI writes whatever the owner said), while
 * everything downstream keys by product. Exact name first, then a containment match
 * either way round, so "classic cocoa" and "Classic Cocoa Spread 250ml" both land.
 *
 * This is the only implementation. It previously existed four times over — in the store,
 * in sales-summary, in describe-entry and here — so a sale could resolve to one product
 * when deducting stock and another when reporting on it.
 */
export function findProduct(products: Product[], sku: string | null): Product | undefined {
  if (!sku) return undefined;
  const n = normalize(sku);
  if (!n) return undefined;
  return (
    // A size by its full name — the family's name and the size, which is how the app writes it
    // everywhere ("MKC Tablea · 150 g"). Checked first, and by the family's name rather than the
    // size's own, because a size's own name can lag behind a renamed family: when the 1 kg was
    // renamed "Tablea" and the smaller sizes kept "Tableya", "MKC Tablea · 150 g" stopped
    // matching any size exactly and fell through to the 1 kg.
    products.find((p) => {
      if (!p.sizeLabel) return false;
      const family = p.sizeOfId ? (products.find((h) => h.id === p.sizeOfId)?.name ?? p.name) : p.name;
      return normalize(`${family} · ${p.sizeLabel}`) === n;
    }) ??
    // "Cacao Tablea · 150g" — a size, named the way the app writes it, before the bare family
    // name could match whichever size happens to come first.
    products.find((p) => p.sizeLabel && normalize(`${p.name} · ${p.sizeLabel}`) === n) ??
    products.find((p) => normalize(p.name) === n) ??
    products.find((p) => normalize(p.name).includes(n) || n.includes(normalize(p.name)))
  );
}

export function resolveProductId(products: Product[], sku: string | null): string | null {
  return findProduct(products, sku)?.id ?? null;
}
