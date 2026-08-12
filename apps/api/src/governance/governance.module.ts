import { Module } from '@nestjs/common';
import { PoliciesService } from './policies.service';
import { PoliciesController } from './policies.controller';
import { OrgsModule } from '../orgs/orgs.module';

@Module({
  imports: [OrgsModule],
  providers: [PoliciesService],
  controllers: [PoliciesController],
  exports: [PoliciesService],
})
export class GovernanceModule {}
