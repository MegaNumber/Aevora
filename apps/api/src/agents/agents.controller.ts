import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { registerAgentSchema } from '@aevora/contracts';
import { AgentsService } from './agents.service';
import { CurrentUser } from '../common/current-user.decorator';
import { ZodValidationPipe } from '../common/zod.pipe';
import type { AuthClaims } from '../auth/auth.service';

@Controller('organizations/:orgId/agents')
export class AgentsController {
  constructor(private readonly agents: AgentsService) {}

  @Post()
  register(
    @CurrentUser() user: AuthClaims,
    @Param('orgId') orgId: string,
    @Body(new ZodValidationPipe(registerAgentSchema)) body: typeof registerAgentSchema._type,
  ) {
    return this.agents.registerAgent(user.sub, orgId, body);
  }

  @Get()
  list(@CurrentUser() user: AuthClaims, @Param('orgId') orgId: string) {
    return this.agents.listAgents(user.sub, orgId);
  }
}
