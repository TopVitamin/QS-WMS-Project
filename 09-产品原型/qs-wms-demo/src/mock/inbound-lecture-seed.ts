import { recomputeInboundOrder } from '@/lib/inbound-derive'
import type {
  InboundException,
  InboundMessage,
  InboundOrder,
  InboundOrderLine,
  NewSkuRecord,
  PutawayOrder,
  ReceiptRecord,
} from '@/types/inbound'
import type { ContainerMaster, Sku, SkuBarcode, SkuMaster } from '@/types/wms'
import type { InboundDemoBundle } from './inbound-seed'

const WH = 'US-LA-01'
const OWNER = 'C10028'
const OWNER_CODE = 'ANKR'
const AUDIT_AT = '2026-11-01T08:00:00.000Z'

/**
 * 第7讲（入库全链路串讲）演示商品。
 * A001/A002 用批次效期，A006 用 SN，A004/A005/A007 分别覆盖大件、异形、带电形态。
 */
interface LectureProduct {
  code: string
  name: string
  nameEn: string
  spec: string
  barcode: string
  productForm: SkuMaster['productForm']
  isBattery?: boolean
  snEnabled?: boolean
  snFormat?: string
  batchEnabled?: boolean
  expiryEnabled?: boolean
  shelfLifeDays?: number
  inboundDays?: number
  nearExpiryDays?: number
  grossWeightKg: number
  lengthCm: number
  widthCm: number
  heightCm: number
  declaredValue: number
}

const PRODUCTS: LectureProduct[] = [
  {
    code: 'A001',
    name: '维他柠檬茶 500ml×15瓶',
    nameEn: 'Vita Lemon Tea 500ml x 15',
    spec: '500ml×15瓶/箱',
    barcode: '690000000101',
    productForm: 'SMALL',
    batchEnabled: true,
    expiryEnabled: true,
    shelfLifeDays: 365,
    inboundDays: 180,
    nearExpiryDays: 90,
    grossWeightKg: 7.9,
    lengthCm: 33,
    widthCm: 22,
    heightCm: 13,
    declaredValue: 18.9,
  },
  {
    code: 'A002',
    name: '气泡水 330ml×24罐',
    nameEn: 'Sparkling Water 330ml x 24',
    spec: '330ml×24罐/箱',
    barcode: '690000000102',
    productForm: 'SMALL',
    batchEnabled: true,
    expiryEnabled: true,
    shelfLifeDays: 540,
    inboundDays: 180,
    nearExpiryDays: 90,
    grossWeightKg: 8.6,
    lengthCm: 40,
    widthCm: 27,
    heightCm: 14,
    declaredValue: 16.5,
  },
  {
    code: 'A003',
    name: '蓝牙音箱 Mini',
    nameEn: 'Bluetooth Speaker Mini',
    spec: '黑色/单只装',
    barcode: '690000000103',
    productForm: 'SMALL',
    grossWeightKg: 0.62,
    lengthCm: 20,
    widthCm: 12,
    heightCm: 8,
    declaredValue: 39.9,
  },
  {
    code: 'A004',
    name: '折叠餐桌 120cm',
    nameEn: 'Folding Dining Table 120cm',
    spec: '原木色/整箱',
    barcode: '690000000104',
    productForm: 'LARGE',
    grossWeightKg: 18.5,
    lengthCm: 122,
    widthCm: 82,
    heightCm: 16,
    declaredValue: 129,
  },
  {
    code: 'A005',
    name: '异形落地灯',
    nameEn: 'Arc Floor Lamp',
    spec: '哑黑/单件',
    barcode: '690000000105',
    productForm: 'IRREGULAR',
    grossWeightKg: 3.4,
    lengthCm: 48,
    widthCm: 32,
    heightCm: 158,
    declaredValue: 89,
  },
  {
    code: 'A006',
    name: '智能手表 S2',
    nameEn: 'Smart Watch S2',
    spec: '46mm/一物一码',
    barcode: '690000000106',
    productForm: 'SMALL',
    snEnabled: true,
    snFormat: '^A6[0-9]{8}$',
    grossWeightKg: 0.09,
    lengthCm: 12,
    widthCm: 8,
    heightCm: 6,
    declaredValue: 159,
  },
  {
    code: 'A007',
    name: '充电宝 20000mAh',
    nameEn: 'Power Bank 20000mAh',
    spec: '白色/单只装',
    barcode: '690000000107',
    productForm: 'SMALL',
    isBattery: true,
    grossWeightKg: 0.46,
    lengthCm: 16,
    widthCm: 9,
    heightCm: 3,
    declaredValue: 45,
  },
  {
    code: 'A009',
    name: '洗衣凝珠 60颗',
    nameEn: 'Laundry Pods 60ct',
    spec: '60颗/盒',
    barcode: '690000000109',
    productForm: 'SMALL',
    batchEnabled: true,
    expiryEnabled: true,
    shelfLifeDays: 540,
    inboundDays: 40,
    nearExpiryDays: 40,
    grossWeightKg: 0.95,
    lengthCm: 23,
    widthCm: 15,
    heightCm: 11,
    declaredValue: 22.9,
  },
]

export function createLectureSkuMasters(): SkuMaster[] {
  return PRODUCTS.map((p) => ({
    ownerCode: OWNER_CODE,
    customerId: OWNER,
    code: p.code,
    name: p.name,
    nameEn: p.nameEn,
    spec: p.spec,
    unit: 'EA',
    status: 'ENABLED',
    primaryBarcode: p.barcode,
    upstreamSkuId: `OMS-${OWNER_CODE}-${p.code}`,
    productForm: p.productForm,
    isBattery: p.isBattery ?? false,
    snEnabled: p.snEnabled ?? false,
    snFormat: p.snFormat,
    batchEnabled: p.batchEnabled ?? false,
    expiryEnabled: p.expiryEnabled ?? false,
    shelfLifeDays: p.shelfLifeDays,
    inboundDays: p.inboundDays,
    nearExpiryDays: p.nearExpiryDays,
    expiredDays: p.expiryEnabled ? 0 : undefined,
    grossWeightKg: p.grossWeightKg,
    lengthCm: p.lengthCm,
    widthCm: p.widthCm,
    heightCm: p.heightCm,
    createdAt: AUDIT_AT,
    createdBy: 'oms-mock',
    updatedAt: AUDIT_AT,
    updatedBy: 'oms-mock',
  }))
}

/** 兼容仍在读旧 skus 表的页面：商品编码、条码、尺寸与主数据一致 */
export function createLectureSkus(): Sku[] {
  return PRODUCTS.map((p) => ({
    code: p.code,
    customerId: OWNER,
    name: p.name,
    barcode: p.barcode,
    weightG: Math.round(p.grossWeightKg * 1000),
    lengthCm: p.lengthCm,
    widthCm: p.widthCm,
    heightCm: p.heightCm,
    declaredValue: { amount: p.declaredValue, currency: 'USD' },
  }))
}

export function createLectureSkuBarcodes(): SkuBarcode[] {
  return PRODUCTS.map((p) => ({
    id: `BC-${OWNER_CODE}-${p.code}-1`,
    ownerCode: OWNER_CODE,
    skuCode: p.code,
    barcode: p.barcode,
    isPrimary: true,
    status: 'ENABLED',
    createdAt: AUDIT_AT,
    updatedAt: AUDIT_AT,
  }))
}

function line(partial: Omit<InboundOrderLine, 'status'>): InboundOrderLine {
  return { ...partial, status: 'PENDING_RECEIVE' }
}

function order(
  suffix: string,
  upstreamNo: string,
  items: InboundOrderLine[],
  extra: Partial<InboundOrder> = {},
): InboundOrder {
  const base: InboundOrder = {
    inboundNo: `IB-20261103-${suffix}`,
    customerId: OWNER,
    warehouseCode: WH,
    bizType: 'NORMAL',
    upstreamNo,
    arrivalMethod: 'CONTAINER',
    etaAt: '2026-11-04T08:00:00.000Z',
    receiptCloseFlag: 'NOT_CONFIRMED',
    status: 'PENDING_RECEIVE',
    items,
    createdAt: '2026-11-03T08:00:00.000Z',
    updatedAt: '2026-11-03T08:00:00.000Z',
    ...extra,
  }
  return recomputeInboundOrder(base)
}

function receipt(
  suffix: string,
  inboundNo: string,
  receivedAt: string,
  lines: ReceiptRecord['lines'],
  extra: Partial<ReceiptRecord> = {},
): ReceiptRecord {
  return {
    receiptNo: `RC-20261103-${suffix}`,
    inboundNo,
    warehouseCode: WH,
    customerId: OWNER,
    stagingLocationCode: 'STAGE-IN-01',
    operator: 'pda.user',
    receivedAt,
    lines,
    ...extra,
  }
}

const sns = (start: number, count: number) =>
  Array.from({ length: count }, (_, i) => `A6${String(start + i).padStart(8, '0')}`)

const planLine = (
  lineNo: number,
  receiptLineNo: number,
  skuCode: string,
  planQty: number,
  extra: Partial<PutawayOrder['planLines'][number]> = {},
): PutawayOrder['planLines'][number] => ({ lineNo, receiptLineNo, skuCode, planQty, ...extra })

const actualLine = (
  lineNo: number,
  planLineNo: number,
  locationCode: string,
  skuCode: string,
  qty: number,
  extra: Partial<PutawayOrder['actualLines'][number]> = {},
): PutawayOrder['actualLines'][number] => ({
  lineNo,
  planLineNo,
  locationCode,
  skuCode,
  qty,
  submitted: false,
  ...extra,
})

/**
 * 第7讲固定演示数据（US-LA-01 / ANKR）：
 * - 7001 分批收货中：预报 500，已收 300；100 已上架、200 待上架，剩 200 未到；
 * - 7002 一次收货按容器×品质拆两张上架单（良品 180 / 次品 20）；
 * - 7003 上架中：已保存 80 件落位，未提交不动库存；
 * - 7005 调拨短收 + SN；7006 一个容器两种商品；7008 整单待收可现场从头演示；
 * - 其余为不同商品的已完成入库，给同品集中、大件、异形、批次效期提供库存锚点。
 */
export function createLectureInboundBundle(): InboundDemoBundle {
  const receiptRecords: ReceiptRecord[] = []
  const putawayOrders: PutawayOrder[] = []
  const inboundExceptions: InboundException[] = []

  // 7001：第7讲主线，上午收 300，下午还有 200 未到
  const o7001 = order(
    '7001',
    'OMS-PO-20261103-7001',
    [
      line({
        lineNo: 1,
        skuCode: 'A001',
        plannedQty: 500,
        receivedQty: 300,
        rejectedQty: 0,
        goodQty: 300,
        defectQty: 0,
        putawayQty: 100,
      }),
    ],
    {
      firstArrivalAt: '2026-11-03T09:00:00.000Z',
      updatedAt: '2026-11-03T10:30:00.000Z',
      containerNo: 'MSKU7001001',
      trackingNos: '1Z7001001\n1Z7001002',
      remark: '第7讲主线：预报 500，11/3 上午收 300（100 已上架、200 待上架），剩余 200 预计 11/4 到仓',
    },
  )
  receiptRecords.push(
    receipt('7001', o7001.inboundNo, '2026-11-03T09:30:00.000Z', [
      {
        lineNo: 1,
        skuCode: 'A001',
        containerNo: 'PLT-7001-A',
        receivedQty: 100,
        rejectedQty: 0,
        goodQty: 100,
        defectQty: 0,
        batchNo: 'LT00A1',
        productionDate: '2026-08-01',
        expiryDate: '2027-08-01',
      },
      {
        lineNo: 2,
        skuCode: 'A001',
        containerNo: 'PLT-7001-B',
        receivedQty: 200,
        rejectedQty: 0,
        goodQty: 200,
        defectQty: 0,
        batchNo: 'LT00A1',
        productionDate: '2026-08-01',
        expiryDate: '2027-08-01',
      },
    ]),
  )
  putawayOrders.push(
    {
      putawayNo: 'PA-20261103-7001',
      sourceType: 'INBOUND',
      sourceNo: o7001.inboundNo,
      warehouseCode: WH,
      customerId: OWNER,
      receiptNo: 'RC-20261103-7001',
      stagingLocationCode: 'STAGE-IN-01',
      containerNo: 'PLT-7001-A',
      qualityType: 'GOOD',
      status: 'COMPLETED',
      planLines: [
        planLine(1, 1, 'A001', 100, {
          batchNo: 'LT00A1',
          productionDate: '2026-08-01',
          expiryDate: '2027-08-01',
        }),
      ],
      actualLines: [actualLine(1, 1, 'P-B-07', 'A001', 100, { submitted: true })],
      createdAt: '2026-11-03T09:40:00.000Z',
      submittedAt: '2026-11-03T10:30:00.000Z',
      submittedBy: 'pda.user',
    },
    {
      putawayNo: 'PA-20261103-7002',
      sourceType: 'INBOUND',
      sourceNo: o7001.inboundNo,
      warehouseCode: WH,
      customerId: OWNER,
      receiptNo: 'RC-20261103-7001',
      stagingLocationCode: 'STAGE-IN-01',
      containerNo: 'PLT-7001-B',
      qualityType: 'GOOD',
      status: 'PENDING',
      planLines: [
        planLine(1, 2, 'A001', 200, {
          batchNo: 'LT00A1',
          productionDate: '2026-08-01',
          expiryDate: '2027-08-01',
        }),
      ],
      actualLines: [],
      createdAt: '2026-11-03T09:40:00.000Z',
    },
  )

  // 7002：一次收货两托，良品/次品各成一张上架单
  const o7002 = order(
    '7002',
    'OMS-PO-20261103-7002',
    [
      line({
        lineNo: 1,
        skuCode: 'A002',
        plannedQty: 200,
        receivedQty: 200,
        rejectedQty: 0,
        goodQty: 180,
        defectQty: 20,
        putawayQty: 0,
      }),
    ],
    {
      arrivalMethod: 'LTL',
      containerNo: undefined,
      trackingNos: 'SF7002001',
      firstArrivalAt: '2026-11-03T13:30:00.000Z',
      receiptCloseFlag: 'CONFIRMED',
      receiptClosedBy: 'admin',
      receiptClosedAt: '2026-11-03T15:00:00.000Z',
      updatedAt: '2026-11-03T15:00:00.000Z',
      remark: '第7讲 1:N 拆单：良品 180（PLT-7002-A）和次品 20（PLT-7002-B）拆成两张上架单',
    },
  )
  receiptRecords.push(
    receipt('7002', o7002.inboundNo, '2026-11-03T13:30:00.000Z', [
      {
        lineNo: 1,
        skuCode: 'A002',
        containerNo: 'PLT-7002-A',
        receivedQty: 180,
        rejectedQty: 0,
        goodQty: 180,
        defectQty: 0,
        batchNo: 'LT00A2',
        productionDate: '2026-09-01',
        expiryDate: '2027-09-01',
      },
      {
        lineNo: 2,
        skuCode: 'A002',
        containerNo: 'PLT-7002-B',
        receivedQty: 20,
        rejectedQty: 0,
        goodQty: 0,
        defectQty: 20,
        batchNo: 'LT00A2',
        productionDate: '2026-09-01',
        expiryDate: '2027-09-01',
      },
    ]),
  )
  putawayOrders.push(
    {
      putawayNo: 'PA-20261103-7003',
      sourceType: 'INBOUND',
      sourceNo: o7002.inboundNo,
      warehouseCode: WH,
      customerId: OWNER,
      receiptNo: 'RC-20261103-7002',
      stagingLocationCode: 'STAGE-IN-01',
      containerNo: 'PLT-7002-A',
      qualityType: 'GOOD',
      status: 'PENDING',
      planLines: [
        planLine(1, 1, 'A002', 180, {
          batchNo: 'LT00A2',
          productionDate: '2026-09-01',
          expiryDate: '2027-09-01',
        }),
      ],
      actualLines: [],
      createdAt: '2026-11-03T15:00:00.000Z',
    },
    {
      putawayNo: 'PA-20261103-7004',
      sourceType: 'INBOUND',
      sourceNo: o7002.inboundNo,
      warehouseCode: WH,
      customerId: OWNER,
      receiptNo: 'RC-20261103-7002',
      stagingLocationCode: 'STAGE-IN-01',
      containerNo: 'PLT-7002-B',
      qualityType: 'DEFECTIVE',
      status: 'PENDING',
      planLines: [
        planLine(1, 2, 'A002', 20, {
          batchNo: 'LT00A2',
          productionDate: '2026-09-01',
          expiryDate: '2027-09-01',
        }),
      ],
      actualLines: [],
      createdAt: '2026-11-03T15:00:00.000Z',
    },
  )

  // 7003：上架中，已保存 80 件落位，未提交
  const o7003 = order(
    '7003',
    'OMS-PO-20261103-7003',
    [
      line({
        lineNo: 1,
        skuCode: 'A003',
        plannedQty: 120,
        receivedQty: 120,
        rejectedQty: 0,
        goodQty: 120,
        defectQty: 0,
        putawayQty: 0,
      }),
    ],
    {
      arrivalMethod: 'EXPRESS',
      trackingNos: 'YT7003001',
      firstArrivalAt: '2026-11-03T11:00:00.000Z',
      receiptCloseFlag: 'CONFIRMED',
      receiptClosedBy: 'admin',
      receiptClosedAt: '2026-11-03T11:20:00.000Z',
      updatedAt: '2026-11-03T12:00:00.000Z',
      remark: '第7讲上架中：已保存 80 件到 P-B-08，未提交上架单，库存仍在收货暂存位',
    },
  )
  receiptRecords.push(
    receipt('7003', o7003.inboundNo, '2026-11-03T11:00:00.000Z', [
      {
        lineNo: 1,
        skuCode: 'A003',
        containerNo: 'PLT-7003',
        receivedQty: 120,
        rejectedQty: 0,
        goodQty: 120,
        defectQty: 0,
      },
    ]),
  )
  putawayOrders.push({
    putawayNo: 'PA-20261103-7005',
    sourceType: 'INBOUND',
    sourceNo: o7003.inboundNo,
    warehouseCode: WH,
    customerId: OWNER,
    receiptNo: 'RC-20261103-7003',
    stagingLocationCode: 'STAGE-IN-01',
    containerNo: 'PLT-7003',
    qualityType: 'GOOD',
    status: 'PUTAWAYING',
    planLines: [planLine(1, 1, 'A003', 120)],
    actualLines: [actualLine(1, 1, 'P-B-08', 'A003', 80)],
    createdAt: '2026-11-03T11:30:00.000Z',
  })

  // 7004：已完成的大件入库，作为 S-A-01 的同品锚点
  const o7004 = order(
    '7004',
    'OMS-PO-20261103-7004',
    [
      line({
        lineNo: 1,
        skuCode: 'A004',
        plannedQty: 60,
        receivedQty: 60,
        rejectedQty: 0,
        goodQty: 60,
        defectQty: 0,
        putawayQty: 60,
      }),
    ],
    {
      firstArrivalAt: '2026-11-03T08:00:00.000Z',
      receiptCloseFlag: 'CONFIRMED',
      receiptClosedBy: 'admin',
      receiptClosedAt: '2026-11-03T08:20:00.000Z',
      completedAt: '2026-11-03T08:30:00.000Z',
      updatedAt: '2026-11-03T08:30:00.000Z',
      remark: '第7讲大件：折叠餐桌全部上架到存储区 S-A-01',
    },
  )
  receiptRecords.push(
    receipt('7004', o7004.inboundNo, '2026-11-03T08:00:00.000Z', [
      {
        lineNo: 1,
        skuCode: 'A004',
        containerNo: 'PLT-7004',
        receivedQty: 60,
        rejectedQty: 0,
        goodQty: 60,
        defectQty: 0,
      },
    ]),
  )
  putawayOrders.push({
    putawayNo: 'PA-20261103-7006',
    sourceType: 'INBOUND',
    sourceNo: o7004.inboundNo,
    warehouseCode: WH,
    customerId: OWNER,
    receiptNo: 'RC-20261103-7004',
    stagingLocationCode: 'STAGE-IN-01',
    containerNo: 'PLT-7004',
    qualityType: 'GOOD',
    status: 'COMPLETED',
    planLines: [planLine(1, 1, 'A004', 60)],
    actualLines: [actualLine(1, 1, 'S-A-01', 'A004', 60, { submitted: true })],
    createdAt: '2026-11-03T08:10:00.000Z',
    submittedAt: '2026-11-03T08:30:00.000Z',
    submittedBy: 'pda.user',
  })

  // 7005：调拨入库，短收 5 件，SN 逐件采集
  const o7005 = order(
    '7005',
    'OMS-TO-20261103-7005',
    [
      line({
        lineNo: 1,
        skuCode: 'A006',
        plannedQty: 50,
        receivedQty: 45,
        rejectedQty: 0,
        goodQty: 45,
        defectQty: 0,
        putawayQty: 0,
      }),
    ],
    {
      bizType: 'TRANSFER',
      arrivalMethod: 'EXPRESS',
      trackingNos: 'JD7005001',
      firstArrivalAt: '2026-11-03T14:00:00.000Z',
      receiptCloseFlag: 'CONFIRMED',
      receiptClosedBy: 'admin',
      receiptClosedAt: '2026-11-03T14:30:00.000Z',
      updatedAt: '2026-11-03T14:30:00.000Z',
      remark: '第7讲调拨：来源仓发 50 只收到 45，确认短收完结；SN 商品逐件采集待上架',
    },
  )
  const watchSns = sns(20261101, 45)
  receiptRecords.push(
    receipt('7005', o7005.inboundNo, '2026-11-03T14:00:00.000Z', [
      {
        lineNo: 1,
        skuCode: 'A006',
        containerNo: 'PLT-7005',
        receivedQty: 45,
        rejectedQty: 0,
        goodQty: 45,
        defectQty: 0,
        goodSerialNos: watchSns,
      },
    ]),
  )
  putawayOrders.push({
    putawayNo: 'PA-20261103-7007',
    sourceType: 'INBOUND',
    sourceNo: o7005.inboundNo,
    warehouseCode: WH,
    customerId: OWNER,
    receiptNo: 'RC-20261103-7005',
    stagingLocationCode: 'STAGE-IN-01',
    containerNo: 'PLT-7005',
    qualityType: 'GOOD',
    status: 'PENDING',
    planLines: [planLine(1, 1, 'A006', 45)],
    actualLines: [],
    createdAt: '2026-11-03T14:10:00.000Z',
  })

  // 7006：一个容器两种商品，推荐两个不同库位
  const o7006 = order(
    '7006',
    'OMS-PO-20261103-7006',
    [
      line({
        lineNo: 1,
        skuCode: 'A004',
        plannedQty: 10,
        receivedQty: 10,
        rejectedQty: 0,
        goodQty: 10,
        defectQty: 0,
        putawayQty: 0,
      }),
      line({
        lineNo: 2,
        skuCode: 'A005',
        plannedQty: 10,
        receivedQty: 10,
        rejectedQty: 0,
        goodQty: 10,
        defectQty: 0,
        putawayQty: 0,
      }),
    ],
    {
      arrivalMethod: 'LTL',
      containerNo: undefined,
      trackingNos: 'SF7006001',
      firstArrivalAt: '2026-11-03T16:00:00.000Z',
      receiptCloseFlag: 'CONFIRMED',
      receiptClosedBy: 'admin',
      receiptClosedAt: '2026-11-03T16:20:00.000Z',
      updatedAt: '2026-11-03T16:20:00.000Z',
      remark: '第7讲混装容器：大件和异形商品同托收货，上架按规则分两个库位；带电商品留给待收货单现场演示',
    },
  )
  receiptRecords.push(
    receipt('7006', o7006.inboundNo, '2026-11-03T16:00:00.000Z', [
      {
        lineNo: 1,
        skuCode: 'A004',
        containerNo: 'CAGE-7006',
        receivedQty: 10,
        rejectedQty: 0,
        goodQty: 10,
        defectQty: 0,
      },
      {
        lineNo: 2,
        skuCode: 'A005',
        containerNo: 'CAGE-7006',
        receivedQty: 10,
        rejectedQty: 0,
        goodQty: 10,
        defectQty: 0,
      },
    ]),
  )
  putawayOrders.push({
    putawayNo: 'PA-20261103-7008',
    sourceType: 'INBOUND',
    sourceNo: o7006.inboundNo,
    warehouseCode: WH,
    customerId: OWNER,
    receiptNo: 'RC-20261103-7006',
    stagingLocationCode: 'STAGE-IN-01',
    containerNo: 'CAGE-7006',
    qualityType: 'GOOD',
    status: 'PENDING',
    planLines: [planLine(1, 1, 'A004', 10), planLine(2, 2, 'A005', 10)],
    actualLines: [],
    createdAt: '2026-11-03T16:10:00.000Z',
  })

  // 7007：全拒收后上游取消
  const o7007 = order(
    '7007',
    'OMS-PO-20261103-7007',
    [
      line({
        lineNo: 1,
        skuCode: 'A001',
        plannedQty: 100,
        receivedQty: 0,
        rejectedQty: 100,
        goodQty: 0,
        defectQty: 0,
        putawayQty: 0,
      }),
    ],
    {
      arrivalMethod: 'LTL',
      trackingNos: 'SF7007001',
      firstArrivalAt: '2026-11-03T17:00:00.000Z',
      status: 'CANCELLED',
      completedAt: '2026-11-03T17:30:00.000Z',
      updatedAt: '2026-11-03T17:30:00.000Z',
      remark: '第7讲拒收：外箱严重破损，整车拒收后上游取消受理',
    },
  )
  receiptRecords.push(
    receipt('7007', o7007.inboundNo, '2026-11-03T17:00:00.000Z', [
      {
        lineNo: 1,
        skuCode: 'A001',
        receivedQty: 0,
        rejectedQty: 100,
        goodQty: 0,
        defectQty: 0,
        rejectReason: 'DAMAGED',
      },
    ]),
  )
  inboundExceptions.push({
    exceptionNo: 'EX-20261103-7001',
    inboundNo: o7007.inboundNo,
    type: 'REJECT',
    skuCode: 'A001',
    qty: 100,
    reason: 'DAMAGED',
    receiptNo: 'RC-20261103-7007',
    createdAt: '2026-11-03T17:00:00.000Z',
  })

  // 7008：整单待收，留给现场从零开始演示收货
  const o7008 = order(
    '7008',
    'OMS-PO-20261103-7008',
    [
      line({
        lineNo: 1,
        skuCode: 'A001',
        plannedQty: 400,
        receivedQty: 0,
        rejectedQty: 0,
        goodQty: 0,
        defectQty: 0,
        putawayQty: 0,
      }),
      line({
        lineNo: 2,
        skuCode: 'A003',
        plannedQty: 120,
        receivedQty: 0,
        rejectedQty: 0,
        goodQty: 0,
        defectQty: 0,
        putawayQty: 0,
      }),
      line({
        lineNo: 3,
        skuCode: 'A006',
        plannedQty: 60,
        receivedQty: 0,
        rejectedQty: 0,
        goodQty: 0,
        defectQty: 0,
        putawayQty: 0,
      }),
      line({
        lineNo: 4,
        skuCode: 'A007',
        plannedQty: 40,
        receivedQty: 0,
        rejectedQty: 0,
        goodQty: 0,
        defectQty: 0,
        putawayQty: 0,
      }),
    ],
    {
      etaAt: '2026-11-04T09:00:00.000Z',
      containerNo: 'MSKU7008002',
      trackingNos: '1Z7008001',
      createdAt: '2026-11-02T18:00:00.000Z',
      updatedAt: '2026-11-02T18:00:00.000Z',
      remark: '第7讲现场收货演示：整单待收，含批次、SN、电池；可分容器、分批提交',
    },
  )

  // 以下为已完成单据，给上架规则提供同品/同形态库存锚点
  const completed = (
    suffix: string,
    skuCode: string,
    qty: number,
    locationCode: string,
    containerNo: string,
    extra: {
      items?: InboundOrderLine[]
      receiptLine?: Partial<ReceiptRecord['lines'][number]>
      planExtra?: Partial<PutawayOrder['planLines'][number]>
      serialNos?: string[]
      remark?: string
      at: string
    },
  ) => {
    const inbound = order(
      suffix,
      `OMS-PO-20261103-${suffix}`,
      extra.items ?? [
        line({
          lineNo: 1,
          skuCode,
          plannedQty: qty,
          receivedQty: qty,
          rejectedQty: 0,
          goodQty: qty,
          defectQty: 0,
          putawayQty: qty,
        }),
      ],
      {
        completedAt: extra.at,
        updatedAt: extra.at,
        firstArrivalAt: extra.at,
        receiptCloseFlag: 'CONFIRMED',
        receiptClosedBy: 'admin',
        receiptClosedAt: extra.at,
        remark: extra.remark,
      },
    )
    receiptRecords.push(
      receipt(suffix, inbound.inboundNo, extra.at, [
        {
          lineNo: 1,
          skuCode,
          containerNo,
          receivedQty: qty,
          rejectedQty: 0,
          goodQty: qty,
          defectQty: 0,
          ...extra.receiptLine,
        },
      ]),
    )
    putawayOrders.push({
      putawayNo: `PA-20261103-${suffix}`,
      sourceType: 'INBOUND',
      sourceNo: inbound.inboundNo,
      warehouseCode: WH,
      customerId: OWNER,
      receiptNo: `RC-20261103-${suffix}`,
      stagingLocationCode: 'STAGE-IN-01',
      containerNo,
      qualityType: 'GOOD',
      status: 'COMPLETED',
      planLines: [planLine(1, 1, skuCode, qty, extra.planExtra)],
      actualLines: [actualLine(1, 1, locationCode, skuCode, qty, { submitted: true, serialNos: extra.serialNos })],
      createdAt: extra.at,
      submittedAt: extra.at,
      submittedBy: 'pda.user',
    })
    return inbound
  }

  const o7009 = completed('7009', 'A005', 10, 'S-A-04', 'PLT-7009', {
    at: '2026-11-03T06:50:00.000Z',
    remark: '第7讲异形商品库存锚点：上次上架在 S-A-04',
  })
  const o7010 = completed('7010', 'A003', 20, 'P-B-08', 'PLT-7010', {
    at: '2026-11-03T07:10:00.000Z',
    remark: '第7讲同品锚点：蓝牙音箱已在 P-B-08 有库存',
  })
  const o7011 = completed('7011', 'A006', 30, 'P-B-09', 'PLT-7011', {
    at: '2026-11-03T07:30:00.000Z',
    serialNos: sns(20261201, 30),
    remark: '第7讲 SN 库存锚点：30 只智能手表在 P-B-09',
  })
  const o7012 = completed('7012', 'A002', 40, 'P-B-10', 'PLT-7012', {
    at: '2026-11-03T07:40:00.000Z',
    receiptLine: { batchNo: 'LT00A2', productionDate: '2026-09-01', expiryDate: '2027-09-01' },
    planExtra: { batchNo: 'LT00A2', productionDate: '2026-09-01', expiryDate: '2027-09-01' },
    remark: '第7讲批次锚点：同 SKU 同批次 40 件已在 P-B-10',
  })
  const o7013 = completed('7013', 'A009', 80, 'S-A-02', 'PLT-7013', {
    at: '2026-11-03T08:10:00.000Z',
    receiptLine: { batchNo: 'LT-EXP-1125', productionDate: '2026-06-01', expiryDate: '2026-12-15' },
    planExtra: { batchNo: 'LT-EXP-1125', productionDate: '2026-06-01', expiryDate: '2026-12-15' },
    remark: '第7讲效期样例：12/15 到期，库存页可看到临期标识',
  })

  const o7014 = completed('7014', 'A001', 60, 'P-B-06', 'PLT-7014', {
    at: '2026-11-03T08:20:00.000Z',
    receiptLine: { batchNo: 'LT00A1', productionDate: '2026-08-01', expiryDate: '2027-08-01' },
    planExtra: { batchNo: 'LT00A1', productionDate: '2026-08-01', expiryDate: '2027-08-01' },
    remark: '第7讲同批次拆放：LT00A1 另有 60 件在 P-B-06，换个库位不换批次',
  })

  return {
    inbounds: [o7001, o7002, o7003, o7004, o7005, o7006, o7007, o7008, o7009, o7010, o7011, o7012, o7013, o7014],
    receiptRecords,
    putawayOrders,
    inboundExceptions,
  }
}

/**
 * 第7讲商品已在美西仓完成首次量方：现场收货不会被「新品未维护」阻断。
 * A001/A002 的批次效期、A006 的 SN、A007 的带电属性仍按商品主数据采集。
 */
export function createLectureNewSkuRecords(): NewSkuRecord[] {
  return PRODUCTS.map((p, index) => ({
    recordNo: `NS-20261101-${String(7001 + index)}`,
    customerId: OWNER,
    skuCode: p.code,
    warehouseCode: WH,
    lengthCm: p.lengthCm,
    widthCm: p.widthCm,
    heightCm: p.heightCm,
    grossWeightKg: p.grossWeightKg,
    photos: [],
    remark: '第7讲演示商品，首次到仓实测',
    maintainedBy: 'pda.user',
    maintainedAt: '2026-11-01T09:00:00.000Z',
    requestId: `seed-ns-lecture-${p.code}`,
  }))
}

/** 第7讲单据的上游消息样例：详情页「上游消息」页签可看到建单、取消痕迹 */
export function createLectureInboundMessages(): InboundMessage[] {
  return [
    {
      id: 'IMSG-20261103-7001',
      upstreamNo: 'OMS-PO-20261103-7001',
      version: 1,
      action: 'CREATE',
      status: 'ACCEPTED',
      inboundNo: 'IB-20261103-7001',
      at: '2026-11-03T08:00:00.000Z',
    },
    {
      id: 'IMSG-20261103-7002',
      upstreamNo: 'OMS-PO-20261103-7002',
      version: 1,
      action: 'CREATE',
      status: 'ACCEPTED',
      inboundNo: 'IB-20261103-7002',
      at: '2026-11-03T12:00:00.000Z',
    },
    {
      id: 'IMSG-20261103-7007',
      upstreamNo: 'OMS-PO-20261103-7007',
      version: 2,
      action: 'CANCEL',
      status: 'ACCEPTED',
      inboundNo: 'IB-20261103-7007',
      at: '2026-11-03T17:30:00.000Z',
    },
    {
      id: 'IMSG-20261102-7008',
      upstreamNo: 'OMS-PO-20261103-7008',
      version: 1,
      action: 'CREATE',
      status: 'ACCEPTED',
      inboundNo: 'IB-20261103-7008',
      at: '2026-11-02T18:00:00.000Z',
    },
  ]
}

/** 容器台账补充：空闲托盘/笼车、停用托盘、拆散释放托盘，便于课上演示容器状态和容量维护 */
export function createLectureContainerSeeds(): ContainerMaster[] {
  const at = '2026-11-01T08:00:00.000Z'
  const base = { createdAt: at, createdBy: 'seed', updatedAt: at, updatedBy: 'seed' }
  return [
    {
      warehouseCode: WH,
      containerNo: 'PLT-IDLE-01',
      containerType: 'PALLET',
      source: 'INTERNAL',
      customerId: OWNER,
      status: 'IDLE',
      maxPieces: 800,
      maxWeightKg: 600,
      maxVolumeM3: 1.8,
      remark: '空闲整托，可现场绑定收货',
      ...base,
    },
    {
      warehouseCode: WH,
      containerNo: 'CAGE-IDLE-01',
      containerType: 'CAGE',
      source: 'INTERNAL',
      customerId: 'C10031',
      status: 'IDLE',
      maxPieces: 240,
      maxWeightKg: 300,
      maxVolumeM3: 1.2,
      remark: '空闲笼车，多 SKU 混装演示',
      ...base,
    },
    {
      warehouseCode: WH,
      containerNo: 'PLT-DISABLED-01',
      containerType: 'PALLET',
      source: 'INTERNAL',
      customerId: OWNER,
      status: 'DISABLED',
      remark: '托盘破损待维修，停用',
      ...base,
    },
    {
      warehouseCode: WH,
      containerNo: 'PLT-SPLIT-01',
      containerType: 'PALLET',
      source: 'EXTERNAL_LABEL',
      customerId: OWNER,
      status: 'RELEASED',
      remark: '整托拆散到多个库位后释放',
      ...base,
    },
  ]
}
