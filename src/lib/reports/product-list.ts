"use client";

import type { Product } from "@/lib/store/types";
import { familiesOf } from "@/lib/summary/product-sizes";

/**
 * The product and price list the shop hands to distributors: every product with a photo, its
 * sizes, the price per unit (distributor, retail, or both) and the minimum order. A PDF laid
 * out like the shop's other reports, A4, ready to print or send. Amounts are written
 * "PHP 1,700.00" — the standard PDF fonts have no peso sign.
 */

export const MOQ_PREFIX = "moq:";
export const PRICE_LIST_KEYS = { title: "priceListTitle", contact: "priceListContact", note: "priceListNote" } as const;

/** A product's minimum order for distributors, or null when it has none. */
export function moqOf(settings: Record<string, string>, productId: string): number | null {
  const n = Number(settings[`${MOQ_PREFIX}${productId}`]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export interface ListRow {
  productId: string;
  size: string;
  unit: string;
  distributor: number | null;
  retail: number | null;
  moq: number | null;
  inStock: boolean;
}

export interface ListFamily {
  name: string;
  /** A JPEG data URL — the family's own photo, or the first of its sizes that has one. */
  photo: string | null;
  rows: ListRow[];
}

/** The families and their sizes, in name order, priced as asked. */
export function buildProductList(
  products: Product[],
  opts: {
    retailPrice: (p: Product) => number;
    settings: Record<string, string>;
    photos: Record<string, string>;
    hideOutOfStock: boolean;
  },
): ListFamily[] {
  return familiesOf(products)
    .sort((a, b) => a.head.name.localeCompare(b.head.name))
    .map((f) => {
      // A family with sizes lists the sizes; a product on its own is its one row.
      const items = f.sizes.length ? (f.head.sizeLabel ? [f.head, ...f.sizes] : f.sizes) : [f.head];
      const rows = items
        .filter((p) => !opts.hideOutOfStock || p.stockQty > 0)
        .sort((a, b) => sizeGrams(a.sizeLabel) - sizeGrams(b.sizeLabel))
        .map((p) => ({
          productId: p.id,
          size: p.sizeLabel?.trim() || "—",
          unit: p.unit?.trim() || "pc",
          distributor: p.wholesalePrice > 0 ? p.wholesalePrice : null,
          retail: opts.retailPrice(p) > 0 ? opts.retailPrice(p) : null,
          moq: moqOf(opts.settings, p.id),
          inStock: p.stockQty > 0,
        }));
      const photo = opts.photos[f.head.id] ?? f.all.map((p) => opts.photos[p.id]).find(Boolean) ?? null;
      return { name: f.head.name, photo, rows };
    })
    .filter((f) => f.rows.length > 0);
}

/** "150 g" < "312 g" < "500 g" < "1 kg"; anything else keeps its place. */
function sizeGrams(label: string | null | undefined): number {
  const m = (label ?? "").toLowerCase().match(/([\d.]+)\s*(kg|g|l|ml|oz)\b/);
  if (!m) return Number.MAX_SAFE_INTEGER;
  const n = Number(m[1]);
  return m[2] === "kg" || m[2] === "l" ? n * 1000 : m[2] === "oz" ? n * 28.35 : n;
}

const money = (n: number) => `PHP ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** A photo's own width and height, to fit it in its box without stretching. */
function imageSize(dataUrl: string): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export async function downloadProductList(
  families: ListFamily[],
  opts: {
    business: string;
    title: string;
    validUntil: string | null;
    contact: string;
    note: string;
    showDistributor: boolean;
    showRetail: boolean;
    showMoq: boolean;
    showPhotos: boolean;
    branchName: string | null;
  },
) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const margin = 40;
  const brown: [number, number, number] = [91, 58, 34];
  const photo = 72;
  const gap = 14;

  // Heading
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...brown);
  doc.text(opts.business.toUpperCase(), margin, 46);
  doc.setFontSize(20);
  doc.setTextColor(20, 20, 20);
  doc.text(opts.title, margin, 70);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10.5);
  doc.setTextColor(90, 90, 90);
  const today = new Date().toLocaleDateString("en-PH", { dateStyle: "long" });
  const until = opts.validUntil ? ` · valid until ${new Date(`${opts.validUntil}T00:00:00`).toLocaleDateString("en-PH", { dateStyle: "long" })}` : "";
  doc.text(`Prices as of ${today}${until}${opts.branchName ? ` · ${opts.branchName}` : ""}`, margin, 88);
  let y = 100;
  if (opts.contact.trim()) {
    const lines = doc.splitTextToSize(opts.contact.trim(), width - margin * 2);
    doc.text(lines, margin, y + 4);
    y += 14 * lines.length;
  }
  doc.setDrawColor(220, 210, 198);
  doc.line(margin, y + 4, width - margin, y + 4);
  y += 22;

  const head = ["Size", "Unit", ...(opts.showDistributor ? ["Distributor price"] : []), ...(opts.showRetail ? ["Retail price"] : []), ...(opts.showMoq ? ["Min. order"] : [])];
  const firstMoney = 2;
  const moneyCount = (opts.showDistributor ? 1 : 0) + (opts.showRetail ? 1 : 0);

  for (const f of families) {
    const needed = Math.max(opts.showPhotos ? photo : 0, 26 + 20 * (f.rows.length + 1)) + gap;
    if (y + needed > height - 60) {
      doc.addPage();
      y = 50;
    }
    const top = y;
    let left = margin;
    if (opts.showPhotos) {
      // Every product keeps the photo's space, so the tables line up down the page.
      const size = f.photo ? await imageSize(f.photo) : null;
      doc.setDrawColor(230, 222, 212);
      if (f.photo && size) {
        const scale = Math.min(photo / size.w, photo / size.h);
        const w = size.w * scale;
        const h = size.h * scale;
        doc.roundedRect(margin, top, photo, photo, 6, 6, "S");
        doc.addImage(f.photo, "JPEG", margin + (photo - w) / 2, top + (photo - h) / 2, w, h);
      } else {
        doc.setFillColor(248, 245, 240);
        doc.roundedRect(margin, top, photo, photo, 6, 6, "FD");
      }
      left = margin + photo + 14;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(20, 20, 20);
    doc.text(f.name, left, top + 12);
    autoTable(doc, {
      startY: top + 20,
      head: [head],
      body: f.rows.map((r) => [
        r.size,
        r.unit,
        ...(opts.showDistributor ? [r.distributor != null ? money(r.distributor) : "—"] : []),
        ...(opts.showRetail ? [r.retail != null ? money(r.retail) : "—"] : []),
        ...(opts.showMoq ? [r.moq != null ? `${r.moq} ${r.unit}` : "—"] : []),
      ]),
      theme: "striped",
      headStyles: { fillColor: [240, 234, 226], textColor: 30, fontStyle: "bold" },
      styles: { fontSize: 9.5, cellPadding: 4 },
      // The same column widths for every product, so the prices line up down the page.
      columnStyles: { 0: { cellWidth: 64 }, 1: { cellWidth: 58 }, ...(opts.showMoq ? { [head.length - 1]: { cellWidth: 72, halign: "right" } } : {}) },
      didParseCell: (d) => {
        if (d.column.index >= firstMoney && d.column.index < firstMoney + moneyCount) d.cell.styles.halign = "right";
      },
      margin: { left, right: margin },
    });
    const tableEnd = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
    y = Math.max(tableEnd, opts.showPhotos ? top + photo : 0) + gap + 6;
  }

  if (opts.note.trim()) {
    if (y > height - 90) {
      doc.addPage();
      y = 50;
    }
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(70, 70, 70);
    doc.text(doc.splitTextToSize(opts.note.trim(), width - margin * 2), margin, y + 4);
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(140, 140, 140);
    doc.text(`${opts.business} · ${opts.title} · page ${i} of ${pages}`, width / 2, height - 20, { align: "center" });
  }

  const blob = doc.output("blob");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const name = opts.title.replace(/&/g, "and").replace(/[^\w\- ]+/g, "").replace(/\s+/g, " ").trim() || "Product list";
  a.download = `${name} ${new Date().toISOString().slice(0, 10)}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
