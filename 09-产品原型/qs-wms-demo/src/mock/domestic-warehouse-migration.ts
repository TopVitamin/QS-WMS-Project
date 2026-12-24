import { createAllocationRules } from './seeds/allocation-rules'
import { createPutawayRules } from './seeds/putaway-rules'
import { createCarrierMasters } from './carrier-masters'
import { createChannelMasters } from './channel-masters'
import { enrichSeedDocuments } from './document-enrichment'
import { addOpeningStock, playDomesticFlows } from './domestic-seed'
import { createLocationMasters, projectLocation } from './location-masters'
import type { SeedData } from './seed'
import { fillMissingWmsBatchNos } from './wms-batch-no'
import { createWarehouseMasters } from './warehouse-masters'
import { createZoneMasters } from './zone-masters'
import { warehouses } from '@/config/warehouses'

const SZ = 'CN-SZ-01'

/** 按键补缺：旧数据里已有的行一律保留，只追加缺的 */
function addMissing<T>(current: T[] | undefined, incoming: T[], keyOf: (row: T) => string): T[] {
  const has = new Set((current ?? []).map(keyOf))
  return [...(current ?? []), ...incoming.filter((row) => !has.has(keyOf(row)))]
}

/**
 * v50→v51：深圳自营仓纳入一期。补仓库、库区库位、规则、渠道和深圳仓演示单据，
 * 并给已有单据补平台、客户、箱托数等展示字段；用户已做的操作、单号和库存都保留。
 */
export function migrateDomesticWarehouse(persisted: unknown): unknown {
  if (!persisted || typeof persisted !== 'object') return persisted
  const state = persisted as SeedData
  const kindOf = new Map(warehouses.map((w) => [w.code, w.kind]))
  const byWarehouse = (row: { warehouseCode: string; code: string }) => `${row.warehouseCode}|${row.code}`
  const locationMasters = addMissing(
    state.locationMasters,
    createLocationMasters().filter((l) => l.warehouseCode === SZ),
    byWarehouse,
  )
  const base: SeedData = {
    ...state,
    warehouses: addMissing(
      (state.warehouses ?? []).map((w) => ({ ...w, kind: w.kind ?? kindOf.get(w.code) ?? 'OVERSEAS' })),
      warehouses,
      (w) => w.code,
    ),
    warehouseMasters: addMissing(
      (state.warehouseMasters ?? []).map((w) => ({ ...w, kind: w.kind ?? kindOf.get(w.code) ?? 'OVERSEAS' })),
      createWarehouseMasters(),
      (w) => w.code,
    ),
    zoneMasters: addMissing(
      state.zoneMasters,
      createZoneMasters().filter((z) => z.warehouseCode === SZ),
      byWarehouse,
    ),
    locationMasters,
    locations: locationMasters.map(projectLocation),
    putawayRules: addMissing(
      state.putawayRules,
      createPutawayRules().filter((r) => r.warehouseCode === SZ),
      (r) => r.code,
    ),
    allocationRules: addMissing(
      state.allocationRules,
      createAllocationRules().filter((r) => r.warehouseCode === SZ),
      (r) => r.code,
    ),
    carrierMasters: addMissing(state.carrierMasters, createCarrierMasters(), (c) => c.code),
    channelMasters: addMissing(state.channelMasters, createChannelMasters(), (c) => c.code),
  }
  let withDocuments = base
  if (!base.inbounds.some((o) => o.warehouseCode === SZ)) {
    try {
      withDocuments = playDomesticFlows(base)
    } catch {
      // 用户改过规则或货主状态时，深圳仓演示单据可能推不下去：保留资料，单据留给用户自己建
    }
  }
  return enrichSeedDocuments(withDocuments)
}

/**
 * v51→v52：补深圳仓上线前已在库的演示库存，并给没有 WMS批次号的旧库存补号。
 * 目标库位已被其他货主占用时不补这批库存，避免一库位两货主。
 */
export function migrateDomesticOpeningStock(persisted: unknown): unknown {
  if (!persisted || typeof persisted !== 'object') return persisted
  const state = persisted as SeedData
  const next = addOpeningStock(state)
  const added = next.inventory.slice(state.inventory.length)
  const conflict = added.some((row) =>
    state.inventory.some(
      (r) =>
        r.warehouseCode === row.warehouseCode &&
        r.locationCode === row.locationCode &&
        r.customerId !== row.customerId &&
        r.onHandQty > 0,
    ),
  )
  return fillMissingWmsBatchNos(conflict ? state : next)
}
