import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { createDataColumns, DataTable } from '@/components/biz/data-table'
import { BizCode, DateTime, DocNo, Empty } from '@/components/biz/display'
import { FilterBar, FilterItem } from '@/components/biz/filter-bar'
import { OptionSelect } from '@/components/biz/option-select'
import { PageContainer, Panel } from '@/components/biz/page-container'
import { RowActions } from '@/components/biz/row-actions'
import { StatusBadge } from '@/components/biz/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { outboundMessageStatusMeta } from '@/config/status'
import { useListFilters } from '@/hooks/use-list-filters'
import { FILTER_ALL } from '@/lib/master-data'
import { useDb } from '@/mock/db'
import type { OutboundCommand, OutboundMessage } from '@/types/outbound'
import { useOutboundRun } from './use-outbound-action'

interface Filters {
  id: string
  orderNo: string
  status: string
  action: string
}

const emptyFilters: Filters = { id: '', orderNo: '', status: FILTER_ALL, action: FILTER_ALL }

const ACTIONS: OutboundMessage['action'][] = ['CREATE', 'CHANGE', 'CANCEL']
const STATUSES: OutboundMessage['status'][] = ['ACCEPTED', 'REJECTED']

function matchMessage(m: OutboundMessage, filters: Filters): boolean {
  if (filters.id && !m.id.toLowerCase().includes(filters.id.trim().toLowerCase())) return false
  if (filters.orderNo && !(m.orderNo ?? '').toLowerCase().includes(filters.orderNo.trim().toLowerCase())) return false
  if (filters.status !== FILTER_ALL && m.status !== filters.status) return false
  if (filters.action !== FILTER_ALL && m.action !== filters.action) return false
  return true
}

/**
 * 指令处理记录：上游下发消息的受理结果，可按原消息重发。
 * 以前是出库单列表里的 1024 弹窗；带筛选、分页和行操作，按规范改为独立列表页。
 */
export function OutboundMessagesPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const messages = useDb((s) => s.outboundMessages)
  const { filters, draft, setDraft, applySearch, reset } = useListFilters(emptyFilters)
  const run = useOutboundRun()

  const rows = useMemo(
    () =>
      messages
        .filter((m) => matchMessage(m, filters))
        .slice()
        .reverse(),
    [messages, filters],
  )

  const columns = useMemo(() => {
    const col = createDataColumns<OutboundMessage>()
    const replay = (m: OutboundMessage) => {
      try {
        return JSON.parse(m.fingerprint) as OutboundCommand
      } catch {
        return undefined
      }
    }
    return col.columns([
      col.accessor('id', {
        header: t('outbound.ui.messageId'),
        enableSorting: false,
        meta: { pin: 'left', label: t('outbound.ui.messageId') },
        cell: ({ getValue }) => <BizCode>{getValue()}</BizCode>,
      }),
      col.accessor('upstreamNo', {
        header: t('outbound.ui.upstream'),
        enableSorting: false,
        cell: ({ getValue }) => <BizCode>{getValue()}</BizCode>,
      }),
      col.accessor('action', {
        header: t('outbound.action'),
        enableSorting: false,
        cell: ({ getValue }) => t(`outbound.actions.${getValue()}`),
      }),
      col.accessor('status', {
        header: t('common.status'),
        enableSorting: false,
        cell: ({ getValue }) => <StatusBadge meta={outboundMessageStatusMeta[getValue()]} />,
      }),
      col.accessor('orderNo', {
        header: t('outbound.ui.no'),
        enableSorting: false,
        cell: ({ getValue }) => {
          const no = getValue()
          return no ? <DocNo onClick={() => navigate(`/wms/outbound/orders/${no}`)}>{no}</DocNo> : <Empty />
        },
      }),
      col.accessor('errorKey', {
        header: t('outbound.failure'),
        enableSorting: false,
        cell: ({ row }) => (row.original.errorKey ? t(row.original.errorKey, row.original.params) : <Empty />),
      }),
      col.accessor('at', {
        header: t('outbound.ui.time'),
        enableSorting: true,
        sortFn: 'datetime',
        meta: { label: t('outbound.ui.time') },
        cell: ({ getValue }) => <DateTime value={getValue()} />,
      }),
      col.display({
        id: 'actions',
        header: t('common.actions'),
        enableSorting: false,
        enableHiding: false,
        meta: { pin: 'right', label: t('common.actions') },
        cell: ({ row }) => {
          const command = replay(row.original)
          return command ? (
            <RowActions actions={[{ key: 'resend', label: t('outbound.resend'), onClick: () => run(command) }]} />
          ) : null
        },
      }),
    ])
  }, [navigate, run, t])

  return (
    <PageContainer
      fill
      title={t('outbound.ui.messages')}
      description={t('outbound.messageNotice')}
      actions={
        <Button variant="outline" asChild>
          <Link to="/wms/outbound/orders">{t('outbound.ui.backToList')}</Link>
        </Button>
      }
    >
      <Panel className="p-4">
        <FilterBar columns={6} onSearch={applySearch} onReset={reset}>
          <FilterItem label={t('outbound.ui.messageId')}>
            <Input
              value={draft.id}
              placeholder={t('common.inputPlaceholder')}
              onChange={(e) => setDraft({ ...draft, id: e.target.value })}
            />
          </FilterItem>
          <FilterItem label={t('outbound.ui.no')}>
            <Input
              value={draft.orderNo}
              placeholder={t('outbound.ui.no')}
              onChange={(e) => setDraft({ ...draft, orderNo: e.target.value })}
            />
          </FilterItem>
          <FilterItem label={t('common.status')}>
            <OptionSelect
              allOption
              value={draft.status}
              onValueChange={(v) => setDraft({ ...draft, status: v })}
              options={STATUSES.map((s) => ({ value: s, label: t(outboundMessageStatusMeta[s].labelKey) }))}
            />
          </FilterItem>
          <FilterItem label={t('outbound.action')}>
            <OptionSelect
              allOption
              value={draft.action}
              onValueChange={(v) => setDraft({ ...draft, action: v })}
              options={ACTIONS.map((a) => ({ value: a, label: t(`outbound.actions.${a}`) }))}
            />
          </FilterItem>
        </FilterBar>
      </Panel>

      <Panel className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <DataTable data={rows} columns={columns} getRowId={(m) => m.id} selectable={false} pageSize={20} />
      </Panel>
    </PageContainer>
  )
}
