<?php

namespace Tests\Feature;

use App\Models\Product;
use App\Models\Unit;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CatalogScanLookupTest extends TestCase
{
    use RefreshDatabase;

    public function test_scan_resolves_barcode_unit_sku_and_unknown_code(): void
    {
        $pcs = Unit::create(['code' => 'PCS', 'name' => 'Pieces', 'is_active' => true]);
        $pak = Unit::create(['code' => 'PAK', 'name' => 'Pak', 'is_active' => true]);
        $product = Product::create(['sku' => 'ATK-001', 'name' => 'Pulpen', 'is_active' => true]);
        $base = $product->productUnits()->create(['unit_id' => $pcs->id, 'conversion_to_base' => 1,
            'selling_price' => 3000, 'is_base' => true, 'is_active' => true]);
        $pack = $product->productUnits()->create(['unit_id' => $pak->id, 'conversion_to_base' => 12,
            'selling_price' => 33000, 'is_base' => false, 'is_active' => true]);
        $product->barcodes()->create(['barcode' => '08990001', 'product_unit_id' => null, 'is_primary' => true]);
        $product->barcodes()->create(['barcode' => '08990012', 'product_unit_id' => $pack->id, 'is_primary' => false]);
        $this->actingAs(User::factory()->create());
        $scan = fn (string $code) => $this->getJson('/api/v1/catalog/scan-lookup?code='.urlencode($code))->assertOk();

        // Nol di depan tetap utuh; barcode tanpa satuan jatuh ke satuan dasar.
        $scan('08990001')->assertJsonPath('data.status', 'found')
            ->assertJsonPath('data.matched_by', 'barcode')
            ->assertJsonPath('data.product_unit_id', $base->id)
            ->assertJsonPath('data.product.sku', 'ATK-001');
        $scan('08990012')->assertJsonPath('data.product_unit_id', $pack->id);
        $scan('ATK-001')->assertJsonPath('data.matched_by', 'sku')->assertJsonPath('data.product_unit_id', $base->id);
        $scan('8990001')->assertJsonPath('data.status', 'not_found')->assertJsonPath('data.scanned_code', '8990001');
        $this->assertDatabaseCount('products', 1);

        $this->getJson('/api/v1/catalog/scan-lookup')->assertUnprocessable();
    }

    public function test_guest_cannot_scan(): void
    {
        $this->getJson('/api/v1/catalog/scan-lookup?code=1')->assertUnauthorized();
    }
}
