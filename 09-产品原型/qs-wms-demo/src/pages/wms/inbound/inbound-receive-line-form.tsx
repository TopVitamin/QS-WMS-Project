import { Fragment, createContext, useContext, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, RotateCcw, Trash2 } from 'lucide-react'
import { Num } from '@/components/biz/display'
import { TagLabel } from '@/components/biz/status-badge'
import { WorkbenchProductCode, WorkbenchProductName } from '@/components/biz/workbench'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { formatNumber } from '@/lib/format'
import { updateExpiryDatePair } from '@/lib/expiry-date'
import {
  emptyReceiveDraft,
  isBatchTracked,
  parseSerialNos,
  receiveDraftActivity,
  REJECT_REASONS,
  type InboundReceiveDraft,
  type ReceiveQtyField,
} from '@/lib/inbound-receive'
import { textLink } from '@/lib/typography'
import { cn } from '@/lib/utils'
import { WORKBENCH_NAME_MIN_WIDTH, WORKBENCH_PRODUCT_COL_WIDTH, workbenchTable as wt } from '@/lib/workbench-styles'
import type { InboundOrderLine } from '@/types/wms'

/** 录入列宽（px）；商品列见 WORKBENCH_PRODUCT_COL_WIDTH，名称列吃剩下的宽度 */
const COL = { remain: 128, qty: 88, actions: 52 } as const
/** 比这还窄就在表格框内横向滚动（商品列吸左），不再压缩各列 */
const TABLE_MIN_WIDTH = WORKBENCH_PRODUCT_COL_WIDTH + WORKBENCH_NAME_MIN_WIDTH + COL.remain + COL.qty * 3 + COL.actions

/** 某商品的一条批次行 */
export interface ReceiveRowRef {
  skuCode: string
  /** 批次行下标（普通商品恒为 0） */
  row: number
}

type TraceConfig = { batchEnabled?: boolean; expiryEnabled?: boolean; snEnabled?: boolean; shelfLifeDays?: number }

interface InboundReceiveLineFormProps {
  /** 仅未收>0 的待收明细 */
  lines: InboundOrderLine[]
  /** 当前容器的录入：按 SKU 记批次行（普通商品只有一行） */
  edits: Record<string, InboundReceiveDraft[]>
  /** 本容器可收：未收 − 本次其他容器已录的同 SKU 数量（同 SKU 各批次行合计受它限制） */
  limits: Record<string, number>
  active?: ReceiveRowRef
  containerReady: boolean
  onSelectRow: (ref: ReceiveRowRef) => void
  onQtyChange: (ref: ReceiveRowRef, field: ReceiveQtyField, value: number) => void
  onReasonChange: (ref: ReceiveRowRef, reason: string) => void
  onMetaChange: (ref: ReceiveRowRef, patch: Partial<InboundReceiveDraft>) => void
  /** 重置本行；批次商品有多行时删除这一批 */
  onClear: (ref: ReceiveRowRef) => void
  /** 批次商品追加一条批次行 */
  onAddBatch: (skuCode: string) => void
  /** 数量框回车确认后调用（作业台用来把焦点拉回扫码框） */
  onEnterDone?: () => void
  skuName: (code: string) => string | undefined
  skuBarcode: (code: string) => string | undefined
  /** 新品判断：无 NS 记录的 SKU 行内提示并可就地量方（新品维护 Demo PRD 第三节） */
  isNewSku?: (skuCode: string) => boolean
  onGoMeasure?: (skuCode: string) => void
  /** 商品追溯配置：批次/效期/SN 决定本行是否展开采集区 */
  skuConfig: (skuCode: string) => TraceConfig
}

type ReceiveEditContextValue = {
  edits: Record<string, InboundReceiveDraft[]>
  changeQty: (ref: ReceiveRowRef, field: ReceiveQtyField, value: number) => void
  changeReason: (ref: ReceiveRowRef, reason: string) => void
  changeMeta: (ref: ReceiveRowRef, patch: Partial<InboundReceiveDraft>) => void
  clear: (ref: ReceiveRowRef) => void
  enterDone?: () => void
  containerReady: boolean
  active?: ReceiveRowRef
  focusRow: (ref: ReceiveRowRef) => void
  skuName: (code: string) => string | undefined
  skuBarcode: (code: string) => string | undefined
}

const ReceiveEditContext = createContext<ReceiveEditContextValue | null>(null)

function useReceiveEdit() {
  const ctx = useContext(ReceiveEditContext)
  if (!ctx) throw new Error('ReceiveEditContext missing')
  return ctx
}

const editOf = (edits: Record<string, InboundReceiveDraft[]>, ref: ReceiveRowRef) =>
  edits[ref.skuCode]?.[ref.row] ?? emptyReceiveDraft()

const isActive = (active: ReceiveRowRef | undefined, ref: ReceiveRowRef) =>
  active?.skuCode === ref.skuCode && active.row === ref.row

/**
 * 收货作业台：本次收货录入表（按容器多行；仅选中行可录入）。
 * 批次商品是「SKU 父格＋批次子行」：商品、名称、本容器可收跨行显示，每批一行录良品/不良/拒收，
 * 批次号与效期在该批下面的子行里采集。
 */
export function InboundReceiveLineForm({
  lines,
  edits,
  limits,
  active,
  containerReady,
  onSelectRow,
  onQtyChange,
  onReasonChange,
  onMetaChange,
  onClear,
  onAddBatch,
  onEnterDone,
  skuName,
  skuBarcode,
  isNewSku,
  onGoMeasure,
  skuConfig,
}: InboundReceiveLineFormProps) {
  const ctx: ReceiveEditContextValue = {
    edits,
    changeQty: onQtyChange,
    changeReason: onReasonChange,
    changeMeta: onMetaChange,
    clear: onClear,
    enterDone: onEnterDone,
    containerReady,
    active,
    focusRow: onSelectRow,
    skuName,
    skuBarcode,
  }
  const { t, i18n } = useTranslation()

  return (
    <ReceiveEditContext.Provider value={ctx}>
      <div className={wt.scroll}>
        {/* 商品列和 Web 端上架共用（条码大字、SKU 小字，名称单列）；拒收原因只在拒收数 > 0 时作为本行下的子行出现 */}
        <table className={wt.table} style={{ minWidth: TABLE_MIN_WIDTH }}>
          <colgroup>
            <col style={{ width: WORKBENCH_PRODUCT_COL_WIDTH }} />
            <col />
            <col style={{ width: COL.remain }} />
            <col style={{ width: COL.qty }} />
            <col style={{ width: COL.qty }} />
            <col style={{ width: COL.qty }} />
            <col style={{ width: COL.actions }} />
          </colgroup>
          <thead>
            <tr>
              <th className={cn(wt.th, wt.stickyFirstHead)}>{t('workbench.productCode')}</th>
              <th className={wt.th}>{t('workbench.productName')}</th>
              <th className={wt.th}>{t('inbound.receive.boxRemain')}</th>
              <th className={wt.th}>{t('inbound.goodQty')}</th>
              <th className={wt.th}>{t('inbound.defectQty')}</th>
              <th className={wt.th}>{t('inbound.receive.rejectShort')}</th>
              <th className={cn(wt.th, 'px-0')}>
                <span className="sr-only">{t('common.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => {
              const skuCode = line.skuCode
              const limit = limits[skuCode] ?? 0
              const config = skuConfig(skuCode)
              const tracked = isBatchTracked(config)
              const rows = edits[skuCode]?.length ? edits[skuCode] : [emptyReceiveDraft()]
              const skuActive = active?.skuCode === skuCode
              const used = rows.reduce((s, r) => s + receiveDraftActivity(r), 0)
              // 选中的批次商品：最后一批录了数量、还有可收，才给「添加批次」
              const canAddBatch = tracked && skuActive && receiveDraftActivity(rows[rows.length - 1]) > 0
              const layout = rows.map((draft, row) => {
                const ref = { skuCode, row }
                const rowActive = isActive(active, ref)
                const hasQty = receiveDraftActivity(draft) > 0
                const traceOpen =
                  (tracked && (rowActive || hasQty)) || (rowActive && Boolean(config.snEnabled))
                return { ref, draft, rowActive, traceOpen, rejected: draft.rejectedQty > 0 }
              })
              const span =
                layout.reduce((s, r) => s + 1 + Number(r.traceOpen) + Number(r.rejected), 0) + Number(canAddBatch)
              return (
                <Fragment key={skuCode}>
                  {layout.map(({ ref, draft, rowActive, traceOpen, rejected }) => {
                    const select = () => onSelectRow(ref)
                    const rowClass = cn('cursor-pointer', rowActive && wt.rowActive)
                    return (
                      <Fragment key={ref.row}>
                        <tr className={rowClass} onClick={select}>
                          {ref.row === 0 && (
                            <>
                              <td rowSpan={span} className={cn(wt.td, wt.stickyFirst, skuActive && wt.rowActiveBar)}>
                                <WorkbenchProductCode barcode={skuBarcode(skuCode)} sku={skuCode}>
                                  {isNewSku?.(skuCode) && (
                                    <span className="flex items-center gap-2 text-sm">
                                      <TagLabel tone="orange">{t('newSku.pendingTag')}</TagLabel>
                                      <button
                                        type="button"
                                        className={textLink}
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          onGoMeasure?.(skuCode)
                                        }}
                                      >
                                        {t('newSku.goMeasure')}
                                      </button>
                                    </span>
                                  )}
                                </WorkbenchProductCode>
                              </td>
                              <td rowSpan={span} className={wt.td}>
                                <WorkbenchProductName name={skuName(skuCode)} />
                              </td>
                              <td rowSpan={span} className={wt.td}>
                                <Num value={limit} className="text-xl font-semibold" />
                                <div className="text-sm text-muted-foreground tabular-nums">
                                  {t('inbound.receive.receivedOf', {
                                    received: formatNumber(line.receivedQty, i18n.language),
                                    planned: formatNumber(line.plannedQty, i18n.language),
                                  })}
                                </div>
                                {tracked && rows.length > 1 && (
                                  <div className="mt-1 text-sm text-muted-foreground tabular-nums">
                                    {t('inbound.receive.batchSummary', { count: rows.length, qty: used })}
                                  </div>
                                )}
                              </td>
                            </>
                          )}
                          <td className={cn(wt.td, 'px-2')}>
                            <ReceiveQtyCell refRow={ref} field="goodQty" />
                          </td>
                          <td className={cn(wt.td, 'px-2')}>
                            <ReceiveQtyCell refRow={ref} field="defectQty" />
                          </td>
                          <td className={cn(wt.td, 'px-2')}>
                            <ReceiveQtyCell refRow={ref} field="rejectedQty" />
                          </td>
                          <td className={cn(wt.td, 'px-0 text-center')}>
                            <ReceiveRowResetCell refRow={ref} removable={rows.length > 1} />
                          </td>
                        </tr>
                        {traceOpen && (
                          <tr className={rowClass} onClick={select}>
                            <td colSpan={4} className={cn(wt.td, wt.tdSub)} onClick={(e) => e.stopPropagation()}>
                              <ReceiveTraceCell
                                refRow={ref}
                                draft={draft}
                                config={config}
                                editable={containerReady && rowActive}
                                onFocus={select}
                              />
                            </td>
                          </tr>
                        )}
                        {rejected && (
                          <tr className={rowClass} onClick={select}>
                            <td colSpan={4} className={cn(wt.td, wt.tdSub)} onClick={(e) => e.stopPropagation()}>
                              <ReceiveRejectReasonCell refRow={ref} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                  {canAddBatch && (
                    <tr className={wt.rowActive}>
                      <td colSpan={4} className={cn(wt.td, wt.tdSub)}>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={used >= limit}
                          onClick={(e) => {
                            e.stopPropagation()
                            onAddBatch(skuCode)
                          }}
                        >
                          <Plus data-icon="inline-start" />
                          {t('inbound.receive.addBatch')}
                        </Button>
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
        {lines.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">{t('common.noData')}</p>}
      </div>
    </ReceiveEditContext.Provider>
  )
}

/** 良品 / 不良 / 拒收输入格：联动与上限由页面按 applyReceiveDraftChange 处理（超限拒绝并提示） */
const QTY_FIELD_LABEL: Record<ReceiveQtyField, string> = {
  goodQty: 'inbound.goodQty',
  defectQty: 'inbound.defectQty',
  rejectedQty: 'inbound.receive.rejectShort',
}

function ReceiveQtyCell({ refRow, field }: { refRow: ReceiveRowRef; field: ReceiveQtyField }) {
  const { t } = useTranslation()
  const { edits, changeQty, enterDone, containerReady, active, focusRow, skuName } = useReceiveEdit()
  const edit = editOf(edits, refRow)
  const editable = containerReady && isActive(active, refRow)
  return (
    <TableQtyInput
      showZero
      label={`${skuName(refRow.skuCode) ?? refRow.skuCode} ${t(QTY_FIELD_LABEL[field])}`}
      disabled={!editable}
      value={edit[field]}
      onActivate={() => focusRow(refRow)}
      onChange={(v) => changeQty(refRow, field, v)}
      onEnterDone={enterDone}
    />
  )
}

/** 批次/效期/SN 采集：选中行且有追溯配置时作为本行下面的子行出现 */
function ReceiveTraceCell({
  refRow,
  draft: edit,
  config,
  editable,
  onFocus,
}: {
  refRow: ReceiveRowRef
  draft: InboundReceiveDraft
  config: TraceConfig
  editable: boolean
  onFocus: () => void
}) {
  const { t } = useTranslation()
  const { changeMeta } = useReceiveEdit()
  const fieldClass = 'h-11 w-full text-base'
  const labelClass = 'text-sm text-muted-foreground'
  const tracked = isBatchTracked(config)
  /** 只拒收的批次行不进库存，批次与效期可不填 */
  const rejectOnly = edit.goodQty + edit.defectQty === 0
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2" onFocusCapture={onFocus}>
      {tracked && (
        <div className="flex flex-wrap items-baseline gap-x-3 md:col-span-2">
          <span className="text-sm font-semibold">{t('inbound.receive.batchRow', { n: refRow.row + 1 })}</span>
          {rejectOnly && edit.rejectedQty > 0 && (
            <span className="text-xs text-muted-foreground">{t('inbound.receive.rejectOnlyTraceHint')}</span>
          )}
        </div>
      )}
      {config.batchEnabled && (
        <label className="flex flex-col gap-1">
          <span className={labelClass}>{t('inbound.batchNo')}</span>
          <Input
            className={fieldClass}
            value={edit.batchNo ?? ''}
            placeholder={t('common.inputPlaceholder')}
            required={!rejectOnly}
            disabled={!editable}
            onChange={(e) => changeMeta(refRow, { batchNo: e.target.value })}
          />
        </label>
      )}
      {config.expiryEnabled && (
        <>
          <label className="flex flex-col gap-1">
            <span className={labelClass}>{t('inbound.productionDate')}</span>
            <Input
              className={fieldClass}
              type="date"
              value={edit.productionDate ?? ''}
              required={!rejectOnly}
              disabled={!editable}
              onChange={(e) =>
                changeMeta(
                  refRow,
                  updateExpiryDatePair(edit, 'productionDate', e.target.value, config.shelfLifeDays),
                )
              }
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={labelClass}>{t('inbound.expiryDate')}</span>
            <Input
              className={fieldClass}
              type="date"
              value={edit.expiryDate ?? ''}
              required={!rejectOnly}
              disabled={!editable}
              onChange={(e) =>
                changeMeta(refRow, updateExpiryDatePair(edit, 'expiryDate', e.target.value, config.shelfLifeDays))
              }
            />
          </label>
          <p className="text-xs text-muted-foreground md:col-span-2">{t('inventory.expiryDateCalculationHint')}</p>
        </>
      )}
      {config.snEnabled && edit.goodQty > 0 && (
        <label className="flex flex-col gap-1">
          <span className={labelClass}>{t('inbound.receive.goodSerialNos', { count: edit.goodQty })}</span>
          <Textarea
            rows={2}
            className="text-sm"
            value={(edit.goodSerialNos ?? []).join('\n')}
            placeholder={t('inbound.receive.serialPlaceholder')}
            disabled={!editable}
            onChange={(e) => changeMeta(refRow, { goodSerialNos: parseSerialNos(e.target.value) })}
          />
        </label>
      )}
      {config.snEnabled && edit.defectQty > 0 && (
        <label className="flex flex-col gap-1">
          <span className={labelClass}>{t('inbound.receive.defectSerialNos', { count: edit.defectQty })}</span>
          <Textarea
            rows={2}
            className="text-sm"
            value={(edit.defectSerialNos ?? []).join('\n')}
            placeholder={t('inbound.receive.serialPlaceholder')}
            disabled={!editable}
            onChange={(e) => changeMeta(refRow, { defectSerialNos: parseSerialNos(e.target.value) })}
          />
        </label>
      )}
    </div>
  )
}

/** 拒收原因：拒收数 > 0 时才作为本行下面的子行出现，不单占一列 */
function ReceiveRejectReasonCell({ refRow }: { refRow: ReceiveRowRef }) {
  const { t } = useTranslation()
  const { edits, changeReason, containerReady, active, focusRow, skuName } = useReceiveEdit()
  const edit = editOf(edits, refRow)
  const editable = containerReady && isActive(active, refRow)
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="text-sm text-muted-foreground">
        {t('inbound.receive.rejectReasonFor', { count: edit.rejectedQty })}
      </span>
      <Select value={edit.rejectReason ?? ''} onValueChange={(v) => changeReason(refRow, v)} disabled={!editable}>
        <SelectTrigger
          aria-label={`${skuName(refRow.skuCode) ?? refRow.skuCode} ${t('inbound.receive.rejectReasonLabel')}`}
          className={cn(
            'h-11 w-56 max-w-full text-base font-normal text-foreground',
            !edit.rejectReason && 'border-warning',
          )}
          onClick={(e) => e.stopPropagation()}
          onFocus={() => focusRow(refRow)}
        >
          <SelectValue placeholder={t('inbound.receive.rejectReasonPlaceholder')} />
        </SelectTrigger>
        <SelectContent>
          {REJECT_REASONS.map((r) => (
            <SelectItem key={r} value={r}>
              {t(`inbound.receive.rejectReason.${r}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

/** 重置本行；批次商品有多行时删除这一批 */
function ReceiveRowResetCell({ refRow, removable }: { refRow: ReceiveRowRef; removable: boolean }) {
  const { t } = useTranslation()
  const { edits, clear } = useReceiveEdit()
  const edit = editOf(edits, refRow)
  if (!removable && receiveDraftActivity(edit) === 0) return null
  const label = removable ? t('inbound.receive.removeBatch') : t('inbound.receive.resetLine')
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      title={label}
      aria-label={label}
      className="text-muted-foreground hover:text-destructive"
      onClick={(e) => {
        e.stopPropagation()
        clear(refRow)
      }}
    >
      {removable ? <Trash2 /> : <RotateCcw />}
    </Button>
  )
}

function TableQtyInput({
  label,
  value,
  disabled,
  showZero,
  onActivate,
  onChange,
  onEnterDone,
}: {
  /** 读屏名称：商品名称 + 良品 / 不良品 / 拒收 */
  label: string
  value: number
  disabled?: boolean
  /** 拒收数量等默认展示 0 */
  showZero?: boolean
  onActivate?: () => void
  onChange: (v: number) => void
  onEnterDone?: () => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  // 不可录入的行不显示 0，避免看起来像能填
  const display = draft ?? (value === 0 && (!showZero || disabled) ? '' : String(value))

  /** 超限由页面拒绝并提示、保留原值（与 PDA 数量框一致，不静默截断） */
  const commit = (raw: string) => {
    const n = Math.max(0, Number(raw) || 0)
    setDraft(null)
    if (n !== value) onChange(n)
  }

  return (
    <Input
      type="text"
      inputMode="numeric"
      aria-label={label}
      disabled={disabled}
      className={cn(
        'h-11 w-full min-w-0 px-3 text-left text-lg leading-none tabular-nums',
        disabled && 'cursor-not-allowed bg-muted opacity-60',
      )}
      value={display}
      onClick={(e) => e.stopPropagation()}
      onFocus={() => {
        onActivate?.()
        setDraft(value === 0 && !showZero ? '' : String(value))
      }}
      onBlur={() => {
        if (draft !== null) commit(draft)
        else setDraft(null)
      }}
      onChange={(e) => {
        const next = e.target.value.replace(/[^\d]/g, '')
        setDraft(next)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          commit(draft ?? display)
          ;(e.target as HTMLInputElement).blur()
          onEnterDone?.()
        }
      }}
    />
  )
}
