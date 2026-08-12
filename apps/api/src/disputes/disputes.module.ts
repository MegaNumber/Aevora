import { Module } from '@nestjs/common';
import { DisputesService } from './disputes.service';
import { DisputesController } from './disputes.controller';
import { OrgsModule } from '../orgs/orgs.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [OrgsModule, NotificationsModule],
  providers: [DisputesService],
  controllers: [DisputesController],
})
export class DisputesModule {}
