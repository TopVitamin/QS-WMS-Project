import type { UsageStatus } from './wms'

/**
 * 出库分配规则：一条规则同时定义“先出哪一批”和“同批次多库位时先出哪个库位”。
 *
 * 执行顺序固定为：
 * 1. 硬过滤：良品、未过期、库位启用、库区类型、包装形态匹配、指定批次；
 * 2. 库存周转：按 FIFO / FEFO / LIFO 排批次；
 * 3. 库位分配：按清仓优先 / 最少库位 / 数量匹配排同一批次内的库位；
 * 4. 动线排序：同一排序结果内固定按拣货顺序走，不能被前面的软策略推翻。
 *
 * 本次只落地配置与试算，正式生成拣货任务时仍走现有固定分配逻辑。
 */

export type BatchStrategy = 'FIFO' | 'FEFO' | 'LIFO'
export type SpecifiedBatchPolicy = 'STRICT' | 'FALLBACK'
export type LocationStrategy = 'CLEARANCE_FIRST' | 'MIN_LOCATIONS' | 'QTY_MATCH'
export type AllocationLocationType = 'PICK' | 'STORAGE'

export const BATCH_STRATEGIES: BatchStrategy[] = ['FEFO', 'FIFO', 'LIFO']
export const SPECIFIED_BATCH_POLICIES: SpecifiedBatchPolicy[] = ['STRICT', 'FALLBACK']
export const LOCATION_STRATEGIES: LocationStrategy[] = ['CLEARANCE_FIRST', 'MIN_LOCATIONS', 'QTY_MATCH']
export const ALLOCATION_LOCATION_TYPES: AllocationLocationType[] = ['PICK', 'STORAGE']

export interface AllocationRuleBatch {
  /** 没有指定批次时的默认周转方式 */
  defaultStrategy: BatchStrategy
  /** 订单指定批次时：严格匹配不足即缺货，或不足部分按默认策略降级 */
  specifiedPolicy: SpecifiedBatchPolicy
  /** 临期库存是否参与分配；关闭后临期行直接过滤 */
  allowNearExpiry: boolean
}

export interface AllocationRuleLocation {
  /** 允许参与分配的库区类型；至少选一项 */
  allowedTypes: AllocationLocationType[]
  /** 包装与库位匹配：散件优先拣货位，整托优先存储位 */
  packageMatch: boolean
  /** 软策略按数组顺序执行；动线排序固定最后，不在这里配置 */
  strategies: LocationStrategy[]
}

export interface AllocationRule {
  code: string
  name: string
  warehouseCode: string
  /** 为空表示本仓全部货主 */
  customerIds?: string[]
  /** 数值越大越先执行，同仓不可重复 */
  priority: number
  status: UsageStatus
  batch: AllocationRuleBatch
  location: AllocationRuleLocation
  description?: string
  createdAt: string
  createdBy: string
  updatedAt: string
  updatedBy: string
}

export type AllocationRuleInput = Omit<AllocationRule, 'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy'>
