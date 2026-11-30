import { Bookmark, ShoppingBasket } from "lucide-react";
import { Link } from "react-router";
import { money } from "./catalog";
import type { CashierDraft } from "./draft-store";
import "./drafts.css";

const dateFormat = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
});
export function Drafts({
  drafts,
  hasCart,
  ready,
  busy,
  unavailable,
  onResume,
}: {
  drafts: CashierDraft[];
  hasCart: boolean;
  ready: boolean;
  busy: boolean;
  unavailable: boolean;
  onResume: (draft: CashierDraft) => void;
}) {
  return (
    <div className="cash-content drafts">
      <header className="cash-title">
        <div>
          <p className="cash-eyebrow">DRAF TRANSAKSI</p>
          <h1>Draf transaksi</h1>
          <p>
            Kelola keranjang yang ditunda dan lanjutkan kembali kapan saja.
          </p>
        </div>
        <Link className="draft-cart-link" to="/dashboard#basket">
          <ShoppingBasket size={15} /> Keranjang aktif
        </Link>
      </header>
      <section className="cash-panel" aria-label="Draf tersimpan">
        {unavailable ? (
          <p className="draft-alert" role="alert">
            Draf pada browser ini gagal dibaca. Periksa akses penyimpanan lalu
            muat ulang halaman.
          </p>
        ) : !drafts.length ? (
          <div className="hist-empty">
            <span className="cash-empty-icon">
              <Bookmark size={24} />
            </span>
            <h2>Belum ada draf</h2>
            <p>Pilih Simpan draf di keranjang untuk menunda transaksi.</p>
            <Link className="draft-empty-cta" to="/dashboard#catalog">
              Kembali ke meja kasir
            </Link>
          </div>
        ) : (
          <>
            <p className="draft-context">
              {hasCart
                ? "Keranjang aktif akan disimpan sebagai draf sebelum transaksi pilihan dibuka."
                : "Draf akun Anda yang tersimpan di browser ini."}
            </p>
            <ul>
              {drafts.map((draft) => (
                <li key={draft.id}>
                  <div>
                    <h2>{draft.note || draft.lines[0].name}</h2>
                    <time dateTime={new Date(draft.savedAt).toISOString()}>
                      {dateFormat.format(draft.savedAt)}
                    </time>
                    <details>
                      <summary>
                        {draft.lines.reduce((n, line) => n + line.qty, 0)} item
                      </summary>
                      {draft.lines.map((line) => (
                        <p key={line.id}>
                          {line.name} · {line.qty} {line.unit} ×{" "}
                          {money.format(line.price)}
                        </p>
                      ))}
                    </details>
                  </div>
                  <div className="draft-action">
                    <strong>
                      {money.format(
                        draft.lines.reduce(
                          (n, line) => n + line.qty * line.price,
                          0,
                        ),
                      )}
                    </strong>
                    <button
                      type="button"
                      disabled={busy || !ready}
                      onClick={() => onResume(draft)}
                    >
                      {hasCart
                        ? "Simpan keranjang & lanjutkan"
                        : "Lanjutkan transaksi"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            {!ready && (
              <p className="draft-status-note" role="status">
                Katalog diperlukan untuk melanjutkan draf.
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
