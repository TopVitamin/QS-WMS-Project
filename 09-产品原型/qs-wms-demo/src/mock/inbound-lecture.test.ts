import { describe, expect, it } from 'vitest'
import { applyReceipt } from './inbound-receive-actions'
import { createSeedData } from './seed'

const lecture = () => createSeedData()

const inbound = (s: ReturnType<typeof lecture>, no: string) => s.inbounds.find((o) => o.inboundNo === no)!
const stock = (
  s: ReturnType<typeof lecture>,
  skuCode: string,
  locationCode: string,
  qualityType: 'GOOD' | 'DEFECTIVE' = 'GOOD',
) =>
  s.inventory.filter(
    (r) => r.skuCode === skuCode && r.locationCode === locationCode && r.qualityType === qualityType && r.onHandQty > 0,
  )

describe('第7讲入库串讲演示数据（美西仓）', () => {
  it('主线单 7001：分批收货中，300 实收里 100 已上架、200 留在暂存位', () => {
    const s = lecture()
    const order = inbound(s, 'IB-20261103-7001')
    expect(order.status).toBe('RECEIVING')
    expect(order.receiptCloseFlag).toBe('NOT_CONFIRMED')
    expect(order.items[0]).toMatchObject({
      skuCode: 'A001',
      plannedQty: 500,
      receivedQty: 300,
      goodQty: 300,
      putawayQty: 100,
    })

    const receipts = s.receiptRecords.filter((r) => r.inboundNo === order.inboundNo)
    expect(receipts).toHaveLength(1)
    expect(receipts[0].lines.map((l) => [l.containerNo, l.goodQty])).toEqual([
      ['PLT-7001-A', 100],
      ['PLT-7001-B', 200],
    ])

    const orders = s.putawayOrders.filter((p) => p.sourceNo === order.inboundNo)
    expect(orders.map((p) => [p.putawayNo, p.status, p.qualityType])).toEqual([
      ['PA-20261103-7001', 'COMPLETED', 'GOOD'],
      ['PA-20261103-7002', 'PENDING', 'GOOD'],
    ])
    // 同一批次 LT00A1 另有 60 件在 P-B-06，同品集中优先并到它
    expect(orders[1].planLines[0].suggestedLocationCode).toBe('P-B-06')

    expect(stock(s, 'A001', 'P-B-07').reduce((n, r) => n + r.onHandQty, 0)).toBe(100)
    expect(stock(s, 'A001', 'P-B-06').reduce((n, r) => n + r.onHandQty, 0)).toBe(60)
    expect(stock(s, 'A001', 'STAGE-IN-01').reduce((n, r) => n + r.onHandQty, 0)).toBe(200)
  })

  it('7002：一次收货按品质×容器拆成良品、次品两张上架单', () => {
    const s = lecture()
    const order = inbound(s, 'IB-20261103-7002')
    expect(order.status).toBe('PUTAWAYING')
    expect(order.items[0]).toMatchObject({ skuCode: 'A002', receivedQty: 200, goodQty: 180, defectQty: 20 })

    const orders = s.putawayOrders.filter((p) => p.sourceNo === order.inboundNo)
    expect(orders).toHaveLength(2)
    expect(orders.map((p) => [p.containerNo, p.qualityType, p.planLines[0].planQty])).toEqual([
      ['PLT-7002-A', 'GOOD', 180],
      ['PLT-7002-B', 'DEFECTIVE', 20],
    ])
    expect(orders[0].planLines[0].suggestedLocationCode).toBe('P-B-10')
    expect(orders[1].planLines[0].suggestedLocationCode).toBe('D-01-01')
    expect(stock(s, 'A002', 'STAGE-IN-01', 'GOOD').reduce((n, r) => n + r.onHandQty, 0)).toBe(180)
    expect(stock(s, 'A002', 'STAGE-IN-01', 'DEFECTIVE').reduce((n, r) => n + r.onHandQty, 0)).toBe(20)
  })

  it('7003：保存 80 件落位但未提交，库存仍全在暂存位', () => {
    const s = lecture()
    const order = inbound(s, 'IB-20261103-7003')
    const pa = s.putawayOrders.find((p) => p.sourceNo === order.inboundNo)!
    expect(pa.status).toBe('PUTAWAYING')
    expect(pa.actualLines).toMatchObject([{ locationCode: 'P-B-08', qty: 80, submitted: false }])
    expect(stock(s, 'A003', 'STAGE-IN-01').reduce((n, r) => n + r.onHandQty, 0)).toBe(120)
    // P-B-08 只有已完成的历史 20 件，不含本次保存的 80 件
    expect(stock(s, 'A003', 'P-B-08').reduce((n, r) => n + r.onHandQty, 0)).toBe(20)
  })

  it('7005：调拨短收完结，45 个 SN 留在收货暂存库存', () => {
    const s = lecture()
    const order = inbound(s, 'IB-20261103-7005')
    expect(order.bizType).toBe('TRANSFER')
    expect(order.status).toBe('PUTAWAYING')
    expect(order.items[0]).toMatchObject({ plannedQty: 50, receivedQty: 45, goodQty: 45 })
    const staging = stock(s, 'A006', 'STAGE-IN-01')[0]
    expect(staging.onHandQty).toBe(45)
    expect(staging.serialNos).toHaveLength(45)
    expect(new Set(staging.serialNos).size).toBe(45)
  })

  it('7006：同容器大件、异形分别命中存储区与最近上架位', () => {
    const s = lecture()
    const order = inbound(s, 'IB-20261103-7006')
    const pa = s.putawayOrders.find((p) => p.sourceNo === order.inboundNo)!
    expect(pa.planLines.map((l) => [l.skuCode, l.suggestedLocationCode])).toEqual([
      ['A004', 'S-A-01'],
      ['A005', 'S-A-04'],
    ])
  })

  it('7008：整单待收，批次、SN、电池商品都在同单里，便于现场从头收货', () => {
    const s = lecture()
    const order = inbound(s, 'IB-20261103-7008')
    expect(order.status).toBe('PENDING_RECEIVE')
    expect(order.items.map((l) => [l.skuCode, l.plannedQty])).toEqual([
      ['A001', 400],
      ['A003', 120],
      ['A006', 60],
      ['A007', 40],
    ])
    expect(s.receiptRecords.some((r) => r.inboundNo === order.inboundNo)).toBe(false)
    expect(s.putawayOrders.some((p) => p.sourceNo === order.inboundNo)).toBe(false)
  })

  it('7008 能按新商品直接收货，批次和带电商品各自生成上架单', () => {
    const s = lecture()
    const result = applyReceipt(s, {
      inboundNo: 'IB-20261103-7008',
      operator: 'tester',
      containers: [
        {
          containerNo: 'PLT-DEMO-08A',
          lines: [
            {
              skuCode: 'A001',
              goodQty: 10,
              defectQty: 0,
              batchNo: 'LT00A1',
              productionDate: '2026-08-01',
              expiryDate: '2027-08-01',
            },
          ],
        },
        {
          containerNo: 'PLT-DEMO-08B',
          lines: [{ skuCode: 'A007', goodQty: 5, defectQty: 0 }],
        },
      ],
    })
    expect(result.ok, !result.ok ? result.errorKey : '').toBe(true)
    const next = { ...s, ...result.patch } as ReturnType<typeof lecture>
    expect(inbound(next, 'IB-20261103-7008').status).toBe('RECEIVING')
    const orders = next.putawayOrders.filter((p) => p.sourceNo === 'IB-20261103-7008')
    expect(orders.map((p) => [p.containerNo, p.qualityType, p.planLines[0].skuCode])).toEqual([
      ['PLT-DEMO-08A', 'GOOD', 'A001'],
      ['PLT-DEMO-08B', 'GOOD', 'A007'],
    ])
    expect(orders[0].planLines[0].suggestedLocationCode).toBe('P-B-06')
    expect(orders[1].planLines[0].suggestedLocationCode).toBe('BT-01-01')
  })

  it('7007：全拒收后上游取消，不生成上架单和库存', () => {
    const s = lecture()
    const order = inbound(s, 'IB-20261103-7007')
    expect(order.status).toBe('CANCELLED')
    expect(order.items[0]).toMatchObject({ receivedQty: 0, rejectedQty: 100, goodQty: 0, defectQty: 0 })
    expect(s.putawayOrders.some((p) => p.sourceNo === order.inboundNo)).toBe(false)
    expect(s.inboundExceptions.filter((e) => e.inboundNo === order.inboundNo)).toHaveLength(1)
    // A001 共 360：7001 的 100 + 7014 的 60 + 7001 暂存 200；7007 拒收的 100 件不进库存
    expect(s.inventory.filter((r) => r.skuCode === 'A001').reduce((n, r) => n + r.onHandQty, 0)).toBe(360)
  })

  it('容器台账补齐类型、容量和跨仓状态样例', () => {
    const s = lecture()
    const pallet = s.containers.find((c) => c.containerNo === 'PLT-IDLE-01')!
    expect(pallet).toMatchObject({ containerType: 'PALLET', status: 'IDLE', maxPieces: 800 })
    expect(s.containers.find((c) => c.containerNo === 'CAGE-IDLE-01')?.containerType).toBe('CAGE')
    expect(s.containers.find((c) => c.containerNo === 'PLT-DISABLED-01')?.status).toBe('DISABLED')
    expect(s.containers.find((c) => c.containerNo === 'PLT-7001-A')).toMatchObject({
      containerType: 'PALLET',
      status: 'IN_STOCK',
      currentLocationCode: 'P-B-07',
    })
    expect(s.containers.find((c) => c.containerNo === 'PLT-7001-B')?.status).toBe('PUTAWAYING')
  })
})
