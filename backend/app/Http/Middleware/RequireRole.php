<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class RequireRole
{
    public function handle(Request $request, Closure $next, string ...$roles): Response
    {
        $user = $request->attributes->get('auth_user');
        $userRole = strtoupper((string) ($user['role_code'] ?? ''));
        $allowed = array_map(fn (string $r): string => strtoupper(trim($r)), $roles);

        if ($userRole === '' || ! in_array($userRole, $allowed, true)) {
            return response()->json([
                'message' => 'Bu işlem için yetkiniz bulunmuyor.',
            ], 403);
        }

        return $next($request);
    }
}