<?php

namespace Tests\Feature;

use App\Models\Permission;
use App\Models\Role;
use App\Models\Terminal;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class TerminalApiTest extends TestCase
{
    use RefreshDatabase;

    private function userWithPermission(string $code): User
    {
        $user = User::factory()->create();
        $role = Role::create(['name' => 'Kasir', 'code' => 'cashier']);
        $permission = Permission::create(['name' => $code, 'code' => $code]);
        $role->permissions()->attach($permission->id);
        $user->roles()->attach($role->id);

        return $user;
    }

    public function test_user_without_permission_cannot_register_terminal(): void
    {
        $this->actingAs(User::factory()->create())
            ->postJson('/api/v1/terminals', [
                'terminal_uuid' => Str::uuid()->toString(),
                'name' => 'Kasir Liar',
            ])
            ->assertForbidden();

        $this->assertDatabaseCount('terminals', 0);
    }

    public function test_authenticated_user_can_list_terminals(): void
    {
        $user = User::factory()->create();

        $terminal = Terminal::create([
            'terminal_uuid' => Str::uuid()->toString(),
            'name' => 'Kasir Utama',
            'device_name' => 'POS-01',
        ]);

        $response = $this
            ->actingAs($user)
            ->getJson('/api/v1/terminals');

        $response
            ->assertOk()
            ->assertJsonCount(1, 'data')
            // POST /sales butuh terminal_id, jadi kasir harus bisa membaca id ini.
            ->assertJsonPath('data.0.id', $terminal->id)
            ->assertJsonPath(
                'data.0.name',
                'Kasir Utama'
            )
            ->assertJsonPath(
                'data.0.device_name',
                'POS-01'
            )
            ->assertJsonPath(
                'data.0.is_active',
                true
            );
    }

    public function test_user_with_permission_can_register_terminal(): void
    {
        $user = $this->userWithPermission('terminal.create');

        $terminalUuid = Str::uuid()->toString();

        $response = $this
            ->actingAs($user)
            ->postJson('/api/v1/terminals', [
                'terminal_uuid' => $terminalUuid,
                'name' => 'Kasir Utama',
                'device_name' => 'POS-01',
            ]);

        $response
            ->assertCreated()
            ->assertJsonPath(
                'data.terminal_uuid',
                $terminalUuid
            )
            ->assertJsonPath(
                'data.name',
                'Kasir Utama'
            )
            ->assertJsonPath(
                'data.device_name',
                'POS-01'
            )
            ->assertJsonPath(
                'data.is_active',
                true
            )
            ->assertJsonPath(
                'data.last_seen_at',
                null
            );

        $this->assertDatabaseHas('terminals', [
            'terminal_uuid' => $terminalUuid,
            'name' => 'Kasir Utama',
            'device_name' => 'POS-01',
            'is_active' => true,
        ]);
    }

    public function test_terminal_uuid_must_be_valid_uuid(): void
    {
        $user = $this->userWithPermission('terminal.create');

        $response = $this
            ->actingAs($user)
            ->postJson('/api/v1/terminals', [
                'terminal_uuid' => 'bukan-uuid',
                'name' => 'Kasir Utama',
            ]);

        $response
            ->assertUnprocessable()
            ->assertJsonValidationErrors([
                'terminal_uuid',
            ]);
    }

    public function test_terminal_uuid_must_be_unique(): void
    {
        $user = $this->userWithPermission('terminal.create');

        $terminalUuid = Str::uuid()->toString();

        Terminal::create([
            'terminal_uuid' => $terminalUuid,
            'name' => 'Kasir Lama',
        ]);

        $response = $this
            ->actingAs($user)
            ->postJson('/api/v1/terminals', [
                'terminal_uuid' => $terminalUuid,
                'name' => 'Kasir Baru',
            ]);

        $response
            ->assertUnprocessable()
            ->assertJsonValidationErrors([
                'terminal_uuid',
            ]);
    }

    public function test_guest_cannot_list_terminals(): void
    {
        $response = $this->getJson(
            '/api/v1/terminals'
        );

        $response->assertUnauthorized();
    }

    public function test_guest_cannot_register_terminal(): void
    {
        $response = $this->postJson(
            '/api/v1/terminals',
            [
                'terminal_uuid' => Str::uuid()->toString(),
                'name' => 'Kasir Utama',
            ]
        );

        $response->assertUnauthorized();
    }
}
