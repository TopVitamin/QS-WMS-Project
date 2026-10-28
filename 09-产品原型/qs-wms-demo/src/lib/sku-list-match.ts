import { FILTER_ALL, matchYesNo } from '@/lib/master-data'
import { matchUpdatedRange } from '@/lib/sku-master'
import type { SkuMaster } from '@/types/wms'

interface Filters {
  ownerCode: string
  code: string
  name: string
  status: string
  primaryBarcode: string
  productForm: string
  isBattery: string
  snEnabled: string
  batchEnabled: string
  expiryEnabled: string
  upstreamSkuId: string
  updatedFrom: string
  updatedTo: string
}

export const emptyFilters: Filters = {
  ownerCode: FILTER_ALL,
  code: '',
  name: '',
  status: FILTER_ALL,
  primaryBarcode: '',
  productForm: FILTER_ALL,
  isBattery: FILTER_ALL,
  snEnabled: FILTER_ALL,
  batchEnabled: FILTER_ALL,
  expiryEnabled: FILTER_ALL,
  upstreamSkuId: '',
  updatedFrom: '',
  updatedTo: '',
}

export function matchSku(row: SkuMaster, filters: Filters): boolean {
  if (filters.ownerCode !== FILTER_ALL && row.ownerCode !== filters.ownerCode) return false
  if (filters.code && !row.code.toLowerCase().includes(filters.code.trim().toLowerCase())) return false
  if (filters.name && !row.name.includes(filters.name.trim())) return false
  if (filters.status !== FILTER_ALL && row.status !== filters.status) return false
  if (
    filters.primaryBarcode &&
    !(row.primaryBarcode ?? '').toLowerCase().includes(filters.primaryBarcode.trim().toLowerCase())
  ) {
    return false
  }
  if (filters.productForm !== FILTER_ALL && row.productForm !== filters.productForm) return false
  if (!matchYesNo(Boolean(row.isBattery), filters.isBattery)) return false
  if (!matchYesNo(row.snEnabled, filters.snEnabled)) return false
  if (!matchYesNo(row.batchEnabled, filters.batchEnabled)) return false
  if (!matchYesNo(row.expiryEnabled, filters.expiryEnabled)) return false
  if (filters.upstreamSkuId && !row.upstreamSkuId.toLowerCase().includes(filters.upstreamSkuId.trim().toLowerCase())) {
    return false
  }
  if (!matchUpdatedRange(row.updatedAt, filters.updatedFrom, filters.updatedTo)) return false
  return true
}
