import type { InventoryCount, StocktakeSku } from '@/types/inventory'

/** SKU 当前所在的盘点中单据（冻结按仓库＋货主＋SKU 生效） */
export function countingStocktake(
  counts: InventoryCount[],
  warehouseCode: string,
  customerId: string,
  skuCode: string,
): InventoryCount | undefined {
  return counts.find(
    (c) =>
      c.status === 'COUNTING' &&
      c.warehouseCode === warehouseCode &&
      c.skus.some((k) => k.customerId === customerId && k.skuCode === skuCode),
  )
}

/** 所有作业共用冻结检查；一张单含多个SKU时，命中任一盘点即拒绝整次操作。 */
export function stocktakeFreezeIssue(
  counts: InventoryCount[],
  warehouseCode: string,
  skus: StocktakeSku[],
): { ok: false; errorKey: string; params: { sku: string; no: string } } | undefined {
  for (const { customerId, skuCode } of skus) {
    const count = countingStocktake(counts, warehouseCode, customerId, skuCode)
    if (count) return { ok: false, errorKey: 'outbound.error.countFrozen', params: { sku: skuCode, no: count.no } }
  }
  return undefined
}
