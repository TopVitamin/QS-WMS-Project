import { nowDate } from '@/lib/clock'
import { comparePickLocation } from './outbound-pick-route'
import { expiryLevel, warehouseLocalDate, type ExpiryLevel } from './inventory-derive'
import type { InventoryRecord, LocationMaster, SkuMaster } from '@/types/wms'
import {
  ALLOCATION_LOCATION_TYPES,
  BATCH_STRATEGIES,
  LOCATION_STRATEGIES,
  SPECIFIED_BATCH_POLICIES,
  type AllocationRule,
  type AllocationRuleInput,
  type BatchStrategy,
  type LocationStrategy,
} from '@/types/allocation-rule'

/** 出库分配规则试算：只读当前库存，不写分配、不生成拣货任务。 */

export interface AllocationRuleError {
  errorKey: string
  params?: Record<string, string | number>
}

export const sortAllocationRulesByPriority = <T extends Pick<AllocationRule, 'priority' | 'code'>>(rules: T[]) =>
  [...rules].sort((a, b) => b.priority - a.priority || a.code.localeCompare(b.code))

export function validateAllocationRule(
  rule: AllocationRuleInput,
  existing: Pick<AllocationRule, 'code' | 'warehouseCode' | 'priority' | 'name'>[],
  excludeCode?: string,
): AllocationRuleError | undefined {
  const others = existing.filter((candidate) => candidate.code !== excludeCode)
  if (!rule.code.trim()) return { errorKey: 'allocationRule.errors.codeRequired' }
  if (!/^[A-Z0-9-]+$/.test(rule.code)) return { errorKey: 'allocationRule.errors.codeFormat' }
  if (!excludeCode && others.some((candidate) => candidate.code === rule.code)) {
    return { errorKey: 'allocationRule.errors.codeDuplicate', params: { code: rule.code } }
  }
  if (!rule.name.trim()) return { errorKey: 'allocationRule.errors.nameRequired' }
  if (!Number.isInteger(rule.priority) || rule.priority < 1 || rule.priority > 999) {
    return { errorKey: 'allocationRule.errors.priorityRange' }
  }
  const samePriority = others.find(
    (candidate) => candidate.warehouseCode === rule.warehouseCode && candidate.priority === rule.priority,
  )
  if (samePriority) {
    return {
      errorKey: 'allocationRule.errors.priorityDuplicate',
      params: { priority: rule.priority, name: samePriority.name },
    }
  }
  if (rule.customerIds !== undefined && rule.customerIds.length === 0) {
    return { errorKey: 'allocationRule.errors.ownerEmpty' }
  }
  if (!BATCH_STRATEGIES.includes(rule.batch.defaultStrategy)) {
    return { errorKey: 'allocationRule.errors.batchStrategy' }
  }
  if (!SPECIFIED_BATCH_POLICIES.includes(rule.batch.specifiedPolicy)) {
    return { errorKey: 'allocationRule.errors.specifiedPolicy' }
  }
  if (!rule.location.allowedTypes.length) {
    return { errorKey: 'allocationRule.errors.locationTypeEmpty' }
  }
  if (rule.location.allowedTypes.some((type) => !ALLOCATION_LOCATION_TYPES.includes(type))) {
    return { errorKey: 'allocationRule.errors.locationType' }
  }
  if (rule.location.strategies.length < 1 || rule.location.strategies.length > 2) {
    return { errorKey: 'allocationRule.errors.strategyCount' }
  }
  if (new Set(rule.location.strategies).size !== rule.location.strategies.length) {
    return { errorKey: 'allocationRule.errors.strategyDuplicate' }
  }
  if (rule.location.strategies.some((strategy) => !LOCATION_STRATEGIES.includes(strategy))) {
    return { errorKey: 'allocationRule.errors.locationStrategy' }
  }
  return undefined
}

export type SimulationPackageForm = 'PIECE' | 'PALLET'

export interface AllocationSimulationInput {
  warehouseCode: string
  customerId: string
  skuCode: string
  qty: number
  packageForm: SimulationPackageForm
  /** 上游指定批次；为空表示不指定 */
  specifiedBatchNo?: string
}

export interface AllocationSimulationContext {
  inventory: InventoryRecord[]
  locationMasters: LocationMaster[]
  skuMaster?: Pick<SkuMaster, 'expiryEnabled' | 'nearExpiryDays' | 'expiredDays'>
  /** SKU 级待核对/盘点冻结：整行不参与分配 */
  blocked?: boolean
  /** 仓库当地日期，用于效期等级 */
  today: string
}

export type AllocationFilterReason =
  | 'QUALITY'
  | 'NO_STOCK'
  | 'LOCATION_DISABLED'
  | 'LOCATION_TYPE'
  | 'PACKAGE_MISMATCH'
  | 'EXPIRED'
  | 'NEAR_EXPIRY'
  | 'BATCH_MISMATCH'
  | 'BLOCKED'

export type AllocationRowStatus = 'SELECTED' | 'ELIGIBLE' | 'FILTERED'

export interface AllocationCandidateRow {
  id: string
  locationCode: string
  locationType: 'PICK' | 'STORAGE' | 'OTHER'
  batchKey: string
  batchNo?: string
  wmsBatchNo?: string
  expiryDate?: string
  firstInboundAt: string
  availableQty: number
  selectedQty: number
  expiry: ExpiryLevel | undefined
  batchMatch: boolean
  status: AllocationRowStatus
  reason?: AllocationFilterReason
}

export interface AllocationSimulationResult {
  rows: AllocationCandidateRow[]
  selected: AllocationCandidateRow[]
  allocatedQty: number
  gapQty: number
  eligibleQty: number
  /** 按批次策略排出的批次顺序，供页面解释为什么先选这批 */
  batchOrder: string[]
}

const batchKeyOf = (row: InventoryRecord) => row.batchNo?.trim() || row.wmsBatchNo?.trim() || 'NO-BATCH'
const availableOf = (row: InventoryRecord) => Math.max(0, row.onHandQty - (row.allocatedQty ?? 0))
const locationTypeOf = (location?: LocationMaster): AllocationCandidateRow['locationType'] => {
  if (location?.zoneType === 'PICK' || location?.zoneType === 'STORAGE') return location.zoneType
  return 'OTHER'
}

const locationStrategyCompare = (
  a: AllocationCandidateRow,
  b: AllocationCandidateRow,
  strategies: LocationStrategy[],
  remaining: number,
  locationMasters: LocationMaster[],
  warehouseCode: string,
) => {
  for (const strategy of strategies) {
    const diff =
      strategy === 'CLEARANCE_FIRST'
        ? a.availableQty - b.availableQty
        : strategy === 'MIN_LOCATIONS'
          ? b.availableQty - a.availableQty
          : Math.abs(a.availableQty - remaining) - Math.abs(b.availableQty - remaining) ||
            b.availableQty - a.availableQty
    if (diff !== 0) return diff
  }
  return comparePickLocation(a.locationCode, b.locationCode, locationMasters, warehouseCode) || a.id.localeCompare(b.id)
}

const batchCompare = (strategy: BatchStrategy, a: AllocationCandidateRow[], b: AllocationCandidateRow[]) => {
  if (strategy === 'FEFO') {
    const expiryA = a.reduce(
      (min, row) => (!min || (row.expiryDate ?? '9999-12-31') < min ? (row.expiryDate ?? '9999-12-31') : min),
      '',
    )
    const expiryB = b.reduce(
      (min, row) => (!min || (row.expiryDate ?? '9999-12-31') < min ? (row.expiryDate ?? '9999-12-31') : min),
      '',
    )
    return expiryA.localeCompare(expiryB) || a[0].batchKey.localeCompare(b[0].batchKey)
  }
  const firstA = a.reduce((min, row) => (row.firstInboundAt < min ? row.firstInboundAt : min), a[0].firstInboundAt)
  const firstB = b.reduce((min, row) => (row.firstInboundAt < min ? row.firstInboundAt : min), b[0].firstInboundAt)
  return strategy === 'FIFO'
    ? firstA.localeCompare(firstB) || a[0].batchKey.localeCompare(b[0].batchKey)
    : firstB.localeCompare(firstA) || a[0].batchKey.localeCompare(b[0].batchKey)
}

/**
 * 按一条规则试算分配结果。
 * 批次先按指定批次/周转方式排序，再在批次内按库位策略排序；最后固定按拣货动线兜底。
 */
export function simulateAllocation(
  rule: AllocationRule,
  input: AllocationSimulationInput,
  context: AllocationSimulationContext,
): AllocationSimulationResult {
  const specified = input.specifiedBatchNo?.trim()
  const candidates = context.inventory
    .filter(
      (row) =>
        row.warehouseCode === input.warehouseCode &&
        row.customerId === input.customerId &&
        row.skuCode === input.skuCode,
    )
    .map<AllocationCandidateRow>((row) => {
      const location = context.locationMasters.find(
        (candidate) => candidate.warehouseCode === input.warehouseCode && candidate.code === row.locationCode,
      )
      const locationType = locationTypeOf(location)
      const expiry = expiryLevel(row.expiryDate, context.skuMaster, context.today)
      const batchKey = batchKeyOf(row)
      const batchMatch = !specified || batchKey === specified
      let reason: AllocationFilterReason | undefined
      if (row.qualityType !== 'GOOD') reason = 'QUALITY'
      else if (context.blocked) reason = 'BLOCKED'
      else if (batchMatch && availableOf(row) <= 0) reason = 'NO_STOCK'
      else if (!location || location.status !== 'ENABLED') reason = 'LOCATION_DISABLED'
      else if (!rule.location.allowedTypes.includes(locationType as 'PICK' | 'STORAGE')) reason = 'LOCATION_TYPE'
      else if (
        rule.location.packageMatch &&
        ((input.packageForm === 'PIECE' && locationType !== 'PICK') ||
          (input.packageForm === 'PALLET' && locationType !== 'STORAGE'))
      )
        reason = 'PACKAGE_MISMATCH'
      else if (expiry === 'EXPIRED') reason = 'EXPIRED'
      else if (!rule.batch.allowNearExpiry && expiry === 'NEAR') reason = 'NEAR_EXPIRY'
      else if (specified && rule.batch.specifiedPolicy === 'STRICT' && !batchMatch) reason = 'BATCH_MISMATCH'
      return {
        id: row.id,
        locationCode: row.locationCode,
        locationType,
        batchKey,
        batchNo: row.batchNo,
        wmsBatchNo: row.wmsBatchNo,
        expiryDate: row.expiryDate,
        firstInboundAt: row.firstInboundAt,
        availableQty: availableOf(row),
        selectedQty: 0,
        expiry,
        batchMatch,
        status: reason ? 'FILTERED' : 'ELIGIBLE',
        reason,
      }
    })

  const eligible = candidates.filter((row) => row.status !== 'FILTERED')
  const groups = new Map<string, AllocationCandidateRow[]>()
  eligible.forEach((row) => groups.set(row.batchKey, [...(groups.get(row.batchKey) ?? []), row]))

  const orderedGroups = [...groups.values()].sort((a, b) => {
    if (specified) {
      const aMatch = a[0].batchMatch ? 0 : 1
      const bMatch = b[0].batchMatch ? 0 : 1
      if (aMatch !== bMatch) return aMatch - bMatch
    }
    return batchCompare(rule.batch.defaultStrategy, a, b)
  })

  let remaining = Math.max(0, input.qty)
  const batchOrder: string[] = []
  const selected: AllocationCandidateRow[] = []
  for (const group of orderedGroups) {
    if (remaining <= 0) break
    batchOrder.push(group[0].batchKey)
    const locations = [...group].sort((a, b) =>
      locationStrategyCompare(a, b, rule.location.strategies, remaining, context.locationMasters, input.warehouseCode),
    )
    for (const row of locations) {
      if (remaining <= 0) break
      const qty = Math.min(remaining, row.availableQty)
      if (qty <= 0) continue
      row.selectedQty = qty
      row.status = 'SELECTED'
      selected.push(row)
      remaining -= qty
    }
  }

  const rows = candidates.sort((a, b) => {
    const rank = (row: AllocationCandidateRow) => (row.status === 'SELECTED' ? 0 : row.status === 'ELIGIBLE' ? 1 : 2)
    return rank(a) - rank(b) || a.batchKey.localeCompare(b.batchKey) || a.locationCode.localeCompare(b.locationCode)
  })
  const allocatedQty = rows.reduce((sum, row) => sum + row.selectedQty, 0)
  return {
    rows,
    selected,
    allocatedQty,
    gapQty: Math.max(0, input.qty - allocatedQty),
    eligibleQty: eligible.reduce((sum, row) => sum + row.availableQty, 0),
    batchOrder,
  }
}

/** 演示页默认日期：取浏览器所在时区的当天；真实接入时改传入仓库当地日期 */
export const simulationToday = (timezone?: string) => warehouseLocalDate(timezone ?? 'UTC', nowDate())
