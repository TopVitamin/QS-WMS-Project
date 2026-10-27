import { describe, expect, it } from 'vitest'
import { snapshotRows, stocktakeBlockers } from '@/lib/inventory-derive'
import { stocktakeFreezeIssue } from '@/lib/stocktake-freeze'
import { suggestPutawayLocation } from '@/lib/putaway'
import type { OutboundCommand } from '@/types/outbound'
import { applyInventoryAction } from './inventory-actions'
import { applyOutboundAction, taskOrderNos, verificationRemaining } from './outbound-actions'
import { applySavePutawayLine, applySubmitPutawayOrder } from './putaway-actions'
import { applyReturnReceipt } from './return-actions'
import { createSeedData, type SeedData } from './seed'

const LA = 'US-LA-01'
const OWNER = 'C10028'
const SKU = 'CABLE-01'
const AT = '2026-10-27T08:00:00.000Z'
const scope = [{ customerId: OWNER, skuCode: SKU }]

/** 模拟旧版持久化数据：已有任务与盘点并存，提交时仍必须防住；新建入口另测。 */
function legacyFreeze(s: SeedData, warehouseCode = LA, customerId = OWNER, skuCode = SKU) {
  const skus = [{ customerId, skuCode }]
  const no = 'ST-FREEZE-REGRESSION'
  s.inventoryCounts.push({
    no,
    warehouseCode,
    skus,
    source: 'PLAN',
    discoveries: [],
    status: 'COUNTING',
    createdBy: 'tester',
    createdAt: AT,
    lines: snapshotRows(s, warehouseCode, skus).map((r, i) => ({
      lineNo: i + 1,
      inventoryId: r.id,
      locationCode: r.locationCode,
      containerId: r.containerId,
      customerId: r.customerId,
      skuCode: r.skuCode,
      batchNo: r.batchNo,
      productionDate: r.productionDate,
      expiryDate: r.expiryDate,
      qualityType: r.qualityType,
      bookQty: r.onHandQty,
      bookSerialNos: [...(r.serialNos ?? [])],
    })),
  })
  return no
}
function complete(s: SeedData, no: string) {
  const count = s.inventoryCounts.find((p) => p.no === no)!
  const saved = applyInventoryAction(
    s,
    {
      type: 'SAVE_COUNTS',
      no,
      entries: count.lines.map((l) => ({ lineNo: l.lineNo, qty: l.bookQty, serialNos: l.bookSerialNos })),
    },
    'tester',
    AT,
  )
  expect(saved.ok).toBe(true)
  if (!saved.ok) throw new Error(saved.errorKey)
  Object.assign(s, saved.patch)
  const confirmed = applyInventoryAction(s, { type: 'CONFIRM_STOCKTAKE', no }, 'tester', AT)
  expect(confirmed.ok).toBe(true)
  if (!confirmed.ok) throw new Error(confirmed.errorKey)
  Object.assign(s, confirmed.patch)
}
function rejectedUnchanged(s: SeedData, action: () => { ok: boolean; errorKey?: string }) {
  const before = structuredClone(s)
  expect(action()).toMatchObject({ ok: false, errorKey: 'outbound.error.countFrozen' })
  expect(s).toEqual(before)
}

describe('D01：创建盘点必须先收尾任务', () => {
  it.each(['PICK_TASK', 'PUTBACK', 'PUTAWAY'] as const)('%s单独阻断，收尾后允许创建', (kind) => {
    const s = createSeedData()
    // 隔离一个阻断，其他盘点与任务保留在其他仓/货主/SKU。
    s.outboundPickTasks = s.outboundPickTasks.filter((t) => t.warehouseCode !== LA || t.customerId !== OWNER)
    s.outboundPutbacks = s.outboundPutbacks.filter((p) => p.warehouseCode !== LA || p.customerId !== OWNER)
    s.putawayOrders = s.putawayOrders.filter((p) => p.warehouseCode !== LA || p.customerId !== OWNER)
    s.inventory.forEach((r) => {
      if (r.warehouseCode === LA && r.customerId === OWNER && r.skuCode === SKU) r.allocatedQty = 0
    })
    const template = createSeedData()
    let finish: () => void
    if (kind === 'PICK_TASK') {
      const t = structuredClone(
        template.outboundPickTasks.find(
          (t) =>
            t.warehouseCode === LA &&
            t.customerId === OWNER &&
            t.status === 'PENDING_PICK' &&
            t.lines.some((l) => l.skuCode === SKU),
        )!,
      )
      s.outboundPickTasks.push(t)
      finish = () => {
        t.status = 'CLOSED'
      }
    } else if (kind === 'PUTBACK') {
      const p = structuredClone(
        template.outboundPutbacks.find(
          (p) =>
            p.warehouseCode === LA &&
            p.customerId === OWNER &&
            p.status !== 'COMPLETED' &&
            p.lines.some((l) => l.skuCode === SKU),
        )!,
      )
      s.outboundPutbacks.push(p)
      finish = () => {
        p.status = 'COMPLETED'
      }
    } else if (kind === 'PUTAWAY') {
      const p = structuredClone(
        template.putawayOrders.find(
          (p) =>
            p.warehouseCode === LA &&
            p.customerId === OWNER &&
            p.status !== 'COMPLETED' &&
            p.planLines.some((l) => l.skuCode === SKU),
        )!,
      )
      s.putawayOrders.push(p)
      finish = () => {
        p.status = 'COMPLETED'
      }
    } else {
      throw new Error(`unhandled kind: ${kind}`)
    }
    expect(stocktakeBlockers(s, LA, scope).map((b) => b.kind)).toEqual([kind])
    const before = structuredClone(s)
    const command = { type: 'CREATE_STOCKTAKE' as const, warehouseCode: LA, skus: scope }
    expect(applyInventoryAction(s, command, 'tester', AT)).toMatchObject({
      ok: false,
      errorKey: `inventory.error.stocktakeBlocked.${kind}`,
    })
    expect(s).toEqual(before)
    finish()
    expect(stocktakeBlockers(s, LA, scope)).toEqual([])
    expect(applyInventoryAction(s, command, 'tester', AT).ok).toBe(true)
  })

  it('仅有已分配、无进行中任务时不阻断建单', () => {
    const s = createSeedData()
    s.outboundPickTasks = s.outboundPickTasks.filter((t) => t.warehouseCode !== LA || t.customerId !== OWNER)
    s.outboundPutbacks = s.outboundPutbacks.filter((p) => p.warehouseCode !== LA || p.customerId !== OWNER)
    s.putawayOrders = s.putawayOrders.filter((p) => p.warehouseCode !== LA || p.customerId !== OWNER)
    s.inventory.forEach((r) => {
      if (r.warehouseCode === LA && r.customerId === OWNER && r.skuCode === SKU) r.allocatedQty = 0
    })
    const r = s.inventory.find(
      (r) => r.warehouseCode === LA && r.customerId === OWNER && r.skuCode === SKU && r.locationCode === 'A-01-01',
    )!
    r.allocatedQty = 1
    expect(stocktakeBlockers(s, LA, scope)).toEqual([])
    expect(applyInventoryAction(s, { type: 'CREATE_STOCKTAKE', warehouseCode: LA, skus: scope }, 'tester', AT).ok).toBe(true)
  })
})

describe('共用冻结的范围与释放', () => {
  it('仅冻结同仓、同货主、同SKU，取消与完成盘点均解除', () => {
    const s = createSeedData()
    const no = legacyFreeze(s)
    expect(stocktakeFreezeIssue(s.inventoryCounts, LA, scope)).toMatchObject({ params: { sku: SKU, no } })
    expect(stocktakeFreezeIssue(s.inventoryCounts, 'US-NJ-01', scope)).toBeUndefined()
    expect(stocktakeFreezeIssue(s.inventoryCounts, LA, [{ customerId: 'C10031', skuCode: SKU }])).toBeUndefined()
    expect(stocktakeFreezeIssue(s.inventoryCounts, LA, [{ customerId: OWNER, skuCode: 'SN-DEMO-01' }])).toBeUndefined()
    const cancelled = applyInventoryAction(s, { type: 'CANCEL_STOCKTAKE', no, reason: 'fixture cleanup' }, 'tester', AT)
    expect(cancelled.ok).toBe(true)
    if (cancelled.ok) Object.assign(s, cancelled.patch)
    expect(stocktakeFreezeIssue(s.inventoryCounts, LA, scope)).toBeUndefined()
    s.inventoryCounts = s.inventoryCounts.filter((p) => p.no !== no)
    legacyFreeze(s)
    complete(s, no)
    expect(stocktakeFreezeIssue(s.inventoryCounts, LA, scope)).toBeUndefined()
  })
})

describe('D02：出库共用动作冻结与恢复', () => {
  it.each(['PICK', 'VERIFY', 'SHIP'] as const)('%s盘点中拒绝且不改事实，盘点完成后恢复', (type) => {
    const s = createSeedData()
    let command: OutboundCommand
    if (type === 'PICK') {
      const t = s.outboundPickTasks.find(
        (t) =>
          t.warehouseCode === LA &&
          ['PENDING_PICK', 'PICKING'].includes(t.status) &&
          t.lines.some((l) => l.skuCode === SKU && l.plannedQty > l.pickedQty + l.shortageQty),
      )!
      const l = t.lines.find((l) => l.skuCode === SKU && l.plannedQty > l.pickedQty + l.shortageQty)!
      expect(taskOrderNos(t).length).toBeGreaterThan(0)
      command = {
        type,
        no: t.no,
        lineId: l.id,
        location: l.locationCode,
        sku: l.skuCode,
        batch: l.batchNo,
        qty: 1,
        serialNos: [],
        confirmationId: 'FREEZE-PICK',
      }
    } else if (type === 'VERIFY') {
      const no = 'OB-20261015-0014'
      const a = s.outboundPickTasks
        .flatMap((t) => t.assignments)
        .find((a) => a.orderNo === no && verificationRemaining(s, a).qty > 0)!
      command = {
        type,
        no,
        method: 'PACK',
        containerType: 'PACKAGE',
        containerNo: 'FREEZE-PACK',
        weightKg: 1,
        lines: [{ assignmentId: a.id, qty: 1, serialNos: [] }],
      }
    } else command = { type, no: 'OB-20261015-0015' }
    const no = legacyFreeze(s)
    rejectedUnchanged(s, () => applyOutboundAction(s, command, 'tester', AT))
    complete(s, no)
    const result = applyOutboundAction(s, command, 'tester', AT)
    expect(result.ok, !result.ok ? result.errorKey : '').toBe(true)
  })
})

describe('D03：上架共用动作冻结与恢复', () => {
  it('保存时拒绝；保存后新出现盘点时提交也拒绝；盘点完成后均恢复', () => {
    const s = createSeedData()
    const p = s.putawayOrders.find((p) => p.putawayNo === 'PA-20261004-0002')!
    const no = legacyFreeze(s, p.warehouseCode, p.customerId, p.planLines[0].skuCode)
    const placements = p.planLines.map((l) => ({
      putawayNo: p.putawayNo,
      planLineNo: l.lineNo,
      qty: l.planQty,
      locationCode: suggestPutawayLocation(p, l.skuCode, s)!,
    }))
    rejectedUnchanged(s, () => applySavePutawayLine(s, placements[0]))
    complete(s, no)
    for (const placement of placements) {
      const result = applySavePutawayLine(s, placement)
      expect(result.ok).toBe(true)
      Object.assign(s, result.patch)
    }
    s.inventoryCounts = s.inventoryCounts.filter((p) => p.no !== no)
    legacyFreeze(s, p.warehouseCode, p.customerId, p.planLines[0].skuCode)
    rejectedUnchanged(s, () => applySubmitPutawayOrder(s, { putawayNo: p.putawayNo, operator: 'tester' }))
    complete(s, no)
    expect(applySubmitPutawayOrder(s, { putawayNo: p.putawayNo, operator: 'tester' }).ok).toBe(true)
  })
})

describe('D04：退货收货冻结与恢复', () => {
  it('盘点中整次拒绝，不增加RR、实收、库存或上架；完成盘点后成功', () => {
    const s = createSeedData()
    const order = s.returnOrders.find((o) => o.returnNo === 'RT-20261019-0001')!
    const line = order.items.find((l) => l.skuCode === SKU)!
    const input = {
      returnNo: order.returnNo,
      operator: 'tester',
      containers: [
        {
          bulkPiece: true,
          lines: [{ skuCode: SKU, returnLineNo: line.lineNo, goodQty: 1, defectQty: 0, rejectedQty: 0 }],
        },
      ],
    }
    const no = legacyFreeze(s, order.warehouseCode, order.customerId, SKU)
    rejectedUnchanged(s, () => applyReturnReceipt(s, input))
    complete(s, no)
    const result = applyReturnReceipt(s, input)
    expect(result.ok).toBe(true)
    expect(result.patch?.returnReceipts?.length).toBe(s.returnReceipts.length + 1)
  })
})
