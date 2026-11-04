import type { QualityType, UsageStatus } from './wms'

/** 规则行筛选：单据类型（与上架单来源业务对齐） */
export type PutawayDocType = 'NORMAL_INBOUND' | 'TRANSFER_INBOUND' | 'RETURN_INBOUND'
export type PutawayFilterDocType = 'ALL' | PutawayDocType

/** 规则行筛选：品质 */
export type PutawayFilterQuality = 'ALL' | QualityType

/** 规则行筛选：商品形态 */
export type PutawayFilterFormFactor = 'ALL' | 'SMALL' | 'LARGE' | 'IRREGULAR'

/** 规则行筛选：容器类型（NONE 代表无容器收货） */
export type PutawayFilterContainerType = 'ALL' | 'PALLET' | 'CARTON' | 'NONE'

/** 6 种预设寻址方式 */
export type PutawayAlgorithm =
  | 'RECOMMEND_ZONE_FIT'
  | 'RECOMMEND_ZONE_EMPTY'
  | 'FIXED_LOCATION'
  | 'LAST_PUTAWAY_LOCATION'
  | 'SAME_SKU_CONCENTRATE_OCCUPIED'
  | 'SAME_SKU_CONCENTRATE_ADJACENT_EMPTY'

export const PUTAWAY_ALGORITHMS: PutawayAlgorithm[] = [
  'RECOMMEND_ZONE_FIT',
  'RECOMMEND_ZONE_EMPTY',
  'FIXED_LOCATION',
  'LAST_PUTAWAY_LOCATION',
  'SAME_SKU_CONCENTRATE_OCCUPIED',
  'SAME_SKU_CONCENTRATE_ADJACENT_EMPTY',
]

/** 上架规则明细行 */
export interface PutawayRuleLine {
  /** 稳定规则行标识，如 R01、R02、R99 */
  lineId: string
  /** 优先级数字，越小越先执行 */
  priority: number
  status: UsageStatus
  filterDocType: PutawayFilterDocType
  filterQuality: PutawayFilterQuality
  filterProductForm: PutawayFilterFormFactor
  filterContainerType: PutawayFilterContainerType
  /** 寻址方式 */
  method: PutawayAlgorithm
  /** 推荐库区：方式 1 必填；方式 2、3、5 选填；方式 4、6 不使用 */
  targetZoneCode?: string
  /** 固定库位：仅方式 3 必填 */
  fixedLocationCode?: string
  remark?: string
}

/** 上架规则头 */
export interface PutawayRule {
  /** 全系统唯一，如 PR-USW-ANKR */
  code: string
  name: string
  warehouseCode: string
  /** 绑定货主；空数组表示仓库默认规则 */
  customerIds: string[]
  status: UsageStatus
  description?: string
  lines: PutawayRuleLine[]
  createdAt: string
  createdBy: string
  updatedAt: string
  updatedBy: string
}

/** 创建/编辑上架规则时提交的内容 */
export type PutawayRuleInput = Omit<PutawayRule, 'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy'>

export type PutawayRuleMatchType = 'CUSTOMER' | 'WAREHOUSE_DEFAULT' | 'NONE'

export type PutawayTraceResult = 'HIT' | 'FILTER_MISMATCH' | 'NO_LOCATION' | 'LINE_DISABLED' | 'NOT_EVALUATED'

export type PutawayTraceReasonCode =
  | 'filterMismatch'
  | 'zoneRequired'
  | 'noZoneLocation'
  | 'noEmptyLocation'
  | 'noSameSku'
  | 'noAdjacentEmpty'
  | 'noLastPutaway'
  | 'fixedLocationNotFound'
  | 'candidateRejected'

export interface PutawayTraceCandidate {
  locationCode: string
  accepted: boolean
  reason?: string
}

export interface PutawayRuleLineTrace {
  lineId: string
  priority: number
  status: UsageStatus
  method: PutawayAlgorithm
  result: PutawayTraceResult
  /** 筛选未通过的具体维度 */
  mismatchFields?: string[]
  reason?: {
    code: PutawayTraceReasonCode
    locationCode?: string
    detail?: string
  }
  candidates: PutawayTraceCandidate[]
  /** 命中库位或固定库位候选 */
  locationCode?: string
}

/** 规则命中模拟输入 */
export interface PutawaySimulationInput {
  warehouseCode: string
  customerId: string
  docType: PutawayDocType
  qualityType: QualityType
  skuCode: string
  batchNo?: string
  containerType: Exclude<PutawayFilterContainerType, 'ALL'>
}

/** 规则命中模拟结果 */
export interface PutawaySimulationResult {
  rule?: PutawayRule
  matchType: PutawayRuleMatchType
  traces: PutawayRuleLineTrace[]
  recommendedLocationCode?: string
  matchedRuleLineId?: string
}

/** 一个应上架行参与推荐计算的输入 */
export interface PutawayRecommendationLine {
  lineKey: string
  skuCode: string
  qualityType: QualityType
  batchNo?: string
  productForm?: 'SMALL' | 'LARGE' | 'IRREGULAR'
}

export interface PutawayRecommendationRequest {
  warehouseCode: string
  customerId: string
  docType: PutawayDocType
  containerType: Exclude<PutawayFilterContainerType, 'ALL'>
  /** 指定规则时按该规则做沙盘推演（可包含停用规则） */
  ruleCode?: string
  lines: PutawayRecommendationLine[]
}

export interface PutawayLineRecommendation {
  lineKey: string
  ruleCode?: string
  ruleLineId?: string
  locationCode?: string
  matchType: PutawayRuleMatchType
  traces: PutawayRuleLineTrace[]
}

export interface PutawayVirtualOccupancy {
  locationCode: string
  customerId: string
  skuCode: string
  qualityType: QualityType
  batchNo?: string
}

export interface PutawayRuleValidationError {
  key: string
  params?: Record<string, string | number>
  lineId?: string
}

export interface PutawayRuleConflict {
  code: string
  name: string
  warehouseCode: string
  customerId?: string
}
