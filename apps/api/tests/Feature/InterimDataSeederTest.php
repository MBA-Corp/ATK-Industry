<?php

namespace Tests\Feature;

use App\Models\User;
use Database\Seeders\InterimDataSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Tests\TestCase;

class InterimDataSeederTest extends TestCase
{
    use RefreshDatabase;

    public function test_distribute_keeps_exact_total(): void
    {
        $this->assertSame([1 => 5, 2 => 3, 3 => 2], InterimDataSeeder::distribute(10, [1 => 5, 2 => 3, 3 => 2]));
        $this->assertSame(1225, array_sum(InterimDataSeeder::distribute(1225, [24, 15, 11, 14, 9, 8, 7, 5, 4, 3])));
    }

    public function test_seeded_monthly_units_match_spreadsheet_and_stock_stays_positive(): void
    {
        $this->seed(InterimDataSeeder::class);

        $month = DB::connection()->getDriverName() === 'sqlite'
            ? "strftime('%Y-%m', sales.sold_at)"
            : "DATE_FORMAT(sales.sold_at, '%Y-%m')";

        $actual = DB::table('sale_items')
            ->join('sales', 'sales.id', '=', 'sale_items.sale_id')
            ->join('products', 'products.id', '=', 'sale_items.product_id')
            ->join('categories', 'categories.id', '=', 'products.category_id')
            ->where('sales.status', 'COMPLETED')
            ->selectRaw("categories.name as category, {$month} as month, SUM(sale_items.quantity) as units")
            ->groupBy('category', 'month')
            ->get()
            ->groupBy('category')
            ->map(fn ($rows) => $rows->mapWithKeys(fn ($r) => [$r->month => (int) round((float) $r->units)])->sortKeys()->all());

        $this->assertSame(InterimDataSeeder::UNIFORM_MONTHLY_UNITS, $actual['Seragam']);
        $this->assertSame(InterimDataSeeder::ATK_MONTHLY_UNITS, $actual['ATK']);

        $this->assertSame(0, DB::table('inventory_balances')->where('quantity_base', '<', 0)->count());
        $this->assertSame(20, DB::table('inventory_balances')->where('quantity_base', '>', 0)->count());
        // Pembelian hanya menutup kekurangan, jadi stok akhir = cadangan bulan terakhir saja.
        $this->assertLessThan(100, (float) DB::table('inventory_balances')->max('quantity_base'));
        $this->assertSame(3, DB::table('suppliers')->count());
        $this->assertSame(
            'Toko Insan Seragam & ATK',
            DB::table('company_profiles')->value('name')
        );

        // Produk ada sebelum penjualan pertama, jadi perencanaan stok bisa memakai riwayat sejak 2024-11-01.
        $this->assertSame('2024-10-31 17:00:00', (string) DB::table('products')->max('created_at'));
        $cashier = User::whereHas('roles', fn ($q) => $q->where('code', 'cashier'))->firstOrFail();
        $this->actingAs($cashier)->putJson('/api/v1/inventory/'.DB::table('products')->value('id').'/planning', [
            'history_from' => '2024-11-01', 'lead_time_days' => 3, 'demand_window_days' => 90,
            'minimum_history_days' => 30, 'quantity_step' => '1', 'minimum_stock' => null, 'maximum_stock' => null,
        ])->assertOk()->assertJsonPath('data.method', 'statistical');

        $this->expectException(RuntimeException::class);
        $this->seed(InterimDataSeeder::class);
    }
}
