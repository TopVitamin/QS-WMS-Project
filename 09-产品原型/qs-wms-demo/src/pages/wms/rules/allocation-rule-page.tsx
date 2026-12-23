import { Info, Play, Plus } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { createDataColumns, DataTable } from '@/components/biz/data-table'
import { CodeName, DocNo, Num } from '@/components/biz/display'
import { FilterBar, FilterItem } from '@/components/biz/filter-bar'
import { OptionSelect, UsageStatusFilter } from '@/components/biz/option-select'
import { PageContainer, Panel } from '@/components/biz/page-container'
import { RowActions } from '@/components/biz/row-actions'
import { StatusBadge } from '@/components/biz/status-badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { usageStatusMeta } from '@/config/status'
import { useConfirm } from '@/hooks/use-confirm'
import { FILTER_ALL } from '@/lib/master-data'
import { sortAllocationRulesByPriority } from '@/lib/allocation-rule'
import { codeNameText } from '@/lib/typography'
import { useDb } from '@/mock/db'
import { useSettings } from '@/stores/settings'
import type { UsageStatus } from '@/types/wms'
import type { AllocationRule } from '@/types/allocation-rule'
import { useAllocationRuleLabels } from './allocation-rule-shared'
import { AllocationRuleTestSheet } from './allocation-rule-test-sheet'

interface Filters {
  warehouseCode: string
  keyword: string
  status: string
}

/** 出库分配规则列表：一条规则同时包含库存周转和库位分配两阶段配置。 */
export function AllocationRulePage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const currentWarehouse = useSettings((s) => s.warehouseCode)
  const rules = useDb((s) => s.allocationRules)
  const warehouseMasters = useDb((s) => s.warehouseMasters)
  const setAllocationRuleStatus = useDb((s) => s.setAllocationRuleStatus)
  const { confirm } = useConfirm()
  const { ownerText, batchText, locationText } = useAllocationRuleLabels()

  const emptyFilters: Filters = { warehouseCode: currentWarehouse, keyword: '', status: FILTER_ALL }
  const [draft, setDraft] = useState<Filters>(emptyFilters)
  const [filters, setFilters] = useState<Filters>(emptyFilters)
  const [tester, setTester] = useState<{ open: boolean; ruleCode?: string }>({ open: false })

  const filtered = useMemo(
    () =>
      sortAllocationRulesByPriority(
        rules.filter((rule) => {
          if (filters.warehouseCode !== FILTER_ALL && rule.warehouseCode !== filters.warehouseCode) return false
          const keyword = filters.keyword.trim().toLowerCase()
          if (keyword && !rule.code.toLowerCase().includes(keyword) && !rule.name.toLowerCase().includes(keyword)) {
            return false
          }
          if (filters.status !== FILTER_ALL && rule.status !== filters.status) return false
          return true
        }),
      ),
    [filters, rules],
  )

  const toggleStatus = useCallback(
    async (rule: AllocationRule) => {
      const next: UsageStatus = rule.status === 'ENABLED' ? 'DISABLED' : 'ENABLED'
      const ok = await confirm({
        title: t(next === 'ENABLED' ? 'allocationRule.confirm.enableTitle' : 'allocationRule.confirm.disableTitle'),
        description: t(
          next === 'ENABLED' ? 'allocationRule.confirm.enableDesc' : 'allocationRule.confirm.disableDesc',
          { code: rule.code },
        ),
        confirmText: t(next === 'ENABLED' ? 'allocationRule.enable' : 'allocationRule.disable'),
        variant: next === 'DISABLED' ? 'destructive' : 'default',
      })
      if (!ok) return
      const result = setAllocationRuleStatus(rule.code, next)
      if (!result.ok) {
        toast.error(t(result.errorKey, result.params))
        return
      }
      toast.success(
        t(next === 'ENABLED' ? 'allocationRule.confirm.enabledToast' : 'allocationRule.confirm.disabledToast', {
          code: rule.code,
        }),
      )
    },
    [confirm, setAllocationRuleStatus, t],
  )

  const columns = useMemo(() => {
    const col = createDataColumns<AllocationRule>()
    return col.columns([
      col.accessor('priority', {
        header: t('allocationRule.columns.priority'),
        enableHiding: false,
        meta: { pin: 'left', align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} className="font-medium" />,
      }),
      col.accessor('code', {
        header: t('allocationRule.columns.code'),
        cell: ({ row }) => (
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex min-w-0 items-center gap-2">
              <DocNo onClick={() => navigate(`/wms/rules/turnover/${row.original.code}/edit`)}>
                {row.original.code}
              </DocNo>
              <CodeName
                code={row.original.warehouseCode}
                name={warehouseMasters.find((warehouse) => warehouse.code === row.original.warehouseCode)?.name}
                layout="stacked"
                className="text-xs"
              />
            </div>
            <span className="truncate text-xs text-muted-foreground" title={row.original.name}>
              {row.original.name}
            </span>
          </div>
        ),
      }),
      col.accessor((rule) => ownerText(rule), {
        id: 'owner',
        header: t('allocationRule.columns.owner'),
        cell: ({ getValue }) => <span className="whitespace-nowrap">{getValue()}</span>,
      }),
      col.accessor((rule) => batchText(rule), {
        id: 'batch',
        header: t('allocationRule.columns.batch'),
        cell: ({ getValue }) => (
          <span className="block max-w-72 truncate text-muted-foreground" title={getValue()}>
            {getValue()}
          </span>
        ),
      }),
      col.accessor((rule) => locationText(rule), {
        id: 'location',
        header: t('allocationRule.columns.location'),
        cell: ({ getValue }) => (
          <span className="block max-w-80 truncate text-muted-foreground" title={getValue()}>
            {getValue()}
          </span>
        ),
      }),
      col.accessor('status', {
        header: t('allocationRule.columns.status'),
        cell: ({ getValue }) => <StatusBadge meta={usageStatusMeta[getValue()]} />,
      }),
      col.display({
        id: 'actions',
        header: t('allocationRule.columns.actions'),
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
                  label: t('allocationRule.edit'),
                  onClick: () => navigate(`/wms/rules/turnover/${rule.code}/edit`),
                },
                {
                  key: 'test',
                  label: t('allocationRule.testOne'),
                  onClick: () => setTester({ open: true, ruleCode: rule.code }),
                },
                {
                  key: 'toggle',
                  label: t(rule.status === 'ENABLED' ? 'allocationRule.disable' : 'allocationRule.enable'),
                  danger: rule.status === 'ENABLED',
                  onClick: () => void toggleStatus(rule),
                },
              ]}
            />
          )
        },
      }),
    ])
  }, [batchText, locationText, navigate, ownerText, t, toggleStatus, warehouseMasters])

  const testRule = tester.ruleCode ? rules.find((rule) => rule.code === tester.ruleCode) : undefined

  return (
    <PageContainer
      fill
      title={t('allocationRule.title')}
      description={t('allocationRule.intro')}
      actions={
        <>
          <Button variant="outline" onClick={() => setTester({ open: true })}>
            <Play data-icon="inline-start" />
            {t('allocationRule.testAll')}
          </Button>
          <Button onClick={() => navigate('/wms/rules/turnover/new')}>
            <Plus data-icon="inline-start" />
            {t('allocationRule.create')}
          </Button>
        </>
      }
    >
      <Alert>
        <Info />
        <AlertTitle>{t('allocationRule.bannerTitle')}</AlertTitle>
        <AlertDescription>{t('allocationRule.bannerDesc')}</AlertDescription>
      </Alert>

      <Panel className="p-4">
        <FilterBar
          columns={6}
          onSearch={() => setFilters(draft)}
          onReset={() => {
            setDraft(emptyFilters)
            setFilters(emptyFilters)
          }}
        >
          <FilterItem label={t('allocationRule.filters.warehouse')}>
            <OptionSelect
              allOption
              value={draft.warehouseCode}
              onValueChange={(value) => setDraft({ ...draft, warehouseCode: value })}
              options={warehouseMasters.map((warehouse) => ({
                value: warehouse.code,
                label: codeNameText(warehouse.code, warehouse.name),
              }))}
            />
          </FilterItem>
          <FilterItem label={t('allocationRule.filters.keyword')}>
            <Input
              value={draft.keyword}
              placeholder={t('allocationRule.filters.keyword')}
              onChange={(event) => setDraft({ ...draft, keyword: event.target.value })}
            />
          </FilterItem>
          <FilterItem label={t('allocationRule.filters.status')}>
            <UsageStatusFilter value={draft.status} onValueChange={(value) => setDraft({ ...draft, status: value })} />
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
        />
      </Panel>

      {tester.open && (
        <AllocationRuleTestSheet
          open
          onClose={() => setTester({ open: false })}
          warehouseCode={
            testRule?.warehouseCode ?? (filters.warehouseCode === FILTER_ALL ? currentWarehouse : filters.warehouseCode)
          }
          rule={testRule}
        />
      )}
    </PageContainer>
  )
}
