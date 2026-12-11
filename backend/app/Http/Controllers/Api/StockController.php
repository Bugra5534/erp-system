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
        $sql = 'SELECT * FROM v_stock_status';

        if ($request->filled('search')) {
            $q = str_replace("'", "''", $request->string('search')->toString());
            $sql .= " WHERE item_code LIKE '%{$q}%' OR item_name LIKE '%{$q}%'";
        }

        $rows = $this->db->queryAssoc($sql);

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
}