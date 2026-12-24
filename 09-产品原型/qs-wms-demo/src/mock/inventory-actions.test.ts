import { describe, expect, it } from 'vitest'
import { deriveSerials, deriveSkuStocks } from '@/lib/inventory-derive'
import type { InventoryCommand } from '@/types/inventory'
import type { QualityType } from '@/types/wms'
import { applyInventoryAction } from './inventory-actions'
import { createSeedData, type SeedData } from './seed'

const AT = '2026-10-21T08:00:00.000Z'
const LA = 'US-LA-01'
const NJ = 'US-NJ-01'
const HOMY = 'C10031'
const ANKR = 'C10028'

function act(s: SeedData, c: InventoryCommand) {
  const r = applyInventoryAction(s, c, 'tester', AT)
  if (r.ok) Object.assign(s, r.patch)
  return r
}
function ok(s: SeedData, c: InventoryCommand) {
  const r = act(s, c)
  expect(r.ok, !r.ok ? `${r.errorKey} ${JSON.stringify(r.params)}` : '').toBe(true)
  if (!r.ok) throw new Error(r.errorKey)
  return r.no!
}
function stock(
  s: SeedData,
  warehouse: string,
  owner: string,
  sku: string,
  location: string,
  quality: QualityType = 'GOOD',
) {
  return s.inventory.find(
    (r) =>
      r.warehouseCode === warehouse &&
      r.customerId === owner &&
      r.skuCode === sku &&
      r.locationCode === location &&
      r.qualityType === quality,
  )
}
const skuRow = (s: SeedData, warehouse: string, owner: string, sku: string) =>
  deriveSkuStocks(s, warehouse).find((r) => r.customerId === owner && r.skuCode === sku && r.qualityType === 'GOOD')!
const convert = (
  inventoryId: string,
  qty: number,
  requestId = 'QC-T1',
): Extract<InventoryCommand, { type: 'CONVERT_QUALITY' }> => ({
  type: 'CONVERT_QUALITY',
  requestId,
  inventoryId,
  qty,
  serialNos: [],
  reasonNote: 'Crushed carton',
  evidence: 'Photo on file',
  ownerNotice: 'NOTIFIED',
})

describe('品质转换（品质转换主PRD）', () => {
  it('原位正常转不良：总实物不变、订单预占不变、良品可用减少，写成对流水且重复确认不再转', () => {
    const s = createSeedData()
    const source = stock(s, LA, HOMY, 'CABLE-01', 'B-01-02')!
    const before = skuRow(s, LA, HOMY, 'CABLE-01')
    const logCount = s.inventoryLogs.length
    ok(s, convert(source.id, 2))
    const after = skuRow(s, LA, HOMY, 'CABLE-01')
    expect(after.actual).toBe(before.actual - 2)
    expect(after.preoccupied).toBe(before.preoccupied)
    expect(after.available).toBe(before.available - 2)
    expect(stock(s, LA, HOMY, 'CABLE-01', 'B-01-02', 'DEFECTIVE')!.onHandQty).toBe(2)
    const [minus, plus] = s.inventoryLogs.slice(logCount)
    expect([minus.type, plus.type]).toEqual(['QUALITY', 'QUALITY'])
    expect([minus.qtyChange, plus.qtyChange]).toEqual([-2, 2])
    expect(minus.pairedLogId).toBe(plus.id)
    expect(plus.reasonCode).toBe('DAMAGED')
    expect(plus.ownerNotice).toBe('NOTIFIED')
    ok(s, convert(source.id, 2))
    expect(s.inventoryLogs).toHaveLength(logCount + 2)
  })

  it('超过实际－已分配拒绝并给出上限，原因说明、依据、通知结果必填', () => {
    const s = createSeedData()
    const source = stock(s, LA, HOMY, 'CABLE-01', 'B-01-02')!
    expect(act(s, convert(source.id, 7))).toMatchObject({
      ok: false,
      errorKey: 'inventory.error.convertQty',
      params: { max: 6 },
    })
    expect(act(s, { ...convert(source.id, 1), reasonNote: ' ' })).toMatchObject({
      ok: false,
      errorKey: 'inventory.error.convertReason',
    })
  })

  it('品质变化会使可用为负时整次拒绝；盘点中的SKU也不能转换', () => {
    const s = createSeedData()
    const lot = stock(s, LA, ANKR, 'LOT-DEMO-01', 'C-01-01')!
    const before = skuRow(s, LA, ANKR, 'LOT-DEMO-01').available
    const snapshot = structuredClone(s)
    expect(act(s, convert(lot.id, 1))).toMatchObject({ ok: false, errorKey: 'inventory.error.negativeInventory' })
    expect(s).toEqual(snapshot)
    expect(skuRow(s, LA, ANKR, 'LOT-DEMO-01').available).toBe(before)
    const frozen = stock(s, LA, HOMY, 'HOMY-003', 'B-04-01')!
    expect(act(s, convert(frozen.id, 1, 'QC-T2'))).toMatchObject({ ok: false, errorKey: 'inventory.error.counting' })
  })
})

describe('移库提交（移库作业主PRD）', () => {
  const move = (
    requestId: string,
    lines: { inventoryId: string; targetLocation: string; qty: number }[],
  ): InventoryCommand => ({
    type: 'SUBMIT_MOVE',
    requestId,
    warehouseCode: LA,
    lines: lines.map((l) => ({ ...l, serialNos: [] })),
  })

  it('多行一次生效：每行一减一加成对流水，SKU 三量不变，重复提交返回原移库作业号', () => {
    const s = createSeedData()
    const source = stock(s, LA, HOMY, 'CABLE-01', 'B-01-02')!
    const before = skuRow(s, LA, HOMY, 'CABLE-01')
    const logCount = s.inventoryLogs.length
    const no = ok(
      s,
      move('MV-T1', [
        { inventoryId: source.id, targetLocation: 'B-04-02', qty: 2 },
        { inventoryId: source.id, targetLocation: 'b-04-03', qty: 1 },
      ]),
    )
    expect(no).toMatch(/^MV-\d{8}-\d{4}$/)
    expect(stock(s, LA, HOMY, 'CABLE-01', 'B-01-02')!.onHandQty).toBe(3)
    expect(stock(s, LA, HOMY, 'CABLE-01', 'B-04-03')!.onHandQty).toBe(1)
    expect(skuRow(s, LA, HOMY, 'CABLE-01')).toMatchObject({ actual: before.actual, available: before.available })
    const logs = s.inventoryLogs.slice(logCount)
    expect(logs.map((l) => l.qtyChange)).toEqual([-2, 2, -1, 1])
    expect(logs.every((l) => l.type === 'MOVE' && l.refNo === no && l.pairedLogId)).toBe(true)
    expect(s.stockMoves.find((m) => m.no === no)!.lines.map((l) => l.targetLocation)).toEqual(['B-04-02', 'B-04-03'])
    expect(ok(s, move('MV-T1', [{ inventoryId: source.id, targetLocation: 'B-04-02', qty: 1 }]))).toBe(no)
    expect(s.inventoryLogs).toHaveLength(logCount + 4)
  })

  it('任一行不过整次不生效，并指出失败行', () => {
    const s = createSeedData()
    const source = stock(s, LA, HOMY, 'CABLE-01', 'B-01-02')!
    const inventory = structuredClone(s.inventory)
    const result = act(
      s,
      move('MV-T2', [
        { inventoryId: source.id, targetLocation: 'B-04-02', qty: 4 },
        { inventoryId: source.id, targetLocation: 'B-04-03', qty: 4 },
      ]),
    )
    expect(result).toMatchObject({ ok: false, errorKey: 'inventory.error.moveQty', params: { line: 2, max: 2 } })
    expect(s.inventory).toEqual(inventory)
    expect(s.stockMoves.some((m) => m.requestId === 'MV-T2')).toBe(false)
  })

  it('目标库位被他货主占用、是暂存库位、品质不适配，以及一次提交跨货主都阻断', () => {
    const s = createSeedData()
    const source = stock(s, LA, HOMY, 'CABLE-01', 'B-01-02')!
    const other = stock(s, LA, ANKR, 'CABLE-01', 'A-01-02')!
    expect(act(s, move('M1', [{ inventoryId: source.id, targetLocation: 'A-01-01', qty: 1 }]))).toMatchObject({
      errorKey: 'inventory.error.moveOccupied',
    })
    expect(act(s, move('M2', [{ inventoryId: source.id, targetLocation: 'STAGE-IN-01', qty: 1 }]))).toMatchObject({
      errorKey: 'inventory.error.moveTarget',
    })
    expect(act(s, move('M3', [{ inventoryId: source.id, targetLocation: 'DEFECT-01', qty: 1 }]))).toMatchObject({
      errorKey: 'inventory.error.moveQuality',
    })
    expect(
      act(
        s,
        move('M4', [
          { inventoryId: source.id, targetLocation: 'B-04-02', qty: 1 },
          { inventoryId: other.id, targetLocation: 'B-04-03', qty: 1 },
        ]),
      ),
    ).toMatchObject({ errorKey: 'inventory.error.moveOwner', params: { line: 2 } })
  })
})

describe('盘点单（盘点单主PRD）', () => {
  const homyCable = [{ customerId: HOMY, skuCode: 'CABLE-01' }]

  it('建单冻结 SKU，全部实盘后主管确认按差异调账并写盘点流水，重复确认不再调', () => {
    const s = createSeedData()
    const no = ok(s, { type: 'CREATE_STOCKTAKE', warehouseCode: LA, skus: homyCable, remark: 'test' })
    const source = stock(s, LA, HOMY, 'CABLE-01', 'B-01-02')!
    expect(
      act(s, {
        type: 'SUBMIT_MOVE',
        requestId: 'MV-F',
        warehouseCode: LA,
        lines: [{ inventoryId: source.id, targetLocation: 'B-04-02', qty: 1, serialNos: [] }],
      }),
    ).toMatchObject({ ok: false, errorKey: 'inventory.error.counting' })
    expect(act(s, { type: 'CONFIRM_STOCKTAKE', no })).toMatchObject({
      ok: false,
      errorKey: 'inventory.error.stocktakeUncounted',
    })
    const count = s.inventoryCounts.find((c) => c.no === no)!
    expect(count.lines.map((l) => [l.locationCode, l.bookQty])).toEqual([['B-01-02', 6]])
    ok(s, { type: 'SAVE_COUNTS', no, entries: [{ lineNo: 1, qty: 5, serialNos: [], note: 'one missing' }] })
    expect(stock(s, LA, HOMY, 'CABLE-01', 'B-01-02')!.onHandQty).toBe(6)
    const logCount = s.inventoryLogs.length
    ok(s, { type: 'CONFIRM_STOCKTAKE', no })
    expect(stock(s, LA, HOMY, 'CABLE-01', 'B-01-02')!.onHandQty).toBe(5)
    const [adjust] = s.inventoryLogs.slice(logCount)
    expect(adjust).toMatchObject({
      type: 'ADJUST',
      refNo: no,
      qtyChange: -1,
      beforeQty: 6,
      afterQty: 5,
      sourceLineNo: 1,
    })
    expect(s.inventoryCounts.find((c) => c.no === no)).toMatchObject({ status: 'COMPLETED', confirmedBy: 'tester' })
    ok(s, { type: 'CONFIRM_STOCKTAKE', no })
    expect(s.inventoryLogs).toHaveLength(logCount + 1)
  })

  it('已有任务时整次拒绝建盘点，不为同次其他SKU建部分盘点', () => {
    const s = createSeedData()
    const before = structuredClone(s)
    const r = act(s, {
      type: 'CREATE_STOCKTAKE',
      warehouseCode: LA,
      skus: [...homyCable, { customerId: ANKR, skuCode: 'CABLE-01' }],
    })
    expect(r).toMatchObject({ ok: false, errorKey: 'inventory.error.stocktakeBlocked.PICK_TASK' })
    expect(
      s.inventoryCounts.filter((c) => c.skus.some((k) => k.customerId === HOMY && k.skuCode === 'CABLE-01')),
    ).toHaveLength(0)
    expect(s).toEqual(before)
  })

  it('同 SKU 已在盘点中时发现差异只追加依据；取消不调账、待核对保留，完成才解除', () => {
    const s = createSeedData()
    const counting = s.inventoryCounts.find((c) => c.warehouseCode === LA && c.status === 'COUNTING')!
    const appended = ok(s, {
      type: 'CREATE_STOCKTAKE_FROM_DISCREPANCY',
      warehouseCode: LA,
      customerId: HOMY,
      skuCode: 'HOMY-003',
      stage: 'MOVE_MISMATCH',
      locationCode: 'B-04-01',
      diffQty: 1,
      note: 'second sighting',
    })
    expect(appended).toBe(counting.no)
    expect(s.inventoryCounts.find((c) => c.no === counting.no)!.discoveries).toHaveLength(1)
    expect(act(s, { type: 'CANCEL_STOCKTAKE', no: counting.no, reason: ' ' })).toMatchObject({
      ok: false,
      errorKey: 'inventory.error.cancelReason',
    })
    ok(s, { type: 'CANCEL_STOCKTAKE', no: counting.no, reason: 'recount tomorrow' })
    const pending = () => s.skuAllocationControls.some((c) => c.warehouseCode === LA && c.skuCode === 'HOMY-003')
    expect(pending()).toBe(true)
    const recount = ok(s, {
      type: 'CREATE_STOCKTAKE',
      warehouseCode: LA,
      skus: [{ customerId: HOMY, skuCode: 'HOMY-003' }],
    })
    ok(s, { type: 'SAVE_COUNTS', no: recount, entries: [{ lineNo: 1, qty: 11, serialNos: [] }] })
    const snapshot = structuredClone(s)
    expect(act(s, { type: 'CONFIRM_STOCKTAKE', no: recount })).toMatchObject({
      ok: false,
      errorKey: 'inventory.error.negativeInventory',
    })
    expect(s).toEqual(snapshot)
    expect(pending()).toBe(true)
    expect(s.inventoryCounts.find((p) => p.no === recount)?.status).toBe('COUNTING')
    ok(s, { type: 'SAVE_COUNTS', no: recount, entries: [{ lineNo: 1, qty: 12, serialNos: [] }] })
    ok(s, { type: 'CONFIRM_STOCKTAKE', no: recount })
    expect(pending()).toBe(false)
    expect(skuRow(s, LA, HOMY, 'HOMY-003').available).toBe(0)
  })

  it('SN 商品：缺失的 SN 记为已盘亏，实盘找回的 SN 新增账面 0 行确认后重新在库', () => {
    const s = createSeedData()
    const lost = deriveSerials(s, NJ).find((r) => r.status === 'LOST')!
    const no = ok(s, {
      type: 'CREATE_STOCKTAKE',
      warehouseCode: NJ,
      skus: [{ customerId: ANKR, skuCode: 'SN-DEMO-01' }],
    })
    const count = s.inventoryCounts.find((c) => c.no === no)!
    ok(s, {
      type: 'SAVE_COUNTS',
      no,
      entries: count.lines.map((l) => ({ lineNo: l.lineNo, qty: l.bookQty, serialNos: l.bookSerialNos })),
    })
    expect(
      act(s, {
        type: 'ADD_COUNT_LINE',
        no,
        locationCode: 'B-04-02',
        customerId: ANKR,
        skuCode: 'SN-DEMO-01',
        qualityType: 'GOOD',
        qty: 2,
        serialNos: [lost.serialNo],
      }),
    ).toMatchObject({ ok: false, errorKey: 'inventory.error.serial' })
    ok(s, {
      type: 'ADD_COUNT_LINE',
      no,
      locationCode: 'B-04-02',
      customerId: ANKR,
      skuCode: 'SN-DEMO-01',
      qualityType: 'GOOD',
      qty: 1,
      serialNos: [lost.serialNo],
    })
    ok(s, { type: 'CONFIRM_STOCKTAKE', no })
    expect(deriveSerials(s, NJ).find((r) => r.serialNo === lost.serialNo)).toMatchObject({
      status: 'IN_STOCK',
      locationCode: '',
    })
  })
})

describe('盘盈新增的 WMS批次号', () => {
  /** 建一张盘点单，快照行按账面录入，再新增指定的实盘行 */
  const countWith = (s: SeedData, lines: { locationCode: string; qty: number }[]) => {
    const no = ok(s, {
      type: 'CREATE_STOCKTAKE',
      warehouseCode: NJ,
      skus: [{ customerId: HOMY, skuCode: 'CABLE-01' }],
    })
    ok(s, {
      type: 'SAVE_COUNTS',
      no,
      entries: s.inventoryCounts
        .find((c) => c.no === no)!
        .lines.map((l) => ({ lineNo: l.lineNo, qty: l.bookQty, serialNos: l.bookSerialNos })),
    })
    lines.forEach((l) =>
      ok(s, { type: 'ADD_COUNT_LINE', no, customerId: HOMY, skuCode: 'CABLE-01', qualityType: 'GOOD', serialNos: [], ...l }),
    )
    return no
  }
  const added = (s: SeedData, no: string) => s.inventoryCounts.find((c) => c.no === no)!.lines.filter((l) => l.added)

  it('确认差异时逐行生成新号，库存、流水和盘点行一致；账上已有的行沿用原号', () => {
    const s = createSeedData()
    const before = structuredClone(s.inventory)
    const used = new Set(before.map((r) => r.wmsBatchNo))
    const no = countWith(s, [
      { locationCode: 'B-04-02', qty: 2 },
      { locationCode: 'B-04-03', qty: 3 },
    ])
    expect(added(s, no).every((l) => !l.wmsBatchNo)).toBe(true)
    ok(s, { type: 'CONFIRM_STOCKTAKE', no })
    const lines = added(s, no)
    expect(new Set(lines.map((l) => l.wmsBatchNo)).size).toBe(2)
    lines.forEach((l) => {
      expect(l.wmsBatchNo).toMatch(/^WB-\d{8}-\d{4,}$/)
      expect(used.has(l.wmsBatchNo)).toBe(false)
      expect(s.inventory.find((r) => r.id === l.inventoryId)).toMatchObject({
        wmsBatchNo: l.wmsBatchNo,
        locationCode: l.locationCode,
        onHandQty: l.countedQty,
      })
      expect(s.inventoryLogs.find((g) => g.id === l.adjustLogId)).toMatchObject({
        wmsBatchNo: l.wmsBatchNo,
        qtyChange: l.countedQty,
      })
    })
    before.forEach((r) => expect(s.inventory.find((x) => x.id === r.id)?.wmsBatchNo).toBe(r.wmsBatchNo))
  })

  it('新增行改成 0 后确认：不建库存行、不给号；取消盘点也不给号', () => {
    const s = createSeedData()
    const rows = s.inventory.length
    const cancelled = countWith(s, [{ locationCode: 'B-04-02', qty: 2 }])
    ok(s, { type: 'CANCEL_STOCKTAKE', no: cancelled, reason: 'test' })
    expect(added(s, cancelled)[0].wmsBatchNo).toBeUndefined()
    const no = countWith(s, [{ locationCode: 'B-04-02', qty: 2 }])
    ok(s, { type: 'SAVE_COUNTS', no, entries: [{ lineNo: added(s, no)[0].lineNo, qty: 0, serialNos: [] }] })
    ok(s, { type: 'CONFIRM_STOCKTAKE', no })
    expect(added(s, no)[0].wmsBatchNo).toBeUndefined()
    expect(s.inventory).toHaveLength(rows)
  })
})

describe('PDA 作业用到的动作细节', () => {
  it('移库提交遇到盘点中的行，错误带行号，PDA 据此标出失败行', () => {
    const s = createSeedData()
    const cable = stock(s, LA, HOMY, 'CABLE-01', 'B-01-02')!
    const frozen = stock(s, LA, HOMY, 'HOMY-003', 'B-04-01')!
    const result = act(s, {
      type: 'SUBMIT_MOVE',
      requestId: 'MV-PDA-1',
      warehouseCode: LA,
      lines: [
        { inventoryId: cable.id, targetLocation: 'B-04-02', qty: 1, serialNos: [] },
        { inventoryId: frozen.id, targetLocation: 'B-04-03', qty: 1, serialNos: [] },
      ],
    })
    expect(result).toMatchObject({ ok: false, errorKey: 'inventory.error.counting', params: { line: 2 } })
  })

  it('新增实盘行：库位有其他货主库存时阻断；SN 已盘在别的行时阻断', () => {
    const s = createSeedData()
    const homy = ok(s, {
      type: 'CREATE_STOCKTAKE',
      warehouseCode: LA,
      skus: [{ customerId: HOMY, skuCode: 'CABLE-01' }],
    })
    expect(
      act(s, {
        type: 'ADD_COUNT_LINE',
        no: homy,
        locationCode: 'A-01-01',
        customerId: HOMY,
        skuCode: 'CABLE-01',
        qualityType: 'GOOD',
        qty: 1,
        serialNos: [],
      }),
    ).toMatchObject({ ok: false, errorKey: 'inventory.error.countOccupied', params: { location: 'A-01-01' } })

    const sn = ok(s, {
      type: 'CREATE_STOCKTAKE',
      warehouseCode: NJ,
      skus: [{ customerId: ANKR, skuCode: 'SN-DEMO-01' }],
    })
    const first = s.inventoryCounts.find((c) => c.no === sn)!.lines[0]
    const serial = first.bookSerialNos[0]
    ok(s, { type: 'SAVE_COUNTS', no: sn, entries: [{ lineNo: first.lineNo, qty: 1, serialNos: [serial] }] })
    expect(
      act(s, {
        type: 'ADD_COUNT_LINE',
        no: sn,
        locationCode: 'B-04-02',
        customerId: ANKR,
        skuCode: 'SN-DEMO-01',
        qualityType: 'GOOD',
        qty: 1,
        serialNos: [serial],
      }),
    ).toMatchObject({ ok: false, errorKey: 'inventory.error.serial' })
  })

  it('移库时上报账实不符立即待核对；随后发起盘点按同一来源建单', () => {
    const s = createSeedData()
    ok(s, {
      type: 'REPORT_DISCREPANCY',
      warehouseCode: LA,
      customerId: HOMY,
      skuCode: 'CABLE-01',
      stage: 'MOVE_MISMATCH',
      locationCode: 'B-01-02',
    })
    expect(
      s.skuAllocationControls.find((c) => c.warehouseCode === LA && c.skuCode === 'CABLE-01' && c.customerId === HOMY),
    ).toMatchObject({ sources: ['MOVE_MISMATCH@B-01-02'] })
    const no = ok(s, {
      type: 'CREATE_STOCKTAKE_FROM_DISCREPANCY',
      warehouseCode: LA,
      customerId: HOMY,
      skuCode: 'CABLE-01',
      stage: 'MOVE_MISMATCH',
      locationCode: 'B-01-02',
      diffQty: 1,
      note: 'one missing while moving',
    })
    expect(s.inventoryCounts.find((c) => c.no === no)).toMatchObject({ source: 'DISCREPANCY', status: 'COUNTING' })
    expect(
      s.skuAllocationControls.find((c) => c.warehouseCode === LA && c.skuCode === 'CABLE-01' && c.customerId === HOMY)!
        .sources,
    ).toEqual(['MOVE_MISMATCH@B-01-02'])
  })
})
