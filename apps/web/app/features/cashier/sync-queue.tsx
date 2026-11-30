import { useState } from "react";
import { ChevronDown, Clock3, Inbox, TriangleAlert } from "lucide-react";
import { money } from "./catalog";
import "./sync-queue.css";

type Line = {
  name: string;
  unit: string;
  quantity: number;
  price: number;
  available?: number;
};
type LocalSale = {
  number: string;
  time: string;
  status: "pending_sync" | "sync_conflict";
  lines: Line[];
};

const samples: LocalSale[] = [
  {
    number: "LOKAL-0032",
    time: "10.42 WIB",
    status: "sync_conflict",
    lines: [
      {
        name: "Buku tulis 38 lembar",
        quantity: 4,
        unit: "PCS",
        price: 3000,
        available: 2,
      },
      { name: "Pulpen ballpoint hitam", quantity: 1, unit: "PCS", price: 2500 },
    ],
  },
  {
    number: "LOKAL-0031",
    time: "10.35 WIB",
    status: "pending_sync",
    lines: [{ name: "Kertas HVS A4", quantity: 1, unit: "RIM", price: 58000 }],
  },
];

function QueueEntry({ sale }: { sale: LocalSale }) {
  const conflict = sale.status === "sync_conflict";
  const total = sale.lines.reduce(
    (sum, line) => sum + line.price * line.quantity,
    0,
  );
  const Icon = conflict ? TriangleAlert : Clock3;
  return (
    <details className="queue-entry">
      <summary>
        <span className="queue-ident">
          <strong>{sale.number}</strong>
          <small>{sale.time}</small>
        </span>
        <span className={conflict ? "queue-status conflict" : "queue-status"}>
          <Icon size={14} />
          {conflict ? "Perlu diperiksa" : "Menunggu sinkronisasi"}
        </span>
        <b>{money.format(total)}</b>
        <ChevronDown size={17} className="queue-chevron" />
      </summary>
      <div className="queue-detail">
        <h3>{conflict ? "Konflik stok" : "Menunggu konfirmasi server"}</h3>
        {conflict ? (
          sale.lines
            .filter((line) => line.available !== undefined)
            .map((line) => (
              <p key={line.name}>
                {line.name}: terjual {line.quantity} {line.unit}, stok tersedia
                saat sinkronisasi {line.available} {line.unit}.
              </p>
            ))
        ) : (
          <p>Transaksi tersimpan di terminal dan belum diterima server.</p>
        )}
        <ul aria-label="Barang dalam transaksi">
          {sale.lines.map((line) => (
            <li key={line.name}>
              <span>
                <strong>{line.name}</strong>
                <small>
                  {line.quantity} {line.unit} × {money.format(line.price)}
                </small>
              </span>
              <b>{money.format(line.quantity * line.price)}</b>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

export function SyncQueue() {
  const [empty, setEmpty] = useState(false);
  return (
    <section className="cash-panel queue-panel" aria-label="Antrean terminal">
      <div className="queue-toolbar">
        <span className="hist-demo">
          <i aria-hidden="true" />
          Data contoh
        </span>
        <label>
          <span>Tampilan contoh</span>
          <select
            value={empty ? "empty" : "populated"}
            onChange={(e) => setEmpty(e.target.value === "empty")}
          >
            <option value="populated">Transaksi tertunda</option>
            <option value="empty">Antrean kosong</option>
          </select>
        </label>
      </div>
      {empty ? (
        <div className="hist-empty">
          <span className="cash-empty-icon">
            <Inbox size={24} />
          </span>
          <h2>Antrean kosong</h2>
          <p>Tidak ada transaksi contoh yang menunggu sinkronisasi.</p>
        </div>
      ) : (
        <div>
          {samples.map((sale) => (
            <QueueEntry key={sale.number} sale={sale} />
          ))}
        </div>
      )}
    </section>
  );
}
