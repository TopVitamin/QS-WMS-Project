import i18n, { loadLanguage } from '@/i18n'

// 语言包按需加载；测试同步渲染并断言文案，先把中英文都装好
await Promise.all([loadLanguage('zh-CN'), loadLanguage('en-US')])
await i18n.changeLanguage('zh-CN')
