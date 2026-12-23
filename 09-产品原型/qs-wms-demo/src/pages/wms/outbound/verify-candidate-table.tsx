import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { createDataColumns, DataTable } from '@/components/biz/data-table'
import { CodeName, DateTime, DocNoTail, Num } from '@/components/biz/display'
import { TagLabel } from '@/components/biz/status-badge'
import { outboundCompositionMeta, outboundTypeMeta } from '@/config/status'
import { orderComposition } from '@/lib/outbound-derive'
import { toVerifyQty } from '@/lib/outbound-verify'
import { openTask, taskOrderNos } from '@/mock/outbound-actions'
import { useDb, useLookups } from '@/mock/db'
import type { OutboundOrder } from '@/types/outbound'

/**
 * 复核工作台未开单时的候选出库单列表；行点击直接打开该单。
 * 只列待复核数量，不列拣货数量（拣多少就复核多少，两个数重复）。
 */
export function VerifyCandidateTable({ orders, onOpen }: { orders: OutboundOrder[]; onOpen: (no: string) => void }) {
  const { t } = useTranslation()
  const { customerCode, customerName } = useLookups()
  const pickTasks = useDb((s) => s.outboundPickTasks)

  /** 拣货完成时间：本单所在拣货任务里最晚的完成时间；仍存在未完成任务时不算拣完 */
  const { pickedAt, pickingOrders } = useMemo(() => {
    const map = new Map<string, string>()
    const picking = new Set<string>()
    pickTasks.forEach((task) => {
      const orderNos = taskOrderNos(task)
      if (openTask(task)) orderNos.forEach((no) => picking.add(no))
      if (!task.completedAt) return
      orderNos.forEach((no) => {
        const prev = map.get(no)
        if (!prev || task.completedAt! > prev) map.set(no, task.completedAt!)
      })
    })
    return { pickedAt: map, pickingOrders: picking }
  }, [pickTasks])

  const rows = useMemo(
    // 先拣完的先复核；还在拣货中的排最后
    () =>
      [...orders].sort((a, b) => {
        const aPicking = pickingOrders.has(a.no)
        const bPicking = pickingOrders.has(b.no)
        if (aPicking !== bPicking) return aPicking ? 1 : -1
        if (aPicking) return a.no.localeCompare(b.no)
        const x = pickedAt.get(a.no)
        const y = pickedAt.get(b.no)
        if (!x || !y) return x ? -1 : y ? 1 : 0
        return x.localeCompare(y) || a.no.localeCompare(b.no)
      }),
    [orders, pickedAt, pickingOrders],
  )

  const columns = useMemo(() => {
    const col = createDataColumns<OutboundOrder>()
    return col.columns([
      col.accessor('no', {
        header: t('outbound.ui.no'),
        meta: { pin: 'left' },
        cell: ({ getValue }) => <DocNoTail value={getValue()} tail={4} className="text-base" />,
      }),
      col.accessor('type', {
        header: t('outbound.ui.type'),
        cell: ({ getValue }) => <TagLabel meta={outboundTypeMeta[getValue()]} />,
      }),
      col.accessor((o) => orderComposition(o), {
        id: 'composition',
        header: t('outbound.ui.composition'),
        cell: ({ getValue }) => <TagLabel meta={outboundCompositionMeta[getValue()]} />,
      }),
      col.accessor('customerId', {
        header: t('outbound.ui.owner'),
        cell: ({ getValue }) => (
          <CodeName code={customerCode(getValue())} name={customerName(getValue())} className="max-w-44" />
        ),
      }),
      col.accessor((o) => new Set(o.items.filter((i) => i.pickedQty > 0).map((i) => i.skuCode)).size, {
        id: 'skuKinds',
        header: t('outbound.ui.stationSkuKinds'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor(toVerifyQty, {
        id: 'toVerify',
        header: t('outbound.ui.stationToVerifyQty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} className="text-lg font-semibold" />,
      }),
      col.accessor((o) => pickedAt.get(o.no), {
        id: 'pickedAt',
        header: t('outbound.ui.stationPickedAt'),
        cell: ({ getValue, row }) =>
          pickingOrders.has(row.original.no) ? (
            <TagLabel tone="orange">{t('outbound.ui.stationStillPicking')}</TagLabel>
          ) : getValue() ? (
            <DateTime value={getValue()!} />
          ) : (
            <TagLabel tone="orange">{t('outbound.ui.stationStillPicking')}</TagLabel>
          ),
      }),
    ])
  }, [customerCode, customerName, pickedAt, pickingOrders, t])

  return (
    <DataTable
      data={rows}
      columns={columns}
      getRowId={(o) => o.no}
      paginate={false}
      showColumnSettings={false}
      selectable={false}
      onRowClick={(o) => onOpen(o.no)}
      emptyText={t('outbound.ui.stationNoCandidates')}
    />
  )
}
