# 上架规则前端Demo版PRD

> 用途：在 `qs-wms-demo` 实现[《上架规则主PRD》](上架规则主PRD.md)；说明菜单导航、路由、TypeScript 类型、筛选栏、列表、新增/编辑页、详情页、规则命中模拟测试抽屉、推荐引擎 `lib/putaway-rule-engine.ts` 以及与上架单生成链路的集成。**不重复**主 PRD 业务正文。
> 布局依据：[《上架规则页面骨架》](上架规则页面骨架.md)。字段依据：[《上架规则（详细稿）》](../../../字段清单合集/08-业务规则/上架规则/上架规则（详细稿）.tsv)。
> 版本：WMS-V1.0｜日期：2026-11-03

**样式与组件**：[《QS-WMS 前端设计与开发规范》](../../../../../09-产品原型/qs-wms-demo/docs/02-设计规范.md)、[《业务组件与主数据页面》](../../../../../09-产品原型/qs-wms-demo/docs/03-业务组件与主数据页面.md)。**布局与占位须符合[需求文档 PRD / AGENTS.md](../../AGENTS.md)「布局硬规则」一节**。

---

## 一、菜单与页面路由

### 1.1 左侧菜单配置（`src/config/menu.ts`）

在 `wmsMenu` 中新增一级菜单组 `businessRules`（图标用 `SlidersHorizontal` 或 `Route`，与《系统与模块地图》保持一致）：

| 菜单层级 | key / path | 中文（`zh-CN`） | 英文（`en-US`） | milestone / 状态 |
| --- | --- | --- | --- | --- |
| 一级菜单 | `key: 'businessRules'`, `titleKey: 'menu.businessRules'` | 业务规则 | Business Rules | — |
| 二级菜单 1 | `/wms/rules/putaway`, `titleKey: 'menu.putawayRules'` | 上架规则 | Putaway Rules | 已实现（可点击、可操作） |
| 二级菜单 2 | `/wms/rules/turnover`, `titleKey: 'menu.turnoverRules'` | 库存周转规则 | Turnover Rules | 未实现（路由落 `UnderConstructionPage` 建设中占位） |
| 二级菜单 3 | `/wms/rules/wave`, `titleKey: 'menu.waveRules'` | 波次规则 | Wave Rules | 未实现（路由落 `UnderConstructionPage` 建设中占位） |
| 二级菜单 4 | `/wms/rules/replenish`, `titleKey: 'menu.replenishRules'` | 补货规则 | Replenishment Rules | 未实现（路由落 `UnderConstructionPage` 建设中占位） |

### 1.2 页面路由表（`src/router.tsx` & `src/config/page-tabs.ts`）

| 路由 | 组件路径（建议） | 容器与版式 |
| --- | --- | --- |
| `/wms/rules/putaway` | `pages/wms/rules/putaway-rule-list-page.tsx` | `PageContainer fill` + 双 `Panel`（筛选＋表格） |
| `/wms/rules/putaway/new` | `pages/wms/rules/putaway-rule-create-page.tsx` | `PageContainer` + 规则头信息 `Panel`（4列）+ 规则明细行 `Panel` |
| `/wms/rules/putaway/:code` | `pages/wms/rules/putaway-rule-detail-page.tsx` | `PageContainer` + `DetailTitle` + 规则头信息 `Panel`（4列）+ 规则明细行 `Panel` + `MasterAuditPanel` |
| `/wms/rules/putaway/:code/edit` | `pages/wms/rules/putaway-rule-edit-page.tsx` | 同新增；规则编码与所属仓库只读 |
| `/wms/rules/turnover`、`/wms/rules/wave`、`/wms/rules/replenish` | 复用建设中占位组件 | 显示「功能建设中」占位提示 |

---

## 二、TypeScript 类型定义（`src/types/wms.ts` & `src/types/inbound.ts`）

### 2.1 上架规则核心类型（统一使用 `Rule` 命名）

```ts
/** 筛选维度 1：单据类型 */
export type PutawayFilterDocType = 'ALL' | 'NORMAL_INBOUND' | 'TRANSFER_INBOUND' | 'RETURN_INBOUND'

/** 筛选维度 2：品质 */
export type PutawayFilterQuality = 'ALL' | QualityType // 'ALL' | 'GOOD' | 'DEFECTIVE'

/** 筛选维度 3：商品形态 */
export type PutawayFilterFormFactor = 'ALL' | ProductFormFactor // 'ALL' | 'SMALL' | 'LARGE' | 'IRREGULAR'

/** 筛选维度 4：容器类型（NONE 代表无容器收货） */
export type PutawayFilterContainerType = 'ALL' | 'PALLET' | 'CARTON' | 'NONE'

/** 6 种预设寻址方式 */
export type PutawayAlgorithm =
  | 'RECOMMEND_ZONE_FIT'                      // 1. 推荐指定库区中，合适的库位
  | 'RECOMMEND_ZONE_EMPTY'                // 2. 推荐空库位
  | 'FIXED_LOCATION'                // 3. 推荐固定的库位
  | 'LAST_PUTAWAY_LOCATION'         // 4. 推荐最近一次上架的库位
  | 'SAME_SKU_CONCENTRATE_OCCUPIED'       // 5. 同品集中存放（已占货位优先）
  | 'SAME_SKU_CONCENTRATE_ADJACENT_EMPTY' // 6. 同品集中存放（空货位优先）

/** 上架规则明细行 */
export interface PutawayRuleLine {
  lineId: string                    // 稳定规则行ID，如 'R01'、'R02'、'R99'，同规则内唯一
  priority: number                  // 正整数，如 10, 20, 30, 999，同规则内唯一
  status: UsageStatus               // ENABLED | DISABLED
  filterDocType: PutawayFilterDocType
  filterQuality: PutawayFilterQuality
  filterProductForm: PutawayFilterFormFactor
  filterContainerType: PutawayFilterContainerType
  method: PutawayAlgorithm
  targetZoneCode?: string           // 方式1必填；方式2/3/5可选；方式4/6为空
  fixedLocationCode?: string        // 方式3必填；其余为空
  remark?: string
}

/** 上架规则头 */
export interface PutawayRule {
  code: string                      // 全系统唯一，如 PR-USW-DEFAULT
  name: string
  warehouseCode: string
  /** 绑定的货主 customerId 列表；空数组表示「仓库默认规则」 */
  customerIds: string[]
  status: UsageStatus               // ENABLED | DISABLED
  description?: string
  lines: PutawayRuleLine[]
  createdAt: string
  createdBy: string
  updatedAt: string
  updatedBy: string
}
```

> 规则行不再包含 `constraints` 字段。商品形态、拣货位混 SKU、批次、品质、电池隔离由系统硬约束与库区资料统一校验；库区字段见《库区资料主PRD》。

### 2.2 上架单与货主类型联动调整

1. **`PutawayPlanLine`（`src/types/inbound.ts`）**：
   - `suggestedLocationCode?: string`：收货确认生成上架单时，由上架规则引擎计算写入；
   - `matchedRuleCode?: string`：命中的上架规则编码（如 `PR-USW-DEFAULT`）；
   - `matchedRuleLineId?: string`：命中的规则明细行 ID（如 `R01`）；
   - `matchedRuleSummary?: string`：可选辅助文案（如 `PR-USW-DEFAULT · R01（同品集中存放）`）；
   - **不预生成 `actualLines` 草稿**：生成上架单时 `actualLines` 保持 `[]`。
2. **`PutawayLocationContext` 与收货生成顺序（`src/lib/putaway.ts` & `src/mock/inbound-receive-actions.ts`）**：
   - `PutawayLocationContext` 增加 `putawayRules?: PutawayRule[]`、`containers?: ContainerMaster[]`、`inbounds?: InboundOrder[]`、`zoneMasters?: ZoneMaster[]`、`inventoryCounts?: InventoryCount[]`；
   - 在 `inbound-receive-actions.ts` 与 `return-actions.ts` 中，**先执行容器建档/更新（`upsertReceivingContainers`），再执行 `appendPutawayPlan`**，确保按容器类型筛选时能读取到本次新扫入的容器档案；
   - `validatePutawayLocation` 与规则引擎共用硬约束口径：商品形态、拣货位不混 SKU、批次商品不混批次、品质混放、电池品专区、一库位一货主、盘点冻结；现场改扫与保存落位都传当前应上架行。
3. **`CustomerMaster`（`src/types/wms.ts`）**：
   - 移除货主编辑表单与详情展示中的 `putawayRecommendTiming`，统一由上架规则接管。

---

## 三、列表页（`putaway-rule-list-page.tsx`）

### 3.1 页头按钮

| 按钮 | 样式 | 行为 |
| --- | --- | --- |
| 规则命中模拟 | `Button variant="outline"` | 打开 `PutawayRuleSimulatorSheet`（默认自定义条件模式，带入当前筛选仓库） |
| 导出 | `Button variant="outline"` | `toast.info(t('common.exportMock'))` |
| + 新增 | `Button variant="default"` | 跳转 `/wms/rules/putaway/new` |

### 3.2 FilterBar（`columns={6}`，5 常显 + 操作列，无 `advanced`）

| 区域 | 字段 | 控件 | 匹配逻辑 | placeholder key |
| --- | --- | --- | --- | --- |
| 常显 1 | 所属仓库 | `OptionSelect`（四仓＋全部，默认顶栏当前仓库） | 精确 | `common.selectPlaceholder` |
| 常显 2 | 规则编码/名称 | `Input` | 包含（匹配 `code` 或 `name`） | `putawayRule.filters.keywordPlaceholder` |
| 常显 3 | 绑定货主 | `OptionSelect`（含「全部」） | 包含该 `customerId` 或仓库默认 | `common.selectPlaceholder` |
| 常显 4 | 适用范围 | `OptionSelect`（全部／仓库默认／货主专属） | `customerIds.length === 0` vs `> 0` | `common.selectPlaceholder` |
| 常显 5 | 使用状态 | `OptionSelect`（全部／启用／停用） | 精确 | `common.selectPlaceholder` |

### 3.3 DataTable 列定义

`selectable={false}`；默认按 `updatedAt` 降序；`pageSize=20`。

| # | 列名 | 渲染约定 | meta |
| --- | --- | --- | --- |
| 1 | 规则编码 | `<DocNo>` 点击跳 `/wms/rules/putaway/:code` | `pin: 'left'` |
| 2 | 规则名称 | 文本（超长省略） | — |
| 3 | 所属仓库 | `<CodeName>` 仓库编码＋名称 | — |
| 4 | 适用货主 | `customerIds.length === 0` 显示蓝色 `<TagLabel>`「仓库默认（全部货主）」；非空显示货主编码/名称标签组 | — |
| 5 | 规则明细行数 | `<Num>` 如 `5 条（5 启用）` | `align: 'right'` |
| 6 | 使用状态 | `<StatusBadge>` | — |
| 7 | 最后修改时间 | `<DateTime>` | 可排序 |
| 8 | 最后修改人 | 文本 | — |
| 9 | 操作 | `编辑`、`模拟测试`、`停用`/`启用`（`RowActions`） | `pin: 'right'` |

---

## 四、新增 / 编辑页（`putaway-rule-create-page.tsx` & `putaway-rule-edit-page.tsx`）

### 4.1 规则头表单（`Panel` 1，`xl:grid-cols-4`）

| 字段 | 控件 | 新增态 | 编辑态 | 校验与联动 |
| --- | --- | --- | --- | --- |
| 规则编码 | `Input` | 必填，placeholder `putawayRule.form.codePlaceholder` | 只读（无 placeholder） | 全系统唯一（自动转大写）；R01 |
| 规则名称 | `Input` | 必填，placeholder `putawayRule.form.namePlaceholder` | 可编辑 | 非空，≤80字符 |
| 所属仓库 | `OptionSelect` | 必选，默认顶栏当前仓库 | 只读 | 新增时切换仓库若明细行已绑定库区/库位，确认后清空明细行中的库区/库位 |
| 绑定货主 | 多选选择器 | 选填，placeholder `putawayRule.form.customersPlaceholder` | 可编辑 | 留空代表仓库默认规则；保存启用态规则时执行 R03 排他冲突校验 |
| 规则说明 | `Textarea`（`col-span-full`） | 选填，placeholder `putawayRule.form.descriptionPlaceholder` | 可编辑 | ≤500字符 |

> 布局硬规则：新增/编辑表单不展示「使用状态」控件；新建保存默认 `status = 'ENABLED'`。

### 4.2 规则明细行管理（`Panel` 2 + `RuleLineDialog`）

- 表格按 `priority` 升序排列；支持点击`+ 添加规则行`（默认自动生成 `lineId` 如 `R01, R02...`，默认优先级取当前最大非999优先级 + 10）、`+ 插入兜底规则(999)`（一键预填 `lineId: 'R99'`、优先级 999、筛选全不限、方式 2 推荐空库位）。
- 弹窗 `RuleLineDialog` 联动校验（R08）：
  - `method === 'RECOMMEND_ZONE_FIT'`（方式 1）：`推荐库区`必填，`固定库位`禁用并清空；
  - `method === 'RECOMMEND_ZONE_EMPTY'`（方式 2）：`推荐库区`可选，`固定库位`禁用并清空；
  - `method === 'FIXED_LOCATION'`（方式 3）：`推荐库区`可选（选中后过滤固定库位下拉），`固定库位`必填；
  - `method === 'LAST_PUTAWAY_LOCATION'`（方式 4）：`推荐库区`与`固定库位`均禁用并清空；
  - `method === 'SAME_SKU_CONCENTRATE_OCCUPIED'`（方式 5）：`推荐库区`可选，`固定库位`禁用并清空；
  - `method === 'SAME_SKU_CONCENTRATE_ADJACENT_EMPTY'`（方式 6）：`推荐库区`与`固定库位`均禁用并清空。

---

## 五、详情页（`putaway-rule-detail-page.tsx`）

- 页头：`<DetailTitle title={t('putawayRule.detailTitle')} code={rule.code} status={rule.status} />`；右侧操作：`返回列表`、`模拟测试`、`编辑`、`停用/启用`。
- 分区：
  1. `Panel`「规则头信息」：`Descriptions columns={4}`（规则编码、规则名称、所属仓库、适用货主、规则明细行数、规则说明 `col-span-3`，不重复显示使用状态）；
  2. `Panel`「规则明细行」：只读 `DataTable` 展示各优先级规则行（含`规则行ID`、`优先级`、`状态`、`筛选条件`、`寻址方式`、`推荐库区`、`固定库位`、`备注`）；
  3. `MasterAuditPanel`：最后修改人、最后修改时间。

---

## 六、规则命中模拟测试抽屉（`putaway-rule-simulator-sheet.tsx`）

1. **模式一：选择现有待上架单模拟**
   - 下拉选择本仓未完成上架单（展示单号、货主、容器号、品质、应上架行数）；
   - 选中后列出每条应上架明细行，展示「生成时原推荐库位（`规则编码 · 规则行ID`）」vs「当前规则模拟推荐库位（`规则编码 · 规则行ID`）」及评估轨迹。
2. **模式二：自定义条件模拟**
   - 表单项：所属仓库（默认当前仓）、货主（必选）、单据类型（正常入库／调拨入库／退货入库）、品质（良品／不良品）、商品 SKU（下拉本货主商品，自动显示其商品形态）、批次号（选填）、容器类型（托盘／箱／无容器）；
   - 点击「执行模拟」调用 `evaluatePutawayRule`（现有订单模式调用 `recommendLocationsForPutawayPlanLines`），渲染：
     - **Step 1 上架规则匹配结论**：显示命中的`规则编码`、`规则名称`、匹配类型（货主专属匹配／仓库默认规则）；
     - **Step 2 规则明细行评估轨迹表**：列出该规则全部明细行（`R01`、`R02`…），显示每行的筛选是否命中、候选库位寻址与硬约束校验详情及行结论徽标（`命中` / `筛选不符跳过` / `无可用库位跳过` / `规则停用跳过` / `未执行`）；
     - **Step 3 最终推荐结果卡**：显示最终`推荐库位`、`命中规则（规则编码 · 规则行ID）`、所属库区、库位类型与当前库位库存摘要。

---

## 七、预置种子数据（`src/mock/seeds/putaway-rules.ts`）

为四仓预置开箱即用的上架规则，确保现有入库／退货走查案例（如美西仓 `PA-20261011-0001` 等）与模拟测试都有丰富、可验证的规则支撑：

| 规则编码 | 规则名称 | 所属仓库 | 绑定货主 | 预置规则明细行摘要（规则行ID + 优先级） |
| --- | --- | --- | --- | --- |
| `PR-USW-ANKR` | Anker美西专属上架规则 | `US-LA-01`（美西仓） | `C10028`（Anker） | `R00 (#5)` 良品 → 方式2 电池品专区 `Z-BATTERY`<br>`R01 (#10)` 良品+轻小件 → 方式5 同品集中（已占货位优先）<br>`R02 (#20)` 良品+轻小件 → 方式1 指定库区 `Z-PICK`<br>`R03 (#30)` 良品+大件 → 方式1 指定库区 `Z-STORE`<br>`R04 (#40)` 不良品 → 方式1 指定库区 `Z-DEFECT`<br>`R05 (#50)` 良品+异形 → 方式4 最近一次上架库位<br>`R06 (#60)` 良品+异形 → 方式1 指定库区 `Z-STORE`<br>`R99 (#999)` 兜底 → 方式2 推荐空库位 |
| `PR-USW-DEFAULT` | 美西仓默认上架规则 | `US-LA-01`（美西仓） | `[]`（仓库默认） | `R00 (#5)` 良品 → 方式2 电池品专区 `Z-BATTERY`<br>`R01 (#10)` 退货入库+良品 → 方式6 同品集中（邻近空货位）<br>`R02 (#20)` 良品+托盘 → 方式2 指定库区 `Z-STORE` 空库位<br>`R03 (#30)` 良品+轻小件 → 方式5 同品集中（已占货位优先）<br>`R04 (#40)` 良品+大件 → 方式1 指定库区 `Z-STORE`<br>`R05 (#50)` 不良品 → 方式3 固定库位 `DEFECT-01`<br>`R99 (#999)` 兜底 → 方式2 推荐空库位 |
| `PR-USW-LEGACY` | 美西仓历史上架规则（停用） | `US-LA-01`（美西仓） | `[]`（仓库默认） | `R01 (#10)` 良品 → 方式1 指定库区 `Z-STORE`（停用样例） |
| `PR-USE-DEFAULT` | 美东仓默认上架规则 | `US-NJ-01`（美东仓） | `[]`（仓库默认） | `R00 (#5)` 电池品 → `Z-NJ-BATTERY`；`R01` 同品集中 → `R02` 指定存储区 → `R03` 不良隔离 → `R99` 兜底空位 |
| `PR-DE-DEFAULT` | 德国仓默认上架规则 | `DE-FRA-01`（德国仓） | `[]`（仓库默认） | `R00 (#5)` 电池品 → `Z-DE-BATTERY`；`R01` 同品集中 → `R02` 指定存储区 → `R03` 不良隔离 → `R99` 兜底空位 |

> 库区种子同步增加 `Z-BATTERY`、`Z-NJ-BATTERY`、`Z-DE-BATTERY` 及 `BT-*` 电池品库位；库区级 `allowMixedSku`／`allowMixedLot`／`allowMixedQuality`／`batteryAllowed` 由库区资料维护，不在规则行重复配置。

---

## 八、代码路径索引

| 项 | 建议路径 |
| --- | --- |
| 规则引擎与模拟器核心纯函数 | `09-产品原型/qs-wms-demo/src/lib/putaway-rule-engine.ts` |
| 上架单推荐调用适配 | `09-产品原型/qs-wms-demo/src/lib/putaway.ts` |
| 上架单详情应上架明细列（补推荐库位与命中规则列） | `09-产品原型/qs-wms-demo/src/pages/wms/inbound/putaway-line-columns.tsx` |
| 预置上架规则种子 | `09-产品原型/qs-wms-demo/src/mock/seeds/putaway-rules.ts` |
| Store 增删改查与启停 Action | `09-产品原型/qs-wms-demo/src/mock/db.ts` |
| 列表／新增／详情／编辑页 | `09-产品原型/qs-wms-demo/src/pages/wms/rules/putaway-rule-*-page.tsx` |
| 明细行编辑弹窗与模拟测试抽屉 | `09-产品原型/qs-wms-demo/src/pages/wms/rules/putaway-rule-line-dialog.tsx`、`putaway-rule-simulator-sheet.tsx` |
