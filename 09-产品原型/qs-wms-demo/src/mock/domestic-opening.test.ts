import { describe, expect, it } from 'vitest'
import { addOpeningStock } from './domestic-seed'
import { migrateDomesticOpeningStock } from './domestic-warehouse-migration'
import { createSeedData, type SeedData } from './seed'

const OPENING = ['QS-EAR01', 'QS-CAR30']
const openingRows = (s: SeedData) =>
  s.inventory.filter((r) => r.warehouseCode === 'CN-SZ-01' && OPENING.includes(r.skuCode))
/** 模拟升级前的旧数据：没有期初商品和库存 */
const withoutOpening = (s: SeedData): SeedData => ({
  ...s,
  skuMasters: s.skuMasters.filter((m) => !OPENING.includes(m.code)),
  skus: s.skus.filter((m) => !OPENING.includes(m.code)),
  skuBarcodes: s.skuBarcodes.filter((m) => !OPENING.includes(m.skuCode)),
  newSkuRecords: s.newSkuRecords.filter((m) => !OPENING.includes(m.skuCode)),
  inventory: s.inventory.filter((r) => !OPENING.includes(r.skuCode)),
})

describe('深圳仓上线前已在库的演示库存', () => {
  it('每行有唯一的 WMS批次号，不伪造收货记录和流水', () => {
    const s = createSeedData()
    const rows = openingRows(s)
    expect(rows.map((r) => [r.skuCode, r.qualityType, r.onHandQty])).toEqual([
      ['QS-EAR01', 'GOOD', 640],
      ['QS-EAR01', 'GOOD', 80],
      ['QS-CAR30', 'GOOD', 900],
      ['QS-CAR30', 'DEFECTIVE', 12],
    ])
    const receiptBatches = s.receiptRecords.flatMap((r) => r.lines.map((l) => l.wmsBatchNo))
    const batches = rows.map((r) => r.wmsBatchNo)
    expect(new Set(batches).size).toBe(4)
    expect(batches.every((no) => no && !receiptBatches.includes(no))).toBe(true)
    expect(s.inventoryLogs.some((l) => OPENING.includes(l.skuCode))).toBe(false)
  })

  it('旧数据升级只追加一次，不动已有库存', () => {
    const old = withoutOpening(createSeedData())
    const next = migrateDomesticOpeningStock(old) as SeedData
    expect(openingRows(next)).toHaveLength(4)
    expect(next.inventory.slice(0, old.inventory.length)).toEqual(old.inventory)
    expect(addOpeningStock(next)).toBe(next)
  })

  it('目标库位已被其他货主占用时不补', () => {
    const old = withoutOpening(createSeedData())
    const taken = {
      ...old.inventory[0],
      id: 'INV-TAKEN',
      warehouseCode: 'CN-SZ-01',
      locationCode: 'B-02-01',
      customerId: 'C10028',
      onHandQty: 1,
    }
    const state = { ...old, inventory: [...old.inventory, taken] }
    expect(migrateDomesticOpeningStock(state)).toBe(state)
  })

  it('收过货的库存都有 WMS批次号，库存、流水对得上，旧数据升级同样补号', () => {
    const s = createSeedData()
    const received = s.inventory.filter((r) => r.firstInboundAt)
    expect(received.filter((r) => !r.wmsBatchNo)).toEqual([])
    expect(s.returnReceipts.flatMap((r) => r.lines).every((l) => l.wmsBatchNo)).toBe(true)
    const rows = new Map(s.inventory.map((r) => [r.id, r]))
    const mismatched = s.inventoryLogs.filter((l) => {
      const row = l.level === 'DETAIL' && l.inventoryId ? rows.get(l.inventoryId) : undefined
      return row && row.wmsBatchNo !== l.wmsBatchNo
    })
    expect(mismatched).toEqual([])
    const old = { ...s, inventory: s.inventory.map((r) => ({ ...r, wmsBatchNo: undefined })) }
    const next = migrateDomesticOpeningStock(old) as SeedData
    expect(next.inventory.filter((r) => r.firstInboundAt && !r.wmsBatchNo)).toEqual([])
    expect(next.inventory.map((r) => r.onHandQty)).toEqual(s.inventory.map((r) => r.onHandQty))
  })
})
