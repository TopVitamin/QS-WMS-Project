import { returnCreationMethod } from '@/lib/return-list-match'
import { returnReceiptProgress, returnPutawayProgress } from '@/lib/return-derive'
import { ReturnReceiptCloseDialog } from './return-dialogs'
import { Download, Radio, Truck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { createDataColumns, DataTable } from '@/components/biz/data-table'
import { DateRangePickerField } from '@/components/biz/date-range-picker-field'
import { BizCode, CodeName, DateTime, DocNo, Empty, Num, ProgressCell } from '@/components/biz/display'
import { GoodsCell, ListCell, StagedFor } from '@/components/biz/doc-cells'
import { FilterBar, FilterItem } from '@/components/biz/filter-bar'
import { OptionSelect } from '@/components/biz/option-select'
import { PageContainer, Panel } from '@/components/biz/page-container'
import { RowActions } from '@/components/biz/row-actions'
import { StatusBadge, TagLabel } from '@/components/biz/status-badge'
import { StatusTabs } from '@/components/biz/status-tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { returnOrderStatusMeta, returnSourceMeta } from '@/config/status'
import { useIsDomestic, useStagingInsight } from '@/hooks/use-doc-insight'
import { useUrlListState } from '@/hooks/use-url-list-state'
import { codeNameText } from '@/lib/typography'
import { canReceiveReturn, sumReturnLines } from '@/lib/return-derive'
import { emptyReturnListFilters, matchReturn } from '@/lib/return-list-match'
import { useDb, useLookups } from '@/mock/db'
import { isReceiveOpen } from '@/lib/ops-board'
import { useSettings } from '@/stores/settings'
import type { ReturnOrder, ReturnOrderStatus, ReturnSourceType } from '@/types/return'
import { ReturnDeliveryFailedDialog, ReturnForecastDialog } from './return-dialogs'

const STATUSES: ReturnOrderStatus[] = ['PENDING_RECEIVE', 'RECEIVING', 'PUTAWAYING', 'COMPLETED', 'CANCELLED']
const SOURCES: ReturnSourceType[] = ['CUSTOMER', 'PLATFORM', 'DELIVERY_FAILED']

type StatusTab = 'ALL' | 'OPEN' | ReturnOrderStatus
/** OPEN：没收完的（待收货 + 收货中），与工作台「退货收货」同一口径 */
const statusTabs: StatusTab[] = ['ALL', 'OPEN', ...STATUSES]
const inStatusTab = (o: ReturnOrder, tab: string) =>
  tab === 'ALL' || (tab === 'OPEN' ? isReceiveOpen(o.status) : o.status === tab)

export function ReturnListPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const warehouseCode = useSettings((s) => s.warehouseCode)
  const orders = useDb((s) => s.returnOrders)
  const customers = useDb((s) => s.customers)
  const { customerCode, customerName, sku } = useLookups()
  const domestic = useIsDomestic()
  const staging = useStagingInsight('RETURN')
  const list = useUrlListState(emptyReturnListFilters, statusTabs)
  const { draft, setDraft, filters } = list
  const closeReceipt = useDb((s) => s.closeReturnReceipt)
  const operator = useSettings((s) => s.operator)
  const [closeOrder, setCloseOrder] = useState<ReturnOrder>()
  const [forecastOpen, setForecastOpen] = useState(false)
  const [deliveryFailedOpen, setDeliveryFailedOpen] = useState(false)

  const filtered = useMemo(
    () => orders.filter((o) => matchReturn(o, warehouseCode, filters)),
    [filters, orders, warehouseCode],
  )
  const rows = useMemo(() => {
    const base = filtered.filter((o) => inStatusTab(o, list.tab))
    if (list.tab === 'OPEN') return [...base].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    return [...base].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.returnNo.localeCompare(a.returnNo))
  }, [filtered, list.tab])
  const tabItems = statusTabs.map((s) => ({
    value: s,
    label:
      s === 'ALL' ? t('common.all') : s === 'OPEN' ? t('ops.board.openReceive') : t(returnOrderStatusMeta[s].labelKey),
    count: filtered.filter((o) => inStatusTab(o, s)).length,
  }))

  const columns = useMemo(() => {
    const col = createDataColumns<ReturnOrder>()
    const qty = (id: 'planned' | 'received' | 'rejected' | 'putaway', header: string) =>
      col.accessor(
        (o) => {
          if (id === 'planned') return sumReturnLines(o, (l) => l.plannedQty)
          if (id === 'received') return sumReturnLines(o, (l) => l.receivedQty)
          if (id === 'rejected') return sumReturnLines(o, (l) => l.rejectedQty)
          return sumReturnLines(o, (l) => l.putawayQty)
        },
        {
          id,
          header,
          meta: { align: 'right' },
          cell: ({ getValue }) => <Num value={getValue()} />,
        },
      )
    return col.columns([
      col.accessor('returnNo', {
        header: t('return.returnNo'),
        enableHiding: false,
        meta: { pin: 'left' },
        cell: ({ getValue }) => (
          <DocNo
            onClick={() => navigate(`/wms/returns/orders/${getValue()}`, { state: { listSearch: list.listSearch } })}
          >
            {getValue()}
          </DocNo>
        ),
      }),
      col.accessor('status', {
        header: t('common.status'),
        cell: ({ getValue }) => <StatusBadge meta={returnOrderStatusMeta[getValue()]} />,
      }),
      col.accessor('sourceType', {
        header: t('return.sourceType'),
        cell: ({ getValue }) => <TagLabel meta={returnSourceMeta[getValue()]} />,
      }),
      col.accessor('customerId', {
        header: t('common.customer'),
        cell: ({ getValue }) => (
          <CodeName code={customerCode(getValue())} name={customerName(getValue())} className="max-w-52" />
        ),
      }),
      col.display({
        id: 'goods',
        header: t('insight.goods'),
        cell: ({ row }) => (
          <GoodsCell
            lines={row.original.items.map((l) => ({ skuCode: l.skuCode, qty: l.plannedQty }))}
            nameOf={(code) => sku(code, row.original.customerId)?.name}
          />
        ),
      }),
      col.accessor('buyerName', {
        header: t('insight.returnBuyer'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.accessor('trackingNo', {
        header: t('return.trackingNo'),
        cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : <Empty />),
      }),
      col.accessor((o) => sumReturnLines(o, (l) => l.goodQty), {
        id: 'goodDefect',
        header: t('insight.goodDefect'),
        meta: { align: 'right' },
        cell: ({ row }) =>
          sumReturnLines(row.original, (l) => l.receivedQty) ? (
            <span className="tabular-nums">
              <Num value={sumReturnLines(row.original, (l) => l.goodQty)} /> /{' '}
              <Num value={sumReturnLines(row.original, (l) => l.defectQty)} />
            </span>
          ) : (
            <Empty />
          ),
      }),
      col.accessor((o) => staging(o.returnNo).stagingQty, {
        id: 'stagingQty',
        header: t('insight.stagingQty'),
        enableSorting: true,
        meta: { align: 'right' },
        cell: ({ getValue }) => (getValue() ? <Num value={getValue()} /> : <Empty />),
      }),
      col.display({
        id: 'returnStaging',
        header: t('insight.returnStaging'),
        cell: ({ row }) => <ListCell values={staging(row.original.returnNo).stagingCodes} />,
      }),
      col.display({
        id: 'pendingContainers',
        header: t('insight.pendingContainers'),
        cell: ({ row }) => <ListCell values={staging(row.original.returnNo).pendingContainers} />,
      }),
      col.accessor((o) => staging(o.returnNo).oldestSince ?? '', {
        id: 'stagedFor',
        header: t('insight.stagedFor'),
        enableSorting: true,
        cell: ({ getValue }) => <StagedFor since={getValue() || undefined} />,
      }),
      col.accessor('upstreamNo', { header: t('return.upstreamNo') }),
      col.accessor('originalOutboundNo', {
        header: t('return.originalOutboundNo'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.accessor((o) => new Set(o.items.map((line) => line.skuCode)).size, {
        id: 'skuCount',
        header: t('return.columns.skuCount'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      qty('planned', t('return.columns.plannedQty')),
      qty('received', t('return.columns.receivedQty')),
      qty('rejected', t('return.columns.rejectedQty')),
      qty('putaway', t('return.columns.putawayQty')),
      col.display({
        id: 'creationMethod',
        header: t('alignment.creationMethod'),
        cell: ({ row }) => t(`alignment.method${returnCreationMethod(row.original)}`),
      }),
      col.accessor('originalSalesNo', {
        header: t('alignment.originalSalesNo'),
        cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : <Empty />),
      }),
      col.accessor('returnReason', {
        header: t('alignment.returnReason'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.display({
        id: 'receiptProgress',
        header: t('alignment.receiptProgress'),
        cell: ({ row }) => <ProgressCell {...returnReceiptProgress(row.original)} />,
      }),
      col.display({
        id: 'putawayProgress',
        header: t('alignment.putawayProgress'),
        cell: ({ row }) => <ProgressCell {...returnPutawayProgress(row.original)} />,
      }),
      col.accessor('createdAt', {
        header: t('common.createdAt'),
        enableSorting: true,
        sortFn: 'datetime',
        cell: ({ getValue }) => <DateTime value={getValue()} />,
      }),
      col.display({
        id: 'actions',
        header: t('common.actions'),
        meta: { pin: 'right' },
        cell: ({ row }) => (
          <RowActions
            actions={[
              {
                key: 'closeReceipt',
                label: t('return.detail.receiptClose'),
                hidden:
                  row.original.status !== 'RECEIVING' ||
                  Boolean(row.original.receiveClosedAt) ||
                  sumReturnLines(row.original, (l) => l.receivedQty) <= 0,
                onClick: () => setCloseOrder(row.original),
              },
              {
                key: 'receive',
                label: t('return.receive.action'),
                hidden: !canReceiveReturn(row.original),
                onClick: () =>
                  navigate(`/wms/returns/orders/${row.original.returnNo}/receive`, {
                    state: { listSearch: list.listSearch },
                  }),
              },
              {
                key: 'pda',
                label: t('return.receive.openPda'),
                hidden: !canReceiveReturn(row.original),
                onClick: () => navigate(`/pda/return-receive?no=${row.original.returnNo}`),
              },
            ]}
          />
        ),
      }),
    ])
  }, [customerCode, customerName, list.listSearch, navigate, t, sku, staging])

  return (
    <PageContainer
      fill
      title={t('menu.returnOrders')}
      actions={
        <>
          <Button onClick={() => setForecastOpen(true)}>
            <Radio data-icon="inline-start" />
            {t('return.forecast.action')}
          </Button>
          <Button variant="outline" onClick={() => setDeliveryFailedOpen(true)}>
            <Truck data-icon="inline-start" />
            {t('return.deliveryFailed.action')}
          </Button>
          <Button variant="outline" onClick={() => toast.info(t('common.exportMock'))}>
            <Download data-icon="inline-start" />
            {t('common.export')}
          </Button>
        </>
      }
    >
      <Panel className="p-4">
        <FilterBar
          columns={6}
          onSearch={list.search}
          onReset={list.reset}
          advanced={
            <>
              {' '}
              <FilterItem label={t('alignment.returnForecast')}>
                <Input
                  value={draft.upstreamNo}
                  placeholder={t('common.inputPlaceholder')}
                  onChange={(e) => setDraft({ ...draft, upstreamNo: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('alignment.creationMethod')}>
                <OptionSelect
                  allOption
                  value={draft.creationMethod}
                  onValueChange={(v) => setDraft({ ...draft, creationMethod: v })}
                  options={['FORECAST', 'DELIVERY_FAILED'].map((v) => ({ value: v, label: t(`alignment.method${v}`) }))}
                />
              </FilterItem>
              <FilterItem label={t('alignment.returnReason')}>
                <Input
                  value={draft.returnReason}
                  placeholder={t('common.inputPlaceholder')}
                  onChange={(e) => setDraft({ ...draft, returnReason: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('insight.returnBuyer')}>
                <Input
                  value={draft.buyerName}
                  placeholder={t('common.inputPlaceholder')}
                  onChange={(e) => setDraft({ ...draft, buyerName: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('alignment.originalSalesNo')}>
                <Input
                  value={draft.originalSalesNo}
                  placeholder={t('common.inputPlaceholder')}
                  onChange={(e) => setDraft({ ...draft, originalSalesNo: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('alignment.originalOutboundNo')}>
                <Input
                  value={draft.originalOutboundNo}
                  placeholder={t('common.inputPlaceholder')}
                  onChange={(e) => setDraft({ ...draft, originalOutboundNo: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('alignment.originalTrackingNo')}>
                <Input
                  value={draft.originalTrackingNo}
                  placeholder={t('common.inputPlaceholder')}
                  onChange={(e) => setDraft({ ...draft, originalTrackingNo: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('alignment.platformReturnNo')}>
                <Input
                  value={draft.platformReturnNo}
                  placeholder={t('common.inputPlaceholder')}
                  onChange={(e) => setDraft({ ...draft, platformReturnNo: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('alignment.completedAt')}>
                <DateRangePickerField
                  value={{ from: draft.completedFrom, to: draft.completedTo }}
                  onChange={(r) => setDraft({ ...draft, completedFrom: r.from, completedTo: r.to })}
                />
              </FilterItem>{' '}
            </>
          }
        >
          <FilterItem label={t('return.returnNo')}>
            <Input
              value={draft.returnNo}
              placeholder={t('return.filters.returnNoPlaceholder')}
              onChange={(e) => setDraft({ ...draft, returnNo: e.target.value })}
            />
          </FilterItem>
          <FilterItem label={t('return.trackingNo')}>
            <Input
              value={draft.trackingNo}
              placeholder={t('alignment.waybill')}
              onChange={(e) => setDraft({ ...draft, trackingNo: e.target.value })}
            />
          </FilterItem>
          <FilterItem label={t('common.customer')}>
            <OptionSelect
              allOption
              value={draft.customerId}
              onValueChange={(v) => setDraft({ ...draft, customerId: v })}
              options={customers.map((c) => ({ value: c.id, label: codeNameText(c.code, c.name) }))}
            />
          </FilterItem>
          <FilterItem label={t('return.sourceType')}>
            <OptionSelect
              allOption
              value={draft.sourceType}
              onValueChange={(v) => setDraft({ ...draft, sourceType: v })}
              options={SOURCES.map((s) => ({ value: s, label: t(returnSourceMeta[s].labelKey) }))}
            />
          </FilterItem>
          <FilterItem label={t('common.createdAt')}>
            <DateRangePickerField
              value={{ from: draft.createdFrom, to: draft.createdTo }}
              placeholder={t('return.filters.createdRangePlaceholder')}
              onChange={(r) => setDraft({ ...draft, createdFrom: r.from, createdTo: r.to })}
            />
          </FilterItem>
        </FilterBar>
      </Panel>
      <Panel className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <StatusTabs items={tabItems} value={list.tab} onChange={list.setTab} />
        <DataTable
          className="flex-1"
          data={rows}
          columns={columns}
          getRowId={(o) => o.returnNo}
          selectable={false}
          emptyText={t('common.noData')}
          columnsKey={domestic ? 'return-domestic' : 'return-overseas'}
          initialColumnVisibility={{
            skuCount: false,
            upstreamNo: false,
            returnStaging: false,
            putaway: false,
            received: false,
            rejected: false,
            planned: false,
            originalOutboundNo: !domestic,
          }}
        />
      </Panel>
      {forecastOpen && (
        <ReturnForecastDialog
          onClose={() => setForecastOpen(false)}
          onCreated={(no) => navigate(`/wms/returns/orders/${no}`)}
        />
      )}
      {deliveryFailedOpen && (
        <ReturnDeliveryFailedDialog
          onClose={() => setDeliveryFailedOpen(false)}
          onCreated={(no) => navigate(`/wms/returns/orders/${no}`)}
        />
      )}
      {closeOrder && (
        <ReturnReceiptCloseDialog
          order={closeOrder}
          onClose={() => setCloseOrder(undefined)}
          onConfirm={() => {
            const result = closeReceipt({ returnNo: closeOrder.returnNo, operator })
            if (!result.ok) toast.error(t(result.errorKey, result.params))
            else {
              toast.success(t('return.detail.receiptCloseSuccess'))
              setCloseOrder(undefined)
            }
          }}
        />
      )}
    </PageContainer>
  )
}
