import { useQuery } from "@tanstack/react-query";
import { apiJson } from "~/lib/api";

type CatalogProduct = {
  id: number;
  sku: string;
  name: string;
  category: { name: string } | null;
  barcodes: { barcode: string; product_unit_id: number | null }[];
  units: {
    id: number;
    unit_code: string;
    conversion_to_base: number;
    selling_price: number;
    is_active: boolean;
    is_base: boolean;
  }[];
};
async function pages<T>(path: string) {
  const rows: T[] = [];
  for (let page = 1; ; page++) {
    const data = await apiJson<{ data: T[]; meta: { last_page: number } }>(
      `/api/v1/${path}&per_page=100&page=${page}`,
    );
    rows.push(...data.data);
    if (page >= data.meta.last_page) return rows;
  }
}

async function catalog() {
  const [products, inventory] = await Promise.all([
    pages<CatalogProduct>("products?is_active=1"),
    pages<{ product: { id: number }; quantity_base: string }>(
      "inventory?is_active=1",
    ),
  ]);
  const balances = new Map(
    inventory.map((row) => [row.product.id, Number(row.quantity_base)]),
  );
  return products.flatMap((p) =>
    p.units
      .filter((u) => u.is_active && u.selling_price > 0)
      .map((u) => ({
        id: u.id,
        productId: p.id,
        name: p.name,
        sku: p.sku,
        category: p.category?.name ?? null,
        barcodes: p.barcodes
          .filter(
            (b) =>
              b.product_unit_id === u.id || (!b.product_unit_id && u.is_base),
          )
          .map((b) => b.barcode),
        unit: u.unit_code,
        selling_price: Number(u.selling_price),
        stockBase: balances.get(p.id) ?? 0,
        conversion: u.conversion_to_base,
        stock: Math.floor((balances.get(p.id) ?? 0) / u.conversion_to_base),
      })),
  );
}
export type CashierLine = {
  p: Awaited<ReturnType<typeof catalog>>[number];
  qty: number;
};
export const money = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});
export function useCashierCatalog() {
  return useQuery({
    queryKey: ["cashier-catalog"],
    queryFn: catalog,
    refetchOnWindowFocus: false,
  });
}
