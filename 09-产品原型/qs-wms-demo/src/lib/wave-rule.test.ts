import { describe, expect, it } from 'vitest'
import { simulateWaveRules, validateWaveRule, type WaveSimulationInput } from './wave-rule'
import { createSeedData } from '@/mock/seed'
import { createWaveRules } from '@/mock/seeds/wave-rules'
import type { WaveRule } from '@/types/wave-rule'

const LECTURE = ['OB-20261105-0001', 'OB-20261105-0002', 'OB-20261105-0003', 'OB-20261105-0004']
const enabled = createWaveRules().filter((rule) => rule.status === 'ENABLED')

function simulate(rules: WaveSimulationInput['rules'] = enabled, scope: string[] = LECTURE, assigned: string[] = []) {
  return simulateWaveRules({
    orders: createSeedData().outboundOrders,
    rules,
    warehouseCode: 'US-LA-01',
    scopeOrderNos: new Set(scope),
    assignedOrderNos: new Set(assigned),
  })
}

const rule = (patch: Partial<WaveRule>): WaveRule => ({ ...enabled[0], code: 'WR-T', priority: 1, ...patch })
const waveNos = (result: ReturnType<typeof simulate>) => result.waves.map((wave) => wave.orders.map((o) => o.no))

describe('波次规则试算', () => {
  it('按优先级执行：单品 DHL 先接走 0001/0002/0004，多品 UPS 接 0003，爆品规则命中但都已被占用', () => {
    const result = simulate()
    expect(result.waves.map((wave) => [wave.ruleCode, wave.orders.map((o) => o.no)])).toEqual([
      ['WR-LA-DHL-SINGLE', ['OB-20261105-0001', 'OB-20261105-0002', 'OB-20261105-0004']],
      ['WR-LA-UPS-MULTI', ['OB-20261105-0003']],
    ])
    expect(result.stats.find((stat) => stat.ruleCode === 'WR-LA-A001-HOT')).toMatchObject({
      matched: 3,
      skipped: 3,
      waves: 0,
    })
    expect(result.unwaved).toEqual([])
  })

  it('分组字段全部相同才同组：按渠道分组时 DHL 和 UPS 分成两组', () => {
    const result = simulate([rule({ conditions: { outboundTypes: ['B2C'] }, groupBy: ['channel'], waveSize: 10 })])
    expect(result.groups.map((group) => group.orderCount)).toEqual([3, 1])
  })

  it('组内按每波订单数切波，余单开关决定尾波', () => {
    const base = { conditions: { outboundTypes: ['B2C' as const] }, groupBy: [], waveSize: 3 }
    expect(waveNos(simulate([rule({ ...base, allowTail: true })]))).toEqual([LECTURE.slice(0, 3), LECTURE.slice(3)])
    const held = simulate([rule({ ...base, allowTail: false })])
    expect(waveNos(held)).toEqual([LECTURE.slice(0, 3)])
    expect(held.unwaved).toMatchObject([{ reason: 'NOT_FULL', ruleCode: 'WR-T', groupCount: 1, waveSize: 3 }])
  })

  it('高优先级规则没放进波次的余单，继续交给低优先级规则', () => {
    const hot = rule({ code: 'WR-HOT', priority: 90, conditions: { skuCodes: ['A001'] }, groupBy: [], waveSize: 30, allowTail: false })
    const fallback = rule({ code: 'WR-ALL', priority: 10, conditions: {}, groupBy: [], waveSize: 20, allowTail: true })
    const result = simulate([fallback, hot])
    expect(result.waves.map((wave) => [wave.ruleCode, wave.orders.length])).toEqual([['WR-ALL', 4]])
    expect(result.stats[0]).toMatchObject({ ruleCode: 'WR-HOT', matched: 3, leftover: 3 })
  })

  it('已在波次中的订单不参与；没命中任何规则的订单单独列出', () => {
    const result = simulate([rule({ conditions: { channelCodes: ['CH-UPS-GND'] } })], LECTURE, ['OB-20261105-0001'])
    expect(result.alreadyAssigned).toBe(1)
    expect(result.unwaved.map((entry) => [entry.order.no, entry.reason])).toEqual([
      ['OB-20261105-0002', 'NO_MATCH'],
      ['OB-20261105-0004', 'NO_MATCH'],
    ])
  })

  it('订单商品总件数按区间筛选', () => {
    const result = simulate([rule({ conditions: { totalQty: { min: 10, max: 30 } }, groupBy: [], waveSize: 10 })])
    expect(waveNos(result)).toEqual([['OB-20261105-0001', 'OB-20261105-0004']])
  })
})

describe('波次规则校验', () => {
  const rules = createWaveRules()
  it('同仓优先级不可重复', () => {
    expect(validateWaveRule(rule({ code: 'WR-NEW', priority: 100 }), rules)).toMatchObject({
      errorKey: 'waveRule.errors.priorityDuplicate',
    })
  })
  it('勾选了条件但没选取值、执行时间段倒置都会拦下', () => {
    expect(validateWaveRule(rule({ code: 'WR-NEW', priority: 2, conditions: { channelCodes: [] } }), rules)).toMatchObject({
      errorKey: 'waveRule.errors.conditionEmpty',
    })
    const schedule = { ...enabled[0].schedule, start: '18:00', end: '08:00' }
    expect(validateWaveRule(rule({ code: 'WR-NEW', priority: 2, schedule }), rules)).toMatchObject({
      errorKey: 'waveRule.errors.window',
    })
  })
})

describe('按规则组波落地', () => {
  it('第8讲演示单：0004 库位库存不足被剔出，0001＋0002 成波，0003 单独按单拣货', async () => {
    const { applyOutboundAction } = await import('@/mock/outbound-actions')
    const { executeWaveRulePlan } = await import('./wave-rule-run')
    let s = createSeedData()
    const plan = simulateWaveRules({
      orders: s.outboundOrders,
      rules: enabled,
      warehouseCode: 'US-LA-01',
      scopeOrderNos: new Set(LECTURE),
    })
    const result = executeWaveRulePlan(plan.waves, (command) => {
      const r = applyOutboundAction(s, command, 'test', '2026-11-05T10:00:00.000Z')
      if (r.ok) s = { ...s, ...r.patch }
      return r
    })
    expect(result.waves).toMatchObject([
      { ruleCode: 'WR-LA-DHL-SINGLE', orderNos: ['OB-20261105-0001', 'OB-20261105-0002'] },
    ])
    expect(result.tasks).toMatchObject([{ orderNo: 'OB-20261105-0003', ruleCode: 'WR-LA-UPS-MULTI' }])
    expect(result.skipped).toMatchObject([{ orderNo: 'OB-20261105-0004', errorKey: 'outbound.error.allocation' }])
    const wave = s.outboundWaves.find((row) => row.no === result.waves[0].no)!
    expect(wave.ruleCode).toBe('WR-LA-DHL-SINGLE')
    expect(s.outboundOrders.find((o) => o.no === 'OB-20261105-0004')!.status).toBe('PENDING_HANDLE')
  })
})
