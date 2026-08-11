import { Controller, Get, Param, Query } from '@nestjs/common';
import { paginationQuerySchema } from '@aevora/contracts';
import { LedgerService } from './ledger.service';
import { CurrentUser } from '../common/current-user.decorator';
import { ZodValidationPipe } from '../common/zod.pipe';
import type { AuthClaims } from '../auth/auth.service';

@Controller('organizations/:orgId/ledger')
export class LedgerController {
  constructor(private readonly ledger: LedgerService) {}

  @Get()
  list(
    @CurrentUser() user: AuthClaims,
    @Param('orgId') orgId: string,
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: typeof paginationQuerySchema._type,
  ) {
    return this.ledger.listLedger(user.sub, orgId, query);
  }
}
