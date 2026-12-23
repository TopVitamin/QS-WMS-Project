import { emptyFilters, match, type Filters } from '@/lib/container-list-match'
import { Download, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { createDataColumns, DataTable } from '@/components/biz/data-table'
import { BizCode, CodeName, DateTime, DocNo, Empty } from '@/components/biz/display'
import { ListCell, MeasureText, StagedFor } from '@/components/biz/doc-cells'
import { FilterBar, FilterItem } from '@/components/biz/filter-bar'
import { OptionSelect } from '@/components/biz/option-select'
import { PageContainer, Panel } from '@/components/biz/page-container'
import { RowActions } from '@/components/biz/row-actions'
import { StatusBadge, TagLabel } from '@/components/biz/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { containerStatusMeta, containerTypeMeta } from '@/config/status'
import { containerContents, containerSummary } from '@/lib/container-derive'
import {
  childContainers,
  containerLocations,
  containerSourceEvent,
  containerStaySince,
  containerStep,
} from '@/lib/container-insight'
import { measureGoods } from '@/lib/doc-insight'
import { useContainerTracks, useIsDomestic, useSkuOf } from '@/hooks/use-doc-insight'
import { DocLink } from '@/pages/wms/inventory/inventory-shared'
import { useDb, useLookups } from '@/mock/db'
import { useCurrentWarehouse } from '@/stores/settings'
import type { ContainerMaster, ContainerStatus, ContainerType } from '@/types/wms'
import { ContainerStatusDialog } from './container-dialogs'
import { Usage } from './container-cells'

const TYPES: ContainerType[] = ['CARTON', 'PALLET', 'BAG', 'CAGE', 'PACKAGE']
const STATUSES: ContainerStatus[] = [
  'IDLE',
  'RECEIVING',
  'PUTAWAYING',
  'IN_STOCK',
  'OUTBOUND',
  'SHIPPED',
  'RELEASED',
  'DISABLED',
]

export function ContainerListPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const warehouse = useCurrentWarehouse()
  const containers = useDb((s) => s.containers)
  const customers = useDb((s) => s.customerMasters)
  const db = useDb()
  const trackOf = useContainerTracks()
  const skuOf = useSkuOf()
  const domestic = useIsDomestic()
  const { customerCode, customerName } = useLookups()
  const [filters, setFilters] = useState<Filters>(emptyFilters)
  const [draft, setDraft] = useState<Filters>(emptyFilters)
  const [statusContainer, setStatusContainer] = useState<ContainerMaster>()

  const matched = useMemo(
    () =>
      containers
        .filter((c) => c.warehouseCode === warehouse.code && match(c, { ...filters, locationCode: '' }))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [containers, filters, warehouse.code],
  )

  const infoOf = useMemo(() => {
    const map = new Map(
      matched.map((c) => {
        const contents = containerContents(c, db)
        const summary = containerSummary(contents)
        const track = trackOf(c)
        return [
          c.containerNo,
          {
            summary,
            locations: containerLocations(c, contents, warehouse.outboundStagingLocation),
            measure: measureGoods(contents, c.customerId, skuOf),
            step: containerStep(c, summary.qty),
            source: containerSourceEvent(track),
            since: containerStaySince(c, track),
          },
        ] as const
      }),
    )
    return (c: ContainerMaster) => map.get(c.containerNo)!
  }, [db, matched, skuOf, trackOf, warehouse.outboundStagingLocation])
  const rows = useMemo(() => {
    const q = filters.locationCode.trim().toUpperCase()
    return q ? matched.filter((c) => infoOf(c).locations.some((code) => code.toUpperCase().includes(q))) : matched
  }, [filters.locationCode, infoOf, matched])

  const columns = useMemo(() => {
    const col = createDataColumns<ContainerMaster>()
    return col.columns([
      col.accessor('containerNo', {
        header: t('container.no'),
        meta: { pin: 'left', label: t('container.no') },
        cell: ({ getValue, row }) => (
          <DocNo
            onClick={() =>
              navigate(`/wms/master/containers/${row.original.containerNo}?wh=${row.original.warehouseCode}`)
            }
          >
            {getValue()}
          </DocNo>
        ),
      }),
      col.accessor('containerType', {
        header: t('container.type'),
        cell: ({ getValue }) => <TagLabel meta={containerTypeMeta[getValue()]} />,
      }),
      col.accessor('source', {
        header: t('container.source'),
        cell: ({ getValue }) => t(`enum.containerSource.${getValue()}`),
      }),
      col.accessor('customerId', {
        header: t('common.customer'),
        cell: ({ getValue }) => <CodeName code={customerCode(getValue())} name={customerName(getValue())} />,
      }),
      col.accessor('status', {
        header: t('common.status'),
        cell: ({ getValue }) => <StatusBadge meta={containerStatusMeta[getValue()]} />,
      }),
      col.accessor('currentLocationCode', {
        header: t('container.currentLocation'),
        cell: ({ row }) => <ListCell values={infoOf(row.original).locations} />,
      }),
      col.accessor((c) => infoOf(c).step, {
        id: 'step',
        header: t('insight.step'),
        cell: ({ getValue }) => t(`insight.stepName.${getValue()}`),
      }),
      col.accessor((c) => infoOf(c).source?.refNo ?? '', {
        id: 'sourceDoc',
        header: t('insight.sourceDoc'),
        cell: ({ getValue }) => (getValue() ? <DocLink no={getValue()} /> : <Empty />),
      }),
      col.accessor((c) => infoOf(c).since ?? '', {
        id: 'stay',
        header: t('insight.stay'),
        enableSorting: true,
        cell: ({ row }) => <StagedFor since={infoOf(row.original).since} />,
      }),
      col.accessor('parentContainerNo', {
        header: t('insight.parentContainer'),
        cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : <Empty />),
      }),
      col.display({
        id: 'children',
        header: t('insight.children'),
        cell: ({ row }) => <ListCell values={childContainers(row.original, containers).map((c) => c.containerNo)} />,
      }),
      col.accessor('supplierCartonNo', {
        header: t('insight.supplierCartonNo'),
        cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : <Empty />),
      }),
      col.display({
        id: 'content',
        header: t('container.content'),
        cell: ({ row }) => {
          const { summary } = infoOf(row.original)
          return summary.qty > 0 ? (
            <span>{t('container.contentSummary', { skus: summary.skus, qty: summary.qty })}</span>
          ) : (
            <Empty />
          )
        },
      }),
      col.display({
        id: 'pieces',
        header: t('insight.pieces'),
        meta: { align: 'right' },
        cell: ({ row }) => <Usage used={infoOf(row.original).summary.qty} limit={row.original.maxPieces} />,
      }),
      col.display({
        id: 'weight',
        header: t('insight.weight'),
        meta: { align: 'right' },
        cell: ({ row }) => <MeasureText measure={infoOf(row.original).measure} field="weight" />,
      }),
      col.display({
        id: 'volume',
        header: t('insight.volume'),
        meta: { align: 'right' },
        cell: ({ row }) => <MeasureText measure={infoOf(row.original).measure} field="volume" />,
      }),
      col.accessor('lastScannedAt', {
        header: t('container.lastScannedAt'),
        cell: ({ getValue }) => (getValue() ? <DateTime value={getValue()} /> : <Empty />),
      }),
      col.display({
        id: 'actions',
        header: t('common.actions'),
        meta: { pin: 'right', label: t('common.actions') },
        cell: ({ row }) => {
          const c = row.original
          const disabled = c.status === 'DISABLED'
          return (
            <RowActions
              actions={[
                {
                  key: 'detail',
                  label: t('common.detail'),
                  onClick: () => navigate(`/wms/master/containers/${c.containerNo}?wh=${c.warehouseCode}`),
                },
                {
                  key: 'toggle',
                  label: t(disabled ? 'container.enableAction' : 'container.disableAction'),
                  danger: !disabled,
                  onClick: () => setStatusContainer(c),
                },
              ]}
            />
          )
        },
      }),
    ])
  }, [containers, customerCode, customerName, infoOf, navigate, t])

  const apply = () => setFilters(draft)
  const reset = () => {
    setDraft(emptyFilters)
    setFilters(emptyFilters)
  }

  return (
    <PageContainer
      fill
      title={t('menu.containers')}
      actions={
        <>
          <Button asChild>
            <Link to="/wms/master/containers/new">
              <Plus data-icon="inline-start" />
              {t('container.create')}
            </Link>
          </Button>
          <Button variant="outline" onClick={() => toast.info(t('container.exportMock'))}>
            <Download data-icon="inline-start" />
            {t('common.export')}
          </Button>
        </>
      }
    >
      <Panel className="p-4">
        <FilterBar
          columns={6}
          onSearch={apply}
          onReset={reset}
          advanced={
            <FilterItem label={t('container.source')}>
              <OptionSelect
                allOption
                value={draft.source}
                onValueChange={(v) => setDraft({ ...draft, source: v })}
                options={['EXTERNAL_LABEL', 'INTERNAL', 'OUTBOUND_PACK'].map((value) => ({
                  value,
                  label: t(`enum.containerSource.${value}`),
                }))}
              />
            </FilterItem>
          }
        >
          <FilterItem label={t('container.no')}>
            <Input
              value={draft.containerNo}
              placeholder={t('container.noPlaceholder')}
              onChange={(e) => setDraft({ ...draft, containerNo: e.target.value })}
            />
          </FilterItem>
          <FilterItem label={t('container.type')}>
            <OptionSelect
              allOption
              value={draft.containerType}
              onValueChange={(v) => setDraft({ ...draft, containerType: v })}
              options={TYPES.map((type) => ({ value: type, label: t(`enum.containerType.${type}`) }))}
            />
          </FilterItem>
          <FilterItem label={t('common.customer')}>
            <OptionSelect
              allOption
              value={draft.customerId}
              onValueChange={(v) => setDraft({ ...draft, customerId: v })}
              options={customers.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` }))}
            />
          </FilterItem>
          <FilterItem label={t('common.status')}>
            <OptionSelect
              allOption
              value={draft.status}
              onValueChange={(v) => setDraft({ ...draft, status: v })}
              options={STATUSES.map((status) => ({ value: status, label: t(`status.container.${status}`) }))}
            />
          </FilterItem>
          <FilterItem label={t('container.currentLocation')}>
            <Input
              value={draft.locationCode}
              placeholder={t('common.inputPlaceholder')}
              onChange={(e) => setDraft({ ...draft, locationCode: e.target.value })}
            />
          </FilterItem>
        </FilterBar>
      </Panel>

      <Panel className="p-4">
        <DataTable
          data={rows}
          columns={columns}
          getRowId={(c) => `${c.warehouseCode}:${c.containerNo}`}
          columnsKey={domestic ? 'container-domestic' : 'container-overseas'}
          initialColumnVisibility={{
            step: false,
            source: false,
            children: false,
            volume: false,
            lastScannedAt: false,
            supplierCartonNo: domestic,
          }}
        />
      </Panel>

      {statusContainer && (
        <ContainerStatusDialog container={statusContainer} onClose={() => setStatusContainer(undefined)} />
      )}
    </PageContainer>
  )
}
