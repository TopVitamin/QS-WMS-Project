import type { ColumnHelper } from '@tanstack/react-table'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import type { DataTableFeatures } from '@/components/biz/data-table'
import { DescriptionItem, Descriptions } from '@/components/biz/descriptions'
import { BizCode, CodeName, DateTime, Empty, Num } from '@/components/biz/display'
import { ListCell } from '@/components/biz/doc-cells'
import { useDurationText } from '@/components/biz/due-tag'
import { FilterItem } from '@/components/biz/filter-bar'
import { OptionSelect } from '@/components/biz/option-select'
import { Section } from '@/components/biz/page-container'
import { TagLabel } from '@/components/biz/status-badge'
import { Input } from '@/components/ui/input'
import { outboundCompositionMeta, outboundTypeMeta } from '@/config/status'
import type { PickWorkInsight } from '@/lib/doc-insight'
import type { WorkFilters } from '@/lib/outbound-list-match'
import { codeNameText } from '@/lib/typography'
import { useDb } from '@/mock/db'
import type { ChannelMaster } from '@/types/wms'
import { outboundTypes } from './outbound-helpers'

/** 波次、拣货任务共用：把成员出库单的类型、物流、客户和容器情况汇总成列与详情字段 */

function TypeTags({ work }: { work: PickWorkInsight }) {
  if (!work.types.length) return <Empty />
  return (
    <span className="inline-flex gap-1">
      {work.types.map((v) => (
        <TagLabel key={v} meta={outboundTypeMeta[v]} />
      ))}
    </span>
  )
}

function CompositionTags({ work }: { work: PickWorkInsight }) {
  if (!work.compositions.length) return <Empty />
  return (
    <span className="inline-flex gap-1">
      {work.compositions.map((v) => (
        <TagLabel key={v} meta={outboundCompositionMeta[v]} />
      ))}
    </span>
  )
}

export function workColumns<T extends object>(
  col: ColumnHelper<DataTableFeatures, T>,
  t: TFunction,
  workOf: (row: T) => PickWorkInsight,
  channels: ChannelMaster[],
) {
  const channelName = (code: string) => channels.find((c) => c.code === code)?.name ?? code
  return {
    order: [
      col.display({
        id: 'orderTypes',
        header: t('insight.orderTypes'),
        cell: ({ row }) => <TypeTags work={workOf(row.original)} />,
      }),
      col.display({
        id: 'compositions',
        header: t('outbound.ui.composition'),
        cell: ({ row }) => <CompositionTags work={workOf(row.original)} />,
      }),
      col.display({
        id: 'channels',
        header: t('outbound.ui.channel'),
        cell: ({ row }) => <ListCell values={workOf(row.original).channelCodes.map(channelName)} />,
      }),
      col.display({
        id: 'buyers',
        header: t('insight.buyer'),
        cell: ({ row }) => <ListCell values={workOf(row.original).buyers} />,
      }),
      col.accessor((r) => workOf(r).appointmentAt ?? '', {
        id: 'appointment',
        header: t('insight.appointmentShort'),
        enableSorting: true,
        cell: ({ row }) => <DateTime value={workOf(row.original).appointmentAt} />,
      }),
    ],
    pick: [
      col.accessor((r) => workOf(r).skuKinds, {
        id: 'skuKinds',
        header: t('insight.skuKinds'),
        meta: { align: 'right' },
        cell: ({ row }) => <Num value={workOf(row.original).skuKinds} />,
      }),
      col.accessor((r) => workOf(r).locationCodes.length, {
        id: 'locationCount',
        header: t('insight.locationCount'),
        meta: { align: 'right' },
        cell: ({ row }) => <Num value={workOf(row.original).locationCodes.length} />,
      }),
      col.display({
        id: 'zones',
        header: t('insight.zones'),
        cell: ({ row }) => <ListCell values={workOf(row.original).zones} />,
      }),
      col.display({
        id: 'fromContainers',
        header: t('insight.fromContainers'),
        cell: ({ row }) => <ListCell values={workOf(row.original).containerNos} />,
      }),
      col.accessor((r) => workOf(r).pickUnit, {
        id: 'pickUnit',
        header: t('insight.pickUnitLabel'),
        cell: ({ row }) => t(`insight.pickUnit.${workOf(row.original).pickUnit}`),
      }),
      col.display({
        id: 'toStaging',
        header: t('insight.toStaging'),
        cell: ({ row }) => <ListCell values={workOf(row.original).stagingCodes} />,
      }),
    ],
    people: [
      col.display({
        id: 'picker',
        header: t('insight.picker'),
        cell: ({ row }) => workOf(row.original).pickers.join('、') || <Empty />,
      }),
      col.accessor((r) => workOf(r).startedAt ?? '', {
        id: 'startedAt',
        header: t('insight.startedAt'),
        enableSorting: true,
        cell: ({ row }) => <DateTime value={workOf(row.original).startedAt} />,
      }),
    ],
  }
}

/** 默认收起的列：国内仓先看客户和约定时间，海外仓先看单品／多品和物流 */
export const workHidden = (domestic: boolean) => ({
  toStaging: false,
  zones: false,
  startedAt: false,
  buyers: domestic,
  appointment: domestic,
  compositions: !domestic,
})

/** 波次、拣货任务的三个追加筛选项 */
export function WorkFilterItems<F extends WorkFilters>({ draft, onChange }: { draft: F; onChange: (next: F) => void }) {
  const { t } = useTranslation()
  const channels = useDb((s) => s.channelMasters)
  return (
    <>
      <FilterItem label={t('insight.orderTypes')}>
        <OptionSelect
          allOption
          value={draft.orderType}
          onValueChange={(v) => onChange({ ...draft, orderType: v })}
          options={outboundTypes.map((v) => ({ value: v, label: t(outboundTypeMeta[v].labelKey) }))}
        />
      </FilterItem>
      <FilterItem label={t('outbound.ui.channel')}>
        <OptionSelect
          allOption
          value={draft.channel}
          onValueChange={(v) => onChange({ ...draft, channel: v })}
          options={channels.map((c) => ({ value: c.code, label: codeNameText(c.code, c.name) }))}
        />
      </FilterItem>
      <FilterItem label={t('insight.picker')}>
        <Input
          value={draft.picker}
          placeholder={t('common.inputPlaceholder')}
          onChange={(e) => onChange({ ...draft, picker: e.target.value })}
        />
      </FilterItem>
    </>
  )
}

/** 波次、拣货任务详情里的「订单与物流」「拣货」两块 */
export function WorkInsightSections({ work }: { work: PickWorkInsight }) {
  const { t } = useTranslation()
  const channels = useDb((s) => s.channelMasters)
  const carriers = useDb((s) => s.carrierMasters)
  const duration = useDurationText()
  const used = channels.filter((c) => work.channelCodes.includes(c.code))
  const carrierNames = [
    ...new Set(used.map((c) => carriers.find((x) => x.code === c.carrierCode)?.name ?? c.carrierCode)),
  ]
  const list = (values: string[]) => (values.length ? <BizCode>{values.join('、')}</BizCode> : <Empty />)
  return (
    <>
      <Section title={t('insight.sectionWorkOrder')}>
        <Descriptions columns={4}>
          <DescriptionItem label={t('insight.orderTypes')}>
            <TypeTags work={work} />
          </DescriptionItem>
          <DescriptionItem label={t('outbound.ui.composition')}>
            <CompositionTags work={work} />
          </DescriptionItem>
          <DescriptionItem label={t('outbound.ui.channel')}>
            {used.length ? (
              <span className="flex flex-col">
                {used.map((c) => (
                  <CodeName key={c.code} code={c.code} name={c.name} />
                ))}
              </span>
            ) : (
              <Empty />
            )}
          </DescriptionItem>
          <DescriptionItem label={t('outbound.ui.carrier')}>{carrierNames.join('、') || <Empty />}</DescriptionItem>
          <DescriptionItem label={t('insight.platform')}>
            {work.platforms.map((v) => t(`insight.platformName.${v}`)).join('、') || <Empty />}
          </DescriptionItem>
          <DescriptionItem label={t('insight.buyer')}>{work.buyers.join('、') || <Empty />}</DescriptionItem>
          <DescriptionItem label={t('insight.appointment')}>
            <DateTime value={work.appointmentAt} />
          </DescriptionItem>
        </Descriptions>
      </Section>
      <Section title={t('insight.sectionWorkPick')}>
        <Descriptions columns={4}>
          <DescriptionItem label={t('insight.skuKinds')}>
            <Num value={work.skuKinds} />
          </DescriptionItem>
          <DescriptionItem label={t('insight.locationCount')}>
            <Num value={work.locationCodes.length} />
          </DescriptionItem>
          <DescriptionItem label={t('insight.zones')}>{list(work.zones)}</DescriptionItem>
          <DescriptionItem label={t('insight.pickUnitLabel')}>{t(`insight.pickUnit.${work.pickUnit}`)}</DescriptionItem>
          <DescriptionItem label={t('insight.fromContainers')}>{list(work.containerNos)}</DescriptionItem>
          <DescriptionItem label={t('insight.toStaging')}>{list(work.stagingCodes)}</DescriptionItem>
          <DescriptionItem label={t('insight.picker')}>{work.pickers.join('、') || <Empty />}</DescriptionItem>
          <DescriptionItem label={t('insight.startedAt')}>
            <DateTime value={work.startedAt} />
          </DescriptionItem>
          <DescriptionItem label={t('insight.elapsed')}>
            {work.startedAt && work.completedAt ? (
              duration(Date.parse(work.completedAt) - Date.parse(work.startedAt))
            ) : (
              <Empty />
            )}
          </DescriptionItem>
        </Descriptions>
      </Section>
    </>
  )
}
