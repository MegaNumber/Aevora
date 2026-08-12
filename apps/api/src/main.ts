import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { initTracing } from '@aevora/telemetry';
import { AppModule } from './app.module';
import { env } from './config/env';
import { configureApp } from './common/app-setup';
import { JsonLogger } from './common/json-logger';

async function bootstrap(): Promise<void> {
  // Tracing must be registered before the app (and any request) exists so
  // spans created during request handling link into the right trace.
  initTracing({
    serviceName: env.OTEL_SERVICE_NAME,
    otlpEndpoint: env.OTEL_EXPORTER_OTLP_ENDPOINT,
  });

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: new JsonLogger(),
  });

  configureApp(app);
  app.enableCors({
    origin: env.CORS_ORIGIN.split(',').map((origin) => origin.trim()),
    credentials: true,
  });
  app.enableShutdownHooks();

  await app.listen(env.PORT);
  Logger.log(`Aevora API ready on http://localhost:${env.PORT}/api/v1`, 'Bootstrap');
}

void bootstrap();
