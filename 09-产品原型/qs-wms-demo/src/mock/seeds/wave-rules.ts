import type { WaveRule, WaveRuleSchedule } from '@/types/wave-rule'

const ts = '2026-11-04T09:20:00.000Z'
const base = { createdAt: ts, createdBy: 'system', updatedAt: ts, updatedBy: '张伟' }

const auto: WaveRuleSchedule = {
  enabled: true,
  start: '08:00',
  end: '18:00',
  frequency: 'INTERVAL',
  intervalMinutes: 30,
  hourlyMinute: 0,
}
const manual: WaveRuleSchedule = { ...auto, enabled: false }

/**
 * 美西仓波次规则种子（第8讲演示）：
 * 100 单品 DHL 快拣波 → 80 多品 UPS 播种波 → 60 A001 爆品波 → 10 B2C 兜底；另有一条停用的 FBA 规则。
 * 第8讲演示单试算：0001＋0002＋0004 进单品 DHL 波，0003 进多品 UPS 波；爆品波命中 3 张但都已被占用。
 */
export function createWaveRules(): WaveRule[] {
  return [
    {
      code: 'WR-LA-DHL-SINGLE',
      name: '单品 DHL 快拣波',
      warehouseCode: 'US-LA-01',
      priority: 100,
      status: 'ENABLED',
      conditions: {
        customerIds: ['C10028'],
        outboundTypes: ['B2C'],
        channelCodes: ['CH-DHL-EXP'],
        compositions: ['SINGLE_SINGLE', 'SINGLE_MULTI'],
      },
      groupBy: ['channel', 'zone'],
      waveSize: 24,
      allowTail: true,
      schedule: auto,
      description: '只有一行商品的 B2C 单汇总拣货，拣完按波次扫商品反查订单复核，不用播种。',
      ...base,
    },
    {
      code: 'WR-LA-UPS-MULTI',
      name: '多品 UPS 播种波',
      warehouseCode: 'US-LA-01',
      priority: 80,
      status: 'ENABLED',
      conditions: {
        customerIds: ['C10028'],
        outboundTypes: ['B2C'],
        channelCodes: ['CH-UPS-GND'],
        compositions: ['MULTI_MIX'],
      },
      groupBy: ['channel', 'zone'],
      waveSize: 16,
      allowTail: true,
      schedule: auto,
      description: '多品订单先汇总拣，再上播种墙分到格口；每波单数不超过播种墙格口数。',
      ...base,
    },
    {
      code: 'WR-LA-A001-HOT',
      name: 'A001 爆品整拣波',
      warehouseCode: 'US-LA-01',
      priority: 60,
      status: 'ENABLED',
      conditions: { customerIds: ['C10028'], outboundTypes: ['B2C'], skuCodes: ['A001'] },
      groupBy: ['channel'],
      waveSize: 30,
      allowTail: false,
      schedule: { ...auto, frequency: 'HOURLY', hourlyMinute: 0 },
      description: '大促爆品攒满 30 单再整箱下架；不满一波先不出，留给后面的规则或下一轮。',
      ...base,
    },
    {
      code: 'WR-LA-B2C-DEFAULT',
      name: 'B2C 默认兜底波',
      warehouseCode: 'US-LA-01',
      priority: 10,
      status: 'ENABLED',
      conditions: { outboundTypes: ['B2C'] },
      groupBy: ['channel'],
      waveSize: 20,
      allowTail: true,
      schedule: manual,
      description: '前面规则都没接住的 B2C 单，按渠道分组兜底组波（货主系统固定分开）。',
      ...base,
    },
    {
      code: 'WR-LA-FBA',
      name: 'FBA 大货波',
      warehouseCode: 'US-LA-01',
      priority: 50,
      status: 'DISABLED',
      conditions: { outboundTypes: ['FBA'] },
      groupBy: ['channel'],
      waveSize: 5,
      allowTail: true,
      schedule: manual,
      description: '一期 FBA 大货按单作业，规则先停用保留。',
      ...base,
      updatedBy: 'system',
    },
  ]
}
