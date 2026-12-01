import { useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, apiAllPages, apiJson } from "~/lib/api";

export type Category = { id: number; name: string; is_active: boolean };
export type Unit = { id: number; code: string; name: string; is_active: boolean };
export type Supplier = {
  id: number;
  code: string;
  name: string;
  address: string | null;
  city: string | null;
  phone: string | null;
  is_active: boolean;
};
export type ProductUnit = {
  id: number;
  unit_id: number;
  unit_code: string;
  conversion_to_base: number;
  selling_price: number;
  is_base: boolean;
  is_active: boolean;
};
export type ProductBarcode = {
  id: number;
  barcode: string;
  product_unit_id: number | null;
  is_primary: boolean;
};
export type Product = {
  id: number;
  sku: string;
  name: string;
  category: { id: number; name: string } | null;
  size: string | null;
  color: string | null;
  variant_label: string | null;
  is_active: boolean;
  units: ProductUnit[];
  barcodes: ProductBarcode[];
};
export type ProductSupplier = {
  id: number;
  product_id: number;
  supplier: { id: number; code: string; name: string; is_active: boolean };
  supplier_sku: string | null;
  last_purchase_price: number;
  is_preferred: boolean;
  is_active: boolean;
};

export const opsKeys = {
  products: ["ops", "products"] as const,
  suppliers: ["ops", "suppliers"] as const,
  categories: ["ops", "categories"] as const,
  units: ["ops", "units"] as const,
  productSuppliers: (id: number) => ["ops", "product-suppliers", id] as const,
};

export const useOpsProducts = () =>
  useQuery({
    queryKey: opsKeys.products,
    queryFn: () => apiAllPages<Product>("/api/v1/products"),
  });
export const useOpsSuppliers = () =>
  useQuery({
    queryKey: opsKeys.suppliers,
    queryFn: () => apiAllPages<Supplier>("/api/v1/suppliers"),
  });
export const useCategories = () =>
  useQuery({
    queryKey: opsKeys.categories,
    queryFn: async () =>
      (await apiJson<{ data: Category[] }>("/api/v1/categories")).data,
  });
export const useUnits = () =>
  useQuery({
    queryKey: opsKeys.units,
    queryFn: async () => (await apiJson<{ data: Unit[] }>("/api/v1/units")).data,
  });
export const useProductSuppliers = (productId: number | null) =>
  useQuery({
    queryKey: opsKeys.productSuppliers(productId ?? 0),
    enabled: productId !== null,
    queryFn: async () =>
      (
        await apiJson<{ data: ProductSupplier[] }>(
          `/api/v1/products/${productId}/suppliers`,
        )
      ).data,
  });

/** Segarkan semua data yang bergantung pada katalog & stok (termasuk katalog POS dan halaman owner). */
export function useRefreshCatalog() {
  const client = useQueryClient();
  return () =>
    Promise.all(
      [["ops"], ["cashier-catalog"], ["products"], ["purchases"], ["suppliers"], ["inventory-movements"]].map(
        (queryKey) => client.invalidateQueries({ queryKey }),
      ),
    );
}

export function send<T = unknown>(
  path: string,
  method: "POST" | "PATCH" | "PUT",
  body: unknown,
): Promise<T> {
  return apiJson<T>(path, {
    method,
    body: body instanceof FormData ? body : JSON.stringify(body),
  });
}

/** Pesan error yang bisa dibaca kasir, memakai pesan validasi pertama dari backend. */
export function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return "Akun ini tidak memiliki izin untuk tindakan tersebut.";
    if (error.status === 409) return "Data bentrok dengan data lain (kode atau barcode sudah dipakai).";
    const first = error.errors && Object.values(error.errors)[0]?.[0];
    return first ?? error.message;
  }
  return "Terjadi kesalahan. Periksa koneksi lalu coba lagi.";
}

export const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

export const baseUnit = (product: Product) =>
  product.units.find((unit) => unit.is_base) ?? product.units[0];

/** Kunci idempoten dipakai ulang hanya bila payload sama, agar kirim ulang setelah koneksi putus tidak tercatat dua kali. */
export function useIdempotencyKey() {
  const last = useRef<{ body: string; key: string } | null>(null);
  return (body: unknown) => {
    const text = JSON.stringify(body);
    if (last.current?.body !== text) last.current = { body: text, key: crypto.randomUUID() };
    return last.current.key;
  };
}
