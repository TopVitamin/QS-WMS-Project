import { recomputeInboundOrder } from '@/lib/inbound-derive'
import { nextDocNo } from '@/lib/doc-no'
import { recomputeReturnOrder } from '@/lib/return-derive'
import type { InboundOrder, InboundSupply, ReceiptContainerInput } from '@/types/inbound'
import type { OutboundBusinessInfo, OutboundCommand, OutboundType } from '@/types/outbound'
import type { ReturnOrder } from '@/types/return'
import type { AuditLog, ContainerMaster, ContainerType, SkuMaster } from '@/types/wms'
import { applyReceipt } from './inbound-receive-actions'
import { applyInventoryAction, inventoryAuditRef } from './inventory-actions'
import { applyOutboundAction, orderAssignments, outboundAuditRef } from './outbound-actions'
import { applyConfirmPutawayEntry } from './putaway-actions'
import { applyReturnReceipt } from './return-actions'
import type { SeedData } from './seed'
import { usedWmsBatchNos } from './wms-batch-no'

const SZ = 'CN-SZ-01'
const OWNER = 'SELF-001'
const OWNER_CODE = 'OWNER-SELF'
const RECEIVER = '陈志强'
const PUTTER = '李海波'
const PICKER = '黄小燕'
const CHECKER = '吴秀兰'

/** 深圳仓当地时间 → UTC；演示时钟停在当地 11 月 7 日凌晨，单据集中在 11 月 3～7 日 */
const at = (day: number, hour: number, minute = 0) => new Date(Date.UTC(2026, 10, day, hour - 8, minute)).toISOString()

const SKUS: [code: string, name: string, nameEn: string, spec: string, kg: number, l: number, w: number, h: number][] =
  [
    ['QS-CHG65', '65W 氮化镓充电器', '65W GaN charger', '白色／三口', 0.18, 8, 6, 4],
    ['QS-PB10K', '磁吸充电宝 10000mAh', 'Magnetic power bank 10000mAh', '黑色', 0.26, 11, 7, 3],
    ['QS-CBL2M', '编织数据线 2 米', 'Braided USB-C cable 2 m', '灰色／2m', 0.06, 14, 9, 2],
    ['QS-STD01', '铝合金手机支架', 'Aluminium phone stand', '银色', 0.15, 12, 9, 4],
    ['QS-HUB7', '七合一扩展坞', '7-in-1 USB-C hub', '深空灰', 0.14, 13, 7, 3],
  ]

/**
 * 上线前已在库的货：深圳仓立项前就在运行，这部分没有本系统的入库单，按盘点数直接写成期初库存。
 * 单独用两个商品，不参与后面的出入库故事，原有单据的数量不受影响。
 */
const OPENING_SKUS: typeof SKUS = [
  ['QS-EAR01', '真无线蓝牙耳机', 'True wireless earbuds', '白色', 0.09, 9, 9, 4],
  ['QS-CAR30', '30W 车载充电器', '30W car charger', '黑色／双口', 0.05, 8, 4, 4],
]
const OPENING_STOCK: [skuCode: string, locationCode: string, qualityType: 'GOOD' | 'DEFECTIVE', qty: number][] = [
  ['QS-EAR01', 'B-02-01', 'GOOD', 640],
  ['QS-EAR01', 'A-04-01', 'GOOD', 80],
  ['QS-CAR30', 'B-02-02', 'GOOD', 900],
  ['QS-CAR30', 'DEFECT-01', 'DEFECTIVE', 12],
]
const DECLARED: Record<string, number> = {
  'QS-CHG65': 59,
  'QS-PB10K': 89,
  'QS-CBL2M': 12,
  'QS-STD01': 28,
  'QS-HUB7': 76,
  'QS-EAR01': 99,
  'QS-CAR30': 25,
}

const SUPPLIERS = {
  XL: { supplierCode: 'S-1008', supplierName: '东莞讯联电子' },
  HL: { supplierCode: 'S-1023', supplierName: '惠州恒力电源' },
  JX: { supplierCode: 'S-1041', supplierName: '佛山精象五金' },
} as const

const supply = (
  key: keyof typeof SUPPLIERS,
  purchaseNo: string,
  receiptNoticeNo: string,
  arrivalSeq: number,
  extra: Partial<InboundSupply> = {},
): InboundSupply => ({ ...SUPPLIERS[key], purchaseNo, receiptNoticeNo, arrivalSeq, ...extra })

/**
 * 深圳仓演示数据，排在海外四仓之后推进，不影响课件里的单号和数量。
 * 收货、上架、拣货、复核、出库都走页面同一套动作，库存、流水、容器和暂存库位由动作生成：
 * - 入库：采购到货（一次到齐、分批到货、收完待上架、超过一天没上架、明天到、今天该到没到）和调拨入库；
 * - 出库：代理商批发（自提、送货、分批）、往美西仓的头程备货、FBA 直发、独立站直发、退供应商；
 * - 退货：代理商退货，已收进笼车待上架。
 * 上线前已在库的货另由 addOpeningStock 写成期初库存。
 */
export function playDomesticFlows(seed: SeedData): SeedData {
  let s = addOpeningStock(addMasters(seed))

  const log = (entry: Omit<AuditLog, 'id' | 'warehouseCode' | 'customerId'>) => {
    s = {
      ...s,
      auditLogs: [
        { id: `AUD-SEED-SZ-${s.auditLogs.length}`, warehouseCode: SZ, customerId: OWNER, terminal: 'PDA', ...entry },
        ...s.auditLogs,
      ],
    }
  }
  const must = <T extends { ok: boolean; errorKey?: string; params?: unknown }>(result: T, step: string): T => {
    if (!result.ok) throw new Error(`domestic seed ${step}: ${result.errorKey} ${JSON.stringify(result.params ?? {})}`)
    return result
  }

  const container = (containerNo: string, containerType: ContainerType, extra: Partial<ContainerMaster> = {}) => {
    const created = at(3, 8)
    const capacity =
      containerType === 'PALLET'
        ? { maxPieces: 2000, maxWeightKg: 800, maxVolumeM3: 1.8 }
        : containerType === 'CAGE'
          ? { maxPieces: 600, maxWeightKg: 300, maxVolumeM3: 1.2 }
          : {}
    const row: ContainerMaster = {
      warehouseCode: SZ,
      containerNo,
      containerType,
      source: 'INTERNAL',
      customerId: OWNER,
      status: 'IDLE',
      ...capacity,
      createdAt: created,
      createdBy: 'seed',
      updatedAt: created,
      updatedBy: 'system',
      ...extra,
    }
    s = { ...s, containers: [...s.containers, row] }
  }

  /**
   * 每张单的经过写成一段，遇到 yield 就等到那个时刻再往下走；最后按时间先后交错执行。
   * 不能一张单走到底再做下一张：不同单会动同一份库存，流水的前后数量会接不上。
   */
  type Story = Generator<string, void, unknown>
  const stories: { next: string; run: Story }[] = []
  const story = (body: () => Story) => {
    const run = body()
    const first = run.next()
    if (!first.done) stories.push({ next: first.value, run })
  }
  const playStories = () => {
    while (stories.length) {
      const current = stories.reduce((a, b) => (b.next < a.next ? b : a))
      const step = current.run.next()
      if (step.done) stories.splice(stories.indexOf(current), 1)
      else current.next = step.value
    }
  }

  // ---------- 入库 ----------
  const inbound = (
    createdAt: string,
    lines: [skuCode: string, qty: number][],
    extra: Partial<InboundOrder> & Pick<InboundOrder, 'upstreamNo'>,
  ) => {
    const inboundNo = nextDocNo(
      'IB',
      s.inbounds.map((o) => o.inboundNo),
      createdAt,
    )
    const order = recomputeInboundOrder({
      inboundNo,
      customerId: OWNER,
      warehouseCode: SZ,
      bizType: 'NORMAL',
      messageSource: 'ERP',
      instructionVersion: 1,
      arrivalMethod: 'TRUCK',
      receiptCloseFlag: 'NOT_CONFIRMED',
      status: 'PENDING_RECEIVE',
      items: lines.map(([skuCode, plannedQty], i) => ({
        lineNo: i + 1,
        skuCode,
        plannedQty,
        receivedQty: 0,
        rejectedQty: 0,
        goodQty: 0,
        defectQty: 0,
        putawayQty: 0,
        status: 'PENDING_RECEIVE' as const,
      })),
      createdAt,
      updatedAt: createdAt,
      ...extra,
    })
    s = {
      ...s,
      inbounds: [order, ...s.inbounds],
      inboundMessages: [
        {
          id: `MSG-SEED-SZ-${inboundNo}`,
          upstreamNo: order.upstreamNo,
          version: 1,
          action: 'CREATE',
          status: 'ACCEPTED',
          inboundNo,
          at: createdAt,
        },
        ...s.inboundMessages,
      ],
    }
    return inboundNo
  }
  const receive = (inboundNo: string, containers: ReceiptContainerInput[], when: string) => {
    s = { ...s, ...must(applyReceipt(s, { inboundNo, containers, operator: RECEIVER }, when), 'receive').patch }
    log({
      refType: 'INBOUND',
      refNo: inboundNo,
      action: 'INBOUND_RECEIVE',
      actionName: '收货',
      module: 'INBOUND',
      result: 'SUCCESS',
      operator: RECEIVER,
      createdAt: when,
    })
    return s.receiptRecords[0].receiptNo
  }
  /** 按「容器号或散件 → 目标库位」上架本次收货的良品；没列出的留在收货暂存 */
  const putaway = (receiptNo: string, targets: Record<string, string>, when: string) =>
    s.putawayOrders
      .filter((p) => p.receiptNo === receiptNo && p.status === 'PENDING' && targets[p.containerNo ?? 'BULK'])
      .filter((p) => p.qualityType === 'GOOD')
      .forEach((p) => {
        const locationCode = targets[p.containerNo ?? 'BULK']
        const placements = p.planLines.map((l) => ({ planLineNo: l.lineNo, locationCode, qty: l.planQty }))
        s = {
          ...s,
          ...must(
            applyConfirmPutawayEntry(s, { putawayNo: p.putawayNo, placements, operator: PUTTER }, when),
            `putaway ${locationCode}`,
          ).patch,
        }
        log({
          refType: 'PUTAWAY',
          refNo: p.putawayNo,
          action: 'PUTAWAY',
          actionName: '上架',
          module: 'INBOUND',
          result: 'SUCCESS',
          operator: PUTTER,
          createdAt: when,
        })
      })

  for (let i = 1; i <= 9; i++) container(`TP-SZ-${String(i).padStart(3, '0')}`, 'PALLET')
  for (let i = 1; i <= 3; i++) container(`LC-SZ-${String(i).padStart(2, '0')}`, 'CAGE')
  ;['CT-SZ-0101', 'CT-SZ-0102', 'CT-SZ-0103'].forEach((no, i) =>
    container(no, 'CARTON', {
      source: 'EXTERNAL_LABEL',
      supplierCartonNo: `HL-PB-2611-${String(i + 1).padStart(3, '0')}`,
    }),
  )

  let second = ''
  // 11 月 3 日：两张采购到货，收完并上架，作为后面出库的库存
  story(function* () {
    yield at(2, 17)
    const first = inbound(
      at(2, 17),
      [
        ['QS-CHG65', 3600],
        ['QS-CBL2M', 3000],
        ['QS-STD01', 600],
      ],
      {
        upstreamNo: 'ERP-SHTZ-261102-01',
        supply: supply('XL', 'PO-2610-0187', 'SHTZ-261102-01', 1, {
          deliveryNoteNo: 'XL-SD-20261103',
          vehicleNo: '粤S·D2716',
          driverName: '梁师傅',
          driverPhone: '138****2716',
        }),
        expectedCartons: 90,
        expectedPallets: 5,
        etaAt: at(3, 9),
      },
    )
    yield at(3, 9, 40)
    const firstReceipt = receive(
      first,
      [
        { containerNo: 'TP-SZ-001', lines: [{ skuCode: 'QS-CHG65', goodQty: 1800, defectQty: 0 }] },
        { containerNo: 'TP-SZ-002', lines: [{ skuCode: 'QS-CHG65', goodQty: 1500, defectQty: 0 }] },
        { containerNo: 'TP-SZ-003', lines: [{ skuCode: 'QS-CBL2M', goodQty: 1900, defectQty: 0 }] },
        {
          bulkPiece: true,
          lines: [
            { skuCode: 'QS-CHG65', goodQty: 300, defectQty: 0 },
            { skuCode: 'QS-CBL2M', goodQty: 1100, defectQty: 0 },
            { skuCode: 'QS-STD01', goodQty: 600, defectQty: 0 },
          ],
        },
      ],
      at(3, 9, 40),
    )
    yield at(3, 11, 10)
    putaway(firstReceipt, { 'TP-SZ-001': 'K-01-01', 'TP-SZ-002': 'K-01-02', 'TP-SZ-003': 'K-02-01' }, at(3, 11, 10))
    yield at(3, 11, 40)
    splitBulk(firstReceipt, { 'QS-CHG65': 'A-01-01', 'QS-CBL2M': 'A-01-02', 'QS-STD01': 'A-01-03' }, at(3, 11, 40))
  })

  story(function* () {
    yield at(3, 10)
    second = inbound(
      at(3, 10),
      [
        ['QS-PB10K', 900],
        ['QS-HUB7', 500],
      ],
      {
        upstreamNo: 'ERP-SHTZ-261103-02',
        supply: supply('HL', 'PO-2610-0192', 'SHTZ-261103-02', 1, {
          deliveryNoteNo: 'HL20261104-7',
          vehicleNo: '粤L·88K21',
          driverName: '何师傅',
          driverPhone: '136****8821',
        }),
        expectedCartons: 28,
        expectedPallets: 2,
        etaAt: at(4, 10),
      },
    )
    yield at(4, 10, 20)
    const secondReceipt = receive(
      second,
      [
        { containerNo: 'TP-SZ-004', lines: [{ skuCode: 'QS-PB10K', goodQty: 900, defectQty: 0, batchNo: 'PB2610-A' }] },
        {
          bulkPiece: true,
          lines: [{ skuCode: 'QS-HUB7', goodQty: 496, defectQty: 0, rejectedQty: 4, rejectReason: 'DAMAGED' }],
        },
      ],
      at(4, 10, 20),
    )
    yield at(4, 11, 30)
    putaway(secondReceipt, { 'TP-SZ-004': 'BT-SZ-01' }, at(4, 11, 30))
    yield at(4, 11, 50)
    splitBulk(secondReceipt, { 'QS-HUB7': 'A-02-01' }, at(4, 11, 50))
  })

  // 11 月 5 日收的扩展坞还在收货暂存，超过一天没上架
  story(function* () {
    yield at(4, 16)
    const slow = inbound(at(4, 16), [['QS-HUB7', 400]], {
      upstreamNo: 'ERP-SHTZ-261104-01',
      supply: supply('XL', 'PO-2610-0201', 'SHTZ-261104-01', 1, {
        deliveryNoteNo: 'XL-SD-20261105',
        vehicleNo: '粤S·D2716',
      }),
      expectedCartons: 10,
      expectedPallets: 1,
      etaAt: at(5, 14),
      remark: '到货时整托存储区补货占用叉车，暂存等上架',
    })
    yield at(5, 15, 5)
    receive(
      slow,
      [{ containerNo: 'TP-SZ-005', lines: [{ skuCode: 'QS-HUB7', goodQty: 400, defectQty: 0 }] }],
      at(5, 15, 5),
    )
  })

  // 分批到货：同一采购订单第 2 批，只到了 600 件，还差 600 件
  story(function* () {
    yield at(5, 11)
    const partial = inbound(at(5, 11), [['QS-PB10K', 1200]], {
      upstreamNo: 'ERP-SHTZ-261105-03',
      supply: supply('HL', 'PO-2610-0192', 'SHTZ-261105-03', 2, {
        deliveryNoteNo: 'HL20261106-2',
        vehicleNo: '粤L·88K21',
        driverName: '何师傅',
        driverPhone: '136****8821',
      }),
      expectedCartons: 6,
      expectedPallets: 2,
      etaAt: at(6, 9),
      serviceRequests: ['COUNT_BY_PIECE'],
      remark: '供应商分两车送，下午一车补齐',
    })
    yield at(6, 10, 15)
    const partialReceipt = receive(
      partial,
      [
        {
          containerNo: 'CT-SZ-0101',
          lines: [{ skuCode: 'QS-PB10K', goodQty: 200, defectQty: 0, batchNo: 'PB2611-A' }],
        },
        {
          containerNo: 'CT-SZ-0102',
          lines: [{ skuCode: 'QS-PB10K', goodQty: 200, defectQty: 0, batchNo: 'PB2611-A' }],
        },
        {
          containerNo: 'CT-SZ-0103',
          lines: [{ skuCode: 'QS-PB10K', goodQty: 194, defectQty: 6, batchNo: 'PB2611-A' }],
        },
      ],
      at(6, 10, 15),
    )
    yield at(6, 11, 5)
    putaway(partialReceipt, { 'CT-SZ-0101': 'BT-SZ-02' }, at(6, 11, 5))
  })

  // 今天收完，整托都在收货暂存等上架
  story(function* () {
    yield at(5, 15)
    const staged = inbound(
      at(5, 15),
      [
        ['QS-STD01', 1200],
        ['QS-CBL2M', 1600],
      ],
      {
        upstreamNo: 'ERP-SHTZ-261105-05',
        supply: supply('JX', 'PO-2611-0012', 'SHTZ-261105-05', 1, {
          deliveryNoteNo: 'JX-1106-18',
          vehicleNo: '粤E·5F309',
          driverName: '罗师傅',
          driverPhone: '135****5309',
        }),
        expectedCartons: 46,
        expectedPallets: 3,
        etaAt: at(6, 14),
        serviceRequests: ['PALLETIZE'],
      },
    )
    yield at(6, 15, 30)
    receive(
      staged,
      [
        { containerNo: 'TP-SZ-006', lines: [{ skuCode: 'QS-STD01', goodQty: 1200, defectQty: 0 }] },
        { containerNo: 'TP-SZ-007', lines: [{ skuCode: 'QS-CBL2M', goodQty: 1592, defectQty: 8 }] },
      ],
      at(6, 15, 30),
    )
  })

  story(function* () {
    yield at(6, 10)
    inbound(
      at(6, 10),
      [
        ['QS-CHG65', 2400],
        ['QS-HUB7', 600],
        ['QS-STD01', 800],
      ],
      {
        upstreamNo: 'ERP-SHTZ-261106-01',
        supply: supply('XL', 'PO-2611-0020', 'SHTZ-261106-01', 1, {
          deliveryNoteNo: 'XL-SD-20261107',
          vehicleNo: '粤S·D2716',
        }),
        expectedCartons: 88,
        expectedPallets: 5,
        etaAt: at(7, 9),
      },
    )
  })

  story(function* () {
    yield at(5, 17)
    inbound(at(5, 17), [['QS-CBL2M', 800]], {
      upstreamNo: 'ERP-SHTZ-261105-06',
      arrivalMethod: 'EXPRESS',
      trackingNos: 'SF1408826611903\nSF1408826611912',
      supply: supply('XL', 'PO-2610-0201', 'SHTZ-261105-06', 2),
      expectedCartons: 8,
      etaAt: at(6, 12),
      remark: '补货急单，走快递',
    })
  })

  story(function* () {
    yield at(6, 16)
    inbound(
      at(6, 16),
      [
        ['QS-STD01', 120],
        ['QS-CHG65', 240],
      ],
      {
        bizType: 'TRANSFER',
        messageSource: 'ERP',
        upstreamNo: 'ERP-DB-261106-02',
        arrivalMethod: 'LTL',
        expectedCartons: 9,
        expectedPallets: 1,
        etaAt: at(8, 10),
        remark: '东莞电商仓调回，备年末代理商订单',
      },
    )
  })

  // ---------- 出库 ----------
  const run = (command: OutboundCommand, when: string, operator = PICKER) => {
    const result = applyOutboundAction(s, command, operator, when)
    if (!result.ok)
      throw new Error(`domestic seed ${command.type}: ${result.errorKey} ${JSON.stringify(result.params)}`)
    s = { ...s, ...result.patch }
    log({
      ...outboundAuditRef(s, command, result.no),
      action: 'OUTBOUND_ACTION',
      actionName: command.type,
      module: 'OUTBOUND',
      result: 'SUCCESS',
      operator,
      createdAt: when,
    })
    return result.no!
  }
  const outbound = (
    type: OutboundType,
    when: string,
    upstreamNo: string,
    lines: [skuCode: string, qty: number][],
    to: {
      recipient: string
      address: string
      phone?: string
      channelCode?: string
      originalInboundNo?: string
      remark?: string
    },
    business: OutboundBusinessInfo,
  ) =>
    run(
      {
        type: 'CREATE',
        input: {
          type,
          warehouseCode: SZ,
          customerId: OWNER,
          source: 'OMS',
          upstreamNo,
          messageId: `MSG-${upstreamNo}`,
          version: 0,
          items: lines.map(([skuCode, qty]) => ({ skuCode, qty })),
          business: { countryCode: 'CN', ...business },
          ...to,
        },
      },
      when,
      'oms-mock',
    )
  const later = (when: string, minutes: number) => new Date(Date.parse(when) + minutes * 60_000).toISOString()
  function* pick(taskNo: string, when: string, lineLimit = Infinity): Story {
    const task = s.outboundPickTasks.find((t) => t.no === taskNo)!
    for (const [i, line] of task.lines.slice(0, lineLimit).entries()) {
      const at = later(when, i * 4)
      yield at
      run(
        {
          type: 'PICK',
          no: taskNo,
          lineId: line.id,
          location: line.locationCode,
          sku: line.skuCode,
          batch: line.batchNo,
          serialNos: [],
          qty: line.plannedQty,
          confirmationId: `SZ-${taskNo}-${i}`,
        },
        at,
      )
    }
  }
  function* pickAndFinish(orderNo: string, from: string, done: string): Story {
    yield from
    const taskNo = run({ type: 'ALLOCATE', no: orderNo }, from, 'Lily Chen')
    yield* pick(taskNo, later(from, 2))
    yield done
    run({ type: 'FINISH_PICK', no: taskNo }, done)
  }
  /** 把已拣未复核的货平均装进给定的箱、托；非 FBA 的装箱容器在这里建档 */
  function* pack(
    orderNo: string,
    containerType: 'PACKAGE' | 'BOX' | 'PALLET',
    containerNos: string[],
    when: string,
    extra: { parentContainerNo?: string; weightKg?: number } = {},
  ): Story {
    const isFba = s.outboundOrders.find((o) => o.no === orderNo)!.type === 'FBA'
    for (const [index, containerNo] of containerNos.entries()) {
      const at = later(when, index * 6)
      yield at
      const rest = containerNos.length - index
      const lines = orderAssignments(s, orderNo)
        .map((a) => {
          const used = s.outboundVerifications
            .filter((v) => !v.deleted)
            .flatMap((v) => v.lines)
            .filter((l) => l.assignmentId === a.id)
            .reduce((n, l) => n + l.effectiveQty, 0)
          return { assignmentId: a.id, qty: Math.ceil((a.activeQty - used) / rest), serialNos: [] as string[] }
        })
        .filter((l) => l.qty > 0)
      run({ type: 'VERIFY', no: orderNo, method: 'PACK', containerType, containerNo, lines, ...extra }, at, CHECKER)
      if (!isFba)
        container(containerNo, containerType === 'PALLET' ? 'PALLET' : containerType === 'BOX' ? 'CARTON' : 'PACKAGE', {
          source: 'OUTBOUND_PACK',
          status: 'OUTBOUND',
          createdAt: at,
          createdBy: CHECKER,
          updatedAt: at,
          updatedBy: CHECKER,
          lastScannedAt: at,
          lastScannedBy: CHECKER,
        })
    }
  }
  const ship = (
    orderNo: string,
    when: string,
    method: 'CARRIER' | 'DRIVER' | 'PICKUP',
    party: string,
    credential: string,
  ) => {
    const containerQty = s.outboundVerifications.filter((v) => v.orderNo === orderNo && !v.deleted).length
    run(
      { type: 'SHIP', no: orderNo, handover: { method, party, credential, containerQty, at: when } },
      when,
      'Lily Chen',
    )
    const used = new Set(s.outboundVerifications.filter((v) => v.orderNo === orderNo).map((v) => v.containerNo))
    s = {
      ...s,
      containers: s.containers.map((c) =>
        c.warehouseCode === SZ && used.has(c.containerNo) ? { ...c, status: 'SHIPPED' as const, updatedAt: when } : c,
      ),
    }
  }

  // 代理商批发：送货上门，已签收
  story(function* () {
    yield at(4, 14)
    const delivered = outbound(
      'WHOLESALE',
      at(4, 14),
      'ERP-XS-261104-011',
      [
        ['QS-CHG65', 200],
        ['QS-CBL2M', 300],
      ],
      {
        recipient: '广州越达数码',
        address: '广东省广州市天河区演示数码城 B 座 1203',
        phone: '+86 20 5550 0133',
        channelCode: 'CH-SZ-TRUCK',
      },
      {
        city: '广州市',
        deliveryMode: 'DELIVERY',
        trade: {
          buyerCode: 'KH-0112',
          buyerName: '广州越达数码',
          salesNo: 'XS-2611-0043',
          shipmentSeq: 1,
          shipmentTotal: 1,
          vehicleNo: '粤B·QS016',
          appointmentAt: at(5, 15),
          receiptSignedAt: at(5, 15, 40),
        },
      },
    )
    yield* pickAndFinish(delivered, at(5, 9), at(5, 9, 50))
    yield* pack(delivered, 'BOX', [`${delivered}-B1`, `${delivered}-B2`, `${delivered}-B3`], at(5, 10, 10))
    yield at(5, 11, 30)
    ship(delivered, at(5, 11, 30), 'DRIVER', '强盛车队 陈师傅', '粤B·QS016')
  })

  // 代理商批发：整托自提，分两批，本批已拣到出库暂存等复核，明早来提
  story(function* () {
    yield at(6, 9, 10)
    const pickup = outbound(
      'WHOLESALE',
      at(6, 9, 10),
      'ERP-XS-261106-003',
      [
        ['QS-CHG65', 1500],
        ['QS-STD01', 240],
      ],
      {
        recipient: '深圳汇通达贸易',
        address: '深圳仓自提',
        phone: '+86 755 5550 0177',
        channelCode: 'CH-SZ-PICKUP',
        remark: '客户自带 7.6 米车，明早 10 点到月台',
      },
      {
        city: '深圳市',
        deliveryMode: 'PICKUP',
        trade: {
          buyerCode: 'KH-0036',
          buyerName: '深圳汇通达贸易',
          salesNo: 'XS-2611-0051',
          shipmentSeq: 1,
          shipmentTotal: 2,
          pickupPerson: '郑先生',
          pickupPhone: '137****0177',
          vehicleNo: '粤B·7C620',
          appointmentAt: at(7, 10),
        },
      },
    )
    yield* pickAndFinish(pickup, at(6, 14), at(6, 15, 5))
  })

  // 头程备货：往美西仓调拨，已装托待装柜
  story(function* () {
    yield at(5, 16)
    const headHaul = outbound(
      'TRANSFER',
      at(5, 16),
      'ERP-DB-261105-008',
      [
        ['QS-CHG65', 800],
        ['QS-CBL2M', 1200],
        ['QS-PB10K', 300],
      ],
      {
        recipient: '美西仓（调入）',
        address: '2100 E Demo Logistics Blvd, Los Angeles, CA 90021',
        channelCode: 'CH-SZ-TRUCK',
        remark: '月底前到美西仓，备黑五后补货',
      },
      {
        deliveryMode: 'DELIVERY',
        countryCode: 'US',
        city: 'Los Angeles',
        expectedArrivalAt: '2026-11-28T16:00:00.000Z',
        headHaul: {
          destination: 'US-LA-01',
          containerSize: '40HQ',
          containerNo: 'TGHU6821457',
          loadingAt: at(7, 14),
        },
      },
    )
    yield* pickAndFinish(headHaul, at(6, 9, 30), at(6, 11))
    yield* pack(headHaul, 'PALLET', [`${headHaul}-P1`, `${headHaul}-P2`, `${headHaul}-P3`], at(6, 13, 30))
  })

  // FBA 直发：两箱码在一个父托上，还有一箱没复核完
  story(function* () {
    yield at(6, 8, 40)
    const fba = outbound(
      'FBA',
      at(6, 8, 40),
      'ERP-FBA-261106-001',
      [
        ['QS-STD01', 240],
        ['QS-HUB7', 120],
      ],
      { recipient: 'Amazon FBA ONT8', address: '24300 Demo Ave, Moreno Valley, CA 92551', channelCode: 'CH-SZ-TRUCK' },
      {
        platform: 'AMAZON',
        storeName: 'QS-Tech US',
        countryCode: 'US',
        city: 'Moreno Valley',
        postalCode: '92551',
        platformShipmentNo: 'FBA18QSZ0611',
        deliveryMode: 'DELIVERY',
        expectedArrivalAt: '2026-12-02T16:00:00.000Z',
        serviceRequests: ['RELABEL'],
        headHaul: { destination: 'ONT8', containerSize: '20GP', loadingAt: at(8, 15) },
      },
    )
    yield* pickAndFinish(fba, at(6, 15, 20), at(6, 16, 5))
    ;[1, 2, 3].forEach((n) => container(`FBA-SZ-0${n}`, 'CARTON', { source: 'OUTBOUND_PACK' }))
    yield* packFba(fba, ['FBA-SZ-01', 'FBA-SZ-02'], 'TP-SZ-009', at(6, 16, 30))
  })

  // 批发：正在拣，订单跨整托存储位和拣货位
  story(function* () {
    yield at(6, 11, 20)
    const picking = outbound(
      'WHOLESALE',
      at(6, 11, 20),
      'ERP-XS-261106-007',
      [
        ['QS-CBL2M', 700],
        ['QS-HUB7', 60],
      ],
      {
        recipient: '佛山悦声电器',
        address: '广东省佛山市南海区演示工业园 8 栋',
        phone: '+86 757 5550 0121',
        channelCode: 'CH-SZ-TRUCK',
      },
      {
        city: '佛山市',
        deliveryMode: 'DELIVERY',
        trade: {
          buyerCode: 'KH-0089',
          buyerName: '佛山悦声电器',
          salesNo: 'XS-2611-0055',
          shipmentSeq: 2,
          shipmentTotal: 3,
          vehicleNo: '粤B·QS021',
          appointmentAt: at(7, 16),
        },
      },
    )
    yield at(6, 16, 40)
    yield* pick(run({ type: 'ALLOCATE', no: picking }, at(6, 16, 40), 'Lily Chen'), at(6, 16, 55), 1)
  })

  // 待处理：客户临时改到下周提
  story(function* () {
    yield at(6, 15, 45)
    outbound(
      'WHOLESALE',
      at(6, 15, 45),
      'ERP-XS-261106-012',
      [
        ['QS-CHG65', 300],
        ['QS-PB10K', 200],
        ['QS-HUB7', 100],
      ],
      {
        recipient: '深圳汇通达贸易',
        address: '深圳仓自提',
        phone: '+86 755 5550 0177',
        channelCode: 'CH-SZ-PICKUP',
        remark: '客户改到周二提货，提前一天备货',
      },
      {
        city: '深圳市',
        deliveryMode: 'PICKUP',
        trade: {
          buyerCode: 'KH-0036',
          buyerName: '深圳汇通达贸易',
          salesNo: 'XS-2611-0051',
          shipmentSeq: 2,
          shipmentTotal: 2,
          pickupPerson: '郑先生',
          pickupPhone: '137****0177',
          appointmentAt: at(10, 10),
        },
      },
    )
  })

  story(function* () {
    yield at(6, 16, 10)
    outbound(
      'PURCHASE_RETURN',
      at(6, 16, 10),
      'ERP-CT-261106-001',
      [['QS-HUB7', 30]],
      {
        recipient: '惠州恒力电源',
        address: '广东省惠州市仲恺区演示产业园 3 栋',
        phone: '+86 752 5550 0166',
        channelCode: 'CH-SZ-PICKUP',
        originalInboundNo: second,
        remark: '接口松动，整箱退供应商换货',
      },
      {
        city: '惠州市',
        deliveryMode: 'PICKUP',
        trade: {
          buyerCode: 'S-1023',
          buyerName: '惠州恒力电源',
          salesNo: 'CT-2611-0004',
          pickupPerson: '何师傅',
          pickupPhone: '136****8821',
          vehicleNo: '粤L·88K21',
          appointmentAt: at(7, 11),
        },
      },
    )
  })

  // 独立站直发：小单，一张已发、两张组波待拣、其余待处理
  const shoppers: [string, string, string, string, string, [string, number][]][] = [
    [
      'Emma Carter',
      '418 Maple Demo St, Austin, TX',
      'US',
      'Austin',
      '78701',
      [
        ['QS-CHG65', 1],
        ['QS-CBL2M', 2],
      ],
    ],
    ['Lukas Braun', 'Musterweg 14, München', 'DE', 'München', '80331', [['QS-PB10K', 1]]],
    ['Chloe Martin', '9 Demo Lane, Leeds', 'GB', 'Leeds', 'LS1 4AP', [['QS-STD01', 1]]],
    ['Noah Wilson', '77 Sample Rd, Toronto, ON', 'CA', 'Toronto', 'M5V 2T6', [['QS-STD01', 1]]],
    [
      'Mia Tanaka',
      '2-3-1 Demo, Shibuya, Tokyo',
      'JP',
      'Tokyo',
      '150-0002',
      [
        ['QS-HUB7', 1],
        ['QS-CBL2M', 1],
        ['QS-CHG65', 1],
      ],
    ],
    ['Oliver Smith', '52 Test Street, Sydney NSW', 'AU', 'Sydney', '2000', [['QS-CHG65', 2]]],
  ]
  const direct: string[] = []
  shoppers.forEach(([recipient, address, countryCode, city, postalCode, lines], i) =>
    story(function* () {
      const created = at(6, 9 + i, 5)
      yield created
      direct[i] = outbound(
        'B2C',
        created,
        `WEB-261106-${String(i + 1).padStart(4, '0')}`,
        lines,
        { recipient, address, channelCode: i % 3 === 2 ? 'CH-DHL-EXP' : 'CH-SF-INTL' },
        { platform: 'OWN_SITE', storeName: 'qs-tech 独立站', countryCode, city, postalCode, deliveryMode: 'CARRIER' },
      )
      if (i === 0) {
        yield* pickAndFinish(direct[0], at(6, 10, 30), at(6, 10, 45))
        yield* pack(direct[0], 'PACKAGE', [`${direct[0]}-01`], at(6, 11), { weightKg: 0.36 })
        yield at(6, 17)
        ship(direct[0], at(6, 17), 'CARRIER', '顺丰 李师傅', 'SF-PU-1106')
      }
      if (i === 1) {
        yield* pickAndFinish(direct[1], at(6, 11, 10), at(6, 11, 20))
        yield* pack(direct[1], 'PACKAGE', [`${direct[1]}-01`], at(6, 11, 40), { weightKg: 0.31 })
      }
    }),
  )
  story(function* () {
    yield at(6, 14, 20)
    run({ type: 'WAVE', orderNos: [direct[2], direct[3]] }, at(6, 14, 20), 'Lily Chen')
  })

  // ---------- 退货 ----------
  story(function* () {
    yield at(6, 9)
    const returned: ReturnOrder = recomputeReturnOrder({
      returnNo: nextDocNo(
        'RT',
        s.returnOrders.map((o) => o.returnNo),
        at(6, 9),
      ),
      warehouseCode: SZ,
      customerId: OWNER,
      sourceType: 'CUSTOMER',
      upstreamNo: 'ERP-TH-261106-001',
      creationMethod: 'FORECAST',
      buyerName: '广州越达数码',
      originalSalesNo: 'XS-2610-0388',
      returnReason: '代理商滞销退回',
      trackingNo: 'SF1408826700451',
      status: 'PENDING_RECEIVE',
      items: [
        ['QS-STD01', 40],
        ['QS-CHG65', 24],
      ].map(([skuCode, plannedQty], i) => ({
        lineNo: i + 1,
        skuCode: skuCode as string,
        plannedQty: plannedQty as number,
        receivedQty: 0,
        goodQty: 0,
        defectQty: 0,
        rejectedQty: 0,
        putawayQty: 0,
        status: 'PENDING_RECEIVE' as const,
      })),
      createdAt: at(6, 9),
      updatedAt: at(6, 9),
    })
    s = {
      ...s,
      returnOrders: [...s.returnOrders, returned],
      returnMessages: [
        ...s.returnMessages,
        {
          id: `RMSG-SEED-SZ-1`,
          at: at(6, 9),
          action: 'CREATE',
          status: 'ACCEPTED',
          warehouseCode: SZ,
          customerId: OWNER,
          upstreamNo: returned.upstreamNo,
          returnNo: returned.returnNo,
        },
      ],
    }
    yield at(6, 16)
    const returnReceipt = must(
      applyReturnReceipt(
        s,
        {
          returnNo: returned.returnNo,
          operator: RECEIVER,
          containers: [
            {
              containerNo: 'LC-SZ-01',
              lines: [
                { returnLineNo: 1, skuCode: 'QS-STD01', goodQty: 36, defectQty: 4 },
                { returnLineNo: 2, skuCode: 'QS-CHG65', goodQty: 10, defectQty: 0 },
              ],
            },
          ],
        },
        at(6, 16),
      ),
      'return receive',
    )
    s = { ...s, ...returnReceipt.patch }
  })

  // ---------- 库内 ----------
  story(function* () {
    yield at(6, 17, 10)
    const face = s.inventory.find(
      (r) => r.warehouseCode === SZ && r.locationCode === 'A-02-01' && r.skuCode === 'QS-HUB7' && r.onHandQty > 0,
    )!
    const move = {
      type: 'SUBMIT_MOVE' as const,
      requestId: 'SEED-MV-SZ-1',
      warehouseCode: SZ,
      lines: [{ inventoryId: face.id, targetLocation: 'B-01-01', qty: 80, serialNos: [] }],
    }
    const moved = applyInventoryAction(s, move, PUTTER, at(6, 17, 10), 'PDA')
    if (!moved.ok) throw new Error(`domestic seed move: ${moved.errorKey}`)
    s = { ...s, ...moved.patch }
    log({
      ...inventoryAuditRef(move, moved.no),
      action: 'INVENTORY_ACTION',
      operator: PUTTER,
      createdAt: at(6, 17, 10),
    })
  })

  playStories()

  return {
    ...s,
    inbounds: [...s.inbounds].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    inboundResults: [
      ...s.inbounds
        .filter((o) => o.warehouseCode === SZ && o.status === 'COMPLETED')
        .map((o) => ({
          inboundNo: o.inboundNo,
          upstreamNo: o.upstreamNo,
          status: 'SENT' as const,
          attempts: 1,
          items: o.items.map(({ skuCode, receivedQty, rejectedQty, putawayQty }) => ({
            skuCode,
            receivedQty,
            rejectedQty,
            putawayQty,
          })),
          at: o.completedAt ?? o.updatedAt,
        })),
      ...s.inboundResults,
    ],
  }

  /** 散件一张上架单里有多种商品，按商品分别落到各自拣货位 */
  function splitBulk(receiptNo: string, bySku: Record<string, string>, when: string) {
    const order = s.putawayOrders.find((p) => p.receiptNo === receiptNo && !p.containerNo && p.qualityType === 'GOOD')!
    const placements = order.planLines.map((l) => ({
      planLineNo: l.lineNo,
      locationCode: bySku[l.skuCode],
      qty: l.planQty,
    }))
    s = {
      ...s,
      ...must(
        applyConfirmPutawayEntry(s, { putawayNo: order.putawayNo, placements, operator: PUTTER }, when),
        'putaway bulk',
      ).patch,
    }
  }

  /** FBA 前两箱各装一半支架并码上父托，扩展坞留着没复核 */
  function* packFba(orderNo: string, boxes: string[], pallet: string, when: string): Story {
    const stand = orderAssignments(s, orderNo).find((a) => a.line.skuCode === 'QS-STD01')!
    for (const [i, containerNo] of boxes.entries()) {
      const at = later(when, i * 8)
      yield at
      run(
        {
          type: 'VERIFY',
          no: orderNo,
          method: 'PACK',
          containerType: 'BOX',
          containerNo,
          parentContainerNo: pallet,
          lines: [{ assignmentId: stand.id, qty: Math.floor(stand.activeQty / boxes.length), serialNos: [] }],
        },
        at,
        CHECKER,
      )
    }
  }
}

/** 深圳仓自营商品：仓内规格已维护；充电宝带电、按产品批号管理 */
function addMasters(seed: SeedData, rows = SKUS, offset = 0): SeedData {
  const ts = '2026-10-20T02:00:00.000Z'
  const masters = rows.map(([code, name, nameEn, spec, kg, l, w, h], i): SkuMaster => ({
    ownerCode: OWNER_CODE,
    customerId: OWNER,
    code,
    name,
    nameEn,
    spec,
    unit: 'EA',
    status: 'ENABLED',
    primaryBarcode: `69751100${String(offset + i + 1).padStart(5, '0')}`,
    upstreamSkuId: `ERP-${code}`,
    productForm: 'SMALL',
    isBattery: code === 'QS-PB10K',
    snEnabled: false,
    batchEnabled: code === 'QS-PB10K',
    expiryEnabled: false,
    grossWeightKg: kg,
    netWeightKg: Math.round(kg * 850) / 1000,
    lengthCm: l,
    widthCm: w,
    heightCm: h,
    createdAt: ts,
    createdBy: 'erp-mock',
    updatedAt: ts,
    updatedBy: 'system',
  }))
  return {
    ...seed,
    skuMasters: [...seed.skuMasters, ...masters],
    skus: [
      ...seed.skus,
      ...masters.map((m) => ({
        code: m.code,
        customerId: OWNER,
        name: m.name,
        barcode: m.primaryBarcode!,
        weightG: Math.round(m.grossWeightKg! * 1000),
        lengthCm: m.lengthCm!,
        widthCm: m.widthCm!,
        heightCm: m.heightCm!,
        declaredValue: { amount: DECLARED[m.code], currency: 'CNY' as const },
      })),
    ],
    skuBarcodes: [
      ...seed.skuBarcodes,
      ...masters.map((m) => ({
        id: `BC-${OWNER_CODE}-${m.code}-1`,
        ownerCode: OWNER_CODE,
        skuCode: m.code,
        barcode: m.primaryBarcode!,
        isPrimary: true,
        status: 'ENABLED' as const,
        createdAt: ts,
        updatedAt: ts,
      })),
    ],
    newSkuRecords: [
      ...seed.newSkuRecords,
      ...masters.map((m, i) => ({
        recordNo: `NS-20261020-${String(offset + i + 1).padStart(4, '0')}`,
        customerId: OWNER,
        skuCode: m.code,
        warehouseCode: SZ,
        lengthCm: m.lengthCm!,
        widthCm: m.widthCm!,
        heightCm: m.heightCm!,
        grossWeightKg: m.grossWeightKg!,
        photos: [],
        maintainedBy: RECEIVER,
        maintainedAt: ts,
        requestId: `seed-ns-sz-${offset + i + 1}`,
      })),
    ],
  }
}

/** 期初库存：每行给一个 WMS批次号，没有来源入库单，也不伪造收货流水；已补过的不重复补 */
export function addOpeningStock(seed: SeedData): SeedData {
  if (seed.skuMasters.some((m) => m.customerId === OWNER && m.code === OPENING_SKUS[0][0])) return seed
  const withMasters = addMasters(seed, OPENING_SKUS, SKUS.length)
  const countedAt = at(1, 18)
  const usedBatchNos = usedWmsBatchNos(seed)
  const rows = OPENING_STOCK.map(([skuCode, locationCode, qualityType, onHandQty], i) => {
    const wmsBatchNo = nextDocNo('WB', usedBatchNos, countedAt)
    usedBatchNos.push(wmsBatchNo)
    return {
      id: `INV-SZ-OPEN-${i + 1}`,
      warehouseCode: SZ,
      customerId: OWNER,
      skuCode,
      locationCode,
      qualityType,
      onHandQty,
      lockedQty: 0,
      allocatedQty: 0,
      wmsBatchNo,
      firstInboundAt: countedAt,
    }
  })
  return { ...withMasters, inventory: [...withMasters.inventory, ...rows] }
}
