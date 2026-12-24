import { nextDocNo } from '@/lib/doc-no'
import type { SeedData } from './seed'

/** 已用过的 WMS批次号：入库收货、退货收货、盘盈新增与期初库存共用一套序号，新号不能和其中任何一个重复 */
export function usedWmsBatchNos(state: Pick<SeedData, 'receiptRecords' | 'returnReceipts' | 'inventory'>): string[] {
  return [
    ...(state.receiptRecords ?? []).flatMap((r) => r.lines),
    ...(state.returnReceipts ?? []).flatMap((r) => r.lines),
    ...state.inventory,
  ]
    .map((line) => line.wmsBatchNo)
    .filter((no): no is string => Boolean(no))
}

interface BatchLine {
  skuCode: string
  wmsBatchNo?: string
  batchNo?: string
  expiryDate?: string
}

/**
 * 给没有 WMS批次号的库存补号：直接写入的演示期初库存，以及补齐规则之前的退货收货和盘盈新增。
 * 同仓同货主同商品、产品批号和效期也相同的补同一个号，库存、流水、单据一起补，数量不变。
 */
export function fillMissingWmsBatchNos<T extends SeedData>(state: T): T {
  const used = usedWmsBatchNos(state)
  const assigned = new Map<string, string>()
  const keyOf = (warehouseCode: string, customerId: string, line: BatchLine) =>
    [warehouseCode, customerId, line.skuCode, line.batchNo ?? '', line.expiryDate ?? ''].join('|')
  const assign = (warehouseCode: string, customerId: string, line: BatchLine, at: string) => {
    const key = keyOf(warehouseCode, customerId, line)
    if (line.wmsBatchNo || !at || assigned.has(key)) return
    const no = nextDocNo('WB', used, at)
    used.push(no)
    assigned.set(key, no)
  }
  state.inventory.forEach((r) => assign(r.warehouseCode, r.customerId, r, r.firstInboundAt))
  state.returnReceipts.forEach((r) => r.lines.forEach((l) => assign(r.warehouseCode, r.customerId, l, r.receivedAt)))
  if (!assigned.size) return state

  const fill = <L extends BatchLine>(warehouseCode: string, customerId: string, line: L): L => {
    const no = line.wmsBatchNo ? undefined : assigned.get(keyOf(warehouseCode, customerId, line))
    return no ? { ...line, wmsBatchNo: no } : line
  }
  return {
    ...state,
    inventory: state.inventory.map((r) => fill(r.warehouseCode, r.customerId, r)),
    inventoryLogs: state.inventoryLogs.map((l) => (l.level === 'SKU' ? l : fill(l.warehouseCode, l.customerId, l))),
    returnReceipts: state.returnReceipts.map((r) => ({
      ...r,
      lines: r.lines.map((l) => fill(r.warehouseCode, r.customerId, l)),
    })),
    putawayOrders: state.putawayOrders.map((p) => ({
      ...p,
      planLines: p.planLines.map((l) => fill(p.warehouseCode, p.customerId, l)),
    })),
    stockMoves: state.stockMoves.map((m) => ({
      ...m,
      lines: m.lines.map((l) => fill(m.warehouseCode, m.customerId, l)),
    })),
    inventoryCounts: state.inventoryCounts.map((c) => ({
      ...c,
      lines: c.lines.map((l) => fill(c.warehouseCode, l.customerId, l)),
    })),
  }
}

/** v52→v53：旧数据里盘盈新增的库存没有 WMS批次号，补号 */
export function migrateMissingWmsBatchNos(persisted: unknown): unknown {
  if (!persisted || typeof persisted !== 'object') return persisted
  return fillMissingWmsBatchNos(persisted as SeedData)
}
