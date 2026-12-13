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
        $rawReason = trim((string) ($validated['reason'] ?? ''));
        if (in_array($rawDec, ['REJECT','REDDET','CANCEL','İPTAL','IPTAL','HOLD','BEKLET','MOVE','TAŞI','TASI'], true) && $rawReason === '') {
            return response()->json(['message' => 'Bu karar türü için gerekçe (reason) zorunludur.'], 422);
        }
        $reason = str_replace("'", "''", $rawReason !== '' ? $rawReason : 'Yönetici kararı uygulandı.');
        $actor = $request->attributes->get('auth_user') ?? [];
        $actorId = (int) ($actor['user_id'] ?? 1);
        $actorRole = strtoupper(trim((string) ($actor['role_code'] ?? 'MANAGER')));
        $existing = $this->sql->queryAssoc("SELECT order_id, status_code FROM dbo.production_order WHERE order_id = {$id}");
        if (empty($existing)) {
            return response()->json(['message' => 'Sipariş bulunamadı.'], 404);
        }
        $fromStatus = $existing[0]['status_code'] ?? null;
        $fromSql = $fromStatus !== null ? "'" . str_replace("'", "''", (string) $fromStatus) . "'" : 'NULL';
        $safeRole = str_replace("'", "''", $actorRole);
        $allowed = $this->sql->queryAssoc("SELECT TOP 1 transition_id FROM dbo.order_status_transition WHERE (({$fromSql} IS NULL AND from_status IS NULL) OR from_status = {$fromSql}) AND to_status = '{$newStatus}' AND allowed_role = '{$safeRole}'");
        if (empty($allowed)) {
            return response()->json(['message' => "Geçersiz durum geçişi ({$fromStatus} -> {$newStatus})."], 422);
        }
        $this->sql->query("SET NOCOUNT ON; UPDATE dbo.production_order SET status_code = '{$newStatus}' WHERE order_id = {$id}; INSERT INTO dbo.order_status_history (order_id, from_status, to_status, changed_by, changed_at, reason) VALUES ({$id}, {$fromSql}, '{$newStatus}', {$actorId}, GETDATE(), '{$reason}');");

        $rows = $this->sql->queryAssoc("SELECT * FROM dbo.production_order WHERE order_id = {$id}");

        return response()->json([
            'status' => $newStatus,
            'data' => $rows[0] ?? null,
        ]);
    }
    public function release(Request $request, string $id): JsonResponse
    {
        $note = trim((string) ($request->input('note') ?? $request->input('reason') ?? 'Sipariş üretime verildi.'));
        $safeNote = str_replace("'", "''", $note);

        $actor = $request->attributes->get('auth_user') ?? [];
        $actorId = (int) ($actor['user_id'] ?? 1);
        if ($actorId <= 0) {
            $actorId = 1;
        }

        if (preg_match('/^\d+$/', $id)) {
            $orderRows = $this->sql->queryAssoc("SELECT * FROM dbo.production_order WHERE order_id = " . (int) $id);
        } else {
            $safeOrderNo = str_replace("'", "''", trim($id));
            $orderRows = $this->sql->queryAssoc("SELECT * FROM dbo.production_order WHERE order_no = '{$safeOrderNo}'");
        }

        if (empty($orderRows)) {
            return response()->json(['message' => 'Sipariş bulunamadı.'], 404);
        }

        $order = $orderRows[0];
        $orderId = (int) $order['order_id'];
        $currentStatus = strtoupper((string) ($order['status_code'] ?? ''));

        if (in_array($currentStatus, ['RELEASED', 'IN_PRODUCTION', 'COMPLETED', 'DELIVERED'], true)) {
            return response()->json([
                'status' => $currentStatus,
                'message' => 'Sipariş zaten üretime verilmiş.',
                'data' => $order,
            ]);
        }

        if (in_array($currentStatus, ['CANCELLED', 'REJECTED'], true)) {
            return response()->json(['message' => 'İptal edilmiş veya reddedilmiş sipariş üretime verilemez.'], 422);
        }

        $productItemId = (int) ($order['product_item_id'] ?? 0);
        $orderQty = (float) ($order['quantity'] ?? 0);
        $txDate = date('Y-m-d');

        $bomRows = $this->sql->queryAssoc(
            "SELECT material_item_id, qty_per_unit FROM dbo.bom WHERE product_item_id = {$productItemId}"
        );

        $issuedItems = [];
        foreach ($bomRows as $bom) {
            $matId = (int) ($bom['material_item_id'] ?? 0);
            $perUnit = (float) ($bom['qty_per_unit'] ?? 0);
            $reqQty = round($orderQty * $perUnit, 2);

            if ($matId <= 0 || $reqQty <= 0) {
                continue;
            }

            $execSql = "SET NOCOUNT ON; DECLARE @new_bal DECIMAL(14,2), @alert BIT = 0, @tx_id INT = NULL; "
                . "EXEC dbo.sp_post_stock_transaction "
                . "@item_id = {$matId}, "
                . "@tx_kind = 'ISSUE', "
                . "@quantity = {$reqQty}, "
                . "@tx_date = '{$txDate}', "
                . "@user_id = {$actorId}, "
                . "@order_id = {$orderId}, "
                . "@reversal_of_tx_id = NULL, "
                . "@note = N'{$safeNote}', "
                . "@new_balance = @new_bal OUTPUT, "
                . "@alert_raised = @alert OUTPUT, "
                . "@new_tx_id = @tx_id OUTPUT; "
                . "SELECT @new_bal AS new_balance, @alert AS alert_raised, @tx_id AS new_tx_id;";

            $out = $this->sql->query($execSql);
            if (preg_match('/Msg \d+, Level \d+, State \d+/m', $out)) {
                return response()->json([
                    'message' => 'Malzeme stok çıkışı yapılamadı: ' . trim($out),
                ], 422);
            }

            $issuedItems[] = [
                'material_item_id' => $matId,
                'quantity' => $reqQty,
            ];
        }

        $fromSql = $currentStatus !== '' ? "'" . str_replace("'", "''", $currentStatus) . "'" : 'NULL';
        $updateOut = $this->sql->query(
            "SET NOCOUNT ON; "
            . "UPDATE dbo.production_order SET status_code = 'RELEASED' WHERE order_id = {$orderId}; "
            . "INSERT INTO dbo.order_status_history (order_id, from_status, to_status, changed_by, changed_at, reason) "
            . "VALUES ({$orderId}, {$fromSql}, 'RELEASED', {$actorId}, GETDATE(), N'{$safeNote}');"
        );
        if (preg_match('/Msg \d+, Level \d+, State \d+/m', $updateOut)) {
            return response()->json([
                'message' => 'Sipariş durumu güncellenemedi: ' . trim($updateOut),
            ], 500);
        }

        $updated = $this->sql->queryAssoc("SELECT * FROM dbo.production_order WHERE order_id = {$orderId}");

        return response()->json([
            'status' => 'RELEASED',
            'issued_items' => $issuedItems,
            'data' => $updated[0] ?? null,
        ]);
    }
    public function productionRecords(Request $request): JsonResponse
    {
        $conditions = [];
        $orderId = $request->input('order_id');
        if ($orderId !== null && $orderId !== '' && preg_match('/^\d+$/', (string) $orderId)) {
            $conditions[] = "pl.order_id = " . (int) $orderId;
        }

        $machineCode = trim((string) ($request->input('machine_code') ?? $request->input('machineCode') ?? ''));
        if ($machineCode !== '') {
            $safeCode = str_replace("'", "''", $machineCode);
            $conditions[] = "m.machine_code = '{$safeCode}'";
        }

        $from = trim((string) ($request->input('from') ?? ''));
        if ($from !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $from)) {
            $conditions[] = "CAST(pl.log_date AS date) >= '{$from}'";
        }

        $to = trim((string) ($request->input('to') ?? ''));
        if ($to !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $to)) {
            $conditions[] = "CAST(pl.log_date AS date) <= '{$to}'";
        }

        $where = $conditions ? (" WHERE " . implode(" AND ", $conditions)) : '';
        $sql = "SELECT pl.*, m.machine_code, m.machine_name FROM dbo.production_log pl LEFT JOIN dbo.machine m ON m.machine_id = pl.machine_id{$where} ORDER BY pl.log_date DESC, pl.log_id DESC";
        $rows = $this->sql->queryAssoc($sql);

        $mapped = array_map(function (array $r): array {
            $totalUnits = (float) ($r['total_units'] ?? 0);
            $goodUnits = (float) ($r['good_units'] ?? 0);
            $scrapUnits = max(0.0, $totalUnits - $goodUnits);

            return array_merge($r, [
                'id' => isset($r['log_id']) ? (string) $r['log_id'] : null,
                'machineCode' => $r['machine_code'] ?? null,
                'date' => isset($r['log_date']) ? substr((string) $r['log_date'], 0, 10) : null,
                'runTimeMin' => (float) ($r['run_minutes'] ?? 0),
                'downtimeMin' => isset($r['unplanned_downtime_minutes']) ? (float) $r['unplanned_downtime_minutes'] : null,
                'totalUnits' => $totalUnits,
                'goodUnits' => $goodUnits,
                'scrapUnits' => $scrapUnits,
                'orderId' => isset($r['order_id']) && $r['order_id'] !== null ? (string) $r['order_id'] : null,
                'createdBy' => isset($r['logged_by']) && $r['logged_by'] !== null ? (string) $r['logged_by'] : '',
                'createdAt' => $r['created_at'] ?? null,
            ]);
        }, $rows);

        return response()->json([
            'count' => count($mapped),
            'data' => $mapped,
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
