import type { StatusTone } from '@/config/status'
import { isOpenOrder } from '@/lib/outbound-open'
import type { OutboundOrder } from '@/types/outbound'

/**
 * 履约截止（公共能力需求分析 COM-FR-002）：
 * 自有效接收出库指令起算 48 小时，缺货、盘点等待计入；超时只提示，不改变拣发资格，也不自动取消。
 * 手工创建的其他出库没有上游指令，不计时。
 */
export const FULFILLMENT_HOURS = 48
/** 临近截止的提醒窗口：约一个班次。只影响提示颜色和筛选，不是业务规则 */
export const DUE_SOON_HOURS = 8

/** 超时这么久的单多半卡在别处（缺货、资料、货主未答复），单独列出来查原因，不和当天要赶的单混排 */
export const STUCK_DAYS = 7

const HOUR = 3_600_000

export type DueLevel = 'OVERDUE' | 'DUE_SOON' | 'NORMAL'

export interface OrderDue {
  dueAt: string
  /** 未出库：距截止的毫秒数；已出库：截止减实际出库。负数表示超时 */
  leftMs: number
  level: DueLevel
  /** 已出库的单只看有没有按时，不再倒计时 */
  shipped: boolean
}

/** 列表与工作台共用的「重点关注」口径；SHORT 看缺量，其余看截止 */
export const ORDER_FOCUS = ['STUCK', 'OVERDUE', 'DUE_SOON', 'WITHIN_24H', 'SHORT'] as const
export type OrderFocus = (typeof ORDER_FOCUS)[number]
export type DueBucket = Exclude<OrderFocus, 'SHORT'> | 'LATER' | 'UNTIMED'

/** 每张未完成的单只落进一档，工作台各档相加等于未完成总数 */
export function dueBucket(order: OutboundOrder, now: number): DueBucket | undefined {
  if (!isOpenOrder(order)) return undefined
  const due = orderDue(order, now)
  if (!due) return 'UNTIMED'
  if (due.leftMs < -STUCK_DAYS * 24 * HOUR) return 'STUCK'
  if (due.level !== 'NORMAL') return due.level
  return due.leftMs <= 24 * HOUR ? 'WITHIN_24H' : 'LATER'
}

export const dueTone: Record<DueLevel, StatusTone> = { OVERDUE: 'red', DUE_SOON: 'orange', NORMAL: 'gray' }

export function orderDueAt(order: Pick<OutboundOrder, 'source' | 'createdAt'>): number | undefined {
  if (order.source === 'MANUAL') return undefined
  return Date.parse(order.createdAt) + FULFILLMENT_HOURS * HOUR
}

export function orderDue(order: OutboundOrder, now: number): OrderDue | undefined {
  if (order.status === 'CANCELLED') return undefined
  const due = orderDueAt(order)
  if (due === undefined) return undefined
  const shipped = order.status === 'SHIPPED'
  const leftMs = due - (shipped ? Date.parse(order.shippedAt ?? order.updatedAt) : now)
  const level: DueLevel =
    leftMs < 0 ? 'OVERDUE' : !shipped && leftMs <= DUE_SOON_HOURS * HOUR ? 'DUE_SOON' : 'NORMAL'
  return { dueAt: new Date(due).toISOString(), leftMs, level, shipped }
}

/** 先到期的排前面；不计时的排最后；同一时刻按单号，保证顺序稳定 */
export function compareByDue(a: OutboundOrder, b: OutboundOrder): number {
  return (orderDueAt(a) ?? Infinity) - (orderDueAt(b) ?? Infinity) || a.no.localeCompare(b.no)
}

export function openOrdersByDue(orders: OutboundOrder[], warehouseCode: string): OutboundOrder[] {
  return orders.filter((o) => o.warehouseCode === warehouseCode && isOpenOrder(o)).sort(compareByDue)
}

/** 时长拆成「天、小时、分」里最大的两段；不足 1 分钟按 1 分钟 */
export function splitDuration(ms: number): { d: number; h: number; m: number } {
  const total = Math.max(1, Math.round(Math.abs(ms) / 60_000))
  return { d: Math.floor(total / 1440), h: Math.floor((total % 1440) / 60), m: total % 60 }
}
