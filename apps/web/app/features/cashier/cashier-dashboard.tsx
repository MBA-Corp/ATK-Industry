import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  BookOpen,
  ChartNoAxesCombined,
  ChevronRight,
  Notebook,
  PenLine,
  Ruler,
  Pencil,
  Folder,
  FileStack,
  Package,
  Plus,
  Minus,
  Search,
  LogOut,
  Menu,
  ReceiptText,
  LayoutDashboard,
  ShoppingBasket,
  Bookmark,
  Barcode,
  Boxes,
  ClipboardList,
  FileUp,
  BellRing,
  Wallet,
  Truck,
  X,
} from "lucide-react";
import type { CurrentUser } from "~/features/auth/auth.types";
import { useCashierCatalog, money } from "./catalog";
import { Drafts } from "./drafts";
import { newDraft, useDrafts, type CashierDraft } from "./draft-store";
import { History } from "./history";
import { Payment } from "./payment";
import { CatalogAdmin } from "./catalog-admin";
import { CatalogImport } from "./catalog-import";
import { Purchasing } from "./purchasing";
import { StockAdjustment } from "./stock-adjustment";
import { Expenses } from "./expenses";
import { Restock } from "./restock";
import { createScanDetector } from "./scanner";

const opsLabels = {
  pembelian: "Pembelian",
  stok: "Penyesuaian stok",
  produk: "Produk & supplier",
  import: "Import katalog",
  restock: "Peringatan restock",
  biaya: "Biaya operasional",
} as const;
import { Link, useSearchParams } from "react-router";
import { useToast } from "~/components/toast-provider";
import { apiJson } from "~/lib/api";
import "./cashier.css";

const marks = {
  BKU: Notebook,
  PLP: PenLine,
  KRT: FileStack,
  PNS: Pencil,
  PGR: Ruler,
  PST: Pencil,
  MAP: Folder,
  SPL: PenLine,
};
type Cart = Record<string, number>;

function readActive(key: string): { cart: Cart; note: string } {
  try {
    const draft = JSON.parse(sessionStorage.getItem(key) ?? "{}");
    const cart = Object.fromEntries(
      Object.entries(draft.cart ?? draft).filter(
        (entry): entry is [string, number] => {
          const qty = entry[1];
          return (
            typeof qty === "number" && Number.isSafeInteger(qty) && qty > 0
          );
        },
      ),
    );
    return { cart, note: typeof draft.note === "string" ? draft.note : "" };
  } catch {
    return { cart: {}, note: "" };
  }
}

export function CashierDashboard({
  user,
  onLogout,
  loggingOut,
}: {
  user: CurrentUser;
  onLogout: () => void;
  loggingOut: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const history = params.get("view") === "riwayat";
  const syncTab = history && params.get("tab") === "sinkronisasi";
  const paying = params.get("view") === "pembayaran";
  const draftKey = `atk:cashier:${user.id}:unit-draft`;
  const [active, setActive] = useState(() => readActive(draftKey));
  const { cart, note } = active;
  const viewingDrafts = params.get("view") === "draf";
  const opsView = (["pembelian", "stok", "produk", "import", "restock", "biaya"] as const).find(
    (view) => params.get("view") === view,
  );
  const onRegister = !history && !paying && !viewingDrafts && !opsView;
  const store = useDrafts(user.id);
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const locked = useRef(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [term, setTerm] = useState("");
  const [unknownCode, setUnknownCode] = useState("");
  const [category, setCategory] = useState("");
  const query = useCashierCatalog();
  const notify = useToast();
  const products = query.data ?? [];
  const categories = [
    ...new Set(products.flatMap((p) => (p.category ? [p.category] : []))),
  ];
  const visible = products.filter(
    (p) =>
      (!category || p.category === category) &&
      [p.name, p.sku, ...p.barcodes].some((v) =>
        v?.toLowerCase().includes(term.trim().toLowerCase()),
      ),
  );
  const items = products
    .map((p) => ({ p, qty: cart[p.id] || 0 }))
    .filter((item) => item.qty > 0);
  const total = items.reduce(
    (sum, { p, qty }) => sum + p.selling_price * qty,
    0,
  );
  const count = items.reduce((sum, item) => sum + item.qty, 0);

  const initials =
    user.name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase() || "KS";

  const currentPage = opsView
    ? opsLabels[opsView]
    : viewingDrafts
    ? "Draf transaksi"
    : syncTab
      ? "Antrean sinkronisasi"
      : history
        ? "Riwayat transaksi"
        : paying
          ? "Pembayaran"
          : "Meja kasir";

  function closeMenu() {
    setMenuOpen(false);
    toggleRef.current?.focus();
  }

  function edit(next: typeof active) {
    if (locked.current) return;
    setActive(next);
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(next));
    } catch {
      notify("Keranjang hanya tersedia sampai tab dimuat ulang.", "error");
    }
  }
  function change(id: number, delta: number, stock: number) {
    edit({
      note,
      cart: {
        ...cart,
        [id]: Math.max(0, Math.min(stock, (cart[id] || 0) + delta)),
      },
    });
  }
  // Scanner USB-HID mengetik kode lalu Enter. Scan hanya menambah 1 ke keranjang, tidak pernah checkout (PRD 17.4).
  async function scan(code: string) {
    setUnknownCode("");
    const find = (list: typeof products) => {
      const exact = list.filter(
        (p) => p.barcodes.includes(code) || p.sku === code,
      );
      return (
        exact.find((p) => p.barcodes.includes(code)) ??
        exact.find((p) => p.conversion === 1) ??
        exact[0]
      );
    };
    const add = (hit: (typeof products)[number]) => {
      setTerm("");
      if ((cart[hit.id] || 0) >= hit.stock) {
        notify(`Stok ${hit.name} (${hit.unit}) tidak cukup.`, "error");
        return;
      }
      change(hit.id, 1, hit.stock);
      notify(`${hit.name} · ${hit.unit} ditambahkan.`);
    };
    const local = find(products);
    if (local) return add(local);
    try {
      const { data } = await apiJson<{
        data: { status: "found" | "not_found"; product?: { name: string } };
      }>(`/api/v1/catalog/scan-lookup?code=${encodeURIComponent(code)}`);
      if (data.status === "not_found") {
        setTerm("");
        setUnknownCode(code);
        return;
      }
      // Produk terdaftar tapi belum ada di katalog lokal: mungkin baru dibuat, muat ulang sekali.
      const fresh = find((await query.refetch()).data ?? []);
      if (fresh) return add(fresh);
      setTerm("");
      notify(
        `${data.product?.name ?? code} belum bisa dijual: harga belum ditetapkan atau produk nonaktif.`,
        "error",
      );
    } catch {
      notify("Barcode belum bisa diperiksa. Periksa koneksi lalu coba lagi.", "error");
    }
  }
  const scanRef = useRef(scan);
  useEffect(() => {
    scanRef.current = scan;
  });
  // Tangkap scanner walau fokus tidak di kolom pencarian (mis. setelah klik produk/tombol).
  // Kolom input lain dibiarkan; Enter hasil scan dicegah agar tidak "mengklik" tombol yang sedang fokus.
  useEffect(() => {
    if (!onRegister) return;
    const detect = createScanDetector((code) => void scanRef.current(code));
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=\"true\"]")) return;
      if (detect(event.key, event.timeStamp)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onRegister]);
  async function transfer(target?: CashierDraft) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    let staged = false;
    try {
      if (sessionStorage.getItem(`atk:cashier:${user.id}:payment`))
        throw new Error(
          "Periksa status pembayaran keranjang aktif terlebih dahulu.",
        );
      if (
        !query.isSuccess ||
        Object.keys(cart).some(
          (id) => cart[id] > 0 && !products.some((p) => p.id === Number(id)),
        )
      )
        throw new Error("Katalog belum lengkap. Keranjang tetap tersimpan.");
      if (
        target &&
        target.lines.some((line) => !products.some((p) => p.id === line.id))
      )
        throw new Error(
          "Sebagian produk draf sudah tidak tersedia. Draf tetap tersimpan.",
        );
      const parked = items.length ? newDraft(items, note) : null;
      if (!target && !parked) return;
      const next = target
        ? {
            note: target.note,
            cart: Object.fromEntries(
              target.lines.map((line) => [line.id, line.qty]),
            ),
          }
        : { note: "", cart: {} };
      await store.update((saved) => {
        if (target && !saved.some((d) => d.id === target.id))
          throw new Error("Draf ini sudah dibuka di tab lain.");
        const remaining = saved.filter((d) => d.id !== target?.id);
        sessionStorage.setItem(draftKey, JSON.stringify(next));
        staged = true;
        return parked ? [parked, ...remaining] : remaining;
      });
      setActive(next);
      if (target) setParams({});
      notify(
        target
          ? parked
            ? "Keranjang sebelumnya tersimpan. Draf dibuka."
            : "Draf dibuka di keranjang."
          : "Draf tersimpan. Keranjang siap untuk transaksi baru.",
      );
    } catch (error) {
      if (staged) sessionStorage.setItem(draftKey, JSON.stringify(active));
      notify(
        error instanceof Error && error.constructor === Error
          ? error.message
          : "Draf gagal diproses. Periksa penyimpanan browser.",
        "error",
      );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  const todayFormatted = new Date().toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <div className="cashier" lang="id">
      {menuOpen && (
        <div
          className="cash-sidebar-backdrop"
          aria-hidden="true"
          onClick={closeMenu}
        />
      )}
      <aside
        id="cashier-navigation"
        onKeyDown={(event) => {
          if (menuOpen && event.key === "Escape") closeMenu();
        }}
        className={`cash-rail ${menuOpen ? "is-open" : ""}`}
      >
        <div className="cash-rail-header">
          <Link
            to="/dashboard#catalog"
            onClick={() => setMenuOpen(false)}
            className="cash-brand"
          >
            <span className="cash-brand-mark">
              <ChartNoAxesCombined size={19} />
            </span>
            <span>
              ATK<span className="cash-brand-light">industry</span>
            </span>
          </Link>
          <button
            type="button"
            className="cash-mobile-close cash-icon-button"
            aria-label="Tutup navigasi"
            ref={closeRef}
            onClick={closeMenu}
          >
            <X size={18} />
          </button>
        </div>

        <p className="cash-nav-caption">Operasional</p>
        <nav aria-label="Navigasi kasir" className="cash-nav">
          <Link
            to="/dashboard#catalog"
            onClick={() => setMenuOpen(false)}
            aria-current={onRegister ? "page" : undefined}
          >
            <LayoutDashboard size={16} />
            <span>Meja kasir</span>
          </Link>
          <Link
            to="/dashboard?view=riwayat"
            onClick={() => setMenuOpen(false)}
            aria-current={history ? "page" : undefined}
          >
            <ReceiptText size={16} />
            <span>Riwayat</span>
          </Link>
          <Link
            to="/dashboard?view=draf"
            onClick={() => setMenuOpen(false)}
            aria-current={viewingDrafts ? "page" : undefined}
          >
            <Bookmark size={16} />
            <span>Draf</span>
            {store.drafts.length > 0 && (
              <small className="cash-nav-badge">{store.drafts.length}</small>
            )}
          </Link>
          <Link to="/dashboard#basket" onClick={() => setMenuOpen(false)}>
            <ShoppingBasket size={16} />
            <span>Keranjang</span>
            <small
              className={`cash-nav-badge ${count > 0 ? "is-active" : ""}`}
            >
              {count}
            </small>
          </Link>
        </nav>

        <p className="cash-nav-caption">Persediaan &amp; master data</p>
        <nav aria-label="Navigasi operasional toko" className="cash-nav">
          {(
            [
              ["pembelian", Truck],
              ["stok", ClipboardList],
              ["produk", Boxes],
              ["import", FileUp],
              ["restock", BellRing],
              ["biaya", Wallet],
            ] as const
          ).map(([view, Icon]) => (
            <Link
              key={view}
              to={`/dashboard?view=${view}`}
              onClick={() => setMenuOpen(false)}
              aria-current={opsView === view ? "page" : undefined}
            >
              <Icon size={16} />
              <span>{opsLabels[view]}</span>
            </Link>
          ))}
        </nav>

        <div className="cash-rail-bottom">
          <div className="cash-account">
            <span className="cash-avatar">{initials}</span>
            <span className="cash-account-name">
              <strong>{user.name}</strong>
              <small>Kasir</small>
            </span>
            <button
              type="button"
              className="cash-icon-button"
              onClick={onLogout}
              disabled={loggingOut}
              aria-label={loggingOut ? "Sedang keluar" : "Keluar dari akun"}
              title={loggingOut ? "Sedang keluar…" : "Keluar"}
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      <div className="cash-main">
        <header className="cash-top">
          <div className="cash-breadcrumb">
            <button
              type="button"
              className="cash-icon-button cash-mobile-toggle"
              aria-label={menuOpen ? "Tutup navigasi" : "Buka navigasi"}
              ref={toggleRef}
              aria-controls="cashier-navigation"
              aria-expanded={menuOpen}
              onClick={() => {
                setMenuOpen(!menuOpen);
                if (!menuOpen)
                  requestAnimationFrame(() => closeRef.current?.focus());
              }}
            >
              <Menu size={18} />
            </button>
            <nav className="cash-trail" aria-label="Lokasi halaman">
              <Link to="/dashboard#catalog">Toko ATK</Link>
              <ChevronRight size={13} aria-hidden="true" />
              <strong aria-current="page">{currentPage}</strong>
            </nav>
          </div>
          <div className="cash-top-actions">
            <span className="cash-status-pill">
              <i aria-hidden="true" />
              POS aktif
            </span>
            {onRegister && (
              <a href="#basket" className="cash-section-link">
                Transaksi aktif ({count})
                <ArrowDown size={14} aria-hidden="true" />
              </a>
            )}
          </div>
        </header>

        <main id="main-content" className="cash-body">
          {opsView === "pembelian" ? (
            <Purchasing />
          ) : opsView === "stok" ? (
            <StockAdjustment />
          ) : opsView === "produk" ? (
            <CatalogAdmin />
          ) : opsView === "import" ? (
            <CatalogImport />
          ) : opsView === "restock" ? (
            <Restock />
          ) : opsView === "biaya" ? (
            <Expenses />
          ) : viewingDrafts ? (
            <Drafts
              drafts={store.drafts}
              hasCart={Object.values(cart).some((q) => q > 0)}
              ready={query.isSuccess}
              busy={busy}
              unavailable={store.unavailable}
              onResume={transfer}
            />
          ) : history ? (
            <History user={user} />
          ) : paying ? (
            <Payment
              userId={user.id}
              items={items}
              total={total}
              catalogReady={query.isSuccess}
              onBack={() => {
                setParams({});
                void query.refetch();
              }}
              onPaid={() => {
                setActive({ cart: {}, note: "" });
                sessionStorage.removeItem(draftKey);
                void query.refetch();
              }}
            />
          ) : (
            <div className="cash-content">
              <header className="cash-title">
                <div>
                  <p className="cash-eyebrow">POINT OF SALE KASIR</p>
                  <h1>Meja kasir</h1>
                  <p>
                    Pilih produk dari katalog atau pindai barcode untuk memulai
                    transaksi penjualan.
                  </p>
                </div>
                <span className="cash-date-pill">{todayFormatted}</span>
              </header>

              <section className="cash-stats" aria-label="Ringkasan kasir">
                {[
                  {
                    icon: Package,
                    label: "Produk aktif",
                    value: new Set(products.map((p) => p.productId)).size,
                    note: "SKU siap dijual pada katalog",
                    tone: "lime",
                  },
                  {
                    icon: BookOpen,
                    label: "Kategori",
                    value: categories.length,
                    note: "Kelompok barang tersedia",
                    tone: "neutral",
                  },
                  {
                    icon: ShoppingBasket,
                    label: "Item di keranjang",
                    value: count,
                    note:
                      count > 0
                        ? `Total sementara ${money.format(total)}`
                        : "Belum ada barang dipilih",
                    tone: "cream",
                  },
                ].map(({ icon: Icon, label, value, note: statNote, tone }) => (
                  <article key={label} className={`cash-stat ${tone}`}>
                    <div className="cash-stat-top">
                      <span className="cash-stat-icon">
                        <Icon size={18} />
                      </span>
                      <span className="cash-stat-label">{label}</span>
                    </div>
                    <strong className="cash-stat-value">
                      {query.data ? String(value) : "—"}
                    </strong>
                    <p>{statNote}</p>
                  </article>
                ))}
              </section>

              <div className="cash-work">
                <section id="catalog" className="cash-panel">
                  <div className="cash-panel-heading">
                    <div>
                      <h2>Katalog produk</h2>
                      <p>Klik kartu produk untuk menambahkan ke keranjang</p>
                    </div>
                    <span className="cash-count-pill">
                      {visible.length} produk
                    </span>
                  </div>

                  <label className="cash-search workspace-search">
                    <Search size={16} />
                    <input
                      aria-label="Cari produk"
                      placeholder="Cari nama produk, SKU, atau scan barcode"
                      value={term}
                      autoFocus
                      onChange={(e) => {
                        setTerm(e.target.value);
                        setUnknownCode("");
                      }}
                      onKeyDown={(e) => {
                        const code = term.trim();
                        if (e.key === "Enter" && code && !/s/.test(code)) {
                          e.preventDefault();
                          void scan(code);
                        }
                      }}
                    />
                    <Barcode size={18} />
                  </label>
                  {unknownCode && (
                    <p className="cash-catalog-state" role="alert">
                      Barcode <strong>{unknownCode}</strong> belum terdaftar.{" "}
                      <Link
                        to={`/dashboard?view=produk&barcode=${encodeURIComponent(unknownCode)}`}
                      >
                        Daftarkan produk baru
                      </Link>
                    </p>
                  )}

                  <div className="cash-tabs" role="group" aria-label="Kategori produk">
                    {["", ...categories].map((c) => (
                      <button
                        type="button"
                        key={c}
                        aria-pressed={category === c}
                        onClick={() => setCategory(c)}
                      >
                        {c || "Semua"}
                      </button>
                    ))}
                  </div>

                  {query.isPending ? (
                    <p className="cash-catalog-state" role="status">
                      Memuat katalog…
                    </p>
                  ) : query.isError ? (
                    <div className="cash-catalog-error">
                      <p role="alert">Gagal memuat katalog produk.</p>
                      <button
                        type="button"
                        className="cash-retry-btn"
                        onClick={() => query.refetch()}
                      >
                        Coba lagi
                      </button>
                    </div>
                  ) : !visible.length ? (
                    <p className="cash-catalog-state">
                      Produk tidak ditemukan. Coba kata kunci atau kategori lain.
                    </p>
                  ) : (
                    <div className="cash-grid">
                      {visible.map((p) => {
                        const code = p.sku.split("-")[0] as keyof typeof marks;
                        const Mark = marks[code] ?? Package;
                        const inCart = cart[p.id] || 0;
                        return (
                          <button
                            type="button"
                            key={p.id}
                            className={`cash-product ${inCart > 0 ? "is-selected" : ""}`}
                            onClick={() => change(p.id, 1, p.stock)}
                            disabled={inCart >= p.stock}
                            aria-label={`Tambah ${p.name}`}
                          >
                            <span
                              className={`cash-art tone-${Math.max(0, categories.indexOf(p.category ?? "")) % 4}`}
                            >
                              <small>{p.sku}</small>
                              {inCart > 0 && (
                                <span className="cash-in-cart">×{inCart}</span>
                              )}
                              <Mark size={40} strokeWidth={1.35} />
                            </span>
                            <strong>{p.name}</strong>
                            <small>
                              Stok {p.stock} · {p.unit}
                            </small>
                            <span className="cash-price">
                              <span>{money.format(p.selling_price)}</span>
                              <span className="cash-add-icon" aria-hidden="true">
                                <Plus size={15} />
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section id="basket" className="cash-panel cash-basket">
                  <div className="cash-panel-heading cash-basket-heading">
                    <div>
                      <h2>
                        <ReceiptText size={17} /> Transaksi aktif
                      </h2>
                      <p>Ringkasan belanja pelanggan saat ini</p>
                    </div>
                    <span className="cash-count-pill">{count} item</span>
                  </div>

                  {items.length ? (
                    <ul>
                      {items.map(({ p, qty }) => (
                        <li key={p.id}>
                          <div className="cash-basket-item-top">
                            <strong>{p.name}</strong>
                            <b>{money.format(p.selling_price * qty)}</b>
                          </div>
                          <div className="cash-basket-item-row">
                            <span>
                              {money.format(p.selling_price)} / {p.unit}
                            </span>
                            <div className="cash-qty-control">
                              <button
                                type="button"
                                aria-label={`Kurangi ${p.name}`}
                                onClick={() => change(p.id, -1, p.stock)}
                              >
                                <Minus size={13} />
                              </button>
                              <span className="cash-qty-value">{qty}</span>
                              <button
                                type="button"
                                disabled={qty >= p.stock}
                                aria-label={`Tambah jumlah ${p.name}`}
                                onClick={() => change(p.id, 1, p.stock)}
                              >
                                <Plus size={13} />
                              </button>
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="cash-empty">
                      <span className="cash-empty-icon">
                        <ShoppingBasket size={24} strokeWidth={1.5} />
                      </span>
                      <strong>Keranjang masih kosong</strong>
                      <span>Pilih produk dari katalog untuk menambahkan.</span>
                    </div>
                  )}

                  <footer>
                    <div
                      className={`cash-total-box ${items.length > 0 ? "is-filled" : ""}`}
                    >
                      <span>TOTAL · {count} ITEM</span>
                      <strong>{money.format(total)}</strong>
                    </div>

                    <button
                      type="button"
                      className="cash-primary-btn"
                      disabled={busy || !items.length || !query.isSuccess}
                      onClick={() => {
                        try {
                          sessionStorage.setItem(
                            draftKey,
                            JSON.stringify(active),
                          );
                          setParams({ view: "pembayaran" });
                        } catch {
                          notify("Keranjang gagal disimpan.", "error");
                        }
                      }}
                    >
                      Lanjut ke pembayaran
                    </button>

                    {items.length > 0 && (
                      <label className="draft-input">
                        <span>Catatan draf (opsional)</span>
                        <input
                          maxLength={120}
                          value={note}
                          placeholder="Nama pelanggan atau penanda"
                          onChange={(e) => edit({ cart, note: e.target.value })}
                        />
                      </label>
                    )}

                    <button
                      type="button"
                      className="cash-secondary"
                      disabled={
                        busy ||
                        !items.length ||
                        !query.isSuccess ||
                        store.unavailable
                      }
                      onClick={() => transfer()}
                    >
                      <Bookmark size={15} /> Simpan draf
                    </button>

                    <Link className="draft-list-link" to="/dashboard?view=draf">
                      Lihat draf tersimpan ({store.drafts.length})
                    </Link>
                  </footer>
                </section>
              </div>
            </div>
          )}
        </main>

        <footer className="cash-footer">
          <span>© 2026 ATK INDUSTRY · DASHBOARD KASIR</span>
          <span>POINT OF SALE TOKO</span>
        </footer>
      </div>
    </div>
  );
}
