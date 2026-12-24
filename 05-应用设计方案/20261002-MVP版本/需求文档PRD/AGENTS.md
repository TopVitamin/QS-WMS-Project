# 需求文档 PRD 写作约定（Agent）

本文件约定 **WMS 管理端**《主 PRD》《页面骨架》《前端 Demo 版 PRD》三件制的写法，以及与 `qs-wms-demo` 对齐的**页面布局与交互硬规则**。生成或改写任一对象的前端 Demo 版 PRD 前须通读本节；业务规则见各《主 PRD》，依据是全局背景、需求分析和业务设计。

规则冲突、变更步骤和通用写法见仓库根目录 [AGENTS.md](../../../AGENTS.md)。基础资料对象映射见 [《WMS基础资料PRD转换说明》](1-基础资料/WMS基础资料PRD转换说明.md)。

**PDA 作业端**的规范、页面骨架与 Demo 版 PRD 统一放在 [7-PDA作业端](7-PDA作业端/)，写法见该目录 [AGENTS.md](7-PDA作业端/AGENTS.md)；本文件的布局硬规则只适用于管理端。

实现侧组件与代码路径见原型文档 [《02-设计规范》](../../../09-产品原型/qs-wms-demo/docs/02-设计规范.md)、[《03-业务组件与主数据页面》](../../../09-产品原型/qs-wms-demo/docs/03-业务组件与主数据页面.md)。

## 三件制分工（勿混写）

| 文档 | 写什么 | 不写什么 |
| --- | --- | --- |
| 主 PRD | 业务规则、功能、验收（AC） | 组件名、栅格列数、i18n key 细节 |
| 页面骨架 | ASCII 线框、页面清单、分区与按钮位置 | 校验实现、Mock 路径 |
| 前端 Demo 版 PRD | 路由、`FilterBar`/`DataTable`/Dialog 约定、校验、Mock、**本节布局硬规则**；业务单据可拆为 `前端Demo版PRD/` 目录（列表/详情/弹窗与 Mock 等，见入库单、出库单、退货单） | 重复主 PRD 业务正文 |

## 规则来源与修订记录

- 主 PRD 只落实上游已确认的规则，不单独定规则。写作中发现缺规则，放进「待确认事项」问用户；确认后写回需求分析和业务设计，再标为已确认。
- 规则编号、验收标准和待确认事项各自连续编号，已用过的编号不改作别的意思。
- 改规则时主 PRD 加一行修订记录：版本号、日期、改了什么、涉及哪几条。版本从新到旧排；正文只留现行规则。
- 主 PRD 改了，同一对象的页面骨架、Demo 版 PRD、字段清单，以及引用它的 PDA 文档要一起核对。
- 上架、波次、出库分配等可配置规则的文档在 [8-业务规则](8-业务规则/README.md)，同样按三件制写。

## 布局硬规则（主数据与管理端列表）

### 1. 列表搜索区：`FilterBar columns={6}`（6 = 字段列数）

- 主数据及同类管理端列表**统一** `columns={6}`，**禁止**写成 `columns={4}`（4 列是**详情/编辑表单**用的 `Descriptions`，勿与列表混淆）。6 就是字段列数：宽屏一行 6 个条件，窄了按 5/4/3/2 列降级。
- **常显行**：最多 **5 个**筛选项；**查询、重置**（及有溢出时的 **展开/收起**）按内容宽靠右——最后一行剩得下就与字段同排，剩不下就整组换到下一行。按钮不占字段列宽，字段行不会因为挤按钮而缩窄，三个按钮也不会被拆到两行。
- **展开区 `advanced`**：仅放 **第 6 个及以后**的筛选项。常显不足 5 个时，应把条件尽量排在常显里，**不要**为 1～2 个条件单独开 `advanced`。
- **何时不出现「展开」**：筛选项总数 ≤5，或 Demo 版 PRD 明确不写 `advanced`（参考仓库列表 5 项常显、无展开）。
- **何时必须「展开」**：筛选项总数 >5；超出 5 的部分全部写在 `advanced`，并在 Demo 版 PRD 的 FilterBar 表中标明「常显 / advanced」。

### 2. 新增 / 编辑页：字段区 **4 列**

- 栅格：`xl:grid-cols-4`（或 Dialog 内等效双列/整行规则见骨架）。
- **使用状态**：新建默认启用；**不在**新增/编辑表单或维护 Dialog 里改状态（无 Switch/Select 状态）。启停仅 **列表操作列**、**详情页头**。
- 共享 `*-form-fields.tsx` 或 `*FormDialog`，`mode: 'create' | 'edit'`。

### 3. 查看（详情）页：主数据 **4 列**，业务单据 **概览卡 + 多页签**

- **主数据**：分组 `Panel` + `Descriptions columns={4}`；长字段 `multiline` 或 `col-span-*`。4 列指 1440 桌面断点，实现按 1 → 2 → 4 列响应，窄屏不按 4 列验收。状态只在 `DetailTitle` 显示一次，基础信息里不重复。维护信息：`MasterAuditPanel` 或等价，只读 **最后修改人、最后修改时间**（不要堆创建人除非主 PRD 要求）。
- **业务单据**（有进度或多类子记录，如入库单、上架单）：标题 `DetailTitle`「固定文案 · 单号 [状态]」；上方 `DetailOverview` 两栏——左「基本信息」`Section` + `Descriptions columns={3}`（单号、状态不重复），右 320px `SummaryCard`（进度条 + 数量清单）；下方 `DetailTabs param="tab"`，明细放第一个页签，子记录与操作日志各一个页签，页签带条数。不要再上下堆多个分区 Panel 和子表。样板 `inbound-order-detail-page.tsx`、`putaway-detail-page.tsx`。
- **只读记录抽屉**（新品维护、无主货登记等列表直接点开的记录）：`DetailSheet` 标题同样用 `DetailTitle`（有状态带状态）；字段按业务分组，每组一个 `Section` + `Descriptions`（880px 抽屉内 3～4 列）；不放业务按钮。样板 `new-sku-detail-sheet.tsx`、`unclaimed-detail-sheet.tsx`。
- **管理端补录页**（「Web 端拣货」「Web 端返库」）：与业务单据详情同一骨架，左侧多一张录入表单 `Section`，右侧汇总卡底部放写明数量的提交按钮，下方页签放待录明细与已录记录；管理端密度，不做扫码作业台（细则见《02-设计规范》5.6）。样板 `pick-entry-page.tsx`、`putback-entry-page.tsx`。
- **作业台**（「收货作业」「Web 端上架」）：扫码优先的现场作业页——步骤提示条、一个扫码框、当前对象卡片、录入表、右侧「本次作业」汇总卡；商品列条码大字、SKU 小字放一列，名称单独一列放大；录入表全部左对齐。规范见[《04-作业台设计规范》](../../../09-产品原型/qs-wms-demo/docs/04-作业台设计规范.md)，样板 `inbound-order-receive-page.tsx`、`putaway-entry-page.tsx`。
- 弹窗「查看」模式：字段只读；状态仅展示，不可编辑。

### 4. Placeholder（占位提示）

| 场景 | Input / Textarea | Select |
| --- | --- | --- |
| **列表筛选** | 编码/名称优先各模块 `*codePlaceholder`、`*namePlaceholder`；其余文本用 `common.inputPlaceholder` | `SelectValue` 统一 `placeholder={t('common.selectPlaceholder')}`；含「全部」选项时默认值常为 `FILTER_ALL`，仍建议写上 placeholder |
| **新增/编辑** | 同上；**只读**字段（编码 edit、系统同步字段）**不设** placeholder | 未选必填项用 `common.selectPlaceholder`；已有默认值的枚举可显示选项文案 |
| **详情/查看** | 只读展示，**不用** placeholder | 只读，**不用** placeholder |
| **日期范围筛选** | — | 用 `DateRangePickerField`，placeholder 用各模块 `updatedRangePlaceholder` 或设计规范约定 |

Demo 版 PRD 的 FilterBar 表须写清：每个筛选项控件类型及是否写 placeholder key，避免实现时留空。

### 5. 菜单与列表标题

- 基础资料侧栏：对象菜单名统一「**…管理**」（如商品管理、物流渠道管理）；`PageContainer title={t('menu.*')}`，勿另起 `listTitle`。
- 路由与 `menu.*`、转换说明保持一致（如商品 `/wms/master/skus`）。

### 6. 列表页头按钮（主数据常见）

- 有新增：**新增**（primary，`master*.create` 文案为「新增」）在左，**导出** Mock（outline）在右；无新增的模块（货主、商品）仅导出等。
- Dialog 维护（承运商/渠道）：列表「新增」+ 弹窗标题「新增物流承运商/渠道」（`createTitle`）。

### 7. 写前端 Demo 版 PRD 时的自检清单

1. FilterBar 是否 `columns={6}`？常显是否 ≤5？>5 项是否仅溢出进 `advanced`？
2. 新增/编辑/Dialog 是否 4 列（或骨架约定）？是否未维护使用状态？
3. 主数据详情是否 `Descriptions columns={4}`（1440 断点）？状态是否只在 `DetailTitle` 显示一次？业务单据详情是否「概览卡 + 多页签」、只读抽屉是否用 `DetailTitle` + 分组 `Section`？
4. 筛选与表单的可编辑控件是否写明 placeholder？
5. 是否指向 `03-业务组件` 中的样板页（如 `warehouse-list-page`、`warehouse-form-fields`）？
6. 是否与 [《WMS基础资料PRD转换说明》](1-基础资料/WMS基础资料PRD转换说明.md) 路由、三件制一致？

## 基础资料 Demo 版 PRD 推荐样板

| 场景 | 参考实现 |
| --- | --- |
| 列表 5 常显、无展开 | `warehouse-list-page.tsx` |
| 列表 5+1 常显 + advanced | `customer-list-page.tsx`、`channel-list-page.tsx`、`sku-list-page.tsx` |
| 新增/编辑 4 列 | `warehouse-form-fields.tsx` |
| 详情 4 列 | `warehouse-detail-page.tsx` |
| 业务单据详情（概览卡 + 多页签） | `inbound-order-detail-page.tsx`、`putaway-detail-page.tsx` |
| Dialog 维护、无表单状态 | `carrier-form-dialog.tsx`、`channel-form-dialog.tsx` |

改写任一对象 Demo 版 PRD 时，在文首「样式与组件」段增加一句：**布局与占位须符合 [需求文档 PRD / AGENTS.md](AGENTS.md) 「布局硬规则」一节**。
