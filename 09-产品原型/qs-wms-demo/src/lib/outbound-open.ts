import type { OutboundOrder, OutboundPickTask } from '@/types/outbound'

/** 还占着仓库作业的出库单：未出库、未取消 */
export const isOpenOrder = (o: Pick<OutboundOrder, 'status'>) => o.status !== 'SHIPPED' && o.status !== 'CANCELLED'

/**
 * 等人处理缺量的出库单：预占不足，或任务都结束了还没拣够（短拣，待补货后重新分配）。
 * 任务里仍有未完成的，说明现场还在拣，不算。
 */
export function isShortOrder(order: OutboundOrder, tasks: OutboundPickTask[]): boolean {
  if (!isOpenOrder(order)) return false
  if (order.type !== 'OTHER' && order.items.some((i) => i.reservedQty < i.demandQty)) return true
  if (order.status !== 'PENDING_PICK') return false
  return !tasks.some(
    (t) =>
      (t.status === 'PENDING_PICK' || t.status === 'PICKING') &&
      (t.orderNo === order.no || t.lines.some((l) => l.shares.some((s) => s.orderNo === order.no))),
  )
}
