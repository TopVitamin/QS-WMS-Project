import type { SeedData } from './seed'
import { createLocationMasters, projectLocation } from './location-masters'
import { createZoneMasters } from './zone-masters'

const keyOf = (row: { warehouseCode: string; code: string }) => `${row.warehouseCode}|${row.code}`

/** 效期样例商品原来没填允许入库天数，收货准入无从判断；只补空值，不覆盖用户改过的 */
const INBOUND_DAYS: Record<string, { inboundDays: number; expiredDays: number }> = {
  A001: { inboundDays: 180, expiredDays: 0 },
  A002: { inboundDays: 180, expiredDays: 0 },
  A009: { inboundDays: 40, expiredDays: 0 },
  'LOT-DEMO-01': { inboundDays: 180, expiredDays: 0 },
}

/**
 * v49→v50：作业库位并入库位资料。补上资料里缺的库区和库位，再由资料重新投影作业清单；
 * 已有单据、库存和用户新建的库区库位都保留。
 */
export function migrateLocationMasters(persisted: unknown): unknown {
  if (!persisted || typeof persisted !== 'object') return persisted
  const state = persisted as Partial<SeedData>
  const zones = state.zoneMasters ?? []
  const masters = state.locationMasters ?? []
  const hasZone = new Set(zones.map(keyOf))
  const hasMaster = new Set(masters.map(keyOf))
  const zoneMasters = [...zones, ...createZoneMasters().filter((z) => !hasZone.has(keyOf(z)))]
  const locationMasters = [...masters, ...createLocationMasters().filter((l) => !hasMaster.has(keyOf(l)))]
  const skuMasters = (state.skuMasters ?? []).map((m) => {
    const sample = m.customerId === 'C10028' && m.expiryEnabled ? INBOUND_DAYS[m.code] : undefined
    if (!sample || m.inboundDays != null) return m
    return {
      ...m,
      inboundDays: sample.inboundDays,
      expiredDays: m.expiredDays ?? sample.expiredDays,
      nearExpiryDays: Math.min(m.nearExpiryDays ?? sample.inboundDays, sample.inboundDays),
    }
  })
  return { ...state, zoneMasters, locationMasters, skuMasters, locations: locationMasters.map(projectLocation) }
}
