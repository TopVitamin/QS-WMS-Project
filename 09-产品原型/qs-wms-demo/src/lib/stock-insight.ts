import type { BalanceRow, SkuStockRow } from '@/lib/inventory-derive'
import type { InboundOrder } from '@/types/inbound'

/** 库存查询的补充数量：都从批次库存和入库单现算，不改变实际、预占、可用三个数的口径 */

export interface SkuStockInsight {
  /** 放在收货暂存库位、还没上架的件数 */
  receivingStaging: number
  /** 已经拣出、放在出库暂存库位的件数 */
  shippingStaging: number
  /** 入库单还没到仓的预计数量 */
  inTransit: number
  /** 已经到仓、还没收完的数量 */
  toReceive: number
  inContainers: number
  loose: number
  containers: number
  /** 现有库存里最早一批的入库时间 */
  oldestInboundAt?: string
}

const emptyInsight = (): SkuStockInsight => ({
  receivingStaging: 0,
  shippingStaging: 0,
  inTransit: 0,
  toReceive: 0,
  inContainers: 0,
  loose: 0,
  containers: 0,
})

/** 入库单还欠多少没收：收货已确认完成或单据已结束的不再算 */
export function openInboundQty(order: InboundOrder): { arrived: boolean; lines: { skuCode: string; qty: number }[] } {
  const arrived = Boolean(order.firstArrivalAt)
  if (!['PENDING_RECEIVE', 'RECEIVING', 'PUTAWAYING'].includes(order.status) || order.receiptCloseFlag === 'CONFIRMED')
    return { arrived, lines: [] }
  return {
    arrived,
    lines: order.items
      .map((l) => ({ skuCode: l.skuCode, qty: Math.max(0, l.plannedQty - l.receivedQty - l.rejectedQty) }))
      .filter((l) => l.qty > 0),
  }
}

const keyOf = (customerId: string, skuCode: string, quality: string) => `${customerId}|${skuCode}|${quality}`

/** 在途、待收货只记在良品行：到货前还不知道品质 */
export function indexSkuStock(balances: BalanceRow[], inbounds: InboundOrder[], warehouseCode: string) {
  const map = new Map<string, SkuStockInsight>()
  const containers = new Map<string, Set<string>>()
  const ensure = (key: string) => {
    let row = map.get(key)
    if (!row) map.set(key, (row = emptyInsight()))
    return row
  }
  balances.forEach(({ record: r, usage }) => {
    if (r.onHandQty <= 0) return
    const key = keyOf(r.customerId, r.skuCode, r.qualityType)
    const row = ensure(key)
    if (usage === 'RECEIVING_STAGING') row.receivingStaging += r.onHandQty
    if (usage === 'OUTBOUND_STAGING') row.shippingStaging += r.onHandQty
    if (r.containerId) {
      row.inContainers += r.onHandQty
      containers.set(key, (containers.get(key) ?? new Set()).add(r.containerId))
    } else row.loose += r.onHandQty
    if (!row.oldestInboundAt || r.firstInboundAt < row.oldestInboundAt) row.oldestInboundAt = r.firstInboundAt
  })
  inbounds.forEach((o) => {
    if (o.warehouseCode !== warehouseCode) return
    const { arrived, lines } = openInboundQty(o)
    lines.forEach((l) => {
      const row = ensure(keyOf(o.customerId, l.skuCode, 'GOOD'))
      if (arrived) row.toReceive += l.qty
      else row.inTransit += l.qty
    })
  })
  containers.forEach((set, key) => (ensure(key).containers = set.size))
  return {
    of: (r: Pick<SkuStockRow, 'customerId' | 'skuCode' | 'qualityType'>) =>
      map.get(keyOf(r.customerId, r.skuCode, r.qualityType)) ?? emptyInsight(),
    /** 仓里一件没有、但已经在来的路上的商品；不补出来就查不到在途 */
    incomingOnly: (rows: SkuStockRow[]): SkuStockRow[] => {
      const known = new Set(rows.map((r) => keyOf(r.customerId, r.skuCode, r.qualityType)))
      return [...map]
        .filter(([key, v]) => !known.has(key) && v.inTransit + v.toReceive > 0)
        .map(([key]) => {
          const [customerId, skuCode] = key.split('|')
          return {
            id: `${warehouseCode}::${customerId}::${skuCode}::GOOD`,
            warehouseCode,
            customerId,
            skuCode,
            qualityType: 'GOOD' as const,
            good: 0,
            defective: 0,
            orderReserved: 0,
            actual: 0,
            preoccupied: 0,
            available: 0,
          }
        })
    },
  }
}

/** 库龄：从首次入库到现在满了几天 */
export const stockAgeDays = (firstInboundAt: string | undefined, now: number) =>
  firstInboundAt ? Math.max(0, Math.floor((now - Date.parse(firstInboundAt)) / 86_400_000)) : undefined
