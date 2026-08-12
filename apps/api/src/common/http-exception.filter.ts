import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ERROR_CODES, type ErrorCode } from '@aevora/contracts';
import { getCorrelationId, resolveCorrelationId } from './correlation';

function codeForStatus(status: number): ErrorCode {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
      return ERROR_CODES.BAD_REQUEST;
    case HttpStatus.UNAUTHORIZED:
      return ERROR_CODES.UNAUTHORIZED;
    case HttpStatus.FORBIDDEN:
      return ERROR_CODES.FORBIDDEN;
    case HttpStatus.NOT_FOUND:
      return ERROR_CODES.NOT_FOUND;
    case HttpStatus.CONFLICT:
      return ERROR_CODES.CONFLICT;
    case HttpStatus.TOO_MANY_REQUESTS:
      return ERROR_CODES.RATE_LIMITED;
    case HttpStatus.UNPROCESSABLE_ENTITY:
      return ERROR_CODES.VALIDATION_FAILED;
    default:
      return ERROR_CODES.INTERNAL_ERROR;
  }
}

/**
 * Maps every exception to the machine-readable error contract
 * (`errorResponseSchema` in @aevora/contracts). Stack traces and internals are
 * never exposed; the correlation id is echoed back for cross-system tracing.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<{
      status: (code: number) => { json: (body: unknown) => void };
      setHeader: (name: string, value: string) => void;
    }>();
    const request = ctx.getRequest<{ headers: Record<string, string | string[] | undefined> }>();

    // Prefer the ALS correlation context (set by the middleware); fall back to
    // the request header for robustness.
    const contextId = getCorrelationId();
    const correlationId =
      contextId !== 'unknown'
        ? contextId
        : resolveCorrelationId(request.headers['x-correlation-id']);
    response.setHeader('x-correlation-id', correlationId);

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';
    let fieldErrors: unknown;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'object' && body !== null) {
        const record = body as Record<string, unknown>;
        if (typeof record.message === 'string') {
          message = record.message;
        } else if (Array.isArray(record.message)) {
          message = record.message.join('; ');
        }
        if (Array.isArray(record.issues)) {
          // Map zod issue shape ({ path, message }) onto the error contract
          // ({ field, message, code? }) so fieldErrors conforms to
          // errorResponseSchema and forms can bind by field name.
          fieldErrors = (record.issues as Array<{
            path?: string;
            message: string;
            code?: string;
          }>).map((issue) => ({
            field: issue.path ?? '',
            message: issue.message,
            ...(issue.code ? { code: issue.code } : {}),
          }));
        }
      } else if (typeof body === 'string') {
        message = body;
      }
    } else {
      // Unexpected: log the original error, respond generically.
      console.error('[HttpExceptionFilter] unhandled error:', exception);
    }

    response.status(status).json({
      error: {
        code: fieldErrors ? ERROR_CODES.VALIDATION_FAILED : codeForStatus(status),
        message,
        correlationId,
        retryable: status >= 500 || status === HttpStatus.TOO_MANY_REQUESTS,
        ...(fieldErrors ? { fieldErrors } : {}),
      },
    });
  }
}
