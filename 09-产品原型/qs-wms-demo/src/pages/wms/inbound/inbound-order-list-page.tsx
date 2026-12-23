import { isInboundArrivalMethod } from '@/types/inbound'
import { EMPTY_TEXT } from '@/lib/typography'
import { Download, Radio } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { createDataColumns, DataTable } from '@/components/biz/data-table'
import { DateRangePickerField } from '@/components/biz/date-range-picker-field'
import { BizCode, CodeName, DateTime, DocNo, Empty, Num } from '@/components/biz/display'
import { GoodsCell, ListCell, MeasureText, ServiceTags, StagedFor } from '@/components/biz/doc-cells'
import { FilterBar, FilterItem } from '@/components/biz/filter-bar'
import { PageContainer, Panel } from '@/components/biz/page-container'
import { OptionSelect } from '@/components/biz/option-select'
import { RowActions } from '@/components/biz/row-actions'
import { StatusBadge, TagLabel } from '@/components/biz/status-badge'
import { StatusTabs } from '@/components/biz/status-tabs'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { inboundBizTypeMeta, inboundOrderStatusMeta } from '@/config/status'
import { useIsDomestic, useSkuOf, useStagingInsight } from '@/hooks/use-doc-insight'
import { useInbound } from '@/hooks/use-inbound'
import { useUrlListState } from '@/hooks/use-url-list-state'
import {
  canConfirmReceiptClose,
  canReceiveInbound,
  skuKindCount,
  sumLines,
} from '@/lib/inbound-derive'
import { emptyInboundListFilters, INBOUND_ARRIVAL_METHODS, matchInboundListFilters } from '@/lib/inbound-list-match'
import { measureGoods } from '@/lib/doc-insight'
import { codeNameText } from '@/lib/typography'
import { useDb, useLookups } from '@/mock/db'
import { useSettings } from '@/stores/settings'
import type { InboundBizType, InboundOrder, InboundOrderStatus } from '@/types/wms'
import { isReceiveOpen } from '@/lib/ops-board'
import { InboundMockPushDialog } from './inbound-mock-push-dialog'
import { ReceiptCloseDialog } from './receipt-close-dialog'

type StatusTab = 'ALL' | 'OPEN' | InboundOrderStatus
/** OPEN：没收完的（待收货 + 收货中），与工作台「入库收货」同一口径 */
const statusTabs: StatusTab[] = ['ALL', 'OPEN', 'PENDING_RECEIVE', 'RECEIVING', 'PUTAWAYING', 'COMPLETED', 'CANCELLED']
const bizTypes: InboundBizType[] = ['NORMAL', 'TRANSFER']

const inStatusTab = (o: InboundOrder, tab: StatusTab) =>
  tab === 'ALL' || (tab === 'OPEN' ? isReceiveOpen(o.status) : o.status === tab)

/** 默认收起的列：国内仓先看供应商、采购订单和到车，海外仓先看柜号、运单和箱托 */
const COMMON_HIDDEN = {
  upstreamNo: false,
  skuCount: false,
  rejectedQty: false,
  weight: false,
  volume: false,
  stagingLocation: false,
  usedContainers: false,
  receiptNoticeNo: false,
  deliveryNoteNo: false,
}
const DOMESTIC_HIDDEN = { ...COMMON_HIDDEN, containerNo: false, trackingNos: false }
const OVERSEAS_HIDDEN = { ...COMMON_HIDDEN, supplier: false, purchaseNo: false, arrivalSeq: false, vehicle: false }

export function InboundOrderListPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const warehouseCode = useSettings((s) => s.warehouseCode)
  const warehouseMasters = useDb((s) => s.warehouseMasters)
  const { inbounds, customers, confirmReceiptClose, mockPushInboundInstruction } = useInbound()
  const { customerCode, customerName, sku } = useLookups()
  const domestic = useIsDomestic()
  const staging = useStagingInsight('INBOUND')
  const skuOf = useSkuOf()
  const list = useUrlListState(emptyInboundListFilters, statusTabs, {
    customerId: 'customer',
    upstreamNo: 'upstream',
    containerNo: 'container',
    trackingNo: 'tracking',
  })
  const { filters, tab, draft, setDraft } = list
  const [mockOpen, setMockOpen] = useState(false)
  const [closeOrder, setCloseOrder] = useState<InboundOrder>()

  const warehouseRows = useMemo(
    () => inbounds.filter((o) => o.warehouseCode === warehouseCode),
    [inbounds, warehouseCode],
  )

  const filtered = useMemo(
    () => inbounds.filter((o) => matchInboundListFilters(o, warehouseCode, filters)),
    [inbounds, warehouseCode, filters],
  )

  const rows = useMemo(() => {
    const base = filtered.filter((o) => inStatusTab(o, tab))
    /** 默认排序：创建时间降序；看没收完的单时，等得最久的在前 */
    return [...base].sort((a, b) =>
      tab === 'OPEN' ? a.createdAt.localeCompare(b.createdAt) : b.createdAt.localeCompare(a.createdAt),
    )
  }, [filtered, tab])

  const tabItems = statusTabs.map((s) => ({
    value: s,
    label: s === 'ALL' ? t('common.all') : s === 'OPEN' ? t('ops.board.openReceive') : t(inboundOrderStatusMeta[s].labelKey),
    count: filtered.filter((o) => inStatusTab(o, s)).length,
  }))

  const warehouseLabel = warehouseMasters.find((w) => w.code === warehouseCode)?.name ?? warehouseCode

  const openReceiptClose = useCallback(
    (order: InboundOrder) => {
      if (!canConfirmReceiptClose(order)) {
        toast.error(t('inbound.receiptCloseStale'))
        return
      }
      setCloseOrder(order)
    },
    [t],
  )

  const orderMeasure = useCallback(
    (o: InboundOrder) =>
      measureGoods(
        o.items.map((l) => ({ skuCode: l.skuCode, qty: l.plannedQty })),
        o.customerId,
        skuOf,
      ),
    [skuOf],
  )

  const columns = useMemo(() => {
    const col = createDataColumns<InboundOrder>()
    return col.columns([
      col.accessor('inboundNo', {
        header: t('inbound.inboundNo'),
        enableHiding: false,
        enableSorting: true,
        meta: { pin: 'left' },
        cell: ({ getValue }) => (
          <DocNo
            onClick={() => navigate(`/wms/inbound/orders/${getValue()}`, { state: { listSearch: list.listSearch } })}
          >
            {getValue()}
          </DocNo>
        ),
      }),
      col.accessor('status', {
        header: t('common.status'),
        enableSorting: false,
        cell: ({ getValue }) => <StatusBadge meta={inboundOrderStatusMeta[getValue()]} />,
      }),
      col.accessor('customerId', {
        header: t('common.customer'),
        enableSorting: false,
        cell: ({ getValue }) => (
          <CodeName code={customerCode(getValue())} name={customerName(getValue())} className="max-w-52" />
        ),
      }),
      col.accessor('bizType', {
        header: t('inbound.bizType'),
        enableSorting: false,
        cell: ({ getValue }) => <TagLabel meta={inboundBizTypeMeta[getValue()]} />,
      }),
      col.accessor('upstreamNo', {
        header: t('inbound.upstreamNo'),
        enableSorting: false,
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
      col.accessor((o) => o.supply?.supplierName ?? '', {
        id: 'supplier',
        header: t('insight.supplier'),
        cell: ({ row }) =>
          row.original.supply ? (
            <CodeName code={row.original.supply.supplierCode} name={row.original.supply.supplierName} className="max-w-52" />
          ) : (
            <Empty />
          ),
      }),
      col.accessor((o) => o.supply?.purchaseNo ?? '', {
        id: 'purchaseNo',
        header: t('insight.purchaseNo'),
        cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : <Empty />),
      }),
      col.accessor((o) => o.supply?.receiptNoticeNo ?? '', {
        id: 'receiptNoticeNo',
        header: t('insight.receiptNoticeNo'),
        cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : <Empty />),
      }),
      col.accessor((o) => o.supply?.arrivalSeq ?? 0, {
        id: 'arrivalSeq',
        header: t('insight.arrivalSeq'),
        cell: ({ getValue }) => (getValue() ? t('insight.arrivalSeqValue', { seq: getValue() }) : <Empty />),
      }),
      col.accessor((o) => o.supply?.deliveryNoteNo ?? '', {
        id: 'deliveryNoteNo',
        header: t('insight.deliveryNoteNo'),
        cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : <Empty />),
      }),
      col.accessor((o) => [o.supply?.vehicleNo, o.supply?.driverName].filter(Boolean).join(' · '), {
        id: 'vehicle',
        header: t('insight.vehicle'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.accessor((o) => skuKindCount(o), {
        id: 'skuCount',
        header: t('inbound.skuCount'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor((o) => sumLines(o, (l) => l.receivedQty), {
        id: 'receivedOfPlanned',
        header: t('inbound.receivedOfPlanned'),
        meta: { align: 'right' },
        cell: ({ row }) => {
          const received = sumLines(row.original, (l) => l.receivedQty)
          const planned = sumLines(row.original, (l) => l.plannedQty)
          return (
            <span className="tabular-nums">
              <Num value={received} /> / <Num value={planned} />
            </span>
          )
        },
      }),
      col.accessor((o) => sumLines(o, (l) => l.putawayQty), {
        id: 'putawayOfReceived',
        header: t('inbound.putawayOfReceived'),
        meta: { align: 'right' },
        cell: ({ row }) => {
          const putaway = sumLines(row.original, (l) => l.putawayQty)
          const received = sumLines(row.original, (l) => l.receivedQty)
          if (received === 0) return <span className="text-muted-foreground">{EMPTY_TEXT}</span>
          return (
            <span className="tabular-nums">
              <Num value={putaway} /> / <Num value={received} />
            </span>
          )
        },
      }),
      col.accessor((o) => sumLines(o, (l) => l.rejectedQty), {
        id: 'rejectedQty',
        header: t('inbound.rejectedQty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('arrivalMethod', {
        header: t('alignment.arrivalMethod'),
        cell: ({ row }) =>
          isInboundArrivalMethod(row.original.arrivalMethod)
            ? t(`enum.arrivalMethod.${row.original.arrivalMethod}`)
            : EMPTY_TEXT,
      }),
      col.accessor((o) => o.containerNo ?? '', {
        id: 'containerNo',
        header: t('insight.containerWithSize'),
        cell: ({ row }) =>
          row.original.containerNo ? (
            <span className="inline-flex items-baseline gap-1.5">
              <BizCode>{row.original.containerNo}</BizCode>
              {row.original.containerSize && (
                <span className="text-muted-foreground">{row.original.containerSize}</span>
              )}
            </span>
          ) : (
            <Empty />
          ),
      }),
      col.display({
        id: 'trackingNos',
        header: t('inbound.trackingNos'),
        cell: ({ row }) => <ListCell values={(row.original.trackingNos ?? '').split(/\s+/).filter(Boolean)} />,
      }),
      col.accessor((o) => o.expectedCartons ?? 0, {
        id: 'cartonsPallets',
        header: t('insight.cartonsPallets'),
        meta: { align: 'right' },
        cell: ({ row }) => (
          <span className="tabular-nums">
            {row.original.expectedCartons ?? EMPTY_TEXT} / {row.original.expectedPallets ?? EMPTY_TEXT}
          </span>
        ),
      }),
      col.display({
        id: 'weight',
        header: t('insight.weight'),
        meta: { align: 'right' },
        cell: ({ row }) => <MeasureText measure={orderMeasure(row.original)} field="weight" />,
      }),
      col.display({
        id: 'volume',
        header: t('insight.volume'),
        meta: { align: 'right' },
        cell: ({ row }) => <MeasureText measure={orderMeasure(row.original)} field="volume" />,
      }),
      col.display({
        id: 'serviceRequests',
        header: t('insight.serviceRequests'),
        cell: ({ row }) => <ServiceTags value={row.original.serviceRequests} />,
      }),
      col.display({
        id: 'stagingLocation',
        header: t('insight.stagingLocation'),
        cell: ({ row }) => <ListCell values={staging(row.original.inboundNo).stagingCodes} />,
      }),
      col.accessor((o) => staging(o.inboundNo).stagingQty, {
        id: 'stagingQty',
        header: t('insight.stagingQty'),
        enableSorting: true,
        meta: { align: 'right' },
        cell: ({ getValue }) => (getValue() ? <Num value={getValue()} /> : <Empty />),
      }),
      col.display({
        id: 'usedContainers',
        header: t('insight.usedContainers'),
        cell: ({ row }) => <ListCell values={staging(row.original.inboundNo).usedContainers} />,
      }),
      col.display({
        id: 'pendingContainers',
        header: t('insight.pendingContainers'),
        cell: ({ row }) => <ListCell values={staging(row.original.inboundNo).pendingContainers} />,
      }),
      col.accessor((o) => staging(o.inboundNo).oldestSince ?? '', {
        id: 'stagedFor',
        header: t('insight.stagedFor'),
        enableSorting: true,
        cell: ({ getValue }) => <StagedFor since={getValue() || undefined} />,
      }),
      col.accessor('etaAt', {
        header: t('alignment.etaAt'),
        enableSorting: true,
        sortFn: 'datetime',
        cell: ({ row }) => <DateTime value={row.original.etaAt} />,
      }),
      col.accessor('firstArrivalAt', {
        header: t('alignment.firstArrivalAt'),
        enableSorting: true,
        sortFn: 'datetime',
        cell: ({ row }) => <DateTime value={row.original.firstArrivalAt} />,
      }),
      col.accessor('completedAt', {
        header: t('alignment.completedAt'),
        enableSorting: true,
        sortFn: 'datetime',
        cell: ({ row }) => <DateTime value={row.original.completedAt} />,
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
        enableHiding: false,
        meta: { pin: 'right' },
        cell: ({ row }) => {
          const o = row.original
          const canReceive = canReceiveInbound(o)
          const listSearch = list.listSearch
          // 横排、最多露 2 个；三个都可用时「PDA 收货」收进「更多」
          return (
            <RowActions
              actions={[
                {
                  key: 'receive',
                  label: t('inbound.receive.action'),
                  hidden: !canReceive,
                  onClick: () => navigate(`/wms/inbound/orders/${o.inboundNo}/receive`, { state: { listSearch } }),
                },
                {
                  key: 'close',
                  label: t('inbound.receiptClose'),
                  hidden: !canConfirmReceiptClose(o),
                  onClick: () => openReceiptClose(o),
                },
                {
                  key: 'pda',
                  label: t('inbound.openPdaReceive'),
                  hidden: !canReceive,
                  onClick: () => navigate('/pda/receive', { state: { inboundNo: o.inboundNo } }),
                },
              ]}
            />
          )
        },
      }),
    ])
  }, [t, customerCode, customerName, navigate, openReceiptClose, list.listSearch, sku, staging, orderMeasure])

  return (
    <PageContainer
      fill
      title={t('menu.inboundOrders')}
      actions={
        <>
          <Button variant="outline" onClick={() => toast.info(t('common.exportMock'))}>
            <Download data-icon="inline-start" />
            {t('common.export')}
          </Button>
          <Button variant="outline" onClick={() => setMockOpen(true)}>
            <Radio data-icon="inline-start" />
            {t('inbound.mockPush')}
          </Button>
        </>
      }
    >
      {warehouseRows.length === 0 && (
        <Alert className="border-warning/40 bg-warning/5">
          <AlertTitle>{t('inbound.emptyWarehouseTitle')}</AlertTitle>
          <AlertDescription>{t('inbound.emptyWarehouseHint', { warehouse: warehouseLabel })}</AlertDescription>
        </Alert>
      )}

      <Panel className="p-4">
        <FilterBar
          columns={6}
          onSearch={list.search}
          onReset={list.reset}
          advanced={
            <>
              <FilterItem label={t('alignment.messageSource')}>
                <Input
                  value={draft.messageSource}
                  placeholder={t('common.inputPlaceholder')}
                  onChange={(e) => setDraft({ ...draft, messageSource: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('alignment.cartonMark')}>
                <Input
                  value={draft.cartonMark}
                  placeholder={t('common.inputPlaceholder')}
                  onChange={(e) => setDraft({ ...draft, cartonMark: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('alignment.lineStatus')}>
                <OptionSelect
                  allOption
                  value={draft.lineStatus}
                  onValueChange={(v) => setDraft({ ...draft, lineStatus: v })}
                  options={statusTabs
                    .filter((s) => s !== 'ALL' && s !== 'OPEN')
                    .map((s) => ({ value: s, label: t(inboundOrderStatusMeta[s].labelKey) }))}
                />
              </FilterItem>
              <FilterItem label={t('inbound.arrivalMethod')}>
                <OptionSelect
                  allOption
                  value={draft.arrivalMethod}
                  onValueChange={(v) => setDraft({ ...draft, arrivalMethod: v })}
                  options={INBOUND_ARRIVAL_METHODS.map((m) => ({ value: m, label: t(`enum.arrivalMethod.${m}`) }))}
                />
              </FilterItem>
              <FilterItem label={t('inbound.containerNo')}>
                <Input
                  value={draft.containerNo}
                  placeholder={t('inbound.filters.containerNoPlaceholder')}
                  onChange={(e) => setDraft({ ...draft, containerNo: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('inbound.trackingNos')}>
                <Input
                  value={draft.trackingNo}
                  placeholder={t('inbound.filters.trackingNoPlaceholder')}
                  onChange={(e) => setDraft({ ...draft, trackingNo: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('insight.supplier')}>
                <Input
                  value={draft.supplier}
                  placeholder={t('common.inputPlaceholder')}
                  onChange={(e) => setDraft({ ...draft, supplier: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('insight.purchaseNo')}>
                <Input
                  value={draft.purchaseNo}
                  placeholder={t('insight.purchaseFilterHint')}
                  onChange={(e) => setDraft({ ...draft, purchaseNo: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('insight.vehicleNo')}>
                <Input
                  value={draft.vehicleNo}
                  placeholder={t('common.inputPlaceholder')}
                  onChange={(e) => setDraft({ ...draft, vehicleNo: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('alignment.etaAt')}>
                <DateRangePickerField
                  value={{ from: draft.etaFrom, to: draft.etaTo }}
                  placeholder={t('inbound.filters.createdRangePlaceholder')}
                  onChange={(range) => setDraft({ ...draft, etaFrom: range.from, etaTo: range.to })}
                />
              </FilterItem>
              <FilterItem label={t('inbound.completedAt')}>
                <DateRangePickerField
                  value={{ from: draft.completedFrom, to: draft.completedTo }}
                  placeholder={t('inbound.filters.completedRangePlaceholder')}
                  onChange={(range) => setDraft({ ...draft, completedFrom: range.from, completedTo: range.to })}
                />
              </FilterItem>
            </>
          }
        >
          <FilterItem label={t('inbound.inboundNo')}>
            <Input
              value={draft.inboundNo}
              placeholder={t('inbound.filters.inboundNoPlaceholder')}
              onChange={(e) => setDraft({ ...draft, inboundNo: e.target.value })}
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
          <FilterItem label={t('inbound.bizType')}>
            <OptionSelect
              allOption
              value={draft.bizType}
              onValueChange={(v) => setDraft({ ...draft, bizType: v })}
              options={bizTypes.map((b) => ({ value: b, label: t(inboundBizTypeMeta[b].labelKey) }))}
            />
          </FilterItem>
          <FilterItem label={t('inbound.upstreamNo')}>
            <Input
              value={draft.upstreamNo}
              placeholder={t('inbound.filters.upstreamNoPlaceholder')}
              onChange={(e) => setDraft({ ...draft, upstreamNo: e.target.value })}
            />
          </FilterItem>
          <FilterItem label={t('common.createdAt')}>
            <DateRangePickerField
              value={{ from: draft.createdFrom, to: draft.createdTo }}
              placeholder={t('inbound.filters.createdRangePlaceholder')}
              onChange={(range) => setDraft({ ...draft, createdFrom: range.from, createdTo: range.to })}
            />
          </FilterItem>
        </FilterBar>
      </Panel>

      <Panel className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <StatusTabs items={tabItems} value={tab} onChange={list.setTab} />
        <DataTable
          className="flex-1"
          data={rows}
          columns={columns}
          getRowId={(o) => o.inboundNo}
          selectable={false}
          columnsKey={domestic ? 'inbound-domestic' : 'inbound-overseas'}
          initialColumnVisibility={domestic ? DOMESTIC_HIDDEN : OVERSEAS_HIDDEN}
        />
      </Panel>

      <InboundMockPushDialog
        open={mockOpen}
        onClose={() => setMockOpen(false)}
        onSubmit={(input) => {
          const res = mockPushInboundInstruction(input)
          if (!res.ok) {
            toast.error(t(res.errorKey))
            return
          }
          toast.success(t('inbound.mockPushSuccess', { no: res.inboundNo }))
          setMockOpen(false)
        }}
      />

      <ReceiptCloseDialog
        order={closeOrder}
        onClose={() => setCloseOrder(undefined)}
        onConfirm={() => {
          if (!closeOrder) return
          const res = confirmReceiptClose(closeOrder.inboundNo)
          if (!res.ok) toast.error(t(res.errorKey))
          else toast.success(t('inbound.receiptCloseSuccess'))
          setCloseOrder(undefined)
        }}
      />
    </PageContainer>
  )
}
