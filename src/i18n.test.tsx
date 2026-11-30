import { expect, test } from 'vitest';
import { copy } from './i18n';

test('both languages have the same keys in the same order', () => {
  const keys = (value: unknown, path = ''): string[] =>
    value && typeof value === 'object'
      ? Object.entries(value).flatMap(([key, inner]) => [
          `${path}${key}`,
          ...(Array.isArray(inner) ? [] : keys(inner, `${path}${key}.`)),
        ])
      : [];
  expect(Object.keys(copy)).toEqual(['en', 'sk']);
  expect(keys(copy.sk)).toEqual(keys(copy.en));
});
