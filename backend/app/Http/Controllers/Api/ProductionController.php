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
}