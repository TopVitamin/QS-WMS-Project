import { FILTER_ALL } from './master-data'
import type { AuditLog } from '@/types/wms'
export const emptyAuditFilters = {
  refNo: '',
  refType: FILTER_ALL,
  action: FILTER_ALL,
  operator: FILTER_ALL,
  from: '',
  to: '',
  module: FILTER_ALL,
  result: FILTER_ALL,
  terminal: FILTER_ALL,
  customerId: FILTER_ALL,
}
export function matchAudit(log: AuditLog, f: typeof emptyAuditFilters, warehouseCode: string) {
  const at = new Date(log.createdAt).getTime()
  return (
    log.warehouseCode === warehouseCode &&
    (!f.refNo.trim() || log.refNo.toLowerCase().includes(f.refNo.trim().toLowerCase())) &&
    (f.refType === FILTER_ALL || log.refType === f.refType) &&
    (f.action === FILTER_ALL || log.action === f.action || log.actionName === f.action) &&
    (f.operator === FILTER_ALL || log.operator === f.operator) &&
    (f.module === FILTER_ALL || log.module === f.module) &&
    (f.result === FILTER_ALL || log.result === f.result) &&
    (f.terminal === FILTER_ALL || log.terminal === f.terminal) &&
    (f.customerId === FILTER_ALL || log.customerId === f.customerId) &&
    (!f.from || at >= new Date(f.from).getTime()) &&
    (!f.to || at < new Date(f.to).getTime() + 86_400_000)
  )
}

/** Summary is optional free text in the field contract; historical text must not crash the sheet. */
export function auditChangeRows(summary: string | undefined): { field: string; before: unknown; after: unknown }[] {
  if (!summary) return []
  try {
    const value = JSON.parse(summary) as { before?: Record<string, unknown>; after?: Record<string, unknown> }
    if (!value || typeof value !== 'object' || (!value.before && !value.after))
      return [{ field: '', before: undefined, after: summary }]
    return [...new Set([...Object.keys(value.before ?? {}), ...Object.keys(value.after ?? {})])]
      .filter((field) => JSON.stringify(value.before?.[field]) !== JSON.stringify(value.after?.[field]))
      .map((field) => ({ field, before: value.before?.[field], after: value.after?.[field] }))
  } catch {
    return [{ field: '', before: undefined, after: summary }]
  }
}
