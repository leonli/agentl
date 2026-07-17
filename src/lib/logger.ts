/**
 * 结构化日志（Cloud Logging 原生解析 stdout JSON）。
 * 纪律：永不打印对话正文/文件内容/完整 slug（CODING-STANDARDS §3）。
 */

type Fields = Record<string, string | number | boolean | undefined>

function emit(severity: 'INFO' | 'WARNING' | 'ERROR', message: string, fields?: Fields): void {
  process.stdout.write(`${JSON.stringify({ severity, message, ...fields })}\n`)
}

export const log = {
  info: (message: string, fields?: Fields): void => emit('INFO', message, fields),
  warn: (message: string, fields?: Fields): void => emit('WARNING', message, fields),
  error: (message: string, fields?: Fields): void => emit('ERROR', message, fields),
}

/** slug 只打前 6 位（可关联排查，不可被日志读者复用）。 */
export const slugPrefix = (slug: string): string => `${slug.slice(0, 6)}…`
