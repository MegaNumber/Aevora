import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PrismaModule } from './prisma/prisma.module';
import { FabricModule } from './fabric/fabric.module';
import { CommonModule } from './common/common.module';
import { AuthModule } from './auth/auth.module';
import { OrgsModule } from './orgs/orgs.module';
import { AgentsModule } from './agents/agents.module';
import { MissionsModule } from './missions/missions.module';
import { LedgerModule } from './ledger/ledger.module';
import { InternalModule } from './internal/internal.module';
import { HealthController } from './health/health.controller';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { RolesGuard } from './auth/roles.guard';

@Module({
  imports: [
    PrismaModule,
    FabricModule,
    CommonModule,
    AuthModule,
    OrgsModule,
    AgentsModule,
    MissionsModule,
    LedgerModule,
    InternalModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
