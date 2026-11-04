import { useTranslation } from 'react-i18next'
import { Navigate, useParams, useSearchParams } from 'react-router'
import { PageContainer } from '@/components/biz/page-container'
import { Button } from '@/components/ui/button'
import { useMasterForm } from '@/hooks/use-master-form'
import {
  containerDetailPath,
  containerToForm,
  createEmptyContainerForm,
  validateContainerForm,
  type ContainerForm,
  type ContainerFormErrors,
} from '@/lib/container-master'
import { useDb } from '@/mock/db'
import { useCurrentWarehouse } from '@/stores/settings'
import { ContainerFormFields } from './container-form-fields'

const numberOrUndefined = (value: string) => (value.trim() === '' ? undefined : Number(value))

/** 容器编辑：容器号、来源、货主建后不可改，只维护类型、容量、父容器和备注。 */
export function ContainerEditPage() {
  const { t } = useTranslation()
  const { containerNo } = useParams<{ containerNo: string }>()
  const [search] = useSearchParams()
  const currentWarehouse = useCurrentWarehouse()
  const warehouseCode = search.get('wh') || currentWarehouse.code
  const container = useDb((s) =>
    containerNo
      ? s.containers.find((c) => c.warehouseCode === warehouseCode && c.containerNo === containerNo)
      : undefined,
  )
  const updateContainer = useDb((s) => s.updateContainer)

  const { form, setForm, onSave, onCancel, fieldError } = useMasterForm<ContainerForm, ContainerFormErrors>({
    scope: 'container',
    initial: container ? containerToForm(container) : createEmptyContainerForm(''),
    validate: (next) => validateContainerForm(next, 'edit'),
    save: (next) =>
      updateContainer({
        warehouseCode,
        containerNo: containerNo ?? '',
        containerType: next.containerType,
        maxPieces: numberOrUndefined(next.maxPieces),
        maxWeightKg: numberOrUndefined(next.maxWeightKg),
        maxVolumeM3: numberOrUndefined(next.maxVolumeM3),
        parentContainerNo: next.parentContainerNo || undefined,
        remark: next.remark || undefined,
      }),
    backTo: () => containerDetailPath(containerNo ?? '', warehouseCode),
  })

  if (!containerNo || !container) return <Navigate to="/wms/master/containers" replace />

  return (
    <PageContainer
      title={t('container.editTitle')}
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
        mode="edit"
        form={form}
        setForm={setForm}
        fieldError={fieldError}
        warehouseCode={warehouseCode}
      />
    </PageContainer>
  )
}
