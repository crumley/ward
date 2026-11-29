// The qmd adapter's pure parts (design/0095-record-search/): the index a
// workspace's record lives in, and the keyword query a term becomes.
import { expect, test } from 'bun:test';
import { indexName, keywordQuery } from '../../src/search/qmd.ts';

test('a workspace index is named by its immutable id', () => {
  expect(indexName('6d54daf4-f54f-40c2-b0fd-7547c8da248b')).toBe(
    'ward-6d54daf4-f54f-40c2-b0fd-7547c8da248b',
  );
});

test('a hyphen joining two words becomes a space; a token-leading exclusion stays', () => {
  expect(keywordQuery('session-restart')).toBe('session restart');
  expect(keywordQuery('ansible-lint stub-collection')).toBe('ansible lint stub collection');
  expect(keywordQuery('restart -tmux')).toBe('restart -tmux');
  expect(keywordQuery('f5t54')).toBe('f5t54');
});
