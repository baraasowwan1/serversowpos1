export interface SaleItem {
  unitPrice: number;
  qty: number;
  discount: number;   // per-item discount %
  taxRate?: number;   // per-item tax rate % (overrides store rate)
}

export interface SaleTotals {
  subtotal: number;
  itemDiscountAmt: number;
  invoiceDiscountAmt: number;
  taxAmt: number;
  total: number;
}

/**
 * Recalculate sale totals on the backend — authoritative numbers.
 * Frontend previews may differ due to rounding; backend totals win.
 */
export function recalculateSale(
  items: SaleItem[],
  invoiceDiscountPct: number,
  storeTaxRate: number   // fraction e.g. 0.16
): SaleTotals {
  const subtotal = items.reduce((acc, i) => acc + i.unitPrice * i.qty, 0);
  const itemDiscountAmt = items.reduce((acc, i) => acc + i.unitPrice * i.qty * (i.discount / 100), 0);
  const afterItemDiscount = subtotal - itemDiscountAmt;
  const invoiceDiscountAmt = afterItemDiscount * (invoiceDiscountPct / 100);
  const afterAllDiscounts = afterItemDiscount - invoiceDiscountAmt;

  // Per-item tax
  const taxAmt = items.reduce((acc, i) => {
    const lineNet = i.unitPrice * i.qty * (1 - i.discount / 100) * (1 - invoiceDiscountPct / 100);
    const rate = i.taxRate !== undefined ? i.taxRate / 100 : storeTaxRate;
    return acc + lineNet * rate;
  }, 0);

  const total = round3(afterAllDiscounts + taxAmt);
  return {
    subtotal: round3(subtotal),
    itemDiscountAmt: round3(itemDiscountAmt),
    invoiceDiscountAmt: round3(invoiceDiscountAmt),
    taxAmt: round3(taxAmt),
    total,
  };
}


function round3(n: number): number { return Math.round(n * 1000) / 1000; }

