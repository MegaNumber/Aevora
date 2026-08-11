import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { createOrganizationSchema, createWorkspaceSchema } from '@aevora/contracts';
import { OrgsService } from './orgs.service';
import { CurrentUser } from '../common/current-user.decorator';
import { ZodValidationPipe } from '../common/zod.pipe';
import type { AuthClaims } from '../auth/auth.service';

@Controller('organizations')
export class OrgsController {
  constructor(private readonly orgs: OrgsService) {}

  @Post()
  create(
    @CurrentUser() user: AuthClaims,
    @Body(new ZodValidationPipe(createOrganizationSchema)) body: typeof createOrganizationSchema._type,
  ) {
    return this.orgs.createOrganization(user.sub, body);
  }

  @Get()
  list(@CurrentUser() user: AuthClaims) {
    return this.orgs.listOrganizations(user.sub);
  }

  @Get(':orgId')
  get(@CurrentUser() user: AuthClaims, @Param('orgId') orgId: string) {
    return this.orgs.getOrganization(user.sub, orgId);
  }

  @Post(':orgId/workspaces')
  createWorkspace(
    @CurrentUser() user: AuthClaims,
    @Param('orgId') orgId: string,
    @Body(new ZodValidationPipe(createWorkspaceSchema)) body: typeof createWorkspaceSchema._type,
  ) {
    return this.orgs.createWorkspace(user.sub, orgId, body);
  }

  @Get(':orgId/workspaces')
  listWorkspaces(@CurrentUser() user: AuthClaims, @Param('orgId') orgId: string) {
    return this.orgs.listWorkspaces(user.sub, orgId);
  }
}
