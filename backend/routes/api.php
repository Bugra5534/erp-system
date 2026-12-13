<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\ItemController;
use App\Http\Controllers\Api\ProductionController;
use App\Http\Controllers\Api\StockController;
use Illuminate\Support\Facades\Route;

Route::post('/login', [AuthController::class, 'login']);

Route::middleware('auth.bearer')->group(function (): void {
    Route::get('/me', [AuthController::class, 'me']);
    Route::get('/users', [AuthController::class, 'users'])->middleware('role:MANAGER,ADMIN');
    Route::get('/settings/parameters', [AuthController::class, 'getParameters'])->middleware('role:MANAGER,ADMIN');
    Route::put('/settings/parameters', [AuthController::class, 'updateParameters']);
    Route::get('/audit-logs', [AuthController::class, 'auditLogs'])->middleware('role:MANAGER,ADMIN');
    Route::post('/logout', [AuthController::class, 'logout']);

    Route::post('/production-orders/{id}/decision', [ProductionController::class, 'decision'])
        ->whereNumber('id')
        ->middleware('role:MANAGER,ADMIN');

    Route::post('/production-orders/{id}/release', [ProductionController::class, 'release'])
        ->middleware('role:MANAGER,ADMIN,PLANNER,SUPERVISOR');
});

Route::get('/items', [ItemController::class, 'index']);
Route::get('/items/{id}', [ItemController::class, 'show'])->whereNumber('id');

Route::get('/stock', [StockController::class, 'status']);
Route::get('/alerts', [StockController::class, 'alerts']);

Route::get('/production-orders', [ProductionController::class, 'orders']);
Route::post('/production-orders', [ProductionController::class, 'store']);
Route::get('/machines', [ProductionController::class, 'machines']);
Route::get('/oee', [ProductionController::class, 'oee']);
Route::get('/kpi-machine-week', [ProductionController::class, 'kpiMachineWeek']);

Route::get('/production-records', [ProductionController::class, 'productionRecords']);
Route::get('/stock-tx', [StockController::class, 'transactions']);
Route::get('/production-orders/{id}/transitions', [ProductionController::class, 'transitions'])->whereNumber('id');

Route::get('/kpi', [ProductionController::class, 'kpiOverview']);
