import { useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, apiJson } from "~/lib/api";
import { errorText, rupiah, send } from "./ops-shared";
import "./ops.css";

type SaleItem = {
  id: number;
  product_name: string;
  product_sku: string;
  unit_code: string;
  quantity: string;
  line_total: number;
};
type SaleReturn = {
  id: number;
  reason: string;
  refund_due: number;
  returned_at: string;
  refund_status: "AWAITING_MANUAL_RECORD" | "NOT_DUE" | "MANUALLY_RECORDED";
  items: {
    sale_item_id: number;
    quantity: string;
    condition: "resellable" | "damaged";
    refund_amount: number;
    product_name: string;
    unit_code: string;
  }[];
  refund: { amount: number; method: string; reference: string } | null;
};
type Line = { quantity: string; condition: "resellable" | "damaged" };

const QTY = /^\d{1,12}(?:\.\d{1,6})?$/;
const stamp = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" });
const methods = { CASH: "Tunai", QRIS: "QRIS", BANK_TRANSFER: "Transfer bank", OTHER: "Lainnya" };

export const saleReturnsKey = (saleId: number) => ["cashier-sale-returns", saleId];

export function useSaleReturns(saleId: number, enabled = true) {
  return useQuery({
    queryKey: saleReturnsKey(saleId),
    enabled,
    queryFn: async () =>
      (await apiJson<{ data: SaleReturn[] }>(`/api/v1/sales/${saleId}/returns`)).data,
  });
}

/** Kunci idempoten dipakai ulang hanya bila payload sama, agar kirim ulang setelah koneksi putus tidak tercatat dua kali. */
function useIdempotencyKey() {
  const last = useRef<{ body: string; key: string } | null>(null);
  return (body: unknown) => {
    const text = JSON.stringify(body);
    if (last.current?.body !== text) last.current = { body: text, key: crypto.randomUUID() };
    return last.current.key;
  };
}

function conflictText(error: unknown) {
  return error instanceof ApiError && error.status === 409
    ? "Permintaan bentrok dengan pencatatan lain. Muat ulang lalu periksa daftar retur."
    : errorText(error);
}

export function SaleReturnPanel({
  saleId,
  canRefund,
}: {
  saleId: number;
  canRefund: boolean;
}) {
  const client = useQueryClient();
  const sale = useQuery({
    queryKey: ["cashier-sale", saleId],
    queryFn: async () =>
      (await apiJson<{ data: { items: SaleItem[] } }>(`/api/v1/sales/${saleId}`)).data,
  });
  const returns = useSaleReturns(saleId);
  const keyFor = useIdempotencyKey();
  const [lines, setLines] = useState<Record<number, Line>>({});
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const returned = new Map<number, number>();
  for (const r of returns.data ?? [])
    for (const item of r.items)
      returned.set(item.sale_item_id, (returned.get(item.sale_item_id) ?? 0) + Number(item.quantity));
  const remaining = (item: SaleItem) =>
    Math.max(0, Number(item.quantity) - (returned.get(item.id) ?? 0));

  const chosen = (sale.data?.items ?? []).flatMap((item) => {
    const line = lines[item.id];
    return line && line.quantity.trim() && Number(line.quantity) > 0
      ? [{ item, sale_item_id: item.id, quantity: line.quantity.trim(), condition: line.condition }]
      : [];
  });
  const invalid = chosen.find(
    (c) => !QTY.test(c.quantity) || Number(c.quantity) > remaining(c.item) + 1e-9,
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!chosen.length || invalid || !reason.trim()) return;
    const body = {
      reason: reason.trim(),
      items: chosen.map(({ sale_item_id, quantity, condition }) => ({ sale_item_id, quantity, condition })),
    };
    setBusy(true);
    setError("");
    try {
      await send(`/api/v1/sales/${saleId}/returns`, "POST", { ...body, idempotency_key: keyFor(body) });
      setLines({});
      setReason("");
      await Promise.all([
        client.invalidateQueries({ queryKey: saleReturnsKey(saleId) }),
        client.invalidateQueries({ queryKey: ["cashier-catalog"] }),
      ]);
    } catch (caught) {
      setError(conflictText(caught));
    } finally {
      setBusy(false);
    }
  }

  const setLine = (id: number, patch: Partial<Line>) =>
    setLines((all) => ({ ...all, [id]: { ...(all[id] ?? { quantity: "", condition: "resellable" }), ...patch } }));

  return (
    <div className="cash-panel hist-cancel-form">
      <h2>Retur barang</h2>
      <p>
        Pilih barang yang dikembalikan pelanggan. Barang layak jual kembali ke
        stok; barang rusak tidak. Struk asli tetap tersimpan.
      </p>
      {sale.isError || returns.isError ? (
        <p role="alert">Data transaksi gagal dimuat.</p>
      ) : !sale.data || !returns.data ? (
        <p role="status">Memuat barang…</p>
      ) : (
        <form className="ops-form" onSubmit={submit}>
          {error && (
            <p className="ops-error" role="alert">
              {error}
            </p>
          )}
          {sale.data.items.map((item) => {
            const left = remaining(item);
            const line = lines[item.id];
            return (
              <fieldset key={item.id} className="ops-line" disabled={left <= 0 || busy}>
                <legend>
                  <strong>{item.product_name}</strong>{" "}
                  <small>
                    sisa bisa diretur {left} {item.unit_code}
                  </small>
                </legend>
                <label className="ops-field">
                  Jumlah ({item.unit_code})
                  <input
                    inputMode="decimal"
                    value={line?.quantity ?? ""}
                    placeholder="0"
                    onChange={(e) => setLine(item.id, { quantity: e.target.value.replace(",", ".") })}
                  />
                </label>
                <label className="ops-field">
                  Kondisi
                  <select
                    value={line?.condition ?? "resellable"}
                    onChange={(e) => setLine(item.id, { condition: e.target.value as Line["condition"] })}
                  >
                    <option value="resellable">Layak jual (kembali ke stok)</option>
                    <option value="damaged">Rusak (tidak masuk stok)</option>
                  </select>
                </label>
              </fieldset>
            );
          })}
          {invalid && (
            <p className="ops-error" role="alert">
              Jumlah {invalid.item.product_name} tidak valid atau melebihi sisa yang bisa diretur.
            </p>
          )}
          <label className="ops-field">
            Alasan retur
            <textarea
              required
              maxLength={255}
              rows={2}
              value={reason}
              disabled={busy}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Contoh: ukuran tidak sesuai, ditukar ukuran L"
            />
          </label>
          <div className="ops-actions">
            <button
              type="submit"
              className="ops-button primary"
              disabled={!chosen.length || !!invalid || !reason.trim() || busy}
            >
              {busy ? "Menyimpan…" : "Simpan retur"}
            </button>
          </div>
        </form>
      )}
      {!!returns.data?.length && (
        <section aria-label="Daftar retur">
          <h2>Retur tercatat</h2>
          {returns.data.map((r) => (
            <ReturnCard key={r.id} saleReturn={r} saleId={saleId} canRefund={canRefund} />
          ))}
        </section>
      )}
    </div>
  );
}

function ReturnCard({
  saleReturn: r,
  saleId,
  canRefund,
}: {
  saleReturn: SaleReturn;
  saleId: number;
  canRefund: boolean;
}) {
  const client = useQueryClient();
  const keyFor = useIdempotencyKey();
  const [method, setMethod] = useState<keyof typeof methods>("CASH");
  const [reference, setReference] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = { amount: r.refund_due, method, reference: reference.trim(), confirm_record_only: true };
    setBusy(true);
    setError("");
    try {
      await send(`/api/v1/sale-returns/${r.id}/refund`, "POST", { ...body, idempotency_key: keyFor(body) });
      await client.invalidateQueries({ queryKey: saleReturnsKey(saleId) });
    } catch (caught) {
      setError(conflictText(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="ops-form">
      <p className="ops-note">
        <strong>{stamp.format(new Date(r.returned_at))}</strong> · {r.reason}
      </p>
      <ul>
        {r.items.map((item) => (
          <li key={item.sale_item_id}>
            {item.product_name} · {Number(item.quantity)} {item.unit_code} ·{" "}
            {item.condition === "damaged" ? "rusak" : "layak jual"} · {rupiah.format(item.refund_amount)}
          </li>
        ))}
      </ul>
      <p>
        Uang kembali ke pelanggan: <strong>{rupiah.format(r.refund_due)}</strong>{" "}
        <span className="ops-pill">
          {r.refund_status === "MANUALLY_RECORDED"
            ? `Sudah dicatat (${methods[r.refund!.method as keyof typeof methods] ?? r.refund!.method})`
            : r.refund_status === "NOT_DUE"
              ? "Tidak ada pengembalian uang"
              : "Belum dicatat"}
        </span>
      </p>
      {r.refund_status === "AWAITING_MANUAL_RECORD" && canRefund && (
        <form className="ops-form" onSubmit={record}>
          {error && (
            <p className="ops-error" role="alert">
              {error}
            </p>
          )}
          <div className="ops-grid">
            <label className="ops-field">
              Metode pengembalian
              <select value={method} disabled={busy} onChange={(e) => setMethod(e.target.value as keyof typeof methods)}>
                {Object.entries(methods).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="ops-field">
              Bukti / catatan
              <input
                required
                maxLength={255}
                value={reference}
                disabled={busy}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Contoh: dibayar tunai dari laci"
              />
            </label>
          </div>
          <label className="ops-check">
            <input type="checkbox" checked={confirmed} disabled={busy} onChange={(e) => setConfirmed(e.target.checked)} />
            Uang {rupiah.format(r.refund_due)} sudah saya serahkan ke pelanggan. Sistem hanya mencatat, tidak mengirim uang.
          </label>
          <div className="ops-actions">
            <button type="submit" className="ops-button primary" disabled={!confirmed || !reference.trim() || busy}>
              {busy ? "Mencatat…" : "Catat pengembalian uang"}
            </button>
          </div>
        </form>
      )}
    </article>
  );
}
