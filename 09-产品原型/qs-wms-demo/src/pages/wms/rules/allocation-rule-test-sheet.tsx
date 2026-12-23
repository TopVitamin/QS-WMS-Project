import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { createDataColumns, DataTable } from '@/components/biz/data-table'
import { BizCode, DateTime, Empty, Num } from '@/components/biz/display'
import { DetailSheet } from '@/components/biz/detail-sheet'
import { FormField, FormGrid } from '@/components/biz/form-field'
import { OptionSelect } from '@/components/biz/option-select'
import { Section } from '@/components/biz/page-container'
import { TagLabel } from '@/components/biz/status-badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Input } from '@/components/ui/input'
import {
  sortAllocationRulesByPriority,
  simulateAllocation,
  simulationToday,
  type AllocationCandidateRow,
} from '@/lib/allocation-rule'
import { codeNameText } from '@/lib/typography'
import { useDb } from '@/mock/db'
import { allocationBlocked } from '@/mock/outbound-actions'
import type { AllocationRule } from '@/types/allocation-rule'
import { useAllocationRuleLabels } from './allocation-rule-shared'

interface AllocationRuleTestSheetProps {
  open: boolean
  onClose: () => void
  warehouseCode: string
  rule?: AllocationRule
}

type PackageForm = 'PIECE' | 'PALLET'

const STATUS_TONE: Record<'SELECTED' | 'ELIGIBLE' | 'FILTERED', 'green' | 'gray' | 'orange'> = {
  SELECTED: 'green',
  ELIGIBLE: 'gray',
  FILTERED: 'orange',
}

export function AllocationRuleTestSheet({ open, onClose, warehouseCode, rule }: AllocationRuleTestSheetProps) {
  const { t } = useTranslation()
  const rules = useDb((s) => s.allocationRules)
  const customers = useDb((s) => s.customerMasters)
  const skuMasters = useDb((s) => s.skuMasters)
  const inventory = useDb((s) => s.inventory)
  const locationMasters = useDb((s) => s.locationMasters)
  const warehouseMasters = useDb((s) => s.warehouseMasters)
  const skuAllocationControls = useDb((s) => s.skuAllocationControls)
  const inventoryCounts = useDb((s) => s.inventoryCounts)
  const { batchText, locationText } = useAllocationRuleLabels()

  const availableRules = useMemo(
    () =>
      sortAllocationRulesByPriority(
        rules.filter(
          (candidate) =>
            candidate.warehouseCode === warehouseCode &&
            (candidate.status === 'ENABLED' || candidate.code === rule?.code),
        ),
      ),
    [rule?.code, rules, warehouseCode],
  )
  const enabledCustomers = useMemo(() => customers.filter((customer) => customer.status === 'ENABLED'), [customers])
  const [ruleCode, setRuleCode] = useState(rule?.code ?? availableRules[0]?.code ?? '')
  const [ownerId, setOwnerId] = useState(
    enabledCustomers.find((customer) => customer.id === 'C10028')?.id ?? enabledCustomers[0]?.id ?? '',
  )
  const [skuCode, setSkuCode] = useState('')
  const [qty, setQty] = useState('1')
  const [packageForm, setPackageForm] = useState<PackageForm>('PIECE')
  const [specifiedBatch, setSpecifiedBatch] = useState('')

  const selectedRule = availableRules.find((candidate) => candidate.code === ruleCode)
  const ownerSkus = useMemo(
    () => skuMasters.filter((sku) => sku.customerId === ownerId && sku.status === 'ENABLED' && sku.code),
    [ownerId, skuMasters],
  )
  const defaultSku = ownerSkus.find((sku) => sku.code === 'A001')?.code ?? ownerSkus[0]?.code ?? ''
  const effectiveSku = skuCode || defaultSku
  const skuMaster = ownerSkus.find((sku) => sku.code === effectiveSku)
  const warehouse = warehouseMasters.find((candidate) => candidate.code === warehouseCode)
  const today = simulationToday(warehouse?.timezone)

  const result = useMemo(() => {
    const qtyNumber = Number(qty)
    if (!selectedRule || !ownerId || !effectiveSku || !Number.isInteger(qtyNumber) || qtyNumber <= 0) return undefined
    return simulateAllocation(
      selectedRule,
      {
        warehouseCode,
        customerId: ownerId,
        skuCode: effectiveSku,
        qty: qtyNumber,
        packageForm,
        specifiedBatchNo: specifiedBatch.trim() || undefined,
      },
      {
        inventory,
        locationMasters,
        skuMaster: skuMaster
          ? {
              expiryEnabled: skuMaster.expiryEnabled,
              nearExpiryDays: skuMaster.nearExpiryDays,
              expiredDays: skuMaster.expiredDays,
            }
          : undefined,
        today,
        blocked: allocationBlocked({ skuAllocationControls, inventoryCounts }, warehouseCode, ownerId, effectiveSku),
      },
    )
  }, [
    effectiveSku,
    inventory,
    locationMasters,
    ownerId,
    packageForm,
    qty,
    selectedRule,
    skuMaster,
    specifiedBatch,
    skuAllocationControls,
    inventoryCounts,
    today,
    warehouseCode,
  ])

  const columns = useMemo(() => {
    const col = createDataColumns<AllocationCandidateRow>()
    return col.columns([
      col.accessor('status', {
        header: t('allocationRule.test.columns.status'),
        cell: ({ getValue }) => (
          <TagLabel tone={STATUS_TONE[getValue() as keyof typeof STATUS_TONE]}>
            {t(`allocationRule.test.status.${getValue()}`)}
          </TagLabel>
        ),
      }),
      col.accessor('locationCode', {
        header: t('allocationRule.test.columns.location'),
        cell: ({ row }) => (
          <div className="flex min-w-0 flex-col gap-0.5">
            <BizCode>{row.original.locationCode}</BizCode>
            <span className="text-xs text-muted-foreground">
              {row.original.locationType === 'OTHER'
                ? t('allocationRule.test.columns.locationType')
                : t(`allocationRule.locationTypes.${row.original.locationType}`)}
            </span>
          </div>
        ),
      }),
      col.accessor('batchNo', {
        header: t('allocationRule.test.columns.batch'),
        cell: ({ row }) => (
          <div className="flex min-w-0 flex-col gap-0.5">
            {row.original.batchNo ? <BizCode>{row.original.batchNo}</BizCode> : <Empty />}
            <span className="truncate text-xs text-muted-foreground">
              {row.original.wmsBatchNo || t('common.empty')}
            </span>
          </div>
        ),
      }),
      col.accessor('expiryDate', {
        header: t('allocationRule.test.columns.expiry'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.accessor('firstInboundAt', {
        header: t('allocationRule.test.columns.firstInbound'),
        cell: ({ getValue }) => <DateTime value={getValue()} />,
      }),
      col.accessor('availableQty', {
        header: t('allocationRule.test.columns.available'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('selectedQty', {
        header: t('allocationRule.test.columns.selected'),
        meta: { align: 'right' },
        cell: ({ getValue }) => (getValue() > 0 ? <Num value={getValue()} /> : <Empty />),
      }),
      col.accessor('reason', {
        header: t('allocationRule.test.columns.reason'),
        cell: ({ getValue }) =>
          getValue() ? (
            <span className="text-muted-foreground">{t(`allocationRule.test.reasons.${getValue()}`)}</span>
          ) : (
            t('allocationRule.test.reasonNone')
          ),
      }),
    ])
  }, [t])

  if (!open) return null

  return (
    <DetailSheet
      open={open}
      onClose={onClose}
      title={t('allocationRule.test.title')}
      description={t('allocationRule.test.desc')}
    >
      <Alert>
        <AlertTitle>{t('allocationRule.test.simulationOnly')}</AlertTitle>
        <AlertDescription>{t('allocationRule.bannerDesc')}</AlertDescription>
      </Alert>

      <Section title={t('allocationRule.sectionBasic')}>
        <FormGrid columns={4}>
          <FormField label={t('allocationRule.test.rule')} required span={2}>
            <OptionSelect
              value={ruleCode}
              onValueChange={setRuleCode}
              placeholder={t('allocationRule.test.noRule')}
              options={availableRules.map((candidate) => ({
                value: candidate.code,
                label: codeNameText(candidate.code, candidate.name),
              }))}
            />
          </FormField>
          <FormField label={t('allocationRule.test.owner')} required>
            <OptionSelect
              value={ownerId}
              onValueChange={(value) => {
                setOwnerId(value)
                setSkuCode('')
              }}
              options={enabledCustomers.map((customer) => ({
                value: customer.id,
                label: codeNameText(customer.code, customer.name),
              }))}
            />
          </FormField>
          <FormField label={t('allocationRule.test.sku')} required>
            <OptionSelect
              value={effectiveSku}
              onValueChange={setSkuCode}
              options={ownerSkus.map((sku) => ({
                value: sku.code,
                label: codeNameText(sku.code, sku.name),
              }))}
            />
          </FormField>
          <FormField label={t('allocationRule.test.qty')} required>
            <Input type="number" min={1} value={qty} onChange={(event) => setQty(event.target.value)} />
          </FormField>
          <FormField label={t('allocationRule.test.packageForm')}>
            <OptionSelect<PackageForm>
              value={packageForm}
              onValueChange={setPackageForm}
              options={[
                { value: 'PIECE', label: t('allocationRule.test.packagePiece') },
                { value: 'PALLET', label: t('allocationRule.test.packagePallet') },
              ]}
            />
          </FormField>
          <FormField
            label={t('allocationRule.test.specifiedBatch')}
            hint={t('allocationRule.test.specifiedBatchPlaceholder')}
          >
            <Input
              value={specifiedBatch}
              placeholder={t('allocationRule.test.specifiedBatchPlaceholder')}
              onChange={(event) => setSpecifiedBatch(event.target.value)}
            />
          </FormField>
        </FormGrid>
        {selectedRule && (
          <p className="mt-3 text-sm text-muted-foreground">
            {t('allocationRule.test.ruleHint', {
              name: selectedRule.name,
              batch: batchText(selectedRule),
              location: locationText(selectedRule),
            })}
          </p>
        )}
      </Section>

      {!selectedRule ? (
        <Section title={t('allocationRule.test.title')}>
          <p className="text-sm text-muted-foreground">{t('allocationRule.test.noRule')}</p>
        </Section>
      ) : !result ? (
        <Section title={t('allocationRule.test.title')}>
          <p className="text-sm text-muted-foreground">{t('allocationRule.test.noInventory')}</p>
        </Section>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
            {[
              {
                label: t('allocationRule.test.summaryEligibleRows'),
                value: result.rows.filter((row) => row.status !== 'FILTERED').length,
              },
              { label: t('allocationRule.test.summaryEligibleQty'), value: result.eligibleQty },
              { label: t('allocationRule.test.summarySelectedRows'), value: result.selected.length },
              { label: t('allocationRule.test.summaryAllocatedQty'), value: result.allocatedQty },
              { label: t('allocationRule.test.summaryGapQty'), value: result.gapQty },
            ].map((item) => (
              <div key={item.label} className="rounded-lg border bg-card p-3">
                <div className="text-xs text-muted-foreground">{item.label}</div>
                <div className="mt-0.5 text-xl font-semibold tabular-nums">
                  <Num value={item.value} />
                </div>
              </div>
            ))}
          </div>

          <Section title={t('allocationRule.test.batchOrder')}>
            {result.batchOrder.length ? (
              <div className="flex flex-wrap gap-2">
                {result.batchOrder.map((batch, index) => (
                  <span
                    key={`${batch}-${index}`}
                    className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-sm"
                  >
                    <span className="text-xs text-muted-foreground">{index + 1}</span>
                    <BizCode>{batch}</BizCode>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t('allocationRule.test.batchOrderEmpty')}</p>
            )}
          </Section>

          {result.selected.length > 0 && (
            <Section title={t('allocationRule.test.selectedTitle')} flush>
              <DataTable
                data={result.selected}
                columns={columns}
                getRowId={(row) => row.id}
                selectable={false}
                showColumnSettings={false}
                paginate={false}
              />
            </Section>
          )}

          <Section title={t('allocationRule.test.candidateTitle')} flush>
            <DataTable
              data={result.rows}
              columns={columns}
              getRowId={(row) => row.id}
              selectable={false}
              showColumnSettings={false}
              paginate={false}
            />
          </Section>
        </>
      )}
    </DetailSheet>
  )
}
