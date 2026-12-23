import { startDemoClock } from './clock'

/** 入口第一个导入：数据仓库在模块加载时就会读取或迁移本地数据，时钟必须先就位 */
startDemoClock()
