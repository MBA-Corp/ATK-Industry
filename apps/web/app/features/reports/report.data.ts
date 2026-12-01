import { useQuery } from "@tanstack/react-query";
import { apiJson } from "~/lib/api";
import type { ReportTransaction } from "./report";

/** Semua tanggal laporan memakai hari toko (WIB), sama dengan backend. */
const STORE_TZ = "Asia/Jakarta";
const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: STORE_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const timeFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: STORE_TZ,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export const storeDay = (date: Date = new Date()) => dayFormat.format(date);
export const storeTime = (date: Date) => timeFormat.format(date);

function shiftDay(day: string, days: number) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
const monthLabel = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("id-ID", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

export function reportPresets(today = storeDay()) {
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonthEnd = shiftDay(monthStart, -1);
  return [
    { value: "week", label: "7 hari terakhir", start: shiftDay(today, -6), end: today },
    { value: "month", label: monthLabel(today), start: monthStart, end: today },
    {
      value: "last-month",
      label: monthLabel(lastMonthEnd),
      start: `${lastMonthEnd.slice(0, 7)}-01`,
      end: lastMonthEnd,
    },
  ];
}

/** Ambil semua halaman; endpoint lama memakai {meta}, endpoint laporan memakai paginator Laravel polos. */
async function allPages<T>(path: string): Promise<T[]> {
  const rows: T[] = [];
  const separator = path.includes("?") ? "&" : "?";
  for (let page = 1; ; page++) {
    const body = await apiJson<{
      data: T[];
      meta?: { last_page: number };
      last_page?: number;
    }>(`${path}${separator}per_page=100&page=${page}`);
    rows.push(...body.data);
    if (page >= (body.meta?.last_page ?? body.last_page ?? 1)) return rows;
  }
}

type ApiSale = {
  id: number;
  sale_number: string;
  status: string;
  sold_at: string;
  cashier: { name: string } | null;
  items: {
    product_name: string;
    unit_code: string;
    quantity: string;
    sale_unit_price: number;
    line_total: number;
  }[];
  payments: { payment_method: string; amount: number }[];
  cancellation: { reason: string; cancelled_by: { name: string } | null } | null;
};
type Margin = { sale_id: number; hpp: string | null };

export type ProfitLoss = {
  gross_sales: string;
  sales_returns: string;
  net_sales: string;
  hpp: string | null;
  gross_profit: string | null;
  margin_percentage: string | null;
  operating_expenses: string;
  simple_net_profit: string | null;
  missing_cost_lines: number;
};

export type SaleReturn = {
  id: number;
  original_sale_number: string;
  actor_name: string | null;
  reason: string;
  returned_at: string;
  refund_due: number;
  refund_status: "AWAITING_MANUAL_RECORD" | "NOT_DUE" | "MANUALLY_RECORDED";
  items: {
    product_name: string;
    product_sku: string;
    unit_code: string;
    quantity: string;
    condition: "resellable" | "damaged";
    refund_amount: number;
  }[];
  refund: { amount: number; method: string; reference: string; recorded_at: string } | null;
};

const paymentLabel = (methods: string[]) => {
  const set = new Set(methods);
  if (set.has("CASH") && set.has("QRIS")) return "Tunai + QRIS";
  if (set.has("QRIS")) return "QRIS";
  return set.has("CASH") ? "Tunai" : "—";
};

export function toReportTransaction(sale: ApiSale, hpp: string | null | undefined): ReportTransaction {
  const sold = new Date(sale.sold_at);
  const total = sale.items.reduce((sum, item) => sum + item.line_total, 0);
  const cost = hpp == null ? null : Number(hpp);
  return {
    saleId: sale.id,
    id: sale.sale_number,
    date: storeDay(sold),
    time: storeTime(sold),
    cashier: sale.cashier?.name ?? "—",
    payment: paymentLabel(sale.payments.map((p) => p.payment_method)),
    status: sale.status === "CANCELLED" ? "Dibatalkan" : "Selesai",
    missingCost: sale.status !== "CANCELLED" && cost === null,
    paid: {
      cash: sale.payments.filter((p) => p.payment_method === "CASH").reduce((sum, p) => sum + Number(p.amount), 0),
      qris: sale.payments.filter((p) => p.payment_method === "QRIS").reduce((sum, p) => sum + Number(p.amount), 0),
    },
    cancellation: sale.cancellation
      ? { reason: sale.cancellation.reason, by: sale.cancellation.cancelled_by?.name ?? null }
      : null,
    // HPP backend per transaksi; dibagi ke baris sesuai porsi nilai jual untuk rekap per barang.
    lines: sale.items.map((item) => {
      const quantity = Number(item.quantity);
      const share = total ? item.line_total / total : 0;
      return {
        name: `${item.product_name} (${item.unit_code})`,
        quantity,
        price: item.sale_unit_price,
        cost: cost === null || !quantity ? 0 : (cost * share) / quantity,
      };
    }),
  };
}

export function useReport(start: string, end: string) {
  const range = `date_from=${start}&date_to=${end}`;
  return useQuery({
    queryKey: ["owner-report", start, end],
    staleTime: 60_000,
    queryFn: async () => {
      const [sales, margins, pnl, returns] = await Promise.all([
        allPages<ApiSale>(`/api/v1/sales?with_lines=1&${range}`),
        allPages<Margin>(`/api/v1/reports/margins/transactions?${range}`),
        apiJson<{ data: ProfitLoss }>(`/api/v1/reports/profit-loss?${range}`),
        apiJson<{ data: SaleReturn[] }>(`/api/v1/sale-returns?${range}`),
      ]);
      const hpp = new Map(margins.map((m) => [m.sale_id, m.hpp]));
      return {
        transactions: sales.map((sale) => toReportTransaction(sale, hpp.get(sale.id))),
        pnl: pnl.data,
        returns: returns.data,
      };
    },
  });
}
