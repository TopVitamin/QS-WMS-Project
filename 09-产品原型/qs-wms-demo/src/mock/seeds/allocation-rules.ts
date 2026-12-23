import type { AllocationRule } from '@/types/allocation-rule'

const ts = '2026-11-06T09:00:00.000Z'
const base = { createdAt: ts, createdBy: 'system', updatedAt: ts, updatedBy: '系统预置' }

const defaultLocation = { allowedTypes: ['PICK', 'STORAGE'] as ('PICK' | 'STORAGE')[], packageMatch: false }

/**
 * 出库分配规则种子：
 * 美西仓先按货主配置 ANKR 规则，再留一条本仓默认规则；其他仓各一条默认规则。
 * 当前规则只用于配置与试算，不改变正式拣货任务的固定分配逻辑。
 */
export function createAllocationRules(): AllocationRule[] {
  return [
    {
      code: 'AR-LA-ANKR-FEFO',
      name: 'ANKR 美西 FEFO 周转',
      warehouseCode: 'US-LA-01',
      customerIds: ['C10028'],
      priority: 100,
      status: 'ENABLED',
      batch: { defaultStrategy: 'FEFO', specifiedPolicy: 'FALLBACK', allowNearExpiry: true },
      location: { ...defaultLocation, packageMatch: true, strategies: ['CLEARANCE_FIRST', 'MIN_LOCATIONS'] },
      description: 'ANKR 美西默认：先到期先出；指定批次不足时允许降级；同批次先清清仓残位，再合并库位。',
      ...base,
    },
    {
      code: 'AR-LA-ANKR-FIFO',
      name: 'ANKR 美西 FIFO 严格批次',
      warehouseCode: 'US-LA-01',
      customerIds: ['C10028'],
      priority: 80,
      status: 'DISABLED',
      batch: { defaultStrategy: 'FIFO', specifiedPolicy: 'STRICT', allowNearExpiry: false },
      location: {
        allowedTypes: ['PICK'],
        packageMatch: true,
        strategies: ['MIN_LOCATIONS', 'QTY_MATCH'],
      },
      description: '演示严格指定批次和最少库位：指定批次不足直接缺货，临期库存不参与；停用备查。',
      ...base,
    },
    {
      code: 'AR-LA-DEFAULT',
      name: '美西仓默认分配',
      warehouseCode: 'US-LA-01',
      priority: 10,
      status: 'ENABLED',
      batch: { defaultStrategy: 'FEFO', specifiedPolicy: 'FALLBACK', allowNearExpiry: true },
      location: { ...defaultLocation, strategies: ['MIN_LOCATIONS'] },
      description: '没有货主专属规则时兜底：FEFO，同批次按最少库位，最后按拣货动线。',
      ...base,
    },
    {
      code: 'AR-NJ-DEFAULT',
      name: '美东仓默认分配',
      warehouseCode: 'US-NJ-01',
      priority: 10,
      status: 'ENABLED',
      batch: { defaultStrategy: 'FEFO', specifiedPolicy: 'FALLBACK', allowNearExpiry: true },
      location: { ...defaultLocation, strategies: ['MIN_LOCATIONS'] },
      description: '美东仓默认：FEFO，同批次按最少库位，最后按拣货动线。',
      ...base,
    },
    {
      code: 'AR-DE-DEFAULT',
      name: '德国仓默认分配',
      warehouseCode: 'DE-FRA-01',
      priority: 10,
      status: 'ENABLED',
      batch: { defaultStrategy: 'FEFO', specifiedPolicy: 'FALLBACK', allowNearExpiry: true },
      location: { ...defaultLocation, strategies: ['MIN_LOCATIONS'] },
      description: '德国仓默认：FEFO，同批次按最少库位，最后按拣货动线。',
      ...base,
    },
    {
      code: 'AR-HK-DEFAULT',
      name: '香港仓默认分配',
      warehouseCode: 'HK-WH-01',
      priority: 10,
      status: 'ENABLED',
      batch: { defaultStrategy: 'FEFO', specifiedPolicy: 'FALLBACK', allowNearExpiry: true },
      location: { ...defaultLocation, strategies: ['MIN_LOCATIONS'] },
      description: '香港仓默认：FEFO，同批次按最少库位，最后按拣货动线。',
      ...base,
    },
    {
      code: 'AR-SZ-DEFAULT',
      name: '深圳仓默认分配',
      warehouseCode: 'CN-SZ-01',
      priority: 10,
      status: 'ENABLED',
      batch: { defaultStrategy: 'FEFO', specifiedPolicy: 'FALLBACK', allowNearExpiry: true },
      location: { ...defaultLocation, packageMatch: true, strategies: ['MIN_LOCATIONS'] },
      description: '深圳仓默认：先到期先出，整托整箱优先匹配，再按最少库位。',
      ...base,
    },
  ]
}
