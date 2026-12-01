<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // Sistem POS ini hanya punya satu akun owner dan satu akun kasir.
    public function up(): void
    {
        $conflicts = collect(['user_id', 'role_id'])
            ->flatMap(fn (string $column) => DB::table('user_roles')
                ->select($column)
                ->groupBy($column)
                ->havingRaw('count(*) > 1')
                ->pluck($column)
                ->map(fn ($id) => "{$column}={$id}"));

        // Tidak menghapus otomatis: salah pilih bisa mengunci akun owner yang asli.
        if ($conflicts->isNotEmpty()) {
            throw new RuntimeException(
                'Tabel user_roles masih punya akun/role ganda ('
                .$conflicts->implode(', ')
                .'). Sisakan satu akun owner dan satu akun kasir, lalu jalankan migrate lagi.'
            );
        }

        Schema::table('user_roles', function (Blueprint $table) {
            $table->unique('user_id');
            $table->unique('role_id');
        });
    }

    public function down(): void
    {
        // MySQL butuh index pengganti untuk foreign key role_id sebelum unique dihapus.
        Schema::table('user_roles', function (Blueprint $table) {
            $table->index('role_id');
        });

        Schema::table('user_roles', function (Blueprint $table) {
            $table->dropUnique(['user_id']);
            $table->dropUnique(['role_id']);
        });
    }
};
