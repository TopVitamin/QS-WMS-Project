import { EMPTY_TEXT } from '@/lib/typography'
import { Download } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { createDataColumns, DataTable } from '@/components/biz/data-table'
import { DateRangePickerField } from '@/components/biz/date-range-picker-field'
import { DateTime, DocNo, Empty } from '@/components/biz/display'
import { FilterBar, FilterItem } from '@/components/biz/filter-bar'
import { OptionSelect } from '@/components/biz/option-select'
import { PageContainer, Panel, Section } from '@/components/biz/page-container'
import { Descriptions, DescriptionItem } from '@/components/biz/descriptions'
import { DetailSheet } from '@/components/biz/detail-sheet'
import { TagLabel } from '@/components/biz/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useUrlListState } from '@/hooks/use-url-list-state'
import { auditChangeRows, emptyAuditFilters, matchAudit } from '@/lib/audit-query'
import { auditObjectPath } from '@/lib/action-audit'
import { useDb, useLookups } from '@/mock/db'
import { useSettings } from '@/stores/settings'
import type { AuditLog } from '@/types/wms'

export function OperationLogPage() {
  const { t } = useTranslation()
  const logs = useDb((s) => s.auditLogs)
  const warehouseCode = useSettings((s) => s.warehouseCode)
  const { customerName } = useLookups()
  const list = useUrlListState(emptyAuditFilters, [] as readonly never[])
  const { draft, setDraft, filters } = list
  const [openId, setOpenId] = useState<string>()
  const scoped = useMemo(() => logs.filter((l) => l.warehouseCode === warehouseCode), [logs, warehouseCode])
  const rows = useMemo(
    () =>
      logs.filter((l) => matchAudit(l, filters, warehouseCode)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [logs, filters, warehouseCode],
  )
  const selected = scoped.find((l) => l.id === openId)
  const options = (field: keyof AuditLog) =>
    [...new Set(scoped.map((l) => l[field]).filter((v): v is string => typeof v === 'string' && v !== ''))]
      .sort()
      .map((value) => ({ value, label: value }))
  const enumOptions = (field: keyof AuditLog) =>
    options(field).map((o) => ({ ...o, label: t(`alignment.${o.value}`, { defaultValue: o.value }) }))
  const actionText = (l: AuditLog) =>
    l.command
      ? t(`alignment.command${l.command}`, { defaultValue: l.command })
      : t(`alignment.action${l.actionName}`, { defaultValue: t(`audit.action.${l.action}`) })
  const resultTag = (l: AuditLog) =>
    l.result ? (
      <TagLabel
        meta={{
          labelKey: `alignment.${l.result}`,
          tone: l.result === 'SUCCESS' ? 'green' : l.result === 'REJECTED' ? 'red' : 'orange',
        }}
      />
    ) : (
      <Empty />
    )
  const col = createDataColumns<AuditLog>()
  const columns = col.columns([
    col.accessor('id', {
      header: t('alignment.auditId'),
      cell: ({ row }) => <DocNo onClick={() => setOpenId(row.original.id)}>{row.original.id}</DocNo>,
    }),
    col.accessor('createdAt', {
      header: t('common.createdAt'),
      enableSorting: true,
      sortFn: 'datetime',
      cell: ({ getValue }) => <DateTime value={getValue()} />,
    }),
    col.display({ id: 'action', header: t('inbound.tabs.logAction'), cell: ({ row }) => actionText(row.original) }),
    col.display({ id: 'result', header: t('alignment.result'), cell: ({ row }) => resultTag(row.original) }),
    col.accessor('module', {
      header: t('alignment.module'),
      cell: ({ getValue }) => (getValue() ? t(`alignment.${getValue()}`) : <Empty />),
    }),
    col.accessor('refType', { header: t('audit.object'), cell: ({ getValue }) => t(`audit.refType.${getValue()}`) }),
    col.accessor('refNo', {
      header: t('audit.refNo'),
      cell: ({ row }) => <DocNo onClick={() => setOpenId(row.original.id)}>{row.original.refNo}</DocNo>,
    }),
    col.accessor('jobNo', { header: t('alignment.jobNo') }),
    col.accessor('operator', { header: t('common.operator') }),
    col.accessor('terminal', { header: t('alignment.terminal') }),
    col.accessor('warehouseCode', { header: t('common.warehouse') }),
    col.accessor('customerId', {
      header: t('common.customer'),
      cell: ({ getValue }) => (getValue() ? customerName(getValue()!) : <Empty />),
    }),
    col.accessor('detail', {
      header: t('inbound.tabs.logDetail'),
      cell: ({ getValue }) => (
        <span className="block max-w-72 truncate" title={getValue()}>
          {getValue() ?? EMPTY_TEXT}
        </span>
      ),
    }),
  ])
  const select = (key: keyof typeof draft, label: string, opts: { value: string; label: string }[]) => (
    <FilterItem label={t(label)}>
      <OptionSelect
        allOption
        value={draft[key]}
        onValueChange={(v) => setDraft({ ...draft, [key]: v })}
        options={opts}
      />
    </FilterItem>
  )
  const formatChange = (value: unknown) =>
    typeof value === 'boolean' ? t(value ? 'common.yes' : 'common.no') : String(value ?? EMPTY_TEXT)
  const path = selected ? auditObjectPath(useDb.getState(), selected, warehouseCode) : undefined
  return (
    <PageContainer
      fill
      title={t('menu.operationLogs')}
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
              {select('module', 'alignment.module', enumOptions('module'))}
              {select('result', 'alignment.result', enumOptions('result'))}
              {select('terminal', 'alignment.terminal', enumOptions('terminal'))}
              {select(
                'customerId',
                'common.customer',
                options('customerId').map((o) => ({ ...o, label: customerName(o.value) })),
              )}
            </>
          }
        >
          <FilterItem label={t('audit.refNo')}>
            <Input
              value={draft.refNo}
              placeholder={t('audit.refNoPlaceholder')}
              onChange={(e) => setDraft({ ...draft, refNo: e.target.value })}
            />
          </FilterItem>
          {select(
            'refType',
            'audit.object',
            options('refType').map((o) => ({ ...o, label: t(`audit.refType.${o.value}`) })),
          )}
          {select(
            'action',
            'inbound.tabs.logAction',
            [...new Set(scoped.map((l) => l.actionName ?? l.action))].map((value) => ({
              value,
              label: actionText(scoped.find((l) => (l.actionName ?? l.action) === value)!),
            })),
          )}
          {select('operator', 'common.operator', options('operator'))}
          <FilterItem label={t('common.createdAt')}>
            <DateRangePickerField
              value={{ from: draft.from, to: draft.to }}
              onChange={(r) => setDraft({ ...draft, from: r.from, to: r.to })}
            />
          </FilterItem>
        </FilterBar>
      </Panel>
      <Panel className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <DataTable
          className="flex-1"
          data={rows}
          columns={columns}
          getRowId={(r) => r.id}
          onRowClick={(r) => setOpenId(r.id)}
          pageSize={20}
        />
      </Panel>
      {selected && (
        <DetailSheet open onClose={() => setOpenId(undefined)} title={`${t('menu.operationLogs')} · ${selected.id}`}>
          <Section title={t('audit.object')}>
            <Descriptions columns={3}>
              <DescriptionItem label={t('alignment.module')}>
                {selected.module ? t(`alignment.${selected.module}`) : EMPTY_TEXT}
              </DescriptionItem>
              <DescriptionItem label={t('audit.object')}>{t(`audit.refType.${selected.refType}`)}</DescriptionItem>
              <DescriptionItem label={t('audit.refNo')}>{selected.refNo}</DescriptionItem>
              <DescriptionItem label={t('alignment.jobNo')}>{selected.jobNo ?? EMPTY_TEXT}</DescriptionItem>
            </Descriptions>
          </Section>
          <Section title={t('inbound.tabs.logAction')}>
            <Descriptions columns={3}>
              <DescriptionItem label={t('inbound.tabs.logAction')}>{actionText(selected)}</DescriptionItem>
              <DescriptionItem label={t('alignment.result')}>{resultTag(selected)}</DescriptionItem>
              <DescriptionItem label={t('alignment.resultNote')} multiline>
                {selected.resultNote ? t(selected.resultNote, selected.resultParams) : (selected.detail ?? EMPTY_TEXT)}
              </DescriptionItem>
              <DescriptionItem label={t('alignment.changeSummary')} multiline>
                {selected.changeSummary ? (
                  <div className="space-y-1">
                    {auditChangeRows(selected.changeSummary).map((change, index) => (
                      <p key={change.field || index}>
                        {change.field ? t(`alignment.field${change.field}`, { defaultValue: change.field }) + ': ' : ''}
                        {change.field ? `${formatChange(change.before)} → ` : ''}
                        {formatChange(change.after)}
                      </p>
                    ))}
                  </div>
                ) : (
                  EMPTY_TEXT
                )}
              </DescriptionItem>
            </Descriptions>
          </Section>
          <Section title={t('alignment.trace')}>
            <Descriptions columns={3}>
              <DescriptionItem label={t('common.operator')}>{selected.operator}</DescriptionItem>
              <DescriptionItem label={t('common.createdAt')}>
                <DateTime value={selected.createdAt} />
              </DescriptionItem>
              <DescriptionItem label={t('alignment.terminal')}>{selected.terminal ?? EMPTY_TEXT}</DescriptionItem>
              <DescriptionItem label={t('common.warehouse')}>{selected.warehouseCode ?? EMPTY_TEXT}</DescriptionItem>
              <DescriptionItem label={t('common.customer')}>
                {selected.customerId ? customerName(selected.customerId) : EMPTY_TEXT}
              </DescriptionItem>
            </Descriptions>
          </Section>
          {path ? (
            <Button variant="outline" asChild>
              <Link to={path}>{t('alignment.openOriginal')}</Link>
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">{t('alignment.originalUnavailable')}</p>
          )}
        </DetailSheet>
      )}
    </PageContainer>
  )
}
