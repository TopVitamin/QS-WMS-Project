import { useWarehouseName } from '@/hooks/use-warehouse-name'
import { Check, ChevronDown, Clock, Globe, PanelLeftClose, PanelLeftOpen, Search, Smartphone, Warehouse } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { BizCode } from '@/components/biz/display'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { findMenuGroup, findMenuLeaf } from '@/config/menu'
import { isDemoClock } from '@/lib/clock'
import { formatDateTime, formatTzOffset } from '@/lib/format'
import { useNow } from '@/hooks/use-now'
import { useResetDemo } from '@/hooks/use-reset-demo'
import { exchangeRatesToCny } from '@/config/currency'
import { wmsLanguages, type Language } from '@/config/languages'
import { warehouses } from '@/config/warehouses'
import {
  useCurrentWarehouse,
  useDisplayCurrency,
  useDisplayTimezone,
  useSettings,
  type CurrencyMode,
  type TimeMode,
  type UnitMode,
} from '@/stores/settings'
import { OpsAlertBell } from './ops-alert-bell'
import { WmsCommandPalette } from './wms-command-palette'

export function WmsTopbar() {
  const { t } = useTranslation()
  const location = useLocation()
  const settings = useSettings()
  const warehouse = useCurrentWarehouse()
  const warehouseName = useWarehouseName()
  const tz = useDisplayTimezone()
  const currency = useDisplayCurrency()
  const now = useNow()
  const resetDemo = useResetDemo()
  const [commandOpen, setCommandOpen] = useState(false)

  const group = findMenuGroup(location.pathname)
  const leaf = findMenuLeaf(location.pathname)

  return (
    <>
      <header className="flex h-12 shrink-0 items-center justify-between border-b bg-background px-3">
        {/* 左侧：侧边栏切换与面包屑 */}
        <div className="flex min-w-0 items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            onClick={settings.toggleSidebar}
            aria-label={t('common.toggleSidebar')}
          >
            {settings.sidebarCollapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </Button>
          <nav className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            {group && group.children.length > 1 && (
              <>
                <span className="hidden sm:inline">{t(group.titleKey)}</span>
                <span className="hidden sm:inline opacity-40">/</span>
              </>
            )}
            {leaf && <span className="truncate font-medium text-foreground">{t(leaf.titleKey)}</span>}
          </nav>
        </div>

        {/* 右侧：三大归一化实体（业务环境胶囊 + 统一图标工具栏 + 用户中心） */}
        <div className="ml-auto flex shrink-0 items-center gap-2.5">
          {/* 实体一：仓库与当地时间业务胶囊 */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-2 border-border/80 bg-background px-2.5 text-xs font-normal hover:bg-muted hover:text-foreground transition-colors"
              >
                <div className="flex items-center gap-1.5">
                  <Warehouse data-icon="inline-start" className="size-3.5 text-primary" />
                  <BizCode className="text-xs font-medium text-foreground">{warehouse.code}</BizCode>
                  <span className="hidden whitespace-nowrap text-muted-foreground xl:inline">
                    {warehouseName(warehouse.code)}
                  </span>
                </div>
                <div className="h-3 w-px bg-border shrink-0" />
                <div className="flex items-center gap-1 text-muted-foreground">
                  <Clock className="size-3" />
                  <span className="text-xs tabular-nums">{formatDateTime(now.toISOString(), tz, 'MM-DD HH:mm')}</span>
                </div>
                <ChevronDown data-icon="inline-end" className="size-3 opacity-40 ml-0.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              {isDemoClock() && (
                <p className="px-2 pt-1.5 pb-1 text-xs text-muted-foreground">
                  {t('ops.board.demoTime')} {formatDateTime(now.toISOString(), tz)}
                  <br />
                  {t('ops.board.demoTimeHint')}
                </p>
              )}
              <DropdownMenuLabel className="text-xs font-semibold text-foreground">
                {t('common.warehouse')}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {warehouses.map((w) => (
                <DropdownMenuItem key={w.code} onSelect={() => settings.setWarehouse(w.code)} className="gap-3">
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <BizCode className="text-xs font-semibold">{w.code}</BizCode>
                      <span className="text-sm">{warehouseName(w.code)}</span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {w.timezone} · {formatTzOffset(w.timezone)} · {w.currency}
                    </div>
                  </div>
                  {w.code === warehouse.code && <Check className="text-primary size-4" />}
                </DropdownMenuItem>
              ))}

              <DropdownMenuSeparator />

              <DropdownMenuLabel className="text-xs text-muted-foreground">
                {t('settings.timezone')}
              </DropdownMenuLabel>
              <DropdownMenuRadioGroup value={settings.timeMode} onValueChange={(v) => settings.setTimeMode(v as TimeMode)}>
                <DropdownMenuRadioItem value="warehouse">
                  {t('settings.timeWarehouse')}
                  <span className="ml-auto text-xs text-muted-foreground">{formatTzOffset(warehouse.timezone)}</span>
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="local">
                  {t('settings.timeLocal')}
                  <span className="ml-auto text-xs text-muted-foreground">
                    {formatTzOffset(Intl.DateTimeFormat().resolvedOptions().timeZone)}
                  </span>
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>

              <DropdownMenuSeparator />

              <DropdownMenuLabel className="text-xs text-muted-foreground">
                {t('settings.unit')}
              </DropdownMenuLabel>
              <DropdownMenuRadioGroup value={settings.unitMode} onValueChange={(v) => settings.setUnitMode(v as UnitMode)}>
                <DropdownMenuRadioItem value="auto">{t('settings.unitAuto')}</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="metric">{t('settings.unitMetric')}</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="imperial">{t('settings.unitImperial')}</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>

              <DropdownMenuSeparator />

              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  {t('settings.displayCurrency')}
                  <span className="ml-auto text-xs text-muted-foreground">{currency}</span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-56">
                  <DropdownMenuRadioGroup
                    value={settings.currencyMode}
                    onValueChange={(v) => settings.setCurrencyMode(v as CurrencyMode)}
                  >
                    <DropdownMenuRadioItem value="auto">
                      {t('settings.unitAuto')}
                      <span className="ml-auto text-xs text-muted-foreground">{warehouse.currency}</span>
                    </DropdownMenuRadioItem>
                    {Object.keys(exchangeRatesToCny).map((code) => (
                      <DropdownMenuRadioItem key={code} value={code}>
                        {code}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                  <p className="px-2 py-1.5 text-xs text-muted-foreground">{t('settings.displayCurrencyHint')}</p>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* 分割线1 */}
          <div className="h-4 w-px bg-border/80 shrink-0 self-center" />

          {/* 实体二：统一规格的图标工具组（搜索 + PDA + 语言 + 通知） */}
          <div className="flex items-center gap-1">
            {/* 全局搜索菜单与功能 */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 text-muted-foreground hover:text-foreground"
                  onClick={() => setCommandOpen(true)}
                  aria-label={t('common.searchMenu')}
                >
                  <Search className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {t('common.searchMenu')} (⌘K)
              </TooltipContent>
            </Tooltip>

            {/* 打开 PDA 作业端 */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                  asChild
                >
                  <a href="#/pda" target="_blank" rel="noreferrer" aria-label={t('common.openPda')}>
                    <Smartphone className="size-4" />
                  </a>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {t('common.openPda')} ({t('common.openNewWindow')})
              </TooltipContent>
            </Tooltip>

            {/* 语言切换 */}
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 text-muted-foreground hover:text-foreground"
                      aria-label={t('settings.language')}
                    >
                      <Globe className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {t('settings.language')} · {wmsLanguages.find((l) => l.value === settings.language)?.label}
                </TooltipContent>
              </Tooltip>
              <DropdownMenuContent align="end" className="w-36">
                <DropdownMenuLabel>{t('settings.language')}</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={settings.language} onValueChange={(v) => settings.setLanguage(v as Language)}>
                  {wmsLanguages.map((l) => (
                    <DropdownMenuRadioItem key={l.value} value={l.value}>
                      {l.label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* 异常提醒：与工作台「异常」同一份数据 */}
            <OpsAlertBell />
          </div>

          {/* 分割线2 */}
          <div className="h-4 w-px bg-border/80 shrink-0 self-center" />

          {/* 实体三：用户身份与设置 */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex h-8 items-center gap-2 rounded-lg px-2 hover:bg-muted transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Avatar className="size-6 text-xs">
                  <AvatarFallback className="bg-primary/10 font-semibold text-primary">LC</AvatarFallback>
                </Avatar>
                <span className="hidden text-xs font-medium text-foreground 2xl:inline">{settings.operator}</span>
                <ChevronDown className="size-3 text-muted-foreground/60" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuLabel>{settings.operator}</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => void resetDemo()}>{t('common.resetDemo')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

      </header>

      {/* Cmd+K 全局命令面板 */}
      <WmsCommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
    </>
  )
}
