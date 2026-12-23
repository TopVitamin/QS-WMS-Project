# 入库单前端Demo版PRD·列表页

> **版本**：WMS-V0.4  
> **更新时间**：2026-12-23  
> **定位**：供 AI / 研发实现**入库单列表页**。字段含义与枚举以[《入库单（详细稿）》](../../../../字段清单合集/02-入库管理/入库单/入库单（详细稿）.tsv)为准；业务规则见[《入库单主PRD》](../入库单主PRD.md)（§6.4、R01、R07、R13；F01、F05）。  
> **本文件只写列表呈现与交互**；弹窗正文见[弹窗与 Mock](入库单前端Demo版PRD_弹窗与Mock.md)；共用约定见[公共与技术约定](入库单前端Demo版PRD_公共与技术约定.md)。

关联：[《入库单页面骨架》](../入库单页面骨架.md) 列表区、[《02-设计规范》](../../../../../../09-产品原型/qs-wms-demo/docs/02-设计规范.md) §4.1。

**布局与占位须符合 [需求文档 PRD / AGENTS.md](../../../AGENTS.md) 「布局硬规则」一节**（`FilterBar columns={6}`）。

**实现参照**：`warehouse-list-page.tsx`（FilterBar 6 列、draft/filters）；`inbound-order-list-page.tsx` 仅借鉴 **StatusTabs + 双 Panel** 结构，本页不保留 M0 的签收/取消/新增/勾选。

---

## 1. 页面概述

| 项目 | 内容 |
| --- | --- |
| 页面名称 | 入库单列表页 |
| 路由 | `/wms/inbound/orders` |
| 入口 | 入库管理 → 入库单 |
| 目标 | 按仓查询、状态页签、进入详情、条件满足时办理确认收货完结；Demo 推单与导出 Mock |
| 落地功能 | **F01** 列表、**F05** 导出（Mock） |

> **本期边界**  
> - 无新增、导入、审核、行勾选（AC01、Q09）。  
> - 行内**无**「查看」；单号链详情。  
> - 「确认收货完结」见弹窗 PRD §3；列表只写入口。  
> - 收货/上架不在本页操作；走 PDA（公共分册 §6）。

---

## 2. 页头操作

| 按钮 | 组件 | 行为 |
| --- | --- | --- |
| 模拟推送入库指令（Demo） | `Button variant="outline"` + 图标 `data-icon="inline-start"` | 打开[弹窗 PRD §4](入库单前端Demo版PRD_弹窗与Mock.md) |
| 导出 | `Button variant="outline"` | `toast.info(t('common.exportMock'))` |

---

## 3. 查询区 FilterBar

`columns={6}`；`draft` / `filters` 双 state；点「查询」写入 `filters` 并回第一页；「重置」清空两者。

| 字段 | 位置 | 控件 | 匹配 | placeholder |
| --- | --- | --- | --- | --- |
| 入库单号 | 常显 | `Input` | 包含；支持空格分词多号；只匹配入库单号 | `inbound.filters.inboundNoPlaceholder` |
| 货主 | 常显 | `Select` 可搜索 + 全部 | 精确 | `common.selectPlaceholder` |
| 业务类型 | 常显 | `Select` | 精确 | `common.selectPlaceholder` |
| 上游单号 | 常显 | `Input` | 包含 | `inbound.filters.upstreamNoPlaceholder` |
| 创建时间 | 常显 | `DateRangePickerField` | 范围 | `inbound.filters.createdRangePlaceholder` |
| 消息来源 | advanced | `Input` | 包含 | `common.inputPlaceholder` |
| 箱唛号 | advanced | `Input` | 任一箱唛包含 | `common.inputPlaceholder` |
| 明细状态 | advanced | `OptionSelect` | 任一明细行命中 | `common.selectPlaceholder` |
| 到货方式 | advanced | `OptionSelect` | 精确；整柜、整车送货、托盘、散箱快递 | `common.selectPlaceholder` |
| 柜号 | advanced | `Input` | 包含 | `inbound.filters.containerNoPlaceholder` |
| 运单号 | advanced | `Input` | 包含 | `inbound.filters.trackingNoPlaceholder` |
| 供应商 | advanced | `Input` | 编码或名称包含 | `common.inputPlaceholder` |
| 采购订单号 | advanced | `Input` | 采购订单号、收货通知号、送货单号任一包含 | `insight.purchaseFilterHint` |
| 车牌号 | advanced | `Input` | 包含 | `common.inputPlaceholder` |
| 预计到仓时间 | advanced | `DateRangePickerField` | 范围 | `inbound.filters.createdRangePlaceholder` |
| 完成时间 | advanced | `DateRangePickerField` | 范围 | `inbound.filters.completedRangePlaceholder` |

查询、重置、展开/收起放在字段区下方的操作行，不占字段列。筛选项共 16 个：**5 常显 + 11 进 advanced**；符合 [需求文档 PRD / AGENTS.md](../../../AGENTS.md) 「布局硬规则」一节（>5 项必须展开）。

---

## 4. StatusTabs

`components/biz/status-tabs.tsx`：`ALL`、五态（含**已取消**，一期由 OMS Mock 取消受理）；每项带 `count`。计数 = 当前 **filters 之后** 的数据再按派生 `status` 统计（AC20）。

URL 可选：`?status=RECEIVING` 与筛选参数并存；切换页签不重置 FilterBar。

---

## 5. 列表表格

`selectable={false}`。`createDataColumns<InboundOrder>()` 于 `useMemo`；toolbar **列设置**（`Settings2`）。

默认排序：`createdAt` 降序（`enableSorting: true`）。

> 列表**无「仓库」列**（按顶栏当前仓库过滤）。国内仓和海外仓各有一套默认列，用户调整后按仓库类型分别记住（`columnsKey` 为 `inbound-domestic`／`inbound-overseas`），列设置里可「恢复默认列」。

「默认显示」一栏：两类仓库＝都默认显示；国内仓／海外仓＝只在该类仓库默认显示；列设置＝默认隐藏，可打开。

| 列 | 展示 | 默认显示 |
| --- | --- | --- |
| 入库单号 | `<DocNo>` → `/wms/inbound/orders/:inboundNo`；`pin: 'left'`，不可隐藏 | 两类仓库 |
| 状态 | `<StatusBadge>` | 两类仓库 |
| 货主 | `<CodeName>`，过长截断 | 两类仓库 |
| 业务类型 | `<TagLabel>` | 两类仓库 |
| 上游单号 | 文本 | 列设置 |
| 商品 × 数量 | `<GoodsCell>`：首个商品和预计数量，多种时显示「等 N 种」 | 两类仓库 |
| 供应商、采购订单号 | `<CodeName>`、`<BizCode>` | 国内仓 |
| 收货通知号、送货单号 | `<BizCode>` | 列设置 |
| 到货批次 | 「第 N 次到货」 | 国内仓 |
| 车牌／司机 | 车牌 · 司机 | 国内仓 |
| SKU 种类 | `<Num>`，右对齐 | 列设置 |
| 实收 / 预计、已上架 / 应上架 | 两个数并列，右对齐；实收为 0 时上架显示 `-` | 两类仓库 |
| 拒收数量 | `<Num>`，右对齐 | 列设置 |
| 到货方式 | 整柜、整车送货、托盘、散箱快递 | 两类仓库 |
| 柜号 | 柜号 + 柜型 | 海外仓 |
| 运单号 | `<ListCell>`：首个，多个显示「等 N 个」 | 海外仓 |
| 箱数／托数 | 预计箱数 / 预计托数，缺的显示 `-` | 两类仓库 |
| 总重量、总体积 | `<MeasureText>`：按商品仓内规格乘预计数量估算；有商品没维护规格时提示合计不完整 | 列设置 |
| 增值服务要求 | `<ServiceTags>`：换标、换包装、打托、拍照、逐件清点 | 两类仓库 |
| 收货暂存库位、收货容器 | `<ListCell>` | 列设置 |
| 暂存件数 | `<Num>`，可排序；已全部移出时为空 | 两类仓库 |
| 待上架容器 | `<ListCell>` | 两类仓库 |
| 已暂存 | `<StagedFor>`：最早一笔未上架的货从收货到现在过了多久；可排序 | 两类仓库 |
| 预计到仓时间、首次到货时间、完成时间、创建时间 | `<DateTime>`，可排序 | 两类仓库 |
| 操作 | §6；`pin: 'right'`，不可隐藏 | 两类仓库 |

---

## 6. 行操作

| 按钮 | 显示条件 | 说明 |
| --- | --- | --- |
| Web 端收货 | `canReceiveInbound` | `textLink`；进入 `/wms/inbound/orders/:inboundNo/receive`（收货作业台，见收货分册 §3） |
| PDA 收货 | 同上 | `textLink`；`navigate('/pda/receive', { state: { inboundNo } })` |
| 确认收货完结 | 主 PRD §6.4：**推导单据状态=收货中**，且同时满足 R07 | `textLink`；见 [弹窗 PRD §3](入库单前端Demo版PRD_弹窗与Mock.md) |

操作列用 `RowActions` 横排，顺序为 Web 端收货、确认收货完结、PDA 收货，最多露出 2 个，第 3 个收进「更多」（保持 40px 行高，见《02-设计规范》§5.1）；无任何可操作项时单元格留空（含已取消单）。i18n：`inbound.receive.action`、`inbound.openPdaReceive`。

---

## 7. 分页

`pageSize=20`；查询/重置后回第一页。行为与工程内 `DataTable` 分页一致。

---

## 8. 列表页自检

- [ ] `PageContainer fill` + 双 `Panel`  
- [ ] FilterBar `columns={6}`，5 常显  
- [ ] StatusTabs 计数与 AC20  
- [ ] 无勾选、无 M0 签收/取消/新增  
- [ ] 进度 R13 双列，非已上架÷预计  

---

## 9. 反馈规范

| 操作 | 反馈 | 文案 key |
| --- | --- | --- |
| 导出 | `toast.info` | `common.exportMock` |
| 确认收货完结成功 | `toast.success` | `inbound.receiptCloseSuccess` |
| 确认失败 / 打开弹窗前已不满足 R07 / 并发 | `toast.error` | `inbound.receiptCloseStale` |

弹窗标题、正文、未收明细表见[弹窗分册 §3.2](入库单前端Demo版PRD_弹窗与Mock.md)，本文不重复。

---

## 10. Mock 数据与演示验收（列表侧）

种子单号见[弹窗分册 §6.2](入库单前端Demo版PRD_弹窗与Mock.md)。列表页建议走查：

| 步骤 | AC | 操作 |
| --- | --- | --- |
| 1 | AC01 | 打开列表，确认页头仅 Mock 推单 + 导出 |
| 2 | AC02、AC03 | 页头推送 `OMS-IN-DEMO-001`，再重复推送应 toast 重复 |
| 3 | AC07 | 筛选或页签进入收货中 `…-0003`，行内出现「确认收货完结」 |
| 4 | AC20 | 切换筛选后，各 StatusTabs 数量之和与「全部」一致 |
| 5 | AC05 | `…-0001` 无确认按钮 |
| 6 | AC06 | `…-0002` 显示已取消（零实收取消受理），无任何操作入口 |
