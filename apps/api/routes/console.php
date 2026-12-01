<?php

use App\Models\Role;
use App\Models\User;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Artisan::command('account:set {role : owner atau cashier} {username} {name}', function (
    string $role,
    string $username,
    string $name,
) {
    $roleModel = Role::where('code', $role)->whereIn('code', ['owner', 'cashier'])->first();
    if ($roleModel === null) {
        $this->error('Role harus owner atau cashier, dan RbacSeeder sudah dijalankan.');

        return 1;
    }

    // Satu role hanya punya satu akun: kalau sudah ada, akun itu yang diperbarui.
    $user = $roleModel->users()->first() ?? new User;

    if (User::where('username', $username)->whereKeyNot($user->getKey())->exists()) {
        $this->error("Username {$username} sudah dipakai akun lain.");

        return 1;
    }

    $password = (string) $this->secret('Password baru (min. 8 karakter)');
    $confirmation = (string) $this->secret('Ulangi password');
    if (mb_strlen($password) < 8 || $password !== $confirmation) {
        $this->error('Password kurang dari 8 karakter atau tidak sama.');

        return 1;
    }

    DB::transaction(function () use ($user, $username, $name, $password, $roleModel) {
        $user->fill([
            'username' => $username,
            'name' => $name,
            'password' => $password,
            'is_active' => true,
        ])->save();
        $user->roles()->sync([$roleModel->id]);
    });

    $this->info("Akun {$role} sekarang: {$username}");

    return 0;
})->purpose('Buat atau ganti satu-satunya akun owner/kasir');
