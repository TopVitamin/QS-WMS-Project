import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { Num } from '@/components/biz/display'
import type { OpsAlert } from '@/lib/ops-board'
import { toneSurfaceClass } from '@/lib/tone-styles'
import { cn } from '@/lib/utils'

/** 异常清单：数量 + 一句话说清是什么事，整行可点进对应列表 */
export function OpsAlertList({ alerts, onNavigate }: { alerts: OpsAlert[]; onNavigate?: () => void }) {
  const { t } = useTranslation()
  if (alerts.length === 0)
    return <p className="px-4 py-6 text-center text-sm text-muted-foreground">{t('ops.board.alertEmpty')}</p>
  return (
    <ul className="divide-y">
      {alerts.map((a) => (
        <li key={a.key}>
          <Link
            to={a.to}
            onClick={onNavigate}
            className="flex min-h-10 items-center gap-3 px-4 py-2 text-sm hover:bg-row-hover focus-visible:bg-row-hover focus-visible:outline-none"
          >
            <span
              className={cn(
                'flex h-6 min-w-8 items-center justify-center rounded px-1.5 font-medium',
                toneSurfaceClass[a.level],
              )}
            >
              <Num value={a.count} />
            </span>
            <span className="min-w-0 flex-1">{t(`ops.alert.${a.key}`)}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
