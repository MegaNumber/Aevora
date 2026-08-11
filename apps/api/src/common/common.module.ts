import { Global, Module } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { QueueService } from '../queue/queue.service';

@Global()
@Module({
  providers: [AuditService, QueueService],
  exports: [AuditService, QueueService],
})
export class CommonModule {}
