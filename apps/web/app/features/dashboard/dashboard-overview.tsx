import { useState } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  CalendarDays,
  CircleAlert,
  CreditCard,
  Package,
  QrCode,
  ReceiptText,
  RotateCcw,
  Search,
  ShoppingBag,
} from "lucide-react";
import { SelectMenu } from "~/components/select-menu";
import { apiAllPages, apiJson } from "~/lib/api";
import { summarizeReport, transactionTotal } from "~/features/reports/report";
import {
  reportPresets,
  storeDay,
  storeTime,
  useReport,
} from "~/features/reports/report.data";
import { formatRupiah } from "./format";
import { StockMovements } from "./stock-movements";
import { SalesChart } from "./sales-chart";

type Alert = {
  product_id: number;
  sku: string;
  base_unit_code: string | null;
  stock_base: string;
  reorder_threshold_base: string | null;
  stock_status: string;
};

const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
const fullDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
const statusLabel: Record<string, string> = {
  out_of_stock: "Habis",
  critical: "Kritis",
  reorder_needed: "Pesan ulang",
};
const conditionLabel = { resellable: "Kembali ke stok", damaged: "Rusak" };

/** Produk yang stoknya di bawah titik pesan ulang, dari perhitungan safety stock/ROP backend. */
function useRestockAlerts() {
  return useQuery({
    queryKey: ["owner-restock-alerts"],
    staleTime: 60_000,
    queryFn: async () => {
      const alerts: Alert[] = [];
      let after = 0;
      for (;;) {
        const page = await apiJson<{ data: Alert[]; next_after_product_id: number | null }>(
          `/api/v1/inventory/reorder-alerts?kind=reorder&per_page=100&after_product_id=${after}`,
        );
        alerts.push(...page.data);
        if (page.next_after_product_id === null) break;
        after = page.next_after_product_id;
      }
      const products = await apiAllPages<{ id: number; name: string }>("/api/v1/products");
      const names = new Map(products.map((p) => [p.id, p.name]));
      return alerts.map((alert) => ({ ...alert, name: names.get(alert.product_id) ?? alert.sku }));
    },
  });
}

/** Kelompokkan omzet harian; rentang panjang diringkas jadi ±7 titik agar grafik tetap terbaca. */
function salesSeries(start: string, end: string, totals: Map<string, number>) {
  const first = Date.parse(`${start}T00:00:00Z`);
  const days = Math.max(1, Math.round((Date.parse(`${end}T00:00:00Z`) - first) / 86_400_000) + 1);
  const step = days > 7 ? Math.ceil(days / 7) : 1;
  const labels: string[] = [];
  const values: number[] = [];
  for (let offset = 0; offset < days; offset += step) {
    const from = new Date(first + offset * 86_400_000).toISOString().slice(0, 10);
    const to = new Date(first + Math.min(offset + step - 1, days - 1) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    labels.push(step === 1 ? dayLabel(from) : `${dayLabel(from)}–${dayLabel(to)}`);
    let sum = 0;
    for (const [day, value] of totals) if (day >= from && day <= to) sum += value;
    values.push(sum);
  }
  return { labels, values };
}

export function DashboardOverview() {
  const presets = reportPresets();
  const [period, setPeriod] = useState("week");
  const [customStart, setCustomStart] = useState(() => presets[0].start);
  const [customEnd, setCustomEnd] = useState(() => presets[0].end);
  const [search, setSearch] = useState("");
  const [payment, setPayment] = useState("all");

  const preset = presets.find((item) => item.value === period);
  const startBound = preset?.start ?? (customStart <= customEnd ? customStart : customEnd);
  const endBound = preset?.end ?? (customStart <= customEnd ? customEnd : customStart);
  const periodName = preset?.label ?? "Rentang tanggal khusus";

  const report = useReport(startBound, endBound);
  const alerts = useRestockAlerts();
  const all = report.data?.transactions ?? [];
  const pnl = report.data?.pnl;
  const done = summarizeReport(all);
  const revenue = pnl ? Number(pnl.net_sales) : done.revenue;
  const cash = done.completed.reduce((sum, t) => sum + (t.paid?.cash ?? 0), 0);
  const qris = done.completed.reduce((sum, t) => sum + (t.paid?.qris ?? 0), 0);
  const paidTotal = cash + qris;
  const cashShare = paidTotal ? Math.round((cash / paidTotal) * 100) : 0;
  const qrisShare = paidTotal ? 100 - cashShare : 0;
  // Keliling lingkaran r=68 ≈ 427; sisakan celah kecil antar busur.
  const cashArc = paidTotal ? Math.max(0, (427 * cashShare) / 100 - (qris ? 5 : 0)) : 0;
  const qrisArc = paidTotal ? Math.max(0, (427 * qrisShare) / 100 - (cash ? 5 : 0)) : 0;

  const daily = new Map<string, number>();
  for (const t of done.completed) daily.set(t.date, (daily.get(t.date) ?? 0) + transactionTotal(t));
  const series = salesSeries(startBound, endBound, daily);

  const transactions = [...all]
    .filter(
      (t) =>
        (payment === "all" || t.payment === payment) &&
        `${t.id} ${t.cashier}`.toLowerCase().includes(search.toLowerCase().trim()),
    )
    .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
  const best = done.products.slice(0, 3);
  const returns = (report.data?.returns ?? []).slice(0, 5);
  const lowStock = alerts.data ?? [];

  const stats = [
    {
      label: "Penjualan bersih",
      value: formatRupiah(revenue),
      icon: Banknote,
      note: "Omzet setelah dikurangi retur",
      link: "/reports",
      action: "Laporan penjualan",
      tone: "lime",
    },
    {
      label: "Transaksi penjualan",
      value: done.completed.length.toLocaleString("id-ID"),
      icon: ReceiptText,
      note: `${all.length - done.completed.length} transaksi dibatalkan`,
      link: "/reports?view=transactions",
      action: "Rincian transaksi",
      tone: "neutral",
    },
    {
      label: "Barang terjual",
      value: done.sold.toLocaleString("id-ID"),
      icon: ShoppingBag,
      note: "Jumlah per satuan jual",
      link: "/reports?view=daily",
      action: "Terjual harian & total",
      tone: "neutral",
    },
    {
      label: "Stok perlu restock",
      value: alerts.isSuccess ? String(lowStock.length) : "…",
      icon: Package,
      note: "Di bawah titik pesan ulang (ROP)",
      link: "#stock-alerts",
      action: "Lihat produk",
      tone: "cream",
    },
  ];

  return (
    <div className="dashboard-page owner-overview">
      <header className="dashboard-heading">
        <div>
          <p className="dashboard-eyebrow">RINGKASAN OPERASIONAL</p>
          <h1>Ringkasan toko</h1>
          <p>
            {fullDay(startBound)} – {fullDay(endBound)} · {periodName}
          </p>
        </div>
        <div className="dashboard-period-controls">
          <SelectMenu
            className="dashboard-period"
            ariaLabel="Periode ringkasan"
            icon={<CalendarDays size={15} />}
            value={period}
            options={[
              ...presets.map(({ value, label }) => ({ value, label })),
              { value: "custom", label: "Pilih tanggal (Custom)" },
            ]}
            onChange={setPeriod}
          />
          {period === "custom" && (
            <div className="custom-date-bar" role="group" aria-label="Rentang tanggal khusus">
              <label>
                Dari
                <input
                  type="date"
                  aria-label="Dari tanggal"
                  value={customStart}
                  max={storeDay()}
                  onChange={(e) => setCustomStart(e.target.value)}
                />
              </label>
              <label>
                Sampai
                <input
                  type="date"
                  aria-label="Sampai tanggal"
                  value={customEnd}
                  max={storeDay()}
                  onChange={(e) => setCustomEnd(e.target.value)}
                />
              </label>
            </div>
          )}
        </div>
      </header>

      {report.isError && (
        <p className="dashboard-data-note" role="alert">
          Ringkasan gagal dimuat. Periksa koneksi lalu muat ulang halaman.
        </p>
      )}

      <section className="dashboard-stats" aria-label="Ringkasan operasional">
        {stats.map(({ label, value, icon: Icon, note, link, action, tone }) => (
          <article key={label} className={`dashboard-stat ${tone}`}>
            <div className="stat-top">
              <span className="stat-icon">
                <Icon size={18} />
              </span>
              <span className="stat-label">{label}</span>
            </div>
            <div className="stat-value">{report.isPending && label !== "Stok perlu restock" ? "…" : value}</div>
            <p>{note}</p>
            <Link to={link}>
              {action}
              <ArrowUpRight size={15} />
            </Link>
          </article>
        ))}
      </section>

      <section className="dashboard-chart-grid">
        <article className="dashboard-panel sales-panel">
          <div className="panel-heading">
            <div>
              <h2>Tren penjualan</h2>
              <p>Omzet transaksi selesai per hari (WIB)</p>
            </div>
            <span className="panel-period">{periodName}</span>
          </div>
          <div className="sales-summary">
            <strong>{formatRupiah(done.revenue)}</strong>
            <span>
              <i />
              Total penjualan kotor
            </span>
          </div>
          <SalesChart key={`${startBound}-${endBound}`} values={series.values} labels={series.labels} />
        </article>

        <article className="dashboard-panel payment-panel">
          <div className="panel-heading">
            <div>
              <h2>Metode pembayaran</h2>
              <p>Distribusi penerimaan ({periodName})</p>
            </div>
            <CreditCard size={17} />
          </div>
          <div
            className="payment-donut"
            role="img"
            aria-label={`Penerimaan tunai ${cashShare} persen, QRIS ${qrisShare} persen`}
          >
            <svg viewBox="0 0 180 180">
              <circle cx="90" cy="90" r="68" fill="none" stroke="#f1f1f1" strokeWidth="23" />
              {cashArc > 0 && (
                <circle
                  cx="90"
                  cy="90"
                  r="68"
                  fill="none"
                  stroke="#1f1d3d"
                  strokeWidth="23"
                  strokeDasharray={`${cashArc} 427`}
                  strokeLinecap="round"
                  transform="rotate(-90 90 90)"
                />
              )}
              {qrisArc > 0 && (
                <circle
                  cx="90"
                  cy="90"
                  r="68"
                  fill="none"
                  stroke="#c5b0f4"
                  strokeWidth="23"
                  strokeDasharray={`${qrisArc} 427`}
                  strokeDashoffset={-(427 * cashShare) / 100}
                  strokeLinecap="round"
                  transform="rotate(-90 90 90)"
                />
              )}
            </svg>
            <div>
              <strong>{done.completed.length}</strong>
              <span>transaksi selesai</span>
            </div>
          </div>
          <div className="payment-legend">
            <div>
              <span>
                <i className="blue-dot" />
                Tunai <small>{cashShare}%</small>
              </span>
              <strong>{formatRupiah(cash)}</strong>
            </div>
            <div>
              <span>
                <i className="purple-dot" />
                QRIS <small>{qrisShare}%</small>
              </span>
              <strong>{formatRupiah(qris)}</strong>
            </div>
          </div>
          <p className="payment-footnote">Pembayaran gabungan dihitung sesuai nominal tiap metode.</p>
        </article>
      </section>

      <section className="dashboard-movements-section" aria-label="Pergerakan persediaan">
        <StockMovements start={startBound} end={endBound} />
      </section>

      <section className="dashboard-detail-grid">
        <article className="dashboard-panel bestseller-panel">
          <div className="panel-heading">
            <div>
              <h2>Produk terlaris</h2>
              <p>Jumlah terjual &amp; nilai penjualan · {periodName}</p>
            </div>
            <Link to="/reports?view=daily" className="dashboard-text-link">
              Rekap harian
              <ArrowUpRight size={13} />
            </Link>
          </div>
          {best.map((product, index) => (
            <div className="bestseller-row" key={product.name}>
              <span className={`product-rank ${["blue", "purple", "mint"][index]}`}>
                {String(index + 1).padStart(2, "0")}
              </span>
              <div className="bestseller-info">
                <strong>{product.name}</strong>
                <span>{formatRupiah(product.revenue)} penjualan</span>
                <div className="product-bar">
                  <i
                    className={["blue", "purple", "mint"][index]}
                    style={{ width: `${(product.quantity / best[0].quantity) * 100}%` }}
                  />
                </div>
              </div>
              <div className="bestseller-quantity">
                <strong>{product.quantity.toLocaleString("id-ID")}</strong>
                <small>terjual</small>
              </div>
            </div>
          ))}
          {!best.length && (
            <p className="movement-empty">
              {report.isPending ? "Memuat…" : "Belum ada penjualan pada periode ini."}
            </p>
          )}
          <div className="bestseller-daily-summary">
            <span>
              Total barang terjual ({periodName}):{" "}
              <strong>{done.sold.toLocaleString("id-ID")}</strong>
            </span>
            <Link to="/reports?view=daily" className="dashboard-text-link">
              Daftar terjual harian <ArrowRight size={13} />
            </Link>
          </div>
        </article>

        <article className="dashboard-panel stock-panel" id="stock-alerts">
          <div className="panel-heading">
            <div>
              <h2>
                <CircleAlert size={17} />
                Perlu restock
              </h2>
              <p>Stok saat ini dibanding titik pesan ulang (ROP)</p>
            </div>
            <span className="stock-count">{lowStock.length} produk</span>
          </div>
          {lowStock.slice(0, 6).map((product) => (
            <div className="stock-row" key={product.product_id}>
              <span className="stock-product-icon">
                <Package size={17} />
              </span>
              <div>
                <strong>{product.name}</strong>
                <small>
                  {product.sku} · {statusLabel[product.stock_status] ?? product.stock_status}
                </small>
              </div>
              <span className="stock-quantity">
                {Number(product.stock_base)}
                {product.reorder_threshold_base !== null &&
                  ` / ROP ${Number(product.reorder_threshold_base)}`}{" "}
                <small>{product.base_unit_code}</small>
              </span>
            </div>
          ))}
          {alerts.isSuccess && !lowStock.length && (
            <p className="movement-empty">Tidak ada produk di bawah titik pesan ulang.</p>
          )}
          {alerts.isError && (
            <p className="movement-empty" role="alert">
              Peringatan stok gagal dimuat.
            </p>
          )}
          <Link className="stock-action" to="/inventory">
            Periksa persediaan
            <ArrowRight size={15} />
          </Link>
        </article>
      </section>

      <section
        className="dashboard-panel transactions-panel dashboard-refunds-panel"
        aria-label="Retur penjualan terbaru"
      >
        <div className="panel-heading transaction-heading">
          <div>
            <h2>
              <RotateCcw size={17} />
              Retur penjualan terbaru
            </h2>
            <p>Pengembalian barang yang dicatat kasir pada periode ini</p>
          </div>
          <Link to="/reports?view=refunds" className="dashboard-text-link">
            Halaman retur <ArrowUpRight size={13} />
          </Link>
        </div>
        <div className="transaction-table-scroll">
          <table className="dashboard-table">
            <thead>
              <tr>
                <th>NO. RETUR &amp; WAKTU</th>
                <th>KASIR &amp; STRUK ASAL</th>
                <th>BARANG</th>
                <th>ALASAN</th>
                <th className="align-right">UANG KEMBALI</th>
              </tr>
            </thead>
            <tbody>
              {returns.map((ret) => {
                const at = new Date(ret.returned_at);
                return (
                  <tr key={ret.id}>
                    <td>
                      <strong className="table-cell-title">RTN-{ret.id}</strong>
                      <small className="table-cell-sub">
                        {dayLabel(storeDay(at))} · {storeTime(at)}
                      </small>
                    </td>
                    <td>
                      <strong className="table-cell-title">{ret.actor_name ?? "—"}</strong>
                      <small className="table-cell-sub">{ret.original_sale_number}</small>
                    </td>
                    <td className="table-cell-wrap">
                      {ret.items.map((item, index) => (
                        <small className="table-cell-sub" key={index}>
                          {item.product_name} · {Number(item.quantity)} {item.unit_code} ·{" "}
                          {conditionLabel[item.condition]}
                        </small>
                      ))}
                    </td>
                    <td className="table-cell-wrap">
                      <span className="table-cell-title">{ret.reason}</span>
                    </td>
                    <td className="align-right table-total">
                      {formatRupiah(ret.refund_due)}
                      <small className="table-cell-sub">
                        {ret.refund ? "Sudah dicatat" : ret.refund_status === "NOT_DUE" ? "—" : "Belum dicatat"}
                      </small>
                    </td>
                  </tr>
                );
              })}
              {!returns.length && (
                <tr>
                  <td colSpan={5} className="table-empty">
                    {report.isPending ? "Memuat…" : "Tidak ada retur pada periode ini."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="dashboard-panel transactions-panel">
        <div className="panel-heading transaction-heading">
          <div>
            <h2>Transaksi terbaru</h2>
            <p>Aktivitas penjualan kasir ({periodName})</p>
          </div>
          <div className="transaction-controls">
            <label className="transaction-search workspace-search">
              <Search size={15} />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari transaksi atau kasir…"
                aria-label="Cari transaksi atau kasir"
              />
            </label>
            <SelectMenu
              className="payment-filter"
              ariaLabel="Filter metode pembayaran"
              value={payment}
              options={[
                { value: "all", label: "Semua metode" },
                { value: "Tunai", label: "Tunai" },
                { value: "QRIS", label: "QRIS" },
                { value: "Tunai + QRIS", label: "Tunai + QRIS" },
              ]}
              onChange={setPayment}
            />
          </div>
        </div>
        <div className="transaction-table-scroll">
          <table className="dashboard-table">
            <thead>
              <tr>
                <th>NO. TRANSAKSI</th>
                <th>TANGGAL &amp; WAKTU</th>
                <th>KASIR</th>
                <th>ITEM</th>
                <th>PEMBAYARAN</th>
                <th className="align-right">TOTAL</th>
                <th>STATUS</th>
              </tr>
            </thead>
            <tbody>
              {transactions.slice(0, 5).map((transaction) => (
                <tr key={transaction.saleId}>
                  <td>
                    <span className="transaction-id">
                      <span>
                        <ArrowDownLeft size={14} />
                      </span>
                      {transaction.id}
                    </span>
                  </td>
                  <td>
                    {dayLabel(transaction.date)}
                    <span className="table-time">{transaction.time}</span>
                  </td>
                  <td>
                    <span className="cashier-initial">{transaction.cashier[0]}</span>
                    {transaction.cashier}
                  </td>
                  <td>{transaction.lines.length} item</td>
                  <td>
                    <span className="payment-method">
                      {transaction.payment === "QRIS" ? <QrCode size={14} /> : <Banknote size={14} />}
                      {transaction.payment}
                    </span>
                  </td>
                  <td className="align-right table-total">{formatRupiah(transactionTotal(transaction))}</td>
                  <td>
                    <span className="transaction-status">
                      <i />
                      {transaction.status}
                    </span>
                  </td>
                </tr>
              ))}
              {transactions.length === 0 && (
                <tr>
                  <td colSpan={7} className="table-empty">
                    {report.isPending
                      ? "Memuat transaksi…"
                      : "Tidak ada transaksi yang cocok. Coba kata kunci atau metode lain."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="transaction-footer">
          <span role="status">
            Menampilkan {Math.min(5, transactions.length)} dari {transactions.length} transaksi
          </span>
          <Link to="/reports?view=transactions">
            Semua transaksi
            <ArrowRight size={14} />
          </Link>
        </div>
      </section>
    </div>
  );
}
