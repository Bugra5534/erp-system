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

    public function users(Request $request): JsonResponse
    {
        $rows = $this->sql->queryAssoc(
            "SELECT user_id, username, full_name, role_code, is_active FROM dbo.app_user ORDER BY user_id"
        );

        $mapped = array_map(function (array $r): array {
            $active = (bool) ($r['is_active'] ?? false);
            $role = strtoupper((string) ($r['role_code'] ?? ''));
            return array_merge($r, [
                'id' => isset($r['user_id']) ? (string) $r['user_id'] : '',
                'userName' => (string) ($r['username'] ?? ''),
                'name' => (string) ($r['full_name'] ?? ''),
                'fullName' => (string) ($r['full_name'] ?? ''),
                'role' => $role,
                'roleCode' => $role,
                'active' => $active,
                'isActive' => $active,
            ]);
        }, $rows);

        return response()->json([
            'count' => count($mapped),
            'data' => $mapped,
        ]);
    }
    public function getParameters(Request $request): JsonResponse
    {
        $rows = $this->sql->queryAssoc(
            "SELECT param_key, param_value, unit, description FROM dbo.app_parameter ORDER BY param_key"
        );

        $kv = [];
        foreach ($rows as $r) {
            $k = (string) ($r['param_key'] ?? '');
            if ($k === '') {
                continue;
            }
            $rawVal = $r['param_value'] ?? null;
            $kv[$k] = is_numeric($rawVal) ? (float) $rawVal + 0 : $rawVal;
        }

        return response()->json([
            'revision' => count($rows),
            'parameters' => $kv,
            'capacityWarningPct' => $kv['capacity_warning_pct'] ?? 85,
            'capacityLimitPct' => $kv['capacity_limit_pct'] ?? 100,
            'scrapLimitPct' => $kv['scrap_limit_pct'] ?? 5,
            'demandWindowDays' => $kv['demand_window_days'] ?? 28,
            'daysPerYear' => $kv['days_per_year'] ?? 365,
            'data' => $rows,
        ]);
    }

    public function updateParameters(Request $request): JsonResponse
    {
        $input = $request->all();
        $candidates = [
            'capacity_warning_pct' => $input['capacity_warning_pct'] ?? $input['capacityWarningPct'] ?? $input['parameters']['capacity_warning_pct'] ?? null,
            'capacity_limit_pct' => $input['capacity_limit_pct'] ?? $input['capacityLimitPct'] ?? $input['parameters']['capacity_limit_pct'] ?? null,
            'scrap_limit_pct' => $input['scrap_limit_pct'] ?? $input['scrapLimitPct'] ?? $input['parameters']['scrap_limit_pct'] ?? null,
            'demand_window_days' => $input['demand_window_days'] ?? $input['demandWindowDays'] ?? $input['parameters']['demand_window_days'] ?? null,
            'days_per_year' => $input['days_per_year'] ?? $input['daysPerYear'] ?? $input['parameters']['days_per_year'] ?? null,
        ];

        foreach ($candidates as $key => $val) {
            if ($val === null || $val === '' || ! is_numeric($val)) {
                continue;
            }
            $num = (float) $val;
            $safeKey = str_replace("'", "''", $key);
            $this->sql->query(
                "SET NOCOUNT ON; UPDATE dbo.app_parameter SET param_value = '{$num}' WHERE param_key = '{$safeKey}';"
            );
        }

        return $this->getParameters($request);
    }
    public function auditLogs(Request $request): JsonResponse
    {
        $conditions = [];

        $from = trim((string) ($request->input('from') ?? ''));
        if ($from !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $from)) {
            $conditions[] = "CAST(a.changed_at AS date) >= '{$from}'";
        }

        $to = trim((string) ($request->input('to') ?? ''));
        if ($to !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $to)) {
            $conditions[] = "CAST(a.changed_at AS date) <= '{$to}'";
        }

        $userFilter = trim((string) ($request->input('user') ?? ''));
        if ($userFilter !== '') {
            $safeUser = str_replace("'", "''", $userFilter);
            $conditions[] = "(u.username LIKE '%{$safeUser}%' OR u.full_name LIKE '%{$safeUser}%' OR CAST(a.changed_by AS VARCHAR(20)) = '{$safeUser}')";
        }

        $moduleFilter = trim((string) ($request->input('module') ?? ''));
        if ($moduleFilter !== '') {
            $safeMod = str_replace("'", "''", $moduleFilter);
            $conditions[] = "a.table_name LIKE '%{$safeMod}%'";
        }

        $actionFilter = strtoupper(trim((string) ($request->input('action') ?? '')));
        if ($actionFilter !== '') {
            $safeAct = str_replace("'", "''", $actionFilter);
            $conditions[] = "UPPER(a.action) = '{$safeAct}'";
        }

        $where = $conditions ? (' WHERE ' . implode(' AND ', $conditions)) : '';
        $rows = $this->sql->queryAssoc(
            "SELECT a.audit_id, a.table_name, a.record_id, a.action, a.changed_by, a.changed_at, a.details, u.username, u.full_name
             FROM dbo.audit_log a
             LEFT JOIN dbo.app_user u ON u.user_id = a.changed_by{$where}
             ORDER BY a.audit_id DESC"
        );

        $mapped = array_map(function (array $r): array {
            $userName = (string) ($r['username'] ?? $r['full_name'] ?? ($r['changed_by'] ?? 'system'));
            $changedAt = (string) ($r['changed_at'] ?? '');
            $details = (string) ($r['details'] ?? '');
            $tableName = (string) ($r['table_name'] ?? '');
            $recordId = (string) ($r['record_id'] ?? '');
            $action = (string) ($r['action'] ?? '');

            return array_merge($r, [
                'id' => isset($r['audit_id']) ? (string) $r['audit_id'] : '',
                'userName' => $userName,
                'user' => $userName,
                'module' => $tableName,
                'tableName' => $tableName,
                'recordId' => $recordId,
                'action' => $action,
                'timestamp' => $changedAt,
                'createdAt' => $changedAt,
                'summary' => trim("{$tableName} #{$recordId} ({$action}) {$details}"),
                'detailsText' => $details,
            ]);
        }, $rows);

        return response()->json([
            'count' => count($mapped),
            'data' => $mapped,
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