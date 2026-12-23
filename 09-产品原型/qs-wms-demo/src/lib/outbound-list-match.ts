import { nowMs } from '@/lib/clock'
import { dueBucket } from '@/lib/fulfillment'
import { FILTER_ALL } from '@/lib/master-data'
import { isShortOrder } from '@/lib/outbound-open'
import type {
  OutboundOrder,
  OutboundPickTask,
  OutboundPutback,
  OutboundWave,
  OutboundVerification,
  OutboundHandover,
} from '@/types/outbound'

/** 出库四个列表的筛选匹配：顶栏仓库 + 各 Demo PRD 列表页 FilterBar 表 */

/** 单号筛选：包含匹配，支持空格分词多号 */
export function matchesDocNo(value: string | undefined, raw: string): boolean {
  const keywords = raw.trim().toUpperCase().split(/\s+/).filter(Boolean)
  if (keywords.length === 0) return true
  const no = (value ?? '').toUpperCase()
  return keywords.some((k) => no.includes(k))
}

function contains(value: string | undefined, raw: string): boolean {
  const q = raw.trim().toLowerCase()
  return !q || (value ?? '').toLowerCase().includes(q)
}

function inDateRange(iso: string | undefined, from: string, to: string): boolean {
  if (!from && !to) return true
  if (!iso) return false
  const ts = new Date(iso).getTime()
  if (from && ts < new Date(from).getTime()) return false
  if (to && ts > new Date(to).getTime() + 86_400_000) return false
  return true
}

const anyOf = (value: string, filter: string) => filter === FILTER_ALL || value === filter

export interface OrderListFilters {
  /** 重点关注：滞留、超时、临近截止、缺量 */
  focus: string
  no: string
  upstream: string
  type: string
  customerId: string
  createdFrom: string
  createdTo: string
  inbound: string
  channel: string
  carrier: string
  recipient: string
  waybill: string
  platform: string
  deliveryMode: string
  /** 客户名称、编码或销售订单号 */
  buyer: string
  appointmentFrom: string
  appointmentTo: string
  shippedFrom: string
  shippedTo: string
  cancelledFrom: string
  cancelledTo: string
}
export const emptyOrderListFilters: OrderListFilters = {
  focus: FILTER_ALL,
  no: '',
  upstream: '',
  type: FILTER_ALL,
  customerId: FILTER_ALL,
  createdFrom: '',
  createdTo: '',
  inbound: '',
  channel: FILTER_ALL,
  carrier: FILTER_ALL,
  recipient: '',
  waybill: '',
  platform: FILTER_ALL,
  deliveryMode: FILTER_ALL,
  buyer: '',
  appointmentFrom: '',
  appointmentTo: '',
  shippedFrom: '',
  shippedTo: '',
  cancelledFrom: '',
  cancelledTo: '',
}
export interface OrderListContext {
  channels?: { code: string; carrierCode: string }[]
  verifications?: OutboundVerification[]
  handovers?: OutboundHandover[]
  tasks?: OutboundPickTask[]
  /** 判断截止用的当前时间 */
  now?: number
}
function matchFocus(o: OutboundOrder, focus: string, context: OrderListContext): boolean {
  if (focus === FILTER_ALL) return true
  if (focus === 'SHORT') return isShortOrder(o, context.tasks ?? [])
  return dueBucket(o, context.now ?? nowMs()) === focus
}
export function orderWaybills(o: OutboundOrder, context: OrderListContext): string[] {
  return [
    ...new Set(
      [
        ...(context.verifications ?? []).filter((v) => v.orderNo === o.no && !v.deleted).map((v) => v.trackingNo),
      ].filter((v): v is string => Boolean(v)),
    ),
  ]
}
export function matchOrder(
  o: OutboundOrder,
  warehouseCode: string,
  f: OrderListFilters,
  context: OrderListContext = {},
) {
  return (
    o.warehouseCode === warehouseCode &&
    matchFocus(o, f.focus, context) &&
    matchesDocNo(o.no, f.no) &&
    contains(o.upstreamNo, f.upstream) &&
    anyOf(o.type, f.type) &&
    anyOf(o.customerId, f.customerId) &&
    inDateRange(o.createdAt, f.createdFrom, f.createdTo) &&
    (!f.inbound.trim() || contains(o.originalInboundNo, f.inbound)) &&
    (f.channel === FILTER_ALL || o.channelCode === f.channel) &&
    (f.carrier === FILTER_ALL || context.channels?.find((c) => c.code === o.channelCode)?.carrierCode === f.carrier) &&
    (!f.recipient.trim() || contains(o.recipient, f.recipient) || contains(o.phone, f.recipient)) &&
    (!f.waybill.trim() || orderWaybills(o, context).some((v) => contains(v, f.waybill))) &&
    (f.platform === FILTER_ALL || o.platform === f.platform) &&
    (f.deliveryMode === FILTER_ALL || o.deliveryMode === f.deliveryMode) &&
    (!f.buyer.trim() || [o.trade?.buyerName, o.trade?.buyerCode, o.trade?.salesNo].some((v) => contains(v, f.buyer))) &&
    inDateRange(o.trade?.appointmentAt ?? o.headHaul?.loadingAt, f.appointmentFrom, f.appointmentTo) &&
    inDateRange(o.shippedAt, f.shippedFrom, f.shippedTo) &&
    inDateRange(o.cancelledAt, f.cancelledFrom, f.cancelledTo)
  )
}

/** 波次、拣货任务按成员单汇总出的订单类型、渠道、拣货人筛选 */
export interface WorkFilters {
  orderType: string
  channel: string
  picker: string
}
const emptyWorkFilters: WorkFilters = { orderType: FILTER_ALL, channel: FILTER_ALL, picker: '' }
export function matchWork(
  work: { types: string[]; channelCodes: string[]; pickers: string[] },
  f: WorkFilters,
): boolean {
  return (
    (f.orderType === FILTER_ALL || work.types.includes(f.orderType)) &&
    (f.channel === FILTER_ALL || work.channelCodes.includes(f.channel)) &&
    (!f.picker.trim() || work.pickers.some((p) => contains(p, f.picker)))
  )
}

export interface WaveListFilters extends WorkFilters {
  no: string
  orderNo: string
  customerId: string
}
export const emptyWaveListFilters: WaveListFilters = { ...emptyWorkFilters, no: '', orderNo: '', customerId: FILTER_ALL }
export function matchWave(w: OutboundWave, warehouseCode: string, f: WaveListFilters) {
  return (
    w.warehouseCode === warehouseCode &&
    matchesDocNo(w.no, f.no) &&
    (!f.orderNo.trim() || w.members.some((m) => matchesDocNo(m, f.orderNo))) &&
    anyOf(w.customerId, f.customerId)
  )
}

export interface TaskListFilters extends WorkFilters {
  no: string
  orderNo: string
  source: string
  customerId: string
}
export const emptyTaskListFilters: TaskListFilters = {
  ...emptyWorkFilters,
  no: '',
  orderNo: '',
  source: FILTER_ALL,
  customerId: FILTER_ALL,
}
export function matchTask(t: OutboundPickTask, warehouseCode: string, f: TaskListFilters) {
  const orderNos = [
    t.orderNo,
    ...t.lines.flatMap((l) => l.shares.map((p) => p.orderNo)),
    ...t.assignments.map((a) => a.orderNo),
  ]
  return (
    t.warehouseCode === warehouseCode &&
    matchesDocNo(t.no, f.no) &&
    (!f.orderNo.trim() || orderNos.some((n) => matchesDocNo(n, f.orderNo))) &&
    anyOf(t.source, f.source) &&
    anyOf(t.customerId, f.customerId)
  )
}

export interface PutbackListFilters {
  no: string
  orderNo: string
  reason: string
  customerId: string
}
export const emptyPutbackListFilters: PutbackListFilters = {
  no: '',
  orderNo: '',
  reason: FILTER_ALL,
  customerId: FILTER_ALL,
}
export function matchPutback(p: OutboundPutback, warehouseCode: string, f: PutbackListFilters) {
  return (
    p.warehouseCode === warehouseCode &&
    matchesDocNo(p.no, f.no) &&
    contains(p.orderNo, f.orderNo) &&
    anyOf(p.reason, f.reason) &&
    anyOf(p.customerId, f.customerId)
  )
}
