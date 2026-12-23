import { describe, expect, it } from 'vitest'
import { applyOutboundAction, orderAssignments, outboundAvailable } from './outbound-actions'
import { outboundLectureOrders } from './outbound-lecture-seed'
import { applySavePutawayLine, applySubmitPutawayOrder } from './putaway-actions'
import { createSeedData, type SeedData } from './seed'
import type { OutboundCommand } from '@/types/outbound'

const AT = '2026-11-05T09:00:00.000Z'
const lecture = () => createSeedData()

function act(s: SeedData, c: OutboundCommand, at = AT) {
  const result = applyOutboundAction(s, c, 'tester', at)
  if (result.patch) Object.assign(s, result.patch)
  return result
}

function ok(s: SeedData, c: OutboundCommand, at = AT) {
  const result = act(s, c, at)
  expect(result.ok, !result.ok ? result.errorKey : '').toBe(true)
  if (!result.ok) throw new Error(result.errorKey)
  return result.no!
}

const a001 = (s: SeedData, location?: string) =>
  s.inventory
    .filter((r) => r.skuCode === 'A001' && r.qualityType === 'GOOD' && (!location || r.locationCode === location))
    .reduce((n, r) => n + r.onHandQty, 0)

const a001At = (s: SeedData, location: string) => a001(s, location)

function pickAll(s: SeedData, taskNo: string) {
  const task = s.outboundPickTasks.find((t) => t.no === taskNo)!
  task.lines.forEach((line, index) =>
    ok(s, {
      type: 'PICK',
      no: taskNo,
      lineId: line.id,
      location: line.locationCode,
      sku: line.skuCode,
      batch: line.batchNo,
      serialNos: [],
      qty: line.plannedQty,
      confirmationId: `LECTURE8-${taskNo}-${index}`,
    }),
  )
  ok(s, { type: 'FINISH_PICK', no: taskNo })
}

function verifyOrder(s: SeedData, orderNo: string) {
  return ok(s, {
    type: 'VERIFY',
    no: orderNo,
    method: 'PACK',
    containerType: 'PACKAGE',
    containerNo: `PKG-${orderNo}`,
    weightKg: 0.5,
    lines: orderAssignments(s, orderNo)
      .filter((a) => a.activeQty > 0)
      .map((a) => ({ assignmentId: a.id, qty: a.activeQty, serialNos: a.activeSerialNos })),
  })
}

const ship = (s: SeedData, orderNo: string) =>
  ok(s, {
    type: 'SHIP',
    no: orderNo,
    handover: {
      method: 'CARRIER',
      party: 'Lecture 8 carrier',
      credential: `MOCK-${orderNo}`,
      containerQty: 1,
      at: AT,
    },
  })

describe('第8讲出库串讲演示数据（美西仓）', () => {
  it('四张演示单按真实接单动作创建，预占和状态可直接在列表看到', () => {
    const s = lecture()
    const main = s.outboundOrders.find((o) => o.no === outboundLectureOrders.waveMain)!
    const companion = s.outboundOrders.find((o) => o.no === outboundLectureOrders.waveCompanion)!
    const multi = s.outboundOrders.find((o) => o.no === outboundLectureOrders.multiItem)!
    const blocked = s.outboundOrders.find((o) => o.no === outboundLectureOrders.stagingBlocked)!

    expect(main).toMatchObject({ type: 'B2C', status: 'PENDING_HANDLE', source: 'OMS' })
    expect(main.items[0]).toMatchObject({ skuCode: 'A001', demandQty: 10, reservedQty: 10 })
    expect(companion.items[0]).toMatchObject({ skuCode: 'A001', demandQty: 5, reservedQty: 5 })
    expect(multi.items.map((i) => [i.skuCode, i.demandQty, i.reservedQty])).toEqual([
      ['A001', 2, 2],
      ['A003', 1, 1],
    ])
    expect(blocked.items[0]).toMatchObject({ skuCode: 'A003', demandQty: 30, reservedQty: 30 })
  })

  it('两张单组波后合并成一条 A001×15 的拣货行，下架不扣总库存，发货才扣', () => {
    const s = lecture()
    const before = a001(s)
    expect(outboundAvailable(s, 'US-LA-01', 'C10028', 'A001')).toBe(343)
    const waveNo = ok(s, {
      type: 'WAVE',
      orderNos: [outboundLectureOrders.waveMain, outboundLectureOrders.waveCompanion],
    })
    const wave = s.outboundWaves.find((w) => w.no === waveNo)!
    const task = s.outboundPickTasks.find((t) => t.no === wave.taskNo)!
    expect(task.source).toBe('WAVE')
    expect(task.lines).toHaveLength(1)
    expect(task.lines[0]).toMatchObject({ skuCode: 'A001', locationCode: 'P-B-06', plannedQty: 15 })
    expect(task.lines[0].shares.map((p) => [p.orderNo, p.qty])).toEqual([
      [outboundLectureOrders.waveMain, 10],
      [outboundLectureOrders.waveCompanion, 5],
    ])
    expect(a001At(s, 'P-B-06')).toBe(60)
    expect(s.inventory.find((r) => r.id === task.lines[0].inventoryId)!.allocatedQty).toBe(15)
    expect(outboundAvailable(s, 'US-LA-01', 'C10028', 'A001')).toBe(343)

    pickAll(s, task.no)
    expect(a001At(s, 'P-B-06')).toBe(45)
    expect(a001At(s, 'STAGE-OUT-01')).toBe(15)
    expect(a001(s)).toBe(before)
    expect(outboundAvailable(s, 'US-LA-01', 'C10028', 'A001')).toBe(343)

    verifyOrder(s, outboundLectureOrders.waveMain)
    verifyOrder(s, outboundLectureOrders.waveCompanion)
    expect(a001(s)).toBe(before)
    expect(outboundAvailable(s, 'US-LA-01', 'C10028', 'A001')).toBe(343)

    ship(s, outboundLectureOrders.waveMain)
    expect(a001(s)).toBe(before - 10)
    expect(a001At(s, 'STAGE-OUT-01')).toBe(5)
    expect(outboundAvailable(s, 'US-LA-01', 'C10028', 'A001')).toBe(343)

    ship(s, outboundLectureOrders.waveCompanion)
    expect(a001(s)).toBe(before - 15)
    expect(a001At(s, 'STAGE-OUT-01')).toBe(0)
    expect(outboundAvailable(s, 'US-LA-01', 'C10028', 'A001')).toBe(343)
    expect(
      s.outboundOrders
        .filter((o) => o.no === outboundLectureOrders.waveMain || o.no === outboundLectureOrders.waveCompanion)
        .map((o) => o.status),
    ).toEqual(['SHIPPED', 'SHIPPED'])
  })

  it('一单多件的 0003 可以按单分库位拣货，复核后发货', () => {
    const s = lecture()
    const taskNo = ok(s, { type: 'ALLOCATE', no: outboundLectureOrders.multiItem })
    const task = s.outboundPickTasks.find((t) => t.no === taskNo)!
    expect(task.lines.map((l) => [l.skuCode, l.locationCode, l.plannedQty])).toEqual([
      ['A001', 'P-B-06', 2],
      ['A003', 'P-B-08', 1],
    ])
    pickAll(s, taskNo)
    expect(s.outboundOrders.find((o) => o.no === outboundLectureOrders.multiItem)!.status).toBe('PENDING_VERIFY')
    verifyOrder(s, outboundLectureOrders.multiItem)
    ship(s, outboundLectureOrders.multiItem)
    expect(s.outboundOrders.find((o) => o.no === outboundLectureOrders.multiItem)!.status).toBe('SHIPPED')
  })

  it('0004 接单按 SKU 可占 30，但组波只能锁 P-B-08 的 20，差 10 被卡住；上架提交后释放', () => {
    const s = lecture()
    const order = s.outboundOrders.find((o) => o.no === outboundLectureOrders.stagingBlocked)!
    expect(order.items[0]).toMatchObject({ demandQty: 30, reservedQty: 30 })
    const result = act(s, { type: 'ALLOCATE', no: order.no })
    expect(result).toMatchObject({ ok: false, errorKey: 'outbound.error.allocation' })
    expect(s.outboundPickTasks.some((t) => t.orderNo === order.no)).toBe(false)
    expect(s.outboundOrders.find((o) => o.no === order.no)!.status).toBe('PENDING_HANDLE')

    // 第7讲留下的 PA-20261103-7005：已保存 80，再把剩余 40 落到 P-B-08 并提交。
    const saved = applySavePutawayLine(s, {
      putawayNo: 'PA-20261103-7005',
      locationCode: 'P-B-08',
      planLineNo: 1,
      qty: 40,
    })
    expect(saved.ok, !saved.ok ? saved.errorKey : '').toBe(true)
    if (saved.patch) Object.assign(s, saved.patch)
    const submitted = applySubmitPutawayOrder(s, { putawayNo: 'PA-20261103-7005', operator: 'tester' })
    expect(submitted.ok, !submitted.ok ? submitted.errorKey : '').toBe(true)
    if (submitted.patch) Object.assign(s, submitted.patch)

    expect(a001At(s, 'STAGE-IN-01')).toBe(200)
    expect(
      s.inventory
        .filter((r) => r.skuCode === 'A003' && r.locationCode === 'P-B-08')
        .reduce((n, r) => n + r.onHandQty, 0),
    ).toBe(140)

    const taskNo = ok(s, { type: 'ALLOCATE', no: order.no })
    const task = s.outboundPickTasks.find((t) => t.no === taskNo)!
    expect(task.lines.map((l) => [l.skuCode, l.locationCode, l.plannedQty])).toEqual([['A003', 'P-B-08', 30]])
  })
})

describe('复核装箱（一单多件按箱封箱）', () => {
  it('0003 分两箱封箱：不填重量也能出库，箱号递增，删除一箱后补回原箱号', async () => {
    const { nextBoxNo } = await import('@/lib/outbound-verify')
    const s = lecture()
    const no = outboundLectureOrders.multiItem
    const taskNo = ok(s, { type: 'ALLOCATE', no })
    pickAll(s, taskNo)
    const order = () => s.outboundOrders.find((o) => o.no === no)!
    const rows = orderAssignments(s, no).filter((a) => a.activeQty > 0)
    const seal = (assignment: (typeof rows)[number], material: string) =>
      ok(s, {
        type: 'VERIFY',
        no,
        method: 'PACK',
        containerType: 'PACKAGE',
        containerNo: nextBoxNo(order(), s.outboundVerifications),
        packMaterial: material,
        lines: [{ assignmentId: assignment.id, qty: assignment.activeQty, serialNos: assignment.activeSerialNos }],
      })

    const first = seal(rows[0], 'BOX002')
    seal(rows[1], 'BOX001')
    const boxes = s.outboundVerifications.filter((v) => v.orderNo === no && !v.deleted)
    expect(boxes.map((v) => [v.containerNo, v.packMaterial, v.weightKg])).toEqual([
      [`${no}-01`, 'BOX002', undefined],
      [`${no}-02`, 'BOX001', undefined],
    ])
    expect(boxes.every((v) => v.trackingNo)).toBe(true)

    // 重做第 1 箱：数量回到待复核，再封箱时补回 -01
    ok(s, { type: 'DELETE_VERIFY', no: first })
    expect(nextBoxNo(order(), s.outboundVerifications)).toBe(`${no}-01`)
    seal(rows[0], 'BOX003')

    ship(s, no)
    expect(order().status).toBe('SHIPPED')
  })
})
