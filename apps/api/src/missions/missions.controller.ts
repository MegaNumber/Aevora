import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { createMissionSchema, missionQuerySchema } from '@aevora/contracts';
import { MissionsService } from './missions.service';
import { CurrentUser } from '../common/current-user.decorator';
import { ZodValidationPipe } from '../common/zod.pipe';
import type { AuthClaims } from '../auth/auth.service';

@Controller()
export class MissionsController {
  constructor(private readonly missions: MissionsService) {}

  @Post('organizations/:orgId/missions')
  create(
    @CurrentUser() user: AuthClaims,
    @Param('orgId') orgId: string,
    @Body(new ZodValidationPipe(createMissionSchema)) body: typeof createMissionSchema._type,
  ) {
    return this.missions.createMission(user.sub, orgId, body);
  }

  @Get('organizations/:orgId/missions')
  list(
    @CurrentUser() user: AuthClaims,
    @Param('orgId') orgId: string,
    @Query(new ZodValidationPipe(missionQuerySchema)) query: typeof missionQuerySchema._type,
  ) {
    return this.missions.listMissions(user.sub, orgId, query);
  }

  @Get('missions/:missionId')
  get(@CurrentUser() user: AuthClaims, @Param('missionId') missionId: string) {
    return this.missions.getMission(user.sub, missionId);
  }

  @Post('missions/:missionId/cancel')
  cancel(@CurrentUser() user: AuthClaims, @Param('missionId') missionId: string) {
    return this.missions.cancelMission(user.sub, missionId);
  }
}
