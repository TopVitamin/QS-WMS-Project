import { describe, expect, it } from 'vitest'
import { negativeInventoryIssue } from '@/lib/inventory-constraints'
import { deriveBalances, deriveSkuStocks } from '@/lib/inventory-derive'
import { warehouseSerialStocks } from '@/lib/serial-stock'
import type { InboundOrder } from '@/types/inbound'
import { bindContainerAction, releaseEmptyContainerAction } from './container-actions'
import { applyReceipt } from './inbound-receive-actions'
import { applySavePutawayLine, applySubmitPutawayOrder } from './putaway-actions'
import { createSeedData, type SeedData } from './seed'

const WH = 'US-LA-01'
const OWNER = 'C10028'
const NOW = new Date('2026-11-03T00:00:00.000Z')

function apply(s: SeedData, patch?: Partial<SeedData>): SeedData {
  return { ...s, ...(patch ?? {}) }
}

function inboundFixture(s: SeedData, skuCode: string, plannedQty: number): InboundOrder {
  const order: InboundOrder = {
    inboundNo: 'IB-WALK-0001',
    customerId: OWNER,
    warehouseCode: WH,
    bizType: 'NORMAL',
    upstreamNo: 'OMS-WALK-0001',
    arrivalMethod: 'CONTAINER',
    receiptCloseFlag: 'NOT_CONFIRMED',
    status: 'PENDING_RECEIVE',
    items: [
      {
        lineNo: 1,
        skuCode,
        plannedQty,
        receivedQty: 0,
        rejectedQty: 0,
        goodQty: 0,
        defectQty: 0,
        putawayQty: 0,
        status: 'PENDING_RECEIVE',
      },
    ],
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  }
  s.inbounds = [order, ...s.inbounds]
  return order
}

function stock(
  s: SeedData,
  skuCode: string,
  locationCode: string,
  qualityType: 'GOOD' | 'DEFECTIVE',
  containerNo?: string,
) {
  const containerId = containerNo ? `${WH}::${containerNo}` : undefined
  return s.inventory.find(
    (r) =>
      r.warehouseCode === WH &&
      r.customerId === OWNER &&
      r.skuCode === skuCode &&
      r.locationCode === locationCode &&
      r.qualityType === qualityType &&
      (r.containerId ?? undefined) === containerId &&
      r.onHandQty > 0,
  )
}

function markMaintained(s: SeedData, skuCode: string) {
  s.newSkuRecords = [
    {
      recordNo: `NS-WALK-${skuCode}`,
      customerId: OWNER,
      skuCode,
      warehouseCode: WH,
      lengthCm: 10,
      widthCm: 10,
      heightCm: 10,
      grossWeightKg: 1,
      photos: [],
      maintainedBy: 'tester',
      maintainedAt: '2026-11-01T00:00:00.000Z',
      requestId: `walk-${skuCode}`,
    },
    ...s.newSkuRecords,
  ]
}

describe('入库主链数据走查', () => {
  it('收货+容器+上架：暂存增加、目标增加、成对流水与批次行都对得上', () => {
    let s = createSeedData()
    inboundFixture(s, 'CABLE-01', 500)

    const bound = bindContainerAction(
      s,
      { warehouseCode: WH, customerId: OWNER, containerNo: 'BOX-WALK-01', operator: 'tester' },
      'tester',
    )
    expect(bound.ok).toBe(true)
    s = apply(s, bound.patch)
    expect(s.containers.find((c) => c.containerNo === 'BOX-WALK-01')?.status).toBe('RECEIVING')

    const receipt = applyReceipt(s, {
      inboundNo: 'IB-WALK-0001',
      operator: 'tester',
      containers: [
        {
          containerNo: 'BOX-WALK-01',
          lines: [
            {
              skuCode: 'CABLE-01',
              goodQty: 10,
              defectQty: 2,
              rejectedQty: 1,
              rejectReason: '外箱破损',
            },
          ],
        },
      ],
    })
    expect(receipt.ok, !receipt.ok ? receipt.errorKey : '').toBe(true)
    s = apply(s, receipt.patch)

    const order = s.inbounds.find((o) => o.inboundNo === 'IB-WALK-0001')!
    expect(order.items[0]).toMatchObject({ receivedQty: 12, rejectedQty: 1, goodQty: 10, defectQty: 2 })
    expect(order.status).toBe('RECEIVING')

    const stagingGood = stock(s, 'CABLE-01', 'STAGE-IN-01', 'GOOD', 'BOX-WALK-01')!
    const stagingDefect = stock(s, 'CABLE-01', 'STAGE-IN-01', 'DEFECTIVE', 'BOX-WALK-01')!
    expect(stagingGood).toMatchObject({ onHandQty: 10, containerId: `${WH}::BOX-WALK-01` })
    expect(stagingDefect).toMatchObject({ onHandQty: 2, lockedQty: 2, containerId: `${WH}::BOX-WALK-01` })

    const receiveLogs = s.inventoryLogs.filter((l) => l.refNo === 'IB-WALK-0001' && l.type === 'RECEIVE')
    expect(receiveLogs).toHaveLength(2)
    expect(receiveLogs.map((l) => [l.qualityType, l.qtyChange, l.beforeQty, l.afterQty])).toEqual([
      ['GOOD', 10, 0, 10],
      ['DEFECTIVE', 2, 0, 2],
    ])
    expect(receiveLogs.every((l) => l.locationCode === 'STAGE-IN-01' && l.jobNo?.startsWith('RC-'))).toBe(true)

    const created = s.putawayOrders.filter((p) => p.sourceNo === 'IB-WALK-0001')
    expect(created).toHaveLength(2)
    expect(created.map((p) => [p.qualityType, p.planLines.map((l) => l.planQty)])).toEqual([
      ['GOOD', [10]],
      ['DEFECTIVE', [2]],
    ])
    expect(created.every((p) => p.containerNo === 'BOX-WALK-01')).toBe(true)
    expect(s.containers.find((c) => c.containerNo === 'BOX-WALK-01')?.status).toBe('PUTAWAYING')

    const goodOrder = created.find((p) => p.qualityType === 'GOOD')!
    const defectOrder = created.find((p) => p.qualityType === 'DEFECTIVE')!
    for (const [no, location, qty] of [
      [goodOrder.putawayNo, 'A-01-01', 10],
      [defectOrder.putawayNo, 'DEFECT-01', 2],
    ] as const) {
      const saved = applySavePutawayLine(s, {
        putawayNo: no,
        planLineNo: 1,
        locationCode: location,
        qty,
      })
      expect(saved.ok, !saved.ok ? saved.errorKey : '').toBe(true)
      s = apply(s, saved.patch)
      const submitted = applySubmitPutawayOrder(s, { putawayNo: no, operator: 'tester' })
      expect(submitted.ok, !submitted.ok ? submitted.errorKey : '').toBe(true)
      s = apply(s, submitted.patch)
    }

    expect(stock(s, 'CABLE-01', 'STAGE-IN-01', 'GOOD', 'BOX-WALK-01')).toBeUndefined()
    expect(stock(s, 'CABLE-01', 'STAGE-IN-01', 'DEFECTIVE', 'BOX-WALK-01')).toBeUndefined()
    expect(
      s.inventory
        .filter(
          (r) =>
            r.warehouseCode === WH &&
            r.customerId === OWNER &&
            r.skuCode === 'CABLE-01' &&
            r.locationCode === 'A-01-01' &&
            r.qualityType === 'GOOD' &&
            !r.containerId,
        )
        .reduce((n, r) => n + r.onHandQty, 0),
    ).toBe(132)
    expect(
      s.inventory
        .filter(
          (r) =>
            r.warehouseCode === WH &&
            r.customerId === OWNER &&
            r.skuCode === 'CABLE-01' &&
            r.locationCode === 'DEFECT-01' &&
            r.qualityType === 'DEFECTIVE',
        )
        .reduce((n, r) => n + r.onHandQty, 0),
    ).toBe(10)

    const putawayLogs = s.inventoryLogs.filter((l) => l.type === 'PUTAWAY' && l.refNo === 'IB-WALK-0001')
    expect(putawayLogs).toHaveLength(4)
    expect(putawayLogs.map((l) => [l.locationCode, l.qtyChange, l.beforeQty, l.afterQty])).toEqual(
      expect.arrayContaining([
        ['STAGE-IN-01', -10, 10, 0],
        ['A-01-01', 10, 0, 10],
        ['STAGE-IN-01', -2, 2, 0],
        ['DEFECT-01', 2, 0, 2],
      ]),
    )
    expect(new Set(putawayLogs.map((l) => l.actionId)).size).toBe(2)
    expect(putawayLogs.every((l) => l.pairedLogId)).toBe(true)

    const skuRow = deriveSkuStocks(s, WH).find((r) => r.customerId === OWNER && r.skuCode === 'CABLE-01' && r.qualityType === 'GOOD')!
    expect(skuRow.good).toBeGreaterThanOrEqual(10)
    expect(s.inbounds.find((o) => o.inboundNo === 'IB-WALK-0001')!.items[0].putawayQty).toBe(12)

    const balanceRows = deriveBalances(s, WH, NOW).filter(
      (b) =>
        b.record.customerId === OWNER &&
        b.record.skuCode === 'CABLE-01' &&
        b.record.locationCode === 'A-01-01' &&
        !b.record.containerId,
    )
    expect(balanceRows.reduce((n, b) => n + b.record.onHandQty, 0)).toBe(132)
    const looseRows = s.inventory.filter(
      (r) =>
        r.warehouseCode === WH &&
        r.customerId === OWNER &&
        r.skuCode === 'CABLE-01' &&
        r.locationCode === 'A-01-01' &&
        r.qualityType === 'GOOD' &&
        !r.containerId &&
        r.onHandQty > 0,
    )
    expect(looseRows.length).toBeGreaterThanOrEqual(1)
    expect(looseRows.some((r) => r.id === putawayLogs.find((l) => l.locationCode === 'A-01-01')?.inventoryId)).toBe(
      true,
    )

    expect(negativeInventoryIssue(s)).toBeUndefined()
    const container = s.containers.find((c) => c.containerNo === 'BOX-WALK-01')!
    expect(container.status).toBe('RELEASED')
    expect(stock(s, 'CABLE-01', 'A-01-01', 'GOOD')?.containerId).toBeUndefined()

    // 已释放是非终态，可再次绑定收货（容器资料主PRD §6）
    const rebound = bindContainerAction(
      s,
      { warehouseCode: WH, customerId: OWNER, containerNo: 'BOX-WALK-01', operator: 'tester' },
      'tester',
    )
    expect(rebound.ok, !rebound.ok ? rebound.errorKey : '').toBe(true)
    s = apply(s, rebound.patch)
    expect(s.containers.find((c) => c.containerNo === 'BOX-WALK-01')?.status).toBe('RECEIVING')
  })

  it('同批不同批次收货与上架：批次库存按批次/库位分行，流水带批次且前后数量连续', () => {
    let s = createSeedData()
    inboundFixture(s, 'LOT-DEMO-01', 30)
    markMaintained(s, 'LOT-DEMO-01')

    const bound = bindContainerAction(
      s,
      { warehouseCode: WH, customerId: OWNER, containerNo: 'BOX-LOT-01', operator: 'tester' },
      'tester',
    )
    expect(bound.ok).toBe(true)
    s = apply(s, bound.patch)

    const receipt = applyReceipt(s, {
      inboundNo: 'IB-WALK-0001',
      operator: 'tester',
      containers: [
        {
          containerNo: 'BOX-LOT-01',
          lines: [
            {
              skuCode: 'LOT-DEMO-01',
              goodQty: 10,
              defectQty: 0,
              batchNo: 'LOT-A',
              expiryDate: '2027-10-01',
            },
            {
              skuCode: 'LOT-DEMO-01',
              goodQty: 5,
              defectQty: 0,
              batchNo: 'LOT-B',
              expiryDate: '2027-12-01',
            },
          ],
        },
      ],
    })
    expect(receipt.ok, !receipt.ok ? receipt.errorKey : '').toBe(true)
    s = apply(s, receipt.patch)

    const receiptLines = s.receiptRecords.find((r) => r.inboundNo === 'IB-WALK-0001')!.lines
    expect(receiptLines.map((l) => l.wmsBatchNo)).toHaveLength(2)
    expect(new Set(receiptLines.map((l) => l.wmsBatchNo)).size).toBe(2)
    expect(receiptLines.map((l) => l.batchNo)).toEqual(['LOT-A', 'LOT-B'])

    const putaway = s.putawayOrders.find((p) => p.sourceNo === 'IB-WALK-0001')!
    expect(putaway.planLines.map((l) => [l.batchNo, l.planQty])).toEqual([
      ['LOT-A', 10],
      ['LOT-B', 5],
    ])
    expect(putaway.planLines.map((l) => l.wmsBatchNo)).toEqual(receiptLines.map((l) => l.wmsBatchNo))
    expect(putaway.planLines.map((l) => [l.batchNo, l.productionDate, l.expiryDate])).toEqual([
      ['LOT-A', '2026-10-01', '2027-10-01'],
      ['LOT-B', '2026-12-01', '2027-12-01'],
    ])

    const lotLocations = putaway.planLines.map((l) => l.suggestedLocationCode!)
    expect(lotLocations.every(Boolean)).toBe(true)
    for (const [planLineNo, location, qty] of [
      [1, lotLocations[0], 10],
      [2, lotLocations[1], 5],
    ] as const) {
      const saved = applySavePutawayLine(s, { putawayNo: putaway.putawayNo, planLineNo, locationCode: location, qty })
      expect(saved.ok, !saved.ok ? saved.errorKey : '').toBe(true)
      s = apply(s, saved.patch)
    }
    const submitted = applySubmitPutawayOrder(s, { putawayNo: putaway.putawayNo, operator: 'tester' })
    expect(submitted.ok, !submitted.ok ? submitted.errorKey : '').toBe(true)
    s = apply(s, submitted.patch)

    expect(stock(s, 'LOT-DEMO-01', 'STAGE-IN-01', 'GOOD')).toBeUndefined()
    const a = stock(s, 'LOT-DEMO-01', lotLocations[0], 'GOOD')!
    const b = stock(s, 'LOT-DEMO-01', lotLocations[1], 'GOOD')!
    expect([a.batchNo, a.onHandQty, a.expiryDate, a.productionDate]).toEqual(['LOT-A', 10, '2027-10-01', '2026-10-01'])
    expect([b.batchNo, b.onHandQty, b.expiryDate, b.productionDate]).toEqual(['LOT-B', 5, '2027-12-01', '2026-12-01'])

    const logs = s.inventoryLogs.filter((l) => l.refNo === 'IB-WALK-0001' && l.type === 'PUTAWAY')
    expect(logs).toHaveLength(4)
    expect(logs.map((l) => [l.batchNo, l.locationCode, l.qtyChange, l.beforeQty, l.afterQty])).toEqual(
      expect.arrayContaining([
        ['LOT-A', 'STAGE-IN-01', -10, 10, 0],
        ['LOT-A', lotLocations[0], 10, 0, 10],
        ['LOT-B', 'STAGE-IN-01', -5, 5, 0],
        ['LOT-B', lotLocations[1], 5, 0, 5],
      ]),
    )

    expect(negativeInventoryIssue(s)).toBeUndefined()
    const rows = deriveBalances(s, WH, NOW).filter(
      (r) => r.record.customerId === OWNER && r.record.skuCode === 'LOT-DEMO-01' && lotLocations.includes(r.record.locationCode),
    )
    expect(rows.map((r) => [r.record.batchNo, r.record.locationCode, r.record.onHandQty])).toEqual(
      expect.arrayContaining([
        ['LOT-A', lotLocations[0], 10],
        ['LOT-B', lotLocations[1], 5],
      ]),
    )
  })

  it('SN商品：收货登记仓库级SN，上架不扫SN也可移库，SN仍在库', () => {
    let s = createSeedData()
    inboundFixture(s, 'SN-DEMO-01', 5)
    markMaintained(s, 'SN-DEMO-01')

    const receipt = applyReceipt(s, {
      inboundNo: 'IB-WALK-0001',
      operator: 'tester',
      containers: [
        {
          bulkPiece: true,
          lines: [
            {
              skuCode: 'SN-DEMO-01',
              goodQty: 3,
              defectQty: 0,
              goodSerialNos: ['SN99000001', 'SN99000002', 'SN99000003'],
            },
          ],
        },
      ],
    })
    expect(receipt.ok, !receipt.ok ? receipt.errorKey : '').toBe(true)
    s = apply(s, receipt.patch)
    const newSerials = ['SN99000001', 'SN99000002', 'SN99000003']
    const inStock = warehouseSerialStocks(s).filter(
      (r) => r.customerId === OWNER && r.skuCode === 'SN-DEMO-01' && newSerials.includes(r.serialNo),
    )
    expect(inStock).toHaveLength(3)
    expect(inStock.every((r) => r.status === 'IN_STOCK')).toBe(true)
    expect(s.inventoryLogs.find((l) => l.refNo === 'IB-WALK-0001' && l.type === 'RECEIVE')?.serialNos).toEqual([
      'SN99000001',
      'SN99000002',
      'SN99000003',
    ])

    const putaway = s.putawayOrders.find((p) => p.sourceNo === 'IB-WALK-0001')!
    const snLocation = putaway.planLines[0].suggestedLocationCode!
    const snBefore = s.inventory
      .filter(
        (r) =>
          r.warehouseCode === WH &&
          r.customerId === OWNER &&
          r.skuCode === 'SN-DEMO-01' &&
          r.locationCode === snLocation &&
          r.qualityType === 'GOOD',
      )
      .reduce((n, r) => n + r.onHandQty, 0)
    const saved = applySavePutawayLine(s, {
      putawayNo: putaway.putawayNo,
      planLineNo: 1,
      locationCode: snLocation,
      qty: 3,
    })
    expect(saved.ok, !saved.ok ? saved.errorKey : '').toBe(true)
    s = apply(s, saved.patch)
    const submitted = applySubmitPutawayOrder(s, { putawayNo: putaway.putawayNo, operator: 'tester' })
    expect(submitted.ok, !submitted.ok ? submitted.errorKey : '').toBe(true)
    s = apply(s, submitted.patch)
    const snAfter = s.inventory
      .filter(
        (r) =>
          r.warehouseCode === WH &&
          r.customerId === OWNER &&
          r.skuCode === 'SN-DEMO-01' &&
          r.locationCode === snLocation &&
          r.qualityType === 'GOOD',
      )
      .reduce((n, r) => n + r.onHandQty, 0)
    expect(snAfter).toBe(snBefore + 3)
    expect(
      warehouseSerialStocks(s).filter(
        (r) => r.customerId === OWNER && r.skuCode === 'SN-DEMO-01' && newSerials.includes(r.serialNo),
      ).every((r) => r.status === 'IN_STOCK'),
    ).toBe(true)
  })

  it('最后一张上架单提交时写入完成时间，不落在最后一次收货时间', () => {
    let s = createSeedData()
    inboundFixture(s, 'CABLE-01', 10)
    const bound = bindContainerAction(
      s,
      { warehouseCode: WH, customerId: OWNER, containerNo: 'BOX-COMPLETE-01', operator: 'tester' },
      'tester',
    )
    expect(bound.ok).toBe(true)
    s = apply(s, bound.patch)
    const receipt = applyReceipt(s, {
      inboundNo: 'IB-WALK-0001',
      operator: 'tester',
      containers: [
        { containerNo: 'BOX-COMPLETE-01', lines: [{ skuCode: 'CABLE-01', goodQty: 10, defectQty: 0 }] },
      ],
    })
    expect(receipt.ok, !receipt.ok ? receipt.errorKey : '').toBe(true)
    s = apply(s, receipt.patch)
    const putaway = s.putawayOrders.find((p) => p.sourceNo === 'IB-WALK-0001')!
    const saved = applySavePutawayLine(s, {
      putawayNo: putaway.putawayNo,
      planLineNo: 1,
      locationCode: putaway.planLines[0].suggestedLocationCode!,
      qty: 10,
    })
    expect(saved.ok, !saved.ok ? saved.errorKey : '').toBe(true)
    s = apply(s, saved.patch)
    const submitted = applySubmitPutawayOrder(s, { putawayNo: putaway.putawayNo, operator: 'tester' })
    expect(submitted.ok, !submitted.ok ? submitted.errorKey : '').toBe(true)
    s = apply(s, submitted.patch)
    const order = s.inbounds.find((o) => o.inboundNo === 'IB-WALK-0001')!
    const done = s.putawayOrders.find((p) => p.putawayNo === putaway.putawayNo)!
    expect(order.status).toBe('COMPLETED')
    expect(order.completedAt).toBe(done.submittedAt)
    expect(order.updatedAt).toBe(done.submittedAt)

    const logsBefore = s.inventoryLogs.length
    const again = applySubmitPutawayOrder(s, { putawayNo: putaway.putawayNo, operator: 'tester' })
    expect(again).toMatchObject({ ok: true })
    expect(again.patch).toBeUndefined()
    expect(s.inventoryLogs.length).toBe(logsBefore)
  })

  it('同一容器内同 SKU 两批次数量相同也一次提交成两行，上架单按批次拆行', () => {
    let s = createSeedData()
    inboundFixture(s, 'LOT-DEMO-01', 15)
    markMaintained(s, 'LOT-DEMO-01')
    const bound = bindContainerAction(
      s,
      { warehouseCode: WH, customerId: OWNER, containerNo: 'BOX-MULTI-BATCH-01', operator: 'tester' },
      'tester',
    )
    expect(bound.ok).toBe(true)
    s = apply(s, bound.patch)
    const receipt = applyReceipt(s, {
      inboundNo: 'IB-WALK-0001',
      operator: 'tester',
      containers: [
        {
          containerNo: 'BOX-MULTI-BATCH-01',
          lines: [
            { skuCode: 'LOT-DEMO-01', goodQty: 5, defectQty: 0, batchNo: 'MULTI-A', expiryDate: '2027-10-01' },
            { skuCode: 'LOT-DEMO-01', goodQty: 5, defectQty: 0, batchNo: 'MULTI-B', expiryDate: '2027-12-01' },
            { skuCode: 'LOT-DEMO-01', goodQty: 0, defectQty: 0, rejectedQty: 5, rejectReason: 'DAMAGED' },
          ],
        },
      ],
    })
    expect(receipt.ok, !receipt.ok ? receipt.errorKey : '').toBe(true)
    s = apply(s, receipt.patch)
    expect(s.receiptRecords.filter((r) => r.inboundNo === 'IB-WALK-0001')).toHaveLength(1)
    const orders = s.putawayOrders.filter((p) => p.sourceNo === 'IB-WALK-0001')
    expect(orders).toHaveLength(1)
    expect(orders[0].planLines.map((l) => [l.batchNo, l.planQty])).toEqual([
      ['MULTI-A', 5],
      ['MULTI-B', 5],
    ])
    // 只拒收的行不要求批次与效期，也不带批次身份
    const lines = s.receiptRecords.find((r) => r.inboundNo === 'IB-WALK-0001')!.lines
    expect(lines.map((l) => [l.batchNo, l.goodQty, l.rejectedQty])).toEqual([
      ['MULTI-A', 5, 0],
      ['MULTI-B', 5, 0],
      [undefined, 0, 5],
    ])
    expect(
      s.inventoryLogs
        .filter((l) => l.refNo === 'IB-WALK-0001' && l.type === 'RECEIVE')
        .map((l) => [l.batchNo, l.qtyChange, l.locationCode]),
    ).toEqual([
      ['MULTI-A', 5, 'STAGE-IN-01'],
      ['MULTI-B', 5, 'STAGE-IN-01'],
    ])
  })

  it('只拒收的容器收货后释放，不卡在上架中且可再次绑定', () => {
    let s = createSeedData()
    inboundFixture(s, 'CABLE-01', 100)
    for (const no of ['BOX-REJECT-01', 'BOX-GOOD-01']) {
      const bound = bindContainerAction(
        s,
        { warehouseCode: WH, customerId: OWNER, containerNo: no, operator: 'tester' },
        'tester',
      )
      expect(bound.ok).toBe(true)
      s = apply(s, bound.patch)
    }
    const receipt = applyReceipt(s, {
      inboundNo: 'IB-WALK-0001',
      operator: 'tester',
      containers: [
        {
          containerNo: 'BOX-REJECT-01',
          lines: [{ skuCode: 'CABLE-01', goodQty: 0, defectQty: 0, rejectedQty: 3, rejectReason: '破损' }],
        },
        { containerNo: 'BOX-GOOD-01', lines: [{ skuCode: 'CABLE-01', goodQty: 5, defectQty: 0, rejectedQty: 0 }] },
      ],
    })
    expect(receipt.ok, !receipt.ok ? receipt.errorKey : '').toBe(true)
    s = apply(s, receipt.patch)
    expect(s.containers.find((c) => c.containerNo === 'BOX-REJECT-01')?.status).toBe('RELEASED')
    expect(s.containers.find((c) => c.containerNo === 'BOX-GOOD-01')?.status).toBe('PUTAWAYING')
    expect(s.putawayOrders.some((p) => p.containerNo === 'BOX-REJECT-01')).toBe(false)
    expect(s.putawayOrders.some((p) => p.containerNo === 'BOX-GOOD-01')).toBe(true)

    const rebound = bindContainerAction(
      s,
      { warehouseCode: WH, customerId: OWNER, containerNo: 'BOX-REJECT-01', operator: 'tester' },
      'tester',
    )
    expect(rebound.ok, !rebound.ok ? rebound.errorKey : '').toBe(true)
  })

  it('一次提交两个容器生成一条收货记录、两张上架单，库存和流水按容器分开', () => {
    let s = createSeedData()
    inboundFixture(s, 'CABLE-01', 10)
    for (const no of ['BOX-MULTI-01', 'BOX-MULTI-02']) {
      const bound = bindContainerAction(
        s,
        { warehouseCode: WH, customerId: OWNER, containerNo: no, operator: 'tester' },
        'tester',
      )
      expect(bound.ok).toBe(true)
      s = apply(s, bound.patch)
    }
    const receipt = applyReceipt(s, {
      inboundNo: 'IB-WALK-0001',
      operator: 'tester',
      containers: [
        { containerNo: 'BOX-MULTI-01', lines: [{ skuCode: 'CABLE-01', goodQty: 5, defectQty: 0 }] },
        { containerNo: 'BOX-MULTI-02', lines: [{ skuCode: 'CABLE-01', goodQty: 5, defectQty: 0 }] },
      ],
    })
    expect(receipt.ok, !receipt.ok ? receipt.errorKey : '').toBe(true)
    s = apply(s, receipt.patch)
    const records = s.receiptRecords.filter((r) => r.inboundNo === 'IB-WALK-0001')
    expect(records).toHaveLength(1)
    expect(records[0].lines.map((l) => [l.containerNo, l.goodQty])).toEqual([
      ['BOX-MULTI-01', 5],
      ['BOX-MULTI-02', 5],
    ])
    expect(s.putawayOrders.filter((p) => p.sourceNo === 'IB-WALK-0001')).toHaveLength(2)
    expect(stock(s, 'CABLE-01', 'STAGE-IN-01', 'GOOD', 'BOX-MULTI-01')?.onHandQty).toBe(5)
    expect(stock(s, 'CABLE-01', 'STAGE-IN-01', 'GOOD', 'BOX-MULTI-02')?.onHandQty).toBe(5)
    expect(
      s.inventoryLogs
        .filter((l) => l.refNo === 'IB-WALK-0001' && l.type === 'RECEIVE')
        .map((l) => [l.containerId, l.qtyChange, l.beforeQty, l.afterQty]),
    ).toEqual([
      [`${WH}::BOX-MULTI-01`, 5, 0, 5],
      [`${WH}::BOX-MULTI-02`, 5, 0, 5],
    ])
  })

  it('同一容器不同批次可分批继续收货，同一批次重复提交被拒绝', () => {
    let s = createSeedData()
    inboundFixture(s, 'LOT-DEMO-01', 10)
    markMaintained(s, 'LOT-DEMO-01')
    const firstBind = bindContainerAction(
      s,
      { warehouseCode: WH, customerId: OWNER, containerNo: 'BOX-REPEAT-01', operator: 'tester', inboundNo: 'IB-WALK-0001' },
      'tester',
    )
    expect(firstBind.ok).toBe(true)
    s = apply(s, firstBind.patch)
    const first = applyReceipt(s, {
      inboundNo: 'IB-WALK-0001',
      operator: 'tester',
      containers: [
        {
          containerNo: 'BOX-REPEAT-01',
          lines: [{ skuCode: 'LOT-DEMO-01', goodQty: 5, defectQty: 0, batchNo: 'REPEAT-A', expiryDate: '2027-10-01' }],
        },
      ],
    })
    expect(first.ok, !first.ok ? first.errorKey : '').toBe(true)
    s = apply(s, first.patch)
    expect(s.containers.find((c) => c.containerNo === 'BOX-REPEAT-01')?.status).toBe('PUTAWAYING')

    const secondBind = bindContainerAction(
      s,
      { warehouseCode: WH, customerId: OWNER, containerNo: 'BOX-REPEAT-01', operator: 'tester', inboundNo: 'IB-WALK-0001' },
      'tester',
    )
    expect(secondBind.ok, !secondBind.ok ? secondBind.errorKey : '').toBe(true)
    s = apply(s, secondBind.patch)
    const second = applyReceipt(s, {
      inboundNo: 'IB-WALK-0001',
      operator: 'tester',
      containers: [
        {
          containerNo: 'BOX-REPEAT-01',
          lines: [{ skuCode: 'LOT-DEMO-01', goodQty: 5, defectQty: 0, batchNo: 'REPEAT-B', expiryDate: '2027-12-01' }],
        },
      ],
    })
    expect(second.ok, !second.ok ? second.errorKey : '').toBe(true)
    s = apply(s, second.patch)
    expect(s.receiptRecords.filter((r) => r.inboundNo === 'IB-WALK-0001')).toHaveLength(2)
    expect(
      s.putawayOrders
        .filter((p) => p.sourceNo === 'IB-WALK-0001')
        .map((p) => p.planLines.map((l) => [l.batchNo, l.planQty]))
        .flat(),
    ).toEqual([
      ['REPEAT-A', 5],
      ['REPEAT-B', 5],
    ])
    const suggestions = s.putawayOrders
      .filter((p) => p.sourceNo === 'IB-WALK-0001')
      .map((p) => p.planLines[0].suggestedLocationCode)
    expect(new Set(suggestions).size).toBe(2)

    const repeated = applyReceipt(s, {
      inboundNo: 'IB-WALK-0001',
      operator: 'tester',
      containers: [
        {
          containerNo: 'BOX-REPEAT-01',
          lines: [{ skuCode: 'LOT-DEMO-01', goodQty: 1, defectQty: 0, batchNo: 'REPEAT-A', expiryDate: '2027-10-01' }],
        },
      ],
    })
    expect(repeated).toMatchObject({ ok: false, errorKey: 'inbound.receive.containerBatchReceived' })
  })

  it('容器维护了容量时，收货超容只提示，照常入库', () => {
    let s = createSeedData()
    inboundFixture(s, 'CABLE-01', 5)
    const at = '2026-11-01T00:00:00.000Z'
    s.containers.push({
      warehouseCode: WH,
      containerNo: 'BOX-SMALL-01',
      containerType: 'CARTON',
      source: 'INTERNAL',
      customerId: OWNER,
      status: 'IDLE',
      maxPieces: 2,
      createdAt: at,
      createdBy: 'tester',
      updatedAt: at,
      updatedBy: 'tester',
    })
    const bound = bindContainerAction(
      s,
      { warehouseCode: WH, customerId: OWNER, containerNo: 'BOX-SMALL-01', operator: 'tester' },
      'tester',
    )
    expect(bound.ok).toBe(true)
    s = apply(s, bound.patch)
    const inventoryBefore = s.inventory.length
    const logsBefore = s.inventoryLogs.length
    const result = applyReceipt(s, {
      inboundNo: 'IB-WALK-0001',
      operator: 'tester',
      containers: [{ containerNo: 'BOX-SMALL-01', lines: [{ skuCode: 'CABLE-01', goodQty: 3, defectQty: 0 }] }],
    })
    expect(result).toMatchObject({
      ok: true,
      warnings: [{ key: 'inbound.receive.containerOverCapacity', params: { no: 'BOX-SMALL-01', detail: '3 > 2 pcs' } }],
    })
    expect(result.patch!.inventory!.length).toBe(inventoryBefore + 1)
    expect(result.patch!.inventoryLogs!.length).toBe(logsBefore + 1)
  })

  it('扫描容器后放弃，未提交的空容器恢复为空闲', () => {
    let s = createSeedData()
    const bound = bindContainerAction(
      s,
      { warehouseCode: WH, customerId: OWNER, containerNo: 'BOX-ABANDON-01', operator: 'tester' },
      'tester',
    )
    expect(bound.ok).toBe(true)
    s = apply(s, bound.patch)
    expect(s.containers.find((c) => c.containerNo === 'BOX-ABANDON-01')?.status).toBe('RECEIVING')
    const released = releaseEmptyContainerAction(
      s,
      { warehouseCode: WH, containerNo: 'BOX-ABANDON-01' },
      'tester',
    )
    expect(released.ok).toBe(true)
    s = apply(s, released.patch)
    expect(s.containers.find((c) => c.containerNo === 'BOX-ABANDON-01')?.status).toBe('IDLE')
  })
})
