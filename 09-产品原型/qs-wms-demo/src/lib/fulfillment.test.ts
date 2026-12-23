import { describe, expect, it } from 'vitest'
import { createSeedData } from '@/mock/seed'
import { compareByDue, dueBucket, orderDue, splitDuration } from './fulfillment'
import { dueSummary, opsAlerts, opsStages } from './ops-board'
import type { OutboundOrder } from '@/types/outbound'

const HOUR = 3_600_000
const T0 = Date.parse('2026-11-01T00:00:00.000Z')
const order = (patch: Partial<OutboundOrder> = {}): OutboundOrder => ({
  ...createSeedData().outboundOrders[0],
  source: 'OMS',
  status: 'PENDING_PICK',
  createdAt: new Date(T0).toISOString(),
  ...patch,
})

describe('48 小时履约截止', () => {
  it('从接单起算 48 个绝对小时，跨夏令时切换也不多不少', () => {
    // 美西 2026-11-01 02:00 拨回一小时
    expect(orderDue(order(), T0)?.dueAt).toBe('2026-11-03T00:00:00.000Z')
  })

  it.each([
    [0, 'LATER'],
    [24, 'WITHIN_24H'],
    [40, 'DUE_SOON'],
    [48, 'DUE_SOON'],
    [49, 'OVERDUE'],
    [48 + 7 * 24, 'OVERDUE'],
    [48 + 7 * 24 + 1, 'STUCK'],
  ])('接单 %i 小时后落在 %s', (hours, bucket) => {
    expect(dueBucket(order(), T0 + hours * HOUR)).toBe(bucket)
  })

  it('手工出库不计时，已取消不提示', () => {
    expect(dueBucket(order({ source: 'MANUAL' }), T0)).toBe('UNTIMED')
    expect(orderDue(order({ status: 'CANCELLED' }), T0)).toBeUndefined()
  })

  it('已出库按实际出库时间判断是否按时，之后不再变化', () => {
    const shipped = order({ status: 'SHIPPED', shippedAt: new Date(T0 + 50 * HOUR).toISOString() })
    expect(orderDue(shipped, T0 + 500 * HOUR)).toMatchObject({ shipped: true, level: 'OVERDUE', leftMs: -2 * HOUR })
  })

  it('不计时的单排在最后', () => {
    const rows = [order({ no: 'C', source: 'MANUAL' }), order({ no: 'B' }), order({ no: 'A' })]
    expect(rows.sort(compareByDue).map((o) => o.no)).toEqual(['A', 'B', 'C'])
  })

  it('时长最多两段', () => {
    expect(splitDuration(-(26 * HOUR + 5 * 60_000))).toEqual({ d: 1, h: 2, m: 5 })
    expect(splitDuration(1000)).toEqual({ d: 0, h: 0, m: 1 })
  })
})

describe('工作台口径', () => {
  const seed = createSeedData()
  const now = Date.parse('2026-11-06T18:30:00.000Z')

  it.each(seed.warehouses.map((w) => w.code))('%s：各档相加等于未出库总数，环节单数与单据一致', (code) => {
    const { total, count, queue } = dueSummary(seed.outboundOrders, code, now)
    expect(Object.values(count).reduce((a, b) => a + b, 0)).toBe(total)
    expect(queue).toHaveLength(total)
    const outbound = opsStages(seed, code).filter((s) => ['organize', 'pick', 'verify', 'ship'].includes(s.key))
    expect(outbound.reduce((n, s) => n + s.docs, 0)).toBe(total)
  })

  it('没有异常的项不出现', () => {
    expect(opsAlerts(seed, 'US-LA-01', new Date(now)).every((a) => a.count > 0)).toBe(true)
  })
})
