import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { FormField, FormGrid } from '@/components/biz/form-field'
import { OptionSelect } from '@/components/biz/option-select'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { linkPutawayMethod } from '@/lib/putaway-rule-engine'
import { codeNameText } from '@/lib/typography'
import { useDb } from '@/mock/db'
import type {
  PutawayAlgorithm,
  PutawayFilterContainerType,
  PutawayFilterDocType,
  PutawayFilterFormFactor,
  PutawayFilterQuality,
  PutawayRuleLine,
} from '@/types/putaway-rule'
import {
  PUTAWAY_CONTAINER_TYPES,
  PUTAWAY_DOC_TYPES,
  PUTAWAY_METHODS,
  PUTAWAY_PRODUCT_FORMS,
  PUTAWAY_QUALITIES,
  methodLabel,
} from './putaway-rule-shared'

interface RuleLineDialogProps {
  open: boolean
  mode: 'create' | 'edit'
  line: PutawayRuleLine
  warehouseCode: string
  existing: PutawayRuleLine[]
  onClose: () => void
  onSave: (line: PutawayRuleLine) => void
}

export function RuleLineDialog({ open, mode, line, warehouseCode, existing, onClose, onSave }: RuleLineDialogProps) {
  const { t } = useTranslation()
  const zoneMasters = useDb((s) => s.zoneMasters)
  const locationMasters = useDb((s) => s.locationMasters)
  const operationalLocations = useDb((s) => s.locations)
  const [draft, setDraft] = useState(line)
  const [errors, setErrors] = useState<{ lineId?: boolean; priority?: boolean }>({})

  const zones = useMemo(
    () =>
      zoneMasters.filter(
        (zone) =>
          zone.warehouseCode === warehouseCode &&
          zone.status === 'ENABLED' &&
          zone.zoneType !== 'STAGING' &&
          zone.zoneType !== 'EXCEPTION',
      ),
    [warehouseCode, zoneMasters],
  )

  const fixedLocations = useMemo(() => {
    const byCode = new Map<string, { code: string; zoneCode: string }>()
    operationalLocations
      .filter((location) => location.warehouseCode === warehouseCode)
      .forEach((location) => {
        if (location.status === 'DISABLED' || location.type === 'STAGING' || location.type === 'EXCEPTION') return
        byCode.set(location.code, { code: location.code, zoneCode: location.zone })
      })
    locationMasters
      .filter((master) => master.warehouseCode === warehouseCode)
      .forEach((master) => {
        if (master.status === 'DISABLED' || master.zoneType === 'STAGING' || master.zoneType === 'EXCEPTION') {
          byCode.delete(master.code)
          return
        }
        byCode.set(master.code, { code: master.code, zoneCode: master.zoneCode })
      })
    return [...byCode.values()]
      .filter((location) => !draft.targetZoneCode || location.zoneCode === draft.targetZoneCode)
      .sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }))
  }, [draft.targetZoneCode, locationMasters, operationalLocations, warehouseCode])

  const setMethod = (method: PutawayAlgorithm) => {
    const next = { ...draft, method }
    setDraft({ ...next, ...linkPutawayMethod(method, next) })
  }

  const zoneDisabled = draft.method === 'SAME_SKU_CONCENTRATE_ADJACENT_EMPTY' || draft.method === 'LAST_PUTAWAY_LOCATION'
  const fixedDisabled = draft.method !== 'FIXED_LOCATION'

  const submit = () => {
    const lineId = draft.lineId.trim().toUpperCase()
    const lineIdUsed = existing.some(
      (candidate) => candidate.lineId.toUpperCase() === lineId && candidate.lineId !== line.lineId,
    )
    const priorityUsed = existing.some(
      (candidate) => candidate.priority === draft.priority && candidate.lineId !== line.lineId,
    )
    const nextErrors = {
      lineId: !lineId || lineIdUsed,
      priority: !Number.isInteger(draft.priority) || draft.priority <= 0 || draft.priority > 9999 || priorityUsed,
    }
    setErrors(nextErrors)
    if (nextErrors.lineId || nextErrors.priority) return
    if (draft.method === 'RECOMMEND_ZONE_FIT' && !draft.targetZoneCode) {
      toast.error(t('putawayRule.errors.zoneRequired'))
      return
    }
    if (draft.method === 'FIXED_LOCATION' && !draft.fixedLocationCode) {
      toast.error(t('putawayRule.errors.fixedLocationRequired'))
      return
    }
    onSave({
      ...draft,
      lineId,
      targetZoneCode: zoneDisabled ? undefined : draft.targetZoneCode,
      fixedLocationCode: fixedDisabled ? undefined : draft.fixedLocationCode,
    })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {mode === 'create' ? t('putawayRule.lineDialog.createTitle') : t('putawayRule.lineDialog.editTitle')}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-5">
          <section className="space-y-3">
            <h3 className="text-sm font-medium">{t('putawayRule.lineDialog.basic')}</h3>
            <FormGrid columns={4}>
              <FormField
                label={t('putawayRule.lineDialog.lineId')}
                required
                error={
                  errors.lineId ? (
                    <span className="text-xs text-destructive">
                      {existing.some(
                        (candidate) => candidate.lineId.toUpperCase() === draft.lineId.trim().toUpperCase(),
                      )
                        ? t('putawayRule.lineDialog.lineIdUsed')
                        : t('putawayRule.errors.lineIdRequired')}
                    </span>
                  ) : undefined
                }
              >
                <Input
                  value={draft.lineId}
                  readOnly={mode === 'edit'}
                  placeholder={mode === 'create' ? t('putawayRule.lineDialog.lineIdPlaceholder') : undefined}
                  onChange={(e) => setDraft({ ...draft, lineId: e.target.value.toUpperCase() })}
                  aria-invalid={errors.lineId || undefined}
                />
              </FormField>
              <FormField
                label={t('putawayRule.lineDialog.priority')}
                required
                error={
                  errors.priority ? (
                    <span className="text-xs text-destructive">
                      {existing.some((candidate) => candidate.priority === draft.priority)
                        ? t('putawayRule.lineDialog.priorityUsed')
                        : t('putawayRule.lineDialog.invalidNumber')}
                    </span>
                  ) : undefined
                }
              >
                <Input
                  type="number"
                  min={1}
                  max={9999}
                  value={draft.priority}
                  placeholder={t('putawayRule.lineDialog.priorityPlaceholder')}
                  onChange={(e) => setDraft({ ...draft, priority: Number(e.target.value) })}
                  aria-invalid={errors.priority || undefined}
                />
              </FormField>
              <FormField label={t('putawayRule.lineDialog.status')}>
                <OptionSelect
                  value={draft.status}
                  onValueChange={(value) => setDraft({ ...draft, status: value as PutawayRuleLine['status'] })}
                  options={[
                    { value: 'ENABLED', label: t('status.usage.ENABLED') },
                    { value: 'DISABLED', label: t('status.usage.DISABLED') },
                  ]}
                />
              </FormField>
            </FormGrid>
          </section>

          <section className="space-y-3">
            <div>
              <h3 className="text-sm font-medium">{t('putawayRule.lineDialog.filters')}</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">{t('putawayRule.lineDialog.filterHint')}</p>
            </div>
            <FormGrid columns={4}>
              <FormField label={t('putawayRule.lineDialog.docType')}>
                <OptionSelect
                  value={draft.filterDocType}
                  onValueChange={(value) => setDraft({ ...draft, filterDocType: value as PutawayFilterDocType })}
                  options={[
                    { value: 'ALL', label: t('putawayRule.docType.ALL') },
                    ...PUTAWAY_DOC_TYPES.map((value) => ({ value, label: t(`putawayRule.docType.${value}`) })),
                  ]}
                />
              </FormField>
              <FormField label={t('putawayRule.lineDialog.quality')}>
                <OptionSelect
                  value={draft.filterQuality}
                  onValueChange={(value) => setDraft({ ...draft, filterQuality: value as PutawayFilterQuality })}
                  options={[
                    { value: 'ALL', label: t('putawayRule.quality.ALL') },
                    ...PUTAWAY_QUALITIES.map((value) => ({ value, label: t(`putawayRule.quality.${value}`) })),
                  ]}
                />
              </FormField>
              <FormField label={t('putawayRule.lineDialog.productForm')}>
                <OptionSelect
                  value={draft.filterProductForm}
                  onValueChange={(value) => setDraft({ ...draft, filterProductForm: value as PutawayFilterFormFactor })}
                  options={[
                    { value: 'ALL', label: t('putawayRule.productForm.ALL') },
                    ...PUTAWAY_PRODUCT_FORMS.map((value) => ({
                      value,
                      label: t(`putawayRule.productForm.${value}`),
                    })),
                  ]}
                />
              </FormField>
              <FormField label={t('putawayRule.lineDialog.containerType')}>
                <OptionSelect
                  value={draft.filterContainerType}
                  onValueChange={(value) =>
                    setDraft({ ...draft, filterContainerType: value as PutawayFilterContainerType })
                  }
                  options={[
                    { value: 'ALL', label: t('putawayRule.containerType.ALL') },
                    ...PUTAWAY_CONTAINER_TYPES.map((value) => ({
                      value,
                      label: t(`putawayRule.containerType.${value}`),
                    })),
                  ]}
                />
              </FormField>
            </FormGrid>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-medium">{t('putawayRule.lineDialog.addressing')}</h3>
            <FormGrid columns={4}>
              <FormField label={t('putawayRule.lineDialog.method')} required span={2}>
                <OptionSelect
                  value={draft.method}
                  onValueChange={(value) => setMethod(value as PutawayAlgorithm)}
                  options={PUTAWAY_METHODS.map((value) => ({ value, label: methodLabel(t, value) }))}
                />
              </FormField>
              <FormField
                label={t('putawayRule.lineDialog.targetZone')}
                required={draft.method === 'RECOMMEND_ZONE_FIT'}
              >
                <OptionSelect
                  value={draft.targetZoneCode ?? ''}
                  onValueChange={(value) => setDraft({ ...draft, targetZoneCode: value, fixedLocationCode: undefined })}
                  disabled={zoneDisabled}
                  placeholder={t('putawayRule.lineDialog.zonePlaceholder')}
                  options={zones.map((zone) => ({ value: zone.code, label: codeNameText(zone.code, zone.name) }))}
                />
              </FormField>
              <FormField label={t('putawayRule.lineDialog.fixedLocation')} required={draft.method === 'FIXED_LOCATION'}>
                <OptionSelect
                  value={draft.fixedLocationCode ?? ''}
                  onValueChange={(value) => setDraft({ ...draft, fixedLocationCode: value })}
                  disabled={fixedDisabled}
                  placeholder={t('putawayRule.lineDialog.locationPlaceholder')}
                  options={fixedLocations.map((location) => ({
                    value: location.code,
                    label: location.code,
                  }))}
                />
              </FormField>
            </FormGrid>
            <p className="text-xs text-muted-foreground">{t('putawayRule.lineDialog.hardHint')}</p>
          </section>

          <FormField label={t('putawayRule.lineDialog.remark')}>
            <Textarea
              rows={2}
              maxLength={120}
              value={draft.remark ?? ''}
              placeholder={t('putawayRule.lineDialog.remarkPlaceholder')}
              onChange={(e) => setDraft({ ...draft, remark: e.target.value })}
            />
          </FormField>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('putawayRule.lineDialog.cancel')}
          </Button>
          <Button onClick={submit}>{t('putawayRule.lineDialog.save')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
