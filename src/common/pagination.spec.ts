import { BadRequestException } from '@nestjs/common';
import {
  DEFAULT_PAGE_LIMIT,
  MAX_PAGE_LIMIT,
  parseOffsetPagination,
} from './pagination';

describe('parseOffsetPagination', () => {
  it('defaults limit and offset when neither is given', () => {
    expect(parseOffsetPagination({})).toEqual({
      limit: DEFAULT_PAGE_LIMIT,
      offset: 0,
    });
  });

  it('accepts a valid limit and offset', () => {
    expect(parseOffsetPagination({ limit: '10', offset: '20' })).toEqual({
      limit: 10,
      offset: 20,
    });
  });

  it('clamps a limit above the max down to MAX_PAGE_LIMIT', () => {
    expect(parseOffsetPagination({ limit: String(MAX_PAGE_LIMIT + 100) })).toEqual({
      limit: MAX_PAGE_LIMIT,
      offset: 0,
    });
  });

  it.each(['0', '-1', 'abc', '1.5'])(
    'rejects a non-positive-integer limit (%s)',
    (limit) => {
      expect(() => parseOffsetPagination({ limit })).toThrow(
        BadRequestException,
      );
    },
  );

  it.each(['-1', 'abc', '1.5'])(
    'rejects a negative or non-integer offset (%s)',
    (offset) => {
      expect(() => parseOffsetPagination({ offset })).toThrow(
        BadRequestException,
      );
    },
  );

  it('accepts an offset of 0', () => {
    expect(parseOffsetPagination({ offset: '0' })).toEqual({
      limit: DEFAULT_PAGE_LIMIT,
      offset: 0,
    });
  });
});
