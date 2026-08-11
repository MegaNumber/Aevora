import { Injectable } from '@nestjs/common';
import type { PaginationQuery } from '@aevora/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { OrgsService } from '../orgs/orgs.service';

@Injectable()
export class LedgerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orgs: OrgsService,
  ) {}

  async listLedger(userId: string, orgId: string, query: PaginationQuery) {
    await this.orgs.assertMembership(userId, orgId);
    const where = { orgId };
    const [items, total] = await Promise.all([
      this.prisma.ledgerEntry.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { mission: { select: { id: true, title: true } } },
      }),
      this.prisma.ledgerEntry.count({ where }),
    ]);
    return { items, total, page: query.page, pageSize: query.pageSize };
  }
}
