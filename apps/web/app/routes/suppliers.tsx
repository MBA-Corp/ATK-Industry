import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Search,
  UserCheck,
  UserX,
  X,
} from "lucide-react";
import { ErrorState } from "~/components/error-state";
import { LoadingScreen } from "~/components/loading-screen";
import { apiAllPages } from "~/lib/api";
import "~/features/suppliers/supplier.css";

type Supplier = {
  id: number;
  code: string;
  name: string;
  address: string | null;
  city: string | null;
  phone: string | null;
  is_active: boolean;
};

export function meta() {
  return [
    { title: "Supplier | ATK Industry" },
    {
      name: "description",
      content: "Direktori supplier dan kontak pemasok toko.",
    },
  ];
}

export default function Suppliers() {
  const query = useQuery({
    queryKey: ["suppliers"],
    queryFn: () => apiAllPages<Supplier>("/api/v1/suppliers"),
  });
  const suppliers = query.data ?? [];
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Supplier | null>(null);
  const detail = useRef<HTMLDialogElement>(null);
  const term = search.trim().toLocaleLowerCase("id-ID");
  const filtered = suppliers.filter(
    (item) =>
      (status === "all" ||
        (status === "active" ? item.is_active : !item.is_active)) &&
      `${item.code} ${item.name} ${item.city ?? ""} ${item.phone ?? ""}`
        .toLocaleLowerCase("id-ID")
        .includes(term),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / 6));
  const currentPage = Math.min(page, pages);
  const rows = filtered.slice((currentPage - 1) * 6, currentPage * 6);
  const activeCount = suppliers.filter((item) => item.is_active).length;
  const loaded = query.isSuccess;

  return (
    <div className="suppliers-page">
      <section className="suppliers-heading">
        <div>
          <p className="suppliers-eyebrow">MITRA PEMASOK</p>
          <h1>Supplier</h1>
          <p>Pantau direktori pemasok barang beserta kontak dan lokasinya.</p>
        </div>
      </section>
      <section className="supplier-summary" aria-label="Ringkasan supplier">
        {[
          {
            label: "Total supplier",
            value: suppliers.length,
            caption: "Mitra pemasok terdaftar",
            icon: Building2,
            tone: "blue",
          },
          {
            label: "Supplier aktif",
            value: activeCount,
            caption: "Siap menerima pesanan",
            icon: UserCheck,
            tone: "green",
          },
          {
            label: "Kota pemasok",
            value: new Set(
              suppliers
                .map((item) => item.city?.toLocaleLowerCase("id-ID"))
                .filter(Boolean),
            ).size,
            caption: "Cakupan wilayah distribusi",
            icon: MapPin,
            tone: "violet",
          },
          {
            label: "Supplier nonaktif",
            value: suppliers.length - activeCount,
            caption: "Tidak dipakai untuk pembelian",
            icon: UserX,
            tone: "amber",
          },
        ].map(({ label, value, caption, icon: Icon, tone }) => (
          <article key={label}>
            <span className={`supplier-stat-icon ${tone}`}>
              <Icon size={20} />
            </span>
            <div>
              <span>{label}</span>
              <strong>{loaded ? value : "—"}</strong>
              <small>{caption}</small>
            </div>
          </article>
        ))}
      </section>
      <section className="supplier-panel" aria-labelledby="supplier-list-title">
        <div className="supplier-panel-heading">
          <div>
            <h2 id="supplier-list-title">Daftar supplier</h2>
            <p>Pilih nama supplier untuk melihat alamat lengkap.</p>
          </div>
          <span className="supplier-count" role="status">
            {loaded && `${filtered.length} supplier`}
          </span>
        </div>
        <div className="supplier-toolbar">
          <label className="supplier-search workspace-search">
            <Search size={17} />
            <input
              type="search"
              aria-label="Cari supplier"
              placeholder="Cari kode, nama, kota, atau telepon…"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </label>
        </div>
        <div
          className="supplier-tabs"
          role="group"
          aria-label="Status supplier"
        >
          {[
            { value: "all", label: "Semua supplier", count: suppliers.length },
            { value: "active", label: "Aktif", count: activeCount },
            {
              value: "inactive",
              label: "Nonaktif",
              count: suppliers.length - activeCount,
            },
          ].map((item) => (
            <button
              key={item.value}
              type="button"
              aria-pressed={status === item.value}
              className={status === item.value ? "selected" : ""}
              onClick={() => {
                setStatus(item.value);
                setPage(1);
              }}
            >
              {item.label}
              {loaded && <span>{item.count}</span>}
            </button>
          ))}
        </div>
        {query.isPending && <LoadingScreen />}
        {query.isError && (
          <ErrorState
            title="Supplier belum dapat dimuat"
            description="Silakan periksa koneksi dan coba kembali."
            onRetry={() => void query.refetch()}
            isRetrying={query.isFetching}
          />
        )}
        {loaded && rows.length > 0 && (
          <div
            className="supplier-table-wrap"
            role="region"
            aria-label="Tabel direktori supplier"
            tabIndex={0}
          >
            <table className="supplier-table">
              <thead>
                <tr>
                  <th scope="col">SUPPLIER</th>
                  <th scope="col">TELEPON</th>
                  <th scope="col">KOTA</th>
                  <th scope="col">STATUS</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <button
                        type="button"
                        className="supplier-name"
                        aria-label={`Detail ${item.name}`}
                        onClick={() => {
                          setSelected(item);
                          detail.current?.showModal();
                        }}
                      >
                        <span>
                          <strong>{item.name}</strong>
                          <small>{item.code}</small>
                        </span>
                      </button>
                    </td>
                    <td>{item.phone || "—"}</td>
                    <td>{item.city || "—"}</td>
                    <td>
                      <span
                        className={`supplier-status ${item.is_active ? "active" : "inactive"}`}
                      >
                        <i />
                        {item.is_active ? "Aktif" : "Nonaktif"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {loaded && !rows.length && (
          <div className="supplier-empty">
            <Search size={28} />
            <h3>Supplier tidak ditemukan</h3>
            <p>Coba kata kunci lain atau atur ulang filter.</p>
            <button
              className="supplier-button secondary"
              onClick={() => {
                setSearch("");
                setStatus("all");
                setPage(1);
              }}
            >
              Reset filter
            </button>
          </div>
        )}
        <footer className="supplier-pagination">
          <span>
            Menampilkan{" "}
            <strong>
              {filtered.length ? (currentPage - 1) * 6 + 1 : 0}–
              {Math.min(currentPage * 6, filtered.length)}
            </strong>{" "}
            dari <strong>{filtered.length}</strong> supplier
          </span>
          <div>
            <button
              aria-label="Halaman sebelumnya"
              disabled={currentPage === 1}
              onClick={() => setPage(currentPage - 1)}
            >
              <ChevronLeft size={16} />
            </button>
            <span>
              Halaman <strong>{currentPage}</strong> dari {pages}
            </span>
            <button
              aria-label="Halaman berikutnya"
              disabled={currentPage === pages}
              onClick={() => setPage(currentPage + 1)}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </footer>
      </section>
      <dialog
        ref={detail}
        className="supplier-dialog"
        aria-labelledby="supplier-detail-title"
      >
        {selected && (
          <>
            <header>
              <div>
                <p>{selected.code}</p>
                <h2 id="supplier-detail-title">{selected.name}</h2>
              </div>
              <button
                type="button"
                aria-label="Tutup detail"
                onClick={() => detail.current?.close()}
              >
                <X size={20} />
              </button>
            </header>
            <span
              className={`supplier-status ${selected.is_active ? "active" : "inactive"}`}
            >
              <i />
              {selected.is_active ? "Aktif" : "Nonaktif"}
            </span>
            <dl className="supplier-details">
              {[
                [
                  "Telepon",
                  selected.phone,
                  selected.phone &&
                    `tel:${selected.phone.replace(/[^+\d]/g, "")}`,
                ],
                ["Kota", selected.city],
                ["Alamat", selected.address],
              ].map(([label, value, href]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    {href && value ? <a href={href}>{value}</a> : value || "—"}
                  </dd>
                </div>
              ))}
            </dl>
            <footer>
              <button
                type="button"
                className="supplier-button secondary"
                onClick={() => detail.current?.close()}
              >
                Tutup
              </button>
            </footer>
          </>
        )}
      </dialog>
    </div>
  );
}
