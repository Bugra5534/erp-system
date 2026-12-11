<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\SqlServerService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ItemController extends Controller
{
    public function __construct(private readonly SqlServerService $db) {}

    public function index(Request $request): JsonResponse
    {
        $sql = 'SELECT * FROM item ORDER BY item_id ASC';

        if ($request->filled('search')) {
            $q = str_replace("'", "''", $request->string('search')->toString());
            $sql = "SELECT * FROM item WHERE item_code LIKE '%{$q}%' OR item_name LIKE '%{$q}%' ORDER BY item_id ASC";
        }

        $items = $this->db->queryAssoc($sql);

        return response()->json([
            'count' => count($items),
            'data' => $items,
        ]);
    }

    public function show(int $id): JsonResponse
    {
        $rows = $this->db->queryAssoc("SELECT * FROM item WHERE item_id = {$id}");

        if (empty($rows)) {
            return response()->json(['message' => 'Ürün bulunamadı'], 404);
        }

        return response()->json([
            'data' => $rows[0],
        ]);
    }
}