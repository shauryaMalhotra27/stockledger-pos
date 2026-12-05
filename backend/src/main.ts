import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { GlobalExceptionFilter } from './common/http';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: [
      process.env.FRONTEND_URL || 'http://localhost:3009',
      'http://localhost:3009',
      'http://127.0.0.1:3009',
    ],
    credentials: true,
  });
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new GlobalExceptionFilter());

  const config = new DocumentBuilder()
    .setTitle('StockLedger POS & Inventory ERP API')
    .setDescription('Multi-Branch Stock Control, Split-Tender POS, GRN & PDF Tax Invoices')
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, config));

  const port = Number(process.env.PORT || 4009);
  await app.listen(port);
  console.log(`StockLedger API listening on http://127.0.0.1:${port}`);
}

bootstrap();
