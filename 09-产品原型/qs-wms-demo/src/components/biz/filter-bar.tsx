import { ChevronDown, RotateCcw, Search } from 'lucide-react'
import { Children, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { connectFieldControl, useFieldA11y } from '@/components/biz/field-a11y'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

interface FilterBarProps {
  /** PRD 统一写 `columns={6}`：宽屏一行 6 个筛选条件 */
  columns: 6
  /** 常显筛选项，最多 5 个 */
  children: React.ReactNode
  /** 第 6 个及以后的筛选项，点「展开」才显示 */
  advanced?: React.ReactNode
  onSearch: () => void
  onReset: () => void
}

/**
 * 列表筛选区。
 *
 * 字段与操作组在同一个换行容器里：字段按容器宽度固定为 1/2 / 1/3 / 1/4 / 1/5 / 1/6 宽，
 * 操作组按按钮内容宽固定、`ml-auto` 靠右。剩余空间放得下三个按钮时，它们就在最后一行右侧；
 * 放不下时整组换到下一行，仍靠右——换行单位是整组，查询 / 重置 / 展开 不会被拆开。
 *
 * 收起且容器够宽（≥56rem）时改为等分一行：条件自动收窄，三个按钮留在同一行。
 *
 * 列数用容器查询（`@[...]`）而不是 viewport：侧边栏收起或展开后，判断依据仍是筛选区实际宽度。
 */
export function FilterBar({ children, advanced, onSearch, onReset }: FilterBarProps) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const advancedId = useId()
  const showExpand = advanced ? Children.count(advanced) > 0 : false
  return (
    <form
      className="group/filter @container"
      data-expanded={expanded}
      onSubmit={(e) => {
        e.preventDefault()
        onSearch()
      }}
    >
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        {children}
        {showExpand && expanded && (
          <div id={advancedId} className="contents">
            {advanced}
          </div>
        )}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <Button type="submit">
            <Search data-icon="inline-start" />
            {t('common.search')}
          </Button>
          <Button type="button" variant="outline" onClick={onReset}>
            <RotateCcw data-icon="inline-start" />
            {t('common.reset')}
          </Button>
          {showExpand && (
            <Button
              type="button"
              variant="ghost"
              className="text-primary"
              aria-expanded={expanded}
              aria-controls={expanded ? advancedId : undefined}
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? t('common.collapse') : t('common.expand')}
              <ChevronDown data-icon="inline-end" className={cn('transition-transform', expanded && 'rotate-180')} />
            </Button>
          )}
        </div>
      </div>
    </form>
  )
}

export function FilterItem({ label, children }: { label: string; children: React.ReactNode }) {
  const a11y = useFieldA11y()
  return (
    <div
      // 宽度按「每行 N 个 + N-1 个 1rem 间距」算；改 gap-x-4 时这些 calc 要一起改。
      className={cn(
        'flex min-w-0 flex-col gap-1.5',
        'w-full shrink-0',
        '@[24rem]:w-[calc((100%_-_1rem)/2)]',
        '@[36rem]:w-[calc((100%_-_2rem)/3)]',
        '@[44rem]:w-[calc((100%_-_3rem)/4)]',
        '@[56rem]:w-[calc((100%_-_4rem)/5)]',
        '@[68rem]:w-[calc((100%_-_5rem)/6)]',
        // 收起时常显的几个条件和按钮排在同一行，不再把按钮挤到第二行；展开后回到上面的栅格，上下行对齐
        '@[56rem]:group-data-[expanded=false]/filter:w-auto @[56rem]:group-data-[expanded=false]/filter:max-w-64',
        '@[56rem]:group-data-[expanded=false]/filter:min-w-32 @[56rem]:group-data-[expanded=false]/filter:flex-1',
      )}
    >
      <Label htmlFor={a11y.controlId} className="text-xs font-normal text-muted-foreground">
        {label}
      </Label>
      {connectFieldControl(children, a11y)}
    </div>
  )
}
