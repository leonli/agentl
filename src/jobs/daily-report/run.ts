/**
 * 本地/手动执行入口：npm run report:daily [YYYY-MM-DD]
 * 生产的定时触发走 Cloud Scheduler → POST /api/jobs/daily-report（OIDC）。
 */
import { getServices } from '../../lib/services'
import { generateDailyReport } from '../../lib/report/generate'
import { log } from '../../lib/logger'

const date = process.argv[2]
const services = await getServices()
const result = await generateDailyReport(services, date)
log.info('report generated', { date: result.date })
process.exit(0)
