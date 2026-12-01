<?php

namespace Tests\Feature;

use App\Models\Role;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** Payload di sini sama dengan yang dikirim menu operasional dashboard kasir. */
class CashierOperationsFlowTest extends TestCase
{
    use RefreshDatabase;

    public function test_cashier_runs_master_data_purchase_and_adjustment_flow(): void
    {
        Storage::fake('local');
        $this->seed(RbacSeeder::class);
        $cashier = User::factory()->create();
        $cashier->roles()->attach(Role::where('code', 'cashier')->value('id'));
        $this->actingAs($cashier);

        $categoryId = $this->postJson('/api/v1/categories', ['name' => 'Seragam'])->assertCreated()->json('data.id');
        $pcs = $this->postJson('/api/v1/units', ['code' => 'PCS', 'name' => 'Pieces'])->assertCreated()->json('data.id');
        $pak = $this->postJson('/api/v1/units', ['code' => 'PAK', 'name' => 'Pak isi 12'])->assertCreated()->json('data.id');
        $supplierId = $this->postJson('/api/v1/suppliers', [
            'code' => 'SUP-1', 'name' => 'CV Uji', 'address' => null, 'city' => 'Bandung', 'phone' => null, 'is_active' => true,
        ])->assertCreated()->json('data.id');

        $product = $this->postJson('/api/v1/products', [
            'sku' => 'SRG-1', 'name' => 'Kemeja', 'category_id' => $categoryId,
            'size' => 'M', 'color' => null, 'variant_label' => null, 'is_active' => true,
            'units' => [['unit_id' => $pcs, 'conversion_to_base' => 1, 'selling_price' => 65000, 'is_base' => true, 'is_active' => true]],
            'barcodes' => [['barcode' => '0899001', 'product_unit_id' => null, 'is_primary' => true]],
        ])->assertCreated()->json('data');

        // Edit mengirim ulang satuan & barcode lama beserta id-nya, plus satuan baru.
        $this->patchJson("/api/v1/products/{$product['id']}", [
            'sku' => 'SRG-1', 'name' => 'Kemeja Putih', 'category_id' => $categoryId,
            'size' => 'M', 'color' => 'Putih', 'variant_label' => null, 'is_active' => true,
            'units' => [
                ['id' => $product['units'][0]['id'], 'unit_id' => $pcs, 'conversion_to_base' => 1, 'selling_price' => 70000, 'is_base' => true, 'is_active' => true],
                ['unit_id' => $pak, 'conversion_to_base' => 12, 'selling_price' => 800000, 'is_base' => false, 'is_active' => true],
            ],
            'barcodes' => [['id' => $product['barcodes'][0]['id'], 'barcode' => '0899001', 'product_unit_id' => null, 'is_primary' => true]],
        ])->assertOk()
            ->assertJsonPath('data.name', 'Kemeja Putih')
            ->assertJsonCount(2, 'data.units')
            ->assertJsonPath('data.barcodes.0.barcode', '0899001');

        $linkId = $this->postJson("/api/v1/products/{$product['id']}/suppliers", [
            'supplier_id' => $supplierId, 'supplier_sku' => null, 'last_purchase_price' => 42000, 'is_preferred' => true,
        ])->assertCreated()->json('data.id');
        $this->patchJson("/api/v1/products/{$product['id']}/suppliers/{$linkId}", ['last_purchase_price' => 43000])->assertOk();

        $purchase = $this->postJson('/api/v1/purchases', [
            'supplier_id' => $supplierId, 'supplier_invoice_number' => null, 'purchase_date' => '2026-12-01',
            'operational_cost' => 15000, 'notes' => null,
            'items' => [['product_supplier_id' => $linkId, 'product_unit_id' => $product['units'][0]['id'], 'qty_ordered' => '20', 'purchase_price' => 43000]],
        ])->assertCreated()->json('data');

        $this->getJson('/api/v1/purchases?status=DRAFT')->assertOk()->assertJsonPath('data.0.id', $purchase['id']);

        // Barang datang kurang dari pesanan: stok mengikuti jumlah diterima.
        $this->postJson("/api/v1/purchases/{$purchase['id']}/receive", [
            'received_at' => '2026-12-01T03:00:00.000Z', 'notes' => null,
            'items' => [['purchase_item_id' => $purchase['items'][0]['id'], 'qty_received' => '18']],
        ])->assertOk()->assertJsonPath('data.status', 'RECEIVED');

        $this->post("/api/v1/purchases/{$purchase['id']}/invoice", [
            'invoice' => UploadedFile::fake()->create('faktur.pdf', 20, 'application/pdf'),
        ], ['Accept' => 'application/json'])->assertSuccessful();
        $this->getJson("/api/v1/purchases/{$purchase['id']}/invoice")->assertJsonPath('data.original_name', 'faktur.pdf');

        $this->postJson("/api/v1/inventory/{$product['id']}/adjustments", [
            'adjustment_type' => 'DAMAGE', 'product_unit_id' => $product['units'][0]['id'], 'quantity' => '2', 'reason' => 'Kemasan sobek',
        ])->assertCreated();
        $this->postJson("/api/v1/inventory/{$product['id']}/adjustments", [
            'adjustment_type' => 'STOCK_OPNAME', 'product_unit_id' => $product['units'][0]['id'], 'quantity' => '15', 'reason' => 'Opname',
        ])->assertCreated();

        $this->getJson("/api/v1/inventory/{$product['id']}")->assertJsonPath('data.quantity_base', '15.000000');
    }

    public function test_owner_cannot_run_operational_writes(): void
    {
        $this->seed(RbacSeeder::class);
        $owner = User::factory()->create();
        $owner->roles()->attach(Role::where('code', 'owner')->value('id'));

        $this->actingAs($owner)
            ->postJson('/api/v1/suppliers', ['code' => 'X', 'name' => 'X'])
            ->assertForbidden();
        $this->postJson('/api/v1/categories', ['name' => 'X'])->assertForbidden();
    }
}
