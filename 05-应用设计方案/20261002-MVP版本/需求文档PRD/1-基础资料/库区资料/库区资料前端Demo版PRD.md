# 库区资料前端Demo版PRD

> 用途：在 `qs-wms-demo` 实现[《库区资料主PRD》](库区资料主PRD.md)；说明路由、组件、校验与 Mock。**不重复**业务规则与验收表。
> 布局依据：[《库区资料页面骨架》](库区资料页面骨架.md)。字段依据：[《库区（详细稿）》](../../../字段清单合集/01-基础资料/库区/库区（详细稿）.tsv)。
> 版本：WMS-V1.1｜日期：2026-10-11

**样式与组件**：[《QS-WMS 前端设计与开发规范》](../../../../../09-产品原型/qs-wms-demo/docs/02-设计规范.md)、[《业务组件与主数据页面》](../../../../../09-产品原型/qs-wms-demo/docs/03-业务组件与主数据页面.md)。列表模式参考 `warehouse-list-page.tsx` / `location-list-page.tsx`（`FilterBar columns={6}`、无 `StatusTabs`、无 `selectable`）。

**验收**：主 PRD §6.1（AC01～AC08）。

## 一、页面与路由

| 路由 | 建议文件 | 容器 |
| --- | --- | --- |
| `/wms/master/zones` | `zone-list-page.tsx` | `PageContainer fill` + 双 `Panel` |
| `/wms/master/zones/new` | `zone-create-page.tsx` | `Panel` 表单（字段少，单 Panel 即可） |
| `/wms/master/zones/:code` | `zone-detail-page.tsx` | `Descriptions` 分组 |
| `/wms/master/zones/:code/edit` | `zone-edit-page.tsx` | 同新增；编码只读 |

`:code` 为**仓库内库区编码**；详情/编辑 URL 带 `?wh={warehouseCode}`，避免跨仓编码碰撞（与库位管理一致）。

菜单规划：**基础资料 → 库区管理**（`config/menu.ts` 增加 `menu.zones`，`milestone` 与仓库/库位同级）。列表 `title={t('menu.zones')}`。

顶栏「当前仓库」可预填列表筛选项「所属仓库」；一期不校验用户仓库授权，列表可查全部仓库的库区。

## 二、列表页

### FilterBar（`columns={6}`，5 个筛选项 + 操作列）

`draft` / `filters` 双状态；操作列紧随第5个条件：**查询**、**重置**。库区类型按字段详细稿提供精确筛选，5项全部常显，无展开区。

| 字段 | 控件 | 匹配 |
| --- | --- | --- |
| 所属仓库 | `Select` 全部 + 启用仓库 | 精确 |
| 库区编码 | `Input` | 包含 |
| 库区名称 | `Input` | 包含 |
| 库区类型 | `Select` 全部 + 库区类型 | 精确 |
| 使用状态 | `Select` 全部/启用/停用 | 精确 |

### DataTable

| 列 | 单元格 | meta |
| --- | --- | --- |
| 所属仓库 | 编码 · 名称 | — |
| 库区编码 | 链详情（带 `wh`） | `pin: 'left'` |
| 库区名称 | 文本 | — |
| 库区类型 | 文本 | — |
| 使用状态 | `StatusBadge` | — |
| 最后修改时间 | `<DateTime>` | 可排序 |
| 最后修改人 | 文本 | — |
| 操作 | 编辑；停用/启用 | `pin: 'right'` |

列设置可选：库区备注等详细稿未列列表字段。默认排序：最后修改时间降序。`pageSize=20`。

### 页头

| 控件 | 行为 |
| --- | --- |
| + 新增 | → `/new`；本仓没有启用仓库时 `disabled` + `toast`；页签与页头为「新增库区」（`tabCreate` / `createTitle`，勿与列表按钮 key 混用） |
| 导出 | `toast.info` 演示未接真实导出 |

停用：R07 失败 → `toast.error`（附库位编码摘要，可链库位详情）；通过 → `useConfirm` → 写库。

## 三、新增/编辑页

| 字段 | 要点 |
| --- | --- |
| 所属仓库 | 仅启用仓库；编辑有占用只读 |
| 库区编码 | 新增可录；编辑只读 |
| 库区名称、类型、备注 | 可编辑 |
| 混放与电池策略 | 4 个复选框：允许同货主混放 SKU、允许同 SKU 混放批次、允许良品/不良品混放、允许存放电池品；不勾选按库区类型默认 |
| 使用状态 | 不在表单维护：新增默认启用；启停只在列表操作列与详情页头（经停用前校验，见 PRD AGENTS 布局硬规则 §2） |
| 校验 | R03 同仓唯一；必填见主 PRD F01 |

保存成功「保存成功」；取消「放弃修改？」Dialog。

## 四、详情页

- `title`「查看库区详情」+ 编码 `BizCode` + `StatusBadge`（对齐仓库/库位）。
- 基础信息 `Descriptions columns={4}`，含混放与电池策略四项；维护信息仅**最后修改人、最后修改时间**。
- actions：返回列表、编辑、停用/启用。

## 五、文案与 Mock

| 仓库编码 | 库区编码 | 名称 | 类型 | 状态 | 允许混放 SKU | 允许混放批次 | 允许电池品 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| US-LA-01 | Z-STORE | 存储区 A | 存储 | 启用 | 是 | 否 | 否 | — |
| US-LA-01 | Z-PICK | 拣货区 B | 拣货 | 启用 | 否 | 否 | 否 | 下属 `P-B-01` 占用，测 R07 |
| US-LA-01 | Z-STAGE | 收发暂存区 | 暂存 | 启用 | 是 | 否 | 否 | 下属 `STAGE-IN-01`、`STAGE-OUT-01` |
| US-LA-01 | Z-BATTERY | 电池品专区 | 存储 | 启用 | 否 | 否 | 是 | 电池品专用 |
| US-LA-01 | Z-OFF | 已停用样例 | 存储 | 停用 | 否 | 否 | 否 | R08 |

五仓都有作业库区 `A`（拣货）、`B`／`C`（存储）、`DEFECT`（不良隔离）、`EXCEPTION`（异常处理）和收发暂存，美西另有 `E`（拣货）。种子与现有 `zone-masters.ts`（库位 Demo）对齐；实现库区页时扩展 `mock/db.ts` 的 `zoneMasters` CRUD，与 `location-masters` 联动 R07。

## 六、代码索引

以现有 `zone-*-page.tsx`、`lib/zone-master.ts`、`hooks/use-zone-master-status.ts` 为准；路由见 `app/router.tsx`，菜单 `menu.zones`（库区管理）。
