import { Body, Controller, Post } from '@nestjs/common';
import { clientTelemetrySchema } from '@aevora/contracts';
import { createLogger } from '@aevora/telemetry';
import { ZodValidationPipe } from '../common/zod.pipe';
import { frontendTelemetryTotal } from '../metrics/registry';

const logger = createLogger('aevora-api:telemetry');

/**
 * Sanitized client telemetry ingest (PROMPT 08): the Control Plane reports
 * route timing, API latency/failures, realtime connection failures, and
 * workflow failures here. The contract schema is the privacy boundary — no
 * tokens, passwords, or payloads can be expressed. Bearer-authenticated.
 */
@Controller('telemetry')
export class TelemetryController {
  @Post('events')
  ingest(
    @Body(new ZodValidationPipe(clientTelemetrySchema))
    body: typeof clientTelemetrySchema._type,
  ) {
    for (const event of body.events) {
      frontendTelemetryTotal.inc({ kind: event.kind });
      logger.debug('client.telemetry', { ...event });
    }
    return { accepted: body.events.length };
  }
}
