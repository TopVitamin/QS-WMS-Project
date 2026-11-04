import type { LocationMaster, ProductFormFactor } from '@/types/wms'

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

export function createLocationMasters(): LocationMaster[] {
  return [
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
  ]
}
