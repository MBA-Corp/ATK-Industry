import type { Product } from "./product.types";

export const lowStockThreshold = 8;

export function stockStatus(stock: number): "out" | "low" | "healthy" {
  return stock <= 0 ? "out" : stock <= lowStockThreshold ? "low" : "healthy";
}

/** Batas maksimum dari backend (diatur kasir di Peringatan restock); null = belum diatur. */
export function productMaxStock(
  product: Pick<Product, "max_stock">,
): number | null {
  return product.max_stock ?? null;
}

export const maxStockText = (maxStock: number | null) =>
  maxStock === null ? "—" : String(maxStock);

export function isOverMaxStock(stock: number, maxStock: number | null): boolean {
  return maxStock !== null && maxStock > 0 && stock > maxStock;
}
