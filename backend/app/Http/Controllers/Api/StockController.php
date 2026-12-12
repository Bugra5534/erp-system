<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\SqlServerService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class StockController extends Controller
{
    public function __construct(private readonly SqlServerService $db) {}
    public function status(Request $request): JsonResponse
    {
        $sql = "SELECT item_id, item_code, item_name, item_type, unit, balance, rop, eoq, rop_status, is_reorder_controlled, below_rop, open_alert_id, alert_raised_at, alert_state FROM dbo.v_stock_status";

        if ($request->filled('search')) {
            $q = str_replace("'", "''", $request->string('search')->toString());
            $sql .= " WHERE item_code LIKE '%{$q}%' OR item_name LIKE '%{$q}%'";
        }

        $raw = $this->db->query("SET NOCOUNT ON; " . $sql . ";", includeHeaders: true);
        $lines = preg_split('/\R/', trim($raw));
        $keys = [
            'item_id', 'item_code', 'item_name', 'item_type', 'unit',
            'balance', 'rop', 'eoq', 'rop_status', 'is_reorder_controlled',
            'below_rop', 'open_alert_id', 'alert_raised_at', 'alert_state',
        ];
        $rows = [];

        foreach ($lines as $line) {
            $trimmed = trim($line);
            if (
                $trimmed === ''
                || str_starts_with($trimmed, 'Warning:')
                || preg_match('/^\(\d+ rows affected\)$/', $trimmed)
                || preg_match('/^[\-\s\t]+$/', $trimmed)
            ) {
                continue;
            }
            $cols = array_map('trim', preg_split('/\t+|\s{2,}/', $trimmed));
            if (count($cols) < 3 || !is_numeric($cols[0])) {
                continue;
            }
            $item = [];
            foreach ($keys as $i => $k) {
                $val = $cols[$i] ?? null;
                if ($val === null || $val === '' || strtoupper($val) === 'NULL') {
                    $item[$k] = null;
                } elseif (is_numeric($val)) {
                    $item[$k] = str_contains($val, '.') ? (float) $val : (int) $val;
                } else {
                    $item[$k] = $val;
                }
            }
            if (!empty($item['item_code'])) {
                if ((int) ($item['below_rop'] ?? 0) === 1) {
                    $item['rop_status'] = ((float) ($item['balance'] ?? 0) <= 0) ? 'CRITICAL' : 'LOW';
                }
                $rows[] = $item;
            }
        }

        return response()->json([
            'count' => count($rows),
            'data' => $rows,
        ]);
    }

    public function alerts(): JsonResponse
    {
        $rows = $this->db->queryAssoc('SELECT * FROM v_open_alerts');

        return response()->json([
            'count' => count($rows),
            'data' => $rows,
        ]);
    }

    public function transactions(Request $request): JsonResponse
    {
        $conditions = [];

        $orderId = $request->input('order_id');
        if ($orderId !== null && $orderId !== '' && preg_match('/^\d+$/', (string) $orderId)) {
            $conditions[] = "order_id = " . (int) $orderId;
        }

        $q = trim((string) ($request->input('q') ?? ''));
        if ($q !== '') {
            $safeQ = str_replace("'", "''", $q);
            $conditions[] = "item_code LIKE '%{$safeQ}%'";
        }

        $kind = strtoupper(trim((string) ($request->input('kind') ?? '')));
        if ($kind !== '') {
            $safeKind = str_replace("'", "''", $kind);
            $conditions[] = "UPPER(tx_kind) = '{$safeKind}'";
        }

        $from = trim((string) ($request->input('from') ?? ''));
        if ($from !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $from)) {
            $conditions[] = "CAST(tx_date AS date) >= '{$from}'";
        }

        $to = trim((string) ($request->input('to') ?? ''));
        if ($to !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $to)) {
            $conditions[] = "CAST(tx_date AS date) <= '{$to}'";
        }

        $where = $conditions ? (" WHERE " . implode(" AND ", $conditions)) : '';
        $rows = $this->db->queryAssoc("SELECT * FROM dbo.v_stock_tx{$where} ORDER BY tx_id DESC");

        $mapped = array_map(function (array $r): array {
            $txId = isset($r['tx_id']) ? (string) $r['tx_id'] : '';
            $qty = isset($r['quantity']) ? (float) $r['quantity'] : 0.0;
            $txDate = isset($r['tx_date']) ? substr((string) $r['tx_date'], 0, 10) : '';

            return array_merge($r, [
                'id' => $txId,
                'txId' => $txId,
                'itemCode' => $r['item_code'] ?? '',
                'qty' => $qty,
                'kind' => $r['tx_kind'] ?? '',
                'date' => $txDate,
                'orderId' => isset($r['order_id']) && $r['order_id'] !== null && $r['order_id'] !== '' ? (string) $r['order_id'] : null,
                'createdAt' => $r['created_at'] ?? ($txDate !== '' ? $txDate . 'T00:00:00' : ''),
            ]);
        }, $rows);

        return response()->json([
            'count' => count($mapped),
            'data' => $mapped,
        ]);
    }
}
