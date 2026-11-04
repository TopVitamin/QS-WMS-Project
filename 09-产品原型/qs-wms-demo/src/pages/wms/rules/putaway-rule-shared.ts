import type { TFunction } from 'i18next'
import type {
  PutawayAlgorithm,
  PutawayFilterContainerType,
  PutawayFilterDocType,
  PutawayFilterFormFactor,
  PutawayFilterQuality,
  PutawayRuleLine,
} from '@/types/putaway-rule'

export const PUTAWAY_DOC_TYPES: Exclude<PutawayFilterDocType, 'ALL'>[] = [
  'NORMAL_INBOUND',
  'TRANSFER_INBOUND',
  'RETURN_INBOUND',
]

export const PUTAWAY_QUALITIES: Exclude<PutawayFilterQuality, 'ALL'>[] = ['GOOD', 'DEFECTIVE']

export const PUTAWAY_PRODUCT_FORMS: Exclude<PutawayFilterFormFactor, 'ALL'>[] = ['SMALL', 'LARGE', 'IRREGULAR']

export const PUTAWAY_CONTAINER_TYPES: Exclude<PutawayFilterContainerType, 'ALL'>[] = ['PALLET', 'CARTON', 'NONE']

export const PUTAWAY_METHODS: PutawayAlgorithm[] = [
  'RECOMMEND_ZONE_FIT',
  'RECOMMEND_ZONE_EMPTY',
  'FIXED_LOCATION',
  'LAST_PUTAWAY_LOCATION',
  'SAME_SKU_CONCENTRATE_OCCUPIED',
  'SAME_SKU_CONCENTRATE_ADJACENT_EMPTY',
]

export const methodLabel = (t: TFunction, method: PutawayAlgorithm): string => t(`putawayRule.method.${method}`)

export const methodShortLabel = (t: TFunction, method: PutawayAlgorithm): string =>
  t(`putawayRule.methodShort.${method}`)

export function filterSummary(t: TFunction, line: PutawayRuleLine): string {
  return [
    t(`putawayRule.docType.${line.filterDocType}`),
    t(`putawayRule.quality.${line.filterQuality}`),
    t(`putawayRule.productForm.${line.filterProductForm}`),
    t(`putawayRule.containerType.${line.filterContainerType}`),
  ].join(' / ')
}

export function enabledLineCount(rule: { lines: PutawayRuleLine[] }): number {
  return rule.lines.filter((line) => line.status === 'ENABLED').length
}

export function nextLineId(lines: PutawayRuleLine[]): string {
  const used = new Set(lines.map((line) => line.lineId.toUpperCase()))
  for (let index = 1; index < 99; index++) {
    const candidate = `R${String(index).padStart(2, '0')}`
    if (!used.has(candidate)) return candidate
  }
  return 'R98'
}

export function nextPriority(lines: PutawayRuleLine[]): number {
  const max = lines
    .map((line) => line.priority)
    .filter((priority) => priority !== 999)
    .reduce((current, priority) => Math.max(current, priority), 0)
  return Math.min(998, max + 10)
}

/** 兜底行：R99 / 999 / 全部不限 / 空库位 */
export function fallbackLine(existing: PutawayRuleLine[]): PutawayRuleLine {
  const usedLineIds = new Set(existing.map((line) => line.lineId.toUpperCase()))
  const lineId = !usedLineIds.has('R99') ? 'R99' : !usedLineIds.has('R98') ? 'R98' : nextLineId(existing)
  return {
    lineId,
    priority: 999,
    status: 'ENABLED',
    filterDocType: 'ALL',
    filterQuality: 'ALL',
    filterProductForm: 'ALL',
    filterContainerType: 'ALL',
    method: 'RECOMMEND_ZONE_EMPTY',
    remark: undefined,
  }
}

export function copyLine(line: PutawayRuleLine, existing: PutawayRuleLine[]): PutawayRuleLine {
  return {
    ...line,
    lineId: nextLineId(existing),
    priority: nextPriority(existing),
  }
}
