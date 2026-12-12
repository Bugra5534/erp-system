<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\SqlServerService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class AuthController extends Controller
{
    public function __construct(private readonly SqlServerService $sql) {}

    public function login(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'username' => ['required', 'string'],
            'password' => ['required', 'string'],
        ]);

        $safeUsername = str_replace("'", "''", trim($validated['username']));
        $rows = $this->sql->queryAssoc(
            "SELECT TOP 1 user_id, username, full_name, role_code, password_hash, is_active
             FROM dbo.app_user
             WHERE username = '{$safeUsername}'"
        );

        $user = $rows[0] ?? null;

        if (! $user || ! (bool) ($user['is_active'] ?? false)) {
            return response()->json([
                'message' => 'Geçersiz kullanıcı adı veya şifre.',
            ], 401);
        }

        $storedHash = (string) ($user['password_hash'] ?? '');
        if ($storedHash === '' || str_starts_with($storedHash, '!') || ! Hash::check($validated['password'], $storedHash)) {
            return response()->json([
                'message' => 'Geçersiz kullanıcı adı veya şifre.',
            ], 401);
        }

        $plainToken = Str::random(64);
        $tokenHash = hash('sha256', $plainToken);
        $ttl = now()->addHours(12);

        $sessionData = [
            'user_id' => (int) $user['user_id'],
            'username' => (string) $user['username'],
            'full_name' => (string) $user['full_name'],
            'role_code' => strtoupper((string) $user['role_code']),
        ];

        Cache::put("auth_token:{$tokenHash}", $sessionData, $ttl);

        return response()->json([
            'token_type' => 'Bearer',
            'token' => $plainToken,
            'expires_at' => $ttl->toIso8601String(),
            'user' => $sessionData,
        ]);
    }

    public function me(Request $request): JsonResponse
    {
        return response()->json([
            'user' => $request->attributes->get('auth_user'),
        ]);
    }

    public function logout(Request $request): JsonResponse
    {
        $token = $request->bearerToken();
        if ($token) {
            Cache::forget('auth_token:' . hash('sha256', $token));
        }

        return response()->json([
            'message' => 'Oturum kapatıldı.',
        ]);
    }
}