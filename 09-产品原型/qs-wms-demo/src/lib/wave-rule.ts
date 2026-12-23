import { orderComposition, orderTotals } from './outbound-derive'
import type { OutboundOrder } from '@/types/outbound'
import type { WaveGroupField, WaveRule, WaveRuleConditions, WaveRuleInput } from '@/types/wave-rule'

/**
 * 波次规则试算。只算“哪些单会被合到哪个波次”，不创建波次、不分配库位库存；
 * 库位锁库发生在正式生成波次那一步，库存不足的订单会在那里被拦下。
 */

/** 演示用库区映射：订单本身没有库区，这里按商品主要存放库区做稳定映射；跨库区的订单记为“混合库区” */
export function orderZone(order: OutboundOrder): string {
  const zones = new Set(
    order.items.map((item) => {
      if (['A001', 'A002', 'A003', 'A006', 'A009'].includes(item.skuCode)) return 'P-B'
      if (['A004', 'A005'].includes(item.skuCode)) return 'S-A'
      return 'A'
    }),
  )
  if (zones.size > 1) return 'MIXED'
  return [...zones][0] ?? 'A'
}

export const WAVE_ZONES = ['P-B', 'S-A', 'A', 'MIXED'] as const

export const orderTotalQty = (order: OutboundOrder) => orderTotals(order).demand

/** 订单在分组字段上的取值 */
export function groupValueOf(order: OutboundOrder, field: WaveGroupField): string {
  if (field === 'customer') return order.customerId
  if (field === 'outboundType') return order.type
  if (field === 'channel') return order.channelCode ?? ''
  if (field === 'composition') return orderComposition(order)
  return orderZone(order)
}

/** 已勾选的条件同时满足才进入候选订单池；未勾选的条件不限制 */
export function matchesWaveConditions(order: OutboundOrder, conditions: WaveRuleConditions): boolean {
  const { customerIds, outboundTypes, channelCodes, compositions, skuCodes, totalQty, zones } = conditions
  if (customerIds && !customerIds.includes(order.customerId)) return false
  if (outboundTypes && !outboundTypes.includes(order.type)) return false
  if (channelCodes && !channelCodes.includes(order.channelCode ?? '')) return false
  if (compositions && !compositions.includes(orderComposition(order))) return false
  if (skuCodes && !order.items.some((item) => skuCodes.includes(item.skuCode))) return false
  if (totalQty) {
    const qty = orderTotalQty(order)
    if (totalQty.min !== undefined && qty < totalQty.min) return false
    if (totalQty.max !== undefined && qty > totalQty.max) return false
  }
  if (zones && !zones.includes(orderZone(order))) return false
  return true
}

export const sortRulesByPriority = <T extends Pick<WaveRule, 'priority' | 'code'>>(rules: T[]) =>
  [...rules].sort((a, b) => b.priority - a.priority || a.code.localeCompare(b.code))

export interface WaveGroupPart {
  field: WaveGroupField
  value: string
}

export interface SimulatedWave {
  id: string
  ruleCode: string
  groupNo: number
  groupParts: WaveGroupPart[]
  orders: OutboundOrder[]
  totalQty: number
  /** 不满每波订单数、因开启“余单生成波次”而生成的尾波 */
  tail: boolean
}

export interface SimulatedGroup {
  ruleCode: string
  groupNo: number
  groupParts: WaveGroupPart[]
  orderCount: number
  waveIds: string[]
  /** 不满一波、又不生成尾波，留给后续规则或下次执行的订单数 */
  leftover: number
}

/**
 * 试算波次落地方式：2 单及以上的 B2C 单生成波次；只有 1 单、或含非 B2C 单时，逐单生成按单拣货任务。
 */
export type WaveExecution = 'WAVE' | 'ORDER'
export const waveExecutionOf = (wave: Pick<SimulatedWave, 'orders'>): WaveExecution =>
  wave.orders.length >= 2 && wave.orders.every((order) => order.type === 'B2C') ? 'WAVE' : 'ORDER'

export type UnwavedReason = 'NO_MATCH' | 'NOT_FULL'

export interface UnwavedOrder {
  order: OutboundOrder
  reason: UnwavedReason
  /** NOT_FULL 时：最后一次把它留下的规则 */
  ruleCode?: string
  /** NOT_FULL 时：所在组的余单数 */
  groupCount?: number
  waveSize?: number
}

export interface WaveRuleRunStat {
  ruleCode: string
  priority: number
  /** 满足筛选条件的订单 */
  matched: number
  /** 满足条件但已被更高优先级规则放进波次 */
  skipped: number
  groups: number
  waves: number
  waveOrders: number
  leftover: number
}

export interface WaveSimulationInput {
  orders: OutboundOrder[]
  /** 参与试算的规则，调用方决定是只测一条还是全部启用规则 */
  rules: Pick<WaveRule, 'code' | 'priority' | 'conditions' | 'groupBy' | 'waveSize' | 'allowTail'>[]
  warehouseCode: string
  /** 只试算这些订单；不传表示当前仓全部待分波订单 */
  scopeOrderNos?: Set<string>
  /** 已在波次里的订单，不再参与 */
  assignedOrderNos?: Set<string>
}

export interface WaveSimulationResult {
  /** 待分波订单：本仓、待处理、尚未进波次 */
  pool: OutboundOrder[]
  alreadyAssigned: number
  /** 至少满足一条规则筛选条件的订单 */
  matchedCount: number
  groups: SimulatedGroup[]
  waves: SimulatedWave[]
  unwaved: UnwavedOrder[]
  stats: WaveRuleRunStat[]
}

const sortOrders = (orders: OutboundOrder[]) =>
  [...orders].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.no.localeCompare(b.no))

export function simulateWaveRules(input: WaveSimulationInput): WaveSimulationResult {
  const assignedBefore = input.assignedOrderNos ?? new Set<string>()
  const scoped = input.orders.filter(
    (order) =>
      order.warehouseCode === input.warehouseCode &&
      order.status === 'PENDING_HANDLE' &&
      (!input.scopeOrderNos || input.scopeOrderNos.has(order.no)),
  )
  const alreadyAssigned = scoped.filter((order) => assignedBefore.has(order.no)).length
  const pool = scoped.filter((order) => !assignedBefore.has(order.no))

  const waved = new Set<string>()
  const matched = new Set<string>()
  const leftoverBy = new Map<string, Omit<UnwavedOrder, 'order' | 'reason'>>()
  const groups: SimulatedGroup[] = []
  const waves: SimulatedWave[] = []
  const stats: WaveRuleRunStat[] = []

  for (const rule of sortRulesByPriority(input.rules)) {
    const hits = pool.filter((order) => matchesWaveConditions(order, rule.conditions))
    hits.forEach((order) => matched.add(order.no))
    const available = hits.filter((order) => !waved.has(order.no))
    const stat: WaveRuleRunStat = {
      ruleCode: rule.code,
      priority: rule.priority,
      matched: hits.length,
      skipped: hits.length - available.length,
      groups: 0,
      waves: 0,
      waveOrders: 0,
      leftover: 0,
    }

    const byKey = new Map<string, { parts: WaveGroupPart[]; orders: OutboundOrder[] }>()
    for (const order of available) {
      // 货主固定参与分组：一个波次只属于一个货主
      const fields: WaveGroupField[] = ['customer', ...rule.groupBy.filter((field) => field !== 'customer')]
      const parts = fields.map((field) => ({ field, value: groupValueOf(order, field) }))
      const key = parts.map((part) => `${part.field}:${part.value}`).join('|')
      const bucket = byKey.get(key)
      if (bucket) bucket.orders.push(order)
      else byKey.set(key, { parts, orders: [order] })
    }

    for (const bucket of byKey.values()) {
      const group: SimulatedGroup = {
        ruleCode: rule.code,
        groupNo: groups.length + 1,
        groupParts: bucket.parts,
        orderCount: bucket.orders.length,
        waveIds: [],
        leftover: 0,
      }
      const sorted = sortOrders(bucket.orders)
      for (let start = 0; start < sorted.length; start += rule.waveSize) {
        const chunk = sorted.slice(start, start + rule.waveSize)
        const tail = chunk.length < rule.waveSize
        if (tail && !rule.allowTail) {
          group.leftover = chunk.length
          chunk.forEach((order) =>
            leftoverBy.set(order.no, { ruleCode: rule.code, groupCount: chunk.length, waveSize: rule.waveSize }),
          )
          continue
        }
        const id = `SIM-${String(waves.length + 1).padStart(3, '0')}`
        waves.push({
          id,
          ruleCode: rule.code,
          groupNo: group.groupNo,
          groupParts: bucket.parts,
          orders: chunk,
          totalQty: chunk.reduce((total, order) => total + orderTotalQty(order), 0),
          tail,
        })
        group.waveIds.push(id)
        chunk.forEach((order) => waved.add(order.no))
        stat.waves += 1
        stat.waveOrders += chunk.length
      }
      stat.leftover += group.leftover
      groups.push(group)
    }
    stat.groups = byKey.size
    stats.push(stat)
  }

  const unwaved: UnwavedOrder[] = sortOrders(pool.filter((order) => !waved.has(order.no))).map((order) => {
    const left = leftoverBy.get(order.no)
    return left ? { order, reason: 'NOT_FULL', ...left } : { order, reason: 'NO_MATCH' }
  })

  return { pool, alreadyAssigned, matchedCount: matched.size, groups, waves, unwaved, stats }
}

export type WaveRuleError = { errorKey: string; params?: Record<string, string | number> }

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

/** 保存/启用前校验；返回第一条错误 */
export function validateWaveRule(
  rule: WaveRuleInput,
  existing: Pick<WaveRule, 'code' | 'warehouseCode' | 'priority' | 'name'>[],
  excludeCode?: string,
): WaveRuleError | undefined {
  const others = existing.filter((candidate) => candidate.code !== excludeCode)
  if (!rule.code.trim()) return { errorKey: 'waveRule.errors.codeRequired' }
  if (!/^[A-Z0-9-]+$/.test(rule.code)) return { errorKey: 'waveRule.errors.codeFormat' }
  if (!excludeCode && others.some((candidate) => candidate.code === rule.code)) {
    return { errorKey: 'waveRule.errors.codeDuplicate', params: { code: rule.code } }
  }
  if (!rule.name.trim()) return { errorKey: 'waveRule.errors.nameRequired' }
  if (!Number.isInteger(rule.priority) || rule.priority < 1 || rule.priority > 999) {
    return { errorKey: 'waveRule.errors.priorityRange' }
  }
  const samePriority = others.find(
    (candidate) => candidate.warehouseCode === rule.warehouseCode && candidate.priority === rule.priority,
  )
  if (samePriority) {
    return { errorKey: 'waveRule.errors.priorityDuplicate', params: { priority: rule.priority, name: samePriority.name } }
  }
  if (!Number.isInteger(rule.waveSize) || rule.waveSize < 1 || rule.waveSize > 999) {
    return { errorKey: 'waveRule.errors.waveSizeRange' }
  }
  const c = rule.conditions
  const emptyList = (['customerIds', 'outboundTypes', 'channelCodes', 'compositions', 'skuCodes', 'zones'] as const).find(
    (key) => c[key] !== undefined && c[key]!.length === 0,
  )
  if (emptyList) return { errorKey: 'waveRule.errors.conditionEmpty', params: { field: emptyList } }
  if (c.totalQty) {
    const { min, max } = c.totalQty
    if (min === undefined && max === undefined) return { errorKey: 'waveRule.errors.qtyEmpty' }
    if (min !== undefined && max !== undefined && min > max) return { errorKey: 'waveRule.errors.qtyRange' }
  }
  if (rule.schedule.enabled) {
    const s = rule.schedule
    if (!TIME.test(s.start) || !TIME.test(s.end) || s.start >= s.end) return { errorKey: 'waveRule.errors.window' }
    if (s.frequency === 'INTERVAL' && (!Number.isInteger(s.intervalMinutes) || s.intervalMinutes < 5)) {
      return { errorKey: 'waveRule.errors.interval' }
    }
    if (s.frequency === 'HOURLY' && (!Number.isInteger(s.hourlyMinute) || s.hourlyMinute < 0 || s.hourlyMinute > 59)) {
      return { errorKey: 'waveRule.errors.hourlyMinute' }
    }
  }
  return undefined
}
