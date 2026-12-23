import { compareByDue, dueBucket, openOrdersByDue, orderDueAt, type DueBucket } from '@/lib/fulfillment'
import { expiryLevel, warehouseLocalDate } from '@/lib/inventory-derive'
import { isShortOrder } from '@/lib/outbound-open'
import { listOpenPutawayOrders, pendingPutawayQty } from '@/lib/putaway'
import type { SeedData } from '@/mock/seed'
import type { OutboundOrder, OutboundStatus } from '@/types/outbound'

/** 工作台与右上角提醒共用的现场概况；页面不自己数单 */

export type OpsState = Pick<
  SeedData,
  | 'inbounds'
  | 'putawayOrders'
  | 'returnOrders'
  | 'outboundOrders'
  | 'outboundPickTasks'
  | 'outboundPutbacks'
  | 'outboundResults'
  | 'inboundResults'
  | 'returnResults'
  | 'inventory'
  | 'inventoryCounts'
  | 'skuAllocationControls'
  | 'skuMasters'
  | 'unclaimedRecords'
  | 'warehouses'
>

export type StageKey =
  'receive' | 'returnReceive' | 'putaway' | 'organize' | 'pick' | 'verify' | 'ship' | 'putback'

export interface OpsStage {
  key: StageKey
  docs: number
  pieces: number
  /** 最该先处理的一张：出库看谁先到截止，其余看谁等得最久 */
  first?: { no: string; to: string; kind: 'due' | 'wait'; at: string }
  to: string
  pdaTo?: string
}

export type OpsAlertKey =
  'short' | 'mismatch' | 'counting' | 'resultFailed' | 'expired' | 'nearExpiry' | 'unclaimed'

export interface OpsAlert {
  key: OpsAlertKey
  count: number
  level: 'red' | 'orange'
  to: string
}

const sum = <T>(rows: T[], value: (row: T) => number) => rows.reduce((n, r) => n + value(r), 0)

export function dueSummary(orders: OutboundOrder[], warehouseCode: string, now: number) {
  const open = openOrdersByDue(orders, warehouseCode)
  const count: Record<DueBucket, number> = { STUCK: 0, OVERDUE: 0, DUE_SOON: 0, WITHIN_24H: 0, LATER: 0, UNTIMED: 0 }
  const fresh: OutboundOrder[] = []
  const stuck: OutboundOrder[] = []
  open.forEach((o) => {
    const bucket = dueBucket(o, now) ?? 'UNTIMED'
    count[bucket] += 1
    ;(bucket === 'STUCK' ? stuck : fresh).push(o)
  })
  /** 先赶还来得及的，长期滞留的排在后面 */
  return { total: open.length, count, queue: [...fresh, ...stuck] }
}

/** 还没收完：待收货或收货中，入库单和退货单同一口径 */
export const isReceiveOpen = (status: string) => status === 'PENDING_RECEIVE' || status === 'RECEIVING'

export function opsStages(s: OpsState, warehouseCode: string): OpsStage[] {
  const here = <T extends { warehouseCode: string }>(rows: T[]) => rows.filter((r) => r.warehouseCode === warehouseCode)
  const oldest = <T extends { createdAt: string }>(rows: T[]) =>
    rows.reduce<T | undefined>((min, r) => (!min || r.createdAt < min.createdAt ? r : min), undefined)
  const waiting = <T extends { createdAt: string }>(rows: T[], no: (r: T) => string, to: string): OpsStage['first'] => {
    const row = oldest(rows)
    return row && { no: no(row), to: `${to}/${no(row)}`, kind: 'wait', at: row.createdAt }
  }

  const receiving = here(s.inbounds).filter((o) => isReceiveOpen(o.status))
  const returns = here(s.returnOrders).filter((o) => isReceiveOpen(o.status))
  const putaways = listOpenPutawayOrders(s.putawayOrders, warehouseCode)
  const putbacks = here(s.outboundPutbacks).filter((p) => p.status !== 'COMPLETED')
  const outbound = (status: OutboundStatus) =>
    here(s.outboundOrders)
      .filter((o) => o.status === status)
      .sort(compareByDue)
  const urgent = (rows: OutboundOrder[]): OpsStage['first'] => {
    const row = rows[0]
    if (!row) return undefined
    const due = orderDueAt(row)
    return {
      no: row.no,
      to: `/wms/outbound/orders/${row.no}`,
      kind: due === undefined ? 'wait' : 'due',
      at: due === undefined ? row.createdAt : new Date(due).toISOString(),
    }
  }
  const outboundStage = (
    key: StageKey,
    status: OutboundStatus,
    piece: (i: OutboundOrder['items'][number]) => number,
    pdaTo?: string,
  ): OpsStage => {
    const rows = outbound(status)
    return {
      key,
      docs: rows.length,
      pieces: sum(rows, (o) => sum(o.items, piece)),
      first: urgent(rows),
      to: `/wms/outbound/orders?status=${status}`,
      pdaTo,
    }
  }
  const unreceived = (l: { plannedQty: number; receivedQty: number; rejectedQty: number }) =>
    Math.max(0, l.plannedQty - l.receivedQty - l.rejectedQty)

  return [
    {
      key: 'receive',
      docs: receiving.length,
      pieces: sum(receiving, (o) => sum(o.items, unreceived)),
      first: waiting(receiving, (o) => o.inboundNo, '/wms/inbound/orders'),
      to: '/wms/inbound/orders?status=OPEN',
      pdaTo: '/pda/receive',
    },
    {
      key: 'putaway',
      docs: putaways.length,
      pieces: sum(putaways, pendingPutawayQty),
      first: waiting(putaways, (p) => p.putawayNo, '/wms/inbound/putaway'),
      to: '/wms/inbound/putaway?status=OPEN',
      pdaTo: '/pda/putaway',
    },
    {
      key: 'returnReceive',
      docs: returns.length,
      pieces: sum(returns, (o) => sum(o.items, unreceived)),
      first: waiting(returns, (o) => o.returnNo, '/wms/returns/orders'),
      to: '/wms/returns/orders?status=OPEN',
      pdaTo: '/pda/return-receive',
    },
    outboundStage('organize', 'PENDING_HANDLE', (i) => i.demandQty),
    outboundStage('pick', 'PENDING_PICK', (i) => Math.max(0, i.demandQty - i.pickedQty), '/pda/pick'),
    outboundStage('verify', 'PENDING_VERIFY', (i) => Math.max(0, i.pickedQty - i.verifiedQty), '/pda/verify'),
    outboundStage('ship', 'PENDING_SHIPMENT', (i) => i.verifiedQty),
    {
      key: 'putback',
      docs: putbacks.length,
      pieces: sum(putbacks, (p) => sum(p.lines, (l) => l.qty)),
      first: waiting(putbacks, (p) => p.no, '/wms/outbound/return-putaway'),
      to: '/wms/outbound/return-putaway',
      pdaTo: '/pda/return-putaway',
    },
  ]
}

/** 不处理就会一直卡着的事，按严重程度排；数量为 0 的不返回 */
export function opsAlerts(s: OpsState, warehouseCode: string, now: Date): OpsAlert[] {
  const here = <T extends { warehouseCode: string }>(rows: T[]) => rows.filter((r) => r.warehouseCode === warehouseCode)
  const today = warehouseLocalDate(s.warehouses.find((w) => w.code === warehouseCode)?.timezone ?? 'UTC', now)
  const masters = new Map(s.skuMasters.map((m) => [`${m.customerId}::${m.code}`, m]))
  /** 已经在不良隔离区的不用再提醒 */
  const expiry = here(s.inventory)
    .filter((r) => r.onHandQty > 0 && r.qualityType === 'GOOD' && r.expiryDate)
    .map((r) => expiryLevel(r.expiryDate, masters.get(`${r.customerId}::${r.skuCode}`), today))
  const outboundNos = new Set(here(s.outboundOrders).map((o) => o.no))
  const inboundNos = new Set(here(s.inbounds).map((o) => o.inboundNo))
  const returnNos = new Set(here(s.returnOrders).map((o) => o.returnNo))
  const failed =
    s.outboundResults.filter((r) => r.status === 'FAILED' && outboundNos.has(r.orderNo)).length +
    s.inboundResults.filter((r) => r.status === 'FAILED' && inboundNos.has(r.inboundNo)).length +
    s.returnResults.filter((r) => r.status === 'FAILED' && returnNos.has(r.returnNo)).length

  const alerts: OpsAlert[] = [
    {
      key: 'short',
      level: 'red',
      count: here(s.outboundOrders).filter((o) => isShortOrder(o, s.outboundPickTasks)).length,
      to: '/wms/outbound/orders?focus=SHORT',
    },
    {
      key: 'mismatch',
      level: 'red',
      count: here(s.skuAllocationControls).length,
      to: '/wms/inventory/counts',
    },
    { key: 'resultFailed', level: 'red', count: failed, to: '/wms/system/instructions-results' },
    {
      key: 'expired',
      level: 'red',
      count: expiry.filter((l) => l === 'EXPIRED').length,
      to: '/wms/inventory/stock?view=balance&expiry=EXPIRED',
    },
    {
      key: 'counting',
      level: 'orange',
      count: here(s.inventoryCounts).filter((c) => c.status === 'COUNTING').length,
      to: '/wms/inventory/counts?status=COUNTING',
    },
    {
      key: 'nearExpiry',
      level: 'orange',
      count: expiry.filter((l) => l === 'NEAR').length,
      to: '/wms/inventory/stock?view=balance&expiry=NEAR',
    },
    {
      key: 'unclaimed',
      level: 'orange',
      count: here(s.unclaimedRecords).filter((r) => r.status === 'HOLDING').length,
      to: '/wms/inbound/unclaimed',
    },
  ]
  return alerts.filter((a) => a.count > 0)
}
