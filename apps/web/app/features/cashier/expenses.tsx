import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "~/components/toast-provider";
import { ApiError, apiAllPages } from "~/lib/api";
import { errorText, rupiah, send, useIdempotencyKey } from "./ops-shared";
import "./history.css";
import "./ops.css";

type Expense = {
  id: number;
  expense_date: string;
  category: string;
  description: string;
  amount: string;
  version: number;
  voided_at: string | null;
};

const categories = ["Listrik", "Air", "Internet", "Gaji", "Sewa", "Transportasi", "Perlengkapan toko", "Lainnya"];

function localDay(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function monthRange(month: string) {
  const [year, m] = month.split("-").map(Number);
  return { from: `${month}-01`, to: localDay(new Date(year, m, 0)) };
}

export function Expenses() {
  const client = useQueryClient();
  const notify = useToast();
  const keyFor = useIdempotencyKey();
  const [month, setMonth] = useState(() => localDay().slice(0, 7));
  const [form, setForm] = useState(() => ({ expense_date: localDay(), category: "", description: "", amount: "" }));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const range = monthRange(month);
  const queryKey = ["ops", "expenses", month];
  const list = useQuery({
    queryKey,
    queryFn: () => apiAllPages<Expense>(`/api/v1/expenses?date_from=${range.from}&date_to=${range.to}`),
  });
  const active = (list.data ?? []).filter((e) => !e.voided_at);
  const total = active.reduce((sum, e) => sum + Number(e.amount), 0);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = {
      expense_date: form.expense_date,
      category: form.category.trim(),
      description: form.description.trim(),
      amount: Number(form.amount),
    };
    setBusy(true);
    setError("");
    try {
      await send("/api/v1/expenses", "POST", { ...body, request_id: keyFor(body) });
      setForm((f) => ({ ...f, description: "", amount: "" }));
      notify("Biaya tersimpan.");
      await client.invalidateQueries({ queryKey: ["ops", "expenses"] });
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function voidExpense(expense: Expense) {
    if (!window.confirm(`Batalkan biaya "${expense.description}" sebesar ${rupiah.format(Number(expense.amount))}?`)) return;
    setError("");
    try {
      await send(`/api/v1/expenses/${expense.id}`, "PATCH", { version: expense.version, void: true });
      notify("Biaya dibatalkan.");
    } catch (caught) {
      setError(
        caught instanceof ApiError && caught.status === 409
          ? "Biaya ini baru saja diubah di tempat lain. Daftar dimuat ulang."
          : errorText(caught),
      );
    } finally {
      await client.invalidateQueries({ queryKey: ["ops", "expenses"] });
    }
  }

  return (
    <div className="cash-content hist">
      <header className="cash-title">
        <div>
          <p className="cash-eyebrow">KEUANGAN</p>
          <h1>Biaya operasional</h1>
          <p>Catat pengeluaran toko di luar pembelian barang. Biaya ini masuk ke laporan laba rugi owner.</p>
        </div>
      </header>
      <section className="cash-panel hist-table-panel">
        <form className="ops-form" onSubmit={save}>
          {error && (
            <p className="ops-error" role="alert">
              {error}
            </p>
          )}
          <div className="ops-grid">
            <label className="ops-field">
              Tanggal
              <input
                type="date"
                required
                max={localDay()}
                value={form.expense_date}
                onChange={(e) => setForm({ ...form, expense_date: e.target.value })}
              />
            </label>
            <label className="ops-field">
              Kategori
              <input
                required
                maxLength={80}
                list="expense-categories"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                placeholder="Contoh: Listrik"
              />
              <datalist id="expense-categories">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
            <label className="ops-field">
              Keterangan
              <input
                required
                maxLength={255}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Contoh: Token listrik Desember"
              />
            </label>
            <label className="ops-field">
              Nominal (Rp)
              <input
                required
                inputMode="numeric"
                value={form.amount}
                onChange={(e) => /^\d{0,15}$/.test(e.target.value) && setForm({ ...form, amount: e.target.value })}
                placeholder="0"
              />
            </label>
          </div>
          <div className="ops-actions">
            <button type="submit" className="ops-button primary" disabled={busy || !(Number(form.amount) > 0)}>
              {busy ? "Menyimpan…" : "Simpan biaya"}
            </button>
          </div>
        </form>
      </section>
      <section className="cash-panel hist-table-panel">
        <div className="ops-form">
          <label className="ops-field">
            Bulan
            <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
          </label>
          <p className="ops-note">
            Total biaya aktif bulan ini: <strong>{rupiah.format(total)}</strong> ({active.length} catatan)
          </p>
        </div>
        {list.isError ? (
          <p role="alert">Daftar biaya gagal dimuat.</p>
        ) : !list.data ? (
          <p role="status">Memuat…</p>
        ) : !list.data.length ? (
          <p className="ops-note">Belum ada biaya di bulan ini.</p>
        ) : (
          <div className="hist-scroll">
            <table>
              <thead>
                <tr>
                  {["Tanggal", "Kategori", "Keterangan", "Nominal", ""].map((head) => (
                    <th key={head}>{head}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.data.map((e) => (
                  <tr key={e.id} style={e.voided_at ? { opacity: 0.55 } : undefined}>
                    <td>{e.expense_date}</td>
                    <td>{e.category}</td>
                    <td>
                      {e.voided_at ? <s>{e.description}</s> : e.description}
                    </td>
                    <td>{rupiah.format(Number(e.amount))}</td>
                    <td>
                      {e.voided_at ? (
                        <span className="ops-pill">Dibatalkan</span>
                      ) : (
                        <button type="button" className="ops-link" onClick={() => voidExpense(e)}>
                          Batalkan
                        </button>
                      )}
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
