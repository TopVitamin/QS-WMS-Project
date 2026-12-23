import { describe, expect, it } from 'vitest'
import { countingStocktake, inboundExpiryIssue, moveTargetIssue, snapshotRows } from '@/lib/inventory-derive'
import type { ReceiptContainerInput } from '@/types/inbound'
import type { OutboundCommand } from '@/types/outbound'
import type { InventoryRecord, SkuMaster } from '@/types/wms'
import { settleReceivedContainers } from './container-actions'
import { useDb } from './db'
import {
  cancelInboundInstruction,
  changeInboundInstruction,
  pushInboundInstruction,
  type MockPushInboundInput,
} from './inbound-instruction-actions'
import { applyReceipt } from './inbound-receive-actions'
import { applyInventoryAction } from './inventory-actions'
import { migrateLocationMasters } from './location-master-migration'
import { emptyOutboundData, applyOutboundAction, orderAssignments, outboundAvailable } from './outbound-actions'
import { resetOutboundSeedInventory } from './outbound-seed'
import { createSeedData, type SeedData } from './seed'

const LA = 'US-LA-01'
const OWNER = 'C10028'
const AT = '2026-11-06T18:30:00.000Z'

/** 只留一批 CABLE-01 良品，便于核对预占与可用量 */
function outboundFixture() {
  const s = createSeedData()
  Object.assign(s, emptyOutboundData())
  s.inventory = s.inventory.filter((r) => r.id.startsWith('INV-OUT-SEED-0-'))
  resetOutboundSeedInventory(s.inventory, LA, 0)
  s.inventoryLogs = []
  s.serialStocks = undefined
  s.inventoryCounts = []
  s.stockMoves = []
  s.putawayOrders = []
  return s
}
function act(s: SeedData, command: OutboundCommand) {
  const result = applyOutboundAction(s, command, 'tester', AT)
  if (result.patch) Object.assign(s, result.patch)
  return result
}
function ok(s: SeedData, command: OutboundCommand) {
  const result = act(s, command)
  expect(result.ok, result.ok ? '' : result.errorKey).toBe(true)
  return result.ok ? result.no! : ''
}
function createOrder(s: SeedData, qty: number) {
  return ok(s, {
    type: 'CREATE',
    input: {
      type: 'B2C',
      warehouseCode: LA,
      customerId: OWNER,
      source: 'OMS',
      upstreamNo: `UP-${s.outboundOrders.length}`,
      messageId: `M-${s.outboundMessages.length}`,
      version: 0,
      recipient: 'Demo',
      address: 'Demo address',
      items: [{ skuCode: 'CABLE-01', qty }],
    },
  })
}
function pickedOrder(s: SeedData, qty: number) {
  const no = createOrder(s, qty)
  const taskNo = ok(s, { type: 'ALLOCATE', no })
  const task = () => s.outboundPickTasks.find((t) => t.no === taskNo)!
  for (const l of [...task().lines])
    ok(s, {
      type: 'PICK',
      no: taskNo,
      lineId: l.id,
      location: l.locationCode,
      sku: l.skuCode,
      batch: l.batchNo,
      serialNos: [],
      qty: l.plannedQty,
      confirmationId: `C-${l.id}`,
    })
  return no
}
const unpick = (s: SeedData, no: string, qty: number, reason: 'DAMAGED' | 'MISSING') =>
  act(s, {
    type: 'UNPICK',
    no,
    assignmentId: orderAssignments(s, no).find((a) => a.activeQty)!.id,
    qty,
    serialNos: [],
    reason,
  })
const available = (s: SeedData) => outboundAvailable(s, LA, OWNER, 'CABLE-01')
const savePutback = (s: SeedData, no: string, location: string, qty: number) =>
  act(s, {
    type: 'SAVE_PUTBACK',
    no,
    lineId: s.outboundPutbacks.find((p) => p.no === no)!.lines[0].id,
    location,
    qty,
  })
function freeze(s: SeedData) {
  const skus = [{ customerId: OWNER, skuCode: 'CABLE-01' }]
  s.inventoryCounts.push({
    no: 'ST-1',
    warehouseCode: LA,
    skus,
    source: 'PLAN',
    discoveries: [],
    status: 'COUNTING',
    createdBy: 'tester',
    createdAt: AT,
    lines: snapshotRows(s, LA, skus).map((r, i) => ({
      lineNo: i + 1,
      inventoryId: r.id,
      locationCode: r.locationCode,
      customerId: r.customerId,
      skuCode: r.skuCode,
      qualityType: r.qualityType,
      bookQty: r.onHandQty,
      bookSerialNos: [],
    })),
  })
  expect(countingStocktake(s.inventoryCounts, LA, OWNER, 'CABLE-01')).toBeTruthy()
}

describe('退拣与返库', () => {
  it('盘点中不能人工退拣，也不能保存或提交返库', () => {
    const s = outboundFixture()
    const no = pickedOrder(s, 3)
    expect(unpick(s, no, 1, 'MISSING').ok).toBe(true)
    expect(unpick(s, no, 1, 'MISSING').ok).toBe(true)
    const [putback, ready] = s.outboundPutbacks
    expect(savePutback(s, ready.no, ready.lines[0].suggestedLocation, ready.lines[0].qty).ok).toBe(true)
    freeze(s)
    const before = structuredClone(s)
    const frozen = { ok: false, errorKey: 'outbound.error.countFrozen' }
    expect(unpick(s, no, 1, 'MISSING')).toMatchObject(frozen)
    expect(savePutback(s, putback.no, putback.lines[0].suggestedLocation, 1)).toMatchObject(frozen)
    expect(act(s, { type: 'SUBMIT_PUTBACK', no: ready.no })).toMatchObject(frozen)
    expect(s).toEqual(before)
  })

  it('良品够时残损退拣不动本单预占，退到不良隔离库位', () => {
    const s = outboundFixture()
    const no = pickedOrder(s, 3)
    const free = available(s)
    expect(free).toBeGreaterThan(0)
    const reserved = s.outboundOrders.find((o) => o.no === no)!.items[0].reservedQty
    expect(unpick(s, no, 1, 'DAMAGED').ok).toBe(true)
    expect(s.outboundOrders.find((o) => o.no === no)!.items[0].reservedQty).toBe(reserved)
    expect(available(s)).toBe(free - 1)
    expect(s.outboundPutbacks[0].lines[0]).toMatchObject({ qualityType: 'DEFECTIVE', suggestedLocation: 'DEFECT-01' })
  })

  it('良品被占满时残损仍能退拣，差额转为本单缺货，可用量不为负', () => {
    const s = outboundFixture()
    const no = pickedOrder(s, 3)
    createOrder(s, available(s))
    expect(available(s)).toBe(0)
    const others = structuredClone(s.outboundOrders.filter((o) => o.no !== no))
    expect(unpick(s, no, 2, 'DAMAGED').ok).toBe(true)
    const item = s.outboundOrders.find((o) => o.no === no)!.items[0]
    expect(item.reservedQty).toBe(1)
    expect(available(s)).toBe(0)
    expect(s.outboundOrders.filter((o) => o.no !== no)).toEqual(others)
  })

  it('不良品只能返到不良隔离库位，良品不能返进去', () => {
    const s = outboundFixture()
    const no = pickedOrder(s, 3)
    unpick(s, no, 1, 'DAMAGED')
    const defect = s.outboundPutbacks[0].no
    expect(savePutback(s, defect, 'B-01-01', 1)).toMatchObject({ errorKey: 'outbound.error.returnDefectOnly' })
    expect(savePutback(s, defect, 'A-01-01', 1)).toMatchObject({ errorKey: 'outbound.error.returnDefectOnly' })
    expect(savePutback(s, defect, 'DEFECT-01', 1).ok).toBe(true)
    unpick(s, no, 1, 'MISSING')
    const good = s.outboundPutbacks.find((p) => p.no !== defect && p.lines[0].qualityType === 'GOOD')!.no
    expect(savePutback(s, good, 'DEFECT-01', 1)).toMatchObject({ errorKey: 'outbound.error.returnGoodToDefect' })
  })
})

describe('收货准入与容器', () => {
  const master = { expiryEnabled: true, inboundDays: 40 } as SkuMaster
  it('剩余保质期等于允许入库天数可收，少一天不可收', () => {
    expect(inboundExpiryIssue('2026-12-16', master, '2026-11-06')).toBeUndefined()
    expect(inboundExpiryIssue('2026-12-15', master, '2026-11-06')).toEqual({ left: 39, min: 40 })
    expect(inboundExpiryIssue('2026-11-07', { ...master, inboundDays: undefined }, '2026-11-06')).toBeUndefined()
  })

  it('临近到期的货不能收为良品或不良品，全部记拒收可以', () => {
    const s = createSeedData()
    const order = s.inbounds.find((o) => o.status === 'PENDING_RECEIVE' && o.warehouseCode === LA)!
    const sku = s.skuMasters.find((m) => m.customerId === order.customerId && m.code === order.items[0].skuCode)!
    Object.assign(sku, { snEnabled: false, batchEnabled: false, expiryEnabled: true, shelfLifeDays: 365, inboundDays: 60 })
    const receive = (line: Partial<ReceiptContainerInput['lines'][number]>) =>
      applyReceipt(s, {
        inboundNo: order.inboundNo,
        operator: 'tester',
        containers: [
          {
            containerNo: 'NEW-BOX-1',
            lines: [{ skuCode: sku.code, goodQty: 0, defectQty: 0, expiryDate: '2026-12-01', ...line }],
          },
        ],
      } as Parameters<typeof applyReceipt>[1])
    const blocked = { ok: false, errorKey: 'inbound.receive.expiryBelowInboundDays' }
    expect(receive({ goodQty: 1 })).toMatchObject(blocked)
    expect(receive({ defectQty: 1 })).toMatchObject(blocked)
    expect(receive({ rejectedQty: 1, rejectReason: 'DAMAGED' } as never).ok).toBe(true)
  })

  it('只拒收的容器收完即释放，有实收的转上架中，其他容器不动', () => {
    const s = createSeedData()
    const groups = [
      { containerNo: 'REJ-1', lines: [{ goodQty: 0, defectQty: 0 }] },
      { containerNo: 'OK-1', lines: [{ goodQty: 1, defectQty: 0 }] },
    ]
    const input = { warehouseCode: LA, customerId: OWNER, operator: 'tester', at: AT }
    const next = settleReceivedContainers(s.containers, { ...input, groups })
    const statusOf = (no: string, rows = next) => rows.find((c) => c.containerNo === no)?.status
    expect(statusOf('REJ-1')).toBe('RELEASED')
    expect(statusOf('OK-1')).toBe('PUTAWAYING')
    expect(next.filter((c) => !['REJ-1', 'OK-1'].includes(c.containerNo))).toEqual(s.containers)
    // 容器里还有之前收的货：再来一次只拒收，不能把它释放掉
    const again = settleReceivedContainers(next, {
      ...input,
      groups: [{ containerNo: 'OK-1', lines: [{ goodQty: 0, defectQty: 0 }] }],
    })
    expect(statusOf('OK-1', again)).toBe('PUTAWAYING')
  })
})

describe('移库与上架同一套库区策略', () => {
  const row = (extra: Partial<InventoryRecord>): InventoryRecord => ({
    id: 'R-1',
    warehouseCode: LA,
    locationCode: 'B-01-01',
    customerId: OWNER,
    skuCode: 'CABLE-01',
    qualityType: 'GOOD',
    onHandQty: 5,
    lockedQty: 0,
    allocatedQty: 0,
    firstInboundAt: AT,
    ...extra,
  })
  const state = (rows: InventoryRecord[]) => {
    const s = createSeedData()
    s.inventory = rows
    return s
  }
  it('带电商品只能移到电池品专区，非带电商品不能移进去', () => {
    const s = state([])
    const zone = s.zoneMasters.find((z) => z.warehouseCode === LA && z.batteryAllowed)!
    const batteryLocation = s.locationMasters.find((l) => l.warehouseCode === LA && l.zoneCode === zone.code)!.code
    const battery = s.skuMasters.find((m) => m.isBattery)!
    const goods = row({ customerId: battery.customerId, skuCode: battery.code })
    expect(moveTargetIssue(s, goods, 'B-02-01')).toBe('BATTERY_REQUIRED')
    expect(moveTargetIssue(s, goods, batteryLocation)).toBeUndefined()
    expect(moveTargetIssue(s, row({}), batteryLocation)).toBe('BATTERY_RESERVED')
    // 不良品按不良隔离走，不受电池专区限制
    expect(moveTargetIssue(s, { ...goods, qualityType: 'DEFECTIVE' }, 'DEFECT-01')).toBeUndefined()
  })
  it('库区停用后，移库和返库都不能再放进去', () => {
    const s = outboundFixture()
    const no = pickedOrder(s, 3)
    unpick(s, no, 1, 'MISSING')
    s.zoneMasters = s.zoneMasters.map((z) =>
      z.warehouseCode === LA && z.code === 'B' ? { ...z, status: 'DISABLED' as const } : z,
    )
    expect(moveTargetIssue(s, row({ locationCode: 'C-01-01' }), 'B-03-03')).toBe('TARGET')
    expect(savePutback(s, s.outboundPutbacks[0].no, 'B-03-03', 1)).toMatchObject({ errorKey: 'outbound.error.target' })
    expect(savePutback(s, s.outboundPutbacks[0].no, 'C-03-03', 1).ok).toBe(true)
  })
  it('拣货位已有其他商品时不能再移入', () => {
    const goods = row({})
    const s = state([goods, row({ id: 'R-2', locationCode: 'A-02-01', skuCode: 'SN-DEMO-01' })])
    expect(moveTargetIssue(s, goods, 'A-02-01')).toBe('MIXED_SKU')
    expect(moveTargetIssue(s, goods, 'A-02-02')).toBeUndefined()
    const result = applyInventoryAction(
      s,
      {
        type: 'SUBMIT_MOVE',
        requestId: 'MOVE-1',
        warehouseCode: LA,
        lines: [{ inventoryId: 'R-1', targetLocation: 'A-02-01', qty: 1, serialNos: [] }],
      },
      'tester',
      AT,
    )
    expect(result).toMatchObject({ ok: false, errorKey: 'inventory.error.moveMixedSku' })
  })
})

describe('入库指令', () => {
  const base: MockPushInboundInput = {
    customerId: OWNER,
    warehouseCode: LA,
    bizType: 'NORMAL',
    upstreamNo: 'OMS-ALIGN-1',
    items: [{ skuCode: 'CABLE-01', plannedQty: 10 }],
  }
  const state = () => createSeedData()
  const apply = (s: SeedData, out: ReturnType<typeof pushInboundInstruction>) => {
    Object.assign(s, out.patch)
    return out.result
  }
  const push = (s: SeedData, extra: Partial<MockPushInboundInput> = {}) =>
    apply(s, pushInboundInstruction(s, { ...base, ...extra }, 'tester', AT))
  const orderNo = (r: ReturnType<typeof push>) => (r.ok ? r.inboundNo! : '')

  it('被拒的指令不建单，但留一条带原因的消息', () => {
    const s = state()
    const orders = s.inbounds.length
    const cases: Array<[Partial<MockPushInboundInput>, string]> = [
      [{ items: [{ skuCode: 'NOPE', plannedQty: 1 }] }, 'inbound.mock.skuInvalid'],
      [{ items: [{ skuCode: 'CABLE-01', plannedQty: 0 }] }, 'inbound.mock.qtyInvalid'],
      [{ warehouseCode: 'NO-WH' }, 'inbound.mock.warehouseInvalid'],
      [{ customerId: 'NO-OWNER' }, 'inbound.mock.ownerInvalid'],
    ]
    cases.forEach(([extra, errorKey], i) => {
      const count = s.inboundMessages.length
      expect(push(s, { ...extra, upstreamNo: `BAD-${i}` })).toMatchObject({ ok: false, errorKey })
      expect(s.inboundMessages).toHaveLength(count + 1)
      expect(s.inboundMessages[0]).toMatchObject({ status: 'REJECTED', errorKey, upstreamNo: `BAD-${i}` })
    })
    expect(s.inbounds).toHaveLength(orders)
  })

  it('同单号同内容返回原单；内容不同报冲突并留痕，原单不变', () => {
    const s = state()
    const no = orderNo(push(s))
    expect(push(s)).toEqual({ ok: true, inboundNo: no })
    const before = structuredClone(s.inbounds)
    expect(push(s, { items: [{ skuCode: 'CABLE-01', plannedQty: 99 }] })).toMatchObject({
      ok: false,
      errorKey: 'inbound.instructionConflict',
    })
    expect(s.inbounds).toEqual(before)
    expect(s.inboundMessages[0]).toMatchObject({ status: 'REJECTED', inboundNo: no })
  })

  it('变更后重发原新建指令仍返回原单', () => {
    const s = state()
    const no = orderNo(push(s))
    const items = [{ skuCode: 'CABLE-01', plannedQty: 20 }]
    expect(apply(s, changeInboundInstruction(s, { inboundNo: no, version: 1, items }, 'tester', AT)).ok).toBe(true)
    expect(s.inbounds.find((o) => o.inboundNo === no)).toMatchObject({ instructionVersion: 2 })
    expect(push(s)).toEqual({ ok: true, inboundNo: no })
  })

  it('旧版本和超前版本都拒绝，当前版本受理', () => {
    const s = state()
    const no = orderNo(push(s))
    const change = (version: number, plannedQty: number) =>
      apply(
        s,
        changeInboundInstruction(
          s,
          { inboundNo: no, version, items: [{ skuCode: 'CABLE-01', plannedQty }] },
          'tester',
          AT,
        ),
      )
    expect(change(1, 20).ok).toBe(true)
    expect(change(1, 30)).toMatchObject({ errorKey: 'inbound.versionStale', params: { expected: 1, current: 2 } })
    expect(change(5, 30)).toMatchObject({ errorKey: 'inbound.versionAhead' })
    expect(s.inbounds.find((o) => o.inboundNo === no)!.items[0].plannedQty).toBe(20)
    expect(apply(s, cancelInboundInstruction(s, { inboundNo: no, version: 1 }, 'tester', AT))).toMatchObject({
      errorKey: 'inbound.versionStale',
    })
  })

  it('同一消息标识：内容相同返回原结论，内容不同报冲突；重复取消不再处理', () => {
    const s = state()
    const no = orderNo(push(s, { messageId: 'M-1' }))
    const messages = s.inboundMessages.length
    expect(push(s, { messageId: 'M-1' })).toEqual({ ok: true, inboundNo: no })
    expect(push(s, { messageId: 'M-1', upstreamNo: 'OTHER' })).toMatchObject({ errorKey: 'inbound.messageConflict' })
    // 冲突另记一条，原消息不被覆盖
    expect(s.inboundMessages).toHaveLength(messages + 1)
    expect(s.inboundMessages.find((m) => m.id === 'M-1')).toMatchObject({ status: 'ACCEPTED', inboundNo: no })
    const cancel = () => cancelInboundInstruction(s, { inboundNo: no }, 'tester', AT)
    expect(apply(s, cancel()).ok).toBe(true)
    const again = cancel()
    expect(again.result.ok).toBe(true)
    expect(again.patch).toBeUndefined()
  })
})

describe('库位只有一份清单', () => {
  it('新增、停用库位后作业清单同步；默认暂存库位不能停用', () => {
    localStorage.clear()
    useDb.getState().resetDemo()
    const find = (code: string) => useDb.getState().locations.find((l) => l.warehouseCode === LA && l.code === code)
    const db = useDb.getState()
    const base = db.locationMasters.find((l) => l.warehouseCode === LA && l.code === 'B-04-03')!
    expect(db.createLocationMaster({ ...base, code: 'B-09-09' }).ok).toBe(true)
    expect(find('B-09-09')).toMatchObject({ type: 'STORAGE', status: 'ENABLED' })
    expect(useDb.getState().setLocationMasterStatus(LA, 'B-09-09', 'DISABLED').ok).toBe(true)
    expect(find('B-09-09')?.status).toBe('DISABLED')
    expect(useDb.getState().setLocationMasterStatus(LA, 'STAGE-IN-01', 'DISABLED').ok).toBe(false)
    expect(find('STAGE-IN-01')?.status).toBe('ENABLED')
  })
  const key = (warehouseCode: string, code: string) => `${warehouseCode}|${code}`
  it('作业清单、库存、上架和拣货用到的库位都在库位资料里', () => {
    const s = createSeedData()
    const masters = new Set(s.locationMasters.map((l) => key(l.warehouseCode, l.code)))
    expect(masters.size).toBe(s.locationMasters.length)
    expect(new Set(s.locations.map((l) => key(l.warehouseCode, l.code)))).toEqual(masters)
    const used = [
      ...s.inventory.map((r) => key(r.warehouseCode, r.locationCode)),
      ...s.outboundPickTasks.flatMap((t) => t.lines.map((l) => key(t.warehouseCode, l.locationCode))),
    ]
    expect([...new Set(used)].filter((k) => !masters.has(k))).toEqual([])
  })
  it('每个库位都挂在本仓存在的库区下，默认暂存库位可用', () => {
    const s = createSeedData()
    const zones = new Map(s.zoneMasters.map((z) => [key(z.warehouseCode, z.code), z]))
    for (const l of s.locationMasters) expect(zones.get(key(l.warehouseCode, l.zoneCode))?.zoneType).toBe(l.zoneType)
    for (const w of s.warehouseMasters.filter((x) => x.status === 'ENABLED'))
      for (const code of [w.receivingStagingLocation, w.outboundStagingLocation])
        expect(s.locationMasters.find((l) => l.warehouseCode === w.code && l.code === code)?.status).toBe('ENABLED')
  })
  it('旧数据升级：补齐缺的库位，保留用户改过的库位、库存和单据', () => {
    const s = createSeedData()
    const custom = { ...s.locationMasters[0], code: 'MY-01', status: 'DISABLED' as const }
    const old = { ...s, locationMasters: [custom], zoneMasters: s.zoneMasters.slice(0, 1), locations: [] }
    const next = migrateLocationMasters(old) as SeedData
    expect(next.locationMasters[0]).toEqual(custom)
    expect(next.locations.find((l) => l.code === 'MY-01')?.status).toBe('DISABLED')
    expect(next.locationMasters).toHaveLength(s.locationMasters.length + 1)
    expect(next.zoneMasters).toHaveLength(s.zoneMasters.length)
    expect(next.inventory).toBe(s.inventory)
    expect(next.inbounds).toBe(s.inbounds)
  })
})
