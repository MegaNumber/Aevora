import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { MembershipRole } from '@aevora/domain';
import type { MarkNotificationsReadInput, NotificationQuery } from '@aevora/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { FabricService } from '../fabric/fabric.service';
import { OrgsService } from '../orgs/orgs.service';

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly fabric: FabricService,
    private readonly orgs: OrgsService,
  ) {}

  // ── Fan-out (producers) ────────────────────────────────────────────

  /**
   * Create a notification row for every member of the org. When `tx` is
   * provided the rows commit atomically with the caller's domain change (e.g.
   * the settlement transaction) — a mission outcome can never be recorded
   * without its notifications. Returns the notified user ids so the caller can
   * publish realtime messages AFTER the transaction commits.
   */
  async fanOut(
    orgId: string,
    type: string,
    payload: Record<string, unknown>,
    tx?: Prisma.TransactionClient,
  ): Promise<string[]> {
    return this.fanOutTo({ orgId }, orgId, type, payload, tx);
  }

  /**
   * Fan out only to members holding one of the given roles (e.g. disputes go
   * to the OWNER/ADMIN decision-makers). Same atomicity contract as fanOut.
   */
  async fanOutToRoles(
    orgId: string,
    roles: MembershipRole[],
    type: string,
    payload: Record<string, unknown>,
    tx?: Prisma.TransactionClient,
  ): Promise<string[]> {
    return this.fanOutTo({ orgId, role: { in: roles } }, orgId, type, payload, tx);
  }

  /** Shared fan-out: insert one row per matching member, on the caller's tx when given. */
  private async fanOutTo(
    membershipWhere: Prisma.MembershipWhereInput,
    orgId: string,
    type: string,
    payload: Record<string, unknown>,
    tx?: Prisma.TransactionClient,
  ): Promise<string[]> {
    const client = tx ?? this.prisma;
    const members = await client.membership.findMany({
      where: membershipWhere,
      select: { userId: true },
    });
    const userIds = members.map((member) => member.userId);
    if (userIds.length === 0) return userIds;
    await client.notification.createMany({
      data: userIds.map((userId) => ({
        userId,
        orgId,
        type,
        payload: payload as Prisma.InputJsonValue,
      })),
    });
    return userIds;
  }

  /**
   * Best-effort realtime push after the domain transaction commits. One
   * `notification.created` message per recipient; the gateway routes it to the
   * user's private room.
   */
  async publish(orgId: string, type: string, userIds: string[]): Promise<void> {
    if (userIds.length === 0) return;
    await Promise.allSettled(
      userIds.map((userId) =>
        this.fabric.publishRealtime({
          type: 'notification.created',
          userId,
          orgId,
          notificationType: type,
        }),
      ),
    );
  }

  // ── Queries (consumers) ────────────────────────────────────────────

  async list(userId: string, orgId: string, query: NotificationQuery) {
    await this.orgs.assertMembership(userId, orgId);
    const where: Prisma.NotificationWhereInput = {
      userId,
      orgId,
      ...(query.unreadOnly ? { readAt: null } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.notification.count({ where }),
    ]);
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  async unreadCount(userId: string, orgId: string) {
    await this.orgs.assertMembership(userId, orgId);
    const count = await this.prisma.notification.count({
      where: { userId, orgId, readAt: null },
    });
    return { count };
  }

  /**
   * Mark specific notifications as read. The where clause is scoped to the
   * caller — a user can never mark another user's notifications (returns
   * `updated: 0` for foreign ids).
   */
  async markRead(userId: string, orgId: string, input: MarkNotificationsReadInput) {
    await this.orgs.assertMembership(userId, orgId);
    const result = await this.prisma.notification.updateMany({
      where: { id: { in: input.ids }, userId, orgId, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: result.count };
  }

  async markAllRead(userId: string, orgId: string) {
    await this.orgs.assertMembership(userId, orgId);
    const result = await this.prisma.notification.updateMany({
      where: { userId, orgId, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: result.count };
  }
}
