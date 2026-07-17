import { ERROR_CODES } from './constants'

/**
 * 应用错误基类：publicMessage 面向终端用户（可含中文文案），
 * 内部细节只进日志，永不进响应体。
 */
export class AppError extends Error {
  constructor(
    readonly code: string,
    readonly httpStatus: number,
    readonly publicMessage: string,
    internalDetail?: string,
  ) {
    super(internalDetail ?? publicMessage)
    this.name = new.target.name
  }
}

export class ValidationError extends AppError {
  constructor(detail: string) {
    super(ERROR_CODES.VALIDATION, 400, '请求参数不合法', detail)
  }
}

export class NotFoundError extends AppError {
  constructor(internalDetail?: string) {
    super(ERROR_CODES.NOT_FOUND, 404, '页面或资源不存在', internalDetail)
  }
}

export class TenantSuspendedError extends AppError {
  constructor() {
    super(ERROR_CODES.TENANT_SUSPENDED, 403, '此入口已被暂停使用，请联系您的服务团队')
  }
}

export class GlobalBudgetExhaustedError extends AppError {
  constructor() {
    super(ERROR_CODES.BUDGET_EXHAUSTED_GLOBAL, 429, 'L 今天的服务额度已用完，明天再来吧')
  }
}

export class TenantBudgetExhaustedError extends AppError {
  constructor() {
    super(ERROR_CODES.BUDGET_EXHAUSTED_TENANT, 429, '贵司今日的咨询额度已用完，明天恢复')
  }
}

export class RateLimitedError extends AppError {
  constructor() {
    super(ERROR_CODES.RATE_LIMITED, 429, '提问太快啦，请稍等片刻再发送')
  }
}

export class UploadRejectedError extends AppError {
  constructor(publicMessage: string, internalDetail?: string) {
    super(ERROR_CODES.UPLOAD_REJECTED, 400, publicMessage, internalDetail)
  }
}

export class ForbiddenError extends AppError {
  constructor(internalDetail?: string) {
    super(ERROR_CODES.FORBIDDEN, 403, '无权访问', internalDetail)
  }
}
