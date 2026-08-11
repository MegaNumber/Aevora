import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** Mark a route (or controller) as publicly accessible — no bearer token required. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
