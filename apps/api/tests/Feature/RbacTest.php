<?php

namespace Tests\Feature;

use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Route;
use Tests\TestCase;

class RbacTest extends TestCase
{
    use RefreshDatabase;

    public function test_seeder_makes_cashier_operator_and_owner_monitor_only(): void
    {
        Role::create(['name' => 'Manager', 'code' => 'manager']);
        $this->seed(RbacSeeder::class);
        // Seeder kedua mensimulasikan database lama yang owner-nya masih punya izin tulis.
        $ownerId = Role::where('code', 'owner')->value('id');
        Role::find($ownerId)->permissions()->syncWithoutDetaching(
            Permission::where('code', 'product.create')->pluck('id')
        );
        $this->seed(RbacSeeder::class);

        $cashier = User::factory()->create();
        $cashier->roles()->attach(Role::where('code', 'cashier')->value('id'));
        $owner = User::factory()->create();
        $owner->roles()->attach($ownerId);

        $this->assertSame(['cashier', 'owner'], Role::orderBy('code')->pluck('code')->all());
        foreach (Permission::where('code', '!=', 'company_profile.update')->pluck('code') as $code) {
            $this->assertTrue($cashier->hasPermission($code), $code);
        }
        $this->assertFalse($cashier->hasPermission('company_profile.update'));
        foreach (['purchase.invoice.view', 'report.sales.view', 'report.profit.view', 'inventory.planning.view', 'company_profile.update'] as $code) {
            $this->assertTrue($owner->hasPermission($code), $code);
        }
        $this->assertFalse($owner->hasPermission('expense.manage'));
        $this->assertFalse($owner->hasPermission('inventory.planning.manage'));
        $this->assertFalse($owner->hasPermission('product.create'));
        $this->assertFalse($owner->hasPermission('sale.create'));
    }

    public function test_user_can_have_roles(): void
    {
        $user = User::factory()->create();

        $role = Role::create([
            'name' => 'Owner',
            'code' => 'owner',
        ]);

        $user->roles()->attach($role->id);

        $this->assertTrue(
            $user->fresh()->roles->contains('code', 'owner')
        );
    }

    public function test_role_can_have_permissions(): void
    {
        $role = Role::create([
            'name' => 'Owner',
            'code' => 'owner',
        ]);

        $permission = Permission::create([
            'name' => 'View Product',
            'code' => 'product.view',
        ]);

        $role->permissions()->attach($permission->id);

        $this->assertTrue(
            $role->fresh()->permissions->contains(
                'code',
                'product.view'
            )
        );
    }

    public function test_user_has_role_helper_works(): void
    {
        $user = User::factory()->create();

        $role = Role::create([
            'name' => 'Owner',
            'code' => 'owner',
        ]);

        $user->roles()->attach($role->id);

        $this->assertTrue($user->hasRole('owner'));
        $this->assertFalse($user->hasRole('cashier'));
    }

    public function test_user_has_permission_through_role(): void
    {
        $user = User::factory()->create();

        $role = Role::create([
            'name' => 'Owner',
            'code' => 'owner',
        ]);

        $permission = Permission::create([
            'name' => 'View Product',
            'code' => 'product.view',
        ]);

        $role->permissions()->attach($permission->id);
        $user->roles()->attach($role->id);

        $this->assertTrue(
            $user->hasPermission('product.view')
        );

        $this->assertFalse(
            $user->hasPermission('product.delete')
        );
    }

    public function test_me_endpoint_returns_roles_and_permissions(): void
    {
        $user = User::factory()->create([
            'username' => 'owner',
        ]);

        $role = Role::create([
            'name' => 'Owner',
            'code' => 'owner',
        ]);

        $viewPermission = Permission::create([
            'name' => 'View Product',
            'code' => 'product.view',
        ]);

        $createPermission = Permission::create([
            'name' => 'Create Product',
            'code' => 'product.create',
        ]);

        $role->permissions()->attach([
            $viewPermission->id,
            $createPermission->id,
        ]);

        $user->roles()->attach($role->id);

        $response = $this
            ->actingAs($user)
            ->getJson('/api/v1/me');

        $response
            ->assertOk()
            ->assertJsonPath(
                'data.user.username',
                'owner'
            )
            ->assertJsonCount(
                1,
                'data.user.roles'
            )
            ->assertJsonCount(
                2,
                'data.user.permissions'
            );

        $roles = $response->json('data.user.roles');
        $permissions = $response->json(
            'data.user.permissions'
        );

        $this->assertContains('owner', $roles);

        $this->assertContains(
            'product.view',
            $permissions
        );

        $this->assertContains(
            'product.create',
            $permissions
        );
    }

    public function test_each_role_has_one_account_and_each_account_one_role(): void
    {
        $owner = Role::create(['name' => 'Owner', 'code' => 'owner']);
        $cashier = Role::create(['name' => 'Kasir', 'code' => 'cashier']);

        $ownerUser = User::factory()->create();
        $ownerUser->roles()->attach($owner->id);

        try {
            $ownerUser->roles()->attach($cashier->id);
            $this->fail('Satu akun tidak boleh punya dua role.');
        } catch (QueryException) {
        }

        try {
            User::factory()->create()->roles()->attach($owner->id);
            $this->fail('Satu role tidak boleh dipakai dua akun.');
        } catch (QueryException) {
        }

        $this->assertDatabaseCount('user_roles', 1);
    }

    public function test_user_with_permission_can_access_protected_route(): void
    {
        Route::middleware([
            'auth:sanctum',
            'permission:product.view',
        ])->get('/test-permission', function () {
            return response()->json([
                'message' => 'Allowed.',
            ]);
        });

        $user = User::factory()->create();

        $role = Role::create([
            'name' => 'Owner',
            'code' => 'owner',
        ]);

        $permission = Permission::create([
            'name' => 'View Product',
            'code' => 'product.view',
        ]);

        $role->permissions()->attach($permission->id);
        $user->roles()->attach($role->id);

        $response = $this
            ->actingAs($user)
            ->getJson('/test-permission');

        $response
            ->assertOk()
            ->assertJson([
                'message' => 'Allowed.',
            ]);
    }

    public function test_user_without_permission_cannot_access_protected_route(): void
    {
        Route::middleware([
            'auth:sanctum',
            'permission:product.view',
        ])->get('/test-permission-denied', function () {
            return response()->json([
                'message' => 'Allowed.',
            ]);
        });

        $user = User::factory()->create();

        $response = $this
            ->actingAs($user)
            ->getJson('/test-permission-denied');

        $response
            ->assertForbidden()
            ->assertJson([
                'message' => 'Forbidden.',
            ]);
    }

    public function test_guest_cannot_access_permission_protected_route(): void
    {
        Route::middleware([
            'auth:sanctum',
            'permission:product.view',
        ])->get('/test-permission-guest', function () {
            return response()->json([
                'message' => 'Allowed.',
            ]);
        });

        $response = $this->getJson('/test-permission-guest');

        $response->assertUnauthorized();
    }
}
