"use client";

import { useMemo, useState } from "react";
import { FileDown, ImageIcon } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BUTTON, Segmented } from "@/components/ui/kit";
import { useStore } from "@/lib/store/use-store";
import { setBusinessSetting } from "@/lib/store/store";
import { useProductPhotos } from "@/lib/products/photos";
import { useCostContext } from "@/lib/summary/use-cost-context";
import { effectiveProductPrice, productCostPerJar } from "@/lib/summary/recipe-cost";
import { branchesOf, mainBranch } from "@/lib/inventory/branches";
import { suggestedPriceAtBranch } from "@/lib/inventory/branch-prices";
import { buildProductList, downloadProductList, MOQ_PREFIX, PRICE_LIST_KEYS } from "@/lib/reports/product-list";
import { formatPeso } from "@/lib/format";

type Prices = "distributor" | "retail" | "both";

/**
 * Makes the product and price list for distributors: pick which prices, the branch, photos and
 * the minimum-order column, then download the PDF. Executives set each size's minimum order
 * right here, and the list's title, contact line and note are remembered for next time.
 */
export function ProductListDialog({ exec, onClose }: { exec: boolean; onClose: () => void }) {
  const { products, businessSettings } = useStore();
  const photos = useProductPhotos();
  const ctx = useCostContext();
  const branches = branchesOf(businessSettings);
  const [branch, setBranch] = useState(mainBranch(branches).id);
  const [prices, setPrices] = useState<Prices>("both");
  const [showPhotos, setShowPhotos] = useState(true);
  const [showMoq, setShowMoq] = useState(true);
  const [hideOut, setHideOut] = useState(false);
  const [validUntil, setValidUntil] = useState("");
  const [title, setTitle] = useState(businessSettings[PRICE_LIST_KEYS.title] || "Product & Price List");
  const [contact, setContact] = useState(businessSettings[PRICE_LIST_KEYS.contact] ?? "");
  const [note, setNote] = useState(businessSettings[PRICE_LIST_KEYS.note] ?? "Prices are per unit and subject to change without notice.");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const families = useMemo(
    () =>
      buildProductList(products, {
        retailPrice: (p) => suggestedPriceAtBranch(businessSettings, branches, p.id, branch, effectiveProductPrice(p, productCostPerJar(p, ctx))),
        settings: businessSettings,
        photos,
        hideOutOfStock: hideOut,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- branches comes from businessSettings
    [products, businessSettings, photos, hideOut, branch, ctx],
  );
  const missingPhotos = families.filter((f) => !f.photo).length;

  function remember(key: string, value: string) {
    if (exec && (businessSettings[key] ?? "") !== value) setBusinessSetting(key, value);
  }

  async function download() {
    setBusy(true);
    setError(null);
    remember(PRICE_LIST_KEYS.title, title.trim());
    remember(PRICE_LIST_KEYS.contact, contact.trim());
    remember(PRICE_LIST_KEYS.note, note.trim());
    try {
      await downloadProductList(families, {
        business: "Mang Kiko's Cacao",
        title: title.trim() || "Product & Price List",
        validUntil: validUntil || null,
        contact,
        note,
        showDistributor: prices !== "retail",
        showRetail: prices !== "distributor",
        showMoq,
        showPhotos,
        branchName: branches.length > 1 ? (branches.find((b) => b.id === branch)?.name ?? null) : null,
      });
      onClose();
    } catch {
      setError("The PDF couldn't be made. Try again, or turn off photos.");
    } finally {
      setBusy(false);
    }
  }

  const field = "h-10 w-full rounded-lg border border-input bg-transparent px-3 text-[14.5px] outline-none focus:border-cacao";
  const label = "text-[13px] font-semibold text-muted-foreground";
  const check = (on: boolean, set: (v: boolean) => void, text: string) => (
    <label className="flex cursor-pointer items-center gap-2 text-[14px]">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="h-4 w-4 accent-[var(--color-cacao)]" />
      {text}
    </label>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-[680px]">
        <DialogHeader>
          <DialogTitle className="font-display text-[22px]">Product list for distributors</DialogTitle>
          <DialogDescription>A printable PDF of every product, its sizes, prices and minimum order.</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1">
            <span className={label}>Title</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className={field} />
          </label>

          <div className="flex flex-wrap items-end gap-4">
            <div className="flex flex-col gap-1">
              <span className={label}>Prices to show</span>
              <Segmented
                label="Prices to show"
                value={prices}
                onChange={setPrices}
                options={[
                  { value: "distributor", label: "Distributor" },
                  { value: "retail", label: "Retail" },
                  { value: "both", label: "Both" },
                ]}
              />
            </div>
            {branches.length > 1 && (
              <label className="flex flex-col gap-1">
                <span className={label}>Retail prices at</span>
                <select value={branch} onChange={(e) => setBranch(e.target.value)} className={`${field} w-auto`}>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex flex-col gap-1">
              <span className={label}>Valid until (optional)</span>
              <input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} className={`${field} w-auto`} />
            </label>
          </div>

          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {check(showPhotos, setShowPhotos, "Product photos")}
            {check(showMoq, setShowMoq, "Minimum order column")}
            {check(hideOut, setHideOut, "Leave out what's out of stock")}
          </div>
          {showPhotos && missingPhotos > 0 && (
            <p className="-mt-2 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
              <ImageIcon className="h-3.5 w-3.5" />
              {missingPhotos === families.length ? "No product has a photo yet" : `${missingPhotos} of ${families.length} products have no photo`} — add them in {exec ? "Costing" : "Inventory"}{" "}
              by tapping a product&apos;s picture.
            </p>
          )}

          <label className="flex flex-col gap-1">
            <span className={label}>Contact line (top of the list)</span>
            <input value={contact} onChange={(e) => setContact(e.target.value)} className={field} placeholder="e.g. Orders: 0917 123 4567 · mangkikoscacao@gmail.com · Cagayan de Oro" />
          </label>
          <label className="flex flex-col gap-1">
            <span className={label}>Note (bottom of the list)</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-[14.5px] outline-none focus:border-cacao" />
          </label>

          {/* What will be on it, with each size's minimum order */}
          <div className="flex flex-col gap-1.5">
            <span className={label}>On the list{exec && showMoq ? " — set each size's minimum order here" : ""}</span>
            <div className="overflow-hidden rounded-xl border border-line/10">
              <table className="w-full text-[13px]">
                <thead className="bg-secondary/60 text-left text-[11.5px] font-bold uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Product</th>
                    {prices !== "retail" && <th className="px-3 py-2 text-right">Distributor</th>}
                    {prices !== "distributor" && <th className="px-3 py-2 text-right">Retail</th>}
                    {showMoq && <th className="px-3 py-2 text-right">Min. order</th>}
                  </tr>
                </thead>
                <tbody>
                  {families.flatMap((f) =>
                    f.rows.map((r, i) => (
                      <tr key={r.productId} className="border-t border-line/10">
                        <td className="px-3 py-1.5">
                          {i === 0 && <span className="font-semibold">{f.name} </span>}
                          <span className="text-muted-foreground">{r.size !== "—" ? r.size : ""}</span>
                          {!r.inStock && <span className="ml-1.5 text-[11px] text-[var(--status-warning)]">out of stock</span>}
                        </td>
                        {prices !== "retail" && <td className="px-3 py-1.5 text-right tabular-nums">{r.distributor != null ? formatPeso(r.distributor) : "—"}</td>}
                        {prices !== "distributor" && <td className="px-3 py-1.5 text-right tabular-nums">{r.retail != null ? formatPeso(r.retail) : "—"}</td>}
                        {showMoq && (
                          <td className="px-3 py-1 text-right">
                            {exec ? (
                              <span className="inline-flex items-center gap-1">
                                <input
                                  inputMode="numeric"
                                  aria-label={`Minimum order for ${f.name} ${r.size}`}
                                  defaultValue={r.moq ?? ""}
                                  placeholder="—"
                                  onBlur={(e) => {
                                    const n = Math.round(Number(e.target.value.replace(/[^0-9.]/g, "")));
                                    const next = n > 0 ? String(n) : "";
                                    if ((businessSettings[`${MOQ_PREFIX}${r.productId}`] ?? "") !== next) setBusinessSetting(`${MOQ_PREFIX}${r.productId}`, next);
                                  }}
                                  className="h-8 w-16 rounded-md border border-line/20 bg-card px-2 text-right tabular-nums outline-none focus:border-cacao"
                                />
                                <span className="w-12 text-left text-[12px] text-muted-foreground">{r.unit}</span>
                              </span>
                            ) : (
                              <span className="tabular-nums">{r.moq != null ? `${r.moq} ${r.unit}` : "—"}</span>
                            )}
                          </td>
                        )}
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {error && <p className="text-[13px] font-semibold text-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className={BUTTON.secondary} onClick={onClose}>
              Cancel
            </button>
            <button type="button" className={BUTTON.primary} onClick={download} disabled={busy || families.length === 0}>
              <FileDown className="h-4 w-4" /> {busy ? "Making the PDF…" : "Download PDF"}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
