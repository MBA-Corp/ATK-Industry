<?php

namespace Tests\Feature;

use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Tests\TestCase;

class ReleaseAuthorizationTest extends TestCase
{
    use RefreshDatabase;

    public function test_owner_monitors_reports_but_cannot_write_and_permissions_stay_isolated(): void
    {
        $this->seed(RbacSeeder::class);
        $owner = User::factory()->create();
        $owner->roles()->attach(Role::where('code', 'owner')->sole());
        $salesOnly = User::factory()->create();
        $role = Role::create(['name' => 'Synthetic', 'code' => 'synthetic']);
        $salesOnly->roles()->attach($role);
        $role->permissions()->attach(Permission::where('code', 'report.sales.view')->sole());
        $range = '?date_from=2026-11-26&date_to=2026-11-26';
        $sales = '/api/v1/reports/sales';
        $finance = '/api/v1/reports/profit-loss';

        $this->actingAs($owner)->getJson($sales.$range)->assertOk();
        $this->getJson($finance.$range)->assertOk();
        $this->getJson('/api/v1/inventory/reorder-alerts')->assertOk();
        $this->postJson('/api/v1/expenses')->assertForbidden();
        $this->putJson('/api/v1/inventory/1/planning')->assertForbidden();
        $this->postJson('/api/v1/catalog-imports/preview')->assertForbidden();

        $this->actingAs($salesOnly)->getJson($sales.$range)->assertOk();
        $this->getJson($sales.'/export'.$range)->assertOk();
        $this->getJson($finance.$range)->assertForbidden();
        $this->getJson($finance.'/export'.$range)->assertForbidden();
        $this->getJson('/api/v1/inventory/reorder-alerts')->assertForbidden();
    }

    public function test_malformed_upload_cannot_create_catalog_or_import_audit_rows(): void
    {
        $this->seed(RbacSeeder::class);
        $cashier = User::factory()->create();
        $cashier->roles()->attach(Role::where('code', 'cashier')->sole());

        $this->actingAs($cashier)->postJson('/api/v1/catalog-imports/preview', [
            'conversion_mode' => 'to_base',
            'zero_price_policy' => 'disable_sales',
            'file' => UploadedFile::fake()->createWithContent('synthetic.xlsx', 'Not an Excel archive.'),
        ])->assertUnprocessable()->assertJsonValidationErrors('file');
        $this->assertDatabaseCount('products', 0);
        $this->assertDatabaseCount('catalog_imports', 0);
        $this->assertDatabaseCount('stock_movements', 0);
    }
}
