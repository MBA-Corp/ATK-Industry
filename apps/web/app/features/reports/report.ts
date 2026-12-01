export type ReportLine = {
  name: string;
  quantity: number;
  price: number;
  cost: number;
};
export type ReportTransaction = {
  saleId: number;
  id: string;
  date: string;
  time: string;
  cashier: string;
  payment: string;
  status: "Selesai" | "Dibatalkan";
  lines: ReportLine[];
  cancellation?: { reason: string; by: string | null } | null;
  /** Nominal per metode dari sale_payments (split dihitung apa adanya). */
  paid?: { cash: number; qris: number };
  /** HPP transaksi belum diketahui (stok awal tanpa nilai), laba tidak bisa dihitung pasti. */
  missingCost?: boolean;
};

export const transactionTotal = (item: ReportTransaction) =>
  item.lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
export const transactionCost = (item: ReportTransaction) =>
  item.status === "Selesai"
    ? item.lines.reduce((sum, line) => sum + line.cost * line.quantity, 0)
    : 0;
export const transactionProfit = (item: ReportTransaction) =>
  item.status === "Selesai"
    ? transactionTotal(item) - transactionCost(item)
    : 0;
export function summarizeReport(items: ReportTransaction[]) {
  const completed = items.filter((item) => item.status === "Selesai");
  const revenue = completed.reduce(
    (sum, item) => sum + transactionTotal(item),
    0,
  );
  const cost = completed.reduce((sum, item) => sum + transactionCost(item), 0);
  const sold = completed.reduce(
    (sum, item) =>
      sum + item.lines.reduce((total, line) => total + line.quantity, 0),
    0,
  );
  const products = new Map<
    string,
    { name: string; quantity: number; revenue: number }
  >();
  completed.forEach((item) =>
    item.lines.forEach((line) => {
      const previous = products.get(line.name) ?? {
        name: line.name,
        quantity: 0,
        revenue: 0,
      };
      products.set(line.name, {
        name: line.name,
        quantity: previous.quantity + line.quantity,
        revenue: previous.revenue + line.quantity * line.price,
      });
    }),
  );
  return {
    completed,
    revenue,
    cost,
    profit: revenue - cost,
    sold,
    average: completed.length ? revenue / completed.length : 0,
    products: [...products.values()].sort((a, b) => b.quantity - a.quantity),
  };
}

export function reportExcelData(items: ReportTransaction[]) {
  const rows = items.map((item, index) => {
    const row = index + 4;
    const revenue = item.status === "Selesai" ? transactionTotal(item) : 0;
    const profit = transactionProfit(item);
    return [
      item.id,
      new Date(`${item.date}T00:00:00Z`),
      item.time,
      item.cashier,
      item.payment,
      item.status,
      transactionTotal(item),
      revenue,
      transactionCost(item),
      { formula: `H${row}-I${row}`, result: profit },
      {
        formula: `IF(H${row}=0,0,J${row}/H${row})`,
        result: revenue ? profit / revenue : 0,
      },
    ];
  });
  const summary = summarizeReport(items);
  const last = items.length + 3;
  const totalRow = last + 1;
  const sum = (column: string, result: number) => ({
    formula: items.length ? `SUM(${column}4:${column}${last})` : "0",
    result,
  });
  return {
    rows,
    totals: [
      "TOTAL",
      "",
      "",
      "",
      "",
      "",
      sum(
        "G",
        items.reduce((total, item) => total + transactionTotal(item), 0),
      ),
      sum("H", summary.revenue),
      sum("I", summary.cost),
      sum("J", summary.profit),
      {
        formula: `IF(H${totalRow}=0,0,J${totalRow}/H${totalRow})`,
        result: summary.revenue ? summary.profit / summary.revenue : 0,
      },
    ],
  };
}

export function filterReport(
  items: ReportTransaction[],
  start: string,
  end: string,
  payment: string,
) {
  return items.filter(
    (item) =>
      item.date >= start &&
      item.date <= end &&
      (payment === "all" || item.payment === payment),
  );
}
