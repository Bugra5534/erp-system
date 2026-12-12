<?php

use App\Http\Controllers\Api\ItemController;
use App\Http\Controllers\Api\ProductionController;
use App\Http\Controllers\Api\StockController;
use Illuminate\Support\Facades\Route;

Route::get('/items', [ItemController::class, 'index']);
Route::get('/items/{id}', [ItemController::class, 'show'])->whereNumber('id');

Route::get('/stock', [StockController::class, 'status']);
Route::get('/alerts', [StockController::class, 'alerts']);

Route::get('/production-orders', [ProductionController::class, 'orders']);
Route::get('/machines', [ProductionController::class, 'machines']);
Route::get('/oee', [ProductionController::class, 'oee']);
Route::get('/kpi-machine-week', [ProductionController::class, 'kpiMachineWeek']);