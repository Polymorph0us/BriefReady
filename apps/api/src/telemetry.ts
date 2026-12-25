import pino from 'pino';
import { trace } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';

export const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-csrf-token"]',
      '*.password',
      '*.passwordHash',
      '*.text',
      '*.rawText',
      '*.quote',
    ],
    censor: '[REDACTED]',
  },
});

export const tracer = trace.getTracer('briefready-api');

let sdk: NodeSDK | null = null;

export function initTelemetry(): void {
  if (sdk || process.env.OTEL_ENABLED !== 'true') return;
  sdk = new NodeSDK({
    serviceName: 'briefready-api',
  });
  sdk.start();
}

export async function shutdownTelemetry(): Promise<void> {
  if (sdk) {
    await sdk.shutdown();
    sdk = null;
  }
}
