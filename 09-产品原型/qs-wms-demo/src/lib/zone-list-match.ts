import { FILTER_ALL } from '@/lib/master-data'
import type { ZoneMaster } from '@/types/wms'

interface Filters {
  warehouseCode: string
  code: string
  name: string
  zoneType: string
  status: string
}

export const emptyFilters: Filters = {
  warehouseCode: FILTER_ALL,
  code: '',
  name: '',
  zoneType: FILTER_ALL,
  status: FILTER_ALL,
}

export function matchZone(row: ZoneMaster, filters: Filters): boolean {
  if (filters.warehouseCode !== FILTER_ALL && row.warehouseCode !== filters.warehouseCode) return false
  if (filters.code && !row.code.toLowerCase().includes(filters.code.trim().toLowerCase())) return false
  if (filters.name && !row.name.toLowerCase().includes(filters.name.trim().toLowerCase())) return false
  if (filters.zoneType !== FILTER_ALL && row.zoneType !== filters.zoneType) return false
  if (filters.status !== FILTER_ALL && row.status !== filters.status) return false
  return true
}
