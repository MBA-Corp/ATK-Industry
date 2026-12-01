import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useToast } from "~/components/toast-provider";
import { apiAllPages } from "~/lib/api";
import {
  baseUnit,
  errorText,
  send,
  useOpsProducts,
  useRefreshCatalog,
} from "./ops-shared";
import "./history.css";
import "./ops.css";

const types = {
  STOCK_OPNAME: {
    label: "Stock opname",
    hint: "Isi jumlah fisik hasil hitung. Sistem menyesuaikan stok ke angka ini.",
    quantity: "Jumlah fisik",
  },
  DAMAGE: {
    label: "Barang rusak",
    hint: "Isi jumlah barang rusak. Stok berkurang sebesar jumlah ini.",
    quantity: "Jumlah rusak",
  },
  LOSS: {
    label: "Barang hilang",
    hint: "Isi jumlah barang hilang. Stok berkurang sebesar jumlah ini.",
    quantity: "Jumlah hilang",
  },
  ADJUSTMENT: {
    label: "Koreksi stok",
    hint: "Angka positif menambah stok (mis. barang fisik ada tapi stok sistem 0), negatif mengurangi.",
    quantity: "Perubahan (+/−)",
  },
} as const;
type AdjustmentType = keyof typeof types;

export function StockAdjustment() {
  const products = useOpsProducts();
  const stock = useQuery({
    queryKey: ["ops", "inventory"],
    queryFn: () =>
      apiAllPages<{ product: { id: number }; quantity_base: string }>(
        "/api/v1/inventory",
      ),
  });
  const refresh = useRefreshCatalog();
  const notify = useToast();
  const [productId, setProductId] = useState("");
  const [type, setType] = useState<AdjustmentType>("STOCK_OPNAME");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(0);

  const product = products.data?.find((item) => String(item.id) === productId);
  const current = Number(
    stock.data?.find((row) => String(row.product.id) === productId)
      ?.quantity_base ?? 0,
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!product) return;
    const data = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    try {
      await send(`/api/v1/inventory/${product.id}/adjustments`, "POST", {
        adjustment_type: type,
        product_unit_id: Number(data.get("product_unit_id")),
        quantity: String(data.get("quantity")),
        reason: String(data.get("reason")).trim(),
      });
      await refresh();
      notify(`Stok ${product.name} berhasil disesuaikan.`);
      setVersion((value) => value + 1);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="cash-content hist">
      <header className="cash-title">
        <div>
          <p className="cash-eyebrow">PERSEDIAAN</p>
          <h1>Penyesuaian stok</h1>
          <p>
            Catat hasil stock opname, barang rusak, barang hilang, atau koreksi
            stok. Setiap perubahan tercatat di riwayat pergerakan stok.
          </p>
        </div>
      </header>
      <section className="cash-panel hist-table-panel">
        <form key={version} className="ops-form" onSubmit={submit}>
          {error && (
            <p className="ops-error" role="alert">
              {error}
            </p>
          )}
          <div className="ops-grid">
            <label className="ops-field ops-wide">
              Produk
              <select
                required
                value={productId}
                onChange={(event) => setProductId(event.target.value)}
              >
                <option value="">
                  {products.isPending ? "Memuat produk…" : "Pilih produk"}
                </option>
                {products.data
                  ?.slice()
                  .sort((a, b) => a.name.localeCompare(b.name, "id-ID"))
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} · {item.sku}
                    </option>
                  ))}
              </select>
              {product && (
                <small>
                  Stok sistem saat ini:{" "}
                  {current.toLocaleString("id-ID")} {baseUnit(product)?.unit_code}
                </small>
              )}
            </label>
            <label className="ops-field">
              Jenis penyesuaian
              <select
                value={type}
                onChange={(event) =>
                  setType(event.target.value as AdjustmentType)
                }
              >
                {Object.entries(types).map(([value, item]) => (
                  <option key={value} value={value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="ops-field">
              Satuan
              <select name="product_unit_id" required disabled={!product}>
                {product?.units
                  .filter((unit) => unit.is_active)
                  .map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.unit_code}
                      {unit.is_base ? "" : ` (= ${unit.conversion_to_base} dasar)`}
                    </option>
                  ))}
              </select>
            </label>
            <label className="ops-field">
              {types[type].quantity}
              <input
                name="quantity"
                type="number"
                step="any"
                min={type === "ADJUSTMENT" ? undefined : 0}
                required
              />
            </label>
            <label className="ops-field ops-wide">
              Alasan
              <textarea
                name="reason"
                required
                maxLength={2000}
                rows={2}
                placeholder="Contoh: opname akhir tahun, kemasan sobek, selisih hitung rak"
              />
              <small>{types[type].hint}</small>
            </label>
          </div>
          <div className="ops-actions">
            <button
              type="submit"
              className="ops-button primary"
              disabled={!product || saving}
            >
              {saving ? "Menyimpan…" : "Simpan penyesuaian"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
