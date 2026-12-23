import type { Warehouse } from '@/types/wms'

/**
 * 作业端预置五仓：海外四仓加深圳自营仓。
 *
 * 与基础资料 `warehouse-masters.ts` 的 `WarehouseMaster` 保持同一组编码、时区和
 * 默认收货方式；这里只保留作业端需要的轻量字段，避免 `stores/settings` 为了取
 * 默认仓库而引入整份 mock seed。
 */
export const warehouses: Warehouse[] = [
  {
    code: 'US-LA-01',
    kind: 'OVERSEAS',
    nameKey: 'warehouse.US-LA-01',
    countryCode: 'US',
    timezone: 'America/Los_Angeles',
    currency: 'USD',
    unitSystem: 'imperial',
    defaultReceiptMethod: 'CONTAINER',
    receivingStagingLocation: 'STAGE-IN-01',
    outboundStagingLocation: 'STAGE-OUT-01',
  },
  {
    code: 'US-NJ-01',
    kind: 'OVERSEAS',
    nameKey: 'warehouse.US-NJ-01',
    countryCode: 'US',
    timezone: 'America/New_York',
    currency: 'USD',
    unitSystem: 'imperial',
    defaultReceiptMethod: 'CONTAINER',
    receivingStagingLocation: 'STAGE-IN-01',
    outboundStagingLocation: 'STAGE-OUT-01',
  },
  {
    code: 'DE-FRA-01',
    kind: 'OVERSEAS',
    nameKey: 'warehouse.DE-FRA-01',
    countryCode: 'DE',
    timezone: 'Europe/Berlin',
    currency: 'EUR',
    unitSystem: 'metric',
    defaultReceiptMethod: 'LTL',
    receivingStagingLocation: 'STAGE-IN-01',
    outboundStagingLocation: 'STAGE-OUT-01',
  },
  {
    code: 'HK-WH-01',
    kind: 'OVERSEAS',
    nameKey: 'warehouse.HK-WH-01',
    countryCode: 'HK',
    timezone: 'Asia/Hong_Kong',
    currency: 'HKD',
    unitSystem: 'metric',
    defaultReceiptMethod: 'EXPRESS',
    receivingStagingLocation: 'STAGE-IN-01',
    outboundStagingLocation: 'STAGE-OUT-01',
  },
  {
    code: 'CN-SZ-01',
    kind: 'DOMESTIC',
    nameKey: 'warehouse.CN-SZ-01',
    countryCode: 'CN',
    timezone: 'Asia/Shanghai',
    currency: 'CNY',
    unitSystem: 'metric',
    defaultReceiptMethod: 'TRUCK',
    receivingStagingLocation: 'STAGE-IN-01',
    outboundStagingLocation: 'STAGE-OUT-01',
  },
]
