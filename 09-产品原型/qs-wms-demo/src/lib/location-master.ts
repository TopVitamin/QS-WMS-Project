import type {
  InventoryRecord,
  LocationMaster,
  LocationType,
  ProductFormFactor,
  ZoneMaster,
  ZoneType,
} from '@/types/wms'
import type { InventoryCount } from '@/types/inventory'
import type { InboundOrder, PutawayOrder, ReceiptRecord } from '@/types/inbound'
import type { OutboundPickTask, OutboundPutback } from '@/types/outbound'
import type { ReturnOrder, ReturnReceiptRecord } from '@/types/return'

/** 库区类型 → 作业库位类型；不良隔离在作业侧叫 DEFECT */
export function zoneTypeToLocationType(zoneType: ZoneType): LocationType {
  return zoneType === 'DEFECT_ISOLATION' ? 'DEFECT' : zoneType
}

export const ZONE_TYPE_I18N: Record<ZoneType, string> = {
  STORAGE: 'masterLocation.zoneTypes.STORAGE',
  PICK: 'masterLocation.zoneTypes.PICK',
  STAGING: 'masterLocation.zoneTypes.STAGING',
  DEFECT_ISOLATION: 'masterLocation.zoneTypes.DEFECT_ISOLATION',
  EXCEPTION: 'masterLocation.zoneTypes.EXCEPTION',
}

export const PRODUCT_FORM_I18N: Record<ProductFormFactor, string> = {
  SMALL: 'masterLocation.productForm.SMALL',
  LARGE: 'masterLocation.productForm.LARGE',
  IRREGULAR: 'masterLocation.productForm.IRREGULAR',
}

export const PRODUCT_FORM_OPTIONS: ProductFormFactor[] = ['SMALL', 'LARGE', 'IRREGULAR']

export type LocationMasterFormErrors = Partial<
  Record<'zoneCode' | 'code' | 'status' | 'putawaySequence' | 'pickSequence', string>
>

export function validateLocationMasterForm(form: LocationMaster): LocationMasterFormErrors {
  const errors: LocationMasterFormErrors = {}
  if (!form.zoneCode.trim()) errors.zoneCode = 'required'
  if (!form.code.trim()) errors.code = 'required'
  if (!form.status) errors.status = 'required'
  if (form.putawaySequence != null && (form.putawaySequence < 0 || !Number.isInteger(form.putawaySequence))) {
    errors.putawaySequence = 'invalid'
  }
  if (form.pickSequence != null && (form.pickSequence < 0 || !Number.isInteger(form.pickSequence))) {
    errors.pickSequence = 'invalid'
  }
  return errors
}

export function findZone(zones: ZoneMaster[], code: string): ZoneMaster | undefined {
  return zones.find((z) => z.code === code)
}

export function locationKey(row: Pick<LocationMaster, 'warehouseCode' | 'code'>): string {
  return `${row.warehouseCode}::${row.code}`
}

export function isLocationOccupied(
  loc: LocationMaster,
  inventory: InventoryRecord[],
  work?: LocationWorkReferences,
): boolean {
  if (loc.occupyingCustomerId) return true
  return (
    inventory.some(
      (r) =>
        r.warehouseCode === loc.warehouseCode &&
        r.locationCode === loc.code &&
        (r.onHandQty > 0 || (r.lockedQty ?? 0) > 0 || (r.allocatedQty ?? 0) > 0),
    ) || hasOpenLocationWork(loc, work)
  )
}

export interface LocationWorkReferences {
  inbounds?: InboundOrder[]
  receiptRecords?: ReceiptRecord[]
  returnOrders?: ReturnOrder[]
  returnReceipts?: ReturnReceiptRecord[]
  putawayOrders?: PutawayOrder[]
  outboundPickTasks?: OutboundPickTask[]
  outboundPutbacks?: OutboundPutback[]
  inventoryCounts?: InventoryCount[]
}

/** 空库位仍可能被未提交作业引用；这些引用同样阻止停用、换区或随库区停用。 */
export function hasOpenLocationWork(loc: LocationMaster, refs?: LocationWorkReferences): boolean {
  if (!refs) return false
  const sameLocation = (warehouseCode: string, code?: string) =>
    warehouseCode === loc.warehouseCode && code === loc.code
  const openInboundNos = new Set(
    (refs.inbounds ?? [])
      .filter((o) => o.status !== 'COMPLETED' && o.status !== 'CANCELLED')
      .map((o) => o.inboundNo),
  )
  if (
    (refs.receiptRecords ?? []).some(
      (r) => openInboundNos.has(r.inboundNo) && sameLocation(r.warehouseCode, r.stagingLocationCode),
    )
  ) return true

  const openReturnNos = new Set(
    (refs.returnOrders ?? [])
      .filter((r) => r.status !== 'COMPLETED' && r.status !== 'CANCELLED')
      .map((r) => r.returnNo),
  )
  if (
    (refs.returnReceipts ?? []).some(
      (r) => openReturnNos.has(r.returnNo) && sameLocation(r.warehouseCode, r.stagingLocationCode),
    )
  ) return true

  if (
    (refs.putawayOrders ?? []).some(
      (p) =>
        p.warehouseCode === loc.warehouseCode &&
        p.status !== 'COMPLETED' &&
        (p.stagingLocationCode === loc.code || p.actualLines.some((a) => !a.submitted && a.locationCode === loc.code)),
    )
  ) return true

  if (
    (refs.outboundPickTasks ?? []).some(
      (t) =>
        t.warehouseCode === loc.warehouseCode &&
        (t.status === 'PENDING_PICK' || t.status === 'PICKING') &&
        (t.stagingCode === loc.code ||
          t.lines.some(
            (l) =>
              l.locationCode === loc.code &&
              l.plannedQty - l.pickedQty - l.shortageQty > 0,
          )),
    )
  ) return true

  if (
    (refs.outboundPutbacks ?? []).some(
      (p) =>
        p.warehouseCode === loc.warehouseCode &&
        p.status !== 'COMPLETED' &&
        p.lines.some(
          (l) =>
            l.fromLocation === loc.code ||
            l.targetLocation === loc.code ||
            l.placements?.some((placement) => placement.location === loc.code),
        ),
    )
  ) return true

  return (refs.inventoryCounts ?? []).some(
    (c) =>
      c.warehouseCode === loc.warehouseCode &&
      c.status === 'COUNTING' &&
      c.lines.some((l) => l.locationCode === loc.code),
  )
}

export function enabledZonesForWarehouse(zones: ZoneMaster[], warehouseCode: string): ZoneMaster[] {
  return zones.filter((z) => z.warehouseCode === warehouseCode && z.status === 'ENABLED')
}

export function hasAnyEnabledZone(zones: ZoneMaster[]): boolean {
  return zones.some((z) => z.status === 'ENABLED')
}

export function locationDetailPath(warehouseCode: string, code: string): string {
  return `/wms/master/locations/${encodeURIComponent(code)}?wh=${encodeURIComponent(warehouseCode)}`
}

export function locationEditPath(warehouseCode: string, code: string): string {
  return `/wms/master/locations/${encodeURIComponent(code)}/edit?wh=${encodeURIComponent(warehouseCode)}`
}

export { parseWarehouseScopeQuery as parseLocationWarehouse } from '@/lib/master-data'

/** 新增货位表单的初始值（新建默认启用，状态不在表单里维护） */
export function createEmptyLocationForm(warehouseCode = '', zoneCode = ''): LocationMaster {
  return {
    warehouseCode,
    zoneCode,
    zoneType: 'PICK',
    code: '',
    status: 'ENABLED',
    productForms: [],
    createdAt: '',
    createdBy: '',
    updatedAt: '',
    updatedBy: '',
  }
}

/** 库位混放批次的取值：跟随库区，或库位单独允许／不允许 */
export type LocationMixedLotMode = 'FOLLOW' | 'ALLOW' | 'DENY'

export function mixedLotModeOf(allowMixedLot: boolean | undefined): LocationMixedLotMode {
  return allowMixedLot === undefined ? 'FOLLOW' : allowMixedLot ? 'ALLOW' : 'DENY'
}

export function allowMixedLotOfMode(mode: LocationMixedLotMode): boolean | undefined {
  return mode === 'FOLLOW' ? undefined : mode === 'ALLOW'
}

/** 库位实际是否允许同 SKU 混放批次：库位单独设了以库位为准，否则跟随所属库区（默认不允许） */
export function effectiveAllowMixedLot(
  location: Pick<LocationMaster, 'allowMixedLot'> | undefined,
  zone: { allowMixedLot?: boolean } | undefined,
): boolean {
  return (location?.allowMixedLot ?? zone?.allowMixedLot) === true
}
