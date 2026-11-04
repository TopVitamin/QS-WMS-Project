import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { PageContainer } from '@/components/biz/page-container'
import { Button } from '@/components/ui/button'
import { useMasterForm } from '@/hooks/use-master-form'
import {
  containerDetailPath,
  createEmptyContainerForm,
  validateContainerForm,
  type ContainerForm,
  type ContainerFormErrors,
} from '@/lib/container-master'
import { useDb } from '@/mock/db'
import { useCurrentWarehouse } from '@/stores/settings'
import { ContainerFormFields } from './container-form-fields'

const numberOrUndefined = (value: string) => (value.trim() === '' ? undefined : Number(value))

/** 容器新增：基础资料统一走独立页面（与仓库、库区、货位一致）。 */
export function ContainerCreatePage() {
  const { t } = useTranslation()
  const warehouse = useCurrentWarehouse()
  const customers = useDb((s) => s.customerMasters)
  const containers = useDb((s) => s.containers)
  const createContainer = useDb((s) => s.createContainer)

  const initial = useMemo(() => {
    const preferred = customers.find((c) => c.code === 'ANKR' && c.status === 'ENABLED')
    const fallback = customers.find((c) => c.status === 'ENABLED')
    return createEmptyContainerForm(preferred?.id ?? fallback?.id ?? '')
  }, [customers])

  const { form, setForm, onSave, onCancel, fieldError } = useMasterForm<ContainerForm, ContainerFormErrors>({
    scope: 'container',
    initial,
    validate: (next) => {
      const errors = validateContainerForm(next, 'create')
      const no = next.containerNo.trim()
      if (!errors.containerNo && containers.some((c) => c.warehouseCode === warehouse.code && c.containerNo === no)) {
        errors.containerNo = 'duplicate'
      }
      return errors
    },
    save: (next) =>
      createContainer({
        warehouseCode: warehouse.code,
        containerNo: next.containerNo.trim(),
        containerType: next.containerType,
        source: next.source,
        customerId: next.customerId,
        maxPieces: numberOrUndefined(next.maxPieces),
        maxWeightKg: numberOrUndefined(next.maxWeightKg),
        maxVolumeM3: numberOrUndefined(next.maxVolumeM3),
        parentContainerNo: next.parentContainerNo || undefined,
        remark: next.remark || undefined,
      }),
    backTo: (next) =>
      next.containerNo.trim() ? containerDetailPath(next.containerNo.trim(), warehouse.code) : '/wms/master/containers',
  })

  return (
    <PageContainer
      title={t('container.createTitle')}
      actions={
        <>
          <Button variant="outline" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button onClick={onSave}>{t('common.save')}</Button>
        </>
      }
    >
      <ContainerFormFields
        mode="create"
        form={form}
        setForm={setForm}
        fieldError={fieldError}
        warehouseCode={warehouse.code}
      />
    </PageContainer>
  )
}
