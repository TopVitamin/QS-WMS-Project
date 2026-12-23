import type { InboundOrder, InventoryRecord, PutawayOrder, SkuMaster } from '@/types/wms'
import { PRODUCT_FORM_I18N, PRODUCT_FORM_OPTIONS } from '@/lib/location-master'

export { PRODUCT_FORM_I18N, PRODUCT_FORM_OPTIONS }

export function skuMasterKey(row: Pick<SkuMaster, 'ownerCode' | 'code'>): string {
  return `${row.ownerCode}::${row.code}`
}

export function findSkuMaster(
  masters: SkuMaster[],
  ownerCode: string,
  code: string,
): SkuMaster | undefined {
  return masters.find((m) => m.ownerCode === ownerCode && m.code === code)
}

export function skuDetailPath(ownerCode: string, skuCode: string): string {
  return `/wms/master/skus/${encodeURIComponent(ownerCode)}/${encodeURIComponent(skuCode)}`
}

export function skuEditPath(ownerCode: string, skuCode: string): string {
  return `/wms/master/skus/${encodeURIComponent(ownerCode)}/${encodeURIComponent(skuCode)}/edit`
}

export type SkuMasterFormErrors = Partial<
  Record<
    | 'name'
    | 'unit'
    | 'productForm'
    | 'status'
    | 'shelfLifeDays'
    | 'inboundDays'
    | 'nearExpiryDays'
    | 'expiredDays'
    | 'snFormat'
    | 'expiryInequality',
    string
  >
>

export function validateSkuMasterForm(form: SkuMaster): SkuMasterFormErrors {
  const errors: SkuMasterFormErrors = {}
  if (!form.name.trim()) errors.name = 'required'
  if (!form.unit.trim()) errors.unit = 'required'
  if (!form.productForm) errors.productForm = 'required'
  if (!form.status) errors.status = 'required'

  if (form.snEnabled && form.snFormat?.trim()) {
    try {
      // eslint-disable-next-line no-new
      new RegExp(form.snFormat.trim())
    } catch {
      errors.snFormat = 'invalid'
    }
  }

  if (form.expiryEnabled) {
    const shelf = form.shelfLifeDays
    const inbound = form.inboundDays
    const near = form.nearExpiryDays
    const expired = form.expiredDays
    if (shelf == null || shelf <= 0) errors.shelfLifeDays = 'required'
    if (inbound == null || inbound < 0) errors.inboundDays = 'required'
    if (near == null || near < 0) errors.nearExpiryDays = 'required'
    if (expired == null || expired < 0) errors.expiredDays = 'required'
    if (
      inbound != null &&
      near != null &&
      expired != null &&
      (inbound < near || near < expired)
    ) {
      errors.expiryInequality = 'invalid'
    }
  }

  return errors
}

export function hasSkuStock(inventory: InventoryRecord[], customerId: string, skuCode: string): boolean {
  return inventory.some((r) => r.customerId === customerId && r.skuCode === skuCode && r.onHandQty > 0)
}

export function hasOpenSkuWork(
  inbounds: InboundOrder[],
  putawayOrders: PutawayOrder[],
  customerId: string,
  skuCode: string,
): boolean {
  const openInbound = inbounds.some(
    (o) =>
      o.customerId === customerId &&
      o.status !== 'COMPLETED' &&
      o.items.some((i) => i.skuCode === skuCode),
  )
  if (openInbound) return true
  return putawayOrders.some(
    (p) => p.customerId === customerId && p.status !== 'COMPLETED' && p.planLines.some((l) => l.skuCode === skuCode),
  )
}

/** SN、批次、效期开关能否切换（商品资料主PRD R09）：任一仓库有实际库存，或入库已开始作业，开和关都不行 */
export function traceSwitchLocked(
  customerId: string,
  skuCode: string,
  inventory: InventoryRecord[],
  inbounds: InboundOrder[],
): boolean {
  return (
    hasSkuStock(inventory, customerId, skuCode) ||
    inbounds.some(
      (o) =>
        o.customerId === customerId &&
        (o.status === 'RECEIVING' || o.status === 'PUTAWAYING') &&
        o.items.some((i) => i.skuCode === skuCode),
    )
  )
}

/** 三个开关里有没有被改动的 */
export function traceSwitchChanged(prev: SkuMaster, patch: Partial<SkuMaster>): boolean {
  return (['snEnabled', 'batchEnabled', 'expiryEnabled'] as const).some(
    (key) => patch[key] !== undefined && patch[key] !== prev[key],
  )
}

export function matchUpdatedRange(updatedAt: string, from: string, to: string): boolean {
  if (from) {
    const fromMs = new Date(from).getTime()
    if (new Date(updatedAt).getTime() < fromMs) return false
  }
  if (to) {
    const toMs = new Date(to).getTime() + 86_400_000
    if (new Date(updatedAt).getTime() > toMs) return false
  }
  return true
}
