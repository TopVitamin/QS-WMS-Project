import { FILTER_ALL } from '@/lib/master-data'
import type { ContainerMaster } from '@/types/wms'

export interface Filters {
  containerNo: string
  source: string
  containerType: string
  customerId: string
  status: string
  locationCode: string
}

export const emptyFilters: Filters = {
  containerNo: '',
  source: FILTER_ALL,
  containerType: FILTER_ALL,
  customerId: FILTER_ALL,
  status: FILTER_ALL,
  locationCode: '',
}

export const match = (c: ContainerMaster, f: Filters) => {
  if (f.containerNo && !c.containerNo.toLowerCase().includes(f.containerNo.trim().toLowerCase())) return false
  if (f.source !== FILTER_ALL && c.source !== f.source) return false
  if (f.containerType !== FILTER_ALL && c.containerType !== f.containerType) return false
  if (f.customerId !== FILTER_ALL && c.customerId !== f.customerId) return false
  if (f.status !== FILTER_ALL && c.status !== f.status) return false
  if (f.locationCode && !(c.currentLocationCode ?? '').toLowerCase().includes(f.locationCode.trim().toLowerCase()))
    return false
  return true
}
