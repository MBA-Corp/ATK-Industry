import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { SyncQueue } from "./sync-queue";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ChevronRight,
  Printer,
  ReceiptText,
  Search,
} from "lucide-react";
import { ApiError, apiJson } from "~/lib/api";
import type { CurrentUser } from "~/features/auth/auth.types";
import { money } from "./catalog";
import { SaleReturnPanel, useSaleReturns } from "./sale-return";
import "./history.css";

type Row = {
  id: number;
  sale_number: string;
  sold_at: string;
  status: string;
  grand_total: number;
};
type Receipt = {
  sale_id: number;
  receipt_number: string;
  sold_at: string;
  status: string;
  grand_total: number;
  company: { name: string; address?: string } | null;
  terminal: { name: string };
  cashier: { id: number; name: string };
  items: {
    product_sku: string;
    product_name: string;
    unit_code: string;
    quantity: number | string;
    unit_price: number;
    line_total: number;
  }[];
  payments: { payment_method: string; amount: number }[];
  cancellation: {
    reason: string;
    cancelled_at: string;
    cancelled_by: { name: string } | null;
  } | null;
};
type List = { data: Row[]; meta: { total: number; last_page: number } };
const stamp = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
});
function dayKey(d: Date) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
function statusLabel(status: string) {
  return (
    (
      {
        COMPLETED: "Selesai",
        CANCELLED: "Dibatalkan",
        DRAFT: "Draf",
      } as Record<string, string>
    )[status] ?? status
  );
}
function methodLabel(method: string) {
  return method === "CASH" ? "Tunai" : method;
}
function useReceipt(userId: number, id: number, example: Receipt | null) {
  return useQuery({
    queryKey: ["cashier-receipt", userId, id, !!example],
    queryFn: async () => {
      if (example) return example;
      const { data } = await apiJson<{ data: Receipt }>(
        `/api/v1/sales/${id}/receipt`,
      );
      if (data.cashier.id !== userId) throw new Error("Struk tidak tersedia.");
      return data;
    },
    staleTime: 30000,
  });
}
function Method({
  userId,
  id,
  example,
}: {
  userId: number;
  id: number;
  example: Receipt | null;
}) {
  const query = useReceipt(userId, id, example);
  return (
    <>
      {query.isPending
        ? "…"
        : query.data?.payments
            .map((p) => methodLabel(p.payment_method))
            .join(" + ") || "—"}
    </>
  );
}
function exampleReceipt(user: CurrentUser): Receipt {
  return {
    sale_id: 0,
    receipt_number: "CONTOH-001",
    sold_at: new Date().toISOString(),
    status: "COMPLETED",
    grand_total: 8500,
    company: { name: "ATK Industry" },
    terminal: { name: "Terminal contoh" },
    cashier: { id: user.id, name: user.name },
    items: [
      {
        product_sku: "BKU-038",
        product_name: "Buku tulis 38 lembar",
        unit_code: "PCS",
        quantity: 2,
        unit_price: 3000,
        line_total: 6000,
      },
      {
        product_sku: "PLP-005",
        product_name: "Pulpen ballpoint hitam",
        unit_code: "PCS",
        quantity: 1,
        unit_price: 2500,
        line_total: 2500,
      },
    ],
    payments: [{ payment_method: "CASH", amount: 8500 }],
    cancellation: null,
  };
}
function Detail({
  user,
  id,
  example,
  onExampleChange,
  onBack,
}: {
  user: CurrentUser;
  id: number;
  example: Receipt | null;
  onExampleChange: (receipt: Receipt) => void;
  onBack: () => void;
}) {
  const client = useQueryClient();
  const q = useReceipt(user.id, id, example);
  const r = example ?? q.data;
  const [editing, setEditing] = useState(false);
  const [returning, setReturning] = useState(false);
  const [reason, setReason] = useState("");
  const completed = !!r && r.status === "COMPLETED" && !r.cancellation;
  const canReturn =
    !example && completed && user.permissions.includes("sale.return");
  const returns = useSaleReturns(id, canReturn);
  // Backend menolak pembatalan penuh setelah ada retur (stok tidak boleh kembali dua kali).
  const hasReturns = !!returns.data?.length;
  const allowed =
    completed &&
    !hasReturns &&
    (!!example || user.permissions.includes("sale.cancel"));
  const returnMode = returning && canReturn;
  const correcting = (editing && allowed) || returnMode;
  const cancel = useMutation({
    retry: false,
    mutationFn: async (note: string) => {
      if (!r || !allowed) throw new Error("Transaksi tidak dapat dibatalkan.");
      if (example)
        return {
          ...r,
          status: "CANCELLED",
          cancellation: {
            reason: note,
            cancelled_at: new Date().toISOString(),
            cancelled_by: { name: user.name },
          },
        };
      const { data } = await apiJson<{
        data: Pick<Receipt, "status" | "cancellation">;
      }>(`/api/v1/sales/${id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: note }),
      });
      return { ...r, status: data.status, cancellation: data.cancellation };
    },
    onSuccess: (updated) => {
      if (example) onExampleChange(updated);
      else {
        client.setQueryData(["cashier-receipt", user.id, id, false], updated);
        void client.invalidateQueries({
          queryKey: ["cashier-history", user.id],
        });
        void client.invalidateQueries({ queryKey: ["cashier-catalog"] });
      }
      setEditing(false);
    },
    onError: () => {
      if (!example) {
        void q.refetch();
        void client.invalidateQueries({
          queryKey: ["cashier-history", user.id],
        });
      }
    },
  });
  return (
    <div
      className={
        correcting ? "cash-content hist-correction" : "cash-content hist-detail"
      }
    >
      <button
        type="button"
        className="hist-back"
        disabled={cancel.isPending}
        onClick={
          correcting
            ? () => {
                setEditing(false);
                setReturning(false);
              }
            : onBack
        }
      >
        <ArrowLeft size={15} />{" "}
        {correcting ? "Kembali ke detail struk" : "Kembali ke riwayat"}
      </button>
      {correcting && (
        <header className="cash-title">
          <div>
            <p className="cash-eyebrow">KOREKSI TRANSAKSI</p>
            <h1>{returnMode ? "Retur barang" : "Koreksi transaksi"}</h1>
            <p>
              {returnMode
                ? "Catat barang yang dikembalikan pelanggan dan uang yang dikembalikan."
                : "Pembatalan akan mengembalikan seluruh item transaksi ke persediaan toko."}
            </p>
          </div>
        </header>
      )}
      <div className={correcting ? "hist-correction-grid" : undefined}>
        {q.isError ? (
          <div className="cash-panel hist-error-panel" role="alert">
            <p>Struk gagal dimuat.</p>
            <button
              type="button"
              className="cash-retry-btn"
              onClick={() => q.refetch()}
            >
              Coba lagi
            </button>
          </div>
        ) : !r ? (
          <p className="cash-catalog-state" role="status">
            Memuat struk…
          </p>
        ) : (
          <article className="cash-panel hist-paper">
            {example && (
              <span className="hist-demo">
                <i aria-hidden="true" />
                Data contoh
              </span>
            )}
            <p className="cash-eyebrow">BUKTI STRUK POS</p>
            {correcting ? (
              <h2>Transaksi yang dikoreksi</h2>
            ) : (
              <h1>{r.company?.name || "Struk penjualan"}</h1>
            )}
            {r.company?.address && (
              <p className="hist-address">{r.company.address}</p>
            )}
            <p className="hist-number">{r.receipt_number}</p>
            <dl>
              {[
                ["Waktu", stamp.format(new Date(r.sold_at))],
                ["Kasir", r.cashier.name],
                ["Terminal", r.terminal.name],
                ["Status", statusLabel(r.status)],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <ul>
              {r.items.map((i, index) => (
                <li key={index}>
                  <span>
                    <strong>{i.product_name}</strong>
                    <small>
                      {Number(i.quantity)} {i.unit_code} ×{" "}
                      {money.format(i.unit_price)}
                    </small>
                  </span>
                  <strong>{money.format(i.line_total)}</strong>
                </li>
              ))}
            </ul>
            <div className="hist-total">
              <b>Total</b>
              <strong>{money.format(r.grand_total)}</strong>
            </div>
            <dl>
              {r.payments.map((p) => (
                <div key={p.payment_method}>
                  <dt>{methodLabel(p.payment_method)}</dt>
                  <dd>{money.format(p.amount)}</dd>
                </div>
              ))}
            </dl>
            {r.cancellation && (
              <section
                className="hist-cancel-note"
                aria-label="Catatan pembatalan"
              >
                <strong>Transaksi dibatalkan</strong>
                <p>{r.cancellation.reason}</p>
                <small>
                  {r.cancellation.cancelled_by?.name} ·{" "}
                  {stamp.format(new Date(r.cancellation.cancelled_at))}
                </small>
              </section>
            )}
            {!correcting && (
              <div className="hist-paper-actions">
                <button
                  type="button"
                  className="pay-primary"
                  onClick={() => window.print()}
                >
                  <Printer size={16} /> Cetak ulang struk
                </button>
                {allowed && (
                  <button
                    type="button"
                    className="hist-correct-link"
                    onClick={() => {
                      setReason("");
                      cancel.reset();
                      setEditing(true);
                    }}
                  >
                    Batalkan transaksi
                  </button>
                )}
                {canReturn && (
                  <button
                    type="button"
                    className="hist-correct-link"
                    onClick={() => setReturning(true)}
                  >
                    {hasReturns ? "Lihat / tambah retur" : "Retur barang"}
                  </button>
                )}
              </div>
            )}
          </article>
        )}
        {returnMode && (
          <SaleReturnPanel
            saleId={id}
            canRefund={user.permissions.includes("refund.record")}
          />
        )}
        {correcting && !returnMode && (
          <form
            className="cash-panel hist-cancel-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (reason.trim() && !cancel.isPending)
                cancel.mutate(reason.trim());
            }}
          >
            <h2>Pembatalan seluruh transaksi</h2>
            <p>
              Semua barang pada struk ini akan dikembalikan ke stok. Alasan
              pembatalan akan tercatat pada struk.
            </p>
            <label htmlFor="cancel-reason">Alasan pembatalan</label>
            <textarea
              id="cancel-reason"
              required
              maxLength={2000}
              rows={4}
              value={reason}
              disabled={cancel.isPending}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Contoh: pelanggan membatalkan seluruh pembelian"
            />
            {cancel.isError && (
              <p role="alert">
                {cancel.error instanceof ApiError && cancel.error.status === 403
                  ? "Akun Anda tidak memiliki izin pembatalan."
                  : "Pembatalan belum dapat dikonfirmasi. Periksa status struk dan coba kembali."}
              </p>
            )}
            <button
              type="submit"
              className="hist-cancel-submit"
              disabled={!reason.trim() || cancel.isPending}
            >
              {cancel.isPending
                ? "Memproses pembatalan…"
                : "Batalkan seluruh transaksi"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
export function History({ user }: { user: CurrentUser }) {
  const [params] = useSearchParams();
  const queue = params.get("tab") === "sinkronisasi";
  const [date, setDate] = useState(() => dayKey(new Date()));
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [id, setId] = useState<number | null>(null);
  const [example, setExample] = useState<Receipt | null>(null);
  const q = useQuery({
    queryKey: ["cashier-history", user.id, date, search.trim(), page],
    enabled: !example && !queue,
    queryFn: () => {
      const params = new URLSearchParams({
        cashier_user_id: String(user.id),
        page: String(page),
        per_page: "10",
        search: search.trim(),
      });
      if (date) {
        params.set("date_from", date);
        params.set("date_to", date);
      }
      return apiJson<List>(`/api/v1/sales?${params}`);
    },
  });
  const rows = example
    ? (!date || dayKey(new Date(example.sold_at)) === date) &&
      example.receipt_number.toLowerCase().includes(search.trim().toLowerCase())
      ? [
          {
            id: 0,
            sale_number: example.receipt_number,
            sold_at: example.sold_at,
            status: example.status,
            grand_total: example.grand_total,
          },
        ]
      : []
    : (q.data?.data ?? []);
  if (!queue && id !== null)
    return (
      <Detail
        user={user}
        onExampleChange={setExample}
        id={id}
        example={example}
        onBack={() => setId(null)}
      />
    );
  return (
    <div className="cash-content hist">
      <header className="cash-title">
        <div>
          <p className="cash-eyebrow">
            {queue ? "ANTREAN TERMINAL" : "RIWAYAT & STRUK"}
          </p>
          <h1>{queue ? "Antrean sinkronisasi" : "Riwayat transaksi"}</h1>
          <p>
            {queue
              ? "Pantau transaksi lokal yang menunggu konfirmasi atau memiliki konflik stok."
              : "Telusuri struk penjualan, cetak ulang bukti transaksi, atau lakukan koreksi."}
          </p>
        </div>
        {!queue && import.meta.env.DEV && (
          <button
            type="button"
            className="hist-example"
            aria-pressed={!!example}
            onClick={() => {
              setExample(example ? null : exampleReceipt(user));
              setPage(1);
              setDate(dayKey(new Date()));
              setSearch("");
            }}
          >
            {example ? "Kembali ke data toko" : "Lihat contoh"}
          </button>
        )}
      </header>
      <nav className="hist-views" aria-label="Tampilan riwayat">
        <Link aria-current={!queue ? "page" : undefined} to="?view=riwayat">
          Daftar transaksi
        </Link>
        <Link
          aria-current={queue ? "page" : undefined}
          to="?view=riwayat&tab=sinkronisasi"
        >
          Perlu sinkronisasi
        </Link>
      </nav>
      {queue ? (
        <SyncQueue />
      ) : (
        <section className="cash-panel hist-table-panel">
          <div className="hist-toolbar">
            <label className="cash-search workspace-search">
              <Search size={16} />
              <input
                placeholder="Cari nomor struk"
                aria-label="Cari nomor struk"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </label>
            <label className="hist-date">
              <span>Tanggal</span>
              <input
                type="date"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  setPage(1);
                }}
              />
            </label>
          </div>
          {example && (
            <div className="hist-demo-bar">
              <span className="hist-demo">
                <i aria-hidden="true" />
                Data contoh
              </span>
            </div>
          )}
          {!example && q.isPending ? (
            <p className="cash-catalog-state" role="status">
              Memuat transaksi…
            </p>
          ) : !example && q.isError ? (
            <div className="hist-error-panel" role="alert">
              <p>Riwayat gagal dimuat.</p>
              <button
                type="button"
                className="cash-retry-btn"
                onClick={() => q.refetch()}
              >
                Coba lagi
              </button>
            </div>
          ) : !rows.length ? (
            <div className="hist-empty">
              <span className="cash-empty-icon">
                <ReceiptText size={24} />
              </span>
              <h2>
                {search.trim()
                  ? "Nomor struk tidak ditemukan"
                  : "Belum ada transaksi"}
              </h2>
              <p>
                {search.trim()
                  ? "Periksa nomor struk atau ubah tanggal."
                  : "Transaksi kasir pada tanggal yang dipilih akan muncul di sini."}
              </p>
            </div>
          ) : (
            <>
              <div className="hist-scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        "Nomor struk",
                        "Waktu",
                        "Pembayaran",
                        "Status",
                        "Total",
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <button
                            type="button"
                            className="hist-open"
                            onClick={() => setId(row.id)}
                          >
                            {row.sale_number}
                            <ChevronRight size={14} />
                          </button>
                        </td>
                        <td>{stamp.format(new Date(row.sold_at))}</td>
                        <td>
                          <Method
                            userId={user.id}
                            id={row.id}
                            example={example}
                          />
                        </td>
                        <td>
                          <span
                            className={
                              row.status === "COMPLETED"
                                ? "hist-status hist-done"
                                : row.status === "CANCELLED"
                                  ? "hist-status hist-cancelled"
                                  : "hist-status"
                            }
                          >
                            <i aria-hidden="true" />
                            {statusLabel(row.status)}
                          </span>
                        </td>
                        <td className="hist-amount">
                          {money.format(row.grand_total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <footer>
                <span>{example ? 1 : q.data?.meta.total} transaksi</span>
                {!example && (q.data?.meta.last_page ?? 0) > 1 && (
                  <div>
                    <button
                      type="button"
                      disabled={page === 1}
                      onClick={() => setPage(page - 1)}
                    >
                      Sebelumnya
                    </button>
                    <span>
                      {page} / {q.data?.meta.last_page}
                    </span>
                    <button
                      type="button"
                      disabled={page >= (q.data?.meta.last_page ?? 1)}
                      onClick={() => setPage(page + 1)}
                    >
                      Berikutnya
                    </button>
                  </div>
                )}
              </footer>
            </>
          )}
        </section>
      )}
    </div>
  );
}
