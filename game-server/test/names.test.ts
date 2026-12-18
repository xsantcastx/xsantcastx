/**
 * Names and chat lines from the network (found by the studio's security fuzzer, 2026-12-18):
 * a name cut at 16 characters must not end in a space or split an emoji, and half an emoji
 * (a lone surrogate) never reaches other players.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanName } from '../../src/app/warfare/sim/protocol';
import { cleanChat } from '../../src/app/warfare/sim/chat';

test('a name cut at 16 characters never ends in a space', () => {
  assert.equal(cleanName('abcdefghijklmno pqrst'), 'abcdefghijklmno');
});

test('a name is cut by characters, never through an emoji', () => {
  const n = cleanName('\u{1F525}'.repeat(20))!;
  assert.equal(Array.from(n).length, 16);
  assert.equal(n, '\u{1F525}'.repeat(16));
});

test('half an emoji is dropped from names and chat lines', () => {
  assert.equal(cleanName('Rook \ud83d'), 'Rook');
  assert.equal(cleanChat('hello \udc00 there'), 'hello there');
  assert.equal(cleanChat('fire \u{1F525}'), 'fire \u{1F525}');
});
