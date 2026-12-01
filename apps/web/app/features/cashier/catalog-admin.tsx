import { useState, type FormEvent } from "react";
import { ChevronRight, Package, Plus, Search, Trash2 } from "lucide-react";
import { useSearchParams } from "react-router";
import { useToast } from "~/components/toast-provider";
import {
  baseUnit,
  errorText,
  rupiah,
  send,
  useCategories,
  useOpsProducts,
  useOpsSuppliers,
  useProductSuppliers,
  useRefreshCatalog,
  useUnits,
  type Product,
  type Supplier,
} from "./ops-shared";
import "./history.css";
import "./sync-queue.css";
import "./ops.css";

type Tab = "products" | "suppliers" | "master";

export function CatalogAdmin() {
  const [tab, setTab] = useState<Tab>("products");
  return (
    <div className="cash-content hist">
      <header className="cash-title">
        <div>
          <p className="cash-eyebrow">MASTER DATA</p>
          <h1>Produk &amp; supplier</h1>
          <p>
            Kelola produk, satuan, harga jual, barcode, supplier, dan relasi
            produk dengan supplier. Mengubah master produk tidak mengubah stok.
          </p>
        </div>
      </header>
      <nav className="hist-views" aria-label="Tampilan master data">
        {(
          [
            ["products", "Produk"],
            ["suppliers", "Supplier"],
            ["master", "Kategori & satuan"],
          ] as const
        ).map(([value, label]) => (
          <a
            key={value}
            href={`#${value}`}
            aria-current={tab === value ? "page" : undefined}
            onClick={(event) => {
              event.preventDefault();
              setTab(value);
            }}
          >
            {label}
          </a>
        ))}
      </nav>
      {tab === "products" ? (
        <ProductsTab />
      ) : tab === "suppliers" ? (
        <SuppliersTab />
      ) : (
        <MasterTab />
      )}
    </div>
  );
}

/* ------------------------------- Produk ------------------------------- */

function ProductsTab() {
  const products = useOpsProducts();
  const [params, setParams] = useSearchParams();
  const [term, setTerm] = useState("");
  // ?barcode= datang dari POS saat barcode belum terdaftar: langsung buka draft produk baru (PRD 7.7).
  const [scanned, setScanned] = useState(() => params.get("barcode") ?? "");
  const [editing, setEditing] = useState<Product | "new" | null>(() =>
    params.get("barcode") ? "new" : null,
  );
  function scan(code: string) {
    const match = (products.data ?? []).find(
      (item) =>
        item.sku === code || item.barcodes.some((b) => b.barcode === code),
    );
    setScanned(match ? "" : code);
    setEditing(match ?? "new");
    setTerm("");
  }
  const needle = term.trim().toLocaleLowerCase("id-ID");
  const rows = (products.data ?? [])
    .filter((item) =>
      [item.name, item.sku, ...item.barcodes.map((b) => b.barcode)].some((v) =>
        v.toLocaleLowerCase("id-ID").includes(needle),
      ),
    )
    .sort((a, b) => a.name.localeCompare(b.name, "id-ID"));

  if (editing !== null)
    return (
      <ProductForm
        product={editing === "new" ? null : editing}
        scannedCode={editing === "new" ? scanned : ""}
        onDone={() => {
          setEditing(null);
          setScanned("");
          if (params.has("barcode")) {
            params.delete("barcode");
            setParams(params, { replace: true });
          }
        }}
      />
    );

  return (
    <section className="cash-panel hist-table-panel">
      <div className="hist-toolbar">
        <label className="cash-search workspace-search">
          <Search size={16} />
          <input
            placeholder="Cari, atau scan barcode lalu Enter"
            aria-label="Cari produk"
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            onKeyDown={(event) => {
              const code = term.trim();
              if (event.key === "Enter" && code && !/s/.test(code)) {
                event.preventDefault();
                scan(code);
              }
            }}
          />
        </label>
        <button
          type="button"
          className="ops-button primary"
          onClick={() => setEditing("new")}
        >
          <Plus size={14} />
          Tambah produk
        </button>
      </div>
      {products.isPending ? (
        <p className="cash-catalog-state" role="status">
          Memuat produk…
        </p>
      ) : products.isError ? (
        <div className="hist-error-panel" role="alert">
          <p>{errorText(products.error)}</p>
        </div>
      ) : !rows.length ? (
        <div className="hist-empty">
          <span className="cash-empty-icon">
            <Package size={24} />
          </span>
          <h2>Produk tidak ditemukan</h2>
        </div>
      ) : (
        <div className="hist-scroll">
          <table>
            <thead>
              <tr>
                {["Produk", "Kategori", "Satuan", "Status", "Harga jual"].map(
                  (head) => (
                    <th key={head}>{head}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => {
                const base = baseUnit(item);
                const unpriced = !base || base.selling_price <= 0;
                return (
                  <tr key={item.id}>
                    <td>
                      <button
                        type="button"
                        className="hist-open"
                        onClick={() => setEditing(item)}
                      >
                        {item.name}
                        <ChevronRight size={14} />
                      </button>
                      <small>{item.sku}</small>
                    </td>
                    <td>{item.category?.name ?? "—"}</td>
                    <td>
                      {item.units
                        .filter((unit) => unit.is_active)
                        .map((unit) => unit.unit_code)
                        .join(", ")}
                    </td>
                    <td>
                      {!item.is_active ? (
                        <span className="ops-pill off">Nonaktif</span>
                      ) : unpriced ? (
                        <span className="ops-pill warn">Perlu harga</span>
                      ) : (
                        <span className="ops-pill">Aktif</span>
                      )}
                    </td>
                    <td className="hist-amount">
                      {base ? rupiah.format(base.selling_price) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

type UnitRow = {
  key: string;
  id?: number;
  unit_id: string;
  conversion_to_base: string;
  selling_price: string;
  is_base: boolean;
  is_active: boolean;
};
type BarcodeRow = {
  key: string;
  id?: number;
  barcode: string;
  product_unit_id: number | null;
};

function ProductForm({
  product,
  scannedCode = "",
  onDone,
}: {
  product: Product | null;
  scannedCode?: string;
  onDone: () => void;
}) {
  const categories = useCategories();
  const units = useUnits();
  const refresh = useRefreshCatalog();
  const notify = useToast();
  const [unitRows, setUnitRows] = useState<UnitRow[]>(() =>
    product
      ? product.units.map((unit) => ({
          key: `u${unit.id}`,
          id: unit.id,
          unit_id: String(unit.unit_id),
          conversion_to_base: String(unit.conversion_to_base),
          selling_price: String(unit.selling_price),
          is_base: unit.is_base,
          is_active: unit.is_active,
        }))
      : [
          {
            key: "new-base",
            unit_id: "",
            conversion_to_base: "1",
            selling_price: "",
            is_base: true,
            is_active: true,
          },
        ],
  );
  const [barcodes, setBarcodes] = useState<BarcodeRow[]>(() =>
    product
      ? product.barcodes.map((item) => ({
          key: `b${item.id}`,
          id: item.id,
          barcode: item.barcode,
          product_unit_id: item.product_unit_id,
        }))
      : scannedCode
        ? [{ key: "scanned", barcode: scannedCode, product_unit_id: null }]
        : [],
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const setUnit = (key: string, patch: Partial<UnitRow>) =>
    setUnitRows((rows) =>
      rows.map((row) =>
        row.key === key
          ? { ...row, ...patch }
          : patch.is_base
            ? { ...row, is_base: false }
            : row,
      ),
    );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key) ?? "").trim() || null;
    const body = {
      sku: text("sku"),
      name: text("name"),
      category_id: data.get("category_id") ? Number(data.get("category_id")) : null,
      size: text("size"),
      color: text("color"),
      variant_label: text("variant_label"),
      is_active: data.get("is_active") === "on",
      units: unitRows.map((row) => ({
        ...(row.id ? { id: row.id } : {}),
        unit_id: Number(row.unit_id),
        conversion_to_base: Number(row.is_base ? 1 : row.conversion_to_base),
        selling_price: Number(row.selling_price || 0),
        is_base: row.is_base,
        is_active: row.is_active,
      })),
      barcodes: barcodes
        .filter((row) => row.barcode.trim())
        .map((row, index) => ({
          ...(row.id ? { id: row.id } : {}),
          barcode: row.barcode.trim(),
          product_unit_id: row.product_unit_id,
          is_primary: index === 0,
        })),
    };
    setSaving(true);
    setError("");
    try {
      if (product) await send(`/api/v1/products/${product.id}`, "PATCH", body);
      else await send("/api/v1/products", "POST", body);
      await refresh();
      notify(`Produk ${body.name} ${product ? "diperbarui" : "ditambahkan"}.`);
      onDone();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="cash-panel hist-table-panel">
      <div className="ops-panel-title">
        <h2>{product ? `Ubah ${product.name}` : "Tambah produk"}</h2>
        <button type="button" className="ops-link" onClick={onDone}>
          Kembali ke daftar
        </button>
      </div>
      <form className="ops-form" onSubmit={submit}>
        {error && (
          <p className="ops-error" role="alert">
            {error}
          </p>
        )}
        <div className="ops-grid">
          <label className="ops-field">
            SKU / kode item
            <input name="sku" required maxLength={255} defaultValue={product?.sku} />
          </label>
          <label className="ops-field ops-wide">
            Nama produk
            <input name="name" required maxLength={255} defaultValue={product?.name} />
          </label>
          <label className="ops-field">
            Kategori
            <select name="category_id" defaultValue={product?.category?.id ?? ""}>
              <option value="">Tanpa kategori</option>
              {categories.data
                ?.filter((item) => item.is_active || item.id === product?.category?.id)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
            </select>
          </label>
          <label className="ops-field">
            Ukuran
            <input name="size" maxLength={255} defaultValue={product?.size ?? ""} />
          </label>
          <label className="ops-field">
            Warna
            <input name="color" maxLength={255} defaultValue={product?.color ?? ""} />
          </label>
          <label className="ops-field">
            Varian
            <input
              name="variant_label"
              maxLength={255}
              defaultValue={product?.variant_label ?? ""}
            />
          </label>
          <label className="ops-check">
            <input
              name="is_active"
              type="checkbox"
              defaultChecked={product?.is_active ?? true}
            />
            Produk aktif (dapat dijual di kasir)
          </label>
        </div>

        <h2 style={{ fontSize: 14, fontWeight: 540 }}>Satuan &amp; harga jual</h2>
        <div className="ops-lines">
          {unitRows.map((row) => (
            <div className="ops-line" key={row.key}>
              <label className="ops-field">
                Satuan
                <select
                  required
                  value={row.unit_id}
                  disabled={row.id !== undefined}
                  title={row.id ? "Satuan yang sudah tersimpan tidak bisa diganti" : undefined}
                  onChange={(event) => setUnit(row.key, { unit_id: event.target.value })}
                >
                  <option value="">Pilih</option>
                  {units.data?.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.code} · {unit.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ops-field">
                Isi (satuan dasar)
                <input
                  type="number"
                  min={0}
                  step="any"
                  required
                  disabled={row.is_base}
                  value={row.is_base ? "1" : row.conversion_to_base}
                  onChange={(event) =>
                    setUnit(row.key, { conversion_to_base: event.target.value })
                  }
                />
              </label>
              <label className="ops-field">
                Harga jual
                <input
                  type="number"
                  min={0}
                  step={1}
                  required
                  value={row.selling_price}
                  onChange={(event) =>
                    setUnit(row.key, { selling_price: event.target.value })
                  }
                />
                {Number(row.selling_price) <= 0 && (
                  <small>Harga 0 = belum ditetapkan, satuan ini tidak bisa dijual.</small>
                )}
              </label>
              <span style={{ display: "grid", gap: 4 }}>
                <label className="ops-check">
                  <input
                    type="radio"
                    name="base-unit"
                    checked={row.is_base}
                    onChange={() => setUnit(row.key, { is_base: true, is_active: true })}
                  />
                  Dasar
                </label>
                <label className="ops-check">
                  <input
                    type="checkbox"
                    checked={row.is_active}
                    disabled={row.is_base}
                    onChange={(event) =>
                      setUnit(row.key, { is_active: event.target.checked })
                    }
                  />
                  Aktif
                </label>
              </span>
            </div>
          ))}
          <div>
            <button
              type="button"
              className="ops-button"
              onClick={() =>
                setUnitRows((rows) => [
                  ...rows,
                  {
                    key: `n${Date.now()}`,
                    unit_id: "",
                    conversion_to_base: "",
                    selling_price: "",
                    is_base: false,
                    is_active: true,
                  },
                ])
              }
            >
              <Plus size={14} />
              Tambah satuan
            </button>
          </div>
        </div>

        <h2 style={{ fontSize: 14, fontWeight: 540 }}>Barcode</h2>
        <div className="ops-lines">
          {barcodes.map((row, index) => (
            <div className="ops-actions" style={{ justifyContent: "flex-start" }} key={row.key}>
              <label className="ops-field" style={{ flex: 1 }}>
                {index === 0 ? "Barcode utama" : "Barcode tambahan"}
                <input
                  value={row.barcode}
                  maxLength={255}
                  onChange={(event) =>
                    setBarcodes((rows) =>
                      rows.map((item) =>
                        item.key === row.key
                          ? { ...item, barcode: event.target.value }
                          : item,
                      ),
                    )
                  }
                />
              </label>
              <button
                type="button"
                className="ops-button"
                aria-label="Hapus barcode"
                onClick={() =>
                  setBarcodes((rows) => rows.filter((item) => item.key !== row.key))
                }
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <div>
            <button
              type="button"
              className="ops-button"
              onClick={() =>
                setBarcodes((rows) => [
                  ...rows,
                  { key: `n${Date.now()}`, barcode: "", product_unit_id: null },
                ])
              }
            >
              <Plus size={14} />
              Tambah barcode
            </button>
          </div>
        </div>

        <div className="ops-actions">
          <button type="button" className="ops-button" onClick={onDone}>
            Batal
          </button>
          <button type="submit" className="ops-button primary" disabled={saving}>
            {saving ? "Menyimpan…" : "Simpan produk"}
          </button>
        </div>
      </form>
      {product && <ProductSuppliers product={product} />}
    </section>
  );
}

function ProductSuppliers({ product }: { product: Product }) {
  const links = useProductSuppliers(product.id);
  const suppliers = useOpsSuppliers();
  const notify = useToast();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const linked = new Set(links.data?.map((link) => link.supplier.id));

  async function run(action: () => Promise<unknown>, message: string) {
    setSaving(true);
    setError("");
    try {
      await action();
      await links.refetch();
      notify(message);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setSaving(false);
    }
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    void run(async () => {
      await send(`/api/v1/products/${product.id}/suppliers`, "POST", {
        supplier_id: Number(data.get("supplier_id")),
        supplier_sku: String(data.get("supplier_sku") ?? "").trim() || null,
        last_purchase_price: Number(data.get("last_purchase_price")),
        is_preferred: data.get("is_preferred") === "on",
      });
      form.reset();
    }, "Supplier dihubungkan ke produk.");
  }

  const patch = (id: number, body: object, message: string) =>
    run(
      () => send(`/api/v1/products/${product.id}/suppliers/${id}`, "PATCH", body),
      message,
    );

  return (
    <div className="ops-form">
      <h2 style={{ fontSize: 14, fontWeight: 540 }}>Supplier untuk produk ini</h2>
      {error && (
        <p className="ops-error" role="alert">
          {error}
        </p>
      )}
      {links.data?.length ? (
        <div className="hist-scroll">
          <table>
            <thead>
              <tr>
                {["Supplier", "Kode di supplier", "Status", "Harga beli terakhir"].map(
                  (head) => (
                    <th key={head}>{head}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {links.data.map((link) => (
                <tr key={link.id}>
                  <td>
                    {link.supplier.name}
                    {link.is_preferred && <span className="ops-pill"> Utama</span>}
                  </td>
                  <td>{link.supplier_sku || "—"}</td>
                  <td>
                    <span className="ops-actions" style={{ justifyContent: "flex-start" }}>
                      {!link.is_preferred && link.is_active && (
                        <button
                          type="button"
                          className="ops-link"
                          disabled={saving}
                          onClick={() =>
                            patch(link.id, { is_preferred: true }, "Supplier utama diganti.")
                          }
                        >
                          Jadikan utama
                        </button>
                      )}
                      <button
                        type="button"
                        className="ops-link"
                        disabled={saving}
                        onClick={() =>
                          patch(
                            link.id,
                            { is_active: !link.is_active },
                            link.is_active ? "Relasi dinonaktifkan." : "Relasi diaktifkan.",
                          )
                        }
                      >
                        {link.is_active ? "Nonaktifkan" : "Aktifkan"}
                      </button>
                    </span>
                  </td>
                  <td className="hist-amount">
                    <input
                      type="number"
                      min={0}
                      step={1}
                      aria-label={`Harga beli dari ${link.supplier.name}`}
                      defaultValue={link.last_purchase_price}
                      style={{ width: 120, textAlign: "right" }}
                      onBlur={(event) => {
                        const value = Number(event.target.value);
                        if (value !== link.last_purchase_price && value >= 0)
                          void patch(
                            link.id,
                            { last_purchase_price: value },
                            "Harga beli diperbarui.",
                          );
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="ops-note">
          {links.isPending ? "Memuat…" : "Belum ada supplier untuk produk ini."}
        </p>
      )}
      <form className="ops-grid" onSubmit={add}>
        <label className="ops-field">
          Supplier
          <select name="supplier_id" required>
            <option value="">Pilih supplier</option>
            {suppliers.data
              ?.filter((item) => item.is_active && !linked.has(item.id))
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </select>
        </label>
        <label className="ops-field">
          Kode di supplier
          <input name="supplier_sku" maxLength={255} placeholder="Opsional" />
        </label>
        <label className="ops-field">
          Harga beli (satuan dasar)
          <input name="last_purchase_price" type="number" min={0} step={1} required />
        </label>
        <label className="ops-check">
          <input name="is_preferred" type="checkbox" />
          Supplier utama
        </label>
        <div className="ops-actions ops-wide">
          <button type="submit" className="ops-button" disabled={saving}>
            <Plus size={14} />
            Hubungkan supplier
          </button>
        </div>
      </form>
    </div>
  );
}

/* ------------------------------ Supplier ------------------------------ */

function SuppliersTab() {
  const suppliers = useOpsSuppliers();
  const refresh = useRefreshCatalog();
  const notify = useToast();
  const [editing, setEditing] = useState<Supplier | "new" | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const current = editing === "new" ? null : editing;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key) ?? "").trim() || null;
    const body = {
      code: text("code"),
      name: text("name"),
      address: text("address"),
      city: text("city"),
      phone: text("phone"),
      is_active: data.get("is_active") === "on",
    };
    setSaving(true);
    setError("");
    try {
      if (current) await send(`/api/v1/suppliers/${current.id}`, "PATCH", body);
      else await send("/api/v1/suppliers", "POST", body);
      await refresh();
      notify(`Supplier ${body.name} ${current ? "diperbarui" : "ditambahkan"}.`);
      setEditing(null);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setSaving(false);
    }
  }

  if (editing !== null)
    return (
      <section className="cash-panel hist-table-panel">
        <div className="ops-panel-title">
          <h2>{current ? `Ubah ${current.name}` : "Tambah supplier"}</h2>
          <button type="button" className="ops-link" onClick={() => setEditing(null)}>
            Kembali ke daftar
          </button>
        </div>
        <form className="ops-form" onSubmit={submit}>
          {error && (
            <p className="ops-error" role="alert">
              {error}
            </p>
          )}
          <div className="ops-grid">
            <label className="ops-field">
              Kode supplier
              <input name="code" required maxLength={50} defaultValue={current?.code} />
            </label>
            <label className="ops-field">
              Nama supplier
              <input name="name" required maxLength={255} defaultValue={current?.name} />
            </label>
            <label className="ops-field">
              Kota
              <input name="city" maxLength={255} defaultValue={current?.city ?? ""} />
            </label>
            <label className="ops-field">
              Telepon
              <input name="phone" type="tel" maxLength={50} defaultValue={current?.phone ?? ""} />
            </label>
            <label className="ops-field ops-wide">
              Alamat
              <textarea name="address" rows={2} maxLength={1000} defaultValue={current?.address ?? ""} />
            </label>
            <label className="ops-check">
              <input name="is_active" type="checkbox" defaultChecked={current?.is_active ?? true} />
              Supplier aktif
            </label>
          </div>
          <div className="ops-actions">
            <button type="submit" className="ops-button primary" disabled={saving}>
              {saving ? "Menyimpan…" : "Simpan supplier"}
            </button>
          </div>
        </form>
      </section>
    );

  return (
    <section className="cash-panel hist-table-panel">
      <div className="hist-toolbar">
        <span className="ops-note" style={{ flex: 1 }}>
          {suppliers.data?.length ?? 0} supplier
        </span>
        <button type="button" className="ops-button primary" onClick={() => setEditing("new")}>
          <Plus size={14} />
          Tambah supplier
        </button>
      </div>
      {suppliers.isPending ? (
        <p className="cash-catalog-state" role="status">
          Memuat supplier…
        </p>
      ) : (
        <div className="hist-scroll">
          <table>
            <thead>
              <tr>
                {["Supplier", "Kota", "Telepon", "Status"].map((head) => (
                  <th key={head}>{head}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {suppliers.data?.map((item) => (
                <tr key={item.id}>
                  <td>
                    <button type="button" className="hist-open" onClick={() => setEditing(item)}>
                      {item.name}
                      <ChevronRight size={14} />
                    </button>
                    <small>{item.code}</small>
                  </td>
                  <td>{item.city || "—"}</td>
                  <td>{item.phone || "—"}</td>
                  <td>
                    <span className={`ops-pill ${item.is_active ? "" : "off"}`}>
                      {item.is_active ? "Aktif" : "Nonaktif"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ------------------------- Kategori & satuan ------------------------- */

function MasterTab() {
  const categories = useCategories();
  const units = useUnits();
  const refresh = useRefreshCatalog();
  const notify = useToast();
  const [error, setError] = useState("");

  async function run(action: () => Promise<unknown>, message: string) {
    setError("");
    try {
      await action();
      await refresh();
      notify(message);
    } catch (caught) {
      setError(errorText(caught));
    }
  }

  return (
    <section className="cash-panel hist-table-panel">
      {error && (
        <p className="ops-error" role="alert" style={{ margin: 18 }}>
          {error}
        </p>
      )}
      <div className="ops-form">
        <h2 style={{ fontSize: 14, fontWeight: 540 }}>Kategori</h2>
        <ul className="ops-lines" style={{ listStyle: "none" }}>
          {categories.data?.map((item) => (
            <li key={item.id} className="ops-actions" style={{ justifyContent: "space-between" }}>
              <span>
                {item.name}{" "}
                {!item.is_active && <span className="ops-pill off">Nonaktif</span>}
              </span>
              <button
                type="button"
                className="ops-link"
                onClick={() =>
                  run(
                    () => send(`/api/v1/categories/${item.id}`, "PATCH", { is_active: !item.is_active }),
                    `Kategori ${item.name} ${item.is_active ? "dinonaktifkan" : "diaktifkan"}.`,
                  )
                }
              >
                {item.is_active ? "Nonaktifkan" : "Aktifkan"}
              </button>
            </li>
          ))}
        </ul>
        <form
          className="ops-actions"
          style={{ justifyContent: "flex-start" }}
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const name = String(new FormData(form).get("name")).trim();
            void run(async () => {
              await send("/api/v1/categories", "POST", { name });
              form.reset();
            }, `Kategori ${name} ditambahkan.`);
          }}
        >
          <label className="ops-field" style={{ flex: 1 }}>
            Kategori baru
            <input name="name" required maxLength={255} />
          </label>
          <button type="submit" className="ops-button">
            <Plus size={14} />
            Tambah
          </button>
        </form>
      </div>
      <div className="ops-form">
        <h2 style={{ fontSize: 14, fontWeight: 540 }}>Satuan</h2>
        <ul className="ops-lines" style={{ listStyle: "none" }}>
          {units.data?.map((item) => (
            <li key={item.id} className="ops-actions" style={{ justifyContent: "space-between" }}>
              <span>
                <strong>{item.code}</strong> · {item.name}{" "}
                {!item.is_active && <span className="ops-pill off">Nonaktif</span>}
              </span>
              <button
                type="button"
                className="ops-link"
                onClick={() =>
                  run(
                    () => send(`/api/v1/units/${item.id}`, "PATCH", { is_active: !item.is_active }),
                    `Satuan ${item.code} ${item.is_active ? "dinonaktifkan" : "diaktifkan"}.`,
                  )
                }
              >
                {item.is_active ? "Nonaktifkan" : "Aktifkan"}
              </button>
            </li>
          ))}
        </ul>
        <form
          className="ops-actions"
          style={{ justifyContent: "flex-start" }}
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const data = new FormData(form);
            const code = String(data.get("code")).trim().toUpperCase();
            void run(async () => {
              await send("/api/v1/units", "POST", {
                code,
                name: String(data.get("name")).trim(),
              });
              form.reset();
            }, `Satuan ${code} ditambahkan.`);
          }}
        >
          <label className="ops-field">
            Kode
            <input name="code" required maxLength={50} placeholder="PAK" />
          </label>
          <label className="ops-field" style={{ flex: 1 }}>
            Nama
            <input name="name" required maxLength={255} placeholder="Pak isi 12" />
          </label>
          <button type="submit" className="ops-button">
            <Plus size={14} />
            Tambah
          </button>
        </form>
      </div>
    </section>
  );
}
