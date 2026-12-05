import { ArgumentsHost, BadRequestException, Catch, ExceptionFilter, HttpException, PipeTransform } from '@nestjs/common';
import { ZodSchema } from 'zod';

export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly schema: ZodSchema) {}
  transform(value: unknown) {
    const res = this.schema.safeParse(value);
    if (!res.success) {
      throw new BadRequestException({ error: 'VALIDATION_ERROR', message: 'Invalid input', details: res.error.issues });
    }
    return res.data;
  }
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse() as any;
      return res.status(status).json({
        statusCode: status,
        error: body?.error || `HTTP_${status}`,
        message: typeof body === 'string' ? body : body?.message || 'Request failed',
        details: body?.details,
      });
    }
    console.error('StockLedger unhandled error:', exception);
    return res.status(500).json({ statusCode: 500, error: 'INTERNAL_ERROR', message: 'Internal error' });
  }
}
