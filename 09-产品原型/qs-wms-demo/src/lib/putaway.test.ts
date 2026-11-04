import { describe, expect, it } from 'vitest'
import { applySavePutawayLine } from '@/mock/putaway-actions'
import { createSeedData } from '@/mock/seed'
import type { PutawayOrder } from '@/types/inbound'
import { NO_SUGGESTED_STOP, putawayStops, validatePutawayLocation } from './putaway'

const seed = () => {
  const s = createSeedData()
  return {
    s,
    ctx: {
      locations: s.locations,
      inventory: s.inventory,
      putawayOrders: s.putawayOrders,
      locationMasters: s.locationMasters,
      skuMasters: s.skuMasters,
      zoneMasters: s.zoneMasters,
      inventoryCounts: s.inventoryCounts,
    },
  }
}
const shape = (stops: ReturnType<typeof putawayStops>) =>
  stops.map((st) => [st.location, st.lines.map((l) => `${l.skuCode}${l.batchNo ? `/${l.batchNo}` : ''}`)])

describe('PDA 上架路径（按推荐库位逐站）', () => {
  it('0011 一个容器三种商品分两站：A-01-01 线材，B-01-03 两个新商品', () => {
    const { s, ctx } = seed()
    const order = s.putawayOrders.find((p) => p.putawayNo === 'PA-20261011-0001')!
    expect(order.status).toBe('PENDING')
    expect(shape(putawayStops(order, ctx))).toEqual([
      ['A-01-01', ['CABLE-01']],
      ['P-B-02', ['ANKR-001']],
      ['P-B-03', ['ANKR-002']],
    ])
  })

  it('只排还没落满的行；保存落位不动库存，剩下的站和推荐不变', () => {
    const { s, ctx } = seed()
    const res = applySavePutawayLine(s, {
      putawayNo: 'PA-20261011-0001',
      locationCode: 'A-01-01',
      planLineNo: 1,
      qty: 2,
    })
    expect(res.ok).toBe(true)
    const saved = res.order!
    expect(shape(putawayStops(saved, { ...ctx, putawayOrders: res.patch!.putawayOrders! }))).toEqual([
      ['P-B-02', ['ANKR-001']],
      ['P-B-03', ['ANKR-002']],
    ])
  })

  it('同商品多批次在同一站，按应上架行分开', () => {
    const { s, ctx } = seed()
    const order = s.putawayOrders.find((p) => p.putawayNo === 'PA-20261005-0001')!
    expect(shape(putawayStops(order, ctx))).toEqual([['A-01-01', ['CABLE-01/BATCH-2026-A', 'CABLE-01/BATCH-2026-B']]])
  })

  it('没有推荐库位的行归到最后一站', () => {
    const { s, ctx } = seed()
    const base = s.putawayOrders.find((p) => p.putawayNo === 'PA-20261004-0002')!
    /** 不良隔离库位只有 DEFECT-01，且已有线材不良品：新商品找不到推荐库位 */
    const order: PutawayOrder = {
      ...base,
      planLines: [
        { lineNo: 1, receiptLineNo: 1, skuCode: 'ANKR-001', planQty: 1 },
        {
          lineNo: 2,
          receiptLineNo: 1,
          skuCode: 'CABLE-01',
          planQty: 2,
          suggestedLocationCode: 'DEFECT-01',
          matchedRuleCode: 'PR-USW-DEFAULT',
          matchedRuleLineId: 'R05',
        },
      ],
    }
    expect(shape(putawayStops(order, ctx))).toEqual([
      ['DEFECT-01', ['CABLE-01']],
      [NO_SUGGESTED_STOP, ['ANKR-001']],
    ])
  })

  it('现场改扫校验商品形态，不能绕过规则引擎', () => {
    const { s, ctx } = seed()
    const order = s.putawayOrders.find((p) => p.putawayNo === 'PA-20261011-0001')!
    const line = order.planLines.find((candidate) => candidate.skuCode === 'ANKR-001')!
    expect(validatePutawayLocation(order, 'S-A-01', ctx, line)).toBe('pdaPutaway.error.productForm')
  })

  it('现场改扫校验电池专区，普通库区不能放电池品', () => {
    const { s, ctx } = seed()
    const base = s.putawayOrders.find((p) => p.putawayNo === 'PA-20261011-0001')!
    const order: PutawayOrder = {
      ...base,
      planLines: [{ lineNo: 1, receiptLineNo: 1, skuCode: 'BATT-01', planQty: 1 }],
    }
    const line = order.planLines[0]
    expect(validatePutawayLocation(order, 'S-A-02', ctx, line)).toBe('pdaPutaway.error.batteryZoneRequired')
    expect(validatePutawayLocation(order, 'BT-01-01', ctx, line)).toBeNull()
  })

  it('混放批次：库位单独设置优先，没设跟随所属库区', () => {
    const { s, ctx } = seed()
    const base = s.putawayOrders.find((p) => p.putawayNo === 'PA-20261005-0001')!
    // C-01-01 已有 LOT-DEMO-01 的 LOT-202610，再放另一批
    const order: PutawayOrder = {
      ...base,
      planLines: [{ lineNo: 1, receiptLineNo: 1, skuCode: 'LOT-DEMO-01', batchNo: 'LOT-NEW', planQty: 1 }],
    }
    const line = order.planLines[0]
    // 库位资料里把 C-01-01 挂到存储库区 Z-STORE，用它的混放设置
    const zoneCode = 'Z-STORE'
    const zone = s.zoneMasters.find((z) => z.warehouseCode === 'US-LA-01' && z.code === zoneCode)!
    const master = {
      warehouseCode: 'US-LA-01',
      zoneCode,
      zoneType: zone.zoneType,
      code: 'C-01-01',
      status: 'ENABLED' as const,
      productForms: [],
      createdAt: '',
      createdBy: '',
      updatedAt: '',
      updatedBy: '',
    }
    const withLocation = (allowMixedLot?: boolean, zoneAllow?: boolean) => ({
      ...ctx,
      locationMasters: [...ctx.locationMasters.filter((m) => m.code !== 'C-01-01'), { ...master, allowMixedLot }],
      zoneMasters: ctx.zoneMasters.map((z) => (z.code === zoneCode ? { ...z, allowMixedLot: zoneAllow } : z)),
    })
    expect(validatePutawayLocation(order, 'C-01-01', withLocation(undefined, false), line)).toBe(
      'pdaPutaway.error.batchMismatch',
    )
    expect(validatePutawayLocation(order, 'C-01-01', withLocation(undefined, true), line)).toBeNull()
    expect(validatePutawayLocation(order, 'C-01-01', withLocation(true, false), line)).toBeNull()
    expect(validatePutawayLocation(order, 'C-01-01', withLocation(false, true), line)).toBe(
      'pdaPutaway.error.batchMismatch',
    )
  })
})
