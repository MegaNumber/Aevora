import { SetMetadata } from '@nestjs/common';
import type { MembershipRole } from '@aevora/domain';

export const ROLES_KEY = 'roles';

/** Require one of the given organization roles on the route. */
export const Roles = (...roles: MembershipRole[]) => SetMetadata(ROLES_KEY, roles);
