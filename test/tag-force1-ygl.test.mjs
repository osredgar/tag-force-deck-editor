import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTagForce1Ygl,
  serializeTagForce1Ygl
} from '../public/tag-force1-ygl.mjs';

const catalog = new Map([
  ['89631139', { id: '89631139', internalId: 4007 }],
  ['internal:4802', { id: 'internal:4802', internalId: 4802 }]
]);

test('round-trips Tag Force 1 YGL names and restriction entries', () => {
  const restrictions = new Map([
    ['89631139', 0],
    ['internal:4802', 2],
    ['internal:4887', 3]
  ]);
  const encoded = serializeTagForce1Ygl('Lista de teste', restrictions, catalog, 0x4998);
  const parsed = parseTagForce1Ygl(encoded);

  assert.equal(parsed.name, 'Lista de teste');
  assert.deepEqual([...parsed.restrictions], [
    ['internal:4007', 0],
    ['internal:4802', 2]
  ]);
  assert.equal(parsed.names.length, 6);
  assert.ok(parsed.names.every((name) => name === 'Lista de teste'));
});

test('round-trips an empty YGL list', () => {
  const parsed = parseTagForce1Ygl(
    serializeTagForce1Ygl('Lista vazia', new Map(), catalog, 0x4998)
  );
  assert.equal(parsed.name, 'Lista vazia');
  assert.equal(parsed.restrictions.size, 0);
});

test('rejects invalid checksums and unsupported restrictions when encoding', () => {
  const valid = serializeTagForce1Ygl(
    'Lista de teste',
    new Map([['89631139', 1]]),
    catalog,
    0x4998
  );
  valid[valid.length - 1] ^= 1;
  assert.throws(() => parseTagForce1Ygl(valid), /Checksum externo inválido/);
  assert.throws(
    () => serializeTagForce1Ygl('Lista de teste', new Map([['89631139', 4]]), catalog),
    /Limite inválido/
  );
});

test('rejects duplicate internal cards and names too long for the game save', () => {
  assert.throws(
    () => serializeTagForce1Ygl(
      'Lista de teste',
      new Map([['89631139', 0], ['internal:4007', 1]]),
      catalog
    ),
    /aparece mais de uma vez/
  );
  assert.throws(
    () => serializeTagForce1Ygl('x'.repeat(64), new Map(), catalog),
    /63 caracteres/
  );
  assert.throws(
    () => serializeTagForce1Ygl(
      'Lista de teste',
      new Map([['internal:4887', 1]]),
      catalog
    ),
    /não tem um ID interno válido/
  );
});
