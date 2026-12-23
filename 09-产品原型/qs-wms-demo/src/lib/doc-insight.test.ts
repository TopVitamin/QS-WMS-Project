import { describe, expect, it } from 'vitest'
import { createSeedData } from '@/mock/seed'
import { migrateDomesticWarehouse } from '@/mock/domestic-warehouse-migration'
import { deriveBalances, deriveSkuStocks } from '@/lib/inventory-derive'
import {
  containerSourceEvent,
  containerStaySince,
  containerStep,
  childContainers,
  indexContainerTracks,
} from './container-insight'
import { containerContents, containerSummary } from './container-derive'
import {
  indexOutbound,
  indexPickWork,
  indexSkus,
  indexStagedSince,
  indexStaging,
  indexStockOrigin,
  measureGoods,
} from './doc-insight'
import { indexSkuStock, openInboundQty, stockAgeDays } from './stock-insight'

const SZ = 'CN-SZ-01'
const NOW = Date.parse('2026-11-06T18:30:00.000Z')
const seed = createSeedData()
const inboundOf = (upstreamNo: string) => seed.inbounds.find((o) => o.upstreamNo === upstreamNo)!
const outboundOf = (upstreamNo: string) => seed.outboundOrders.find((o) => o.upstreamNo === upstreamNo)!

describe('收货暂存与上架汇总', () => {
  const of = indexStaging(seed.putawayOrders, 'INBOUND')

  it('没上架的整托留在暂存，件数和待上架容器对得上，并记下从什么时候开始放的', () => {
    const row = of(inboundOf('ERP-SHTZ-261104-01').inboundNo)
    expect(row).toMatchObject({ stagingQty: 400, pendingContainers: ['TP-SZ-005'] })
    expect(row.oldestSince).toBeTruthy()
  })

  it('上架完的单不再有暂存，但还能看到收货用过哪些容器', () => {
    const row = of(inboundOf('ERP-SHTZ-261102-01').inboundNo)
    expect(row.stagingQty).toBe(0)
    expect(row.pendingContainers).toEqual([])
    expect(row.usedContainers).toEqual(expect.arrayContaining(['TP-SZ-001', 'TP-SZ-002', 'TP-SZ-003']))
  })
})

describe('出库暂存与装箱汇总', () => {
  const of = indexOutbound(seed.outboundPickTasks, seed.outboundVerifications)

  it('拣完没复核的算已拣未复核', () => {
    expect(of(outboundOf('ERP-XS-261106-003'))).toMatchObject({ pickedUnverified: 1740, verifiedUnshipped: 0 })
  })
  it('装好托等装柜的算已复核未出库', () => {
    expect(of(outboundOf('ERP-DB-261105-008'))).toMatchObject({
      pickedUnverified: 0,
      verifiedUnshipped: 2300,
      pallets: 3,
    })
  })
  it('已出库的单不再占暂存', () => {
    expect(of(outboundOf('ERP-XS-261104-011'))).toMatchObject({ pickedUnverified: 0, verifiedUnshipped: 0, boxes: 3 })
  })
})

it('拣货任务带出订单类型、渠道、客户和来源容器', () => {
  const order = outboundOf('ERP-XS-261106-003')
  const work = indexPickWork(
    seed.outboundOrders,
    seed.inventory,
    seed.locations,
  )(seed.outboundPickTasks.filter((t) => t.orderNo === order.no))
  expect(work).toMatchObject({ types: ['WHOLESALE'], channelCodes: ['CH-SZ-PICKUP'], skuKinds: 2 })
  expect(work.containerNos.length).toBeGreaterThan(0)
  expect(work.appointmentAt).toBe(order.trade!.appointmentAt)
})

it('重量体积按仓内规格估算，缺规格时标出不完整', () => {
  const skuOf = indexSkus(seed.skuMasters)
  expect(measureGoods([{ skuCode: 'QS-CHG65', qty: 100 }], 'SELF-001', skuOf)).toMatchObject({ partial: false })
  expect(measureGoods([{ skuCode: 'QS-CHG65', qty: 100 }], 'SELF-001', skuOf)!.weightKg).toBeCloseTo(18)
  expect(
    measureGoods(
      [
        { skuCode: 'QS-CHG65', qty: 1 },
        { skuCode: 'NO-SUCH', qty: 1 },
      ],
      'SELF-001',
      skuOf,
    ),
  ).toMatchObject({ partial: true })
})

describe('库存补充数量', () => {
  const balances = deriveBalances(seed, SZ, new Date(NOW))
  const index = indexSkuStock(balances, seed.inbounds, SZ)
  const of = (skuCode: string) => index.of({ customerId: 'SELF-001', skuCode, qualityType: 'GOOD' })

  it('容器内与散件相加等于良品实际，暂存量不超过实际', () => {
    deriveSkuStocks(seed, SZ).forEach((r) => {
      const row = index.of(r)
      expect(row.inContainers + row.loose, r.id).toBe(r.actual)
      expect(row.receivingStaging + row.shippingStaging, r.id).toBeLessThanOrEqual(r.actual)
    })
  })
  it('没到仓的算在途，到了没收完的算待收货', () => {
    expect(of('QS-CHG65').inTransit).toBe(2640)
    expect(of('QS-PB10K')).toMatchObject({ inTransit: 0, toReceive: 600 })
  })
  it('确认收完或取消的入库单不再算在途', () => {
    const order = inboundOf('ERP-SHTZ-261106-01')
    expect(openInboundQty(order).lines.length).toBeGreaterThan(0)
    expect(openInboundQty({ ...order, receiptCloseFlag: 'CONFIRMED' }).lines).toEqual([])
    expect(openInboundQty({ ...order, status: 'CANCELLED' }).lines).toEqual([])
  })
  it('仓里没有、只在路上的商品也能查到', () => {
    const rows = deriveSkuStocks(seed, SZ).filter((r) => r.skuCode !== 'QS-CHG65')
    expect(index.incomingOnly(rows).map((r) => r.skuCode)).toEqual(['QS-CHG65'])
    expect(index.incomingOnly(deriveSkuStocks(seed, SZ))).toEqual([])
  })
  it('库龄按满一天计算', () => {
    expect(stockAgeDays('2026-11-05T19:00:00.000Z', NOW)).toBe(0)
    expect(stockAgeDays('2026-11-04T18:00:00.000Z', NOW)).toBe(2)
    expect(stockAgeDays(undefined, NOW)).toBeUndefined()
  })
  it('批次库存能追到供应商和采购单，出库暂存按拣货时间算停留', () => {
    const originOf = indexStockOrigin(seed.receiptRecords, seed.inbounds)
    const sinceOf = indexStagedSince(seed.locations, seed.outboundPickTasks, seed.outboundOrders)
    const stored = balances.find((b) => b.record.skuCode === 'QS-CHG65' && b.usage === 'STORAGE')!
    expect(originOf(stored.record.wmsBatchNo)?.supply?.purchaseNo).toBe('PO-2610-0187')
    expect(sinceOf(stored.record)).toBeUndefined()
    const out = balances.find((b) => b.usage === 'OUTBOUND_STAGING')!
    expect(sinceOf(out.record)! > out.record.firstInboundAt).toBe(true)
    // 11 月 5 日拣的那张单已经发走，留在暂存的都是 6 日拣的
    balances
      .filter((b) => b.usage === 'OUTBOUND_STAGING' && b.record.onHandQty > 0)
      .forEach((b) => expect(sinceOf(b.record)! >= '2026-11-06').toBe(true))
  })
})

describe('容器环节与轨迹', () => {
  const trackOf = indexContainerTracks(seed)
  const get = (no: string) => seed.containers.find((c) => c.warehouseCode === SZ && c.containerNo === no)!

  it('整托上架后在库，轨迹从新到旧，来源是入库单', () => {
    const c = get('TP-SZ-004')
    const track = trackOf(c)
    expect(track.map((e) => e.type)).toEqual(expect.arrayContaining(['CREATED', 'RECEIVED', 'PUTAWAY']))
    expect([...track].sort((a, b) => b.at.localeCompare(a.at))).toEqual(track)
    expect(containerSourceEvent(track)?.refNo).toBe(inboundOf('ERP-SHTZ-261103-02').inboundNo)
    expect(containerStep(c, containerSummary(containerContents(c, seed)).qty)).toBe('IN_STOCK')
    expect(containerStaySince(c, track)).toBe(track.find((e) => e.type === 'PUTAWAY')!.at)
  })
  it('收完没上架的显示收货暂存；空闲容器不算停留', () => {
    const staged = get('TP-SZ-005')
    expect(containerStep(staged, 400)).toBe('STAGING_IN')
    const idle = get('TP-SZ-008')
    expect(containerStaySince(idle, trackOf(idle))).toBeUndefined()
  })
  it('父托能列出码在上面的箱子', () => {
    expect(childContainers(get('TP-SZ-009'), seed.containers).map((c) => c.containerNo)).toEqual([
      'FBA-SZ-01',
      'FBA-SZ-02',
    ])
  })
})

describe('旧数据升级：深圳仓纳入', () => {
  const overseasOnly = () => {
    const keep = <T extends { warehouseCode?: string }>(rows: T[]) => rows.filter((r) => r.warehouseCode !== SZ)
    const orders = new Set(seed.outboundOrders.filter((o) => o.warehouseCode === SZ).map((o) => o.no))
    return {
      ...seed,
      warehouses: seed.warehouses.filter((w) => w.code !== SZ).map(({ kind: _kind, ...w }) => w),
      warehouseMasters: seed.warehouseMasters.filter((w) => w.code !== SZ).map(({ kind: _kind, ...w }) => w),
      zoneMasters: keep(seed.zoneMasters),
      locationMasters: keep(seed.locationMasters),
      locations: keep(seed.locations),
      putawayRules: keep(seed.putawayRules),
      allocationRules: keep(seed.allocationRules),
      inbounds: keep(seed.inbounds),
      receiptRecords: keep(seed.receiptRecords),
      putawayOrders: keep(seed.putawayOrders),
      inventory: keep(seed.inventory),
      inventoryLogs: keep(seed.inventoryLogs),
      containers: keep(seed.containers),
      returnOrders: keep(seed.returnOrders),
      returnReceipts: keep(seed.returnReceipts),
      stockMoves: keep(seed.stockMoves),
      outboundOrders: keep(seed.outboundOrders),
      outboundPickTasks: keep(seed.outboundPickTasks),
      outboundWaves: keep(seed.outboundWaves),
      outboundVerifications: seed.outboundVerifications.filter((v) => !orders.has(v.orderNo)),
      outboundMessages: seed.outboundMessages.filter((m) => !m.orderNo || !orders.has(m.orderNo)),
      outboundHandovers: seed.outboundHandovers.filter((h) => !orders.has(h.orderNo)),
      skuMasters: seed.skuMasters.filter((m) => m.customerId !== 'SELF-001' || !m.code.startsWith('QS-')),
    }
  }

  it('补上深圳仓，海外仓的单号、状态和库存一件不变', () => {
    const before = overseasOnly()
    const after = migrateDomesticWarehouse(before) as typeof seed
    expect(after.warehouseMasters.find((w) => w.code === SZ)?.kind).toBe('DOMESTIC')
    expect(after.warehouseMasters.filter((w) => w.code !== SZ).every((w) => w.kind === 'OVERSEAS')).toBe(true)
    expect(after.outboundOrders.some((o) => o.warehouseCode === SZ)).toBe(true)
    const stock = (rows: typeof seed.inventory) =>
      rows.filter((r) => r.warehouseCode !== SZ).map((r) => [r.id, r.onHandQty])
    expect(stock(after.inventory)).toEqual(stock(before.inventory))
    const docs = (rows: { warehouseCode: string; status: string }[], key: string) =>
      rows
        .filter((r) => r.warehouseCode !== SZ)
        .map((r) => [(r as unknown as Record<string, string>)[key], r.status])
        .sort()
    expect(docs(after.outboundOrders, 'no')).toEqual(docs(before.outboundOrders, 'no'))
    expect(docs(after.inbounds, 'inboundNo')).toEqual(docs(before.inbounds, 'inboundNo'))
  })

  it('已经升级过的数据再跑一遍不会重复造单', () => {
    const again = migrateDomesticWarehouse(seed) as typeof seed
    expect(again.outboundOrders).toHaveLength(seed.outboundOrders.length)
    expect(again.inbounds).toHaveLength(seed.inbounds.length)
    expect(again.locationMasters).toHaveLength(seed.locationMasters.length)
  })
})

it('待装柜数按托和单独的箱计，码在托上的箱不重复计', () => {
  const s = createSeedData()
  const fba = s.outboundOrders.find((o) => o.platformShipmentNo === 'FBA18QSZ0611')!
  const insight = indexOutbound(s.outboundPickTasks, s.outboundVerifications)(fba)
  expect([insight.boxes, insight.pallets, insight.loadUnits]).toEqual([2, 1, 1])
})
