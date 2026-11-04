import { Download, Play, Plus } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { createDataColumns, DataTable } from '@/components/biz/data-table'
import { CodeName, DateTime, DocNo } from '@/components/biz/display'
import { FilterBar, FilterItem } from '@/components/biz/filter-bar'
import { OptionSelect } from '@/components/biz/option-select'
import { PageContainer, Panel } from '@/components/biz/page-container'
import { RowActions } from '@/components/biz/row-actions'
import { StatusBadge, TagLabel } from '@/components/biz/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { usageStatusMeta } from '@/config/status'
import { useConfirm } from '@/hooks/use-confirm'
import { FILTER_ALL } from '@/lib/master-data'
import { codeNameText } from '@/lib/typography'
import { useDb } from '@/mock/db'
import { useSettings } from '@/stores/settings'
import type { PutawayRule } from '@/types/putaway-rule'
import type { UsageStatus } from '@/types/wms'
import { enabledLineCount } from './putaway-rule-shared'
import { PutawayRuleSimulatorSheet } from './putaway-rule-simulator-sheet'

interface Filters {
  warehouseCode: string
  keyword: string
  customerId: string
  scope: string
  status: string
}

export function PutawayRuleListPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const currentWarehouse = useSettings((s) => s.warehouseCode)
  const rules = useDb((s) => s.putawayRules)
  const warehouseMasters = useDb((s) => s.warehouseMasters)
  const customerMasters = useDb((s) => s.customerMasters)
  const setPutawayRuleStatus = useDb((s) => s.setPutawayRuleStatus)
  const { confirm } = useConfirm()

  const emptyFilters: Filters = {
    warehouseCode: currentWarehouse,
    keyword: '',
    customerId: FILTER_ALL,
    scope: FILTER_ALL,
    status: FILTER_ALL,
  }
  const [draft, setDraft] = useState<Filters>(emptyFilters)
  const [filters, setFilters] = useState<Filters>(emptyFilters)
  const [simulator, setSimulator] = useState<{ open: boolean; ruleCode?: string }>({ open: false })

  const warehouses = useMemo(
    () => warehouseMasters.filter((warehouse) => warehouse.status === 'ENABLED'),
    [warehouseMasters],
  )

  const filtered = useMemo(
    () =>
      rules
        .filter((rule) => {
          if (filters.warehouseCode !== FILTER_ALL && rule.warehouseCode !== filters.warehouseCode) return false
          if (filters.keyword) {
            const keyword = filters.keyword.trim().toLowerCase()
            if (!rule.code.toLowerCase().includes(keyword) && !rule.name.toLowerCase().includes(keyword)) {
              return false
            }
          }
          if (
            filters.customerId !== FILTER_ALL &&
            !rule.customerIds.includes(filters.customerId) &&
            rule.customerIds.length > 0
          ) {
            return false
          }
          if (filters.scope === 'DEFAULT' && rule.customerIds.length > 0) return false
          if (filters.scope === 'CUSTOMER' && rule.customerIds.length === 0) return false
          if (filters.status !== FILTER_ALL && rule.status !== filters.status) return false
          return true
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [filters, rules],
  )

  const toggleStatus = useCallback(
    async (rule: PutawayRule) => {
      const next: UsageStatus = rule.status === 'ENABLED' ? 'DISABLED' : 'ENABLED'
      const ok = await confirm({
        title: t(next === 'ENABLED' ? 'putawayRule.confirm.enableTitle' : 'putawayRule.confirm.disableTitle'),
        description: t(next === 'ENABLED' ? 'putawayRule.confirm.enableDesc' : 'putawayRule.confirm.disableDesc', {
          code: rule.code,
        }),
        confirmText: t(next === 'ENABLED' ? 'putawayRule.confirm.confirmEnable' : 'putawayRule.confirm.confirmDisable'),
        variant: next === 'DISABLED' ? 'destructive' : 'default',
      })
      if (!ok) return
      const result = setPutawayRuleStatus(rule.code, next)
      if (!result.ok) {
        toast.error(t(result.errorKey, result.params))
        return
      }
      toast.success(
        t(next === 'ENABLED' ? 'putawayRule.confirm.enabledToast' : 'putawayRule.confirm.disabledToast', {
          code: rule.code,
        }),
      )
    },
    [confirm, setPutawayRuleStatus, t],
  )

  const columns = useMemo(() => {
    const col = createDataColumns<PutawayRule>()
    return col.columns([
      col.accessor('code', {
        header: t('putawayRule.columns.code'),
        enableHiding: false,
        meta: { pin: 'left', label: t('putawayRule.columns.code') },
        cell: ({ row }) => (
          <DocNo onClick={() => navigate(`/wms/rules/putaway/${row.original.code}`)}>{row.original.code}</DocNo>
        ),
      }),
      col.accessor('name', {
        header: t('putawayRule.columns.name'),
        meta: { label: t('putawayRule.columns.name') },
        cell: ({ getValue }) => (
          <span className="block max-w-64 truncate" title={getValue()}>
            {getValue()}
          </span>
        ),
      }),
      col.accessor('warehouseCode', {
        header: t('putawayRule.columns.warehouse'),
        cell: ({ getValue }) => (
          <CodeName
            code={getValue()}
            name={warehouseMasters.find((warehouse) => warehouse.code === getValue())?.name}
          />
        ),
      }),
      col.display({
        id: 'customers',
        header: t('putawayRule.columns.customers'),
        cell: ({ row }) => {
          const rule = row.original
          if (rule.customerIds.length === 0) {
            return <TagLabel tone="blue">{t('putawayRule.columns.defaultScope')}</TagLabel>
          }
          return (
            <span className="flex flex-wrap gap-1">
              {rule.customerIds.map((customerId) => {
                const customer = customerMasters.find((candidate) => candidate.id === customerId)
                return (
                  <TagLabel key={customerId} tone="cyan">
                    {customer ? codeNameText(customer.code, customer.name) : customerId}
                  </TagLabel>
                )
              })}
            </span>
          )
        },
      }),
      col.display({
        id: 'lineCount',
        header: t('putawayRule.columns.lineCount'),
        meta: { align: 'right' },
        cell: ({ row }) => (
          <span className="tabular-nums">
            {t('putawayRule.columns.lineCountValue', {
              total: row.original.lines.length,
              enabled: enabledLineCount(row.original),
            })}
          </span>
        ),
      }),
      col.accessor('status', {
        header: t('putawayRule.columns.status'),
        cell: ({ getValue }) => <StatusBadge meta={usageStatusMeta[getValue()]} />,
      }),
      col.accessor('updatedAt', {
        header: t('putawayRule.columns.updatedAt'),
        enableSorting: true,
        sortFn: 'datetime',
        cell: ({ getValue }) => <DateTime value={getValue()} />,
      }),
      col.accessor('updatedBy', {
        header: t('putawayRule.columns.updatedBy'),
        cell: ({ getValue }) => <span className="text-muted-foreground">{getValue()}</span>,
      }),
      col.display({
        id: 'actions',
        header: t('putawayRule.columns.actions'),
        enableHiding: false,
        meta: { pin: 'right' },
        cell: ({ row }) => {
          const rule = row.original
          return (
            <RowActions
              max={3}
              actions={[
                {
                  key: 'edit',
                  label: t('putawayRule.edit'),
                  onClick: () => navigate(`/wms/rules/putaway/${rule.code}/edit`),
                },
                {
                  key: 'simulate',
                  label: t('putawayRule.simulateShort'),
                  onClick: () => setSimulator({ open: true, ruleCode: rule.code }),
                },
                {
                  key: 'toggle',
                  label: t(rule.status === 'ENABLED' ? 'putawayRule.disable' : 'putawayRule.enable'),
                  danger: rule.status === 'ENABLED',
                  onClick: () => void toggleStatus(rule),
                },
              ]}
            />
          )
        },
      }),
    ])
  }, [customerMasters, navigate, t, toggleStatus, warehouseMasters])

  return (
    <PageContainer
      fill
      title={t('menu.putawayRules')}
      actions={
        <>
          <Button variant="outline" onClick={() => setSimulator({ open: true })}>
            <Play data-icon="inline-start" />
            {t('putawayRule.simulate')}
          </Button>
          <Button variant="outline" onClick={() => toast.info(t('putawayRule.exportMock'))}>
            <Download data-icon="inline-start" />
            {t('common.export')}
          </Button>
          <Button onClick={() => navigate('/wms/rules/putaway/new')}>
            <Plus data-icon="inline-start" />
            {t('putawayRule.create')}
          </Button>
        </>
      }
    >
      <Panel className="p-4">
        <FilterBar
          columns={6}
          onSearch={() => setFilters(draft)}
          onReset={() => {
            setDraft(emptyFilters)
            setFilters(emptyFilters)
          }}
        >
          <FilterItem label={t('putawayRule.filters.warehouse')}>
            <OptionSelect
              allOption
              value={draft.warehouseCode}
              onValueChange={(value) => setDraft({ ...draft, warehouseCode: value })}
              options={warehouses.map((warehouse) => ({
                value: warehouse.code,
                label: codeNameText(warehouse.code, warehouse.name),
              }))}
            />
          </FilterItem>
          <FilterItem label={t('putawayRule.filters.keyword')}>
            <Input
              value={draft.keyword}
              placeholder={t('putawayRule.filters.keywordPlaceholder')}
              onChange={(e) => setDraft({ ...draft, keyword: e.target.value })}
            />
          </FilterItem>
          <FilterItem label={t('putawayRule.filters.customer')}>
            <OptionSelect
              allOption
              value={draft.customerId}
              onValueChange={(value) => setDraft({ ...draft, customerId: value })}
              options={customerMasters.map((customer) => ({
                value: customer.id,
                label: codeNameText(customer.code, customer.name),
              }))}
            />
          </FilterItem>
          <FilterItem label={t('putawayRule.filters.scope')}>
            <OptionSelect
              allOption
              value={draft.scope}
              onValueChange={(value) => setDraft({ ...draft, scope: value })}
              options={[
                { value: 'DEFAULT', label: t('putawayRule.scope.DEFAULT') },
                { value: 'CUSTOMER', label: t('putawayRule.scope.CUSTOMER') },
              ]}
            />
          </FilterItem>
          <FilterItem label={t('putawayRule.filters.status')}>
            <OptionSelect
              allOption
              value={draft.status}
              onValueChange={(value) => setDraft({ ...draft, status: value })}
              options={[
                { value: 'ENABLED', label: t('status.usage.ENABLED') },
                { value: 'DISABLED', label: t('status.usage.DISABLED') },
              ]}
            />
          </FilterItem>
        </FilterBar>
      </Panel>

      <Panel className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <DataTable
          className="flex-1"
          data={filtered}
          columns={columns}
          getRowId={(rule) => rule.code}
          selectable={false}
          emptyText={t('putawayRule.listEmpty')}
        />
      </Panel>

      {simulator.open && (
        <PutawayRuleSimulatorSheet
          open={simulator.open}
          ruleCode={simulator.ruleCode}
          defaultWarehouseCode={filters.warehouseCode !== FILTER_ALL ? filters.warehouseCode : currentWarehouse}
          onClose={() => setSimulator({ open: false })}
        />
      )}
    </PageContainer>
  )
}
