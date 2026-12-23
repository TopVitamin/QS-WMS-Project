import { matchesDocNo } from './outbound-list-match'
import { FILTER_ALL } from '@/lib/master-data'
import type { ReturnOrder } from '@/types/return'
export interface ReturnListFilters {
  returnNo: string
  upstreamNo: string
  customerId: string
  sourceType: string
  trackingNo: string
  buyerName: string
  creationMethod: string
  returnReason: string
  originalSalesNo: string
  originalOutboundNo: string
  originalTrackingNo: string
  platformReturnNo: string
  createdFrom: string
  createdTo: string
  completedFrom: string
  completedTo: string
}
export const emptyReturnListFilters: ReturnListFilters = {
  returnNo: '',
  upstreamNo: '',
  customerId: FILTER_ALL,
  sourceType: FILTER_ALL,
  trackingNo: '',
  buyerName: '',
  creationMethod: FILTER_ALL,
  returnReason: '',
  originalSalesNo: '',
  originalOutboundNo: '',
  originalTrackingNo: '',
  platformReturnNo: '',
  createdFrom: '',
  createdTo: '',
  completedFrom: '',
  completedTo: '',
}
export const returnCreationMethod = (o: ReturnOrder) =>
  o.creationMethod ?? (o.sourceType === 'DELIVERY_FAILED' ? 'DELIVERY_FAILED' : 'FORECAST')
const contains = (value: string | undefined, query: string) =>
  !query.trim() || (value ?? '').toLowerCase().includes(query.trim().toLowerCase())
function inDateRange(iso: string | undefined, from: string, to: string): boolean {
  if (!from && !to) return true
  if (!iso) return false
  const ts = new Date(iso).getTime()
  return (!from || ts >= new Date(from).getTime()) && (!to || ts < new Date(to).getTime() + 86_400_000)
}
export function matchReturn(order: ReturnOrder, warehouseCode: string, f: ReturnListFilters): boolean {
  return (
    order.warehouseCode === warehouseCode &&
    matchesDocNo(order.returnNo, f.returnNo) &&
    contains(order.upstreamNo, f.upstreamNo) &&
    contains(order.trackingNo, f.trackingNo) &&
    contains(order.buyerName, f.buyerName) &&
    contains(order.originalSalesNo, f.originalSalesNo) &&
    contains(order.originalOutboundNo, f.originalOutboundNo) &&
    contains(order.originalTrackingNo, f.originalTrackingNo) &&
    contains(order.platformReturnNo, f.platformReturnNo) &&
    (f.customerId === FILTER_ALL || order.customerId === f.customerId) &&
    (f.sourceType === FILTER_ALL || order.sourceType === f.sourceType) &&
    (f.creationMethod === FILTER_ALL || returnCreationMethod(order) === f.creationMethod) &&
    contains(order.returnReason, f.returnReason) &&
    inDateRange(order.createdAt, f.createdFrom, f.createdTo) &&
    inDateRange(order.completedAt, f.completedFrom, f.completedTo)
  )
}
