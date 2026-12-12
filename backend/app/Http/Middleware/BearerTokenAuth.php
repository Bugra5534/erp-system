<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Symfony\Component\HttpFoundation\Response;

class BearerTokenAuth
{
    public function handle(Request $request, Closure $next): Response
    {
        $token = $request->bearerToken();

        if (! $token) {
            return response()->json([
                'message' => 'Kimlik doğrulaması gerekli (Bearer token eksik).',
            ], 401);
        }

        $sessionData = Cache::get('auth_token:' . hash('sha256', $token));

        if (! is_array($sessionData)) {
            return response()->json([
                'message' => 'Geçersiz veya süresi dolmuş token.',
            ], 401);
        }

        $request->attributes->set('auth_user', $sessionData);

        return $next($request);
    }
}