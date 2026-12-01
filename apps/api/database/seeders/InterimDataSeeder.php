<?php

namespace Database\Seeders;

use App\Actions\Purchasing\CreateProductSupplierAction;
use App\Actions\Purchasing\CreatePurchaseAction;
use App\Actions\Purchasing\ReceivePurchaseAction;
use App\Actions\Sales\CreateSaleAction;
use App\Models\Category;
use App\Models\CompanyProfile;
use App\Models\Product;
use App\Models\Role;
use App\Models\Sale;
use App\Models\Supplier;
use App\Models\Terminal;
use App\Models\Unit;
use Illuminate\Database\Seeder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * Data sementara untuk fitur peramalan, dari data-sementara/Perhitungan Persediaan .xlsx.
 * Total unit terjual per kategori per bulan sama persis dengan spreadsheet;
 * produk, harga, dan supplier dibuat menyesuaikan karena tidak ada di sumber.
 */
class InterimDataSeeder extends Seeder
{
    /** Jam operasional toko dalam WIB; database menyimpan UTC. */
    private const STORE_TIMEZONE = 'Asia/Jakarta';

    /** @var array<int, int> stok berjalan per product_unit_id (semua dalam PCS) */
    private array $stock = [];

    /** Sheet "Pola Permintaan" (Seragam, Nov 2024 - Okt 2026). */
    public const UNIFORM_MONTHLY_UNITS = [
        '2024-11' => 305, '2024-12' => 345,
        '2025-01' => 250, '2025-02' => 240, '2025-03' => 260, '2025-04' => 250,
        '2025-05' => 280, '2025-06' => 500, '2025-07' => 1200, '2025-08' => 600,
        '2025-09' => 350, '2025-10' => 300, '2025-11' => 280, '2025-12' => 320,
        '2026-01' => 275, '2026-02' => 265, '2026-03' => 285, '2026-04' => 275,
        '2026-05' => 305, '2026-06' => 525, '2026-07' => 1225, '2026-08' => 625,
        '2026-09' => 375, '2026-10' => 325,
    ];

    /** Sheet "ATK" (dipakai pada perhitungan Moving Average di studi kasus). */
    public const ATK_MONTHLY_UNITS = [
        '2025-11' => 815, '2025-12' => 835,
        '2026-01' => 815, '2026-02' => 825, '2026-03' => 820, '2026-04' => 840,
        '2026-05' => 825, '2026-06' => 835, '2026-07' => 850, '2026-08' => 820,
        '2026-09' => 840, '2026-10' => 830,
    ];

    /** [sku, nama, ukuran, warna, harga jual, harga beli, bobot penjualan, supplier] */
    private const PRODUCTS = [
        'Seragam' => [
            ['SRG-SD-KMJ', 'Kemeja Putih SD', 'M', 'Putih', 65000, 42000, 24, 'SUP-SRG'],
            ['SRG-SD-CLN', 'Celana Merah SD', 'M', 'Merah', 60000, 39000, 15, 'SUP-SRG'],
            ['SRG-SD-ROK', 'Rok Merah SD', 'M', 'Merah', 60000, 39000, 11, 'SUP-SRG'],
            ['SRG-SMP-KMJ', 'Kemeja Putih SMP', 'L', 'Putih', 75000, 49000, 14, 'SUP-SRG'],
            ['SRG-SMP-CLN', 'Celana Biru SMP', 'L', 'Biru', 70000, 46000, 9, 'SUP-SRG'],
            ['SRG-SMP-ROK', 'Rok Biru SMP', 'L', 'Biru', 70000, 46000, 8, 'SUP-SRG'],
            ['SRG-SMA-KMJ', 'Kemeja Putih SMA', 'L', 'Putih', 85000, 56000, 7, 'SUP-SRG'],
            ['SRG-SMA-CLN', 'Celana Abu-abu SMA', 'L', 'Abu-abu', 80000, 53000, 5, 'SUP-SRG'],
            ['SRG-DSI', 'Dasi Sekolah', null, null, 15000, 8000, 4, 'SUP-SRG'],
            ['SRG-TPI', 'Topi Sekolah', null, null, 20000, 11000, 3, 'SUP-SRG'],
        ],
        'ATK' => [
            ['ATK-BKU-38', 'Buku Tulis 38 Lembar', null, null, 4000, 2800, 24, 'SUP-ATK'],
            ['ATK-PLP-HTM', 'Pulpen Hitam', null, 'Hitam', 3500, 2200, 20, 'SUP-ATK'],
            ['ATK-PSL-2B', 'Pensil 2B', null, null, 3000, 1800, 15, 'SUP-ATK'],
            ['ATK-PHP', 'Penghapus', null, 'Putih', 2000, 1100, 8, 'SUP-MTR'],
            ['ATK-SPD-HTM', 'Spidol Hitam', null, 'Hitam', 8000, 5200, 7, 'SUP-ATK'],
            ['ATK-PGR-30', 'Penggaris 30 cm', null, null, 5000, 3000, 5, 'SUP-MTR'],
            ['ATK-MAP', 'Map Plastik', null, null, 3000, 1700, 6, 'SUP-MTR'],
            ['ATK-LEM', 'Lem Stik', null, null, 6000, 3800, 5, 'SUP-MTR'],
            ['ATK-TPX', 'Tip-Ex Cair', null, 'Putih', 7000, 4500, 5, 'SUP-ATK'],
            ['ATK-SMP-CKL', 'Sampul Buku Cokelat', null, 'Cokelat', 1000, 500, 5, 'SUP-MTR'],
        ],
    ];

    private const SUPPLIERS = [
        ['SUP-SRG', 'CV Seragam Nusantara', 'Jl. Pasar Baru No. 12', 'Bandung', '022-4201234'],
        ['SUP-ATK', 'PT Sinar Alat Tulis', 'Jl. Mangga Dua Raya No. 8', 'Jakarta', '021-6123456'],
        ['SUP-MTR', 'UD Mitra Stationery', 'Jl. Kembang Jepun No. 45', 'Surabaya', '031-3534567'],
    ];

    public function run(
        CreateProductSupplierAction $createProductSupplier,
        CreatePurchaseAction $createPurchase,
        ReceivePurchaseAction $receivePurchase,
        CreateSaleAction $createSale,
    ): void {
        if (! app()->environment(['local', 'testing'])) {
            return;
        }

        if (Sale::query()->exists()) {
            throw new RuntimeException('Data sementara hanya untuk database tanpa transaksi. Jalankan migrate:fresh dulu.');
        }

        $this->call([RbacSeeder::class, LocalAdminSeeder::class]);

        $cashierId = Role::where('code', 'cashier')->firstOrFail()->users()->value('users.id')
            ?? throw new RuntimeException('Akun kasir belum ada.');

        CompanyProfile::query()->firstOrNew()->fill([
            'name' => 'Toko Insan Seragam & ATK',
            'address' => 'Jl. Pendidikan No. 17',
            'phone' => '0812-3456-7890',
        ])->save();

        $terminal = Terminal::firstOrCreate(
            ['name' => 'Kasir Utama'],
            ['terminal_uuid' => (string) Str::uuid(), 'device_name' => 'POS-01', 'is_active' => true],
        );

        $pcs = Unit::firstOrCreate(['code' => 'PCS'], ['name' => 'Pieces', 'is_active' => true]);

        $suppliers = collect(self::SUPPLIERS)->mapWithKeys(fn (array $s) => [
            $s[0] => Supplier::firstOrCreate(['code' => $s[0]], [
                'name' => $s[1], 'address' => $s[2], 'city' => $s[3], 'phone' => $s[4], 'is_active' => true,
            ]),
        ]);

        // Katalog per kategori: product_unit_id => [product_supplier_id, supplier_id, harga beli, harga jual, bobot]
        $catalog = [];
        // Produk tercatat ada sejak tengah malam bulan pertama, agar perencanaan stok boleh memakai seluruh riwayat penjualan.
        $firstMonth = min(array_key_first(self::UNIFORM_MONTHLY_UNITS), array_key_first(self::ATK_MONTHLY_UNITS));
        Carbon::setTestNow(Carbon::parse("{$firstMonth}-01 00:00:00", self::STORE_TIMEZONE)->utc());
        foreach (self::PRODUCTS as $categoryName => $products) {
            $category = Category::firstOrCreate(['name' => $categoryName], ['is_active' => true]);

            foreach ($products as [$sku, $name, $size, $color, $price, $cost, $weight, $supplierCode]) {
                $product = Product::create([
                    'sku' => $sku, 'name' => $name, 'category_id' => $category->id,
                    'size' => $size, 'color' => $color, 'is_active' => true,
                ]);
                $unit = $product->productUnits()->create([
                    'unit_id' => $pcs->id, 'conversion_to_base' => 1,
                    'selling_price' => $price, 'is_base' => true, 'is_active' => true,
                ]);
                $product->barcodes()->create([
                    'barcode' => '899'.str_pad((string) $product->id, 10, '0', STR_PAD_LEFT),
                    'product_unit_id' => null, 'is_primary' => true,
                ]);
                $productSupplier = $createProductSupplier->execute($product->id, [
                    'supplier_id' => $suppliers[$supplierCode]->id,
                    'supplier_sku' => $supplierCode.'-'.$sku,
                    'last_purchase_price' => $cost,
                    'is_preferred' => true,
                    'is_active' => true,
                ]);

                $catalog[$categoryName][$unit->id] = [
                    'product_supplier_id' => $productSupplier->id,
                    'supplier_id' => $suppliers[$supplierCode]->id,
                    'cost' => $cost,
                    'price' => $price,
                    'weight' => $weight,
                ];
            }
        }

        Carbon::setTestNow();

        mt_srand(20261101); // deterministik: seed ulang menghasilkan data yang sama

        $months = array_unique([...array_keys(self::UNIFORM_MONTHLY_UNITS), ...array_keys(self::ATK_MONTHLY_UNITS)]);
        sort($months);

        try {
            foreach ($months as $month) {
                foreach (['Seragam' => self::UNIFORM_MONTHLY_UNITS, 'ATK' => self::ATK_MONTHLY_UNITS] as $categoryName => $series) {
                    if (! isset($series[$month])) {
                        continue;
                    }

                    $perUnit = self::distribute($series[$month], array_map(
                        fn (array $item) => $item['weight'],
                        $catalog[$categoryName],
                    ));

                    $this->restock($month, $catalog[$categoryName], $perUnit, $cashierId, $createPurchase, $receivePurchase);
                    $this->sell($month, $catalog[$categoryName], $perUnit, $terminal->id, $cashierId, $createSale);
                    foreach ($perUnit as $unitId => $sold) {
                        $this->stock[$unitId] -= $sold;
                    }
                }
            }
        } finally {
            Carbon::setTestNow();
        }
    }

    /**
     * Bagi total ke tiap kunci sesuai bobot; jumlah hasil selalu sama persis dengan total.
     *
     * @param  array<int, int>  $weights
     * @return array<int, int>
     */
    public static function distribute(int $total, array $weights): array
    {
        $sum = array_sum($weights);
        $shares = [];
        $remainders = [];
        foreach ($weights as $key => $weight) {
            $exact = $total * $weight / $sum;
            $shares[$key] = (int) floor($exact);
            $remainders[$key] = $exact - $shares[$key];
        }
        arsort($remainders);
        foreach (array_slice(array_keys($remainders), 0, $total - array_sum($shares)) as $key) {
            $shares[$key]++;
        }

        return $shares;
    }

    /** Beli di awal bulan hanya kekurangannya: kebutuhan bulan itu + cadangan 5-20%, dikurangi sisa stok. */
    private function restock(string $month, array $items, array $perUnit, int $userId, CreatePurchaseAction $create, ReceivePurchaseAction $receive): void
    {
        $date = Carbon::parse("{$month}-01 08:00:00", self::STORE_TIMEZONE)->utc();
        Carbon::setTestNow($date);

        foreach (collect($items)->groupBy('supplier_id', true) as $supplierId => $supplierItems) {
            $lines = [];
            foreach ($supplierItems as $unitId => $item) {
                $target = $perUnit[$unitId] + (int) ceil($perUnit[$unitId] * mt_rand(5, 20) / 100);
                $shortfall = $target - ($this->stock[$unitId] ?? 0);
                if ($shortfall <= 0) {
                    continue;
                }
                $this->stock[$unitId] = $target;
                $lines[] = [
                    'product_supplier_id' => $item['product_supplier_id'],
                    'product_unit_id' => $unitId,
                    'qty_ordered' => (string) $shortfall,
                    'purchase_price' => $item['cost'],
                ];
            }
            if ($lines === []) {
                continue;
            }

            $purchase = $create->execute([
                'supplier_id' => $supplierId,
                'supplier_invoice_number' => 'INV-'.str_replace('-', '', $month).'-'.$supplierId,
                'purchase_date' => $date->toDateString(),
                'items' => $lines,
            ], $userId);

            $receive->execute($purchase->id, [
                'received_at' => $date->copy()->addHours(2),
                'items' => $purchase->items->map(fn ($line) => [
                    'purchase_item_id' => $line->id,
                    'qty_received' => (string) $line->qty_ordered,
                ])->all(),
            ], $userId);
        }
    }

    /** Pecah kebutuhan per produk menjadi transaksi kecil yang tersebar di hari kerja bulan itu. */
    private function sell(string $month, array $items, array $perUnit, int $terminalId, int $userId, CreateSaleAction $create): void
    {
        $remaining = array_filter($perUnit);
        $start = Carbon::parse("{$month}-01", self::STORE_TIMEZONE);
        $days = $start->daysInMonth;
        $maxQty = $items === [] ? 1 : (max(array_column($items, 'price')) >= 15000 ? 3 : 6);

        $sales = [];
        while ($remaining !== []) {
            $lines = [];
            foreach ((array) array_rand($remaining, min(mt_rand(1, 4), count($remaining))) as $unitId) {
                $qty = min($remaining[$unitId], mt_rand(1, $maxQty));
                $lines[$unitId] = $qty;
                $remaining[$unitId] -= $qty;
            }
            $remaining = array_filter($remaining);
            $sales[] = $lines;
        }

        $dayTimes = [];
        foreach ($sales as $index => $lines) {
            $dayTimes[] = $start->copy()
                ->addDays((int) floor($index * $days / count($sales)))
                ->setTime(mt_rand(9, 20), mt_rand(0, 59), mt_rand(0, 59))
                ->utc();
        }
        usort($dayTimes, fn (Carbon $a, Carbon $b) => $a <=> $b);

        foreach ($sales as $index => $lines) {
            Carbon::setTestNow($dayTimes[$index]);
            $total = 0;
            $saleItems = [];
            foreach ($lines as $unitId => $qty) {
                $total += $qty * $items[$unitId]['price'];
                $saleItems[] = ['product_unit_id' => $unitId, 'quantity' => (string) $qty];
            }

            $create->execute([
                'client_reference' => (string) Str::uuid(),
                'terminal_id' => $terminalId,
                'items' => $saleItems,
                'payments' => [['payment_method' => mt_rand(1, 10) <= 7 ? 'CASH' : 'QRIS', 'amount' => $total]],
            ], $userId);
        }
    }
}
