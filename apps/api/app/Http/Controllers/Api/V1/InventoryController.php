<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Resources\InventoryResource;
use App\Http\Resources\StockMovementResource;
use App\Models\Product;
use App\Models\StockMovement;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class InventoryController extends Controller
{
    public function index(
        Request $request
    ): JsonResponse {
        $query = $this->withPlanningLimits(Product::query())
            ->with([
                'inventoryBalance',

                'productUnits' => fn ($query) => $query
                    ->where(
                        'is_base',
                        true
                    )
                    ->with(
                        'unit:id,code,name'
                    ),
            ]);

        if ($request->filled('search')) {
            $search =
                (string) $request->query(
                    'search'
                );

            $query->where(
                function ($query) use (
                    $search
                ) {
                    $query
                        ->where(
                            'sku',
                            'like',
                            "%{$search}%"
                        )
                        ->orWhere(
                            'name',
                            'like',
                            "%{$search}%"
                        );
                }
            );
        }

        if (
            $request->has(
                'is_active'
            )
        ) {
            $query->where(
                'is_active',
                $request->boolean(
                    'is_active'
                )
            );
        }

        $query->orderBy('name');

        $perPage = min(
            max(
                $request->integer(
                    'per_page',
                    20
                ),
                1
            ),
            100
        );

        $products =
            $query->paginate(
                $perPage
            );

        return response()->json([
            'data' => InventoryResource::collection(
                $products
                    ->getCollection()
            )->resolve(),

            'meta' => [
                'current_page' => $products
                    ->currentPage(),

                'per_page' => $products
                    ->perPage(),

                'total' => $products
                    ->total(),

                'last_page' => $products
                    ->lastPage(),
            ],
        ]);
    }

    /** Batas stok dari kebijakan perencanaan (satu sumber untuk kasir & owner). */
    private function withPlanningLimits(Builder $query): Builder
    {
        $policy = fn (string $column) => DB::table('inventory_planning_policies')
            ->select($column)->whereColumn('product_id', 'products.id')->limit(1);

        return $query->select('products.*')->addSelect([
            'planning_minimum_stock' => $policy('minimum_stock'),
            'planning_maximum_stock' => $policy('maximum_stock'),
        ]);
    }

    public function show(
        int $productId
    ): InventoryResource {
        $product = $this->withPlanningLimits(Product::query())
            ->with([
                'inventoryBalance',

                'productUnits' => fn ($query) => $query
                    ->where(
                        'is_base',
                        true
                    )
                    ->with(
                        'unit:id,code,name'
                    ),
            ])
            ->findOrFail(
                $productId
            );

        return new InventoryResource(
            $product
        );
    }

    public function movements(
        Request $request,
        int $productId
    ): JsonResponse {
        Product::query()->findOrFail($productId);

        $movements = $this->paginateMovements(
            $request,
            StockMovement::query()
                ->with(['actor:id,name,username'])
                ->where('product_id', $productId)
        );

        return response()->json([
            'data' => StockMovementResource::collection(
                $movements->getCollection()
            )->resolve(),
            'meta' => $this->meta($movements),
        ]);
    }

    /** Mutasi semua produk, untuk halaman riwayat pergerakan stok. */
    public function allMovements(Request $request): JsonResponse
    {
        $movements = $this->paginateMovements(
            $request,
            StockMovement::query()->with([
                'actor:id,name,username',
                'product:id,sku,name',
            ])
        );

        $collection = $movements->getCollection();
        $references = $this->references($collection);

        return response()->json([
            'data' => $collection->map(fn (StockMovement $movement) => [
                ...(new StockMovementResource($movement))->resolve(),
                'product' => $movement->product === null ? null : [
                    'id' => $movement->product->id,
                    'sku' => $movement->product->sku,
                    'name' => $movement->product->name,
                ],
                'reference' => $references[$movement->source_type][$movement->source_id] ?? null,
            ])->all(),
            'meta' => $this->meta($movements),
        ]);
    }

    private function paginateMovements(Request $request, Builder $query): LengthAwarePaginator
    {
        if ($request->filled('movement_type')) {
            $query->where('movement_type', (string) $request->query('movement_type'));
        }

        if ($request->filled('date_from')) {
            $query->where('occurred_at', '>=', $request->query('date_from'));
        }

        if ($request->filled('date_to')) {
            $query->where('occurred_at', '<=', $request->query('date_to'));
        }

        return $query
            ->orderByDesc('occurred_at')
            ->orderByDesc('id')
            ->paginate(min(max($request->integer('per_page', 20), 1), 100));
    }

    /**
     * Nomor dokumen sumber per [source_type][source_id].
     *
     * @return array<string, array<int, string>>
     */
    private function references(Collection $movements): array
    {
        $ids = fn (array $types) => $movements
            ->whereIn('source_type', $types)
            ->pluck('source_id')
            ->unique()
            ->all();

        $saleNumbers = DB::table('sale_items')
            ->join('sales', 'sales.id', '=', 'sale_items.sale_id')
            ->whereIn('sale_items.id', $ids(['SALE_ITEM', 'SALE_CANCELLATION_ITEM']))
            ->pluck('sales.sale_number', 'sale_items.id')
            ->all();

        return [
            'SALE_ITEM' => $saleNumbers,
            'SALE_CANCELLATION_ITEM' => $saleNumbers,
            'PURCHASE_RECEIPT_ITEM' => DB::table('purchase_receipt_items')
                ->join('purchase_receipts', 'purchase_receipts.id', '=', 'purchase_receipt_items.purchase_receipt_id')
                ->whereIn('purchase_receipt_items.id', $ids(['PURCHASE_RECEIPT_ITEM']))
                ->pluck('purchase_receipts.receipt_number', 'purchase_receipt_items.id')
                ->all(),
            'STOCK_ADJUSTMENT' => DB::table('stock_adjustments')
                ->whereIn('id', $ids(['STOCK_ADJUSTMENT']))
                ->pluck('adjustment_number', 'id')
                ->all(),
        ];
    }

    private function meta(LengthAwarePaginator $paginator): array
    {
        return [
            'current_page' => $paginator->currentPage(),
            'per_page' => $paginator->perPage(),
            'total' => $paginator->total(),
            'last_page' => $paginator->lastPage(),
        ];
    }
}
