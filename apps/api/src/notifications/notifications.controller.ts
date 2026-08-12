import { Body, Controller, ForbiddenException, Get, Post, Query } from '@nestjs/common';
import { markNotificationsReadSchema, notificationQuerySchema } from '@aevora/contracts';
import { NotificationsService } from './notifications.service';
import { CurrentUser } from '../common/current-user.decorator';
import { ZodValidationPipe } from '../common/zod.pipe';
import type { AuthClaims } from '../auth/auth.service';

@Controller()
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('notifications')
  list(
    @CurrentUser() user: AuthClaims,
    @Query(new ZodValidationPipe(notificationQuerySchema)) query: typeof notificationQuerySchema._type,
  ) {
    const orgId = this.requireOrg(user);
    return this.notifications.list(user.sub, orgId, query);
  }

  @Get('notifications/unread-count')
  unreadCount(@CurrentUser() user: AuthClaims) {
    const orgId = this.requireOrg(user);
    return this.notifications.unreadCount(user.sub, orgId);
  }

  @Post('notifications/read')
  markRead(
    @CurrentUser() user: AuthClaims,
    @Body(new ZodValidationPipe(markNotificationsReadSchema))
    body: typeof markNotificationsReadSchema._type,
  ) {
    const orgId = this.requireOrg(user);
    return this.notifications.markRead(user.sub, orgId, body);
  }

  @Post('notifications/read-all')
  markAllRead(@CurrentUser() user: AuthClaims) {
    const orgId = this.requireOrg(user);
    return this.notifications.markAllRead(user.sub, orgId);
  }

  /** Notifications are org-scoped; a token without an org has nothing to list. */
  private requireOrg(user: AuthClaims): string {
    if (!user.orgId) {
      throw new ForbiddenException('Join an organization to receive notifications');
    }
    return user.orgId;
  }
}
