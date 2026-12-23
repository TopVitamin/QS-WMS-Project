import { waveExecutionOf, type SimulatedWave } from './wave-rule'
import type { OutboundCommand, OutboundOrder } from '@/types/outbound'

type ActResult = { ok: true; no?: string } | { ok: false; errorKey: string; params?: Record<string, string | number> }

export interface WaveRuleRunResult {
  waves: { no: string; ruleCode: string; orderNos: string[] }[]
  tasks: { no: string; orderNo: string; ruleCode: string }[]
  skipped: { orderNo: string; errorKey: string; params?: Record<string, string | number> }[]
}

const STOCK_ERRORS = ['outbound.error.allocation', 'outbound.error.noAllocation']

/**
 * 按试算结果落地：2 单及以上 B2C 生成波次，其余逐单生成按单拣货任务。
 * 正式组波时才按库位分配库存；某张单库位库存不足，就把它从这一波里剔掉、留在待处理，其余订单照常成波。
 */
export function executeWaveRulePlan(waves: SimulatedWave[], act: (command: OutboundCommand) => ActResult) {
  const result: WaveRuleRunResult = { waves: [], tasks: [], skipped: [] }

  const byOrder = (order: OutboundOrder, ruleCode: string) => {
    const r = act({ type: 'ALLOCATE', no: order.no })
    if (r.ok) result.tasks.push({ no: r.no ?? order.no, orderNo: order.no, ruleCode })
    else result.skipped.push({ orderNo: order.no, errorKey: r.errorKey, params: r.params })
  }

  for (const wave of waves) {
    if (waveExecutionOf(wave) === 'ORDER') {
      wave.orders.forEach((order) => byOrder(order, wave.ruleCode))
      continue
    }
    let members = [...wave.orders]
    while (members.length >= 2) {
      const r = act({ type: 'WAVE', orderNos: members.map((order) => order.no), ruleCode: wave.ruleCode })
      if (r.ok) {
        result.waves.push({ no: r.no!, ruleCode: wave.ruleCode, orderNos: members.map((order) => order.no) })
        members = []
        break
      }
      const sku = r.params?.sku
      // 库位库存不足：剔掉最晚创建、且含缺货 SKU 的那张单，再试一次
      const blocked = STOCK_ERRORS.includes(r.errorKey)
        ? [...members].reverse().find((order) => order.items.some((item) => item.skuCode === sku))
        : undefined
      if (!blocked) {
        members.forEach((order) => result.skipped.push({ orderNo: order.no, errorKey: r.errorKey, params: r.params }))
        members = []
        break
      }
      result.skipped.push({ orderNo: blocked.no, errorKey: r.errorKey, params: r.params })
      members = members.filter((order) => order !== blocked)
    }
    // 剔到只剩 1 单，就按单拣货
    members.forEach((order) => byOrder(order, wave.ruleCode))
  }
  return result
}
