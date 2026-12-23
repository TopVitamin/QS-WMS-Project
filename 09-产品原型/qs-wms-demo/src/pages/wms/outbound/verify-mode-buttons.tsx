import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'

export type VerifyStationMode = 'multi' | 'single'

/** 复核工作台的两种作业方式：按单复核（一单多件）与按波次复核（一单一件） */
export function VerifyModeButtons({
  mode,
  onSwitch,
}: {
  mode: VerifyStationMode
  onSwitch: (mode: VerifyStationMode) => void
}) {
  const { t } = useTranslation()
  return (
    <div role="group" aria-label={t('outbound.ui.stationMode')} className="flex items-center gap-1">
      <Button
        variant={mode === 'multi' ? 'default' : 'outline'}
        className="h-9 px-3 text-sm"
        aria-pressed={mode === 'multi'}
        onClick={() => onSwitch('multi')}
      >
        {t('outbound.ui.stationModeMulti')}
      </Button>
      <Button
        variant={mode === 'single' ? 'default' : 'outline'}
        className="h-9 px-3 text-sm"
        aria-pressed={mode === 'single'}
        onClick={() => onSwitch('single')}
      >
        {t('outbound.ui.stationModeSingle')}
      </Button>
    </div>
  )
}
