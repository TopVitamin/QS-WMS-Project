import type { OrderComposition } from '@/lib/outbound-derive'
import type { OutboundType } from './outbound'
import type { UsageStatus } from './wms'

/**
 * 波次规则：回答“哪些待处理出库单、按什么口径合到一个波次里、每波放几单”。
 *
 * 执行顺序：筛选条件（同时满足）→ 候选订单池 → 分组字段（取值全部相同才同组）
 * → 组内按每波订单数切波。多条规则按优先级从高到低执行，订单进入波次后不再参与后续规则；
 * 没进波次的订单（未命中、或未满一波且不生成尾波）继续留给后面的规则。
 */

/** 可选筛选条件；不勾选即不限制 */
export type WaveConditionField =
  | 'customer'
  | 'outboundType'
  | 'channel'
  | 'composition'
  | 'sku'
  | 'totalQty'
  | 'zone'

export const WAVE_CONDITION_FIELDS: WaveConditionField[] = [
  'customer',
  'outboundType',
  'channel',
  'composition',
  'sku',
  'totalQty',
  'zone',
]

/** 条件在编辑页里的分组展示 */
export const WAVE_CONDITION_GROUPS: { key: 'order' | 'logistics' | 'product'; fields: WaveConditionField[] }[] = [
  { key: 'order', fields: ['customer', 'outboundType', 'composition'] },
  { key: 'logistics', fields: ['channel'] },
  { key: 'product', fields: ['sku', 'totalQty', 'zone'] },
]

/**
 * 分组字段：候选订单在所有已选字段上取值都相同，才进同一个作业组。
 * 货主是系统固定分组（一个波次只属于一个货主），不在可选字段里；customer 仅用于展示分组取值。
 */
export type WaveGroupField = 'customer' | 'outboundType' | 'channel' | 'composition' | 'zone'

export const WAVE_GROUP_FIELDS: WaveGroupField[] = ['outboundType', 'channel', 'composition', 'zone']

export interface WaveRuleConditions {
  customerIds?: string[]
  outboundTypes?: OutboundType[]
  channelCodes?: string[]
  compositions?: OrderComposition[]
  /** 订单包含任一指定商品即命中 */
  skuCodes?: string[]
  /** 订单商品总件数区间，含两端；未填一端表示不限 */
  totalQty?: { min?: number; max?: number }
  zones?: string[]
}

export interface WaveRuleSchedule {
  enabled: boolean
  /** HH:mm */
  start: string
  end: string
  frequency: 'INTERVAL' | 'HOURLY'
  /** 每隔 N 分钟执行一次 */
  intervalMinutes: number
  /** 每小时第 N 分钟执行 */
  hourlyMinute: number
}

export interface WaveRule {
  code: string
  name: string
  warehouseCode: string
  /** 数值越大越先执行，同仓不可重复 */
  priority: number
  status: UsageStatus
  conditions: WaveRuleConditions
  /** 有序；为空表示候选订单不再细分，整体切波 */
  groupBy: WaveGroupField[]
  /** 每波订单数 */
  waveSize: number
  /** 余单生成波次：组内不满一波的剩余订单是否也生成尾波 */
  allowTail: boolean
  schedule: WaveRuleSchedule
  description?: string
  createdAt: string
  createdBy: string
  updatedAt: string
  updatedBy: string
}

export type WaveRuleInput = Omit<WaveRule, 'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy'>
