import { BadRequestException } from '@nestjs/common';

export const DEFAULT_PAGE_LIMIT = 50;
export const MAX_PAGE_LIMIT = 200;

// Shared response envelope: any pagination strategy (offset, cursor, ...)
// returns `items` plus its own strategy-specific metadata alongside these.
export interface PaginatedResult<T> {
  items: T[];
  limit: number;
}

export interface OffsetPaginationParams {
  limit: number;
  offset: number;
}

export interface OffsetPaginatedResult<T> extends PaginatedResult<T> {
  total: number;
  offset: number;
}

// Query strings arrive untyped, so validation happens here at the boundary.
export function parseOffsetPagination(raw: {
  limit?: string;
  offset?: string;
}): OffsetPaginationParams {
  let limit = DEFAULT_PAGE_LIMIT;
  if (raw.limit !== undefined) {
    const n = Number(raw.limit);
    if (!Number.isInteger(n) || n < 1) {
      throw new BadRequestException('limit must be a positive integer');
    }
    limit = Math.min(n, MAX_PAGE_LIMIT);
  }

  let offset = 0;
  if (raw.offset !== undefined) {
    const n = Number(raw.offset);
    if (!Number.isInteger(n) || n < 0) {
      throw new BadRequestException('offset must be a non-negative integer');
    }
    offset = n;
  }

  return { limit, offset };
}
