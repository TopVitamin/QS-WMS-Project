/** 二次分拣（播种墙）的一条待分拣行：一个实拣归属对应一个格口里的一种商品 */
export interface SortLine {
  assignmentId: string
  orderNo: string
  slot: number
  skuCode: string
  qty: number
  sorted: number
}

/**
 * 扫商品后按波次格口顺序找第一个还没分满的原单行。
 * 同一 SKU 分属多张订单时，先扫到的先分配给靠前格口；已分满的行不再参与。
 */
export function findSortTarget(lines: SortLine[], skuCode: string): SortLine | undefined {
  return lines.find((line) => line.skuCode === skuCode && line.sorted < line.qty)
}

/** 本次分拣已放入的件数；草稿里的旧数量不能超过当前实拣归属数量 */
export function sortProgress(lines: SortLine[]) {
  const sorted = lines.reduce((n, line) => n + Math.min(line.sorted, line.qty), 0)
  const total = lines.reduce((n, line) => n + line.qty, 0)
  return { sorted, total, pending: total - sorted }
}
