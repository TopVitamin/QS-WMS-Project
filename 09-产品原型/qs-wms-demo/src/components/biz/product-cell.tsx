import { BizCode } from '@/components/biz/display'
import { cn } from '@/lib/utils'

/**
 * 商品行统一展示：SKU 编码、条码、名称成组出现，避免在明细表里拆成三列。
 * 编码在上，条码紧随其后；名称在下，列宽不足时截断。
 */
export function ProductCell({
  code,
  barcode,
  name,
  onClick,
  className,
}: {
  code: string
  barcode?: string
  name?: string
  onClick?: () => void
  className?: string
}) {
  const codeNode = <BizCode>{code}</BizCode>
  return (
    <div className={cn('flex min-w-0 flex-col gap-0.5', className)}>
      <div className="flex min-w-0 items-baseline gap-2">
        {onClick ? (
          <button
            type="button"
            onClick={onClick}
            className="truncate text-left text-primary underline-offset-4 hover:underline"
          >
            {codeNode}
          </button>
        ) : (
          <span className="truncate">{codeNode}</span>
        )}
        {barcode && <BizCode className="truncate text-xs text-muted-foreground">{barcode}</BizCode>}
      </div>
      {name && <div className="truncate text-xs text-muted-foreground">{name}</div>}
    </div>
  )
}
