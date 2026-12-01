import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "~/components/toast-provider";
import { apiJson } from "~/lib/api";
import { errorText, send, useOpsProducts } from "./ops-shared";
import "./history.css";
import "./ops.css";

type Plan = {
  product_id: number;
  sku: string;
  base_unit_code: string | null;
  stock_base: string;
  minimum_stock_base: string | null;
  maximum_stock_base: string | null;
  lead_time_days: number | null;
  history_from: string | null;
  demand_window_days: number | null;
  minimum_history_days: number | null;
  quantity_step_base: string | null;
  observed_days: number;
  average_daily_demand_base: string | null;
  safety_stock_base: string | null;
  reorder_threshold_base: string | null;
  method: "statistical" | "manual_minimum" | "insufficient_data";
  stock_status: "out_of_stock" | "critical" | "reorder_needed" | "sufficient" | "insufficient_data";
};
type Kind = "reorder" | "overstock" | "insufficient_data";

const kinds: Record<Kind, string> = {
  reorder: "Perlu restock",
  overstock: "Stok berlebih",
  insufficient_data: "Belum bisa dihitung",
};
const statusLabel: Record<Plan["stock_status"], string> = {
  out_of_stock: "Habis",
  critical: "Kritis (di bawah safety stock)",
  reorder_needed: "Saatnya pesan ulang",
  sufficient: "Aman",
  insufficient_data: "Data belum cukup",
};
const qty = (value: string | null) => (value === null ? "—" : String(Number(value)));
const QTY = /^\d{1,12}(?:\.\d{1,6})?$/;

/** Endpoint memindai produk per jendela; ikuti kursor sampai habis agar semua peringatan terkumpul. */
async function allAlerts(kind: Kind) {
  const rows: Plan[] = [];
  let after = 0;
  for (;;) {
    const page = await apiJson<{ data: Plan[]; next_after_product_id: number | null }>(
      `/api/v1/inventory/reorder-alerts?kind=${kind}&per_page=100&after_product_id=${after}`,
    );
    rows.push(...page.data);
    if (page.next_after_product_id === null) return rows;
    after = page.next_after_product_id;
  }
}

export function Restock() {
  const products = useOpsProducts();
  const [kind, setKind] = useState<Kind>("reorder");
  const [editing, setEditing] = useState<number | null>(null);
  const alerts = useQuery({ queryKey: ["ops", "reorder-alerts", kind], queryFn: () => allAlerts(kind) });
  const names = new Map((products.data ?? []).map((p) => [p.id, p.name]));

  return (
    <div className="cash-content hist">
      <header className="cash-title">
        <div>
          <p className="cash-eyebrow">PERSEDIAAN</p>
          <h1>Peringatan restock</h1>
          <p>
            Sistem menghitung safety stock dan titik pesan ulang (ROP) dari riwayat penjualan harian
            (tingkat layanan 95%). Atur lead time supplier per produk agar perhitungan berjalan.
          </p>
        </div>
      </header>
      <section className="cash-panel hist-table-panel">
        <div className="ops-form">
          <div className="ops-actions" role="tablist">
            {(Object.keys(kinds) as Kind[]).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={kind === k}
                className={kind === k ? "ops-button primary" : "ops-button"}
                onClick={() => setKind(k)}
              >
                {kinds[k]}
              </button>
            ))}
          </div>
          <label className="ops-field">
            Atur perhitungan untuk produk lain
            <select value="" onChange={(e) => e.target.value && setEditing(Number(e.target.value))}>
              <option value="">Pilih produk…</option>
              {(products.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku})
                </option>
              ))}
            </select>
          </label>
        </div>
        {editing !== null && (
          <PlanningForm productId={editing} name={names.get(editing) ?? ""} onClose={() => setEditing(null)} />
        )}
        {alerts.isError ? (
          <p role="alert">Peringatan gagal dimuat.</p>
        ) : !alerts.data ? (
          <p role="status">Menghitung…</p>
        ) : !alerts.data.length ? (
          <p className="ops-note">Tidak ada produk di kategori ini.</p>
        ) : (
          <div className="hist-scroll">
            <table>
              <thead>
                <tr>
                  {["Produk", "Stok", "Safety stock", "Titik pesan ulang", "Maks.", "Rata-rata/hari", "Status", ""].map(
                    (head) => (
                      <th key={head}>{head}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {alerts.data.map((plan) => (
                  <tr key={plan.product_id}>
                    <td>
                      {names.get(plan.product_id) ?? plan.sku}
                      <br />
                      <small>{plan.sku}</small>
                    </td>
                    <td>
                      {qty(plan.stock_base)} {plan.base_unit_code}
                    </td>
                    <td>{qty(plan.safety_stock_base)}</td>
                    <td>{qty(plan.reorder_threshold_base)}</td>
                    <td>{qty(plan.maximum_stock_base)}</td>
                    <td>{plan.average_daily_demand_base === null ? "—" : Number(plan.average_daily_demand_base).toFixed(2)}</td>
                    <td>
                      <span className="ops-pill">{statusLabel[plan.stock_status]}</span>
                      {plan.method === "insufficient_data" && plan.lead_time_days !== null && (
                        <small>
                          {" "}
                          {plan.observed_days}/{plan.minimum_history_days} hari data
                        </small>
                      )}
                    </td>
                    <td>
                      <button type="button" className="ops-link" onClick={() => setEditing(plan.product_id)}>
                        Atur
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function PlanningForm({ productId, name, onClose }: { productId: number; name: string; onClose: () => void }) {
  const plan = useQuery({
    queryKey: ["ops", "planning", productId],
    queryFn: async () => (await apiJson<{ data: Plan }>(`/api/v1/inventory/${productId}/planning`)).data,
  });
  return (
    <div className="ops-form" style={{ borderTop: "1px solid var(--border, #e5e5e5)" }}>
      <p className="ops-panel-title">
        <strong>Pengaturan perhitungan: {name || plan.data?.sku}</strong>{" "}
        <button type="button" className="ops-link" onClick={onClose}>
          Tutup
        </button>
      </p>
      {plan.isError ? (
        <p role="alert">{errorText(plan.error)}</p>
      ) : !plan.data ? (
        <p role="status">Memuat…</p>
      ) : (
        <PlanningFields key={productId} plan={plan.data} onSaved={onClose} />
      )}
    </div>
  );
}

function PlanningFields({ plan, onSaved }: { plan: Plan; onSaved: () => void }) {
  const client = useQueryClient();
  const notify = useToast();
  const [form, setForm] = useState(() => ({
    history_from: plan.history_from ?? "",
    lead_time_days: String(plan.lead_time_days ?? 3),
    demand_window_days: String(plan.demand_window_days ?? 90),
    minimum_history_days: String(plan.minimum_history_days ?? 30),
    quantity_step: qty(plan.quantity_step_base) === "—" ? "1" : qty(plan.quantity_step_base),
    minimum_stock: plan.minimum_stock_base === null ? "" : qty(plan.minimum_stock_base),
    maximum_stock: plan.maximum_stock_base === null ? "" : qty(plan.maximum_stock_base),
  }));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const field = (key: keyof typeof form) => ({
    value: form[key],
    disabled: busy,
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value.replace(",", ".") }),
  });
  const badQty = [form.quantity_step, form.minimum_stock, form.maximum_stock].some((v, i) =>
    i === 0 ? !QTY.test(v) || Number(v) <= 0 : v !== "" && !QTY.test(v),
  );

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await send(`/api/v1/inventory/${plan.product_id}/planning`, "PUT", {
        history_from: form.history_from,
        lead_time_days: Number(form.lead_time_days),
        demand_window_days: Number(form.demand_window_days),
        minimum_history_days: Number(form.minimum_history_days),
        quantity_step: form.quantity_step,
        minimum_stock: form.minimum_stock || null,
        maximum_stock: form.maximum_stock || null,
      });
      notify("Pengaturan restock tersimpan.");
      await client.invalidateQueries({ queryKey: ["ops", "reorder-alerts"] });
      await client.invalidateQueries({ queryKey: ["ops", "planning", plan.product_id] });
      onSaved();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  const unit = plan.base_unit_code ?? "";
  return (
    <form onSubmit={save}>
      {error && (
        <p className="ops-error" role="alert">
          {error}
        </p>
      )}
      <div className="ops-grid">
        <label className="ops-field">
          Lead time supplier (hari)
          <input type="number" min={1} max={365} required {...field("lead_time_days")} />
          <small>Berapa hari barang datang setelah dipesan.</small>
        </label>
        <label className="ops-field">
          Riwayat dihitung mulai
          <input type="date" required {...field("history_from")} />
          <small>Paling awal: hari penuh pertama setelah produk dibuat.</small>
        </label>
        <label className="ops-field">
          Jendela penjualan (hari)
          <input type="number" min={2} max={366} required {...field("demand_window_days")} />
        </label>
        <label className="ops-field">
          Minimal hari data
          <input type="number" min={2} max={366} required {...field("minimum_history_days")} />
          <small>Di bawah ini, sistem memakai stok minimum manual.</small>
        </label>
        <label className="ops-field">
          Kelipatan pesan ({unit})
          <input inputMode="decimal" required {...field("quantity_step")} />
        </label>
        <label className="ops-field">
          Stok minimum ({unit}, opsional)
          <input inputMode="decimal" placeholder="—" {...field("minimum_stock")} />
        </label>
        <label className="ops-field">
          Stok maksimum ({unit}, opsional)
          <input inputMode="decimal" placeholder="—" {...field("maximum_stock")} />
        </label>
      </div>
      {badQty && <p className="ops-error">Kelipatan wajib lebih dari 0; stok min/maks berupa angka (maks. 6 desimal).</p>}
      {Number(form.minimum_history_days) > Number(form.demand_window_days) && (
        <p className="ops-error">Minimal hari data tidak boleh melebihi jendela penjualan.</p>
      )}
      <div className="ops-actions">
        <button
          type="submit"
          className="ops-button primary"
          disabled={busy || badQty || Number(form.minimum_history_days) > Number(form.demand_window_days)}
        >
          {busy ? "Menyimpan…" : "Simpan pengaturan"}
        </button>
      </div>
    </form>
  );
}
