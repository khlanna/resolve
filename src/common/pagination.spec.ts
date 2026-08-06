import { BadRequestException } from '@nestjs/common';
import {
  DEFAULT_LIMIT,
  MAX_LIMIT,
  paginateOffset,
  parseOffsetPageParams,
} from './pagination';

describe('parseOffsetPageParams', () => {
  it('defaults to limit 50, offset 0 when unset', () => {
    expect(parseOffsetPageParams({})).toEqual({ limit: DEFAULT_LIMIT, offset: 0 });
  });

  it('parses valid limit and offset', () => {
    expect(parseOffsetPageParams({ limit: '10', offset: '20' })).toEqual({
      limit: 10,
      offset: 20,
    });
  });

  it('caps limit at the max', () => {
    expect(parseOffsetPageParams({ limit: '9999' }).limit).toBe(MAX_LIMIT);
  });

  it('accepts limit exactly at the max', () => {
    expect(parseOffsetPageParams({ limit: String(MAX_LIMIT) }).limit).toBe(MAX_LIMIT);
  });

  it('accepts offset 0 explicitly', () => {
    expect(parseOffsetPageParams({ offset: '0' }).offset).toBe(0);
  });

  it.each([['0'], ['-1'], ['1.5'], ['abc'], ['']])(
    'rejects invalid limit %p',
    (limit) => {
      expect(() => parseOffsetPageParams({ limit })).toThrow(BadRequestException);
    },
  );

  it.each([['-1'], ['1.5'], ['abc'], ['']])('rejects invalid offset %p', (offset) => {
    expect(() => parseOffsetPageParams({ offset })).toThrow(BadRequestException);
  });
});

describe('paginateOffset', () => {
  const items = Array.from({ length: 10 }, (_, i) => i);

  it('slices the requested window and reports total', () => {
    const page = paginateOffset(items, { limit: 3, offset: 2 });
    expect(page).toEqual({ items: [2, 3, 4], total: 10, limit: 3, offset: 2 });
  });

  it('returns an empty page when offset is beyond the collection', () => {
    const page = paginateOffset(items, { limit: 5, offset: 100 });
    expect(page).toEqual({ items: [], total: 10, limit: 5, offset: 100 });
  });

  it('returns an empty page for an empty collection', () => {
    const page = paginateOffset([], { limit: 50, offset: 0 });
    expect(page).toEqual({ items: [], total: 0, limit: 50, offset: 0 });
  });

  it('truncates the final page when limit exceeds remaining items', () => {
    const page = paginateOffset(items, { limit: 50, offset: 8 });
    expect(page.items).toEqual([8, 9]);
    expect(page.total).toBe(10);
  });
});
