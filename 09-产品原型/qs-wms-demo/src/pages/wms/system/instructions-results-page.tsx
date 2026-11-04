import { useCallback, useMemo } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { createDataColumns, DataTable } from '@/components/biz/data-table'
import { DateRangePickerField } from '@/components/biz/date-range-picker-field'
import { StatusTabs } from '@/components/biz/status-tabs'
import { BizCode, DateTime, DocNo, Empty } from '@/components/biz/display'
import { FilterBar, FilterItem } from '@/components/biz/filter-bar'
import { OptionSelect } from '@/components/biz/option-select'
import { PageContainer, Panel } from '@/components/biz/page-container'
import { StatusBadge } from '@/components/biz/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { outboundMessageStatusMeta, outboundResultStatusMeta, returnSourceMeta } from '@/config/status'
import { useListFilters } from '@/hooks/use-list-filters'
import { FILTER_ALL } from '@/lib/master-data'
import { useDb } from '@/mock/db'
import type { ReturnResult, ReturnSourceType } from '@/types/return'

type MessageKind = 'INBOUND' | 'OUTBOUND' | 'MASTER' | 'RETURN'
type MessageRow = {
  id: string
  at: string
  kind: MessageKind
  action: 'CREATE' | 'CHANGE' | 'CANCEL' | 'PUSH' | 'DELIVERY_FAILED'
  status: 'ACCEPTED' | 'REJECTED'
  refNo: string
  error: string
}

const KINDS: MessageKind[] = ['INBOUND', 'OUTBOUND', 'MASTER', 'RETURN']
const MESSAGE_ACTIONS: MessageRow['action'][] = ['CREATE', 'CHANGE', 'CANCEL', 'PUSH', 'DELIVERY_FAILED']
const MESSAGE_STATUSES: MessageRow['status'][] = ['ACCEPTED', 'REJECTED']
const RESULT_STATUSES: ReturnResult['status'][] = ['SENT', 'FAILED']
const SOURCE_TYPES: ReturnSourceType[] = ['CUSTOMER', 'PLATFORM', 'DELIVERY_FAILED']

interface MessageFilters {
  from: string
  to: string
  kind: string
  action: string
  status: string
  keyword: string
}

interface ResultFilters {
  from: string
  to: string
  returnNo: string
  sourceType: string
  status: string
}

const emptyMessageFilters: MessageFilters = {
  from: '',
  to: '',
  kind: FILTER_ALL,
  action: FILTER_ALL,
  status: FILTER_ALL,
  keyword: '',
}

const emptyResultFilters = (returnNo: string): ResultFilters => ({
  from: '',
  to: '',
  returnNo,
  sourceType: FILTER_ALL,
  status: FILTER_ALL,
})

const inRange = (at: string, from: string, to: string) => {
  const day = at.slice(0, 10)
  if (from && day < from) return false
  if (to && day > to) return false
  return true
}

/**
 * 系统集成 → 指令与结果：上游消息汇总与退货回传结果。
 * 版式按列表页统一：筛选条 + 页签/表格同卡；页签不再单独占一张空卡。
 */
export function InstructionsResultsPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const results = useDb((s) => s.returnResults)
  const inboundMessages = useDb((s) => s.inboundMessages)
  const outboundMessages = useDb((s) => s.outboundMessages)
  const returnMessages = useDb((s) => s.returnMessages)
  const masterMessages = useDb((s) => s.masterMessages)
  const retry = useDb((s) => s.retryReturnResult)
  const simulateFailure = useDb((s) => s.simulateReturnResultFailure)
  const params = new URLSearchParams(location.search)
  const urlReturnNo = params.get('returnNo') ?? ''
  const requestedView = params.get('view')
  const tab =
    requestedView === 'messages' ? 'messages' : requestedView === 'results' || urlReturnNo ? 'results' : 'messages'

  const messageList = useListFilters<MessageFilters>(emptyMessageFilters)
  const resultList = useListFilters<ResultFilters>(emptyResultFilters(urlReturnNo))

  const allMessages = useMemo<MessageRow[]>(() => {
    const inbound: MessageRow[] = inboundMessages.map((m) => ({
      id: `IN-${m.id}`,
      at: m.at,
      kind: 'INBOUND',
      action: m.action,
      status: m.status,
      refNo: m.inboundNo ?? m.upstreamNo,
      error: m.errorKey ? t(m.errorKey, m.params) : '',
    }))
    const outbound: MessageRow[] = outboundMessages.map((m) => ({
      id: `OUT-${m.id}`,
      at: m.at,
      kind: 'OUTBOUND',
      action: m.action,
      status: m.status,
      refNo: m.orderNo ?? m.upstreamNo,
      error: m.errorKey ? t(m.errorKey, m.params) : '',
    }))
    const master: MessageRow[] = masterMessages.map((m) => ({
      id: `MASTER-${m.id}`,
      at: m.at,
      kind: 'MASTER',
      action: 'PUSH',
      status: m.status,
      refNo: m.skuCode ? `${m.ownerCode} / ${m.skuCode}` : m.ownerCode,
      error: m.reason ?? '',
    }))
    const returns: MessageRow[] = (returnMessages ?? []).map((m) => ({
      id: m.id,
      at: m.at,
      kind: 'RETURN',
      action: m.action,
      status: m.status,
      refNo: m.returnNo ?? m.upstreamNo ?? '',
      error: m.errorKey ? t(m.errorKey) : '',
    }))
    return [...inbound, ...outbound, ...master, ...returns].sort((a, b) => b.at.localeCompare(a.at))
  }, [inboundMessages, masterMessages, outboundMessages, returnMessages, t])

  const messageRows = useMemo(() => {
    const f = messageList.filters
    return allMessages.filter((row) => {
      if (!inRange(row.at, f.from, f.to)) return false
      if (f.kind !== FILTER_ALL && row.kind !== f.kind) return false
      if (f.action !== FILTER_ALL && row.action !== f.action) return false
      if (f.status !== FILTER_ALL && row.status !== f.status) return false
      if (f.keyword) {
        const kw = f.keyword.trim().toLowerCase()
        if (!row.id.toLowerCase().includes(kw) && !row.refNo.toLowerCase().includes(kw)) return false
      }
      return true
    })
  }, [allMessages, messageList.filters])

  const resultRows = useMemo(() => {
    const f = resultList.filters
    return [...results]
      .filter((result) => {
        if (!inRange(result.at, f.from, f.to)) return false
        if (f.returnNo && !result.returnNo.toLowerCase().includes(f.returnNo.trim().toLowerCase())) return false
        if (f.sourceType !== FILTER_ALL && result.sourceType !== f.sourceType) return false
        if (f.status !== FILTER_ALL && result.status !== f.status) return false
        return true
      })
      .sort((a, b) => b.at.localeCompare(a.at))
  }, [results, resultList.filters])

  const runAction = useCallback(
    (action: (no: string) => { ok: boolean; errorKey?: string }, no: string, successKey: string) => {
      const result = action(no)
      if (!result.ok) toast.error(t(result.errorKey ?? 'return.error.resultNotFound'))
      else toast.success(t(successKey))
    },
    [t],
  )

  const messageColumns = useMemo(() => {
    const col = createDataColumns<MessageRow>()
    return col.columns([
      col.accessor('id', {
        header: t('integration.messageId'),
        enableSorting: false,
        meta: { pin: 'left', label: t('integration.messageId') },
        cell: ({ getValue }) => <BizCode>{getValue()}</BizCode>,
      }),
      col.accessor('at', {
        header: t('common.createdAt'),
        enableSorting: true,
        sortFn: 'datetime',
        cell: ({ getValue }) => <DateTime value={getValue()} />,
      }),
      col.accessor('kind', {
        header: t('integration.kind'),
        cell: ({ getValue }) =>
          getValue() === 'RETURN' ? t('alignment.returnModule') : t(`integration.kinds.${getValue()}`),
      }),
      col.accessor('action', {
        header: t('integration.action'),
        cell: ({ getValue }) =>
          getValue() === 'DELIVERY_FAILED'
            ? t('alignment.methodDELIVERY_FAILED')
            : t(`integration.actions.${getValue()}`),
      }),
      col.accessor('status', {
        header: t('common.status'),
        cell: ({ getValue }) => <StatusBadge meta={outboundMessageStatusMeta[getValue()]} />,
      }),
      col.accessor('refNo', {
        header: t('integration.refNo'),
        cell: ({ getValue }) => <BizCode>{getValue()}</BizCode>,
      }),
      col.accessor('error', {
        header: t('integration.error'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
    ])
  }, [t])

  const resultColumns = useMemo(() => {
    const col = createDataColumns<ReturnResult>()
    return col.columns([
      col.accessor('at', {
        header: t('common.createdAt'),
        enableSorting: true,
        sortFn: 'datetime',
        cell: ({ getValue }) => <DateTime value={getValue()} />,
      }),
      col.accessor('returnNo', {
        header: t('return.returnNo'),
        cell: ({ getValue }) => (
          <DocNo onClick={() => navigate(`/wms/returns/orders/${getValue()}`)}>{getValue()}</DocNo>
        ),
      }),
      col.accessor('sourceType', {
        header: t('return.sourceType'),
        cell: ({ getValue }) => t(returnSourceMeta[getValue()].labelKey),
      }),
      col.accessor('sourceAssociationNo', {
        header: t('return.forecast.sourceAssociationNo'),
        cell: ({ getValue }) => <BizCode>{getValue()}</BizCode>,
      }),
      col.accessor('items', {
        header: t('return.result.items'),
        enableSorting: false,
        cell: ({ getValue }) => (
          <div className="space-y-1 py-1">
            {getValue().map((item) => {
              const summary = t('return.result.itemSummary', {
                planned: item.plannedQty,
                received: item.receivedQty,
                good: item.goodQty,
                defect: item.defectQty,
                rejected: item.rejectedQty,
                short: item.shortQty,
                putaway: item.putawayQty,
              })
              return (
                <div
                  key={item.skuCode}
                  className="max-w-[22rem] truncate text-xs leading-5"
                  title={`${item.skuCode} ${summary}`}
                >
                  <BizCode>{item.skuCode}</BizCode>
                  <span className="ml-2 text-muted-foreground">{summary}</span>
                </div>
              )
            })}
          </div>
        ),
      }),
      col.accessor('status', {
        header: t('common.status'),
        cell: ({ getValue, row }) => (
          <span className="flex items-center gap-2">
            <StatusBadge meta={outboundResultStatusMeta[getValue()]} />
            <span className="text-xs text-muted-foreground tabular-nums" title={t('return.result.attempts')}>
              × {row.original.attempts}
            </span>
          </span>
        ),
      }),
      col.display({
        id: 'actions',
        header: t('common.actions'),
        meta: { pin: 'right', label: t('common.actions') },
        cell: ({ row }) => {
          const result = row.original
          return result.status === 'FAILED' ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => runAction(retry, result.returnNo, 'return.detail.resultRetried')}
            >
              {t('inbound.upstream.retry')}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => runAction(simulateFailure, result.returnNo, 'return.result.failureSimulated')}
            >
              {t('return.result.simulateFailure')}
            </Button>
          )
        },
      }),
    ])
  }, [navigate, retry, runAction, simulateFailure, t])

  const switchTab = (value: string) => {
    const base =
      value === 'results'
        ? '/wms/system/instructions-results?view=results'
        : '/wms/system/instructions-results?view=messages'
    navigate(urlReturnNo ? `${base}&returnNo=${encodeURIComponent(urlReturnNo)}` : base)
  }

  return (
    <PageContainer
      fill
      title={t('menu.instructionsResults')}
      actions={
        urlReturnNo && tab === 'results' ? (
          <Button
            variant="outline"
            onClick={() => {
              resultList.reset()
              navigate('/wms/system/instructions-results?view=results', { replace: true })
            }}
          >
            {t('return.result.showAll')}
          </Button>
        ) : undefined
      }
    >
      <Panel className="p-4">
        {tab === 'messages' ? (
          <FilterBar columns={6} onSearch={messageList.applySearch} onReset={messageList.reset}>
            <FilterItem label={t('common.createdAt')}>
              <DateRangePickerField
                value={{ from: messageList.draft.from, to: messageList.draft.to }}
                placeholder={t('integration.filters.createdRange')}
                onChange={(range) => messageList.setDraft({ ...messageList.draft, from: range.from, to: range.to })}
              />
            </FilterItem>
            <FilterItem label={t('integration.kind')}>
              <OptionSelect
                allOption
                value={messageList.draft.kind}
                onValueChange={(v) => messageList.setDraft({ ...messageList.draft, kind: v })}
                options={KINDS.map((kind) => ({
                  value: kind,
                  label: kind === 'RETURN' ? t('alignment.returnModule') : t(`integration.kinds.${kind}`),
                }))}
              />
            </FilterItem>
            <FilterItem label={t('integration.action')}>
              <OptionSelect
                allOption
                value={messageList.draft.action}
                onValueChange={(v) => messageList.setDraft({ ...messageList.draft, action: v })}
                options={MESSAGE_ACTIONS.map((action) => ({
                  value: action,
                  label:
                    action === 'DELIVERY_FAILED'
                      ? t('alignment.methodDELIVERY_FAILED')
                      : t(`integration.actions.${action}`),
                }))}
              />
            </FilterItem>
            <FilterItem label={t('common.status')}>
              <OptionSelect
                allOption
                value={messageList.draft.status}
                onValueChange={(v) => messageList.setDraft({ ...messageList.draft, status: v })}
                options={MESSAGE_STATUSES.map((status) => ({
                  value: status,
                  label: t(status === 'ACCEPTED' ? 'integration.accepted' : 'integration.rejected'),
                }))}
              />
            </FilterItem>
            <FilterItem label={t('integration.messageId')}>
              <Input
                value={messageList.draft.keyword}
                placeholder={t('integration.filters.keyword')}
                onChange={(e) => messageList.setDraft({ ...messageList.draft, keyword: e.target.value })}
              />
            </FilterItem>
          </FilterBar>
        ) : (
          <FilterBar columns={6} onSearch={resultList.applySearch} onReset={resultList.reset}>
            <FilterItem label={t('common.createdAt')}>
              <DateRangePickerField
                value={{ from: resultList.draft.from, to: resultList.draft.to }}
                placeholder={t('integration.filters.createdRange')}
                onChange={(range) => resultList.setDraft({ ...resultList.draft, from: range.from, to: range.to })}
              />
            </FilterItem>
            <FilterItem label={t('return.returnNo')}>
              <Input
                value={resultList.draft.returnNo}
                placeholder={t('integration.filters.returnNo')}
                onChange={(e) => resultList.setDraft({ ...resultList.draft, returnNo: e.target.value })}
              />
            </FilterItem>
            <FilterItem label={t('return.sourceType')}>
              <OptionSelect
                allOption
                value={resultList.draft.sourceType}
                onValueChange={(v) => resultList.setDraft({ ...resultList.draft, sourceType: v })}
                options={SOURCE_TYPES.map((source) => ({ value: source, label: t(returnSourceMeta[source].labelKey) }))}
              />
            </FilterItem>
            <FilterItem label={t('common.status')}>
              <OptionSelect
                allOption
                value={resultList.draft.status}
                onValueChange={(v) => resultList.setDraft({ ...resultList.draft, status: v })}
                options={RESULT_STATUSES.map((status) => ({
                  value: status,
                  label: t(outboundResultStatusMeta[status].labelKey),
                }))}
              />
            </FilterItem>
          </FilterBar>
        )}
      </Panel>

      <Panel className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <StatusTabs
          items={[
            { value: 'messages', label: t('integration.tabs.messages'), count: allMessages.length },
            { value: 'results', label: t('integration.tabs.results'), count: results.length },
          ]}
          value={tab}
          onChange={switchTab}
        />
        {tab === 'messages' ? (
          <DataTable
            className="flex-1"
            data={messageRows}
            columns={messageColumns}
            getRowId={(row) => row.id}
            selectable={false}
            emptyText={t('integration.messagesEmpty')}
          />
        ) : (
          <DataTable
            className="flex-1"
            data={resultRows}
            columns={resultColumns}
            getRowId={(result) => `${result.returnNo}-${result.sequence}`}
            selectable={false}
            emptyText={t('return.result.empty')}
          />
        )}
      </Panel>
    </PageContainer>
  )
}
