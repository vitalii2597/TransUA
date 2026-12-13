import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import helmet from 'helmet';
import { assertSafeEnv, trustProxyHops } from './config/env-check';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // After create: ConfigModule has loaded .env into process.env by now.
  assertSafeEnv();

  // Hosted (Railway), requests arrive via one reverse-proxy hop. Without this, req.ip is
  // the proxy's address and the global ThrottlerGuard counts every client as one. With no proxy
  // in front (local run), trusting X-Forwarded-For would let any client pick its own IP and
  // dodge the per-IP limits, so it is trusted only on Railway or when TRUST_PROXY_HOPS says so.
  app.set('trust proxy', trustProxyHops());

  app.use(helmet());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalFilters(new HttpExceptionFilter());
  app.enableCors({
    origin: process.env.FRONTEND_URL || 'http://localhost:3000',
    credentials: true,
  });

  const port = process.env.PORT || 3001;
  await app.listen(port);
  console.log(`API running on http://localhost:${port}/api`);
}

bootstrap();
