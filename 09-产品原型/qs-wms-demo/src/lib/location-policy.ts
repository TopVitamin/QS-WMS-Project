import type { SeedData } from '@/mock/seed'
import type { LocationMaster, LocationType, SkuMaster, ZoneMaster } from '@/types/wms'
import { effectiveAllowMixedLot, zoneTypeToLocationType } from './location-master'

/**
 * 库区的带电与混放策略（库区资料主PRD R11、库位资料主PRD R05、R06）。
 * 上架与移库共用整套；返库只查带电，保证退拣的货总能放回原拣货库位。
 */
export type LocationPolicyIssue = 'BATTERY_REQUIRED' | 'BATTERY_RESERVED' | 'MIXED_QUALITY' | 'MIXED_SKU' | 'MIXED_LOT'

export interface PolicyGoods {
  customerId: string
  skuCode?: string
  qualityType: 'GOOD' | 'DEFECTIVE'
  batchNo?: string
}

export function locationPolicyIssue(input: {
  goods: PolicyGoods
  master?: Pick<LocationMaster, 'allowMixedLot'>
  zone?: ZoneMaster
  locationType: LocationType
  skuMaster?: Pick<SkuMaster, 'isBattery' | 'batchEnabled'>
  /** 目标库位上已有的货，含已保存未提交的落位 */
  rows: Array<PolicyGoods & { skuCode: string }>
}): LocationPolicyIssue | undefined {
  const { goods, master, zone, locationType, skuMaster, rows } = input
  // 不良品只进不良隔离区，不受电池专区限制，否则残损电池品没有库位可放
  if (goods.skuCode && goods.qualityType === 'GOOD') {
    const isBattery = skuMaster?.isBattery === true
    if (isBattery && zone?.batteryAllowed !== true) return 'BATTERY_REQUIRED'
    if (!isBattery && zone?.batteryAllowed === true) return 'BATTERY_RESERVED'
  }
  if (zone?.allowMixedQuality !== true && rows.some((row) => row.qualityType !== goods.qualityType))
    return 'MIXED_QUALITY'
  if (!goods.skuCode) return undefined
  const allowMixedSku = zone?.allowMixedSku ?? locationType !== 'PICK'
  if (!allowMixedSku && rows.some((row) => row.skuCode !== goods.skuCode)) return 'MIXED_SKU'
  if (
    skuMaster?.batchEnabled &&
    !effectiveAllowMixedLot(master, zone) &&
    rows.some(
      (row) =>
        row.customerId === goods.customerId &&
        row.skuCode === goods.skuCode &&
        (row.batchNo ?? '') !== (goods.batchNo ?? ''),
    )
  )
    return 'MIXED_LOT'
  return undefined
}

type PolicyState = Pick<SeedData, 'locationMasters' | 'zoneMasters' | 'skuMasters'>
type Goods = PolicyGoods & { warehouseCode: string; skuCode: string }

function targetPolicy(s: PolicyState, goods: Goods, code: string) {
  const master = s.locationMasters.find((l) => l.warehouseCode === goods.warehouseCode && l.code === code)
  if (!master) return undefined
  return {
    goods,
    master,
    zone: s.zoneMasters.find((z) => z.warehouseCode === goods.warehouseCode && z.code === master.zoneCode),
    locationType: zoneTypeToLocationType(master.zoneType),
    skuMaster: s.skuMasters.find((m) => m.customerId === goods.customerId && m.code === goods.skuCode),
  }
}

/** 所在库区已停用：库区停用不改库位状态，新落位要单独拦 */
export function zoneDisabled(
  s: Pick<SeedData, 'locationMasters' | 'zoneMasters'>,
  warehouseCode: string,
  code: string,
): boolean {
  const zoneCode = s.locationMasters.find((l) => l.warehouseCode === warehouseCode && l.code === code)?.zoneCode
  return s.zoneMasters.some((z) => z.warehouseCode === warehouseCode && z.code === zoneCode && z.status === 'DISABLED')
}

/** 只查带电 */
export function batteryIssue(s: PolicyState, goods: Goods, code: string): LocationPolicyIssue | undefined {
  const target = targetPolicy(s, goods, code)
  return target && locationPolicyIssue({ ...target, rows: [] })
}

/** 移库目标的带电与混放校验 */
export function stockPolicyIssue(
  s: PolicyState & Pick<SeedData, 'inventory'>,
  goods: Goods,
  code: string,
): LocationPolicyIssue | undefined {
  const target = targetPolicy(s, goods, code)
  if (!target) return undefined
  const rows = s.inventory.filter(
    (r) => r.warehouseCode === goods.warehouseCode && r.locationCode === code && r.onHandQty > 0,
  )
  return locationPolicyIssue({ ...target, rows })
}
