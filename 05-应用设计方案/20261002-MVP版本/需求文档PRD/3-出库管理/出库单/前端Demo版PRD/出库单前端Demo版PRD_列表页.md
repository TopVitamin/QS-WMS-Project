# 出库单前端Demo版PRD·列表页

> **版本**：WMS-V0.2  
> **更新时间**：2026-12-23  
> **定位**：供 AI / 研发实现**出库单列表页**。字段以[《出库单（详细稿）》](../../../../字段清单合集/03-出库管理/出库单/出库单（详细稿）.tsv)为准；业务规则见[《出库单主PRD》](../出库单主PRD.md)（§6.4、R01、R16；F01、F05、F12）。  
> **本文件只写列表呈现与交互**；弹窗见[弹窗与 Mock](出库单前端Demo版PRD_弹窗与Mock.md)；共用约定见[公共与技术约定](出库单前端Demo版PRD_公共与技术约定.md)。

## 1. 页面概述

| 项 | 内容 |
| --- | --- |
| 路由 | `/wms/outbound/orders` |
| 文件 | `order-list-page.tsx`，样板 `inbound-order-list-page.tsx` |
| 容器 | `PageContainer fill title={t('menu.outboundOrders')}` + 筛选 `Panel` + 表格 `Panel` |
| 数据 | `useDb().outboundOrders`，按顶栏仓库过滤 |

> **本期边界**  
> - 无普通出库新增、导入；无行内「查看」，单号链详情。  
> - **待处理**单的组织拣货：列表工具栏与详情页头均可操作（二选一：按单生成任务 / 组波批量拣货）。  
> - 其他状态动作（复核、确认出库等）仍在详情页头。

## 2. 页头操作

| 按钮 | 显示条件 | 样式 | 行为 |
| --- | --- | --- | --- |
| 创建其他出库 | 始终 | primary | 打开创建其他出库弹窗（弹窗分册 §4） |
| OMS Mock | 始终 | outline | 打开 OMS Mock 弹窗，默认新建模式（弹窗分册 §3） |
| 指令处理记录 | 始终 | outline | 进入指令处理记录页 `/wms/outbound/messages`（弹窗分册 §6.3） |
| 导出 | 始终 | outline + `Download` 图标 | `toast.info(t('common.exportMock'))` |

页面底部不放其他链接按钮。

## 3. 查询区 FilterBar（`columns={6}`，5 常显 + 12 advanced）

`draft` 与 URL 双状态：输入改 `draft`，点查询写 URL 参数并回第一页；重置清空筛选，保留当前状态页签。

| 字段 | 位置 | 控件 | 匹配 | URL 参数 | placeholder |
| --- | --- | --- | --- | --- | --- |
| 出库单号 | 常显 | `Input` | 包含；空格分词多号 | `no` | `outbound.ui.noPlaceholder` |
| 上游指令号 | 常显 | `Input` | 包含 | `upstream` | `outbound.ui.upstreamPlaceholder` |
| 业务类型 | 常显 | `OptionSelect` 含全部 | 精确 | `type` | `common.selectPlaceholder` |
| 货主 | 常显 | `OptionSelect` 含全部，选项 `编码 名称` | 精确 | `customer` | `common.selectPlaceholder` |
| 重点关注 | 常显 | `OptionSelect` 含全部 | 超时 7 天以上、超时 7 天以内、8 小时内到期、8 到 24 小时到期、缺量 | `focus` | `common.selectPlaceholder` |
| 创建时间 | advanced（第一项） | `DateRangePickerField` | 范围 | `createdFrom`、`createdTo` | `outbound.ui.createdRangePlaceholder` |
| 引用原入库单号 | advanced | `Input` | 包含；非采购退货单不命中 | `inbound` | `outbound.ui.inboundPlaceholder` |
| 物流渠道 | advanced | `OptionSelect` 含全部 | 精确 | `channel` | `common.selectPlaceholder` |
| 物流承运商 | advanced | `OptionSelect` 含全部 | 精确 | `carrier` | `common.selectPlaceholder` |
| 收件人 | advanced | `Input` | 姓名/电话包含 | `recipient` | `outbound.ui.recipientPlaceholder` |
| 确认出库时间 | advanced | `DateRangePickerField` | 范围 | `shippedFrom`、`shippedTo` | `outbound.ui.shippedRangePlaceholder` |
| 运单号 | advanced | `Input` | 包含 | `waybill` | `outbound.ui.waybillPlaceholder` |
| 销售平台 | advanced | `OptionSelect` 含全部 | 精确 | `platform` | `common.selectPlaceholder` |
| 交付方式 | advanced | `OptionSelect` 含全部 | 精确；快递揽收、仓库送货、客户自提 | `deliveryMode` | `common.selectPlaceholder` |
| 客户 | advanced | `Input` | 客户编码、名称或销售订单号包含 | `buyer` | `insight.buyerFilterHint` |
| 约定提货／送达 | advanced | `DateRangePickerField` | 范围；取约定提货或送达时间，头程单取计划装柜时间 | `appointmentFrom`、`appointmentTo` | — |
| 取消时间 | advanced | `DateRangePickerField` | 范围 | `cancelledFrom`、`cancelledTo` | `outbound.ui.cancelledRangePlaceholder` |

不设仓库筛选（顶栏决定）、不设状态筛选（`StatusTabs` 决定）。匹配函数 `matchOutboundOrderFilters` 写在 `lib/outbound-list-match.ts`。

## 4. StatusTabs

`ALL`、`PENDING_HANDLE`、`PENDING_PICK`、`PENDING_VERIFY`、`PENDING_SHIPMENT`、`SHIPPED`、`CANCELLED`；标签取 `outboundStatusMeta`，计数取筛选后的数据；URL `?status=`，切页签不重置筛选。

## 5. 列表表格

`createDataColumns<OutboundOrder>()`；默认按 `createdAt` 降序；选了「重点关注」时按履约截止从早到晚；`pageSize=20`。

默认列按仓库类型分两套（`columnsKey` 为 `outbound-domestic`／`outbound-overseas`），用户调整后分别记住，列设置可「恢复默认列」。「默认显示」一栏：两类仓库＝都默认显示；国内仓／海外仓＝只在该类仓库默认显示；列设置＝默认隐藏，可打开。

| 列 | 展示 | 默认显示 |
| --- | --- | --- |
| 出库单号 | `<DocNo>` → 详情，带 `state.listSearch`；`pin:'left'`，不可隐藏 | 两类仓库 |
| 状态 | `<StatusBadge meta={outboundStatusMeta[v]}>` | 两类仓库 |
| 履约截止 | `<DueTag>`：剩余或超时多久；已出库显示是否按时；手工出库为空；可排序 | 两类仓库 |
| 波次号 | `<DocNo>` → 波次详情 | 海外仓 |
| 业务类型 | `<TagLabel>` | 两类仓库 |
| 订单品种类型 | `<TagLabel>`：单品单件、单品多件、多品混合 | 海外仓 |
| 商品 × 数量 | `<GoodsCell>`：首个商品和需求数量，多种时「等 N 种」 | 两类仓库 |
| 客户／供应商 | 文本；采购退货显示供应商 | 国内仓 |
| 销售订单号 | `<BizCode>` | 国内仓 |
| 发货批次 | 第几批 / 共几批 | 国内仓 |
| 交付方式 | 快递揽收、仓库送货、客户自提 | 国内仓 |
| 约定时间 | 约定提货或送达时间；头程单取计划装柜时间；可排序 | 国内仓 |
| 提货人 | 提货人 · 车牌 | 国内仓 |
| 平台／店铺 | 平台名 + 灰色店铺名 | 海外仓 |
| 平台货件号 | `<BizCode>` | 列设置 |
| 目的地 | 头程单为目的仓，其余为国家 · 城市 | 两类仓库 |
| 期望到仓 | 日期，可排序 | 海外仓 |
| 物流渠道 | `<CodeName>` | 两类仓库 |
| 物流承运商 | `<CodeName>`，由渠道带出 | 列设置 |
| 货主 | `<CodeName>`，过长截断 | 两类仓库 |
| 需求、缺货、待拣 | `<Num>`，右对齐，可排序；其他出库缺货为空 | 两类仓库 |
| 本单预占 | `<Num>`，右对齐；其他出库为空 | 列设置 |
| 可分配总数量、待分配总数量 | `<Num>`，右对齐，可排序；待分配大于 0 时橙色 | 两类仓库 |
| 包裹／箱／托 | `<PackedText>`：复核后的包裹、箱、托个数 | 两类仓库 |
| 已拣未复核、已复核未出库 | `<Num>`，右对齐，可排序；为 0 时空 | 两类仓库 |
| 出库暂存库位 | `<ListCell>` | 列设置 |
| 已暂存 | `<StagedFor>`：从本单第一次拣出算起，出库后停止；可排序 | 两类仓库 |
| 总重量 | `<MeasureText>`：按商品仓内规格估算 | 两类仓库 |
| 总体积 | 同上 | 列设置 |
| 增值服务要求 | `<ServiceTags>` | 两类仓库 |
| 拣货人 | 文本 | 列设置 |
| 运单号 | 首个，多个显示 `+N`，悬停看全部 | 两类仓库 |
| 确认出库时间 | `<DateTime>`，可排序 | 两类仓库 |
| 取消信息 | 时间 + 原因 | 两类仓库 |
| 已拣、已复核、实发 | `<Num>`，右对齐，可排序；未出库时实发为 0 | 两类仓库 |
| 创建时间 | `<DateTime>`，可排序 | 两类仓库 |
| 上游指令号、收货人、收货联系电话、订单来源 | 文本或 `<TagLabel>` | 列设置 |

不设操作列。

## 6. 勾选与组织拣货（待处理）

待处理行显示勾选列；仅 `status='PENDING_HANDLE'` 的行可勾。

| 工具栏按钮 | 显示条件 | 含义 | 提交 |
| --- | --- | --- | --- |
| **按单生成拣货任务**（primary） | 已选 ≥1 张且全部为待处理 | 每张单各生成一张按单拣货任务 | 逐张 `run({type:'ALLOCATE', no})`；全部成功后清空勾选；单张成功 toast 任务号，多张 toast 数量 |
| **组波批量拣货**（outline） | 已选 ≥2 张且全部为待处理 B2C | 同仓同货主组波，生成一张波次拣货任务 | `run({type:'WAVE', orderNos})`；成功跳波次详情并清空勾选 |
| 提示文案 | 未满足上述任一条件 | 说明待处理单可二选一 | — |

B2C 单在待处理时既可只勾 1 张按单拣，也可勾多张组波；FBA / B2B 等只能按单。详情页头保留同名「按单生成拣货任务」按钮。

## 7. 反馈

| 场景 | 表现 |
| --- | --- |
| 无数据 | `DataTable` 默认空态 |
| 查询无结果 | 空态，筛选保留 |
| Mock、其他出库、组波成功 | 列表随 `useDb` 刷新；新单出现在第一行 |

## 8. 列表页自检

1. 页头按钮顺序与显示条件符合 §2；无「查看库存」等游离按钮。
2. 筛选 5 常显 + 12 advanced，按钮在字段区下方操作行，条件写入 URL，刷新后保留。
3. 状态页签数量之和等于全部（AC23）。
4. 数字列右对齐、可排序；货主显示编码 + 名称。
5. 只有待处理 B2C 可勾选；不满足条件时「组波批量拣货」不出现。
