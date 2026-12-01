import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Banknote,
  Check,
  Layers2,
  Printer,
  QrCode,
  ReceiptText,
} from "lucide-react";
import { ApiError, apiJson } from "~/lib/api";
import { money, type CashierLine } from "./catalog";
import "./payment.css";

type Terminal = {
  terminal_uuid: string;
  id?: number;
  name: string;
  is_active: boolean;
};
type Method = "cash" | "qris" | "split";
type Sale = {
  id: number;
  sale_number: string;
  grand_total: number;
  items: {
    id: number;
    product_name: string;
    unit_code: string;
    quantity: string;
    line_total: number;
  }[];
  payments: { payment_method: string; amount: number }[];
};
type Attempt = { reference: string; change: number };
const methods = [
  { id: "cash", label: "Tunai", icon: Banknote },
  { id: "qris", label: "QRIS", icon: QrCode },
  { id: "split", label: "Gabungan", icon: Layers2 },
] as const;

export function Payment({
  userId,
  items,
  total,
  catalogReady,
  onBack,
  onPaid,
}: {
  userId: number;
  items: CashierLine[];
  total: number;
  catalogReady: boolean;
  onBack: () => void;
  onPaid: () => void;
}) {
  const key = `atk:cashier:${userId}:payment`;
  const [method, setMethod] = useState<Method>("cash");
  const [cash, setCash] = useState("");
  const [qr, setQr] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [terminal, setTerminal] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [receipt, setReceipt] = useState<{ sale: Sale; change: number } | null>(
    null,
  );
  const [pending, setPending] = useState<Attempt | null>(() =>
    JSON.parse(sessionStorage.getItem(key) || "null"),
  );
  const terminals = useQuery({
    queryKey: ["cashier-terminals"],
    queryFn: async () =>
      (await apiJson<{ data: Terminal[] }>("/api/v1/terminals")).data.filter(
        (t) => t.is_active,
      ),
  });
  const choices = terminals.data ?? [];
  const terminalUuid =
    terminal || (choices.length === 1 ? choices[0].terminal_uuid : "");
  const terminalId = choices.find((t) => t.terminal_uuid === terminalUuid)?.id;
  const qris = method === "cash" ? 0 : method === "qris" ? total : Number(qr);
  const cashDue = total - qris;
  const received = method === "qris" ? 0 : Number(cash);
  const change = Math.max(0, received - cashDue);
  const usedBase = new Map<number, number>();
  for (const { p, qty } of items) {
    usedBase.set(
      p.productId,
      (usedBase.get(p.productId) ?? 0) + qty * p.conversion,
    );
  }
  const stockConflict = items.some(
    ({ p }) => (usedBase.get(p.productId) ?? 0) > p.stockBase + 1e-9,
  );
  const valid =
    catalogReady &&
    !stockConflict &&
    Number.isSafeInteger(total) &&
    total > 0 &&
    typeof terminalId === "number" &&
    Number.isSafeInteger(received) &&
    received >= cashDue &&
    (method === "cash" || confirmed) &&
    (method !== "split" || (qris > 0 && qris < total));
  // Alasan tombol terkunci, agar kasir tahu langkah yang kurang.
  const blocker = !catalogReady
    ? "Katalog produk masih dimuat."
    : stockConflict
      ? "Jumlah pesanan melebihi stok."
      : typeof terminalId !== "number"
        ? terminalUuid
          ? "Data terminal tidak lengkap. Muat ulang halaman."
          : choices.length
          ? "Pilih terminal kasir."
          : "Daftarkan terminal kasir terlebih dahulu."
        : method === "split" && !(qris > 0 && qris < total)
          ? "Isi nominal QRIS (lebih kecil dari total)."
          : !Number.isSafeInteger(received) || received < cashDue
            ? "Isi uang tunai diterima minimal sebesar tagihan tunai."
            : method !== "cash" && !confirmed
              ? "Centang konfirmasi bahwa dana QRIS sudah diterima."
              : "";
  const register = useMutation({
    mutationFn: () =>
      apiJson("/api/v1/terminals", {
        method: "POST",
        body: JSON.stringify({
          terminal_uuid: crypto.randomUUID(),
          name: "Kasir Utama",
        }),
      }),
    onSuccess: () => terminals.refetch(),
  });
  function complete(sale: Sale, returned: number) {
    setReceipt({ sale, change: returned });
    sessionStorage.removeItem(key);
    setPending(null);
    onPaid();
  }
  async function submit() {
    if (lock.current || (!pending && !valid)) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (pending) {
        const result = await apiJson<{
          data: {
            id: number;
            client_reference: string;
            cashier: { id: number } | null;
          }[];
        }>(
          `/api/v1/sales?client_reference=${encodeURIComponent(pending.reference)}`,
        );
        const matchingSale = result.data.find(
          (sale) =>
            sale.client_reference === pending.reference &&
            sale.cashier?.id === userId,
        );
        if (matchingSale) {
          const resultSale = await apiJson<{ data: Sale }>(
            `/api/v1/sales/${matchingSale.id}`,
          );
          complete(resultSale.data, pending.change);
        } else {
          setError(
            "Transaksi belum ditemukan. Periksa nominal lalu coba kembali.",
          );
          setPending(null);
          // Reuse the reference if the original request is still in flight.
        }
        return;
      }
      const stored: Attempt | null = JSON.parse(
        sessionStorage.getItem(key) || "null",
      );
      const attempt = {
        reference: stored?.reference ?? crypto.randomUUID(),
        change,
      };
      sessionStorage.setItem(key, JSON.stringify(attempt));
      setPending(attempt);
      const payments = [];
      if (cashDue > 0)
        payments.push({ payment_method: "CASH", amount: cashDue });
      if (qris > 0) payments.push({ payment_method: "QRIS", amount: qris });
      const response = await apiJson<{ data: Sale }>("/api/v1/sales", {
        method: "POST",
        body: JSON.stringify({
          terminal_id: terminalId,
          client_reference: attempt.reference,
          items: items.map(({ p, qty }) => ({
            product_unit_id: p.id,
            quantity: qty,
          })),
          payments,
        }),
      });
      complete(response.data, change);
    } catch (e) {
      if (
        e instanceof ApiError &&
        e.status === 422 &&
        !e.errors?.client_reference &&
        !pending
      ) {
        sessionStorage.removeItem(key);
        setPending(null);
        setError(
          "Penjualan ditolak. Periksa kembali stok, satuan, dan harga di meja kasir.",
        );
      } else if (
        e instanceof ApiError &&
        [401, 403, 419].includes(e.status) &&
        !pending
      ) {
        sessionStorage.removeItem(key);
        setPending(null);
        setError(
          "Sesi atau izin pembayaran tidak tersedia. Silakan masuk kembali.",
        );
      } else {
        setError(
          "Status pembayaran belum dapat dipastikan. Periksa status sebelum menerima pembayaran lagi.",
        );
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  if (receipt)
    return (
      <div className="cash-content pay-receipt">
        <div className="cash-panel pay-receipt-card">
          <div className="pay-receipt-header">
            <span className="pay-receipt-badge" aria-hidden="true">
              <Check size={22} strokeWidth={2.4} />
            </span>
            <p className="cash-eyebrow">STRUK TRANSAKSI</p>
            <h1>Pembayaran berhasil</h1>
            <p className="pay-receipt-number">{receipt.sale.sale_number}</p>
          </div>
          <ul>
            {receipt.sale.items.map((i) => (
              <li key={i.id}>
                <span>
                  <strong>{i.product_name}</strong>
                  <small>
                    {Number(i.quantity)} {i.unit_code}
                  </small>
                </span>
                <b>{money.format(i.line_total)}</b>
              </li>
            ))}
          </ul>
          <div className="pay-row pay-row-total">
            <b>Total</b>
            <strong>{money.format(receipt.sale.grand_total)}</strong>
          </div>
          {receipt.sale.payments.map((p) => (
            <div key={p.payment_method} className="pay-row">
              <span>{p.payment_method === "CASH" ? "Tunai" : "QRIS"}</span>
              <b>{money.format(p.amount)}</b>
            </div>
          ))}
          <div className="pay-row">
            <span>Kembalian</span>
            <b>{money.format(receipt.change)}</b>
          </div>
          <div className="pay-receipt-actions">
            <button
              type="button"
              className="pay-primary"
              onClick={() => window.print()}
            >
              <Printer size={16} /> Cetak struk
            </button>
            <button type="button" className="pay-secondary" onClick={onBack}>
              Transaksi baru
            </button>
          </div>
        </div>
      </div>
    );
  return (
    <div className="cash-content pay-page">
      <button
        type="button"
        className="pay-back"
        disabled={busy}
        onClick={onBack}
      >
        <ArrowLeft size={15} /> Kembali ke meja kasir
      </button>
      <header className="cash-title">
        <div>
          <p className="cash-eyebrow">PEMBAYARAN POS</p>
          <h1>Pembayaran</h1>
          <p>
            Pilih metode pembayaran, verifikasi terminal, lalu selesaikan
            transaksi pelanggan.
          </p>
        </div>
      </header>
      {!items.length && !pending ? (
        <div className="cash-panel pay-empty-state">
          {catalogReady
            ? "Keranjang masih kosong. Tambahkan produk di meja kasir."
            : "Katalog belum tersedia."}
        </div>
      ) : (
        <div className="pay-layout">
          <section className="cash-panel pay-form">
            <div className="cash-panel-heading">
              <div>
                <h2>Metode pembayaran</h2>
                <p>Tentukan metode penerimaan dana transaksi</p>
              </div>
            </div>
            <fieldset disabled={busy || !!pending}>
              <div className="pay-methods">
                {methods.map(({ id, label, icon: Icon }) => (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={method === id}
                    onClick={() => {
                      setMethod(id);
                      setCash("");
                      setQr("");
                      setConfirmed(false);
                      setError("");
                    }}
                  >
                    <Icon size={20} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
              <label>
                Terminal kasir
                <select
                  value={terminalUuid}
                  onChange={(e) => setTerminal(e.target.value)}
                >
                  <option value="" disabled>
                    Pilih terminal
                  </option>
                  {choices.map((t) => (
                    <option key={t.terminal_uuid} value={t.terminal_uuid}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              {terminalUuid && terminalId == null && (
                <p className="pay-inline-note">
                  Pembayaran belum bisa disimpan karena ID terminal belum
                  tersedia.
                </p>
              )}
              {terminals.isError ? (
                <button
                  type="button"
                  className="cash-retry-btn"
                  onClick={() => terminals.refetch()}
                >
                  Muat ulang terminal
                </button>
              ) : (
                terminals.isSuccess &&
                !choices.length && (
                  <div className="pay-inline-note">
                    <p>Belum ada terminal aktif.</p>
                    <button
                      type="button"
                      className="cash-retry-btn"
                      disabled={register.isPending}
                      onClick={() => register.mutate()}
                    >
                      {register.isPending
                        ? "Mendaftarkan…"
                        : "Daftarkan terminal ini"}
                    </button>
                    {register.isError && (
                      <p role="alert">
                        {register.error instanceof ApiError &&
                        register.error.status === 403
                          ? "Akun ini tidak punya izin mendaftarkan terminal."
                          : "Terminal gagal didaftarkan. Coba lagi."}
                      </p>
                    )}
                  </div>
                )
              )}
              {method === "split" && (
                <label>
                  Nominal QRIS (Rp)
                  <input
                    inputMode="numeric"
                    value={qr}
                    placeholder="0"
                    onChange={(e) => {
                      if (/^\d{0,15}$/.test(e.target.value)) {
                        setQr(e.target.value);
                        setConfirmed(false);
                      }
                    }}
                  />
                </label>
              )}
              {method !== "qris" && (
                <>
                  <label>
                    Uang tunai diterima (Rp)
                    <input
                      inputMode="numeric"
                      placeholder="0"
                      value={cash}
                      onChange={(e) => {
                        if (/^\d{0,15}$/.test(e.target.value))
                          setCash(e.target.value);
                      }}
                    />
                  </label>
                  <div className="pay-chips">
                    <button
                      type="button"
                      onClick={() => setCash(String(Math.max(0, cashDue)))}
                    >
                      Uang pas
                    </button>
                    {[50000, 100000]
                      .filter((v) => v > cashDue)
                      .map((v) => (
                        <button
                          type="button"
                          key={v}
                          onClick={() => setCash(String(v))}
                        >
                          {money.format(v)}
                        </button>
                      ))}
                  </div>
                </>
              )}
              {method !== "cash" && (
                <label className="pay-confirm">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  <span>Dana QRIS {money.format(qris)} sudah diterima</span>
                </label>
              )}
            </fieldset>
          </section>
          <section className="cash-panel pay-summary">
            <div className="cash-panel-heading">
              <div>
                <h2>
                  <ReceiptText size={17} /> Rincian transaksi
                </h2>
                <p>Periksa kembali daftar barang sebelum konfirmasi</p>
              </div>
              <span className="cash-count-pill">
                {items.reduce((sum, item) => sum + item.qty, 0)} item
              </span>
            </div>
            <ul>
              {items.map(({ p, qty }) => (
                <li key={p.id}>
                  <span>
                    <strong>{p.name}</strong>
                    <small>
                      {qty} {p.unit} × {money.format(p.selling_price)}
                    </small>
                  </span>
                  <b>{money.format(qty * p.selling_price)}</b>
                </li>
              ))}
            </ul>
            <div className="pay-total">
              <span>TOTAL TAGIHAN</span>
              <strong>{money.format(total)}</strong>
            </div>
            <div className="pay-row" aria-live="polite">
              <span>
                {received < cashDue ? "Sisa pembayaran" : "Kembalian"}
              </span>
              <b>
                {money.format(received < cashDue ? cashDue - received : change)}
              </b>
            </div>
            {method === "split" && qris >= total && (
              <p role="alert">
                Nominal QRIS harus lebih kecil dari total untuk pembayaran
                gabungan.
              </p>
            )}
            {stockConflict && (
              <p role="alert">
                Jumlah pesanan melebihi stok. Kurangi jumlah di meja kasir.
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            <button
              type="button"
              className="pay-primary"
              disabled={busy || (!pending && !valid)}
              onClick={submit}
            >
              {busy
                ? "Memproses…"
                : pending
                  ? "Periksa status pembayaran"
                  : "Selesaikan pembayaran"}
            </button>
            {!busy && !pending && blocker && (
              <p className="pay-inline-note" role="status">
                {blocker}
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
