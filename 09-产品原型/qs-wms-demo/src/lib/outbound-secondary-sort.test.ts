import { describe, expect, it } from 'vitest'
import { findSortTarget, sortProgress, type SortLine } from './outbound-secondary-sort'

const lines: SortLine[] = [
  { assignmentId: 'a1', orderNo: 'OB-1', slot: 1, skuCode: 'A', qty: 1, sorted: 0 },
  { assignmentId: 'a2', orderNo: 'OB-2', slot: 2, skuCode: 'A', qty: 2, sorted: 0 },
  { assignmentId: 'a3', orderNo: 'OB-3', slot: 3, skuCode: 'B', qty: 1, sorted: 0 },
]

describe('二次分拣格口分配', () => {
  it('同一 SKU 多张订单时按格口顺序分配', () => {
    expect(findSortTarget(lines, 'A')?.orderNo).toBe('OB-1')
    expect(findSortTarget([{ ...lines[0], sorted: 1 }, ...lines.slice(1)], 'A')?.orderNo).toBe('OB-2')
  })

  it('分满的行不再参与，未命中的商品返回空', () => {
    expect(
      findSortTarget(
        lines.map((line) => ({ ...line, sorted: line.qty })),
        'A',
      ),
    ).toBeUndefined()
    expect(findSortTarget(lines, 'X')).toBeUndefined()
  })

  it('进度按当前实拣数量截断，不接受旧草稿的超量', () => {
    const progress = sortProgress([{ ...lines[0], sorted: 2 }, ...lines.slice(1)])
    expect(progress).toEqual({ sorted: 1, total: 4, pending: 3 })
  })
})
