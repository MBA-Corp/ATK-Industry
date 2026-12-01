import { useQuery } from "@tanstack/react-query";
import { apiAllPages } from "~/lib/api";

export type InventoryDirection = "in" | "out";
export type InventoryPeriod = "week" | "month" | "custom";

export type InventoryMovement = {
  id: number;
  date: string;
  time: string;
  sku: string;
  product: string;
  source: string;
  reference: string;
  direction: InventoryDirection;
  quantity: number;
  user: string;
};

type ApiMovement = {
  id: number;
  movement_type: string;
  quantity_delta_base: string;
  occurred_at: string;
  actor: { name: string } | null;
  product: { sku: string; name: string } | null;
  reference: string | null;
};

const sourceLabels: Record<string, string> = {
  SALE: "Penjualan",
  SALE_REVERSAL: "Pembatalan penjualan",
  PURCHASE_RECEIPT: "Pembelian diterima",
};

const isoDay = (date: Date) => date.toLocaleDateString("sv-SE");

/** Rentang tanggal lokal [awal, akhir] untuk periode yang dipilih. */
export function periodRange(
  period: InventoryPeriod,
  customStart: string,
  customEnd: string,
): [string, string] {
  const today = new Date();
  if (period === "week")
    return [isoDay(new Date(today.getTime() - 6 * 86_400_000)), isoDay(today)];
  if (period === "month")
    return [
      isoDay(new Date(today.getFullYear(), today.getMonth(), 1)),
      isoDay(today),
    ];
  return customStart <= customEnd
    ? [customStart, customEnd]
    : [customEnd, customStart];
}

const movementDateFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function formatMovementDate(date: string): string {
  return movementDateFormatter.format(new Date(`${date}T00:00:00Z`));
}

export function periodLabel(
  period: InventoryPeriod,
  [start, end]: [string, string],
): string {
  if (period === "week") return "7 hari terakhir";
  if (period === "month") return "Bulan ini";
  return `${formatMovementDate(start)} s/d ${formatMovementDate(end)}`;
}

export function useInventoryMovements([start, end]: [string, string]) {
  return useQuery({
    queryKey: ["inventory-movements", start, end],
    queryFn: async (): Promise<InventoryMovement[]> => {
      // occurred_at disimpan UTC; batas hari toko (WIB) dikonversi dulu.
      const utc = (local: string) =>
        new Date(`${local}+07:00`).toISOString().slice(0, 19).replace("T", " ");
      const params = new URLSearchParams({
        date_from: utc(`${start}T00:00:00`),
        date_to: utc(`${end}T23:59:59`),
      });
      const rows = await apiAllPages<ApiMovement>(
        `/api/v1/inventory/movements?${params}`,
      );
      return rows.map((row) => {
        const at = new Date(row.occurred_at);
        const delta = Number(row.quantity_delta_base);
        return {
          id: row.id,
          date: isoDay(at),
          time: at.toLocaleTimeString("id-ID", {
            hour: "2-digit",
            minute: "2-digit",
          }),
          sku: row.product?.sku ?? "—",
          product: row.product?.name ?? "Produk terhapus",
          source: sourceLabels[row.movement_type] ?? "Penyesuaian stok",
          reference: row.reference ?? "—",
          direction: delta >= 0 ? "in" : "out",
          quantity: Math.abs(delta),
          user: row.actor?.name ?? "Sistem",
        };
      });
    },
  });
}
