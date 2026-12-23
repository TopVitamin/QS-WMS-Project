import { Download } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { createDataColumns, DataTable } from '@/components/biz/data-table'
import { DateRangePickerField } from '@/components/biz/date-range-picker-field'
import { BizCode, CodeName, DateTime, DocNo, Empty, Num } from '@/components/biz/display'
import { GoodsCell, ListCell, StagedFor } from '@/components/biz/doc-cells'
import { FilterBar, FilterItem } from '@/components/biz/filter-bar'
import { OptionSelect } from '@/components/biz/option-select'
import { PageContainer, Panel } from '@/components/biz/page-container'
import { RowActions } from '@/components/biz/row-actions'
import { StatusBadge, TagLabel } from '@/components/biz/status-badge'
import { StatusTabs } from '@/components/biz/status-tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { putawayOrderStatusMeta, qualityMeta } from '@/config/status'
import { containerIdOf } from '@/lib/container-id'
import { putawayZones } from '@/lib/doc-insight'
import { planQty, skuKindCount, submittedQty } from '@/lib/putaway'
import { emptyPutawayListFilters, matchPutawayListFilters, PUTAWAY_SOURCE_TYPES } from '@/lib/putaway-list-match'
import { codeNameText } from '@/lib/typography'
import { useIsDomestic } from '@/hooks/use-doc-insight'
import { useUrlListState } from '@/hooks/use-url-list-state'
import { useDb, useLookups } from '@/mock/db'
import { useSettings } from '@/stores/settings'
import { isPutawayOrderOpen } from '@/lib/putaway'
import type { PutawayOrder, PutawayOrderStatus } from '@/types/inbound'
import type { QualityType } from '@/types/wms'

type StatusTab = 'ALL' | 'OPEN' | PutawayOrderStatus
/** OPEN：没上完的，与工作台「上架」同一口径 */
const statusTabs: StatusTab[] = ['ALL', 'OPEN', 'PENDING', 'PUTAWAYING', 'COMPLETED']
const qualityTypes: QualityType[] = ['GOOD', 'DEFECTIVE']

const inStatusTab = (p: PutawayOrder, tab: StatusTab) =>
  tab === 'ALL' || (tab === 'OPEN' ? isPutawayOrderOpen(p) : p.status === tab)

/** 上架单列表：管理端查询入口（上架单主PRD 第四节）；保存与提交只在 PDA */
export function PutawayListPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const warehouseCode = useSettings((s) => s.warehouseCode)
  const putawayOrders = useDb((s) => s.putawayOrders)
  const customers = useDb((s) => s.customers)
  const containers = useDb((s) => s.containers)
  const inbounds = useDb((s) => s.inbounds)
  const locations = useDb((s) => s.locations)
  const { customerCode, customerName, sku } = useLookups()
  const domestic = useIsDomestic()
  const list = useUrlListState(emptyPutawayListFilters, statusTabs, {
    containerNo: 'container',
    customerId: 'customer',
    qualityType: 'quality',
  })
  const { filters, tab, draft, setDraft } = list

  const filtered = useMemo(
    () => putawayOrders.filter((p) => matchPutawayListFilters(p, warehouseCode, filters)),
    [putawayOrders, warehouseCode, filters],
  )

  const rows = useMemo(() => {
    const base = filtered.filter((p) => inStatusTab(p, tab))
    return [...base].sort((a, b) =>
      tab === 'OPEN' ? a.createdAt.localeCompare(b.createdAt) : b.createdAt.localeCompare(a.createdAt),
    )
  }, [filtered, tab])

  const tabItems = statusTabs.map((s) => ({
    value: s,
    label:
      s === 'ALL' ? t('common.all') : s === 'OPEN' ? t('ops.board.openPutaway') : t(putawayOrderStatusMeta[s].labelKey),
    count: filtered.filter((p) => inStatusTab(p, s)).length,
  }))

  const containerOf = useMemo(() => {
    const map = new Map(containers.map((c) => [containerIdOf(c.warehouseCode, c.containerNo), c]))
    return (p: PutawayOrder) => (p.containerNo ? map.get(containerIdOf(p.warehouseCode, p.containerNo)) : undefined)
  }, [containers])
  const supplyOf = useMemo(() => {
    const map = new Map(inbounds.map((o) => [o.inboundNo, o.supply]))
    return (p: PutawayOrder) => map.get(p.sourceNo)
  }, [inbounds])

  const columns = useMemo(() => {
    const col = createDataColumns<PutawayOrder>()
    return col.columns([
      col.accessor('putawayNo', {
        header: t('putaway.putawayNo'),
        enableHiding: false,
        meta: { pin: 'left' },
        cell: ({ getValue }) => (
          <DocNo
            onClick={() => navigate(`/wms/inbound/putaway/${getValue()}`, { state: { listSearch: list.listSearch } })}
          >
            {getValue()}
          </DocNo>
        ),
      }),
      col.accessor('status', {
        header: t('common.status'),
        cell: ({ getValue }) => <StatusBadge meta={putawayOrderStatusMeta[getValue()]} />,
      }),
      col.accessor('qualityType', {
        header: t('inventory.quality'),
        cell: ({ getValue }) => <TagLabel meta={qualityMeta[getValue()]} />,
      }),
      col.accessor('sourceType', {
        header: t('putaway.sourceType'),
        cell: ({ getValue }) => (
          <TagLabel tone={getValue() === 'RETURN' ? 'purple' : 'gray'}>
            {t(`enum.putawaySource.${getValue()}`)}
          </TagLabel>
        ),
      }),
      col.accessor('sourceNo', {
        header: t('putaway.sourceNo'),
        cell: ({ row }) =>
          row.original.sourceType === 'INBOUND' ? (
            <DocNo onClick={() => navigate(`/wms/inbound/orders/${row.original.sourceNo}`)}>
              {row.original.sourceNo}
            </DocNo>
          ) : (
            <DocNo onClick={() => navigate(`/wms/returns/orders/${row.original.sourceNo}`)}>
              {row.original.sourceNo}
            </DocNo>
          ),
      }),
      col.accessor('containerNo', {
        header: t('inbound.workContainerNo'),
        cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : t('putaway.noContainer')),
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
            lines={row.original.planLines.map((l) => ({ skuCode: l.skuCode, qty: l.planQty }))}
            nameOf={(code) => sku(code, row.original.customerId)?.name}
          />
        ),
      }),
      col.accessor((p) => containerOf(p)?.containerType ?? '', {
        id: 'containerType',
        header: t('insight.containerType'),
        cell: ({ getValue }) => (getValue() ? t(`enum.containerType.${getValue()}`) : <Empty />),
      }),
      col.accessor((p) => containerOf(p)?.parentContainerNo ?? '', {
        id: 'parentContainer',
        header: t('insight.parentContainer'),
        cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : <Empty />),
      }),
      col.accessor('stagingLocationCode', {
        header: t('insight.moveFrom'),
        cell: ({ getValue }) => <BizCode>{getValue()}</BizCode>,
      }),
      col.display({
        id: 'targetZone',
        header: t('insight.targetZone'),
        cell: ({ row }) => <ListCell values={putawayZones(row.original, locations)} />,
      }),
      col.display({
        id: 'targetLocation',
        header: t('insight.targetLocation'),
        cell: ({ row }) => (
          <ListCell
            values={[
              ...new Set(row.original.planLines.map((l) => l.suggestedLocationCode).filter((v): v is string => !!v)),
            ]}
          />
        ),
      }),
      col.accessor((p) => (isPutawayOrderOpen(p) ? p.createdAt : ''), {
        id: 'waited',
        header: t('insight.waited'),
        enableSorting: true,
        cell: ({ getValue }) => <StagedFor since={getValue() || undefined} />,
      }),
      col.display({
        id: 'batchNos',
        header: t('inventory.batchNo'),
        cell: ({ row }) => (
          <ListCell
            values={[...new Set(row.original.planLines.map((l) => l.batchNo).filter((v): v is string => !!v))]}
          />
        ),
      }),
      col.accessor((p) => supplyOf(p)?.supplierName ?? '', {
        id: 'supplier',
        header: t('insight.supplier'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.accessor((p) => skuKindCount(p), {
        id: 'skuCount',
        header: t('inbound.skuCount'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor((p) => planQty(p), {
        id: 'planQty',
        header: t('putaway.planQty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor((p) => submittedQty(p), {
        id: 'putawayQty',
        header: t('putaway.putawayQty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor((p) => planQty(p) - submittedQty(p), {
        id: 'pendingQty',
        header: t('alignment.pendingQty'),
        enableSorting: true,
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('createdAt', {
        header: t('common.createdAt'),
        enableSorting: true,
        sortFn: 'datetime',
        cell: ({ getValue }) => <DateTime value={getValue()} />,
      }),
      col.accessor('submittedAt', {
        header: t('putaway.submittedAt'),
        enableSorting: true,
        sortFn: 'datetime',
        cell: ({ getValue }) => <DateTime value={getValue()} />,
      }),
      col.display({
        id: 'actions',
        header: t('common.actions'),
        enableHiding: false,
        meta: { pin: 'right' },
        cell: ({ row }) => (
          <RowActions
            actions={[
              {
                key: 'entry',
                label: t('putaway.entry.action'),
                hidden: row.original.status === 'COMPLETED',
                onClick: () =>
                  navigate(`/wms/inbound/putaway/${row.original.putawayNo}/entry`, {
                    state: { listSearch: list.listSearch },
                  }),
              },
              {
                key: 'pda',
                label: t('putaway.openPda'),
                hidden: row.original.status === 'COMPLETED',
                onClick: () => navigate('/pda/putaway', { state: { putawayNo: row.original.putawayNo } }),
              },
            ]}
          />
        ),
      }),
    ])
  }, [customerCode, customerName, navigate, list.listSearch, t, sku, containerOf, supplyOf, locations])

  return (
    <PageContainer
      fill
      title={t('menu.putawayTasks')}
      actions={
        <Button variant="outline" onClick={() => toast.info(t('common.exportMock'))}>
          <Download data-icon="inline-start" />
          {t('common.export')}
        </Button>
      }
    >
      <Panel className="p-4">
        <FilterBar
          columns={6}
          onSearch={list.search}
          onReset={list.reset}
          advanced={
            <>
              <FilterItem label={t('putaway.receiptNo')}>
                <Input
                  value={draft.receiptNo}
                  placeholder={t('common.inputPlaceholder')}
                  onChange={(e) => setDraft({ ...draft, receiptNo: e.target.value })}
                />
              </FilterItem>
              <FilterItem label={t('putaway.sourceType')}>
                <OptionSelect
                  allOption
                  value={draft.sourceType}
                  onValueChange={(v) => setDraft({ ...draft, sourceType: v })}
                  options={PUTAWAY_SOURCE_TYPES.map((s) => ({ value: s, label: t(`enum.putawaySource.${s}`) }))}
                />
              </FilterItem>
              <FilterItem label={t('common.createdAt')}>
                <DateRangePickerField
                  value={{ from: draft.createdFrom, to: draft.createdTo }}
                  placeholder={t('putaway.filters.createdRangePlaceholder')}
                  onChange={(range) => setDraft({ ...draft, createdFrom: range.from, createdTo: range.to })}
                />
              </FilterItem>
              <FilterItem label={t('putaway.submittedAt')}>
                <DateRangePickerField
                  value={{ from: draft.submittedFrom, to: draft.submittedTo }}
                  placeholder={t('putaway.filters.submittedRangePlaceholder')}
                  onChange={(range) => setDraft({ ...draft, submittedFrom: range.from, submittedTo: range.to })}
                />
              </FilterItem>
            </>
          }
        >
          <FilterItem label={t('putaway.putawayNo')}>
            <Input
              value={draft.putawayNo}
              placeholder={t('putaway.filters.putawayNoPlaceholder')}
              onChange={(e) => setDraft({ ...draft, putawayNo: e.target.value })}
            />
          </FilterItem>
          <FilterItem label={t('putaway.sourceNo')}>
            <Input
              value={draft.sourceNo}
              placeholder={t('putaway.filters.sourceNoPlaceholder')}
              onChange={(e) => setDraft({ ...draft, sourceNo: e.target.value })}
            />
          </FilterItem>
          <FilterItem label={t('inbound.workContainerNo')}>
            <Input
              value={draft.containerNo}
              placeholder={t('putaway.filters.containerNoPlaceholder')}
              onChange={(e) => setDraft({ ...draft, containerNo: e.target.value })}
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
          <FilterItem label={t('inventory.quality')}>
            <OptionSelect
              allOption
              value={draft.qualityType}
              onValueChange={(v) => setDraft({ ...draft, qualityType: v })}
              options={qualityTypes.map((q) => ({ value: q, label: t(qualityMeta[q].labelKey) }))}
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
          getRowId={(p) => p.putawayNo}
          selectable={false}
          columnsKey={domestic ? 'putaway-domestic' : 'putaway-overseas'}
          initialColumnVisibility={{
            sourceType: false,
            skuCount: false,
            parentContainer: false,
            targetLocation: false,
            batchNos: domestic,
            supplier: domestic,
          }}
        />
      </Panel>
    </PageContainer>
  )
}
