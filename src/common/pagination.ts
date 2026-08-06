import { BadRequestException } from '@nestjs/common';

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;

/**
 * Common shape shared by every pagination strategy's result, so callers that
 * only care about `items`/`limit` don't need to know which strategy produced
 * a page. Offset pagination adds `offset`/`total` below; a future cursor
 * strategy would add its own `cursor`/`nextCursor` fields to this same base.
 */
export interface Page<T> {
  items: T[];
  limit: number;
}

export interface OffsetPageParams {
  limit: number;
  offset: number;
}

export interface OffsetPage<T> extends Page<T> {
  offset: number;
  total: number;
}

export function parseOffsetPageParams(query: {
  limit?: string;
  offset?: string;
}): OffsetPageParams {
  return {
    limit: parseBound('limit', query.limit, DEFAULT_LIMIT, 1, MAX_LIMIT),
    offset: parseBound('offset', query.offset, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

export function paginateOffset<T>(items: T[], params: OffsetPageParams): OffsetPage<T> {
  return {
    items: items.slice(params.offset, params.offset + params.limit),
    total: items.length,
    limit: params.limit,
    offset: params.offset,
  };
}

function parseBound(
  name: string,
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === undefined) return fallback;
  const n = raw.trim() === '' ? NaN : Number(raw);
  if (!Number.isInteger(n)) {
    throw new BadRequestException(`${name} must be an integer`);
  }
  if (n < min) {
    throw new BadRequestException(`${name} must be >= ${min}`);
  }
  return Math.min(n, max);
}
