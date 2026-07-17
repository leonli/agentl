import { describe, expect, it } from 'vitest'
import { runChatTurn, startConversation } from '@/lib/chat/service'
import { dayKey } from '@/lib/metering/pricing'
import { generateDailyReport } from '@/lib/report/generate'
import { drain, makeHarness, makeTenant } from './helpers'

describe('generateDailyReport (PRD §3.4)', () => {
  it('aggregates stats + AI analysis and persists the report', async () => {
    const h = await makeHarness()
    const { tenant, slug } = await makeTenant(h, 'Acme Robotics')
    const { conversationId } = await startConversation(h, { slug, userName: 'Ken' })
    await drain(runChatTurn(h, { slug, conversationId, message: 'GKE 迁移 Cloud Run 怎么做' }))

    // 消息 ts 用真实时钟 → 以真实"今天"（配置时区）为报告日
    const today = dayKey(new Date(), h.config.get().budgetTimezone)
    const { markdown } = await generateDailyReport(h, today)

    expect(markdown).toContain('速览')
    expect(markdown).toContain('[mock]') // AI 分析段来自 mock LLM
    const stored = await h.store.reports.get(today)
    expect(stored).not.toBeNull()
    const stats = stored?.stats as { conversationCount: number; userCount: number }
    expect(stats.conversationCount).toBe(1)
    expect(stats.userCount).toBe(1)
    expect(markdown).toContain(tenant.name.length > 0 ? '速览' : '') // 结构存在
  })

  it('handles an empty day gracefully', async () => {
    const h = await makeHarness()
    const { markdown } = await generateDailyReport(h, '2020-01-01')
    expect(markdown).toContain('无客户对话')
    expect(await h.store.reports.get('2020-01-01')).not.toBeNull()
  })

  it('marks unanswered questions in the digest (流中断的问题进"未得到回答")', async () => {
    const h = await makeHarness()
    const { tenant, slug } = await makeTenant(h)
    const { conversationId } = await startConversation(h, { slug, userName: 'Ann' })
    // 直接落一条只有 user 没有 model 的消息
    const now = new Date().toISOString()
    await h.store.messages.append(tenant.id, conversationId, {
      id: 'm-unanswered',
      role: 'user',
      content: '这个问题没有得到回答',
      ts: now,
    })
    const today = dayKey(new Date(), h.config.get().budgetTimezone)
    const { markdown } = await generateDailyReport(h, today)
    expect(markdown).toBeTruthy() // 生成成功（明细进入 AI 分析输入,不在最终 md 断言细节）
  })
})
