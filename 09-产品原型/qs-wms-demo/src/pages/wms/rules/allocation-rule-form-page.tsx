import { ArrowLeft, Info } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { CodeName } from '@/components/biz/display'
import { FormField, FormGrid } from '@/components/biz/form-field'
import { OptionSelect } from '@/components/biz/option-select'
import { PageContainer, Section } from '@/components/biz/page-container'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { usageStatusMeta } from '@/config/status'
import { validateAllocationRule } from '@/lib/allocation-rule'
import { codeNameText } from '@/lib/typography'
import { useDb } from '@/mock/db'
import { useSettings } from '@/stores/settings'
import {
  ALLOCATION_LOCATION_TYPES,
  BATCH_STRATEGIES,
  LOCATION_STRATEGIES,
  SPECIFIED_BATCH_POLICIES,
  type AllocationLocationType,
  type AllocationRuleInput,
  type LocationStrategy,
} from '@/types/allocation-rule'
import type { UsageStatus } from '@/types/wms'

const emptyRule = (warehouseCode: string): AllocationRuleInput => ({
  code: '',
  name: '',
  warehouseCode,
  customerIds: [],
  priority: 50,
  status: 'ENABLED',
  batch: { defaultStrategy: 'FEFO', specifiedPolicy: 'FALLBACK', allowNearExpiry: true },
  location: {
    allowedTypes: ['PICK', 'STORAGE'],
    packageMatch: true,
    strategies: ['CLEARANCE_FIRST', 'MIN_LOCATIONS'],
  },
  description: '',
})

export function AllocationRuleCreatePage() {
  return <AllocationRuleFormPage mode="create" />
}

export function AllocationRuleEditPage() {
  const { code } = useParams<{ code: string }>()
  return <AllocationRuleFormPage key={code} mode="edit" code={code} />
}

function AllocationRuleFormPage({ mode, code }: { mode: 'create' | 'edit'; code?: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const currentWarehouse = useSettings((s) => s.warehouseCode)
  const rules = useDb((s) => s.allocationRules)
  const warehouseMasters = useDb((s) => s.warehouseMasters)
  const customerMasters = useDb((s) => s.customerMasters)
  const createAllocationRule = useDb((s) => s.createAllocationRule)
  const updateAllocationRule = useDb((s) => s.updateAllocationRule)

  const existing = code ? rules.find((rule) => rule.code === code) : undefined
  const [form, setForm] = useState<AllocationRuleInput>(() => {
    if (!existing) return emptyRule(currentWarehouse)
    const {
      createdAt: _createdAt,
      createdBy: _createdBy,
      updatedAt: _updatedAt,
      updatedBy: _updatedBy,
      ...input
    } = existing
    return { ...input, customerIds: input.customerIds ?? [] }
  })

  const customers = useMemo(
    () => customerMasters.filter((customer) => customer.status === 'ENABLED'),
    [customerMasters],
  )
  const warehouses = useMemo(
    () => warehouseMasters.filter((warehouse) => warehouse.status === 'ENABLED'),
    [warehouseMasters],
  )

  if (mode === 'edit' && !existing) return <Navigate to="/wms/rules/turnover" replace />

  const setBatch = (batch: Partial<AllocationRuleInput['batch']>) =>
    setForm({ ...form, batch: { ...form.batch, ...batch } })
  const setLocation = (location: Partial<AllocationRuleInput['location']>) =>
    setForm({ ...form, location: { ...form.location, ...location } })
  const toggleOwner = (id: string, checked: boolean) =>
    setForm({
      ...form,
      customerIds: checked
        ? [...(form.customerIds ?? []), id]
        : (form.customerIds ?? []).filter((candidate) => candidate !== id),
    })
  const toggleLocationType = (type: AllocationLocationType, checked: boolean) =>
    setLocation({
      allowedTypes: checked
        ? ALLOCATION_LOCATION_TYPES.filter(
            (candidate) => candidate === type || form.location.allowedTypes.includes(candidate),
          )
        : form.location.allowedTypes.filter((candidate) => candidate !== type),
    })
  const setPrimaryStrategy = (strategy: LocationStrategy) =>
    setLocation({
      strategies: [
        strategy,
        ...(form.location.strategies[1] && form.location.strategies[1] !== strategy
          ? [form.location.strategies[1]]
          : []),
      ],
    })
  const setSecondaryStrategy = (strategy: LocationStrategy | 'NONE') =>
    setLocation({
      strategies: [form.location.strategies[0], ...(strategy === 'NONE' ? [] : [strategy])],
    })

  const save = () => {
    const input: AllocationRuleInput = {
      ...form,
      customerIds: form.customerIds?.length ? form.customerIds : undefined,
    }
    const failed = validateAllocationRule(input, rules, mode === 'edit' ? form.code : undefined)
    if (failed) {
      toast.error(t(failed.errorKey, failed.params))
      return
    }
    const result = mode === 'create' ? createAllocationRule(input) : updateAllocationRule(form.code, input)
    if (!result.ok) {
      toast.error(t(result.errorKey, result.params))
      return
    }
    toast.success(t('allocationRule.saved', { code: input.code }))
    navigate('/wms/rules/turnover')
  }

  const secondaryValue = (form.location.strategies[1] ?? 'NONE') as LocationStrategy | 'NONE'
  const secondaryOptions = LOCATION_STRATEGIES.filter((strategy) => strategy !== form.location.strategies[0])

  return (
    <PageContainer
      title={t(mode === 'create' ? 'allocationRule.createTitle' : 'allocationRule.editTitle')}
      description={t('allocationRule.intro')}
      actions={
        <>
          <Button variant="outline" onClick={() => navigate('/wms/rules/turnover')}>
            <ArrowLeft data-icon="inline-start" />
            {t('allocationRule.backToList')}
          </Button>
          <Button onClick={save}>{t('allocationRule.save')}</Button>
        </>
      }
    >
      <Alert>
        <Info />
        <AlertTitle>{t('allocationRule.bannerTitle')}</AlertTitle>
        <AlertDescription>{t('allocationRule.bannerDesc')}</AlertDescription>
      </Alert>

      <Section title={t('allocationRule.sectionBasic')}>
        <FormGrid columns={4}>
          <FormField label={t('allocationRule.fields.code')} required>
            <Input
              value={form.code}
              disabled={mode === 'edit'}
              placeholder="AR-LA-ANKR-FEFO"
              onChange={(event) => setForm({ ...form, code: event.target.value.toUpperCase() })}
            />
          </FormField>
          <FormField label={t('allocationRule.fields.name')} required>
            <Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </FormField>
          <FormField label={t('allocationRule.fields.warehouse')} required>
            <OptionSelect
              value={form.warehouseCode}
              disabled={mode === 'edit'}
              onValueChange={(value) => setForm({ ...form, warehouseCode: value })}
              options={warehouses.map((warehouse) => ({
                value: warehouse.code,
                label: codeNameText(warehouse.code, warehouse.name),
              }))}
            />
          </FormField>
          <FormField label={t('allocationRule.fields.priority')} required>
            <Input
              type="number"
              min={1}
              max={999}
              value={form.priority}
              onChange={(event) => setForm({ ...form, priority: Number(event.target.value) })}
            />
          </FormField>
          <FormField label={t('allocationRule.fields.status')}>
            <OptionSelect<UsageStatus>
              value={form.status}
              onValueChange={(value) => setForm({ ...form, status: value })}
              options={(['ENABLED', 'DISABLED'] as UsageStatus[]).map((status) => ({
                value: status,
                label: t(usageStatusMeta[status].labelKey),
              }))}
            />
          </FormField>
          <FormField label={t('allocationRule.fields.owners')} hint={t('allocationRule.fields.ownersHint')} span="full">
            <div className="flex flex-wrap gap-x-5 gap-y-2 rounded-lg border p-3">
              {customers.map((customer) => (
                <label key={customer.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={(form.customerIds ?? []).includes(customer.id)}
                    onCheckedChange={(checked) => toggleOwner(customer.id, checked === true)}
                  />
                  <CodeName code={customer.code} name={customer.name} />
                </label>
              ))}
            </div>
          </FormField>
          <FormField label={t('allocationRule.fields.description')} span="full">
            <Textarea
              rows={2}
              value={form.description ?? ''}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </FormField>
        </FormGrid>
      </Section>

      <Section title={t('allocationRule.sectionBatch')}>
        <FormGrid columns={4}>
          <FormField
            label={t('allocationRule.fields.defaultStrategy')}
            hint={t(`allocationRule.batchHints.${form.batch.defaultStrategy}`)}
          >
            <OptionSelect
              value={form.batch.defaultStrategy}
              onValueChange={(value) =>
                setBatch({ defaultStrategy: value as AllocationRuleInput['batch']['defaultStrategy'] })
              }
              options={BATCH_STRATEGIES.map((strategy) => ({
                value: strategy,
                label: t(`allocationRule.batchStrategies.${strategy}`),
              }))}
            />
          </FormField>
          <FormField
            label={t('allocationRule.fields.specifiedPolicy')}
            hint={t(`allocationRule.policyHints.${form.batch.specifiedPolicy}`)}
          >
            <OptionSelect
              value={form.batch.specifiedPolicy}
              onValueChange={(value) =>
                setBatch({ specifiedPolicy: value as AllocationRuleInput['batch']['specifiedPolicy'] })
              }
              options={SPECIFIED_BATCH_POLICIES.map((policy) => ({
                value: policy,
                label: t(`allocationRule.policies.${policy}`),
              }))}
            />
          </FormField>
          <FormField label={t('allocationRule.fields.allowNearExpiry')} span={2}>
            <label className="flex min-h-9 items-center gap-2 rounded-lg border px-3 text-sm">
              <Checkbox
                checked={form.batch.allowNearExpiry}
                onCheckedChange={(checked) => setBatch({ allowNearExpiry: checked === true })}
              />
              {t('allocationRule.values.nearExpiryHint')}
            </label>
          </FormField>
        </FormGrid>
      </Section>

      <Section title={t('allocationRule.sectionLocation')}>
        <FormGrid columns={4}>
          <FormField label={t('allocationRule.fields.allowedTypes')} required span={2}>
            <div className="flex flex-wrap gap-x-5 gap-y-2 rounded-lg border p-3">
              {ALLOCATION_LOCATION_TYPES.map((type) => (
                <label key={type} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={form.location.allowedTypes.includes(type)}
                    onCheckedChange={(checked) => toggleLocationType(type, checked === true)}
                  />
                  {t(`allocationRule.locationTypes.${type}`)}
                </label>
              ))}
            </div>
          </FormField>
          <FormField label={t('allocationRule.fields.packageMatch')} span={2}>
            <label className="flex min-h-9 items-center gap-2 rounded-lg border px-3 text-sm">
              <Checkbox
                checked={form.location.packageMatch}
                onCheckedChange={(checked) => setLocation({ packageMatch: checked === true })}
              />
              {t('allocationRule.values.packageMatchHint')}
            </label>
          </FormField>
          <FormField
            label={t('allocationRule.fields.primaryStrategy')}
            hint={t(`allocationRule.locationHints.${form.location.strategies[0]}`)}
          >
            <OptionSelect
              value={form.location.strategies[0]}
              onValueChange={(value) => setPrimaryStrategy(value as LocationStrategy)}
              options={LOCATION_STRATEGIES.map((strategy) => ({
                value: strategy,
                label: t(`allocationRule.locationStrategies.${strategy}`),
              }))}
            />
          </FormField>
          <FormField
            label={t('allocationRule.fields.secondaryStrategy')}
            hint={
              secondaryValue === 'NONE'
                ? t('allocationRule.values.routeLast')
                : t(`allocationRule.locationHints.${secondaryValue}`)
            }
          >
            <OptionSelect
              value={secondaryValue}
              onValueChange={(value) => setSecondaryStrategy(value as LocationStrategy | 'NONE')}
              options={[
                { value: 'NONE', label: t('allocationRule.fields.secondaryNone') },
                ...secondaryOptions.map((strategy) => ({
                  value: strategy,
                  label: t(`allocationRule.locationStrategies.${strategy}`),
                })),
              ]}
            />
          </FormField>
        </FormGrid>
      </Section>

      <Section title={t('allocationRule.sectionNote')}>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>{t('allocationRule.note1')}</li>
          <li>{t('allocationRule.note2')}</li>
          <li>{t('allocationRule.note3')}</li>
        </ul>
      </Section>
    </PageContainer>
  )
}
