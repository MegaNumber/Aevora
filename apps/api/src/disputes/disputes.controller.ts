import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { createDisputeSchema, resolveDisputeSchema } from '@aevora/contracts';
import { DisputesService } from './disputes.service';
import { CurrentUser } from '../common/current-user.decorator';
import { ZodValidationPipe } from '../common/zod.pipe';
import type { AuthClaims } from '../auth/auth.service';

@Controller()
export class DisputesController {
  constructor(private readonly disputes: DisputesService) {}

  @Post('organizations/:orgId/disputes')
  raise(
    @CurrentUser() user: AuthClaims,
    @Param('orgId') orgId: string,
    @Body(new ZodValidationPipe(createDisputeSchema)) body: typeof createDisputeSchema._type,
  ) {
    return this.disputes.raiseDispute(user.sub, orgId, body);
  }

  @Get('organizations/:orgId/disputes')
  list(@CurrentUser() user: AuthClaims, @Param('orgId') orgId: string) {
    return this.disputes.listDisputes(user.sub, orgId);
  }

  @Get('disputes/:disputeId')
  get(@CurrentUser() user: AuthClaims, @Param('disputeId') disputeId: string) {
    return this.disputes.getDispute(user.sub, disputeId);
  }

  @Post('disputes/:disputeId/resolve')
  resolve(
    @CurrentUser() user: AuthClaims,
    @Param('disputeId') disputeId: string,
    @Body(new ZodValidationPipe(resolveDisputeSchema)) body: typeof resolveDisputeSchema._type,
  ) {
    return this.disputes.resolveDispute(user.sub, disputeId, body);
  }
}
