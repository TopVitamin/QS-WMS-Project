import type { ZoneMaster, ZoneType } from '@/types/wms'

const ts = '2026-10-05T09:00:00.000Z'

const base = {
  createdAt: ts,
  createdBy: 'system',
  updatedAt: ts,
  updatedBy: 'system',
}

const zone = (
  warehouseCode: string,
  code: string,
  name: string,
  zoneType: ZoneType,
  options: Partial<ZoneMaster> = {},
): ZoneMaster => ({
  warehouseCode,
  code,
  name,
  zoneType,
  status: 'ENABLED',
  ...base,
  ...options,
})

/** 演示库区：与库区/货位 PRD Mock 对齐；混放策略按库区类型给默认值 */
export function createZoneMasters(): ZoneMaster[] {
  const zones: ZoneMaster[] = [
    zone('US-LA-01', 'Z-STORE', '存储区 A', 'STORAGE'),
    zone('US-LA-01', 'Z-PICK', '拣货区 B', 'PICK', { remark: '下属 P-B-01 有占用，测 R07' }),
    zone('US-LA-01', 'Z-STAGE', '收货暂存', 'STAGING'),
    zone('US-LA-01', 'Z-DEFECT', '不良品隔离区', 'DEFECT_ISOLATION'),
    zone('US-LA-01', 'Z-OFF', '已停用样例', 'STORAGE', { status: 'DISABLED', remark: 'R08 资格演示' }),
    zone('US-LA-01', 'Z-BATTERY', '电池品专区', 'STORAGE', { batteryAllowed: true, allowMixedSku: false }),
    zone('US-NJ-01', 'Z-NJ-PICK', '新泽西拣货区', 'PICK'),
    zone('US-NJ-01', 'Z-NJ-STORE', '新泽西存储区', 'STORAGE'),
    zone('US-NJ-01', 'Z-NJ-BATTERY', '新泽西电池品专区', 'STORAGE', {
      batteryAllowed: true,
      allowMixedSku: false,
    }),
    zone('DE-FRA-01', 'Z-DE-PICK', '法兰克福拣货区', 'PICK'),
    zone('DE-FRA-01', 'Z-DE-STORE', '法兰克福存储区', 'STORAGE'),
    zone('DE-FRA-01', 'Z-DE-BATTERY', '法兰克福电池品专区', 'STORAGE', {
      batteryAllowed: true,
      allowMixedSku: false,
    }),
    zone('HK-WH-01', 'Z-HK-PICK', '香港拣货区', 'PICK'),
    zone('HK-WH-01', 'Z-HK-STAGE', '香港暂存区', 'STAGING', { status: 'DISABLED' }),
  ]
  return zones.map((item) => ({
    ...item,
    allowMixedSku: item.allowMixedSku ?? item.zoneType !== 'PICK',
    allowMixedLot: item.allowMixedLot ?? false,
    allowMixedQuality: item.allowMixedQuality ?? false,
    batteryAllowed: item.batteryAllowed ?? false,
  }))
}
