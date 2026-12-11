<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\SqlServerService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ProductionController extends Controller
{
    public function __construct(private readonly SqlServerService $db) {}

    public function orders(Request $request): JsonResponse
    {
        $sql = 'SELECT * FROM production_order';

        if ($request->filled('status')) {
            $status = str_replace("'", "''", $request->string('status')->toString());
            $sql .= " WHERE status = '{$status}'";
        }

        $rows = $this->db->queryAssoc($sql);

        return response()->json([
            'count' => count($rows),
            'data' => $rows,
        ]);
    }

    public function machines(): JsonResponse
    {
        $rows = $this->db->queryAssoc('SELECT * FROM v_machine_week_load');

        return response()->json([
            'count' => count($rows),
            'data' => $rows,
        ]);
    }

    public function oee(): JsonResponse
    {
        $rows = $this->db->queryAssoc('SELECT * FROM v_oee_components');

        return response()->json([
            'count' => count($rows),
            'data' => $rows,
        ]);
    }
}