import type { ContainerMaster, ContainerSource, ContainerType } from '@/types/wms'

export const CONTAINER_TYPES: ContainerType[] = ['CARTON', 'PALLET', 'BAG', 'CAGE', 'PACKAGE']
export const CONTAINER_SOURCES: ContainerSource[] = ['EXTERNAL_LABEL', 'INTERNAL', 'OUTBOUND_PACK']

export interface ContainerForm {
  containerNo: string
  containerType: ContainerType
  source: ContainerSource
  customerId: string
  maxPieces: string
  maxWeightKg: string
  maxVolumeM3: string
  parentContainerNo: string
  remark: string
}

export type ContainerFormErrors = Partial<Record<keyof ContainerForm, string>>

export function createEmptyContainerForm(customerId: string): ContainerForm {
  return {
    containerNo: '',
    containerType: 'CARTON',
    source: 'EXTERNAL_LABEL',
    customerId,
    maxPieces: '',
    maxWeightKg: '',
    maxVolumeM3: '',
    parentContainerNo: '',
    remark: '',
  }
}

export function containerToForm(c: ContainerMaster): ContainerForm {
  return {
    containerNo: c.containerNo,
    containerType: c.containerType,
    source: c.source,
    customerId: c.customerId,
    maxPieces: c.maxPieces?.toString() ?? '',
    maxWeightKg: c.maxWeightKg?.toString() ?? '',
    maxVolumeM3: c.maxVolumeM3?.toString() ?? '',
    parentContainerNo: c.parentContainerNo ?? '',
    remark: c.remark ?? '',
  }
}

const nonNegative = (value: string) => value.trim() === '' || (Number.isFinite(Number(value)) && Number(value) >= 0)

export function validateContainerForm(form: ContainerForm, mode: 'create' | 'edit'): ContainerFormErrors {
  const errors: ContainerFormErrors = {}
  if (mode === 'create' && !form.containerNo.trim()) errors.containerNo = 'noRequired'
  if (!form.customerId) errors.customerId = 'ownerInvalid'
  if (!nonNegative(form.maxPieces) || !nonNegative(form.maxWeightKg) || !nonNegative(form.maxVolumeM3)) {
    const key = !nonNegative(form.maxPieces)
      ? 'maxPieces'
      : !nonNegative(form.maxWeightKg)
        ? 'maxWeightKg'
        : 'maxVolumeM3'
    errors[key] = 'capacity'
  }
  return errors
}

export function containerDetailPath(containerNo: string, warehouseCode: string): string {
  return `/wms/master/containers/${encodeURIComponent(containerNo)}?wh=${encodeURIComponent(warehouseCode)}`
}

export function containerEditPath(containerNo: string, warehouseCode: string): string {
  return `/wms/master/containers/${encodeURIComponent(containerNo)}/edit?wh=${encodeURIComponent(warehouseCode)}`
}
