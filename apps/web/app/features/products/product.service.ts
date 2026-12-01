import type { Product } from "~/features/products/product.types";
import { apiAllPages, apiJson } from "~/lib/api";

type ApiProduct = {
  id: number;
  sku: string;
  name: string;
  size: string | null;
  color: string | null;
  is_active: boolean;
  category: { name: string } | null;
  units: {
    unit_code: string;
    selling_price: number;
    is_base: boolean;
  }[];
  barcodes: { barcode: string; is_primary: boolean }[];
};

type ApiInventory = {
  product: { id: number };
  quantity_base: string;
  maximum_stock_base: string | null;
};

type ApiProductSupplier = {
  last_purchase_price: number | null;
  is_preferred: boolean;
  is_active: boolean;
};

export async function getProducts(): Promise<Product[]> {
  const [products, inventory] = await Promise.all([
    apiAllPages<ApiProduct>("/api/v1/products"),
    apiAllPages<ApiInventory>("/api/v1/inventory"),
  ]);
  const stock = new Map(
    inventory.map((row) => [row.product.id, Number(row.quantity_base)]),
  );
  const maxStock = new Map(
    inventory.map((row) => [
      row.product.id,
      row.maximum_stock_base === null ? null : Number(row.maximum_stock_base),
    ]),
  );
  // shortcut: satu request supplier per produk; ganti dengan endpoint ringkasan bila katalog sudah ratusan SKU.
  const costs = await Promise.all(
    products.map(async (product) => {
      const { data } = await apiJson<{ data: ApiProductSupplier[] }>(
        `/api/v1/products/${product.id}/suppliers`,
      );
      const active = data.filter((row) => row.is_active);
      const supplier = active.find((row) => row.is_preferred) ?? active[0];
      return supplier?.last_purchase_price ?? 0;
    }),
  );

  return products.map((product, index) => {
    const base = product.units.find((unit) => unit.is_base) ?? product.units[0];
    const barcode =
      product.barcodes.find((item) => item.is_primary) ?? product.barcodes[0];
    return {
      id: product.id,
      sku: product.sku,
      barcode: barcode?.barcode,
      size: product.size,
      color: product.color,
      name: product.name,
      category: product.category?.name ?? null,
      stock: stock.get(product.id) ?? 0,
      max_stock: maxStock.get(product.id) ?? null,
      unit: base?.unit_code ?? null,
      cost_price: Number(costs[index]),
      selling_price: Number(base?.selling_price ?? 0),
      is_active: product.is_active,
    };
  });
}
