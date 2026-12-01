import { useState, type FormEvent } from "react";
import { useToast } from "~/components/toast-provider";
import { errorText, rupiah, send, useRefreshCatalog } from "./ops-shared";
import "./history.css";
import "./ops.css";

type PreviewRow = {
  row: number;
  sku: string;
  name: string;
  errors: string[];
  warnings: string[];
  units: { code: string; conversion: string; price: number; base: boolean }[];
};
type Preview = {
  hash: string;
  total: number;
  valid: number;
  failed: number;
  commit_allowed: boolean;
  rows: PreviewRow[];
};

/** Kebijakan wajib backend: konversi ke satuan dasar & harga 0 = tidak dijual. */
function importForm(file: File) {
  const data = new FormData();
  data.set("file", file);
  data.set("conversion_mode", "to_base");
  data.set("zero_price_policy", "disable_sales");
  return data;
}

export function CatalogImport() {
  const notify = useToast();
  const refresh = useRefreshCatalog();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  // Kunci tetap per pratinjau: kirim ulang setelah koneksi putus tidak mengimpor dua kali.
  const [key, setKey] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function runPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    setBusy(true);
    setError("");
    setPreview(null);
    try {
      const { data } = await send<{ data: Preview }>(
        "/api/v1/catalog-imports/preview",
        "POST",
        importForm(file),
      );
      setPreview(data);
      setKey(crypto.randomUUID());
      setAcknowledged(false);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!file || !preview) return;
    const data = importForm(file);
    data.set("idempotency_key", key);
    data.set("preview_hash", preview.hash);
    data.set("acknowledge_provisional_source", "1");
    setBusy(true);
    setError("");
    try {
      const { data: result } = await send<{
        data: { imported: number; replayed: boolean };
      }>("/api/v1/catalog-imports/commit", "POST", data);
      await refresh();
      notify(
        result.replayed
          ? "Import ini sudah pernah disimpan sebelumnya."
          : `${result.imported} produk berhasil diimpor beserta stok awalnya.`,
      );
      setPreview(null);
      setFile(null);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  const rows = (preview?.rows ?? []).filter(
    (row) => !onlyProblems || row.errors.length || row.warnings.length,
  );

  return (
    <div className="cash-content hist">
      <header className="cash-title">
        <div>
          <p className="cash-eyebrow">MASTER DATA</p>
          <h1>Import katalog</h1>
          <p>
            Unggah file katalog (.xlsx, sheet <em>Satuan</em>), periksa
            pratinjau, lalu simpan. Produk yang sudah ada tidak akan ditimpa.
          </p>
        </div>
      </header>
      <section className="cash-panel hist-table-panel">
        <form className="ops-form" onSubmit={runPreview}>
          {error && (
            <p className="ops-error" role="alert">
              {error}
            </p>
          )}
          <label className="ops-field">
            File katalog
            <input
              type="file"
              accept=".xlsx"
              required
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setPreview(null);
              }}
            />
            <small>
              Kolom wajib: KODEITEM, NAMAITEM, SATUAN1, KONVERSI1 (=1),
              HARGAJUAL1, STOK. Simpan kode & barcode sebagai teks agar nol di
              depan tidak hilang. Maksimal 10 MB / 3.000 baris.
            </small>
          </label>
          <div className="ops-actions">
            <button type="submit" className="ops-button" disabled={!file || busy}>
              {busy && !preview ? "Memeriksa…" : "Pratinjau"}
            </button>
          </div>
        </form>

        {preview && (
          <div className="ops-form">
            <p className="ops-note">
              {preview.total} baris · {preview.valid} valid ·{" "}
              <strong>{preview.failed} gagal</strong>
              {preview.failed > 0 &&
                " — perbaiki file lalu pratinjau ulang; tidak ada yang diimpor bila masih ada baris gagal."}
            </p>
            <label className="ops-check">
              <input
                type="checkbox"
                checked={onlyProblems}
                onChange={(event) => setOnlyProblems(event.target.checked)}
              />
              Tampilkan hanya baris bermasalah
            </label>
            <div className="hist-scroll">
              <table>
                <thead>
                  <tr>
                    {["Baris", "Produk", "Satuan & harga", "Catatan"].map((head) => (
                      <th key={head}>{head}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 300).map((row) => (
                    <tr key={row.row}>
                      <td>{row.row}</td>
                      <td>
                        {row.name || "—"}
                        <br />
                        <small>{row.sku}</small>
                      </td>
                      <td>
                        {row.units
                          .map(
                            (unit) =>
                              `${unit.code}${unit.base ? "" : ` ×${Number(unit.conversion)}`} ${unit.price > 0 ? rupiah.format(unit.price) : "(belum ada harga)"}`,
                          )
                          .join(" · ")}
                      </td>
                      <td style={{ whiteSpace: "normal", textAlign: "left" }}>
                        {row.errors.map((text) => (
                          <span key={text} className="ops-pill warn" style={{ background: "#fdf1f0" }}>
                            {text}
                          </span>
                        ))}
                        {row.warnings.map((text) => (
                          <span key={text} className="ops-pill warn">
                            {text}
                          </span>
                        ))}
                        {!row.errors.length && !row.warnings.length && "OK"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > 300 && (
              <p className="ops-note">Menampilkan 300 dari {rows.length} baris.</p>
            )}
            <label className="ops-check">
              <input
                type="checkbox"
                checked={acknowledged}
                disabled={!preview.commit_allowed}
                onChange={(event) => setAcknowledged(event.target.checked)}
              />
              Saya paham data sumber bersifat sementara: harga 0 berarti produk
              belum bisa dijual, dan stok awal tercatat sebagai pergerakan stok.
            </label>
            <div className="ops-actions">
              <button
                type="button"
                className="ops-button primary"
                disabled={!preview.commit_allowed || !acknowledged || busy}
                onClick={commit}
              >
                {busy ? "Menyimpan…" : `Simpan ${preview.valid} produk`}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
