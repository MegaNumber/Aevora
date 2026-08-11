import { Module } from '@nestjs/common';
import { InternalController } from './internal.controller';
import { MissionsModule } from '../missions/missions.module';

@Module({
  imports: [MissionsModule],
  controllers: [InternalController],
})
export class InternalModule {}
