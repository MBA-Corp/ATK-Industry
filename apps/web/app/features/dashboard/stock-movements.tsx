import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, ArrowRight } from "lucide-react";
import { Link } from "react-router";
import {
  formatMovementDate,
  useInventoryMovements,
} from "~/features/inventory/inventory.movements";

export function StockMovements({ start, end }: { start: string; end: string }) {
  const [direction, setDirection] = useState<"in" | "out">("in");
  const movements = useInventoryMovements([start, end]);
  const periodMovements = movements.data ?? [];
  const visibleMovements = periodMovements
    .filter((movement) => movement.direction === direction)
    .slice(0, 8);

  return (
    <article className="dashboard-panel movement-panel">
      <div className="panel-heading">
        <div>
          <h2>Barang masuk &amp; keluar</h2>
          <p>Pantau perubahan stok dan sumber pergerakannya</p>
        </div>
        <Link to="/inventory?view=movements" className="dashboard-text-link">
          Lihat semua <ArrowUpRight size={14} />
        </Link>
      </div>
      <div className="movement-tabs" aria-label="Jenis pergerakan barang">
        {(["in", "out"] as const).map((type) => {
          const Icon = type === "in" ? ArrowDownLeft : ArrowUpRight;
          const count = periodMovements.filter(
            (movement) => movement.direction === type,
          ).length;
          return (
            <button
              key={type}
              type="button"
              className={`movement-tab ${type} ${direction === type ? "selected" : ""}`}
              aria-pressed={direction === type}
              onClick={() => setDirection(type)}
            >
              <span className="movement-tab-label">
                <Icon size={17} />
                Barang {type === "in" ? "masuk" : "keluar"}
              </span>
              <strong>
                {count}
                <small> aktivitas</small>
              </strong>
            </button>
          );
        })}
      </div>
      <div className="movement-list" aria-live="polite">
        {movements.isPending && <p className="movement-empty">Memuat pergerakan stok…</p>}
        {movements.isError && (
          <p className="movement-empty" role="alert">
            Pergerakan stok gagal dimuat.
          </p>
        )}
        {visibleMovements.map((movement) => (
          <div className="movement-row" key={movement.id}>
            <span className={`movement-icon ${movement.direction}`}>
              {movement.direction === "in" ? (
                <ArrowDownLeft size={16} />
              ) : (
                <ArrowUpRight size={16} />
              )}
            </span>
            <div className="movement-product">
              <strong>{movement.product}</strong>
              <span>
                {movement.source} · {movement.reference}
              </span>
              <small>
                {formatMovementDate(movement.date)} · {movement.time}
              </small>
            </div>
            <span className={`movement-quantity ${movement.direction}`}>
              {movement.direction === "in" ? "+" : "−"}
              {movement.quantity}
            </span>
          </div>
        ))}
        {movements.isSuccess && visibleMovements.length === 0 && (
          <p className="movement-empty">
            Belum ada barang {direction === "in" ? "masuk" : "keluar"} pada
            periode ini.
          </p>
        )}
      </div>
      <Link to="/inventory?view=movements" className="movement-footer">
        Lihat riwayat persediaan <ArrowRight size={14} />
      </Link>
    </article>
  );
}
