import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { submitEvaluationSchema } from '@aevora/contracts';
import { EvaluationsService } from './evaluations.service';
import { CurrentUser } from '../common/current-user.decorator';
import { ZodValidationPipe } from '../common/zod.pipe';
import type { AuthClaims } from '../auth/auth.service';

@Controller()
export class EvaluationsController {
  constructor(private readonly evaluations: EvaluationsService) {}

  @Post('organizations/:orgId/evaluations')
  submit(
    @CurrentUser() user: AuthClaims,
    @Param('orgId') orgId: string,
    @Body(new ZodValidationPipe(submitEvaluationSchema)) body: typeof submitEvaluationSchema._type,
  ) {
    return this.evaluations.submitEvaluation(user.sub, orgId, body);
  }

  @Get('organizations/:orgId/evaluations')
  list(@CurrentUser() user: AuthClaims, @Param('orgId') orgId: string) {
    return this.evaluations.listEvaluations(user.sub, orgId);
  }

  @Get('evaluations/:evaluationId')
  get(@CurrentUser() user: AuthClaims, @Param('evaluationId') evaluationId: string) {
    return this.evaluations.getEvaluation(user.sub, evaluationId);
  }

  @Post('evaluations/:evaluationId/approve')
  approve(@CurrentUser() user: AuthClaims, @Param('evaluationId') evaluationId: string) {
    return this.evaluations.decideEvaluation(user.sub, evaluationId, 'APPROVED');
  }

  @Post('evaluations/:evaluationId/reject')
  reject(@CurrentUser() user: AuthClaims, @Param('evaluationId') evaluationId: string) {
    return this.evaluations.decideEvaluation(user.sub, evaluationId, 'REJECTED');
  }
}
