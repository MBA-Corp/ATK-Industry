<?php

namespace Tests\Feature;

use App\Models\Role;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use RuntimeException;
use Tests\TestCase;

class AccountSetCommandTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RbacSeeder::class);
    }

    public function test_creates_then_replaces_the_single_cashier_account(): void
    {
        $this->artisan('account:set cashier kasir1 "Kasir Satu"')
            ->expectsQuestion('Password baru (min. 8 karakter)', 'rahasia123')
            ->expectsQuestion('Ulangi password', 'rahasia123')
            ->assertSuccessful();

        $this->artisan('account:set cashier kasir2 "Kasir Dua"')
            ->expectsQuestion('Password baru (min. 8 karakter)', 'rahasia456')
            ->expectsQuestion('Ulangi password', 'rahasia456')
            ->assertSuccessful();

        $cashier = Role::where('code', 'cashier')->first();
        $this->assertSame(1, $cashier->users()->count());
        $user = $cashier->users()->first();
        $this->assertSame('kasir2', $user->username);
        $this->assertTrue(Hash::check('rahasia456', $user->password));
        $this->assertSame(1, User::count());
    }

    public function test_rejects_weak_or_mismatched_password(): void
    {
        $this->artisan('account:set owner pemilik Pemilik')
            ->expectsQuestion('Password baru (min. 8 karakter)', 'pendek')
            ->expectsQuestion('Ulangi password', 'pendek')
            ->assertFailed();

        $this->artisan('account:set owner pemilik Pemilik')
            ->expectsQuestion('Password baru (min. 8 karakter)', 'rahasia123')
            ->expectsQuestion('Ulangi password', 'rahasia999')
            ->assertFailed();

        $this->assertSame(0, User::count());
    }

    public function test_rejects_unknown_role_and_username_of_other_account(): void
    {
        $this->artisan('account:set manager x X')->assertFailed();

        $owner = User::factory()->create(['username' => 'pemilik']);
        $owner->roles()->attach(Role::where('code', 'owner')->value('id'));

        $this->artisan('account:set cashier pemilik Kasir')->assertFailed();
        $this->assertFalse($owner->fresh()->hasRole('cashier'));
    }

    public function test_migration_refuses_duplicate_role_assignments(): void
    {
        $migration = require database_path(
            'migrations/2026_12_01_100000_enforce_single_account_per_role.php'
        );
        $migration->down();

        $ownerId = Role::where('code', 'owner')->value('id');
        foreach (User::factory()->count(2)->create() as $user) {
            DB::table('user_roles')->insert(['user_id' => $user->id, 'role_id' => $ownerId]);
        }

        try {
            $migration->up();
            $this->fail('Migration harus menolak role ganda.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString("role_id={$ownerId}", $e->getMessage());
        }

        $this->assertSame(2, DB::table('user_roles')->count());
        $this->assertTrue(Schema::hasTable('user_roles'));
    }
}
