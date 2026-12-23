import type { PutawayRule, PutawayRuleLine } from '@/types/putaway-rule'
import type { PutawayOrder } from '@/types/inbound'
import {
  putawayContainerTypeOf,
  putawayDocTypeOfOrder,
  recommendLocationsForPutawayPlanLines,
  type PutawayRuleEngineContext,
} from '@/lib/putaway-rule-engine'

const ts = '2026-10-26T09:00:00.000Z'

const line = (lineId: string, priority: number, overrides: Partial<PutawayRuleLine> = {}): PutawayRuleLine => ({
  lineId,
  priority,
  status: 'ENABLED',
  filterDocType: 'ALL',
  filterQuality: 'ALL',
  filterProductForm: 'ALL',
  filterContainerType: 'ALL',
  method: 'RECOMMEND_ZONE_EMPTY',
  ...overrides,
})

const base = {
  createdAt: ts,
  createdBy: 'system',
  updatedAt: ts,
  updatedBy: 'system',
}

/** 四仓上架规则种子：覆盖 6 种寻址方式、货主专属/仓库默认、停用历史规则 */
export function createPutawayRules(): PutawayRule[] {
  return [
    {
      code: 'PR-USW-ANKR',
      name: 'Anker 美西专属上架规则',
      warehouseCode: 'US-LA-01',
      customerIds: ['C10028'],
      status: 'ENABLED',
      description: 'Anker 在美西仓的专属分流：轻小件同品集中，大件和异形入存储区，不良品入不良隔离区。',
      lines: [
        line('R00', 5, {
          filterQuality: 'GOOD',
          method: 'RECOMMEND_ZONE_EMPTY',
          targetZoneCode: 'Z-BATTERY',
          remark: '电池品专用区',
        }),
        line('R01', 10, {
          filterQuality: 'GOOD',
          filterProductForm: 'SMALL',
          method: 'SAME_SKU_CONCENTRATE_OCCUPIED',
          remark: '轻小件老品优先并入已有同品库位',
        }),
        line('R02', 20, {
          filterQuality: 'GOOD',
          filterProductForm: 'SMALL',
          method: 'RECOMMEND_ZONE_FIT',
          targetZoneCode: 'Z-PICK',
          remark: '无同品库位时进入拣货区',
        }),
        line('R03', 30, {
          filterQuality: 'GOOD',
          filterProductForm: 'LARGE',
          method: 'RECOMMEND_ZONE_FIT',
          targetZoneCode: 'Z-STORE',
          remark: '大件入存储区',
        }),
        line('R04', 40, {
          filterQuality: 'DEFECTIVE',
          method: 'RECOMMEND_ZONE_FIT',
          targetZoneCode: 'Z-DEFECT',
          remark: '不良品入不良隔离区',
        }),
        line('R05', 50, {
          filterQuality: 'GOOD',
          filterProductForm: 'IRREGULAR',
          method: 'LAST_PUTAWAY_LOCATION',
          remark: '最近一次上架库位；无历史记录时顺延下一行',
        }),
        line('R06', 60, {
          filterQuality: 'GOOD',
          filterProductForm: 'IRREGULAR',
          method: 'RECOMMEND_ZONE_FIT',
          targetZoneCode: 'Z-STORE',
          remark: '异形商品入存储区',
        }),
        line('R99', 999, {
          method: 'RECOMMEND_ZONE_EMPTY',
          remark: '兜底：全仓空库位',
        }),
      ],
      ...base,
    },
    {
      code: 'PR-USW-DEFAULT',
      name: '美西仓默认上架规则',
      warehouseCode: 'US-LA-01',
      customerIds: [],
      status: 'ENABLED',
      description: '未配置专属规则的货主在美西仓按退货同品、托盘入存储区、轻小件同品集中的顺序上架。',
      lines: [
        line('R00', 5, {
          filterQuality: 'GOOD',
          method: 'RECOMMEND_ZONE_EMPTY',
          targetZoneCode: 'Z-BATTERY',
          remark: '电池品专用区',
        }),
        line('R01', 10, {
          filterDocType: 'RETURN_INBOUND',
          filterQuality: 'GOOD',
          method: 'SAME_SKU_CONCENTRATE_ADJACENT_EMPTY',
          remark: '退货良品先放到已有同品库位附近',
        }),
        line('R02', 20, {
          filterQuality: 'GOOD',
          filterContainerType: 'PALLET',
          method: 'RECOMMEND_ZONE_EMPTY',
          targetZoneCode: 'Z-STORE',
          remark: '整托良品入存储区空位',
        }),
        line('R03', 30, {
          filterQuality: 'GOOD',
          filterProductForm: 'SMALL',
          method: 'SAME_SKU_CONCENTRATE_OCCUPIED',
          remark: '轻小件优先同品集中',
        }),
        line('R04', 40, {
          filterQuality: 'GOOD',
          filterProductForm: 'LARGE',
          method: 'RECOMMEND_ZONE_FIT',
          targetZoneCode: 'Z-STORE',
          remark: '大件入存储区',
        }),
        line('R05', 50, {
          filterQuality: 'DEFECTIVE',
          method: 'FIXED_LOCATION',
          fixedLocationCode: 'DEFECT-01',
          remark: '不良品固定入不良品库位',
        }),
        line('R99', 999, {
          method: 'RECOMMEND_ZONE_EMPTY',
          remark: '兜底空库位',
        }),
      ],
      ...base,
    },
    {
      code: 'PR-USW-LEGACY',
      name: '美西仓历史上架规则（停用）',
      warehouseCode: 'US-LA-01',
      customerIds: [],
      status: 'DISABLED',
      description: '2025 版历史规则，保留供查阅和沙盘对比，不参与上架单推荐。',
      lines: [
        line('R01', 10, {
          method: 'RECOMMEND_ZONE_FIT',
          targetZoneCode: 'Z-STORE',
          remark: '历史版本：全部商品入存储区',
        }),
      ],
      ...base,
      updatedAt: '2026-06-30T09:00:00.000Z',
    },
    {
      code: 'PR-USE-DEFAULT',
      name: '美东仓默认上架规则',
      warehouseCode: 'US-NJ-01',
      customerIds: [],
      status: 'ENABLED',
      description: '美东仓标准四行规则：同品集中、存储区、不良隔离、兜底空位。',
      lines: [
        line('R00', 5, {
          filterQuality: 'GOOD',
          method: 'RECOMMEND_ZONE_EMPTY',
          targetZoneCode: 'Z-NJ-BATTERY',
          remark: '电池品专用区',
        }),
        line('R01', 10, {
          filterQuality: 'GOOD',
          filterProductForm: 'SMALL',
          method: 'SAME_SKU_CONCENTRATE_OCCUPIED',
          remark: '轻小件同品集中',
        }),
        line('R02', 20, {
          filterQuality: 'GOOD',
          method: 'RECOMMEND_ZONE_FIT',
          targetZoneCode: 'Z-NJ-STORE',
          remark: '良品入新泽西存储区',
        }),
        line('R03', 30, {
          filterQuality: 'DEFECTIVE',
          method: 'FIXED_LOCATION',
          fixedLocationCode: 'DEFECT-01',
          remark: '不良品入不良品库位',
        }),
        line('R99', 999, {
          method: 'RECOMMEND_ZONE_EMPTY',
          remark: '兜底空库位',
        }),
      ],
      ...base,
    },
    {
      code: 'PR-DE-DEFAULT',
      name: '德国仓默认上架规则',
      warehouseCode: 'DE-FRA-01',
      customerIds: [],
      status: 'ENABLED',
      description: '德国仓标准四行规则：同品集中、存储区、不良隔离、兜底空位。',
      lines: [
        line('R00', 5, {
          filterQuality: 'GOOD',
          method: 'RECOMMEND_ZONE_EMPTY',
          targetZoneCode: 'Z-DE-BATTERY',
          remark: '电池品专用区',
        }),
        line('R01', 10, {
          filterQuality: 'GOOD',
          filterProductForm: 'SMALL',
          method: 'SAME_SKU_CONCENTRATE_OCCUPIED',
          remark: '轻小件同品集中',
        }),
        line('R02', 20, {
          filterQuality: 'GOOD',
          method: 'RECOMMEND_ZONE_FIT',
          targetZoneCode: 'Z-DE-STORE',
          remark: '良品入法兰克福存储区',
        }),
        line('R03', 30, {
          filterQuality: 'DEFECTIVE',
          method: 'FIXED_LOCATION',
          fixedLocationCode: 'DEFECT-01',
          remark: '不良品入不良品库位',
        }),
        line('R99', 999, {
          method: 'RECOMMEND_ZONE_EMPTY',
          remark: '兜底空库位',
        }),
      ],
      ...base,
    },
    {
      code: 'PR-SZ-DEFAULT',
      name: '深圳仓默认上架规则',
      warehouseCode: 'CN-SZ-01',
      customerIds: [],
      status: 'ENABLED',
      description: '深圳仓：电池品进专区，整托进整托存储区，散件同品集中，不良品进隔离区。',
      lines: [
        line('R00', 5, {
          filterQuality: 'GOOD',
          method: 'RECOMMEND_ZONE_EMPTY',
          targetZoneCode: 'Z-SZ-BATTERY',
          remark: '电池品专用区',
        }),
        line('R01', 10, {
          filterQuality: 'GOOD',
          filterContainerType: 'PALLET',
          method: 'RECOMMEND_ZONE_EMPTY',
          targetZoneCode: 'Z-SZ-PALLET',
          remark: '整托入整托存储区',
        }),
        line('R02', 20, {
          filterQuality: 'GOOD',
          method: 'SAME_SKU_CONCENTRATE_OCCUPIED',
          remark: '散件、散箱同品集中',
        }),
        line('R03', 30, {
          filterQuality: 'DEFECTIVE',
          method: 'FIXED_LOCATION',
          fixedLocationCode: 'DEFECT-01',
          remark: '不良品入不良品库位',
        }),
        line('R99', 999, {
          method: 'RECOMMEND_ZONE_EMPTY',
          remark: '兜底空库位',
        }),
      ],
      ...base,
    },
  ]
}

/** 生成种子/迁移后，为存量上架单补齐推荐库位与命中规则快照 */
export function applySeedPutawayRuleRecommendations(
  orders: PutawayOrder[],
  ctx: PutawayRuleEngineContext,
): PutawayOrder[] {
  return orders.map((order) => {
    if (order.planLines.length === 0) return order
    const results = recommendLocationsForPutawayPlanLines(
      {
        warehouseCode: order.warehouseCode,
        customerId: order.customerId,
        docType: putawayDocTypeOfOrder(order, ctx.inbounds),
        containerType: putawayContainerTypeOf(order, ctx.containers),
        lines: order.planLines.map((line) => ({
          lineKey: String(line.lineNo),
          skuCode: line.skuCode,
          qualityType: order.qualityType,
          batchNo: line.batchNo,
        })),
      },
      { ...ctx, putawayOrders: orders },
    )
    const byKey = new Map(results.map((result) => [result.lineKey, result]))
    return {
      ...order,
      planLines: order.planLines.map((line) => {
        const result = byKey.get(String(line.lineNo))
        if (!result) return line
        return {
          ...line,
          suggestedLocationCode: result.locationCode,
          matchedRuleCode: result.ruleCode,
          matchedRuleLineId: result.ruleLineId,
          matchedRuleSummary:
            result.ruleCode && result.ruleLineId ? `${result.ruleCode} · ${result.ruleLineId}` : undefined,
        }
      }),
    }
  })
}
