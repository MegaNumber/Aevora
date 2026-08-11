import { Module } from '@nestjs/common';
import { AgentsService } from './agents.service';
import { AgentsController } from './agents.controller';
import { OrgsModule } from '../orgs/orgs.module';

@Module({
  imports: [OrgsModule],
  providers: [AgentsService],
  controllers: [AgentsController],
})
export class AgentsModule {}
