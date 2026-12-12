<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\SqlServerService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ProductionController extends Controller
{
    public function __construct(private readonly SqlServerService $sql) {}

    public function orders(Request $request): JsonResponse
    {
        $status = $request->input('status_code') ?? $request->input('status');
        $where = '';

        if (is_string($status) && trim($status) !== '') {
            $safeStatus = str_replace("'", "''", trim($status));
            $where = " WHERE status_code = '{$safeStatus}'";
        }

        $rows = $this->sql->queryAssoc("SELECT * FROM dbo.production_order{$where} ORDER BY order_id");

        return response()->json([
            'count' => count($rows),
            'data' => $rows,
        ]);
    }

    public function machines(): JsonResponse
    {
        $rows = $this->sql->queryAssoc('SELECT * FROM dbo.v_machine_week_load ORDER BY week_id, machine_id');

        return response()->json([
            'count' => count($rows),
            'data' => $rows,
        ]);
    }

    public function oee(): JsonResponse
    {
        $rows = $this->sql->queryAssoc('SELECT * FROM dbo.v_oee_components ORDER BY week_id, machine_id');

        return response()->json([
            'count' => count($rows),
            'data' => $rows,
        ]);
    }

    public function kpiMachineWeek(Request $request): JsonResponse
    {
        $weekId = $request->input('week_id');
        $machineId = $request->input('machine_id');
        $conditions = [];

        if ($weekId !== null && $weekId !== '' && preg_match('/^\d+$/', (string) $weekId)) {
            $conditions[] = 'week_id = ' . (int) $weekId;
        }

        if ($machineId !== null && $machineId !== '' && preg_match('/^\d+$/', (string) $machineId)) {
            $conditions[] = 'machine_id = ' . (int) $machineId;
        }

        $where = $conditions ? ' WHERE ' . implode(' AND ', $conditions) : '';
        $rows = $this->sql->queryAssoc("SELECT * FROM dbo.v_kpi_machine_week{$where} ORDER BY week_id, machine_id");

        return response()->json([
            'count' => count($rows),
            'data' => $rows,
        ]);
    }

    public function decision(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'decision' => ['required', 'string', 'in:APPROVE,REJECT,CANCEL,HOLD,MOVE,onayla,reddet,iptal,beklet,tasi'],
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        $map = [
            'APPROVE' => 'APPROVED',
            'ONAYLA' => 'APPROVED',
            'REJECT' => 'CANCELLED',
            'REDDET' => 'CANCELLED',
            'CANCEL' => 'CANCELLED',
            'İPTAL' => 'CANCELLED',
            'IPTAL' => 'CANCELLED',
            'HOLD' => 'ON_HOLD',
            'BEKLET' => 'ON_HOLD',
            'MOVE' => 'PENDING_DECISION',
            'TAŞI' => 'PENDING_DECISION',
            'TASI' => 'PENDING_DECISION',
        ];
        $rawDec = strtoupper(trim($validated['decision']));
        $newStatus = $map[$rawDec] ?? 'APPROVED';
        $reason = str_replace("'", "''", trim((string) ($validated['reason'] ?? 'Yönetici kararı uygulandı.')));

        $actor = $request->attributes->get('auth_user') ?? [];
        $actorId = (int) ($actor['user_id'] ?? 1);

        $existing = $this->sql->queryAssoc("SELECT order_id, status_code FROM dbo.production_order WHERE order_id = {$id}");
        if (empty($existing)) {
            return response()->json(['message' => 'Sipariş bulunamadı.'], 404);
        }
        $fromStatus = $existing[0]['status_code'] ?? null;
        $fromSql = $fromStatus !== null
            ? "'" . str_replace("'", "''", (string) $fromStatus) . "'"
            : 'NULL';

        $this->sql->query(
            "SET NOCOUNT ON; UPDATE dbo.production_order SET status_code = '{$newStatus}' WHERE order_id = {$id}; INSERT INTO dbo.order_status_history (order_id, from_status, to_status, changed_by, changed_at, reason) VALUES ({$id}, {$fromSql}, '{$newStatus}', {$actorId}, GETDATE(), '{$reason}');"
        );

        $rows = $this->sql->queryAssoc("SELECT * FROM dbo.production_order WHERE order_id = {$id}");

        return response()->json([
            'status' => $newStatus,
            'data' => $rows[0] ?? null,
        ]);
    }
    public function productionRecords(Request $request): JsonResponse
    {
        $orderId = $request->input('order_id');
        $where = '';
        if ($orderId !== null && $orderId !== '' && preg_match('/^\d+$/', (string) $orderId)) {
            $where = " WHERE order_id = " . (int) $orderId;
        }
        $rows = $this->sql->queryAssoc("SELECT * FROM dbo.production_log{$where} ORDER BY log_id DESC");

        return response()->json([
            'count' => count($rows),
            'data' => $rows,
        ]);
    }

    public function transitions(int $id): JsonResponse
    {
        $rows = $this->sql->queryAssoc("SELECT * FROM dbo.order_status_transition ORDER BY transition_id");

        return response()->json([
            'count' => count($rows),
            'data' => $rows,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $rawQty = $request->input('quantity')
            ?? $request->input('qty')
            ?? $request->input('planned_qty')
            ?? $request->input('order_qty')
            ?? $request->input('amount');

        if (!is_numeric($rawQty) || (float) $rawQty <= 0) {
            return response()->json([
                'message' => 'Miktar 0\'dan büyük olmalıdır.',
                'errors' => ['quantity' => ['Miktar alanı zorunludur ve 0\'dan büyük olmalıdır.']],
            ], 422);
        }

        $validated = $request->validate([
            'product_item_id' => ['nullable'],
            'item_id' => ['nullable'],
            'product_id' => ['nullable'],
            'item_code' => ['nullable', 'string', 'max:50'],
            'product_code' => ['nullable', 'string', 'max:50'],
            'machine_id' => ['nullable'],
            'machine_code' => ['nullable', 'string', 'max:50'],
            'planned_week_id' => ['nullable'],
            'week_id' => ['nullable'],
            'week' => ['nullable'],
            'due_date' => ['nullable', 'date'],
            'status_code' => ['nullable', 'string', 'max:40'],
            'order_no' => ['nullable', 'string', 'max:50'],
        ]);

        $rawItem = $validated['product_item_id'] ?? $validated['item_id'] ?? $validated['product_id'] ?? null;
        $itemId = is_numeric($rawItem) ? (int) $rawItem : 0;
        $codeInput = trim((string) ($validated['item_code'] ?? $validated['product_code'] ?? (!is_numeric($rawItem) ? (string) $rawItem : '')));
        if ($itemId <= 0 && $codeInput !== '') {
            $safeCode = str_replace("'", "''", $codeInput);
            $itemRows = $this->sql->queryAssoc("SELECT TOP 1 item_id FROM dbo.item WHERE item_code = '{$safeCode}'");
            $itemId = (int) ($itemRows[0]['item_id'] ?? 0);
        }

        $rawMachine = $validated['machine_id'] ?? null;
        $machineId = is_numeric($rawMachine) ? (int) $rawMachine : 0;
        $machineInput = trim((string) ($validated['machine_code'] ?? (!is_numeric($rawMachine) ? (string) $rawMachine : '')));
        if ($machineId <= 0 && $machineInput !== '') {
            $safeMachine = str_replace("'", "''", $machineInput);
            $mRows = $this->sql->queryAssoc("SELECT TOP 1 machine_id FROM dbo.machine WHERE machine_code = '{$safeMachine}' OR machine_name = '{$safeMachine}'");
            $machineId = (int) ($mRows[0]['machine_id'] ?? 0);
        }

        if ($itemId > 0 && $machineId > 0) {
            $rt = $this->sql->queryAssoc("SELECT TOP 1 machine_id FROM dbo.routing WHERE product_item_id = {$itemId} AND machine_id = {$machineId}");
            if (empty($rt)) {
                $fallbackRt = $this->sql->queryAssoc("SELECT TOP 1 machine_id FROM dbo.routing WHERE product_item_id = {$itemId} ORDER BY machine_id ASC");
                if (!empty($fallbackRt[0]['machine_id'])) {
                    $machineId = (int) $fallbackRt[0]['machine_id'];
                }
            }
        }

        if ($itemId <= 0 || $machineId <= 0) {
            return response()->json([
                'message' => 'Geçerli mamul ürün ve makine seçilmelidir.',
                'debug' => ['itemId' => $itemId, 'machineId' => $machineId, 'payload' => $request->all()],
            ], 422);
        }

        $rawWeek = $validated['planned_week_id'] ?? $validated['week_id'] ?? $validated['week'] ?? 1;
        $weekId = is_numeric($rawWeek) ? max(1, (int) $rawWeek) : 1;
        $qty = (float) $rawQty;
        $dueDate = !empty($validated['due_date'])
            ? date('Y-m-d', strtotime((string) $validated['due_date']))
            : date('Y-m-d', strtotime('+7 days'));
        $statusCode = strtoupper(trim((string) ($validated['status_code'] ?? 'PENDING_DECISION')));
        $safeStatus = str_replace("'", "''", $statusCode);

        $actor = $request->attributes->get('auth_user') ?? [];
        $actorId = (int) ($actor['user_id'] ?? 1);

        $nextRows = $this->sql->queryAssoc("SELECT ISNULL(MAX(order_id), 0) + 1 AS next_id FROM dbo.production_order");
        $nextId = (int) ($nextRows[0]['next_id'] ?? 1);
        $orderNo = trim((string) ($validated['order_no'] ?? ''));
        if ($orderNo === '') {
            $orderNo = sprintf('PO-%04d', $nextId);
        }
        $safeOrderNo = str_replace("'", "''", $orderNo);

        $insertOut = $this->sql->query(
            "SET NOCOUNT ON; INSERT INTO dbo.production_order (order_no, product_item_id, machine_id, planned_week_id, quantity, due_date, status_code, delivered_date, created_by, created_at) VALUES ('{$safeOrderNo}', {$itemId}, {$machineId}, {$weekId}, {$qty}, '{$dueDate}', '{$safeStatus}', NULL, {$actorId}, GETDATE());"
        );
        if (preg_match('/^Msg \d+, Level \d+, State \d+/m', $insertOut)) {
            return response()->json([
                'message' => 'SQL INSERT hatası: ' . trim($insertOut),
            ], 500);
        }

        $created = $this->sql->queryAssoc("SELECT TOP 1 * FROM dbo.production_order WHERE order_no = '{$safeOrderNo}' ORDER BY order_id DESC");
        $row = $created[0] ?? [];
        $newOrderId = (int) ($row['order_id'] ?? 0);

        if ($newOrderId > 0) {
            $this->sql->query(
                "SET NOCOUNT ON; INSERT INTO dbo.order_status_history (order_id, from_status, to_status, changed_by, changed_at, reason) VALUES ({$newOrderId}, NULL, '{$safeStatus}', {$actorId}, GETDATE(), 'Sipariş oluşturuldu.');"
            );
        }

        return response()->json(array_merge($row, [
            'status' => $safeStatus,
            'data' => $row ?: null,
        ]), 201);
    }

    public function kpiOverview(Request $request): JsonResponse
    {
        $rows = $this->sql->queryAssoc("SELECT * FROM dbo.v_kpi_machine_week ORDER BY week_id, machine_id");
        $mappedMachines = array_map(function (array $r): array {
            $plannedMin = (float) ($r['planned_minutes'] ?? 0);
            $runMin = (float) ($r['run_minutes'] ?? 0);
            $totalUnits = (float) ($r['total_units'] ?? 0);
            $idealMin = (float) ($r['ideal_output_minutes'] ?? 0);
            $idealCycle = $totalUnits > 0 && $idealMin > 0 ? ($idealMin / $totalUnits) : 0.0;

            return array_merge($r, [
                'machineCode' => $r['machine_code'] ?? null,
                'week' => $r['week_id'] ?? null,
                'plannedMin' => $plannedMin,
                'runTimeMin' => $runMin,
                'idealCycleTimeMin' => $idealCycle,
                'totalUnits' => $totalUnits,
                'goodUnits' => (float) ($r['good_units'] ?? 0),
                'availability' => isset($r['availability']) ? (float) $r['availability'] : null,
                'performance' => isset($r['performance']) ? (float) $r['performance'] : null,
                'quality' => isset($r['quality']) ? (float) $r['quality'] : null,
                'oee' => isset($r['oee']) ? (float) $r['oee'] : null,
                'utilisation' => isset($r['utilisation']) ? (float) $r['utilisation'] : null,
            ]);
        }, $rows);

        return response()->json([
            'count' => count($mappedMachines),
            'machines' => $mappedMachines,
            'data' => $mappedMachines,
        ]);
    }
}
