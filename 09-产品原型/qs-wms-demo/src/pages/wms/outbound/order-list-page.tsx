import { toneTextClass } from '@/lib/tone-styles'
import { EMPTY_TEXT } from '@/lib/typography'
import { orderWaybills } from '@/lib/outbound-list-match'
import { orderAllocationTotals } from '@/lib/outbound-derive'
import { useInventoryState } from '@/hooks/use-inventory-state'
import { Download } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { createDataColumns, DataTable } from '@/components/biz/data-table'
import { DateRangePickerField } from '@/components/biz/date-range-picker-field'
import { DueTag } from '@/components/biz/due-tag'
import { BizCode, CodeName, DateTime, DocNo, Empty, Num } from '@/components/biz/display'
import { GoodsCell, ListCell, MeasureText, PackedText, ServiceTags, StagedFor } from '@/components/biz/doc-cells'
import { FilterBar, FilterItem } from '@/components/biz/filter-bar'
import { OptionSelect } from '@/components/biz/option-select'
import { PageContainer, Panel } from '@/components/biz/page-container'
import { StatusBadge, TagLabel } from '@/components/biz/status-badge'
import { StatusTabs } from '@/components/biz/status-tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { outboundCompositionMeta, outboundStatusMeta, outboundTypeMeta } from '@/config/status'
import { measureGoods } from '@/lib/doc-insight'
import { compareByDue, ORDER_FOCUS, orderDueAt } from '@/lib/fulfillment'
import { FILTER_ALL } from '@/lib/master-data'
import { useIsDomestic, useOutboundInsight, useSkuOf } from '@/hooks/use-doc-insight'
import { useUrlListState } from '@/hooks/use-url-list-state'
import { orderComposition, orderTotals } from '@/lib/outbound-derive'
import { emptyOrderListFilters, matchOrder } from '@/lib/outbound-list-match'
import { codeNameText } from '@/lib/typography'
import { useDb, useLookups } from '@/mock/db'
import { useSettings } from '@/stores/settings'
import { DELIVERY_MODES, SALES_PLATFORMS, type OutboundOrder, type OutboundStatus } from '@/types/outbound'
import { OutboundMockDialog } from './mock-dialog'
import { WaveRuleTestSheet } from '@/pages/wms/rules/wave-rule-test-sheet'
import { executeWaveRulePlan } from '@/lib/wave-rule-run'
import type { SimulatedWave } from '@/lib/wave-rule'
import { outboundTypes } from './outbound-helpers'
import { useOutboundRun } from './use-outbound-action'

const ORDER_PARAM_NAMES = { customerId: 'customer' } as const

const STATUSES: OutboundStatus[] = [
  'PENDING_HANDLE',
  'PENDING_PICK',
  'PENDING_VERIFY',
  'PENDING_SHIPMENT',
  'SHIPPED',
  'CANCELLED',
]
const canWave = (o: OutboundOrder) => o.type === 'B2C' && o.status === 'PENDING_HANDLE'
const canOrganizePick = (o: OutboundOrder) => o.status === 'PENDING_HANDLE'

/** 默认收起的列：国内仓先看客户、销售订单和提货，海外仓先看平台店铺、目的地和单品／多品 */
const COMMON_HIDDEN = {
  source: false,
  recipient: false,
  phone: false,
  upstreamNo: false,
  reserved: false,
  carrier: false,
  platformShipmentNo: false,
  volume: false,
  outboundStaging: false,
  picker: false,
}
const DOMESTIC_HIDDEN = {
  ...COMMON_HIDDEN,
  composition: false,
  waveNo: false,
  platformStore: false,
  expectedArrival: false,
}
const OVERSEAS_HIDDEN = {
  ...COMMON_HIDDEN,
  buyer: false,
  salesNo: false,
  shipment: false,
  deliveryMode: false,
  appointment: false,
  pickup: false,
}

/** 出库单列表：待处理单可勾选；工具栏按单生成任务或组波批量拣货 */
export function OutboundOrderListPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const warehouseCode = useSettings((s) => s.warehouseCode)
  const inventoryState = useInventoryState()
  const verifications = useDb((s) => s.outboundVerifications)
  const handovers = useDb((s) => s.outboundHandovers)
  const orders = useDb((s) => s.outboundOrders)
  const tasks = useDb((s) => s.outboundPickTasks)
  const outboundWaves = useDb((s) => s.outboundWaves)
  const waveByOrder = useMemo(
    () =>
      new Map(
        outboundWaves
          .filter((wave) => wave.status !== 'CANCELLED')
          .flatMap((wave) => wave.members.map((no) => [no, wave.no] as const)),
      ),
    [outboundWaves],
  )
  const [ruleRun, setRuleRun] = useState<{ orderNos?: string[] }>()
  const customers = useDb((s) => s.customers)
  const channelMasters = useDb((s) => s.channelMasters)
  const carrierMasters = useDb((s) => s.carrierMasters)
  const { customerCode, customerName, sku } = useLookups()
  const channelByCode = useMemo(() => new Map(channelMasters.map((c) => [c.code, c])), [channelMasters])
  const carrierByCode = useMemo(() => new Map(carrierMasters.map((c) => [c.code, c])), [carrierMasters])
  const run = useOutboundRun()
  const list = useUrlListState(emptyOrderListFilters, STATUSES, ORDER_PARAM_NAMES)
  const [dialog, setDialog] = useState<'CREATE' | 'MANUAL'>()
  const [selected, setSelected] = useState<OutboundOrder[]>([])

  const filtered = useMemo(
    () =>
      orders.filter((o) =>
        matchOrder(o, warehouseCode, list.filters, { channels: channelMasters, verifications, handovers, tasks }),
      ),
    [orders, warehouseCode, list.filters, channelMasters, verifications, handovers, tasks],
  )
  const rows = useMemo(() => {
    const base = list.tab === 'ALL' ? filtered : filtered.filter((o) => o.status === list.tab)
    // 从「重点关注」进来就是要赶单，先到期的排前面；平时仍按创建时间倒序
    if (list.filters.focus !== FILTER_ALL) return [...base].sort(compareByDue)
    return [...base].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.no.localeCompare(a.no))
  }, [filtered, list.tab, list.filters.focus])
  const tabItems = (['ALL', ...STATUSES] as const).map((s) => ({
    value: s,
    label: s === 'ALL' ? t('common.all') : t(outboundStatusMeta[s].labelKey),
    count: s === 'ALL' ? filtered.length : filtered.filter((o) => o.status === s).length,
  }))

  const listSearch = list.listSearch
  const domestic = useIsDomestic()
  const insight = useOutboundInsight()
  const skuOf = useSkuOf()
  const orderMeasure = useCallback(
    (o: OutboundOrder) =>
      measureGoods(
        o.items.map((l) => ({ skuCode: l.skuCode, qty: l.demandQty })),
        o.customerId,
        skuOf,
      ),
    [skuOf],
  )
  const columns = useMemo(() => {
    const col = createDataColumns<OutboundOrder>()
    const qty = (
      id: 'demand' | 'reserved' | 'shortage' | 'waiting' | 'picked' | 'verified' | 'shipped',
      header: string,
    ) =>
      col.accessor((o) => orderTotals(o)[id] ?? -1, {
        id,
        header,
        enableSorting: true,
        meta: { align: 'right' },
        cell: ({ getValue }) => (getValue() < 0 ? <Empty /> : <Num value={getValue()} />),
      })
    return col.columns([
      col.accessor('no', {
        header: t('outbound.ui.no'),
        enableHiding: false,
        meta: { pin: 'left' },
        cell: ({ getValue }) => (
          <DocNo onClick={() => navigate(`/wms/outbound/orders/${getValue()}`, { state: { listSearch } })}>
            {getValue()}
          </DocNo>
        ),
      }),
      col.accessor('status', {
        header: t('common.status'),
        cell: ({ getValue }) => <StatusBadge meta={outboundStatusMeta[getValue()]} />,
      }),
      col.accessor((o) => orderDueAt(o) ?? Number.MAX_SAFE_INTEGER, {
        id: 'due',
        header: t('ops.due.column'),
        enableSorting: true,
        cell: ({ row }) => <DueTag order={row.original} />,
      }),
      col.accessor((o) => waveByOrder.get(o.no), {
        id: 'waveNo',
        header: t('outbound.ui.waveNo'),
        cell: ({ getValue }) => {
          const waveNo = getValue()
          return waveNo ? <DocNo onClick={() => navigate(`/wms/outbound/waves/${waveNo}`)}>{waveNo}</DocNo> : <Empty />
        },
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
      col.display({
        id: 'goods',
        header: t('insight.goods'),
        cell: ({ row }) => (
          <GoodsCell
            lines={row.original.items.map((l) => ({ skuCode: l.skuCode, qty: l.demandQty }))}
            nameOf={(code) => sku(code, row.original.customerId)?.name}
          />
        ),
      }),
      col.accessor((o) => o.trade?.buyerName ?? '', {
        id: 'buyer',
        header: t('insight.buyerOrSupplier'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.accessor((o) => o.trade?.salesNo ?? '', {
        id: 'salesNo',
        header: t('insight.salesNo'),
        cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : <Empty />),
      }),
      col.display({
        id: 'shipment',
        header: t('insight.shipment'),
        cell: ({ row }) => {
          const trade = row.original.trade
          return trade?.shipmentTotal ? (
            t('insight.shipmentValue', { seq: trade.shipmentSeq, total: trade.shipmentTotal })
          ) : (
            <Empty />
          )
        },
      }),
      col.accessor((o) => o.deliveryMode ?? '', {
        id: 'deliveryMode',
        header: t('insight.deliveryMode'),
        cell: ({ getValue }) => (getValue() ? t(`insight.delivery.${getValue()}`) : <Empty />),
      }),
      col.accessor((o) => o.trade?.appointmentAt ?? o.headHaul?.loadingAt ?? '', {
        id: 'appointment',
        header: t('insight.appointmentShort'),
        enableSorting: true,
        cell: ({ getValue }) => <DateTime value={getValue() || undefined} />,
      }),
      col.accessor((o) => [o.trade?.pickupPerson, o.trade?.vehicleNo].filter(Boolean).join(' · '), {
        id: 'pickup',
        header: t('insight.pickupPerson'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.accessor((o) => o.platform ?? '', {
        id: 'platformStore',
        header: t('insight.platformStore'),
        cell: ({ row }) =>
          row.original.platform ? (
            <span className="inline-flex max-w-56 items-baseline gap-1.5" title={row.original.storeName}>
              <span className="shrink-0">{t(`insight.platformName.${row.original.platform}`)}</span>
              <span className="truncate text-muted-foreground">{row.original.storeName}</span>
            </span>
          ) : (
            <Empty />
          ),
      }),
      col.accessor((o) => o.platformShipmentNo ?? '', {
        id: 'platformShipmentNo',
        header: t('insight.platformShipmentNo'),
        cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : <Empty />),
      }),
      col.accessor((o) => o.headHaul?.destination ?? [o.countryCode, o.city].filter(Boolean).join(' · '), {
        id: 'destination',
        header: t('insight.destination'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.accessor((o) => o.expectedArrivalAt ?? '', {
        id: 'expectedArrival',
        header: t('insight.expectedArrival'),
        enableSorting: true,
        cell: ({ getValue }) => <DateTime value={getValue() || undefined} pattern="YYYY-MM-DD" />,
      }),
      col.accessor('channelCode', {
        header: t('outbound.ui.channel'),
        cell: ({ getValue }) => {
          const ch = getValue() ? channelByCode.get(getValue()!) : undefined
          return ch ? <CodeName code={ch.code} name={ch.name} className="max-w-44" /> : <Empty />
        },
      }),
      col.accessor((o) => channelByCode.get(o.channelCode ?? '')?.carrierCode, {
        id: 'carrier',
        header: t('outbound.ui.carrier'),
        cell: ({ getValue }) => {
          const c = getValue() ? carrierByCode.get(getValue()!) : undefined
          return c ? <CodeName code={c.code} name={c.name} className="max-w-40" /> : <Empty />
        },
      }),
      col.accessor('customerId', {
        header: t('outbound.ui.owner'),
        cell: ({ getValue }) => (
          <CodeName code={customerCode(getValue())} name={customerName(getValue())} className="max-w-52" />
        ),
      }),
      qty('demand', t('outbound.ui.demand')),
      qty('reserved', t('outbound.ui.reserved')),
      qty('shortage', t('outbound.ui.shortage')),
      qty('waiting', t('outbound.ui.waiting')),
      col.accessor((o) => orderAllocationTotals(inventoryState, o).allocatable, {
        id: 'allocatable',
        header: t('alignment.allocatableTotal'),
        enableSorting: true,
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor((o) => orderAllocationTotals(inventoryState, o).unallocated, {
        id: 'unallocated',
        header: t('alignment.unallocatedTotal'),
        enableSorting: true,
        meta: { align: 'right' },
        cell: ({ getValue }) => (
          <Num value={getValue()} className={getValue() > 0 ? toneTextClass.orange : undefined} />
        ),
      }),
      col.display({
        id: 'packed',
        header: t('insight.packed'),
        cell: ({ row }) => <PackedText {...insight(row.original)} />,
      }),
      col.accessor((o) => insight(o).pickedUnverified, {
        id: 'pickedUnverified',
        header: t('insight.pickedUnverified'),
        enableSorting: true,
        meta: { align: 'right' },
        cell: ({ getValue }) => (getValue() ? <Num value={getValue()} /> : <Empty />),
      }),
      col.accessor((o) => insight(o).verifiedUnshipped, {
        id: 'verifiedUnshipped',
        header: t('insight.verifiedUnshipped'),
        enableSorting: true,
        meta: { align: 'right' },
        cell: ({ getValue }) => (getValue() ? <Num value={getValue()} /> : <Empty />),
      }),
      col.display({
        id: 'outboundStaging',
        header: t('insight.outboundStaging'),
        cell: ({ row }) => <ListCell values={insight(row.original).stagingCodes} />,
      }),
      col.accessor((o) => insight(o).stagedSince ?? '', {
        id: 'stagedFor',
        header: t('insight.stagedFor'),
        enableSorting: true,
        cell: ({ getValue }) => <StagedFor since={getValue() || undefined} />,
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
      col.accessor((o) => insight(o).pickers.join('、'), {
        id: 'picker',
        header: t('insight.picker'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.display({
        id: 'waybillSummary',
        header: t('alignment.waybill'),
        cell: ({ row }) => (
          <span title={orderWaybills(row.original, { verifications, handovers }).join(', ')}>
            {orderWaybills(row.original, { verifications, handovers })[0] ?? EMPTY_TEXT}
            {orderWaybills(row.original, { verifications, handovers }).length > 1
              ? ` +${orderWaybills(row.original, { verifications, handovers }).length - 1}`
              : ''}
          </span>
        ),
      }),
      col.accessor('shippedAt', {
        header: t('alignment.shippedAt'),
        enableSorting: true,
        sortFn: 'datetime',
        cell: ({ row }) => <DateTime value={row.original.shippedAt} />,
      }),
      col.display({
        id: 'cancelInfo',
        header: t('alignment.cancelInfo'),
        cell: ({ row }) => (
          <span>
            <DateTime value={row.original.cancelledAt} /> {row.original.cancelReason}
          </span>
        ),
      }),
      qty('picked', t('outbound.ui.picked')),
      qty('verified', t('outbound.ui.verified')),
      // 实发未出库时为 undefined，列表按 0 显示，与字段清单「确认时定型」一致
      col.accessor((o) => orderTotals(o).shipped ?? 0, {
        id: 'shipped',
        header: t('outbound.ui.shipped'),
        enableSorting: true,
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('createdAt', {
        header: t('outbound.ui.createdAt'),
        enableSorting: true,
        sortFn: 'datetime',
        cell: ({ getValue }) => <DateTime value={getValue()} />,
      }),
      col.accessor('upstreamNo', {
        header: t('outbound.ui.upstream'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.accessor('recipient', {
        header: t('outbound.ui.recipient'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.accessor('phone', {
        header: t('outbound.ui.phone'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.accessor('source', {
        header: t('outbound.ui.source'),
        cell: ({ getValue }) => <TagLabel meta={{ tone: 'gray', labelKey: `outbound.sources.${getValue()}` }} />,
      }),
    ])
  }, [
    carrierByCode,
    channelByCode,
    customerCode,
    customerName,
    listSearch,
    navigate,
    t,
    inventoryState,
    verifications,
    handovers,
    waveByOrder,
    insight,
    orderMeasure,
    sku,
  ])

  const operator = useSettings((s) => s.operator)
  const { draft, setDraft } = list
  const selectedAllHandle = selected.length > 0 && selected.every(canOrganizePick)
  const canWaveSelection = selected.length >= 2 && selected.every(canWave)

  const confirmRuleRun = (waves: SimulatedWave[]) => {
    const result = executeWaveRulePlan(waves, (command) => useDb.getState().outboundAction(command, operator))
    setRuleRun(undefined)
    setSelected([])
    if (result.waves.length || result.tasks.length) {
      toast.success(
        t('outbound.ui.toastRuleWave', {
          waves: result.waves.length,
          tasks: result.tasks.length,
          nos: result.waves.map((wave) => wave.no).join('、') || EMPTY_TEXT,
        }),
      )
    }
    result.skipped.forEach((entry) =>
      toast.warning(t('outbound.ui.toastRuleSkipped', { no: entry.orderNo, reason: t(entry.errorKey, entry.params) }), {
        duration: 8000,
      }),
    )
  }

  const allocateSelected = () => {
    let ok = 0
    let lastTaskNo: string | undefined
    for (const o of selected) {
      const result = useDb.getState().outboundAction({ type: 'ALLOCATE', no: o.no }, operator)
      if (!result.ok) {
        toast.error(t(result.errorKey, result.params))
        break
      }
      ok += 1
      lastTaskNo = result.no
    }
    if (ok > 0) {
      toast.success(
        ok === 1 && lastTaskNo
          ? t('outbound.ui.toastAllocated', { no: lastTaskNo })
          : t('outbound.ui.toastAllocatedBatch', { count: ok }),
      )
      setSelected([])
    }
  }

  return (
    <PageContainer
      fill
      title={t('menu.outboundOrders')}
      actions={
        <>
          <Button onClick={() => setDialog('MANUAL')}>{t('outbound.ui.createOther')}</Button>
          <Button variant="outline" onClick={() => setDialog('CREATE')}>
            {t('outbound.ui.mock')}
          </Button>
          <Button variant="outline" asChild>
            <Link to="/wms/outbound/messages">{t('outbound.ui.messages')}</Link>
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
              <FilterItem label={t('outbound.ui.createdAt')}>
                <DateRangePickerField
                  value={{ from: draft.createdFrom, to: draft.createdTo }}
                  placeholder={t('outbound.ui.createdRangePlaceholder')}
                  onChange={(r) => setDraft({ ...draft, createdFrom: r.from, createdTo: r.to })}
                />
              </FilterItem>
              <FilterItem label={t('outbound.ui.originalInbound')}>
                <Input
                  value={draft.inbound}
                  placeholder={t('outbound.ui.inboundPlaceholder')}
                  onChange={(e) => setDraft({ ...draft, inbound: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('alignment.channel')}>
                <OptionSelect
                  allOption
                  value={list.draft.channel}
                  onValueChange={(v) => list.setDraft({ ...list.draft, channel: v })}
                  options={channelMasters.map((c) => ({ value: c.code, label: codeNameText(c.code, c.name) }))}
                />
              </FilterItem>
              <FilterItem label={t('alignment.carrier')}>
                <OptionSelect
                  allOption
                  value={list.draft.carrier}
                  onValueChange={(v) => list.setDraft({ ...list.draft, carrier: v })}
                  options={carrierMasters.map((c) => ({ value: c.code, label: codeNameText(c.code, c.name) }))}
                />
              </FilterItem>
              <FilterItem label={t('alignment.recipient')}>
                <Input
                  value={list.draft.recipient}
                  placeholder={t('common.inputPlaceholder')}
                  onChange={(e) => list.setDraft({ ...list.draft, recipient: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('alignment.shippedAt')}>
                <DateRangePickerField
                  value={{ from: list.draft.shippedFrom, to: list.draft.shippedTo }}
                  onChange={(r) => list.setDraft({ ...list.draft, shippedFrom: r.from, shippedTo: r.to })}
                />
              </FilterItem>
              <FilterItem label={t('alignment.waybill')}>
                <Input
                  value={list.draft.waybill}
                  placeholder={t('common.inputPlaceholder')}
                  onChange={(e) => list.setDraft({ ...list.draft, waybill: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('insight.platform')}>
                <OptionSelect
                  allOption
                  value={draft.platform}
                  onValueChange={(v) => setDraft({ ...draft, platform: v })}
                  options={SALES_PLATFORMS.map((v) => ({ value: v, label: t(`insight.platformName.${v}`) }))}
                />
              </FilterItem>
              <FilterItem label={t('insight.deliveryMode')}>
                <OptionSelect
                  allOption
                  value={draft.deliveryMode}
                  onValueChange={(v) => setDraft({ ...draft, deliveryMode: v })}
                  options={DELIVERY_MODES.map((v) => ({ value: v, label: t(`insight.delivery.${v}`) }))}
                />
              </FilterItem>
              <FilterItem label={t('insight.buyer')}>
                <Input
                  value={draft.buyer}
                  placeholder={t('insight.buyerFilterHint')}
                  onChange={(e) => setDraft({ ...draft, buyer: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('insight.appointment')}>
                <DateRangePickerField
                  value={{ from: draft.appointmentFrom, to: draft.appointmentTo }}
                  onChange={(r) => setDraft({ ...draft, appointmentFrom: r.from, appointmentTo: r.to })}
                />
              </FilterItem>
              <FilterItem label={t('alignment.cancelledAt')}>
                <DateRangePickerField
                  value={{ from: list.draft.cancelledFrom, to: list.draft.cancelledTo }}
                  onChange={(r) => list.setDraft({ ...list.draft, cancelledFrom: r.from, cancelledTo: r.to })}
                />
              </FilterItem>
            </>
          }
        >
          <FilterItem label={t('outbound.ui.no')}>
            <Input
              value={draft.no}
              placeholder={t('outbound.ui.noPlaceholder')}
              onChange={(e) => setDraft({ ...draft, no: e.target.value })}
            />
          </FilterItem>
          <FilterItem label={t('outbound.ui.upstream')}>
            <Input
              value={draft.upstream}
              placeholder={t('outbound.ui.upstreamPlaceholder')}
              onChange={(e) => setDraft({ ...draft, upstream: e.target.value })}
            />
          </FilterItem>
          <FilterItem label={t('outbound.ui.type')}>
            <OptionSelect
              allOption
              value={draft.type}
              placeholder={t('common.selectPlaceholder')}
              onValueChange={(v) => setDraft({ ...draft, type: v })}
              options={outboundTypes.map((v) => ({ value: v, label: t(outboundTypeMeta[v].labelKey) }))}
            />
          </FilterItem>
          <FilterItem label={t('outbound.ui.owner')}>
            <OptionSelect
              allOption
              value={draft.customerId}
              placeholder={t('common.selectPlaceholder')}
              onValueChange={(v) => setDraft({ ...draft, customerId: v })}
              options={customers.map((c) => ({ value: c.id, label: codeNameText(c.code, c.name) }))}
            />
          </FilterItem>
          <FilterItem label={t('ops.focus.label')}>
            <OptionSelect
              allOption
              value={draft.focus}
              placeholder={t('common.selectPlaceholder')}
              onValueChange={(v) => setDraft({ ...draft, focus: v })}
              options={ORDER_FOCUS.map((v) => ({ value: v, label: t(`ops.focus.${v}`) }))}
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
          getRowId={(o) => o.no}
          selectable
          canSelectRow={canOrganizePick}
          onSelectionChange={setSelected}
          columnsKey={domestic ? 'outbound-domestic' : 'outbound-overseas'}
          initialColumnVisibility={domestic ? DOMESTIC_HIDDEN : OVERSEAS_HIDDEN}
          toolbar={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                disabled={selected.length > 0 && !selectedAllHandle}
                onClick={() => setRuleRun({ orderNos: selected.length ? selected.map((o) => o.no) : undefined })}
              >
                {selected.length
                  ? t('outbound.ui.listRuleWaveSelected', { count: selected.length })
                  : t('outbound.ui.listRuleWave')}
              </Button>
              {selectedAllHandle && (
                <Button variant="outline" size="sm" onClick={allocateSelected}>
                  {t('outbound.ui.listAllocateByOrder')}
                </Button>
              )}
              {canWaveSelection && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const r = run({ type: 'WAVE', orderNos: selected.map((o) => o.no) }, (no) =>
                      t('outbound.ui.toastWave', { no, count: selected.length }),
                    )
                    if (r?.no) {
                      setSelected([])
                      navigate(`/wms/outbound/waves/${r.no}`)
                    }
                  }}
                >
                  {t('outbound.ui.listCreateWave')}
                </Button>
              )}
            </div>
          }
        />
      </Panel>

      {ruleRun && (
        <WaveRuleTestSheet
          open
          warehouseCode={warehouseCode}
          run={{ orderNos: ruleRun.orderNos, onConfirm: confirmRuleRun }}
          onClose={() => setRuleRun(undefined)}
        />
      )}

      {(dialog === 'CREATE' || dialog === 'MANUAL') && (
        <OutboundMockDialog
          mode={dialog}
          onClose={() => setDialog(undefined)}
          onCreated={(no) => navigate(`/wms/outbound/orders/${no}`)}
        />
      )}
    </PageContainer>
  )
}
