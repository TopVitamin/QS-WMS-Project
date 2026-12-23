import { Settings2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useSettings, type VerifyPackMode } from '@/stores/settings'

const MODES: VerifyPackMode[] = ['PACK', 'VERIFY_ONLY']

/**
 * 复核方式设置（复核工作台右上角）：复核并装箱，或仅复核。
 * 只影响 B2C 出库单；FBA 箱托、其他类型的容器规则不变。
 */
export function VerifyPackSetting({ onChange }: { onChange?: () => void }) {
  const { t } = useTranslation()
  const mode = useSettings((s) => s.verifyPackMode)
  const setMode = useSettings((s) => s.setVerifyPackMode)
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline">
          <Settings2 data-icon="inline-start" />
          {t(`outbound.ui.verifyPackMode${mode}`)}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-3">
        <div className="mb-2 text-sm font-medium">{t('outbound.ui.verifyPackModeTitle')}</div>
        <RadioGroup
          value={mode}
          onValueChange={(value) => {
            setMode(value as VerifyPackMode)
            setOpen(false)
            onChange?.()
          }}
          className="gap-2"
        >
          {MODES.map((value) => (
            <label key={value} className="flex cursor-pointer items-start gap-2 rounded-md p-2 hover:bg-muted">
              <RadioGroupItem value={value} className="mt-0.5" />
              <span className="flex flex-col">
                <span className="text-sm">{t(`outbound.ui.verifyPackMode${value}`)}</span>
                <span className="text-xs text-muted-foreground">{t(`outbound.ui.verifyPackModeDesc${value}`)}</span>
              </span>
            </label>
          ))}
        </RadioGroup>
      </PopoverContent>
    </Popover>
  )
}
