import { compareLocation } from '@/lib/outbound-pick-route'
import { countingStocktake } from '@/lib/stocktake-freeze'
import type {
  ContainerMaster,
  InventoryRecord,
  Location,
  LocationMaster,
  ProductFormFactor,
  QualityType,
  SkuMaster,
  ZoneMaster,
  ZoneType,
} from '@/types/wms'
import type { InboundOrder, PutawayOrder } from '@/types/inbound'
import type {
  PutawayAlgorithm,
  PutawayDocType,
  PutawayFilterContainerType,
  PutawayLineRecommendation,
  PutawayRecommendationRequest,
  PutawayRule,
  PutawayRuleConflict,
  PutawayRuleLine,
  PutawayRuleLineTrace,
  PutawayRuleMatchType,
  PutawayRuleValidationError,
  PutawaySimulationInput,
  PutawaySimulationResult,
  PutawayTraceCandidate,
  PutawayTraceReasonCode,
  PutawayVirtualOccupancy,
} from '@/types/putaway-rule'

export interface PutawayRuleEngineContext {
  putawayRules: PutawayRule[]
  locations: Location[]
  locationMasters?: LocationMaster[]
  zoneMasters?: ZoneMaster[]
  inventory: InventoryRecord[]
  putawayOrders?: PutawayOrder[]
  containers?: ContainerMaster[]
  skuMasters?: SkuMaster[]
  inbounds?: InboundOrder[]
  inventoryCounts?: import('@/types/inventory').InventoryCount[]
}

interface LocationView {
  code: string
  zoneCode: string
  zoneName?: string
  locationType: Location['type']
  enabled: boolean
  productForms: ProductFormFactor[]
  sequence?: number
  occupyingCustomerId?: string
  allowMixedSku?: boolean
  allowMixedLot?: boolean
  allowMixedQuality?: boolean
  batteryAllowed: boolean
}

interface Occupancy {
  locationCode: string
  customerId: string
  skuCode: string
  qualityType: QualityType
  batchNo?: string
}

const QUALITY_TYPES: Record<QualityType, Array<Location['type']>> = {
  GOOD: ['STORAGE', 'PICK'],
  DEFECTIVE: ['DEFECT'],
}

const LOCATION_TYPES_BY_ZONE: Record<ZoneType, Location['type']> = {
  STORAGE: 'STORAGE',
  PICK: 'PICK',
  STAGING: 'STAGING',
  DEFECT_ISOLATION: 'DEFECT',
  EXCEPTION: 'EXCEPTION',
}

/** 上架单来源映射为规则行可筛选的单据类型 */
export function putawayDocTypeOfOrder(
  order: Pick<PutawayOrder, 'sourceType' | 'sourceNo'>,
  inbounds: InboundOrder[] = [],
): PutawayDocType {
  if (order.sourceType === 'RETURN') return 'RETURN_INBOUND'
  const inbound = inbounds.find((candidate) => candidate.inboundNo === order.sourceNo)
  return inbound?.bizType === 'TRANSFER' ? 'TRANSFER_INBOUND' : 'NORMAL_INBOUND'
}

/** 上架单容器映射为规则行可筛选的容器类型；袋、笼车、包裹归入箱 */
export function putawayContainerTypeOf(
  order: Pick<PutawayOrder, 'warehouseCode' | 'containerNo' | 'containerId'>,
  containers: ContainerMaster[] = [],
): Exclude<PutawayFilterContainerType, 'ALL'> {
  if (!order.containerNo) return 'NONE'
  const container = containers.find(
    (candidate) => candidate.warehouseCode === order.warehouseCode && candidate.containerNo === order.containerNo,
  )
  return container?.containerType === 'PALLET' ? 'PALLET' : 'CARTON'
}

/** 切换寻址方式时按 R08 联动清理推荐库区与固定库位 */
export function linkPutawayMethod(
  method: PutawayAlgorithm,
  previous: PutawayRuleLine,
): Pick<PutawayRuleLine, 'targetZoneCode' | 'fixedLocationCode'> {
  let targetZoneCode = previous.targetZoneCode
  let fixedLocationCode = previous.fixedLocationCode

  if (method === 'RECOMMEND_ZONE_FIT') {
    fixedLocationCode = undefined
  } else if (method === 'RECOMMEND_ZONE_EMPTY') {
    fixedLocationCode = undefined
  } else if (method === 'FIXED_LOCATION') {
    // 推荐库区保留为固定库位的过滤条件，固定库位必填
  } else if (method === 'SAME_SKU_CONCENTRATE_OCCUPIED') {
    fixedLocationCode = undefined
  } else if (method === 'SAME_SKU_CONCENTRATE_ADJACENT_EMPTY' || method === 'LAST_PUTAWAY_LOCATION') {
    targetZoneCode = undefined
    fixedLocationCode = undefined
  }
  return { targetZoneCode, fixedLocationCode }
}

/** 同仓货主/仓库默认规则生效唯一性（R03） */
export function findPutawayRuleConflict(
  rule: Pick<PutawayRule, 'code' | 'warehouseCode' | 'customerIds' | 'status'>,
  rules: PutawayRule[],
): PutawayRuleConflict | undefined {
  if (rule.status !== 'ENABLED') return undefined
  const siblings = rules
    .filter(
      (other) => other.code !== rule.code && other.warehouseCode === rule.warehouseCode && other.status === 'ENABLED',
    )
    .sort((a, b) => a.code.localeCompare(b.code))
  if (rule.customerIds.length === 0) {
    const conflict = siblings.find((other) => other.customerIds.length === 0)
    return conflict ? { code: conflict.code, name: conflict.name, warehouseCode: conflict.warehouseCode } : undefined
  }
  for (const other of siblings) {
    const shared = other.customerIds.find((customerId) => rule.customerIds.includes(customerId))
    if (shared) {
      return {
        code: other.code,
        name: other.name,
        warehouseCode: other.warehouseCode,
        customerId: shared,
      }
    }
  }
  return undefined
}

/** 保存前完整校验：编码、明细行、寻址方式联动与 R03 冲突 */
export function validatePutawayRule(
  rule: PutawayRule,
  allRules: PutawayRule[],
  options: {
    excludeCode?: string
    customerName?: (id: string) => string
    warehouseName?: (code: string) => string
  } = {},
): PutawayRuleValidationError[] {
  const errors: PutawayRuleValidationError[] = []
  const code = rule.code.trim().toUpperCase()
  const exclude = options.excludeCode?.toUpperCase()
  if (!code) errors.push({ key: 'putawayRule.errors.codeRequired' })
  else if (!/^[A-Z0-9-]{2,64}$/.test(code)) errors.push({ key: 'putawayRule.errors.codeFormat' })
  else if (allRules.some((other) => other.code.toUpperCase() === code && other.code.toUpperCase() !== exclude)) {
    errors.push({ key: 'putawayRule.errors.codeDuplicate', params: { code } })
  }
  if (!rule.name.trim()) errors.push({ key: 'putawayRule.errors.nameRequired' })
  if (rule.name.trim().length > 80) errors.push({ key: 'putawayRule.errors.nameTooLong' })
  if ((rule.description ?? '').length > 500) errors.push({ key: 'putawayRule.errors.descriptionTooLong' })
  if (!rule.warehouseCode) errors.push({ key: 'putawayRule.errors.warehouseRequired' })
  if (rule.lines.length === 0) errors.push({ key: 'putawayRule.errors.linesRequired' })
  if (rule.lines.length > 20) errors.push({ key: 'putawayRule.errors.linesTooMany' })
  if (rule.lines.length > 0 && !rule.lines.some((line) => line.status === 'ENABLED')) {
    errors.push({ key: 'putawayRule.errors.enabledLineRequired' })
  }

  const lineIds = new Set<string>()
  const priorities = new Set<number>()
  rule.lines.forEach((line) => {
    const lineId = line.lineId.trim().toUpperCase()
    if (!lineId) errors.push({ key: 'putawayRule.errors.lineIdRequired', lineId: line.lineId })
    else if (lineIds.has(lineId)) {
      errors.push({ key: 'putawayRule.errors.lineIdDuplicate', params: { lineId }, lineId })
    }
    lineIds.add(lineId)
    if (!Number.isInteger(line.priority) || line.priority <= 0 || line.priority > 9999) {
      errors.push({ key: 'putawayRule.errors.priorityInvalid', lineId })
    } else if (priorities.has(line.priority)) {
      errors.push({
        key: 'putawayRule.errors.priorityDuplicate',
        params: { priority: line.priority },
        lineId,
      })
    }
    priorities.add(line.priority)

    if (line.method === 'RECOMMEND_ZONE_FIT' && !line.targetZoneCode) {
      errors.push({ key: 'putawayRule.errors.zoneRequired', lineId })
    }
    if (line.method === 'FIXED_LOCATION' && !line.fixedLocationCode) {
      errors.push({ key: 'putawayRule.errors.fixedLocationRequired', lineId })
    }
    if ((line.remark ?? '').length > 120) {
      errors.push({ key: 'putawayRule.errors.remarkTooLong', lineId })
    }
  })

  const conflict = findPutawayRuleConflict(rule, allRules)
  if (conflict) {
    const warehouse = options.warehouseName?.(conflict.warehouseCode) ?? conflict.warehouseCode
    if (conflict.customerId) {
      const customer = options.customerName?.(conflict.customerId) ?? conflict.customerId
      errors.push({
        key: 'putawayRule.errors.conflictCustomer',
        params: { customer, warehouse, code: conflict.code },
      })
    } else {
      errors.push({ key: 'putawayRule.errors.conflictDefault', params: { warehouse, code: conflict.code } })
    }
  }
  return errors
}

export function resolvePutawayRule(
  input: Pick<PutawaySimulationInput, 'warehouseCode' | 'customerId'>,
  rules: PutawayRule[],
): { rule?: PutawayRule; matchType: PutawayRuleMatchType } {
  const enabled = rules.filter((rule) => rule.status === 'ENABLED' && rule.warehouseCode === input.warehouseCode)
  const customerRule = enabled
    .filter((rule) => rule.customerIds.includes(input.customerId))
    .sort((a, b) => a.code.localeCompare(b.code))[0]
  if (customerRule) return { rule: customerRule, matchType: 'CUSTOMER' }
  const defaultRule = enabled
    .filter((rule) => rule.customerIds.length === 0)
    .sort((a, b) => a.code.localeCompare(b.code))[0]
  if (defaultRule) return { rule: defaultRule, matchType: 'WAREHOUSE_DEFAULT' }
  return { matchType: 'NONE' }
}

function buildLocationViews(ctx: PutawayRuleEngineContext, warehouseCode: string): LocationView[] {
  const byCode = new Map<string, LocationView>()
  const push = (view: LocationView) => {
    if (!byCode.has(view.code)) byCode.set(view.code, view)
  }
  const zones = (ctx.zoneMasters ?? []).filter((zone) => zone.warehouseCode === warehouseCode)

  ctx.locations
    .filter((location) => location.warehouseCode === warehouseCode)
    .forEach((location) => {
      const master = ctx.locationMasters?.find(
        (candidate) => candidate.warehouseCode === warehouseCode && candidate.code === location.code,
      )
      const zoneCode = master?.zoneCode ?? location.zone
      const zone = zones.find((candidate) => candidate.code === zoneCode)
      const enabled =
        location.status !== 'DISABLED' && master?.status !== 'DISABLED' && (!zone || zone.status === 'ENABLED')
      push({
        code: location.code,
        zoneCode,
        zoneName: zone?.name,
        locationType: location.type,
        enabled,
        productForms: master?.productForms ?? [],
        sequence: master?.putawaySequence,
        occupyingCustomerId: master?.occupyingCustomerId,
        allowMixedSku: zone?.allowMixedSku,
        allowMixedLot: master?.allowMixedLot ?? zone?.allowMixedLot,
        allowMixedQuality: zone?.allowMixedQuality,
        batteryAllowed: zone?.batteryAllowed ?? false,
      })
    })

  // 库位资料里有、作业库位投影里尚未出现的货位也参与寻址
  ;(ctx.locationMasters ?? [])
    .filter((master) => master.warehouseCode === warehouseCode && !byCode.has(master.code))
    .forEach((master) => {
      const zone = zones.find((candidate) => candidate.code === master.zoneCode)
      push({
        code: master.code,
        zoneCode: master.zoneCode,
        zoneName: zone?.name,
        locationType: LOCATION_TYPES_BY_ZONE[master.zoneType],
        enabled: master.status !== 'DISABLED' && (!zone || zone.status === 'ENABLED'),
        productForms: master.productForms,
        sequence: master.putawaySequence,
        occupyingCustomerId: master.occupyingCustomerId,
        allowMixedSku: zone?.allowMixedSku,
        allowMixedLot: master.allowMixedLot ?? zone?.allowMixedLot,
        allowMixedQuality: zone?.allowMixedQuality,
        batteryAllowed: zone?.batteryAllowed ?? false,
      })
    })

  return [...byCode.values()]
}

function buildOccupancy(
  ctx: PutawayRuleEngineContext,
  warehouseCode: string,
  virtualOccupancy: PutawayVirtualOccupancy[] = [],
): Occupancy[] {
  const inventory: Occupancy[] = ctx.inventory
    .filter((row) => row.warehouseCode === warehouseCode && row.onHandQty > 0)
    .map((row) => ({
      locationCode: row.locationCode,
      customerId: row.customerId,
      skuCode: row.skuCode,
      qualityType: row.qualityType,
      batchNo: row.batchNo,
    }))
  const openActual: Occupancy[] = (ctx.putawayOrders ?? [])
    .filter((order) => order.warehouseCode === warehouseCode && order.status !== 'COMPLETED')
    .flatMap((order) =>
      order.actualLines
        .filter((line) => !line.submitted)
        .map((line) => ({
          locationCode: line.locationCode,
          customerId: order.customerId,
          skuCode: line.skuCode,
          qualityType: order.qualityType,
          batchNo: order.planLines.find((plan) => plan.lineNo === line.planLineNo)?.batchNo,
        })),
    )
  /**
   * 未开始落位的应上架行也把推荐位视为计划占用：同一 SKU 不同批次分批收货时，
   * 第二个批次不会再次推荐到第一个批次刚占用的库位。只影响推荐，不改变提交校验。
   */
  const openPlanned: Occupancy[] = (ctx.putawayOrders ?? [])
    .filter((order) => order.warehouseCode === warehouseCode && order.status !== 'COMPLETED')
    .flatMap((order) =>
      order.planLines
        .filter(
          (line) =>
            line.suggestedLocationCode &&
            !order.actualLines.some((actual) => actual.planLineNo === line.lineNo),
        )
        .map((line) => ({
          locationCode: line.suggestedLocationCode!,
          customerId: order.customerId,
          skuCode: line.skuCode,
          qualityType: order.qualityType,
          batchNo: line.batchNo,
        })),
    )
  return [...inventory, ...openActual, ...openPlanned, ...virtualOccupancy]
}

function sortBySequenceThenCode(a: LocationView, b: LocationView): number {
  if (a.sequence != null && b.sequence != null && a.sequence !== b.sequence) return a.sequence - b.sequence
  if (a.sequence != null && b.sequence == null) return -1
  if (a.sequence == null && b.sequence != null) return 1
  return compareLocation(a.code, b.code)
}

function productFormOf(
  input: Pick<PutawaySimulationInput, 'customerId' | 'skuCode'>,
  ctx: PutawayRuleEngineContext,
  fallback?: ProductFormFactor,
): ProductFormFactor | undefined {
  return (
    ctx.skuMasters?.find((master) => master.customerId === input.customerId && master.code === input.skuCode)
      ?.productForm ?? fallback
  )
}

function occupancyAt(occupancy: Occupancy[], code: string): Occupancy[] {
  return occupancy.filter((row) => row.locationCode === code)
}

function checkCandidate(
  view: LocationView,
  input: PutawaySimulationInput,
  productForm: ProductFormFactor | undefined,
  occupancy: Occupancy[],
  ctx: PutawayRuleEngineContext,
): string | undefined {
  if (!view.enabled) return 'locationDisabled'
  if (view.locationType === 'STAGING' || view.locationType === 'EXCEPTION') return 'locationTypeExcluded'
  if (!QUALITY_TYPES[input.qualityType].includes(view.locationType)) return 'qualityMismatch'

  const rows = occupancyAt(occupancy, view.code)
  if (rows.some((row) => row.customerId !== input.customerId)) return 'otherOwner'
  if (view.occupyingCustomerId && view.occupyingCustomerId !== input.customerId) return 'otherOwner'

  const frozen = ctx.inventory.some(
    (row) =>
      row.warehouseCode === input.warehouseCode &&
      row.locationCode === view.code &&
      row.onHandQty > 0 &&
      countingStocktake(ctx.inventoryCounts ?? [], input.warehouseCode, row.customerId, row.skuCode),
  )
  if (frozen) return 'frozen'

  const sameSkuRows = rows.filter(
    (row) =>
      row.customerId === input.customerId && row.skuCode === input.skuCode && row.qualityType === input.qualityType,
  )
  const master = ctx.skuMasters?.find(
    (candidate) => candidate.customerId === input.customerId && candidate.code === input.skuCode,
  )
  // 不良品只进不良隔离区，不受电池专区限制（与 location-policy 一致）
  if (input.qualityType !== 'DEFECTIVE') {
    const isBattery = master?.isBattery === true
    if (isBattery && !view.batteryAllowed) return 'batteryZoneRequired'
    if (!isBattery && view.batteryAllowed) return 'batteryZoneReserved'
  }
  if (view.allowMixedQuality !== true && rows.some((row) => row.qualityType !== input.qualityType)) {
    return 'mixedQuality'
  }
  const allowMixedSku = view.allowMixedSku ?? view.locationType !== 'PICK'
  if (!allowMixedSku && rows.some((row) => row.skuCode !== input.skuCode)) return 'mixedSku'
  const batchManaged = master?.batchEnabled === true
  const allowMixedLot = view.allowMixedLot === true
  if (batchManaged && !allowMixedLot && sameSkuRows.some((row) => (row.batchNo ?? '') !== (input.batchNo ?? ''))) {
    return 'batchMismatch'
  }
  if (view.productForms.length > 0 && (!productForm || !view.productForms.includes(productForm))) {
    return 'productFormMismatch'
  }
  return undefined
}

function locationCodeDistance(a: string, b: string): number {
  const segments = (code: string) => (code.match(/\d+/g) ?? []).map(Number)
  const left = segments(a)
  const right = segments(b)
  if (left.length > 0 && left.length === right.length) {
    return left.reduce((total, value, index) => total + Math.abs(value - right[index]), 0)
  }
  return compareLocation(a, b)
}

function candidatePool(
  line: PutawayRuleLine,
  input: PutawaySimulationInput,
  views: LocationView[],
  occupancy: Occupancy[],
  ctx: PutawayRuleEngineContext,
): { pool: LocationView[]; emptyReason?: PutawayTraceReasonCode } {
  const inZone = (view: LocationView) => !line.targetZoneCode || view.zoneCode === line.targetZoneCode
  const sameSku = (view: LocationView) =>
    occupancyAt(occupancy, view.code).some(
      (row) =>
        row.customerId === input.customerId && row.skuCode === input.skuCode && row.qualityType === input.qualityType,
    )
  const isEmpty = (view: LocationView) => occupancyAt(occupancy, view.code).length === 0
  const usable = views.filter(
    (view) =>
      view.enabled &&
      view.locationType !== 'STAGING' &&
      view.locationType !== 'EXCEPTION' &&
      QUALITY_TYPES[input.qualityType].includes(view.locationType),
  )

  if (line.method === 'FIXED_LOCATION') {
    const fixed = views.find((view) => view.code === line.fixedLocationCode)
    return { pool: fixed ? [fixed] : [] }
  }
  if (line.method === 'RECOMMEND_ZONE_FIT') {
    if (!line.targetZoneCode) return { pool: [] }
    const pool = usable.filter(inZone).sort((a, b) => {
      const rank = (view: LocationView) => (sameSku(view) ? 0 : isEmpty(view) ? 1 : 2)
      return rank(a) - rank(b) || sortBySequenceThenCode(a, b)
    })
    return { pool }
  }
  if (line.method === 'RECOMMEND_ZONE_EMPTY') {
    const pool = usable.filter((view) => inZone(view) && isEmpty(view)).sort(sortBySequenceThenCode)
    return { pool, emptyReason: pool.length === 0 ? 'noEmptyLocation' : undefined }
  }
  if (line.method === 'SAME_SKU_CONCENTRATE_OCCUPIED') {
    const pool = usable.filter((view) => inZone(view) && sameSku(view)).sort(sortBySequenceThenCode)
    return { pool, emptyReason: pool.length === 0 ? 'noSameSku' : undefined }
  }
  if (line.method === 'SAME_SKU_CONCENTRATE_ADJACENT_EMPTY') {
    const base = usable.filter(sameSku)
    if (base.length === 0) return { pool: [], emptyReason: 'noSameSku' }
    const baseZones = new Set(base.map((view) => view.zoneCode))
    const pool = usable
      .filter((view) => baseZones.has(view.zoneCode) && isEmpty(view))
      .sort((a, b) => {
        const distance = (candidate: LocationView) =>
          Math.min(
            ...base.map((anchor) =>
              anchor.sequence != null && candidate.sequence != null
                ? Math.abs(anchor.sequence - candidate.sequence)
                : locationCodeDistance(anchor.code, candidate.code),
            ),
          )
        return distance(a) - distance(b) || sortBySequenceThenCode(a, b)
      })
    return { pool, emptyReason: pool.length === 0 ? 'noAdjacentEmpty' : undefined }
  }
  if (line.method === 'LAST_PUTAWAY_LOCATION') {
    const lastActual = (ctx.putawayOrders ?? [])
      .filter(
        (order) =>
          order.status === 'COMPLETED' &&
          order.warehouseCode === input.warehouseCode &&
          order.customerId === input.customerId &&
          order.qualityType === input.qualityType,
      )
      .flatMap((order) =>
        order.actualLines
          .filter((actual) => actual.submitted && actual.skuCode === input.skuCode)
          .map((actual) => ({ order, actual })),
      )
      .sort(
        (a, b) =>
          (b.order.submittedAt ?? b.order.createdAt).localeCompare(a.order.submittedAt ?? a.order.createdAt) ||
          b.actual.lineNo - a.actual.lineNo,
      )[0]
    const lastLocation = lastActual ? views.find((view) => view.code === lastActual.actual.locationCode) : undefined
    return {
      pool: lastLocation ? [lastLocation] : [],
      emptyReason: lastLocation ? undefined : 'noLastPutaway',
    }
  }
  return { pool: [] }
}

function evaluateLine(
  line: PutawayRuleLine,
  input: PutawaySimulationInput,
  ctx: PutawayRuleEngineContext,
  views: LocationView[],
  occupancy: Occupancy[],
  productForm: ProductFormFactor | undefined,
): PutawayRuleLineTrace {
  const base = { lineId: line.lineId, priority: line.priority, status: line.status, method: line.method }
  if (line.status !== 'ENABLED') {
    return { ...base, result: 'LINE_DISABLED', candidates: [] }
  }
  const mismatchFields: string[] = []
  if (line.filterDocType !== 'ALL' && line.filterDocType !== input.docType) mismatchFields.push('docType')
  if (line.filterQuality !== 'ALL' && line.filterQuality !== input.qualityType) mismatchFields.push('quality')
  if (line.filterProductForm !== 'ALL' && line.filterProductForm !== productForm) mismatchFields.push('productForm')
  if (line.filterContainerType !== 'ALL' && line.filterContainerType !== input.containerType) {
    mismatchFields.push('containerType')
  }
  const isBattery =
    ctx.skuMasters?.find((master) => master.customerId === input.customerId && master.code === input.skuCode)
      ?.isBattery === true
  if (line.targetZoneCode) {
    const targetZone = ctx.zoneMasters?.find(
      (zone) => zone.warehouseCode === input.warehouseCode && zone.code === line.targetZoneCode,
    )
    if (targetZone?.batteryAllowed && !isBattery) mismatchFields.push('battery')
  }
  if (mismatchFields.length > 0) {
    return {
      ...base,
      result: 'FILTER_MISMATCH',
      mismatchFields,
      reason: { code: 'filterMismatch' },
      candidates: [],
    }
  }

  const { pool, emptyReason } = candidatePool(line, input, views, occupancy, ctx)
  if (emptyReason) {
    return { ...base, result: 'NO_LOCATION', reason: { code: emptyReason }, candidates: [] }
  }
  if (pool.length === 0) {
    const reason: PutawayTraceReasonCode =
      line.method === 'FIXED_LOCATION'
        ? 'fixedLocationNotFound'
        : line.method === 'RECOMMEND_ZONE_FIT'
          ? line.targetZoneCode
            ? 'noZoneLocation'
            : 'zoneRequired'
          : 'noEmptyLocation'
    return { ...base, result: 'NO_LOCATION', reason: { code: reason }, candidates: [] }
  }

  const candidates: PutawayTraceCandidate[] = []
  for (const view of pool) {
    const rejected = checkCandidate(view, input, productForm, occupancy, ctx)
    candidates.push({ locationCode: view.code, accepted: !rejected, reason: rejected })
    if (!rejected) return { ...base, result: 'HIT', locationCode: view.code, candidates }
  }
  const first = candidates[0]
  return {
    ...base,
    result: 'NO_LOCATION',
    reason: {
      code: 'candidateRejected',
      locationCode: first?.locationCode,
      detail: first?.reason,
    },
    candidates,
  }
}

/**
 * 对单个货主/单据跑一次完整规则，返回逐行评估轨迹。
 * `forcedRule` 用于详情页对停用规则做沙盘推演，不参与正常推荐选规则。
 */
export function evaluatePutawayRule(
  rule: PutawayRule | undefined,
  input: PutawaySimulationInput,
  ctx: PutawayRuleEngineContext,
  options: {
    allowDisabledRule?: boolean
    forcedRule?: boolean
    virtualOccupancy?: PutawayVirtualOccupancy[]
  } = {},
): PutawaySimulationResult {
  if (!rule || (rule.status === 'DISABLED' && !options.allowDisabledRule)) {
    return { matchType: 'NONE', traces: [] }
  }
  const matchType: PutawayRuleMatchType = rule.customerIds.includes(input.customerId)
    ? 'CUSTOMER'
    : rule.customerIds.length === 0
      ? 'WAREHOUSE_DEFAULT'
      : 'NONE'
  const views = buildLocationViews(ctx, input.warehouseCode)
  const occupancy = buildOccupancy(ctx, input.warehouseCode, options.virtualOccupancy)
  const productForm = productFormOf(input, ctx)
  const sorted = [...rule.lines].sort((a, b) => a.priority - b.priority || a.lineId.localeCompare(b.lineId))
  const traces: PutawayRuleLineTrace[] = []
  let recommendedLocationCode: string | undefined
  let matchedRuleLineId: string | undefined

  for (const line of sorted) {
    if (recommendedLocationCode) {
      traces.push({
        lineId: line.lineId,
        priority: line.priority,
        status: line.status,
        method: line.method,
        result: 'NOT_EVALUATED',
        candidates: [],
      })
      continue
    }
    const trace = evaluateLine(line, input, ctx, views, occupancy, productForm)
    traces.push(trace)
    if (trace.result === 'HIT' && trace.locationCode) {
      recommendedLocationCode = trace.locationCode
      matchedRuleLineId = line.lineId
    }
  }

  return {
    rule,
    matchType,
    traces,
    recommendedLocationCode,
    matchedRuleLineId,
  }
}

/** 同一张上架单多行连续推荐：后续行带上本单前序行的虚拟占用 */
export function recommendLocationsForPutawayPlanLines(
  request: PutawayRecommendationRequest,
  ctx: PutawayRuleEngineContext,
): PutawayLineRecommendation[] {
  const forced = request.ruleCode ? ctx.putawayRules.find((rule) => rule.code === request.ruleCode) : undefined
  const resolved = request.ruleCode
    ? {
        rule: forced,
        matchType: (forced
          ? forced.customerIds.includes(request.customerId)
            ? 'CUSTOMER'
            : forced.customerIds.length === 0
              ? 'WAREHOUSE_DEFAULT'
              : 'NONE'
          : 'NONE') as PutawayRuleMatchType,
      }
    : resolvePutawayRule(request, ctx.putawayRules)
  const { rule, matchType } = resolved
  if (!rule) {
    return request.lines.map((line) => ({ lineKey: line.lineKey, matchType: 'NONE', traces: [] }))
  }
  const virtual: PutawayVirtualOccupancy[] = []
  return request.lines.map((line) => {
    const result = evaluatePutawayRule(
      rule,
      {
        warehouseCode: request.warehouseCode,
        customerId: request.customerId,
        docType: request.docType,
        qualityType: line.qualityType,
        skuCode: line.skuCode,
        batchNo: line.batchNo,
        containerType: request.containerType,
      },
      ctx,
      { virtualOccupancy: virtual, allowDisabledRule: Boolean(forced), forcedRule: Boolean(forced) },
    )
    if (result.recommendedLocationCode) {
      virtual.push({
        locationCode: result.recommendedLocationCode,
        customerId: request.customerId,
        skuCode: line.skuCode,
        qualityType: line.qualityType,
        batchNo: line.batchNo,
      })
    }
    return {
      lineKey: line.lineKey,
      ruleCode: rule.code,
      ruleLineId: result.matchedRuleLineId,
      locationCode: result.recommendedLocationCode,
      matchType,
      traces: result.traces,
    }
  })
}

export interface PutawayLocationSummary {
  code: string
  zoneCode: string
  zoneName?: string
  locationType: Location['type']
  productForms: ProductFormFactor[]
  onHand: Array<{
    skuCode: string
    customerId: string
    qualityType: QualityType
    batchNo?: string
    qty: number
  }>
}

/** 模拟结果卡：库位档案 + 当前库存摘要 */
export function describePutawayLocation(
  code: string,
  warehouseCode: string,
  ctx: PutawayRuleEngineContext,
): PutawayLocationSummary | undefined {
  const view = buildLocationViews(ctx, warehouseCode).find((candidate) => candidate.code === code)
  if (!view) return undefined
  return {
    code: view.code,
    zoneCode: view.zoneCode,
    zoneName: view.zoneName,
    locationType: view.locationType,
    productForms: view.productForms,
    onHand: ctx.inventory
      .filter((row) => row.warehouseCode === warehouseCode && row.locationCode === code && row.onHandQty > 0)
      .map((row) => ({
        skuCode: row.skuCode,
        customerId: row.customerId,
        qualityType: row.qualityType,
        batchNo: row.batchNo,
        qty: row.onHandQty,
      })),
  }
}
