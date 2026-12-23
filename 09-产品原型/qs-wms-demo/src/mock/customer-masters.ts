import type { Customer, CustomerMaster } from '@/types/wms'

const ts = '2026-10-08T08:00:00.000Z'

const base = {
  createdAt: ts,
  createdBy: 'system',
  updatedAt: ts,
  updatedBy: 'system',
  lastSyncAt: ts,
}

/** 货主主数据种子（与入库/库存 customerId 对齐） */
export function createCustomerMasters(): CustomerMaster[] {
  return [
    {
      id: 'SELF-001',
      code: 'OWNER-SELF',
      name: 'QS 自营',
      ownerType: 'SELF',
      status: 'ENABLED',
      upstreamOwnerId: 'MOCK-SELF-001',
      countryCode: 'HK',
      city: 'Hong Kong',
      address1: 'Demo self-operated owner',
      ...base,
    },
    {
      id: 'C10028',
      code: 'ANKR',
      name: 'Shenzhen Anker Trading',
      ownerType: 'EXTERNAL',
      status: 'ENABLED',
      upstreamOwnerId: 'MOCK-ANKR',
      countryCode: 'CN',
      city: 'Shenzhen',
      address1: 'Nanshan District',
      ...base,
    },
    {
      id: 'C10031',
      code: 'HOMY',
      name: 'Homy Living Co., Ltd.',
      ownerType: 'EXTERNAL',
      status: 'ENABLED',
      upstreamOwnerId: 'MOCK-OWNER-BUSY',
      remark: '演示 R06：有库存占用，停用应失败',
      countryCode: 'US',
      city: 'Los Angeles',
      address1: '123 Demo Blvd',
      ...base,
    },
    {
      id: 'C10045',
      code: 'PETX',
      name: 'PetX Supplies',
      ownerType: 'EXTERNAL',
      status: 'ENABLED',
      upstreamOwnerId: 'MOCK-OWNER-IDLE',
      ...base,
    },
    {
      id: 'C10052',
      code: 'GLOW',
      name: 'Glow Beauty Tech',
      ownerType: 'EXTERNAL',
      status: 'ENABLED',
      upstreamOwnerId: 'MOCK-GLOW',
      ...base,
    },
    {
      id: 'C10067',
      code: 'TRAK',
      name: 'TrailPeak Outdoor',
      ownerType: 'EXTERNAL',
      status: 'ENABLED',
      upstreamOwnerId: 'MOCK-TRAK',
      ...base,
    },
    {
      id: 'C10073',
      code: 'KIDO',
      name: 'Kido Toys Intl.',
      ownerType: 'EXTERNAL',
      status: 'DISABLED',
      upstreamOwnerId: 'MOCK-KIDO',
      remark: '已停用样例',
      ...base,
    },
    ...showcaseOwners(),
  ]
}

/** 出库演示用的外部货主。停用样例 KIDO 不参与接单。 */
function showcaseOwners(): CustomerMaster[] {
  const rows: [id: string, code: string, name: string, country: string, city: string][] = [
    ['C10081', 'NOVA', '诺瓦家居', 'DE', 'Berlin'],
    ['C10088', 'LUMI', '流明照明', 'DE', 'Frankfurt'],
    ['C10092', 'AQUA', '澄水滤芯', 'US', 'Seattle'],
    ['C10105', 'PEAK', '峰途骑行', 'US', 'Portland'],
    ['C10116', 'MIRA', '米拉母婴', 'US', 'Chicago'],
    ['C10124', 'BOLT', '博尔特汽配', 'US', 'Detroit'],
    ['C10133', 'NEST', '巢厨收纳', 'US', 'Austin'],
    ['C10142', 'VIVA', '维瓦服饰', 'US', 'Miami'],
    ['C10155', 'ORBIT', '轨道数码', 'US', 'San Jose'],
    ['C10168', 'CEDAR', '雪松家居', 'US', 'Boston'],
  ]
  return rows.map(([id, code, name, countryCode, city]) => ({
    id,
    code,
    name,
    ownerType: 'EXTERNAL' as const,
    status: 'ENABLED' as const,
    upstreamOwnerId: `MOCK-${code}`,
    countryCode,
    city,
    address1: `${city} demo owner`,
    ...base,
  }))
}

export function customerMastersToLegacy(customers: CustomerMaster[]): Customer[] {
  return customers.map((c) => ({ id: c.id, code: c.code, name: c.name }))
}

/** 货主报申报价值用的币别（演示口径，仓库只保存原币）：GLOW 报欧元、KIDO 报日元，其余报美元 */
export function ownerCurrency(ownerCode: string): 'USD' | 'EUR' | 'JPY' {
  if (ownerCode === 'KIDO') return 'JPY'
  return ownerCode === 'GLOW' ? 'EUR' : 'USD'
}
