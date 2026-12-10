import { ExceptionFilter, Catch, ArgumentsHost, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Response } from 'express';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let message = 'Internal server error';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'object' && res !== null) {
        const r = res as any;
        if (r.code) {
          code = r.code;
          message = r.message || message;
        } else if (r.message) {
          message = Array.isArray(r.message) ? r.message.join(', ') : r.message;
          code = r.error?.toUpperCase().replace(/\s+/g, '_') || code;
        }
      } else if (typeof res === 'string') {
        message = res;
      }
    } else {
      // Unexpected errors used to vanish here; log them so they show up in the Railway logs.
      // The client still gets only the generic message, never the stack.
      this.logger.error(exception instanceof Error ? exception.stack ?? exception.message : String(exception));
    }

    response.status(status).json({ error: { code, message } });
  }
}
