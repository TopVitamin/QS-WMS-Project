import { Bell } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { OpsAlertList } from '@/components/biz/ops-alert-list'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useOpsAlerts } from '@/hooks/use-ops-board'

/** 顶栏铃铛：有几类异常就显示几，没有异常不显示角标 */
export function OpsAlertBell() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const alerts = useOpsAlerts()
  const label = alerts.length ? t('ops.board.alertTotal', { count: alerts.length }) : t('ops.board.alertEmpty')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative size-8 text-muted-foreground hover:text-foreground"
          aria-label={label}
          title={label}
        >
          <Bell className="size-4" />
          {alerts.length > 0 && (
            <span className="absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-xs leading-none font-medium text-primary-foreground tabular-nums">
              {alerts.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-0 p-0">
        <h2 className="border-b px-4 py-2.5 text-sm font-medium">{t('ops.board.alertTitle')}</h2>
        <OpsAlertList alerts={alerts} onNavigate={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  )
}
