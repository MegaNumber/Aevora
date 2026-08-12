import type { NotificationDto } from './types';

const TYPE_TITLES: Record<string, string> = {
  'mission.succeeded': 'Mission succeeded',
  'mission.failed': 'Mission failed',
  'mission.cancelled': 'Mission cancelled',
  'dispute.raised': 'Dispute raised',
  'dispute.resolved': 'Dispute resolved',
  'evaluation.submitted': 'Evaluation submitted',
};

/** Human-readable headline for a notification type. */
export function notificationTitle(notification: NotificationDto): string {
  return TYPE_TITLES[notification.type] ?? notification.type;
}

/** Detail line: prefers the mission title carried in the payload. */
export function notificationDetail(notification: NotificationDto): string {
  const title = notification.payload?.title;
  if (typeof title === 'string' && title.length > 0) return title;
  if (notification.payload?.missionId) return `Mission ${notification.payload.missionId}`;
  return notification.type;
}
