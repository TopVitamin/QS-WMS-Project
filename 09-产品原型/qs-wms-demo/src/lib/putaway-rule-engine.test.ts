import { describe, expect, it } from 'vitest'
import { createSeedData } from '@/mock/seed'
import {
  evaluatePutawayRule,
  findPutawayRuleConflict,
  recommendLocationsForPutawayPlanLines,
  resolvePutawayRule,
  type PutawayRuleEngineContext,
} from './putaway-rule-engine'
import type { PutawayRule, PutawayRuleLine } from '@/types/putaway-rule'
import type { InventoryCount } from '@/types/inventory'

const seed = () => {
  const s = createSeedData()
  const ctx: PutawayRuleEngineContext = {
    putawayRules: s.putawayRules,
    locations: s.locations,
    locationMasters: s.locationMasters,
    zoneMasters: s.zoneMasters,
    inventory: s.inventory,
    putawayOrders: s.putawayOrders,
    containers: s.containers,
    skuMasters: s.skuMasters,
    inbounds: s.inbounds,
    inventoryCounts: s.inventoryCounts,
  }
  return { s, ctx }
}

const ruleLine = (overrides: Partial<PutawayRuleLine> = {}): PutawayRuleLine => ({
  lineId: 'R01',
  priority: 10,
  status: 'ENABLED',
  filterDocType: 'ALL',
  filterQuality: 'ALL',
  filterProductForm: 'ALL',
  filterContainerType: 'ALL',
  method: 'RECOMMEND_ZONE_EMPTY',
  ...overrides,
})

const rule = (lines: PutawayRuleLine[]): PutawayRule => ({
  code: 'PR-TEST',
  name: 'Test rule',
  warehouseCode: 'US-LA-01',
  customerIds: ['C10028'],
  status: 'ENABLED',
  lines,
  createdAt: '2026-10-01T00:00:00.000Z',
  createdBy: 'test',
  updatedAt: '2026-10-01T00:00:00.000Z',
  updatedBy: 'test',
})

describe('上架规则引擎', () => {
  it('规则头优先货主专属，其次仓库默认', () => {
    const { s } = seed()
    expect(resolvePutawayRule({ warehouseCode: 'US-LA-01', customerId: 'C10028' }, s.putawayRules)).toMatchObject({
      rule: { code: 'PR-USW-ANKR' },
      matchType: 'CUSTOMER',
    })
    expect(resolvePutawayRule({ warehouseCode: 'US-LA-01', customerId: 'C10031' }, s.putawayRules)).toMatchObject({
      rule: { code: 'PR-USW-DEFAULT' },
      matchType: 'WAREHOUSE_DEFAULT',
    })
  })

  it('同仓同货主默认规则冲突', () => {
    const { s } = seed()
    expect(
      findPutawayRuleConflict(
        { code: 'PR-NEW', warehouseCode: 'US-LA-01', customerIds: [], status: 'ENABLED' },
        s.putawayRules,
      ),
    ).toMatchObject({ code: 'PR-USW-DEFAULT' })
    expect(
      findPutawayRuleConflict(
        { code: 'PR-NEW', warehouseCode: 'US-LA-01', customerIds: ['C10028'], status: 'ENABLED' },
        s.putawayRules,
      ),
    ).toMatchObject({ code: 'PR-USW-ANKR', customerId: 'C10028' })
  })

  it('电池商品进入电池品专区', () => {
    const { s, ctx } = seed()
    const result = evaluatePutawayRule(
      s.putawayRules.find((candidate) => candidate.code === 'PR-USW-ANKR'),
      {
        warehouseCode: 'US-LA-01',
        customerId: 'C10028',
        docType: 'NORMAL_INBOUND',
        qualityType: 'GOOD',
        skuCode: 'BATT-01',
        containerType: 'CARTON',
      },
      ctx,
    )
    expect(result.recommendedLocationCode).toBe('BT-01-01')
    expect(result.matchedRuleLineId).toBe('R00')
  })

  it('最近一次上架库位：无历史时顺延下一行', () => {
    const { s, ctx } = seed()
    const result = evaluatePutawayRule(
      rule([ruleLine({ method: 'LAST_PUTAWAY_LOCATION' })]),
      {
        warehouseCode: 'US-LA-01',
        customerId: 'C10028',
        docType: 'NORMAL_INBOUND',
        qualityType: 'GOOD',
        skuCode: 'ODD-01',
        containerType: 'CARTON',
      },
      { ...ctx, putawayRules: s.putawayRules },
      { forcedRule: true },
    )
    expect(result.recommendedLocationCode).toBeUndefined()
    expect(result.traces[0]).toMatchObject({
      result: 'NO_LOCATION',
      reason: { code: 'noLastPutaway' },
    })
  })

  it('最近一次上架库位：从已提交上架单取最近落位', () => {
    const { s, ctx } = seed()
    const result = evaluatePutawayRule(
      rule([ruleLine({ method: 'LAST_PUTAWAY_LOCATION' })]),
      {
        warehouseCode: 'US-LA-01',
        customerId: 'C10028',
        docType: 'NORMAL_INBOUND',
        qualityType: 'GOOD',
        skuCode: 'CABLE-01',
        containerType: 'CARTON',
      },
      { ...ctx, putawayRules: s.putawayRules },
      { forcedRule: true },
    )
    expect(result.recommendedLocationCode).toBe('A-01-01')
    expect(result.traces[0]).toMatchObject({ result: 'HIT', locationCode: 'A-01-01' })
  })

  it('同单多行不同批次在虚拟占用下不互相冲突', () => {
    const { ctx } = seed()
    const result = recommendLocationsForPutawayPlanLines(
      {
        warehouseCode: 'US-LA-01',
        customerId: 'C10028',
        docType: 'NORMAL_INBOUND',
        containerType: 'CARTON',
        ruleCode: 'PR-TEST',
        lines: [
          { lineKey: '1', skuCode: 'LOT-DEMO-01', qualityType: 'GOOD', batchNo: 'BATCH-A' },
          { lineKey: '2', skuCode: 'LOT-DEMO-01', qualityType: 'GOOD', batchNo: 'BATCH-B' },
        ],
      },
      {
        ...ctx,
        putawayRules: [
          rule([
            ruleLine({
              method: 'RECOMMEND_ZONE_FIT',
              targetZoneCode: 'Z-STORE',
            }),
          ]),
        ],
      },
    )
    expect(result[0].locationCode).toBeTruthy()
    expect(result[1].locationCode).toBeTruthy()
    expect(result[0].locationCode).not.toBe(result[1].locationCode)
    expect(result[0].ruleCode).toBe('PR-TEST')
  })

  it('库区允许混放批次时，同一商品两批可以推荐到同一库位', () => {
    const { ctx } = seed()
    const result = recommendLocationsForPutawayPlanLines(
      {
        warehouseCode: 'US-LA-01',
        customerId: 'C10028',
        docType: 'NORMAL_INBOUND',
        containerType: 'CARTON',
        ruleCode: 'PR-TEST',
        lines: [
          { lineKey: '1', skuCode: 'LOT-DEMO-01', qualityType: 'GOOD', batchNo: 'BATCH-A' },
          { lineKey: '2', skuCode: 'LOT-DEMO-01', qualityType: 'GOOD', batchNo: 'BATCH-B' },
        ],
      },
      {
        ...ctx,
        zoneMasters: ctx.zoneMasters?.map((z) => (z.code === 'Z-STORE' ? { ...z, allowMixedLot: true } : z)),
        putawayRules: [rule([ruleLine({ method: 'RECOMMEND_ZONE_FIT', targetZoneCode: 'Z-STORE' })])],
      },
    )
    expect(result[0].locationCode).toBeTruthy()
    expect(result[1].locationCode).toBe(result[0].locationCode)
  })

  it('库区允许混放批次、库位单独设为不允许时，两批仍推荐到不同库位', () => {
    const { ctx } = seed()
    const input = {
      warehouseCode: 'US-LA-01',
      customerId: 'C10028',
      docType: 'NORMAL_INBOUND' as const,
      containerType: 'CARTON' as const,
      ruleCode: 'PR-TEST',
      lines: [
        { lineKey: '1', skuCode: 'LOT-DEMO-01', qualityType: 'GOOD' as const, batchNo: 'BATCH-A' },
        { lineKey: '2', skuCode: 'LOT-DEMO-01', qualityType: 'GOOD' as const, batchNo: 'BATCH-B' },
      ],
    }
    const rules = [rule([ruleLine({ method: 'RECOMMEND_ZONE_FIT', targetZoneCode: 'Z-STORE' })])]
    const zoneMasters = ctx.zoneMasters?.map((z) => (z.code === 'Z-STORE' ? { ...z, allowMixedLot: true } : z))
    const mixed = recommendLocationsForPutawayPlanLines(input, { ...ctx, zoneMasters, putawayRules: rules })
    const shared = mixed[0].locationCode
    const result = recommendLocationsForPutawayPlanLines(input, {
      ...ctx,
      zoneMasters,
      putawayRules: rules,
      locationMasters: ctx.locationMasters?.map((m) => (m.code === shared ? { ...m, allowMixedLot: false } : m)),
    })
    expect(result[0].locationCode).toBe(shared)
    expect(result[1].locationCode).toBeTruthy()
    expect(result[1].locationCode).not.toBe(shared)
  })

  it('一库位一货主：其他货主占用的库位先被剔除', () => {
    const { s, ctx } = seed()
    const otherOwner = s.inventory.find(
      (row) => row.warehouseCode === 'US-LA-01' && row.locationCode === 'A-01-01' && row.onHandQty > 0,
    )
    expect(otherOwner).toBeTruthy()
    const result = evaluatePutawayRule(
      {
        ...rule([
          ruleLine({
            method: 'FIXED_LOCATION',
            fixedLocationCode: 'A-01-01',
          }),
        ]),
        customerIds: [],
      },
      {
        warehouseCode: 'US-LA-01',
        customerId: otherOwner!.customerId === 'C10028' ? 'C10031' : 'C10028',
        docType: 'NORMAL_INBOUND',
        qualityType: 'GOOD',
        skuCode: 'CABLE-01',
        containerType: 'CARTON',
      },
      { ...ctx, putawayRules: s.putawayRules },
      { forcedRule: true },
    )
    expect(result.traces[0].result).toBe('NO_LOCATION')
    expect(result.recommendedLocationCode).toBeUndefined()
    expect(result.traces[0].reason).toMatchObject({
      code: 'candidateRejected',
      locationCode: 'A-01-01',
      detail: 'otherOwner',
    })
    expect(result.traces[0].candidates[0]).toMatchObject({ locationCode: 'A-01-01', reason: 'otherOwner' })
  })

  it('不良品不会被推荐到存储或拣货库位', () => {
    const { ctx } = seed()
    const result = evaluatePutawayRule(
      rule([
        ruleLine({
          method: 'FIXED_LOCATION',
          fixedLocationCode: 'S-A-01',
        }),
      ]),
      {
        warehouseCode: 'US-LA-01',
        customerId: 'C10028',
        docType: 'NORMAL_INBOUND',
        qualityType: 'DEFECTIVE',
        skuCode: 'CABLE-01',
        containerType: 'CARTON',
      },
      ctx,
      { forcedRule: true },
    )
    expect(result.traces[0].reason).toMatchObject({
      code: 'candidateRejected',
      locationCode: 'S-A-01',
      detail: 'qualityMismatch',
    })
  })

  it('盘点冻结中的库位不推荐', () => {
    const { ctx } = seed()
    const count: InventoryCount = {
      no: 'ST-TEST-FREEZE',
      warehouseCode: 'US-LA-01',
      skus: [{ customerId: 'C10028', skuCode: 'CABLE-01' }],
      source: 'PLAN',
      discoveries: [],
      status: 'COUNTING',
      createdBy: 'test',
      createdAt: '2026-10-01T00:00:00.000Z',
      lines: [],
    }
    const result = evaluatePutawayRule(
      rule([
        ruleLine({
          method: 'FIXED_LOCATION',
          fixedLocationCode: 'A-01-01',
        }),
      ]),
      {
        warehouseCode: 'US-LA-01',
        customerId: 'C10028',
        docType: 'NORMAL_INBOUND',
        qualityType: 'GOOD',
        skuCode: 'CABLE-01',
        containerType: 'CARTON',
      },
      { ...ctx, inventoryCounts: [count] },
      { forcedRule: true },
    )
    expect(result.traces[0].reason).toMatchObject({ code: 'candidateRejected', detail: 'frozen' })
  })
})
