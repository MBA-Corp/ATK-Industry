import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { useToast } from "~/components/toast-provider";
import { apiAllPages, apiFetch, apiJson } from "~/lib/api";
import {
  errorText,
  rupiah,
  send,
  useOpsProducts,
  useOpsSuppliers,
  useRefreshCatalog,
  type ProductSupplier,
} from "./ops-shared";
import "./history.css";
import "./sync-queue.css";
import "./ops.css";

type Purchase = {
  id: number;
  purchase_number: string;
  supplier: { id: number; name: string } | null;
  supplier_invoice_number: string | null;
  purchase_date: string;
  status: "DRAFT" | "RECEIVED";
  subtotal: number;
  operational_cost: number;
  grand_total: number;
  notes: string | null;
  received_at: string | null;
  items?: {
    id: number;
    product: { name: string; sku: string } | null;
    product_unit: { unit: { code: string } | null } | null;
    qty_ordered: string;
    qty_received: string;
    purchase_price: number;
    line_total: number;
  }[];
};
type Invoice = { original_name: string; size_bytes: number } | null;
type Line = { key: number; link: string; unit: string; qty: string; price: string };

const today = () => new Date().toLocaleDateString("sv-SE");
const dateLabel = (value: string) =>
  new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
const qty = (value: string) =>
  Number(value).toLocaleString("id-ID", { maximumFractionDigits: 6 });

export function Purchasing() {
  const [tab, setTab] = useState<"list" | "new">("list");
  const [openId, setOpenId] = useState<number | null>(null);

  return (
    <div className="cash-content hist">
      <header className="cash-title">
        <div>
          <p className="cash-eyebrow">PENGADAAN</p>
          <h1>Pembelian</h1>
          <p>
            Catat pesanan ke supplier, terima barang sesuai jumlah yang benar-benar
            datang, dan simpan faktur supplier.
          </p>
        </div>
      </header>
      <nav className="hist-views" aria-label="Tampilan pembelian">
        {(
          [
            ["list", "Daftar pembelian"],
            ["new", "Buat pesanan"],
          ] as const
        ).map(([value, label]) => (
          <a
            key={value}
            href={`#${value}`}
            aria-current={tab === value && openId === null ? "page" : undefined}
            onClick={(event) => {
              event.preventDefault();
              setTab(value);
              setOpenId(null);
            }}
          >
            {label}
          </a>
        ))}
      </nav>
      {openId !== null ? (
        <PurchaseDetail id={openId} onBack={() => setOpenId(null)} />
      ) : tab === "new" ? (
        <NewPurchase
          onCreated={(id) => {
            setTab("list");
            setOpenId(id);
          }}
        />
      ) : (
        <PurchaseList onOpen={setOpenId} />
      )}
    </div>
  );
}

function PurchaseList({ onOpen }: { onOpen: (id: number) => void }) {
  const [status, setStatus] = useState<"DRAFT" | "RECEIVED" | "">("DRAFT");
  const query = useQuery({
    queryKey: ["ops", "purchases", status],
    queryFn: () =>
      apiAllPages<Purchase>(
        `/api/v1/purchases${status ? `?status=${status}` : ""}`,
      ),
  });
  const rows = query.data ?? [];

  return (
    <section className="cash-panel hist-table-panel">
      <div className="hist-toolbar">
        <label className="ops-field">
          Status
          <select
            value={status}
            onChange={(event) =>
              setStatus(event.target.value as typeof status)
            }
          >
            <option value="DRAFT">Menunggu penerimaan</option>
            <option value="RECEIVED">Sudah diterima</option>
            <option value="">Semua</option>
          </select>
        </label>
      </div>
      {query.isPending ? (
        <p className="cash-catalog-state" role="status">
          Memuat pembelian…
        </p>
      ) : query.isError ? (
        <div className="hist-error-panel" role="alert">
          <p>{errorText(query.error)}</p>
          <button
            type="button"
            className="cash-retry-btn"
            onClick={() => query.refetch()}
          >
            Coba lagi
          </button>
        </div>
      ) : !rows.length ? (
        <div className="hist-empty">
          <span className="cash-empty-icon">
            <ShoppingBag size={24} />
          </span>
          <h2>Belum ada pembelian</h2>
          <p>Pesanan pembelian baru akan muncul di sini.</p>
        </div>
      ) : (
        <div className="hist-scroll">
          <table>
            <thead>
              <tr>
                {["Nomor", "Supplier", "Tanggal", "Status", "Total"].map(
                  (head) => (
                    <th key={head}>{head}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <button
                      type="button"
                      className="hist-open"
                      onClick={() => onOpen(row.id)}
                    >
                      {row.purchase_number}
                      <ChevronRight size={14} />
                    </button>
                  </td>
                  <td>{row.supplier?.name ?? "—"}</td>
                  <td>{dateLabel(row.purchase_date)}</td>
                  <td>
                    <span
                      className={
                        row.status === "RECEIVED"
                          ? "hist-status hist-done"
                          : "hist-status"
                      }
                    >
                      <i aria-hidden="true" />
                      {row.status === "RECEIVED" ? "Diterima" : "Menunggu"}
                    </span>
                  </td>
                  <td className="hist-amount">{rupiah.format(row.grand_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function NewPurchase({ onCreated }: { onCreated: (id: number) => void }) {
  const suppliers = useOpsSuppliers();
  const products = useOpsProducts();
  const notify = useToast();
  const [supplierId, setSupplierId] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  // shortcut: satu request relasi supplier per produk; ganti dengan filter supplier_id di API bila katalog sudah ratusan SKU.
  const links = useQuery({
    queryKey: ["ops", "supplier-links", products.data?.length],
    enabled: products.isSuccess,
    queryFn: async () =>
      (
        await Promise.all(
          (products.data ?? []).map(
            async (product) =>
              (
                await apiJson<{ data: ProductSupplier[] }>(
                  `/api/v1/products/${product.id}/suppliers`,
                )
              ).data,
          ),
        )
      ).flat(),
  });
  const available = (links.data ?? []).filter(
    (link) =>
      link.is_active && String(link.supplier.id) === supplierId,
  );
  const productOf = (link?: ProductSupplier) =>
    products.data?.find((product) => product.id === link?.product_id);
  const linkOf = (line: Line) =>
    available.find((link) => String(link.id) === line.link);
  const total = lines.reduce(
    (sum, line) => sum + Number(line.qty || 0) * Number(line.price || 0),
    0,
  );

  function update(key: number, patch: Partial<Line>) {
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
  }

  function choose(key: number, linkId: string) {
    const link = available.find((item) => String(item.id) === linkId);
    const unit = productOf(link)?.units.find((item) => item.is_base && item.is_active);
    update(key, {
      link: linkId,
      unit: unit ? String(unit.id) : "",
      price: link ? String(link.last_purchase_price) : "",
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    try {
      const { data: purchase } = await send<{ data: Purchase }>(
        "/api/v1/purchases",
        "POST",
        {
          supplier_id: Number(supplierId),
          supplier_invoice_number:
            String(data.get("invoice") ?? "").trim() || null,
          purchase_date: String(data.get("date")),
          operational_cost: Number(data.get("freight") || 0),
          notes: String(data.get("notes") ?? "").trim() || null,
          items: lines.map((line) => ({
            product_supplier_id: Number(line.link),
            product_unit_id: Number(line.unit),
            qty_ordered: line.qty,
            purchase_price: Number(line.price),
          })),
        },
      );
      notify(`Pesanan ${purchase.purchase_number} dibuat.`);
      onCreated(purchase.id);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="cash-panel hist-table-panel">
      <form className="ops-form" onSubmit={submit}>
        {error && (
          <p className="ops-error" role="alert">
            {error}
          </p>
        )}
        <div className="ops-grid">
          <label className="ops-field">
            Supplier
            <select
              required
              value={supplierId}
              onChange={(event) => {
                setSupplierId(event.target.value);
                setLines([]);
              }}
            >
              <option value="">Pilih supplier</option>
              {suppliers.data
                ?.filter((item) => item.is_active)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
            </select>
          </label>
          <label className="ops-field">
            Tanggal pembelian
            <input name="date" type="date" required defaultValue={today()} />
          </label>
          <label className="ops-field">
            No. faktur supplier
            <input name="invoice" maxLength={255} placeholder="Opsional" />
          </label>
          <label className="ops-field">
            Biaya angkut (Rp)
            <input name="freight" type="number" min={0} step={1} defaultValue={0} />
          </label>
        </div>

        <div className="ops-lines">
          {lines.map((line) => {
            const product = productOf(linkOf(line));
            return (
              <div className="ops-line" key={line.key}>
                <label className="ops-field">
                  Produk
                  <select
                    required
                    value={line.link}
                    onChange={(event) => choose(line.key, event.target.value)}
                  >
                    <option value="">Pilih produk</option>
                    {available.map((link) => (
                      <option key={link.id} value={link.id}>
                        {productOf(link)?.name ?? `Produk #${link.product_id}`}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="ops-field">
                  Jumlah
                  <span style={{ display: "flex", gap: 6 }}>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      required
                      value={line.qty}
                      onChange={(event) =>
                        update(line.key, { qty: event.target.value })
                      }
                    />
                    <select
                      aria-label="Satuan"
                      required
                      value={line.unit}
                      onChange={(event) =>
                        update(line.key, { unit: event.target.value })
                      }
                    >
                      {product?.units
                        .filter((unit) => unit.is_active)
                        .map((unit) => (
                          <option key={unit.id} value={unit.id}>
                            {unit.unit_code}
                          </option>
                        ))}
                    </select>
                  </span>
                </label>
                <label className="ops-field">
                  Harga beli / satuan
                  <input
                    type="number"
                    min={0}
                    step={1}
                    required
                    value={line.price}
                    onChange={(event) =>
                      update(line.key, { price: event.target.value })
                    }
                  />
                </label>
                <button
                  type="button"
                  className="ops-button"
                  aria-label="Hapus baris"
                  onClick={() =>
                    setLines((current) =>
                      current.filter((item) => item.key !== line.key),
                    )
                  }
                >
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })}
          <div>
            <button
              type="button"
              className="ops-button"
              disabled={!supplierId || links.isPending}
              onClick={() =>
                setLines((current) => [
                  ...current,
                  { key: Date.now(), link: "", unit: "", qty: "", price: "" },
                ])
              }
            >
              <Plus size={14} />
              Tambah barang
            </button>
            {supplierId && links.isSuccess && !available.length && (
              <p className="ops-note">
                Supplier ini belum terhubung ke produk mana pun. Hubungkan dulu
                lewat menu Produk &amp; supplier.
              </p>
            )}
          </div>
        </div>

        <label className="ops-field">
          Catatan
          <textarea name="notes" rows={2} maxLength={2000} />
        </label>

        <div className="ops-actions">
          <span className="ops-note">Subtotal barang: {rupiah.format(total)}</span>
          <button
            type="submit"
            className="ops-button primary"
            disabled={!lines.length || saving}
          >
            {saving ? "Menyimpan…" : "Simpan pesanan"}
          </button>
        </div>
      </form>
    </section>
  );
}

function PurchaseDetail({ id, onBack }: { id: number; onBack: () => void }) {
  const notify = useToast();
  const refresh = useRefreshCatalog();
  const detail = useQuery({
    queryKey: ["ops", "purchase", id],
    queryFn: async () =>
      (await apiJson<{ data: Purchase }>(`/api/v1/purchases/${id}`)).data,
  });
  const invoice = useQuery({
    queryKey: ["ops", "purchase-invoice", id],
    queryFn: async () =>
      (await apiJson<{ data: Invoice }>(`/api/v1/purchases/${id}/invoice`)).data,
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  // Nilai awal input datetime-local dalam waktu lokal browser.
  const [nowLocal] = useState(() =>
    new Date(Date.now() - new Date().getTimezoneOffset() * 60_000)
      .toISOString()
      .slice(0, 16),
  );
  const purchase = detail.data;

  async function receive(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!purchase?.items) return;
    const data = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    try {
      await send(`/api/v1/purchases/${id}/receive`, "POST", {
        received_at: new Date(String(data.get("received_at"))).toISOString(),
        notes: String(data.get("notes") ?? "").trim() || null,
        items: purchase.items.map((item) => ({
          purchase_item_id: item.id,
          qty_received: String(data.get(`qty-${item.id}`) || "0"),
        })),
      });
      await Promise.all([refresh(), detail.refetch()]);
      notify(`Barang ${purchase.purchase_number} diterima, stok bertambah.`);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setSaving(false);
    }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setSaving(true);
    setError("");
    try {
      await send(`/api/v1/purchases/${id}/invoice`, "POST", new FormData(form));
      await invoice.refetch();
      form.reset();
      notify("Faktur supplier tersimpan.");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setSaving(false);
    }
  }

  async function download() {
    const response = await apiFetch(`/api/v1/purchases/${id}/invoice/download`);
    if (!response.ok) return setError("Faktur gagal diunduh.");
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = invoice.data?.original_name ?? "faktur";
    link.click();
    URL.revokeObjectURL(url);
  }

  if (detail.isPending)
    return (
      <p className="cash-catalog-state" role="status">
        Memuat detail pembelian…
      </p>
    );
  if (!purchase)
    return (
      <div className="hist-error-panel" role="alert">
        <p>{errorText(detail.error)}</p>
        <button type="button" className="cash-retry-btn" onClick={onBack}>
          Kembali
        </button>
      </div>
    );

  const draft = purchase.status === "DRAFT";

  return (
    <section className="cash-panel hist-table-panel">
      <div className="ops-panel-title">
        <h2>
          {purchase.purchase_number} · {purchase.supplier?.name}
        </h2>
        <button type="button" className="ops-link" onClick={onBack}>
          Kembali ke daftar
        </button>
      </div>
      <form className="ops-form" onSubmit={receive}>
        {error && (
          <p className="ops-error" role="alert">
            {error}
          </p>
        )}
        <p className="ops-note">
          Tanggal {dateLabel(purchase.purchase_date)} · Faktur{" "}
          {purchase.supplier_invoice_number || "—"} · Biaya angkut{" "}
          {rupiah.format(purchase.operational_cost)} ·{" "}
          {draft
            ? "Menunggu penerimaan barang"
            : `Diterima ${dateLabel(purchase.received_at ?? purchase.purchase_date)}`}
        </p>
        <div className="hist-scroll">
          <table>
            <thead>
              <tr>
                {["Produk", "Dipesan", "Harga", draft ? "Jumlah diterima" : "Diterima"].map(
                  (head) => (
                    <th key={head}>{head}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {purchase.items?.map((item) => {
                const unit = item.product_unit?.unit?.code ?? "";
                return (
                  <tr key={item.id}>
                    <td>
                      {item.product?.name}
                      <br />
                      <small>{item.product?.sku}</small>
                    </td>
                    <td>
                      {qty(item.qty_ordered)} {unit}
                    </td>
                    <td>{rupiah.format(item.purchase_price)}</td>
                    <td>
                      {draft ? (
                        <input
                          name={`qty-${item.id}`}
                          aria-label={`Jumlah ${item.product?.name} diterima`}
                          type="number"
                          min={0}
                          step="any"
                          required
                          defaultValue={Number(item.qty_ordered)}
                          style={{ width: 110 }}
                        />
                      ) : (
                        `${qty(item.qty_received)} ${unit}`
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {draft && (
          <>
            <div className="ops-grid">
              <label className="ops-field">
                Waktu diterima
                <input
                  name="received_at"
                  type="datetime-local"
                  required
                  defaultValue={nowLocal}
                />
              </label>
              <label className="ops-field">
                Catatan penerimaan
                <input name="notes" maxLength={2000} placeholder="Opsional" />
              </label>
            </div>
            <p className="ops-note">
              Isi jumlah yang benar-benar datang. Jika berbeda dari pesanan atau
              faktur, stok mengikuti jumlah yang diterima.
            </p>
            <div className="ops-actions">
              <button type="submit" className="ops-button primary" disabled={saving}>
                {saving ? "Menyimpan…" : "Terima barang"}
              </button>
            </div>
          </>
        )}
      </form>
      <form className="ops-form" onSubmit={upload}>
        <h2 style={{ fontSize: 14, fontWeight: 540 }}>Faktur supplier</h2>
        {invoice.data ? (
          <p className="ops-note">
            Tersimpan: {invoice.data.original_name} (
            {Math.ceil(invoice.data.size_bytes / 1024)} KB) ·{" "}
            <button type="button" className="ops-link" onClick={download}>
              Unduh
            </button>
          </p>
        ) : (
          <p className="ops-note">Belum ada faktur.</p>
        )}
        <div className="ops-actions" style={{ justifyContent: "flex-start" }}>
          <input
            name="invoice"
            type="file"
            accept=".pdf,.jpg,.jpeg,.png"
            required
            aria-label="Berkas faktur"
          />
          <button type="submit" className="ops-button" disabled={saving}>
            {invoice.data ? "Ganti faktur" : "Unggah faktur"}
          </button>
        </div>
        <small className="ops-note">PDF, JPG, atau PNG, maksimal 5 MB.</small>
      </form>
    </section>
  );
}
