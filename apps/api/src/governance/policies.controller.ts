import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { definePolicySchema, setPolicyEnabledSchema } from '@aevora/contracts';
import { PoliciesService } from './policies.service';
import { CurrentUser } from '../common/current-user.decorator';
import { ZodValidationPipe } from '../common/zod.pipe';
import type { AuthClaims } from '../auth/auth.service';

@Controller('organizations/:orgId/policies')
export class PoliciesController {
  constructor(private readonly policies: PoliciesService) {}

  @Post()
  define(
    @CurrentUser() user: AuthClaims,
    @Param('orgId') orgId: string,
    @Body(new ZodValidationPipe(definePolicySchema)) body: typeof definePolicySchema._type,
  ) {
    return this.policies.definePolicy(user.sub, orgId, body);
  }

  @Get()
  list(@CurrentUser() user: AuthClaims, @Param('orgId') orgId: string) {
    return this.policies.listPolicies(user.sub, orgId);
  }

  @Post(':kind/enabled')
  setEnabled(
    @CurrentUser() user: AuthClaims,
    @Param('orgId') orgId: string,
    @Param('kind') kind: string,
    @Body(new ZodValidationPipe(setPolicyEnabledSchema)) body: typeof setPolicyEnabledSchema._type,
  ) {
    return this.policies.setEnabled(user.sub, orgId, kind, body.enabled);
  }
}
