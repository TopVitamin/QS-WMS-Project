import { zoneTypeToLocationType } from '@/lib/location-master'
import type { Location, LocationMaster, ProductFormFactor } from '@/types/wms'

const ts = '2026-10-05T10:00:00.000Z'

const base = {
  createdAt: ts,
  createdBy: 'system',
  updatedAt: ts,
  updatedBy: 'system',
}

const location = (
  warehouseCode: string,
  zoneCode: string,
  zoneType: LocationMaster['zoneType'],
  code: string,
  productForms: ProductFormFactor[],
  remark?: string,
): LocationMaster => ({
  warehouseCode,
  zoneCode,
  zoneType,
  code,
  status: 'ENABLED',
  productForms,
  remark,
  ...base,
})

const pad = (n: number) => String(n).padStart(2, '0')

/** 各仓共有的库位：收发暂存、不良隔离、异常处理，以及 A（拣货）、B、C（存储）三个区各 4 排 3 层 */
const commonLocations = (warehouseCode: string): LocationMaster[] => {
  const stage = warehouseCode === 'US-LA-01' ? 'Z-STAGE' : 'STAGE'
  const list = [
    location(warehouseCode, stage, 'STAGING', 'STAGE-IN-01', [], '收货暂存'),
    location(warehouseCode, stage, 'STAGING', 'STAGE-OUT-01', [], '出库暂存'),
    location(warehouseCode, 'DEFECT', 'DEFECT_ISOLATION', 'DEFECT-01', []),
    /** 无主货、超收等没有入账的实物统一放这里（不参与库存，也不作上架目标） */
    location(warehouseCode, 'EXCEPTION', 'EXCEPTION', 'EX-01-01', []),
    location(warehouseCode, 'EXCEPTION', 'EXCEPTION', 'EX-01-02', []),
  ]
  for (const zone of ['A', 'B', 'C'])
    for (let row = 1; row <= 4; row++)
      for (let level = 1; level <= 3; level++)
        list.push(
          location(warehouseCode, zone, zone === 'A' ? 'PICK' : 'STORAGE', `${zone}-${pad(row)}-${pad(level)}`, []),
        )
  return list
}

/** 美西仓多出来的库位，第8讲多货主出库演示用 */
const showcaseLocations = (): LocationMaster[] => [
  ...['A-03-04', 'A-04-04'].map((code) => location('US-LA-01', 'A', 'PICK', code, [])),
  ...['B-04-04'].map((code) => location('US-LA-01', 'B', 'STORAGE', code, [])),
  ...['C-02-04', 'C-03-04', 'C-04-04'].map((code) => location('US-LA-01', 'C', 'STORAGE', code, [])),
  ...['E-01-01', 'E-01-02', 'E-01-03', 'E-02-01', 'E-02-02', 'E-02-03'].map((code) =>
    location('US-LA-01', 'E', 'PICK', code, []),
  ),
]

/** 作业侧读的库位清单：只由库位资料投影，不另外维护，两边永远是同一批库位 */
export const projectLocation = (master: LocationMaster): Location => ({
  code: master.code,
  warehouseCode: master.warehouseCode,
  zone: master.zoneCode,
  type: zoneTypeToLocationType(master.zoneType),
  status: master.status,
})

export function createLocationMasters(): LocationMaster[] {
  return [
    ...['HK-WH-01', 'US-LA-01', 'US-NJ-01', 'DE-FRA-01'].flatMap(commonLocations),
    ...showcaseLocations(),
    {
      ...location('US-LA-01', 'Z-PICK', 'PICK', 'P-B-01', ['SMALL'], '拣货位样例（有占用，停用应失败）'),
      occupyingCustomerId: 'C10031',
    },
    location('US-LA-01', 'Z-PICK', 'PICK', 'P-B-02', ['SMALL']),
    location('US-LA-01', 'Z-PICK', 'PICK', 'P-B-03', ['SMALL']),
    location('US-LA-01', 'Z-PICK', 'PICK', 'P-B-04', ['SMALL']),
    location('US-LA-01', 'Z-PICK', 'PICK', 'P-B-05', ['SMALL']),
    location('US-LA-01', 'Z-PICK', 'PICK', 'P-B-06', ['SMALL']),
    location('US-LA-01', 'Z-PICK', 'PICK', 'P-B-07', ['SMALL'], '第7讲：同品批次锚点（A002）'),
    location('US-LA-01', 'Z-PICK', 'PICK', 'P-B-08', ['SMALL'], '第7讲：同品锚点（A003）'),
    location('US-LA-01', 'Z-PICK', 'PICK', 'P-B-09', ['SMALL'], '第7讲：SN 同品锚点（A006）'),
    location('US-LA-01', 'Z-PICK', 'PICK', 'P-B-10', ['SMALL'], '第7讲：同品批次锚点（A002）'),
    {
      ...location('US-LA-01', 'Z-PICK', 'PICK', 'P-B-OFF', [], '停用样例'),
      status: 'DISABLED',
    },
    location('US-LA-01', 'Z-STORE', 'STORAGE', 'S-A-01', ['LARGE'], '存储位样例（空闲）'),
    location('US-LA-01', 'Z-STORE', 'STORAGE', 'S-A-02', []),
    location('US-LA-01', 'Z-STORE', 'STORAGE', 'S-A-03', ['LARGE']),
    location('US-LA-01', 'Z-STORE', 'STORAGE', 'S-A-04', ['IRREGULAR']),
    location('US-LA-01', 'Z-STORE', 'STORAGE', 'S-A-05', []),
    location('US-LA-01', 'Z-STORE', 'STORAGE', 'S-A-06', ['LARGE']),
    location('US-LA-01', 'Z-DEFECT', 'DEFECT_ISOLATION', 'D-01-01', []),
    location('US-LA-01', 'Z-DEFECT', 'DEFECT_ISOLATION', 'D-01-02', []),
    location('US-LA-01', 'Z-DEFECT', 'DEFECT_ISOLATION', 'D-01-03', []),
    location('US-LA-01', 'Z-BATTERY', 'STORAGE', 'BT-01-01', []),
    location('US-LA-01', 'Z-BATTERY', 'STORAGE', 'BT-01-02', []),
    location('US-LA-01', 'Z-BATTERY', 'STORAGE', 'BT-01-03', []),
    location('US-NJ-01', 'Z-NJ-PICK', 'PICK', 'P-NJ-01', ['SMALL'], '美东拣货位样例'),
    location('US-NJ-01', 'Z-NJ-PICK', 'PICK', 'P-NJ-02', ['SMALL']),
    location('US-NJ-01', 'Z-NJ-PICK', 'PICK', 'P-NJ-03', ['SMALL']),
    location('US-NJ-01', 'Z-NJ-STORE', 'STORAGE', 'S-NJ-01', ['LARGE'], '美东存储位样例'),
    location('US-NJ-01', 'Z-NJ-STORE', 'STORAGE', 'S-NJ-02', []),
    location('US-NJ-01', 'Z-NJ-STORE', 'STORAGE', 'S-NJ-03', ['LARGE']),
    location('US-NJ-01', 'Z-NJ-STORE', 'STORAGE', 'S-NJ-04', []),
    location('US-NJ-01', 'Z-NJ-BATTERY', 'STORAGE', 'BT-NJ-01', []),
    location('US-NJ-01', 'Z-NJ-BATTERY', 'STORAGE', 'BT-NJ-02', []),
    location('DE-FRA-01', 'Z-DE-PICK', 'PICK', 'P-DE-01', ['SMALL'], '德国拣货位样例'),
    location('DE-FRA-01', 'Z-DE-PICK', 'PICK', 'P-DE-02', ['SMALL']),
    location('DE-FRA-01', 'Z-DE-PICK', 'PICK', 'P-DE-03', ['SMALL']),
    location('DE-FRA-01', 'Z-DE-STORE', 'STORAGE', 'S-DE-01', ['LARGE'], '德国存储位样例'),
    location('DE-FRA-01', 'Z-DE-STORE', 'STORAGE', 'S-DE-02', []),
    location('DE-FRA-01', 'Z-DE-STORE', 'STORAGE', 'S-DE-03', ['LARGE']),
    location('DE-FRA-01', 'Z-DE-STORE', 'STORAGE', 'S-DE-04', []),
    location('DE-FRA-01', 'Z-DE-BATTERY', 'STORAGE', 'BT-DE-01', []),
    location('DE-FRA-01', 'Z-DE-BATTERY', 'STORAGE', 'BT-DE-02', []),
    location('HK-WH-01', 'Z-HK-PICK', 'PICK', 'P-B-01', [], '跨仓同编码样例（R02）'),
    location('HK-WH-01', 'Z-HK-PICK', 'PICK', 'P-B-02', ['SMALL']),
    location('HK-WH-01', 'Z-HK-PICK', 'PICK', 'P-B-03', ['SMALL']),
    ...commonLocations('CN-SZ-01'),
    ...['K-01-01', 'K-01-02', 'K-01-03', 'K-02-01', 'K-02-02', 'K-02-03', 'K-03-01', 'K-03-02', 'K-03-03'].map((code) =>
      location('CN-SZ-01', 'Z-SZ-PALLET', 'STORAGE', code, [], '整托落位'),
    ),
    ...['BT-SZ-01', 'BT-SZ-02', 'BT-SZ-03', 'BT-SZ-04'].map((code) =>
      location('CN-SZ-01', 'Z-SZ-BATTERY', 'STORAGE', code, []),
    ),
  ]
}
