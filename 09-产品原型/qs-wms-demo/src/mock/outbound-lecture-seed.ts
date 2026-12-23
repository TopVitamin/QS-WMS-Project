import { applyOutboundAction } from './outbound-actions'
import type { SeedData } from './seed'
import type { OutboundCommand } from '@/types/outbound'

const WH = 'US-LA-01'
const OWNER = 'C10028'
const CH_DHL = 'CH-DHL-EXP'
const CH_UPS = 'CH-UPS-GND'

/**
 * 第8讲（出库全链路串讲）演示订单，固定在 2026-11-05 创建，避免和既有种子混在一起。
 *
 * 0001 / 0002：同仓同货主同渠道的单品单行 B2C，现场勾选两张组波；
 * 0003：一单多件（A001×2 + A003×1），演示按单拣货和多品复核；
 * 0004：A003 需求 30，但 P-B-08 只有 20、另外 120 还在收货暂存位，用来演示
 *       “接单按 SKU 可占、组波按库位锁不到”的卡点。
 *
 * 四张单都走真实 CREATE 动作，预占、单号、上游消息和操作日志与页面新建一致。
 */
export function playOutboundLectureFlows(seed: SeedData): SeedData {
  let s = seed
  const run = (c: OutboundCommand, at: string) => {
    const r = applyOutboundAction(s, c, 'seed', at)
    if (!r.ok) throw new Error(`outbound lecture ${c.type}: ${r.errorKey}`)
    s = { ...s, ...r.patch }
    return r.no!
  }
  const create = (
    at: string,
    suffix: string,
    lines: { skuCode: string; qty: number }[],
    channelCode: string,
    remark: string,
  ) =>
    run(
      {
        type: 'CREATE',
        input: {
          type: 'B2C',
          warehouseCode: WH,
          customerId: OWNER,
          source: 'OMS',
          upstreamNo: `OMS-LECTURE8-${suffix}`,
          messageId: `MSG-LECTURE8-${suffix}`,
          version: 0,
          channelCode,
          recipient: 'Online shopper (lecture 8 demo)',
          address: 'Consumer address, Los Angeles, CA',
          phone: '+1-323-555-0800',
          remark,
          items: lines,
        },
      },
      at,
    )

  create(
    '2026-11-05T08:00:00.000Z',
    '0001',
    [{ skuCode: 'A001', qty: 10 }],
    CH_DHL,
    '第8讲主线：A001×10，与 0002 组波；看预占、锁库、下架、发货库存变化',
  )
  create(
    '2026-11-05T08:01:00.000Z',
    '0002',
    [{ skuCode: 'A001', qty: 5 }],
    CH_DHL,
    '第8讲主线：A001×5，与 0001 同仓同货主同渠道，组波后合并拣 15',
  )
  create(
    '2026-11-05T08:02:00.000Z',
    '0003',
    [
      { skuCode: 'A001', qty: 2 },
      { skuCode: 'A003', qty: 1 },
    ],
    CH_UPS,
    '第8讲一单多件：A001×2 + A003×1，按单拣货后演示多品复核',
  )
  create(
    '2026-11-05T08:03:00.000Z',
    '0004',
    [{ skuCode: 'A003', qty: 30 }],
    CH_DHL,
    '第8讲暂存卡点：A003 共140（P-B-08 20 + 收货暂存120），接单可占30，组波只能锁20，缺10；提交 PA-20261103-7005 后释放',
  )

  return s
}

/** 文档和测试共用的可读标识，避免在页面和测试里硬编码一串中文备注 */
export const outboundLectureOrders = {
  waveMain: 'OB-20261105-0001',
  waveCompanion: 'OB-20261105-0002',
  multiItem: 'OB-20261105-0003',
  stagingBlocked: 'OB-20261105-0004',
} as const
