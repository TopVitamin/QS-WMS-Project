import { useTranslation } from 'react-i18next'
import { Empty } from '@/components/biz/display'
import { TagLabel } from '@/components/biz/status-badge'
import { useNow } from '@/hooks/use-now'
import { formatDateTime } from '@/lib/format'
import { dueTone, orderDue, splitDuration } from '@/lib/fulfillment'
import { useCurrentWarehouse } from '@/stores/settings'
import type { OutboundOrder } from '@/types/outbound'

/** 「3 天 2 小时」「5 小时 20 分」「40 分」 */
export function useDurationText() {
  const { t } = useTranslation()
  return (ms: number) => {
    const { d, h, m } = splitDuration(ms)
    if (d > 0) return t(h > 0 ? 'ops.duration.dayHour' : 'ops.duration.day', { d, h })
    if (h > 0) return t(m > 0 ? 'ops.duration.hourMinute' : 'ops.duration.hour', { h, m })
    return t('ops.duration.minute', { m })
  }
}

/** 出库单履约截止：未出库显示剩余或超时，已出库显示是否按时；不计时的单显示占位符 */
export function DueTag({ order }: { order: OutboundOrder }) {
  const { t } = useTranslation()
  const now = useNow().getTime()
  const warehouse = useCurrentWarehouse()
  const duration = useDurationText()
  const due = orderDue(order, now)
  if (!due) return <Empty />
  const late = due.leftMs < 0
  const text = due.shipped
    ? late
      ? t('ops.due.shippedLate', { time: duration(due.leftMs) })
      : t('ops.due.onTime')
    : t(late ? 'ops.due.overdue' : 'ops.due.left', { time: duration(due.leftMs) })
  return (
    <span
      className="tabular-nums"
      title={t('ops.due.deadlineHint', { time: formatDateTime(due.dueAt, warehouse.timezone), warehouse: warehouse.code })}
    >
      <TagLabel tone={due.shipped && !late ? 'green' : dueTone[due.level]}>{text}</TagLabel>
    </span>
  )
}
