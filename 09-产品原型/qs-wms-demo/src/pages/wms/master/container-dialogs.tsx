import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { containerDisableBlockers } from '@/lib/container-derive'
import { useDb } from '@/mock/db'
import type { ContainerMaster } from '@/types/wms'

/** 停用/启用确认：新增、编辑已是独立页面，这里只保留状态确认。 */
export function ContainerStatusDialog({ container, onClose }: { container: ContainerMaster; onClose: () => void }) {
  const { t } = useTranslation()
  const db = useDb()
  const current = db.containers.find(
    (c) => c.warehouseCode === container.warehouseCode && c.containerNo === container.containerNo,
  )
  const enabling = current?.status === 'DISABLED'
  const blockers = current && !enabling ? containerDisableBlockers(current, db) : []
  const blocked = !current || blockers.length > 0
  const submit = () => {
    if (!current) return
    const result = db.setContainerStatus({
      warehouseCode: current.warehouseCode,
      containerNo: current.containerNo,
      status: enabling ? 'IDLE' : 'DISABLED',
    })
    if (!result.ok) toast.error(t(result.errorKey, result.params))
    else {
      toast.success(t(enabling ? 'container.enabled' : 'container.disabled', { no: current.containerNo }))
      onClose()
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t(enabling ? 'container.enableAction' : 'container.disableAction')} · {container.containerNo}
          </DialogTitle>
          <DialogDescription>
            {t(blocked ? 'alignment.containerBlocked' : 'alignment.containerStatusConfirm')}
          </DialogDescription>
        </DialogHeader>
        {blockers.length > 0 && (
          <ul className="space-y-2 text-sm">
            {blockers.map((b) => (
              <li key={`${b.kind}:${b.ref}:${b.qty ?? ''}`}>
                {t(`alignment.block${b.kind}`)}: {b.kind === 'STATUS' ? t(`status.container.${b.ref}`) : b.ref}
                {b.qty !== undefined ? ` · ${b.qty}` : ''}
              </li>
            ))}
          </ul>
        )}
        {!current && <p>{t('container.notFound')}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          {!blocked && <Button onClick={submit}>{t('common.confirm')}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
