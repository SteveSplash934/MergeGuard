export type ErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "GITHUB_PERMISSION_REQUIRED"
  | "REPOSITORY_NOT_FOUND"
  | "REPORT_NOT_FOUND"
  | "SUBSCRIPTION_INACTIVE"
  | "RERUN_IN_PROGRESS"
  | "RERUN_COOLDOWN_ACTIVE"
  | "RERUN_LIMIT_EXCEEDED"
  | "VALIDATION_ERROR"
  | "MALFORMED_JSON"
  | "SERVICE_UNAVAILABLE"
  | "INTERNAL_SERVER_ERROR";

export interface ValidationDetail {
  field: string;
  message: string;
}

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  GITHUB_PERMISSION_REQUIRED: 403,
  REPOSITORY_NOT_FOUND: 404,
  REPORT_NOT_FOUND: 404,
  SUBSCRIPTION_INACTIVE: 403,
  RERUN_IN_PROGRESS: 409,
  RERUN_COOLDOWN_ACTIVE: 409,
  RERUN_LIMIT_EXCEEDED: 429,
  VALIDATION_ERROR: 422,
  MALFORMED_JSON: 400,
  SERVICE_UNAVAILABLE: 503,
  INTERNAL_SERVER_ERROR: 500,
};

/**
 * Typed application error mapped to safe HTTP status & UPPER_SNAKE_CASE code (ADR-022).
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: ValidationDetail[];

  constructor(code: ErrorCode, message: string, details?: ValidationDetail[]) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = STATUS_BY_CODE[code];
    this.details = details;
  }
}
