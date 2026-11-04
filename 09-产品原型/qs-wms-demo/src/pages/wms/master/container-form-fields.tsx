import { useTranslation } from 'react-i18next'
import { FormField, FormGrid } from '@/components/biz/form-field'
import { OptionSelect } from '@/components/biz/option-select'
import { Section } from '@/components/biz/page-container'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  CONTAINER_SOURCES,
  CONTAINER_TYPES,
  type ContainerForm,
  type ContainerFormErrors,
} from '@/lib/container-master'
import { codeNameText } from '@/lib/typography'
import { useDb } from '@/mock/db'

/** 容器新增/编辑共用的字段区：单组轻量对象，两段字段、2 列排布。 */
export function ContainerFormFields({
  mode,
  form,
  setForm,
  fieldError,
  warehouseCode,
}: {
  mode: 'create' | 'edit'
  form: ContainerForm
  setForm: (next: ContainerForm) => void
  fieldError: (key: keyof ContainerFormErrors) => React.ReactNode
  warehouseCode: string
}) {
  const { t } = useTranslation()
  const customers = useDb((s) => s.customerMasters)
  const editable = mode === 'create'

  return (
    <>
      <Section title={t('container.basic')}>
        <FormGrid columns={2}>
          <FormField label={t('container.no')} required={editable} error={fieldError('containerNo')}>
            <Input
              value={form.containerNo}
              readOnly={!editable}
              className="tabular-nums"
              placeholder={editable ? t('container.noPlaceholder') : undefined}
              onChange={(e) => setForm({ ...form, containerNo: e.target.value })}
            />
          </FormField>
          <FormField label={t('container.warehouse')}>
            <Input value={warehouseCode} readOnly />
          </FormField>
          <FormField label={t('container.type')} required>
            <OptionSelect
              value={form.containerType}
              onValueChange={(v) => setForm({ ...form, containerType: v as ContainerForm['containerType'] })}
              options={CONTAINER_TYPES.map((type) => ({ value: type, label: t(`enum.containerType.${type}`) }))}
            />
          </FormField>
          <FormField label={t('container.source')} required>
            <OptionSelect
              value={form.source}
              onValueChange={(v) => setForm({ ...form, source: v as ContainerForm['source'] })}
              options={CONTAINER_SOURCES.map((source) => ({
                value: source,
                label: t(`enum.containerSource.${source}`),
              }))}
              disabled={!editable}
            />
          </FormField>
          <FormField label={t('common.customer')} required span="full" error={fieldError('customerId')}>
            <OptionSelect
              value={form.customerId}
              onValueChange={(v) => setForm({ ...form, customerId: v })}
              options={customers
                .filter((c) => c.status === 'ENABLED')
                .map((c) => ({ value: c.id, label: codeNameText(c.code, c.name) }))}
              disabled={!editable}
            />
          </FormField>
        </FormGrid>
      </Section>

      <Section title={t('container.capacity')}>
        <FormGrid columns={2}>
          <FormField label={t('container.maxPieces')} error={fieldError('maxPieces')}>
            <Input
              type="number"
              min={0}
              value={form.maxPieces}
              placeholder={t('container.capacityEmpty')}
              onChange={(e) => setForm({ ...form, maxPieces: e.target.value })}
            />
          </FormField>
          <FormField label={t('container.maxWeightKg')} error={fieldError('maxWeightKg')}>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={form.maxWeightKg}
              placeholder={t('container.capacityEmpty')}
              onChange={(e) => setForm({ ...form, maxWeightKg: e.target.value })}
            />
          </FormField>
          <FormField label={t('container.maxVolumeM3')} error={fieldError('maxVolumeM3')}>
            <Input
              type="number"
              min={0}
              step="0.001"
              value={form.maxVolumeM3}
              placeholder={t('container.capacityEmpty')}
              onChange={(e) => setForm({ ...form, maxVolumeM3: e.target.value })}
            />
          </FormField>
          <FormField label={t('container.parent')}>
            <Input
              value={form.parentContainerNo}
              placeholder={t('container.parentPlaceholder')}
              onChange={(e) => setForm({ ...form, parentContainerNo: e.target.value })}
            />
          </FormField>
          <FormField label={t('container.remark')} span="full">
            <Textarea
              rows={2}
              value={form.remark}
              placeholder={t('common.inputPlaceholder')}
              onChange={(e) => setForm({ ...form, remark: e.target.value })}
            />
          </FormField>
        </FormGrid>
      </Section>
    </>
  )
}
