import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import {
  internalExecutionCompleteSchema,
  internalExecutionProgressSchema,
} from '@aevora/contracts';
import { MissionsService } from '../missions/missions.service';
import { ZodValidationPipe } from '../common/zod.pipe';
import { Public } from '../common/public.decorator';
import { InternalApiGuard } from './internal.guard';

@Public() // skip the global JWT guard — this surface is protected by the internal key instead
@Controller('internal')
@UseGuards(InternalApiGuard)
export class InternalController {
  constructor(private readonly missions: MissionsService) {}

  @Post('executions/:executionId/progress')
  progress(
    @Param('executionId') executionId: string,
    @Body(new ZodValidationPipe(internalExecutionProgressSchema)) body: typeof internalExecutionProgressSchema._type,
  ) {
    return this.missions.updateProgress(executionId, body);
  }

  @Post('executions/:executionId/complete')
  complete(
    @Param('executionId') executionId: string,
    @Body(new ZodValidationPipe(internalExecutionCompleteSchema)) body: typeof internalExecutionCompleteSchema._type,
  ) {
    return this.missions.completeExecution(executionId, body);
  }
}
