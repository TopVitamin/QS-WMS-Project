import {
  columnVisibilityFeature,
  createColumnHelper,
  createPaginatedRowModel,
  createSortedRowModel,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowData,
  type RowSelectionState,
} from '@tanstack/react-table'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Inbox, Settings2 } from 'lucide-react'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { TableToolbarSlotContext } from '@/lib/table-toolbar-slot'
import { cn } from '@/lib/utils'

export interface DataColumnMeta {
  align?: 'left' | 'right' | 'center'
  /**
   * 固定列：left 给单据号/编码列（只固定一列；它前面可以有所属仓库、货主等上下文列，
   * 横向滚动时前面的列先滚出视口，编码列再吸附在左侧，不会遮挡）；right 给操作列
   */
  pin?: 'left' | 'right'
  /** 列设置里显示的名称；header 是函数时必须提供 */
  label?: string
}

export const dataTableFeatures = tableFeatures({
  rowSelectionFeature,
  rowSortingFeature,
  rowPaginationFeature,
  columnVisibilityFeature,
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic, datetime: sortFn_datetime, text: sortFn_text },
  columnMeta: {} as DataColumnMeta,
})

export type DataTableFeatures = typeof dataTableFeatures

/** 页面里定义列：const col = createDataColumns<InboundOrder>() */
export const createDataColumns = <TData extends RowData>() => createColumnHelper<DataTableFeatures, TData>()

/** 与勾选列 th/td 的 width 一致；须覆盖 TableHead/TableCell 默认 px-3，避免与 pin:left 偏移错位 */
const SELECT_WIDTH = 44

const NO_HIDDEN_COLUMNS: Record<string, boolean> = {}
const columnsStorageKey = (key: string) => `qs-wms-columns:${key}`

function loadColumns(key?: string): Record<string, boolean> | undefined {
  if (!key) return undefined
  try {
    const raw = localStorage.getItem(columnsStorageKey(key))
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : undefined
  } catch {
    return undefined
  }
}

function saveColumns(key: string | undefined, value: Record<string, boolean> | undefined) {
  if (!key) return
  try {
    if (value) localStorage.setItem(columnsStorageKey(key), JSON.stringify(value))
    else localStorage.removeItem(columnsStorageKey(key))
  } catch {
    // 存不下时只是不记住，不影响本次显示
  }
}

interface DataTableProps<TData extends RowData> {
  data: TData[]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: ColumnDef<DataTableFeatures, TData, any>[]
  getRowId: (row: TData) => string
  selectable?: boolean
  onSelectionChange?: (rows: TData[]) => void
  /** 行能否勾选；不传则全部可勾。不可勾的行复选框禁用，表头全选也跳过 */
  canSelectRow?: (row: TData) => boolean
  /** 表格上方工具栏左侧（批量操作按钮等） */
  toolbar?: React.ReactNode
  pageSize?: number
  className?: string
  /** 列 id → false 表示默认隐藏（列设置仍可打开） */
  initialColumnVisibility?: Record<string, boolean>
  /** 传入后记住用户勾选的列；换成另一个键时（如国内仓、海外仓切换）换一套默认列 */
  columnsKey?: string
  /** 隐藏右上角列设置（收货作业台等固定列场景） */
  showColumnSettings?: boolean
  /** 关闭分页，一次展示全部行 */
  paginate?: boolean
  onRowClick?: (row: TData) => void
  getRowClassName?: (row: TData) => string | undefined
  /** 无数据时的提示，默认「暂无数据」 */
  emptyText?: string
}

export function DataTable<TData extends RowData>({
  data,
  columns,
  getRowId,
  selectable,
  onSelectionChange,
  canSelectRow,
  toolbar,
  pageSize = 20,
  className,
  initialColumnVisibility,
  columnsKey,
  showColumnSettings = true,
  paginate = true,
  onRowClick,
  getRowClassName,
  emptyText,
}: DataTableProps<TData>) {
  const { t } = useTranslation()
  const toolbarSlot = useContext(TableToolbarSlotContext)
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})
  const defaultVisibility = initialColumnVisibility ?? NO_HIDDEN_COLUMNS
  const [visibility, setVisibility] = useState(() => loadColumns(columnsKey) ?? defaultVisibility)
  const [prevColumnsKey, setPrevColumnsKey] = useState(columnsKey)
  if (prevColumnsKey !== columnsKey) {
    setPrevColumnsKey(columnsKey)
    setVisibility(loadColumns(columnsKey) ?? defaultVisibility)
  }
  const changeVisibility = (next: Record<string, boolean> | undefined) => {
    setVisibility(next ?? defaultVisibility)
    saveColumns(columnsKey, next)
  }

  const allColumns = useMemo(() => {
    if (!selectable) return columns
    const helper = createDataColumns<TData>()
    const selectColumn = helper.display({
      id: '__select',
      enableHiding: false,
      enableSorting: false,
      header: ({ table }) => (
        <Checkbox
          aria-label={t('common.selectAll')}
          checked={(() => {
            const rows = table.getRowModel().rows.filter((r) => !canSelectRow || canSelectRow(r.original))
            if (rows.length > 0 && rows.every((r) => r.getIsSelected())) return true
            return rows.some((r) => r.getIsSelected()) ? 'indeterminate' : false
          })()}
          onCheckedChange={(v) =>
            table
              .getRowModel()
              .rows.filter((r) => !canSelectRow || canSelectRow(r.original))
              .forEach((r) => r.toggleSelected(!!v))
          }
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          aria-label={t('common.selectRow')}
          checked={row.getIsSelected()}
          disabled={canSelectRow ? !canSelectRow(row.original) : false}
          onCheckedChange={(v) => row.toggleSelected(!!v)}
        />
      ),
    })
    return [selectColumn, ...columns]
  }, [columns, selectable, canSelectRow, t])

  const table = useTable({
    features: dataTableFeatures,
    columns: allColumns,
    data,
    getRowId,
    defaultColumn: { enableSorting: false },
    state: { rowSelection, columnVisibility: visibility },
    onRowSelectionChange: setRowSelection,
    onColumnVisibilityChange: (updater) =>
      changeVisibility(typeof updater === 'function' ? updater(visibility) : updater),
    initialState: {
      pagination: { pageIndex: 0, pageSize: paginate ? pageSize : Math.max(data.length, 1) },
    },
    autoResetPageIndex: true,
  })

  // 数据源变化（筛选、切换仓库）时清掉已失效的勾选
  const [prevData, setPrevData] = useState(data)
  if (prevData !== data) {
    setPrevData(data)
    setRowSelection({})
  }

  const callbacks = useRef({ getRowId, onSelectionChange })
  useEffect(() => {
    callbacks.current = { getRowId, onSelectionChange }
  })
  useEffect(() => {
    const { getRowId: idOf, onSelectionChange: notify } = callbacks.current
    if (!notify) return
    const ids = new Set(Object.keys(rowSelection).filter((k) => rowSelection[k]))
    notify(data.filter((d) => ids.has(idOf(d))))
  }, [rowSelection, data])

  const { pageIndex, pageSize: currentSize } = table.state.pagination
  const pageCount = Math.max(1, table.getPageCount())
  const selectedCount = Object.values(rowSelection).filter(Boolean).length
  const rows = table.getRowModel().rows

  useEffect(() => {
    if (paginate) return
    table.setPageSize(Math.max(data.length, 1))
  }, [paginate, data.length, table])

  const showTableToolbar = Boolean(toolbar) || showColumnSettings

  const columnSettings = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size={toolbarSlot ? 'icon-sm' : 'icon'} aria-label={t('common.columns')}>
          <Settings2 />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel>{t('common.columns')}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {table
          .getAllLeafColumns()
          .filter((c) => c.getCanHide())
          .map((c) => (
            <DropdownMenuCheckboxItem
              key={c.id}
              checked={c.getIsVisible()}
              onCheckedChange={(v) => c.toggleVisibility(!!v)}
              onSelect={(e) => e.preventDefault()}
            >
              {c.columnDef.meta?.label ?? (typeof c.columnDef.header === 'string' ? c.columnDef.header : c.id)}
            </DropdownMenuCheckboxItem>
          ))}
        {columnsKey && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={(e) => {
                e.preventDefault()
                changeVisibility(undefined)
              }}
            >
              {t('insight.resetColumns')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const pinClass = (meta: DataColumnMeta | undefined, isHeader: boolean) => {
    if (meta?.pin === 'right')
      return cn('sticky right-0 z-[1] shadow-[-6px_0_8px_-6px_rgb(0_0_0/0.12)]', isHeader && 'z-20 bg-muted')
    if (meta?.pin === 'left')
      return cn('sticky z-[1] shadow-[6px_0_8px_-6px_rgb(0_0_0/0.12)]', isHeader && 'z-20 bg-muted')
    return ''
  }
  const selectPinStyle = selectable
    ? { left: 0, width: SELECT_WIDTH, minWidth: SELECT_WIDTH, maxWidth: SELECT_WIDTH }
    : undefined
  const pinStyle = (columnId: string, meta: DataColumnMeta | undefined) => {
    if (columnId === '__select') return selectPinStyle
    if (meta?.pin === 'left') return { left: selectable ? SELECT_WIDTH : 0 }
    return undefined
  }

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      {showTableToolbar && !toolbarSlot && (
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 px-4">
          <div className="flex items-center gap-2">
            {toolbar}
            {selectable && selectedCount > 0 && (
              <span className="text-xs text-muted-foreground">
                {t('common.selected', { count: selectedCount })}
                <button type="button" className="ml-2 text-primary hover:underline" onClick={() => setRowSelection({})}>
                  {t('common.clearSelection')}
                </button>
              </span>
            )}
          </div>
          {showColumnSettings && columnSettings}
        </div>
      )}

      {/* 在页签栏 / 分区标题行里时，工具挪到那一行右侧 */}
      {showTableToolbar &&
        toolbarSlot &&
        createPortal(
          <div className="flex items-center gap-2">
            {toolbar}
            {selectable && selectedCount > 0 && (
              <span className="text-xs whitespace-nowrap text-muted-foreground">
                {t('common.selected', { count: selectedCount })}
                <button type="button" className="ml-2 text-primary hover:underline" onClick={() => setRowSelection({})}>
                  {t('common.clearSelection')}
                </button>
              </span>
            )}
            {showColumnSettings && columnSettings}
          </div>,
          toolbarSlot,
        )}

      <div data-slot="data-table-scroll" className="min-h-0 flex-1 overflow-auto border-y">
        <table className="w-full caption-bottom text-sm">
          {selectable && (
            <colgroup>
              <col style={{ width: SELECT_WIDTH }} />
            </colgroup>
          )}
          <TableHeader className="[&_tr]:border-b-0">
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id} className="hover:bg-transparent">
                {group.headers.map((header) => {
                  const meta = header.column.columnDef.meta
                  const canSort = header.column.getCanSort()
                  const sorted = header.column.getIsSorted()
                  return (
                    <TableHead
                      key={header.id}
                      colSpan={header.colSpan}
                      rowSpan={header.rowSpan}
                      aria-sort={
                        canSort
                          ? sorted === 'asc'
                            ? 'ascending'
                            : sorted === 'desc'
                              ? 'descending'
                              : 'none'
                          : undefined
                      }
                      style={pinStyle(header.column.id, meta)}
                      className={cn(
                        'sticky top-0 z-10',
                        header.column.id === '__select' && 'sticky left-0 z-20 bg-muted px-2',
                        meta?.align === 'right' && 'text-right',
                        meta?.align === 'center' && 'text-center',
                        pinClass(meta, true),
                      )}
                    >
                      {header.isPlaceholder ? null : canSort ? (
                        <button
                          type="button"
                          className={cn(
                            'inline-flex items-center gap-1 hover:text-foreground',
                            meta?.align === 'right' && 'flex-row-reverse',
                          )}
                          onClick={header.column.getToggleSortingHandler()}
                        >
                          <table.FlexRender header={header} />
                          {sorted === 'asc' ? (
                            <ArrowUp className="size-3" />
                          ) : sorted === 'desc' ? (
                            <ArrowDown className="size-3" />
                          ) : (
                            <ArrowUpDown className="size-3 opacity-40" />
                          )}
                        </button>
                      ) : (
                        <table.FlexRender header={header} />
                      )}
                    </TableHead>
                  )
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow
                key={row.id}
                data-state={row.getIsSelected() ? 'selected' : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                onKeyDown={
                  onRowClick
                    ? (event) => {
                        if (event.target !== event.currentTarget) return
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          onRowClick(row.original)
                        }
                      }
                    : undefined
                }
                className={cn(
                  'group',
                  onRowClick &&
                    'cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring',
                  // 底色统一由 tr 下发到每个 td，且必须不透明：固定列 td 是 sticky，半透明会透出横向滚动到下面的内容
                  'hover:bg-transparent hover:[&>td]:bg-row-hover',
                  'data-[state=selected]:bg-transparent data-[state=selected]:[&>td]:bg-muted',
                  getRowClassName?.(row.original),
                )}
                onClick={onRowClick ? () => onRowClick(row.original) : undefined}
              >
                {row.getVisibleCells().map((cell) => {
                  const meta = cell.column.columnDef.meta
                  return (
                    <TableCell
                      key={cell.id}
                      style={pinStyle(cell.column.id, meta)}
                      className={cn(
                        'bg-card',
                        cell.column.id === '__select' && 'sticky left-0 z-[1] px-2',
                        meta?.align === 'right' && 'text-right',
                        meta?.align === 'center' && 'text-center',
                        pinClass(meta, false),
                      )}
                    >
                      <table.FlexRender cell={cell} />
                    </TableCell>
                  )
                })}
              </TableRow>
            ))}
          </TableBody>
        </table>
        {rows.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Inbox className="size-8 opacity-40" />
            {emptyText ?? t('common.noData')}
          </div>
        )}
      </div>

      {paginate && (
        <div className="flex h-12 shrink-0 items-center justify-end gap-3 px-4 text-xs text-muted-foreground">
          <span>{t('common.total', { count: data.length })}</span>
          <Select value={String(currentSize)} onValueChange={(v) => table.setPageSize(Number(v))}>
            <SelectTrigger size="sm" className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[10, 20, 50, 100].map((s) => (
                <SelectItem key={s} value={String(s)}>
                  {t('common.pageSize', { size: s })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="tabular-nums">{t('common.pageOf', { page: pageIndex + 1, total: pageCount })}</span>
          <div className="flex gap-1">
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={t('common.prevPage')}
              disabled={!table.getCanPreviousPage()}
              onClick={() => table.previousPage()}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={t('common.nextPage')}
              disabled={!table.getCanNextPage()}
              onClick={() => table.nextPage()}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
