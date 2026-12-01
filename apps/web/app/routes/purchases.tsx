import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownToLine,
  CalendarDays,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileCheck2,
  Package,
  Printer,
  ReceiptText,
  Search,
  ShoppingBag,
  Truck,
  X,
} from "lucide-react";
import { ErrorState } from "~/components/error-state";
import { LoadingScreen } from "~/components/loading-screen";
import { SelectMenu } from "~/components/select-menu";
import { useToast } from "~/components/toast-provider";
import { useProductsQuery } from "~/features/products/product.queries";
import {
  maxStockText,
  productMaxStock,
} from "~/features/products/product-stock";
import { apiAllPages, apiJson } from "~/lib/api";
import { downloadExcel } from "~/lib/excel-export";
import "~/features/purchases/purchase.css";

type Purchase = {
  id: number;
  purchase_number: string;
  supplier: { id: number; name: string } | null;
  supplier_invoice_number: string | null;
  purchase_date: string;
  status: "DRAFT" | "RECEIVED";
  grand_total: number;
  notes: string | null;
  created_by: { name: string } | null;
  received_at: string | null;
};

type PurchaseDetail = Purchase & {
  items: {
    id: number;
    product: { id: number; name: string } | null;
    product_unit: { unit: { code: string } | null } | null;
    qty_ordered: string;
    qty_received: string;
    purchase_price: number;
    line_total: number;
  }[];
};

const statusLabels = { DRAFT: "Draf", RECEIVED: "Diterima" } as const;
// Kelas warna status di purchase.css: 0 = draf, 2 = diterima.
const statusTone = { DRAFT: 0, RECEIVED: 2 } as const;

const money = (value: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
const dateLabel = (value: string) =>
  new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
const isoDay = (date: Date) => date.toLocaleDateString("sv-SE");
const quantity = (value: string) =>
  Number(value).toLocaleString("id-ID", { maximumFractionDigits: 6 });

export function meta() {
  return [
    { title: "Pembelian | ATK Industry" },
    {
      name: "description",
      content:
        "Pantau riwayat pesanan pembelian dan rincian faktur penerimaan barang dari supplier.",
    },
  ];
}

export default function Purchases() {
  const query = useQuery({
    queryKey: ["purchases"],
    queryFn: () => apiAllPages<Purchase>("/api/v1/purchases"),
  });
  const purchases = query.data ?? [];
  const products = useProductsQuery().data ?? [];
  const today = new Date();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [supplier, setSupplier] = useState("all");
  const [dateMode, setDateMode] = useState("all");
  const [customStart, setCustomStart] = useState(() =>
    isoDay(new Date(today.getFullYear(), today.getMonth(), 1)),
  );
  const [customEnd, setCustomEnd] = useState(() => isoDay(today));
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = useQuery({
    queryKey: ["purchase", selectedId],
    enabled: selectedId !== null,
    queryFn: async () =>
      (await apiJson<{ data: PurchaseDetail }>(`/api/v1/purchases/${selectedId}`))
        .data,
  });
  const setNotice = useToast();
  const detail = useRef<HTMLDialogElement>(null);

  const suppliers = [
    ...new Set(purchases.map((item) => item.supplier?.name).filter(Boolean)),
  ] as string[];
  const [startBound, endBound] = (() => {
    if (dateMode === "month")
      return [isoDay(new Date(today.getFullYear(), today.getMonth(), 1)), isoDay(today)];
    if (dateMode === "30d")
      return [isoDay(new Date(today.getTime() - 29 * 86_400_000)), isoDay(today)];
    if (dateMode === "custom")
      return customStart <= customEnd
        ? [customStart, customEnd]
        : [customEnd, customStart];
    return ["", "9999-12-31"];
  })();
  const term = search.trim().toLocaleLowerCase("id-ID");
  const filtered = purchases.filter((item) => {
    const day = item.purchase_date.slice(0, 10);
    return (
      day >= startBound &&
      day <= endBound &&
      (status === "all" || item.status === status) &&
      (supplier === "all" || item.supplier?.name === supplier) &&
      `${item.purchase_number} ${item.supplier_invoice_number ?? ""} ${item.supplier?.name ?? ""} ${item.created_by?.name ?? ""}`
        .toLocaleLowerCase("id-ID")
        .includes(term)
    );
  });

  const pageCount = Math.max(1, Math.ceil(filtered.length / 6));
  const currentPage = Math.min(page, pageCount);
  const rows = filtered.slice((currentPage - 1) * 6, currentPage * 6);
  const loaded = query.isSuccess;
  const count = (value: Purchase["status"]) =>
    purchases.filter((item) => item.status === value).length;

  function openDetail(id: number) {
    setSelectedId(id);
    detail.current?.showModal();
  }

  const [exporting, setExporting] = useState(false);
  async function exportExcel() {
    setExporting(true);
    try {
      await downloadExcel({
        title: "Daftar Pembelian & Faktur Supplier",
        sheetName: "Pembelian",
        filename: "pembelian-supplier",
        columns: [
          { title: "Nomor pesanan", width: 24 },
          { title: "No. Faktur", width: 20 },
          { title: "Tanggal", width: 18, format: "dd mmm yyyy" },
          { title: "Supplier", width: 32 },
          { title: "Dicatat oleh", width: 18 },
          { title: "Status", width: 16 },
          { title: "Total pembelian", width: 24, format: '"Rp" #,##0' },
        ],
        rows: filtered.map((item) => [
          item.purchase_number,
          item.supplier_invoice_number ?? "",
          new Date(`${item.purchase_date.slice(0, 10)}T00:00:00Z`),
          item.supplier?.name ?? "",
          item.created_by?.name ?? "",
          statusLabels[item.status],
          item.grand_total,
        ]),
      });
      setNotice(`${filtered.length} data pembelian diekspor ke Excel.`);
    } catch {
      setNotice("Ekspor Excel gagal. Silakan coba lagi.", "error");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="purchases-page">
      <section className="purchases-heading">
        <div>
          <p className="purchases-eyebrow">PENGAWASAN PENGADAAN · OWNER</p>
          <h1>Pembelian</h1>
          <p>
            Pantau riwayat pesanan pembelian (PO), rincian faktur supplier, dan
            penerimaan stok yang dicatat melalui terminal kasir.
          </p>
        </div>
        <div className="purchases-actions">
          <button
            className="purchase-button primary"
            onClick={exportExcel}
            disabled={exporting || !filtered.length}
          >
            <ArrowDownToLine size={15} />
            {exporting ? "Menyiapkan Excel…" : "Ekspor Excel"}
          </button>
        </div>
      </section>

      <section className="purchases-summary" aria-label="Ringkasan pembelian">
        {[
          {
            label: "Total nilai pembelian",
            value: money(
              purchases.reduce((sum, item) => sum + item.grand_total, 0),
            ),
            caption: "Seluruh pesanan pembelian",
            icon: ShoppingBag,
            tone: "blue",
          },
          {
            label: "Menunggu penerimaan",
            value: count("DRAFT"),
            caption: "Belum diterima di gudang",
            icon: Truck,
            tone: "amber",
          },
          {
            label: "Pembelian diterima",
            value: count("RECEIVED"),
            caption: "Stok telah diverifikasi kasir",
            icon: CheckCheck,
            tone: "green",
          },
          {
            label: "Supplier terlibat",
            value: suppliers.length,
            caption: "Pemasok pada riwayat pembelian",
            icon: ReceiptText,
            tone: "violet",
          },
        ].map(({ label, value, caption, icon: Icon, tone }) => (
          <article key={label}>
            <span className={`purchase-stat-icon ${tone}`}>
              <Icon size={18} />
            </span>
            <span>
              {label}
              <strong>{loaded ? value : "—"}</strong>
              {caption && <small>{caption}</small>}
            </span>
          </article>
        ))}
      </section>

      <p className="purchase-demo">
        <strong>Catatan Tupoksi:</strong> Input pembelian baru dan penerimaan
        barang dilakukan oleh <strong>Kasir</strong>. Pada dashboard ini,{" "}
        <strong>Owner</strong> dapat mengaudit rincian faktur, memantau harga
        beli, dan memeriksa kesesuaian kapasitas stok gudang.
      </p>

      <section className="purchases-panel dashboard-panel" id="purchase-orders">
        <div className="purchases-panel-heading">
          <div>
            <h2>Riwayat &amp; detail pembelian</h2>
            <p>
              Filter berdasarkan supplier atau rentang tanggal, lalu klik nomor
              PO untuk melihat rincian barang &amp; faktur.
            </p>
          </div>
          <span className="purchase-count" role="status">
            {loaded && `${filtered.length} pesanan`}
          </span>
        </div>

        <div className="purchases-toolbar">
          <label className="purchase-search workspace-search">
            <Search size={15} />
            <input
              type="search"
              aria-label="Cari pembelian"
              placeholder="Cari nomor PO, no. faktur, supplier, atau pencatat…"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </label>
          <SelectMenu
            className="purchase-supplier"
            ariaLabel="Filter supplier"
            value={supplier}
            options={[
              { value: "all", label: "Semua supplier" },
              ...suppliers.map((item) => ({ value: item, label: item })),
            ]}
            icon={<Truck size={14} />}
            onChange={(value) => {
              setSupplier(value);
              setPage(1);
            }}
          />
          <SelectMenu
            className="purchase-supplier"
            ariaLabel="Filter tanggal pembelian"
            value={dateMode}
            options={[
              { value: "all", label: "Semua tanggal" },
              { value: "30d", label: "30 hari terakhir" },
              { value: "month", label: "Bulan ini" },
              { value: "custom", label: "Pilih tanggal (Custom)" },
            ]}
            icon={<CalendarDays size={14} />}
            onChange={(value) => {
              setDateMode(value);
              setPage(1);
            }}
          />
        </div>

        {dateMode === "custom" && (
          <div
            className="purchase-custom-dates"
            role="group"
            aria-label="Rentang tanggal pembelian"
          >
            <div className="custom-date-bar">
              <label>
                Dari
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => {
                    setCustomStart(e.target.value);
                    setPage(1);
                  }}
                />
              </label>
              <label>
                Sampai
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => {
                    setCustomEnd(e.target.value);
                    setPage(1);
                  }}
                />
              </label>
            </div>
          </div>
        )}

        <div
          className="purchase-tabs"
          role="group"
          aria-label="Status pembelian"
        >
          {(["all", "DRAFT", "RECEIVED"] as const).map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={status === item}
              className={status === item ? "selected" : ""}
              onClick={() => {
                setStatus(item);
                setPage(1);
              }}
            >
              {item === "all" ? "Semua pembelian" : statusLabels[item]}
              {loaded && (
                <span>{item === "all" ? purchases.length : count(item)}</span>
              )}
            </button>
          ))}
        </div>

        {query.isPending && <LoadingScreen />}
        {query.isError && (
          <ErrorState
            title="Pembelian belum dapat dimuat"
            description="Silakan periksa koneksi dan coba kembali."
            onRetry={() => void query.refetch()}
            isRetrying={query.isFetching}
          />
        )}

        {loaded && rows.length > 0 && (
          <div
            className="purchase-table-wrap"
            role="region"
            aria-label="Tabel pesanan pembelian"
            tabIndex={0}
          >
            <table className="purchase-table">
              <thead>
                <tr>
                  <th>NO. PESANAN &amp; FAKTUR</th>
                  <th>SUPPLIER</th>
                  <th>TANGGAL &amp; PENCATAT</th>
                  <th>PENERIMAAN</th>
                  <th className="purchase-amount">TOTAL PEMBELIAN</th>
                  <th>STATUS</th>
                  <th>DETAIL</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <button
                        type="button"
                        className="purchase-order-link"
                        aria-label={`Lihat detail pesanan ${item.purchase_number}`}
                        onClick={() => openDetail(item.id)}
                      >
                        {item.purchase_number}
                      </button>
                      <small>Faktur: {item.supplier_invoice_number || "—"}</small>
                    </td>
                    <td>
                      <strong>{item.supplier?.name ?? "—"}</strong>
                    </td>
                    <td>
                      <strong>{dateLabel(item.purchase_date)}</strong>
                      <small>Dicatat: {item.created_by?.name ?? "—"}</small>
                    </td>
                    <td>
                      <strong>
                        {item.received_at ? dateLabel(item.received_at) : "—"}
                      </strong>
                      <small>
                        {item.received_at ? "Barang diterima" : "Belum diterima"}
                      </small>
                    </td>
                    <td className="purchase-amount">
                      <strong>{money(item.grand_total)}</strong>
                    </td>
                    <td>
                      <span
                        className={`purchase-status status-${statusTone[item.status]}`}
                      >
                        <i />
                        {statusLabels[item.status]}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="purchase-row-action"
                        aria-label={`Lihat detail pesanan ${item.purchase_number}`}
                        onClick={() => openDetail(item.id)}
                      >
                        <Eye size={13} />
                        Lihat detail
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {loaded && rows.length === 0 && (
          <div className="purchase-empty">
            <Search size={26} />
            <h3>Pembelian tidak ditemukan</h3>
            <p>Coba kata kunci atau filter lain.</p>
            <button
              className="purchase-button secondary"
              onClick={() => {
                setSearch("");
                setStatus("all");
                setSupplier("all");
                setDateMode("all");
                setPage(1);
              }}
            >
              Hapus filter
            </button>
          </div>
        )}

        <div className="purchase-pagination">
          <span>
            Menampilkan{" "}
            <strong>
              {filtered.length ? (currentPage - 1) * 6 + 1 : 0}–
              {Math.min(currentPage * 6, filtered.length)}
            </strong>{" "}
            dari <strong>{filtered.length}</strong> pembelian
          </span>
          <div>
            <button
              aria-label="Halaman sebelumnya"
              disabled={currentPage === 1}
              onClick={() => setPage(currentPage - 1)}
            >
              <ChevronLeft size={15} />
            </button>
            <span>
              Halaman <strong>{currentPage}</strong> dari {pageCount}
            </span>
            <button
              aria-label="Halaman berikutnya"
              disabled={currentPage === pageCount}
              onClick={() => setPage(currentPage + 1)}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>
      </section>

      <dialog
        ref={detail}
        className="purchase-dialog"
        aria-labelledby="purchase-detail-title"
        onClose={() => setSelectedId(null)}
      >
        {selectedId !== null && (
          <>
            <header>
              <div>
                <p>DETAIL PEMBELIAN &amp; FAKTUR SUPPLIER</p>
                <h2 id="purchase-detail-title">
                  {selected.data
                    ? `${selected.data.purchase_number} · ${selected.data.supplier_invoice_number || "Tanpa faktur"}`
                    : "Memuat detail…"}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Tutup detail"
                onClick={() => detail.current?.close()}
              >
                <X size={18} />
              </button>
            </header>

            {selected.isPending && <LoadingScreen />}
            {selected.isError && (
              <ErrorState
                title="Detail pembelian belum dapat dimuat"
                onRetry={() => void selected.refetch()}
                isRetrying={selected.isFetching}
              />
            )}
            {selected.data && (
              <>
                <div className="purchase-detail-meta">
                  <div>
                    <strong>{selected.data.supplier?.name ?? "—"}</strong>
                    <small>
                      Tanggal: {dateLabel(selected.data.purchase_date)} · Dicatat
                      oleh: {selected.data.created_by?.name ?? "—"}
                    </small>
                  </div>
                  <span
                    className={`purchase-status status-${statusTone[selected.data.status]}`}
                  >
                    <FileCheck2 size={13} />
                    {statusLabels[selected.data.status]}
                  </span>
                </div>

                <div className="purchase-detail-list">
                  {selected.data.items.map((line) => {
                    const product = products.find(
                      (item) => item.id === line.product?.id,
                    );
                    const unit = line.product_unit?.unit?.code ?? "unit";
                    return (
                      <div className="purchase-detail-line" key={line.id}>
                        <Package size={17} />
                        <span>
                          <strong>{line.product?.name ?? "—"}</strong>
                          <small>
                            {quantity(line.qty_ordered)} {unit} ×{" "}
                            {money(line.purchase_price)} · diterima{" "}
                            {quantity(line.qty_received)} {unit}
                            {product
                              ? ` · Stok gudang saat ini: ${product.stock}/${maxStockText(productMaxStock(product))} ${product.unit || "PCS"}`
                              : ""}
                          </small>
                        </span>
                        <b>{money(line.line_total)}</b>
                      </div>
                    );
                  })}
                </div>

                {selected.data.notes && (
                  <p className="purchase-detail-note">
                    <strong>Catatan Kasir / Surat Jalan:</strong>{" "}
                    {selected.data.notes}
                  </p>
                )}

                <footer>
                  <span>
                    Total nilai pembelian
                    <strong>{money(selected.data.grand_total)}</strong>
                  </span>
                  <div className="purchases-actions">
                    <button
                      type="button"
                      className="purchase-button secondary"
                      onClick={() => window.print()}
                    >
                      <Printer size={14} />
                      Cetak bukti PO
                    </button>
                    <button
                      type="button"
                      className="purchase-button primary"
                      onClick={() => detail.current?.close()}
                    >
                      Tutup detail
                    </button>
                  </div>
                </footer>
              </>
            )}
          </>
        )}
      </dialog>
    </div>
  );
}
