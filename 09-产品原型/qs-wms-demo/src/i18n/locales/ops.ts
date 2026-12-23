/** 工作台、异常提醒、履约截止的文案。中英成对维护 */
const text = {
  duration: {
    dayHour: ['{{d}} 天 {{h}} 小时', '{{d}}d {{h}}h'],
    day: ['{{d}} 天', '{{d}}d'],
    hourMinute: ['{{h}} 小时 {{m}} 分', '{{h}}h {{m}}m'],
    hour: ['{{h}} 小时', '{{h}}h'],
    minute: ['{{m}} 分钟', '{{m}}m'],
  },
  due: {
    column: ['履约截止', 'Ship by'],
    left: ['剩 {{time}}', '{{time}} left'],
    overdue: ['超时 {{time}}', '{{time}} late'],
    lateCount: ['超时 {{count}}', '{{count}} late'],
    soonCount: ['快到期 {{count}}', '{{count}} due soon'],
    onTime: ['按时出库', 'On time'],
    shippedLate: ['晚 {{time}}', 'Shipped {{time}} late'],
    deadlineHint: [
      '接单后 48 小时，{{warehouse}} 当地时间 {{time}}',
      '48 hours after receipt: {{time}} {{warehouse}} local time',
    ],
  },
  focus: {
    label: ['重点关注', 'Needs attention'],
    STUCK: ['超时 7 天以上', 'Over 7 days late'],
    OVERDUE: ['超时 7 天以内', 'Up to 7 days late'],
    DUE_SOON: ['8 小时内到期', 'Due within 8 hours'],
    WITHIN_24H: ['8 到 24 小时到期', 'Due in 8 to 24 hours'],
    LATER: ['24 小时以后', 'Due after 24 hours'],
    UNTIMED: ['不计时', 'No deadline'],
    SHORT: ['缺量待处理', 'Short of stock'],
  },
  board: {
    title: ['今日作业', "Today's work"],
    localTime: ['{{warehouse}}，当地时间 {{time}}', '{{warehouse}}, local time {{time}}'],
    dueTitle: ['未出库的单离截止还有多久', 'Open orders by time to deadline'],
    dueTotal: ['共 {{count}} 张未出库', '{{count}} open orders'],
    stageTitle: ['各环节待办', 'Work by stage'],
    stage: ['环节', 'Stage'],
    docs: ['单据', 'Documents'],
    pieces: ['件数', 'Pieces'],
    first: ['最该先处理的', 'Handle first'],
    waited: ['已等 {{time}}', 'Waiting {{time}}'],
    openPda: ['PDA 作业', 'Open on PDA'],
    queueTitle: ['先处理这些出库单', 'Orders to handle first'],
    queueEmpty: ['没有未出库的单', 'No open orders'],
    current: ['现在在', 'Now at'],
    alertTitle: ['异常', 'Exceptions'],
    openReceive: ['未收完', 'Not fully received'],
    openPutaway: ['未上完', 'Not fully put away'],
    alertEmpty: ['没有需要处理的异常', 'Nothing to resolve'],
    alertTotal: ['{{count}} 类异常待处理', '{{count}} kinds of exception to resolve'],
    demoTime: ['演示时间', 'Demo time'],
    demoTimeHint: [
      '演示数据固定在 2026 年 11 月，时钟从那时开始走，不是今天的真实时间',
      'Demo data is set in November 2026. The clock runs from there, not from the actual date.',
    ],
  },
  money: {
    declaredUnit: ['单件申报价值', 'Declared value per unit'],
    declaredTotal: ['申报总值', 'Total declared value'],
  },
  stage: {
    receive: ['入库收货', 'Receiving'],
    returnReceive: ['退货收货', 'Return receiving'],
    putaway: ['上架', 'Putaway'],
    organize: ['生成拣货任务', 'Release to picking'],
    pick: ['拣货', 'Picking'],
    verify: ['复核打包', 'Verify and pack'],
    ship: ['待出库确认', 'Confirm shipment'],
    putback: ['返库上架', 'Return to stock'],
  },
  alert: {
    short: ['出库单缺量，补货后要重新分配', 'Orders short of stock. Reallocate after restocking.'],
    mismatch: ['商品账实不符，已暂停分配', 'Items paused from allocation over a stock mismatch'],
    resultFailed: ['作业结果没有回传成功', 'Results that failed to send upstream'],
    expired: ['批次已过期，还在良品库存里', 'Expired batches still in good stock'],
    counting: ['盘点单没盘完', 'Counts still open'],
    nearExpiry: ['批次临近到期', 'Batches close to expiry'],
    unclaimed: ['无主货等货主认领', 'Unclaimed goods on hold'],
  },
} as const

type Pair = readonly [string, string]
type Localized<T> = { [K in keyof T]: T[K] extends Pair ? string : Localized<T[K]> }

function pick<T extends object>(value: T, lang: 0 | 1): Localized<T> {
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, Array.isArray(v) ? v[lang] : pick(v, lang)]),
  ) as Localized<T>
}

export const opsZh = pick(text, 0)
export const opsEn = pick(text, 1)
