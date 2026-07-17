import { dayKey } from '../metering/pricing'
import type { Services } from '../services'
import type { DayUsage, StoredMessage, Tenant } from '../store/types'
import { log } from '../logger'

export interface ReportStats {
  date: string
  costUsd: number
  requests: number
  throttled: number
  conversationCount: number
  userCount: number
  tenantCount: number
}

interface TenantDigest {
  tenant: Tenant
  usage: DayUsage | undefined
  conversations: Array<{
    userName: string
    turns: Array<{ question: string; answered: boolean }>
  }>
}

/** 日报生成（PRD §3.4）：速览数字程序算，主题/解决判定/趋势交给 L 总结。 */
export async function generateDailyReport(
  services: Services,
  date?: string,
): Promise<{ date: string; markdown: string }> {
  const config = services.config.get()
  const reportDate = date ?? dayKey(new Date(Date.now() - 86_400_000), config.budgetTimezone)

  const [globalUsage, tenantDays, tenants] = await Promise.all([
    services.store.usage.getGlobalDay(reportDate),
    services.store.usage.listTenantDays(reportDate),
    services.store.tenants.list(),
  ])

  const digests: TenantDigest[] = []
  for (const tenant of tenants) {
    const conversations = await services.store.conversations.list(tenant.id, 200)
    const todays = conversations.filter(
      (c) => dayKey(new Date(c.lastActiveAt), config.budgetTimezone) === reportDate,
    )
    const detailed = []
    for (const conv of todays) {
      const messages = await services.store.messages.list(tenant.id, conv.id)
      detailed.push({
        userName: conv.userName,
        turns: pairTurns(messages).filter(
          (t) => dayKey(new Date(t.ts), config.budgetTimezone) === reportDate,
        ),
      })
    }
    if (detailed.length > 0 || tenantDays[tenant.id]) {
      digests.push({ tenant, usage: tenantDays[tenant.id], conversations: detailed })
    }
  }

  const stats: ReportStats = {
    date: reportDate,
    costUsd: globalUsage.costUsd,
    requests: globalUsage.requests,
    throttled: globalUsage.throttled,
    conversationCount: digests.reduce((n, d) => n + d.conversations.length, 0),
    userCount: new Set(
      digests.flatMap((d) => d.conversations.map((c) => `${d.tenant.id}/${c.userName}`)),
    ).size,
    tenantCount: digests.length,
  }

  const analysis =
    stats.conversationCount === 0
      ? '_昨日无客户对话。_'
      : await analyzeWithL(services, reportDate, digests)

  const markdown = [
    `# L 每日报告 · ${reportDate}`,
    '',
    '## 速览',
    '',
    '| 成本 | 请求 | 限流/拒绝 | 对话数 | 提问用户 | 活跃客户 |',
    '|---|---|---|---|---|---|',
    `| $${stats.costUsd.toFixed(2)} | ${stats.requests} | ${stats.throttled} | ${stats.conversationCount} | ${stats.userCount} | ${stats.tenantCount} |`,
    '',
    analysis,
  ].join('\n')

  await services.store.reports.put({
    date: reportDate,
    markdown,
    stats,
    createdAt: new Date().toISOString(),
  })
  log.info('daily report generated', { date: reportDate, conversations: stats.conversationCount })
  return { date: reportDate, markdown }
}

function pairTurns(
  messages: StoredMessage[],
): Array<{ question: string; answered: boolean; ts: string }> {
  const turns: Array<{ question: string; answered: boolean; ts: string }> = []
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]
    if (message?.role !== 'user') continue
    const next = messages[i + 1]
    turns.push({
      question: message.content.slice(0, 300),
      answered: next?.role === 'model' && next.content.length > 0,
      ts: message.ts,
    })
  }
  return turns
}

/** 用 L 自己总结（老板报告风格：口语化、表格化、给"L 答不好的地方"）。 */
async function analyzeWithL(
  services: Services,
  date: string,
  digests: TenantDigest[],
): Promise<string> {
  const config = services.config.get()
  const corpus = digests
    .map((d) => {
      const lines = d.conversations
        .flatMap((c) =>
          c.turns.map(
            (t) => `- ${c.userName} 问: ${t.question}${t.answered ? '' : '（未得到回答）'}`,
          ),
        )
        .join('\n')
      return `## 客户: ${d.tenant.name}\n${lines || '- (无对话内容)'}`
    })
    .join('\n\n')

  const systemPrompt = `你是 L 的自我复盘助手，为运营 L 的架构师生成内部日报。只输出 Markdown，不要开场白。
结构（口语化、表格为主、一页内）：
### 一句话总结
### 按客户分表
每个客户一张表: | 提问人 | 主题 | 解决状态 |，解决状态从 已解决/部分解决/未解决/需人工跟进 中选。
### 趋势与建议
高频主题、L 答得不好的地方、建议运营者补充的方案方向（这部分沉淀为 FAQ 候选）。`

  let text = ''
  try {
    const stream = services.llm.stream({
      modelId: config.modelId,
      systemPrompt,
      turns: [{ role: 'user', text: `${date} 的客户提问明细如下：\n\n${corpus}` }],
      maxOutputTokens: config.maxOutputTokens,
      enableSearch: false,
    })
    for await (const event of stream) {
      if (event.type === 'text') text += event.text
    }
  } catch (err) {
    log.error('report analysis failed', { detail: (err as Error).message })
    return `_AI 总结生成失败，以下为原始明细：_\n\n${corpus}`
  }
  return text
}
