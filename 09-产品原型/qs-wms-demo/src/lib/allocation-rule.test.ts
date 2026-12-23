import { describe, expect, it } from 'vitest'
import { simulateAllocation, validateAllocationRule } from './allocation-rule'
import type { AllocationRule, AllocationRuleInput } from '@/types/allocation-rule'
import type { InventoryRecord, LocationMaster } from '@/types/wms'

const warehouse = 'US-LA-01'
const customer = 'C10028'

const location = (code: string, zoneType: 'PICK' | 'STORAGE'): LocationMaster => ({
  warehouseCode: warehouse,
  zoneCode: zoneType === 'PICK' ? 'Z-PICK' : 'Z-STORE',
  zoneType,
  code,
  status: 'ENABLED',
  productForms: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  createdBy: 'test',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: 'test',
})

const inventory = (
  id: string,
  locationCode: string,
  qty: number,
  options: Partial<InventoryRecord> = {},
): InventoryRecord => ({
  id,
  warehouseCode: warehouse,
  locationCode,
  customerId: customer,
  skuCode: 'A001',
  qualityType: 'GOOD',
  onHandQty: qty,
  lockedQty: 0,
  firstInboundAt: '2026-01-01T00:00:00.000Z',
  ...options,
})

const rule = (input: Partial<AllocationRuleInput> = {}): AllocationRule => ({
  code: 'AR-TEST',
  name: '测试规则',
  warehouseCode: warehouse,
  customerIds: [customer],
  priority: 100,
  status: 'ENABLED',
  batch: { defaultStrategy: 'FEFO', specifiedPolicy: 'FALLBACK', allowNearExpiry: true },
  location: { allowedTypes: ['PICK', 'STORAGE'], packageMatch: false, strategies: ['MIN_LOCATIONS'] },
  createdAt: '2026-01-01T00:00:00.000Z',
  createdBy: 'test',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: 'test',
  ...input,
})

const context = (rows: InventoryRecord[], locations: LocationMaster[], today = '2026-11-06') => ({
  inventory: rows,
  locationMasters: locations,
  today,
  skuMaster: { expiryEnabled: true, nearExpiryDays: 30, expiredDays: 0 },
})

describe('allocation rule validation', () => {
  it('拒绝重复编码和同仓重复优先级', () => {
    const existing = [rule()]
    expect(validateAllocationRule(rule({ code: 'AR-TEST' }), existing)).toMatchObject({
      errorKey: 'allocationRule.errors.codeDuplicate',
    })
    expect(validateAllocationRule(rule({ code: 'AR-OTHER', priority: 100 }), existing)).toMatchObject({
      errorKey: 'allocationRule.errors.priorityDuplicate',
    })
  })

  it('至少允许一个库区类型，软策略 1～2 项且不重复', () => {
    expect(
      validateAllocationRule(
        rule({ location: { allowedTypes: [], packageMatch: false, strategies: ['MIN_LOCATIONS'] } }),
        [],
      ),
    ).toMatchObject({ errorKey: 'allocationRule.errors.locationTypeEmpty' })
    expect(
      validateAllocationRule(
        rule({
          location: {
            allowedTypes: ['PICK'],
            packageMatch: false,
            strategies: ['MIN_LOCATIONS', 'MIN_LOCATIONS'],
          },
        }),
        [],
      ),
    ).toMatchObject({ errorKey: 'allocationRule.errors.strategyDuplicate' })
  })
})

describe('allocation simulation', () => {
  const locations = [location('P-B-01', 'PICK'), location('P-B-02', 'PICK'), location('P-A-01', 'STORAGE')]

  it('FEFO 先选到期日最近的批次', () => {
    const result = simulateAllocation(
      rule({ batch: { defaultStrategy: 'FEFO', specifiedPolicy: 'FALLBACK', allowNearExpiry: true } }),
      { warehouseCode: warehouse, customerId: customer, skuCode: 'A001', qty: 6, packageForm: 'PIECE' },
      context(
        [
          inventory('LATE', 'P-B-01', 5, { batchNo: 'B-LATE', expiryDate: '2027-12-31' }),
          inventory('EARLY', 'P-B-02', 5, { batchNo: 'B-EARLY', expiryDate: '2027-01-01' }),
        ],
        locations,
      ),
    )
    expect(result.selected[0]).toMatchObject({ batchKey: 'B-EARLY', selectedQty: 5 })
    expect(result.batchOrder).toEqual(['B-EARLY', 'B-LATE'])
  })

  it('FIFO/LIFO 按首次入库时间排序', () => {
    const rows = [
      inventory('OLD', 'P-B-01', 5, { batchNo: 'B-OLD', firstInboundAt: '2026-01-01T00:00:00.000Z' }),
      inventory('NEW', 'P-B-02', 5, { batchNo: 'B-NEW', firstInboundAt: '2026-06-01T00:00:00.000Z' }),
    ]
    const fifo = simulateAllocation(
      rule({ batch: { defaultStrategy: 'FIFO', specifiedPolicy: 'FALLBACK', allowNearExpiry: true } }),
      { warehouseCode: warehouse, customerId: customer, skuCode: 'A001', qty: 1, packageForm: 'PIECE' },
      context(rows, locations),
    )
    expect(fifo.selected[0].batchKey).toBe('B-OLD')
    const lifo = simulateAllocation(
      rule({ batch: { defaultStrategy: 'LIFO', specifiedPolicy: 'FALLBACK', allowNearExpiry: true } }),
      { warehouseCode: warehouse, customerId: customer, skuCode: 'A001', qty: 1, packageForm: 'PIECE' },
      context(rows, locations),
    )
    expect(lifo.selected[0].batchKey).toBe('B-NEW')
  })

  it('指定批次严格不足时留缺口，允许降级时用其他批次补齐', () => {
    const rows = [
      inventory('SPEC', 'P-B-01', 1, { batchNo: 'B-SPEC' }),
      inventory('OTHER', 'P-B-02', 5, { batchNo: 'B-OTHER' }),
    ]
    const strict = simulateAllocation(
      rule({ batch: { defaultStrategy: 'FEFO', specifiedPolicy: 'STRICT', allowNearExpiry: true } }),
      {
        warehouseCode: warehouse,
        customerId: customer,
        skuCode: 'A001',
        qty: 3,
        packageForm: 'PIECE',
        specifiedBatchNo: 'B-SPEC',
      },
      context(rows, locations),
    )
    expect(strict.allocatedQty).toBe(1)
    expect(strict.gapQty).toBe(2)

    const fallback = simulateAllocation(
      rule({ batch: { defaultStrategy: 'FEFO', specifiedPolicy: 'FALLBACK', allowNearExpiry: true } }),
      {
        warehouseCode: warehouse,
        customerId: customer,
        skuCode: 'A001',
        qty: 3,
        packageForm: 'PIECE',
        specifiedBatchNo: 'B-SPEC',
      },
      context(rows, locations),
    )
    expect(fallback.allocatedQty).toBe(3)
    expect(fallback.selected.map((row) => row.batchKey)).toEqual(['B-SPEC', 'B-OTHER'])
  })

  it('包装与库位匹配时散件只走拣货位，整托只走存储位', () => {
    const rows = [
      inventory('PICK', 'P-B-01', 5, { batchNo: 'B-1' }),
      inventory('STORE', 'P-A-01', 5, { batchNo: 'B-1' }),
    ]
    const piece = simulateAllocation(
      rule({
        location: { allowedTypes: ['PICK', 'STORAGE'], packageMatch: true, strategies: ['MIN_LOCATIONS'] },
      }),
      { warehouseCode: warehouse, customerId: customer, skuCode: 'A001', qty: 1, packageForm: 'PIECE' },
      context(rows, locations),
    )
    expect(piece.selected[0].locationCode).toBe('P-B-01')
    const pallet = simulateAllocation(
      rule({
        location: { allowedTypes: ['PICK', 'STORAGE'], packageMatch: true, strategies: ['MIN_LOCATIONS'] },
      }),
      { warehouseCode: warehouse, customerId: customer, skuCode: 'A001', qty: 1, packageForm: 'PALLET' },
      context(rows, locations),
    )
    expect(pallet.selected[0].locationCode).toBe('P-A-01')
  })

  it('清仓优先拆零位，最少库位优先大库存位', () => {
    const rows = [
      inventory('SMALL', 'P-B-01', 2, { batchNo: 'B-1' }),
      inventory('LARGE', 'P-B-02', 8, { batchNo: 'B-1' }),
    ]
    const clearance = simulateAllocation(
      rule({
        location: {
          allowedTypes: ['PICK'],
          packageMatch: false,
          strategies: ['CLEARANCE_FIRST'],
        },
      }),
      { warehouseCode: warehouse, customerId: customer, skuCode: 'A001', qty: 5, packageForm: 'PIECE' },
      context(rows, locations),
    )
    expect(clearance.selected.map((row) => row.locationCode)).toEqual(['P-B-01', 'P-B-02'])

    const fewest = simulateAllocation(
      rule({
        location: {
          allowedTypes: ['PICK'],
          packageMatch: false,
          strategies: ['MIN_LOCATIONS'],
        },
      }),
      { warehouseCode: warehouse, customerId: customer, skuCode: 'A001', qty: 5, packageForm: 'PIECE' },
      context(rows, locations),
    )
    expect(fewest.selected).toHaveLength(1)
    expect(fewest.selected[0].locationCode).toBe('P-B-02')
  })

  it('SKU 待核对/盘点冻结时全部过滤', () => {
    const result = simulateAllocation(
      rule(),
      { warehouseCode: warehouse, customerId: customer, skuCode: 'A001', qty: 1, packageForm: 'PIECE' },
      { ...context([inventory('BLOCKED', 'P-B-01', 5, { batchNo: 'B-1' })], locations), blocked: true },
    )
    expect(result.allocatedQty).toBe(0)
    expect(result.rows[0].reason).toBe('BLOCKED')
  })

  it('关闭临期参与时过滤临期批次', () => {
    const result = simulateAllocation(
      rule({ batch: { defaultStrategy: 'FEFO', specifiedPolicy: 'FALLBACK', allowNearExpiry: false } }),
      { warehouseCode: warehouse, customerId: customer, skuCode: 'A001', qty: 1, packageForm: 'PIECE' },
      context([inventory('NEAR', 'P-B-01', 5, { batchNo: 'B-NEAR', expiryDate: '2026-11-20' })], locations),
    )
    expect(result.allocatedQty).toBe(0)
    expect(result.rows.find((row) => row.id === 'NEAR')?.reason).toBe('NEAR_EXPIRY')
  })
})
