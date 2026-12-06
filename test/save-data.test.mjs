import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTagForce1UsSave,
  patchTagForce1UsSave
} from '../public/save-data.mjs';

const saveSize = 0x10000;
const deckOffset = 0x4820;
const inventoryOffset = 0x1558;
const playerNameOffset = 0x4b76;
const userRecipeOffset = 0x6060;
const userRecipeStride = 0x15c;

function makeSave() {
  const bytes = new Uint8Array(saveSize);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x10002, true);
  view.setUint32(deckOffset, 2, true);
  view.setUint16(deckOffset + 0x0c, 101, true);
  view.setUint16(deckOffset + 0x0e, 102, true);
  view.setUint32(deckOffset + 4, 1, true);
  view.setUint16(deckOffset + 0xac, 201, true);
  view.setUint32(deckOffset + 8, 1, true);
  view.setUint16(deckOffset + 0xca, 301, true);
  view.setUint16(0x4936, 'D'.charCodeAt(0), true);
  view.setUint16(0x4938, 'e'.charCodeAt(0), true);
  return bytes;
}

function makeCardCatalog() {
  return new Map([
    ['89631139', { id: '89631139', internalId: 4007, catalogIndex: 1 }],
    ['internal:4802', { id: 'internal:4802', internalId: 4802, catalogIndex: 2 }],
    ['internal:4887', { id: 'internal:4887', internalId: 4887, catalogIndex: 3 }]
  ]);
}

test('reads and patches Tag Force 1 save sections without swapping Side and Fusion', () => {
  const original = makeSave();
  const view = new DataView(original.buffer);
  view.setUint32(deckOffset + 4, 2, true);
  view.setUint16(deckOffset + 0xac, 201, true);
  view.setUint16(deckOffset + 0xae, 202, true);
  view.setUint32(deckOffset + 8, 1, true);
  view.setUint16(deckOffset + 0xca, 301, true);

  assert.deepEqual(parseTagForce1UsSave(original).deck, {
    main: [101, 102],
    extra: [301],
    side: [201, 202]
  });

  const patched = patchTagForce1UsSave(original, {
    main: ['internal:401'],
    extra: ['internal:501', 'internal:502'],
    side: ['internal:601']
  }, new Map());
  const patchedView = new DataView(patched.buffer);
  assert.equal(patchedView.getUint32(deckOffset + 4, true), 1);
  assert.equal(patchedView.getUint32(deckOffset + 8, true), 2);
  assert.deepEqual(parseTagForce1UsSave(patched).deck, {
    main: [401],
    extra: [501, 502],
    side: [601]
  });
});

test('loads and patches named user recipes without changing other DATA0 data', () => {
  const original = makeSave();
  const view = new DataView(original.buffer);
  const recordOffset = userRecipeOffset + 2 * userRecipeStride;
  const name = 'Receita teste';
  for (let index = 0; index < name.length; index += 1) {
    view.setUint16(recordOffset + index * 2, name.charCodeAt(index), true);
  }
  view.setUint32(recordOffset + 0x50, 2, true);
  view.setUint32(recordOffset + 0x54, 1, true);
  view.setUint32(recordOffset + 0x58, 1, true);
  view.setUint16(recordOffset + 0x5c, 501, true);
  view.setUint16(recordOffset + 0x5e, 502, true);
  view.setUint16(recordOffset + 0xfc, 601, true);
  view.setUint16(recordOffset + 0x11a, 701, true);

  assert.deepEqual(parseTagForce1UsSave(original).userRecipes, [{
    index: 2,
    name,
    deck: {
      main: [501, 502],
      extra: [701],
      side: [601]
    }
  }]);

  const patched = patchTagForce1UsSave(
    original,
    { main: ['internal:101'], extra: [], side: [] },
    new Map(),
    null,
    [{
      index: 2,
      deck: {
        main: ['internal:503'],
        extra: ['internal:702', 'internal:703'],
        side: []
      }
    }]
  );
  const updated = parseTagForce1UsSave(patched).userRecipes[0];
  assert.deepEqual(updated, {
    index: 2,
    name,
    deck: {
      main: [503],
      extra: [702, 703],
      side: []
    }
  });
  assert.equal(view.getUint32(recordOffset + 0x50, true), 2);
  assert.equal(new DataView(patched.buffer).getUint32(recordOffset + 0x50, true), 1);
  assert.equal(new DataView(patched.buffer).getUint32(recordOffset + 0x54, true), 0);
  assert.equal(new DataView(patched.buffer).getUint32(recordOffset + 0x58, true), 2);
});

test('reads the active Tag Force 1 restrictions from inventory records', () => {
  const original = makeSave();
  const view = new DataView(original.buffer);
  view.setUint8(inventoryOffset + 1 * 4 + 2, 0xa1);
  view.setUint8(inventoryOffset + 2 * 4 + 2, 0xb2);
  view.setUint8(inventoryOffset + 3 * 4 + 2, 0xc3);

  const parsed = parseTagForce1UsSave(original, makeCardCatalog());
  assert.deepEqual([...parsed.banlist], [
    ['89631139', 1],
    ['internal:4802', 2]
  ]);
});

test('applies a custom banlist to DATA0 while preserving inventory flags', () => {
  const original = makeSave();
  const view = new DataView(original.buffer);
  view.setUint8(inventoryOffset + 1 * 4 + 2, 0xa1);
  view.setUint8(inventoryOffset + 2 * 4 + 2, 0xb2);
  view.setUint8(inventoryOffset + 3 * 4 + 2, 0xc0);
  const catalog = makeCardCatalog();
  const patched = patchTagForce1UsSave(
    original,
    { main: ['internal:101'], extra: [], side: [] },
    catalog,
    {
      entries: new Map([
        ['89631139', 0],
        ['internal:4802', 2]
      ]),
      name: 'Lista de teste'
    }
  );
  const patchedView = new DataView(patched.buffer);
  const parsed = parseTagForce1UsSave(patched, catalog);

  assert.equal(patchedView.getUint8(inventoryOffset + 1 * 4 + 2), 0xa0);
  assert.equal(patchedView.getUint8(inventoryOffset + 2 * 4 + 2), 0xb2);
  assert.equal(patchedView.getUint8(inventoryOffset + 3 * 4 + 2), 0xc3);
  assert.deepEqual([...parsed.banlist], [
    ['89631139', 0],
    ['internal:4802', 2]
  ]);
  assert.equal(parsed.banlistName, 'Lista de teste');
  assert.equal(new DataView(patched.buffer).getUint16(playerNameOffset, true), 'L'.charCodeAt(0));
  assert.equal(original[inventoryOffset + 1 * 4 + 2], 0xa1);
});

test('reads and patches the Tag Force 1 US player deck with its 80-card main-deck capacity', () => {
  const original = makeSave();
  const nextDeck = {
    main: Array.from({ length: 80 }, (_, index) => `internal:${index + 1}`),
    extra: [],
    side: []
  };
  const patched = patchTagForce1UsSave(original, nextDeck, new Map());

  assert.equal(parseTagForce1UsSave(patched).deck.main.length, 80);
  assert.equal(new DataView(original.buffer).getUint32(deckOffset, true), 2);
  assert.throws(() => patchTagForce1UsSave(original, {
    main: [...nextDeck.main, 'internal:81'],
    extra: [],
    side: []
  }, new Map()), /máximo 80/);
});

test('patches deck lists in a copy and preserves the uploaded DATA0', () => {
  const original = makeSave();
  const nextDeck = {
    main: Array.from({ length: 40 }, (_, index) => `internal:${index + 1}`),
    extra: ['internal:201'],
    side: ['internal:301']
  };
  const patched = patchTagForce1UsSave(original, nextDeck, new Map());
  const parsed = parseTagForce1UsSave(patched);
  const view = new DataView(patched.buffer);

  assert.equal(view.getUint32(deckOffset, true), 40);
  assert.equal(view.getUint32(deckOffset + 4, true), 1);
  assert.equal(view.getUint32(deckOffset + 8, true), 1);
  assert.equal(view.getUint16(deckOffset + 0x0c, true), 1);
  assert.equal(view.getUint16(deckOffset + 0x0e, true), 2);
  assert.deepEqual(parsed.deck.main, Array.from({ length: 40 }, (_, index) => index + 1));
  assert.deepEqual(parsed.deck.extra, [201]);
  assert.deepEqual(parsed.deck.side, [301]);
  assert.equal(new DataView(original.buffer).getUint32(deckOffset, true), 2);
  assert.equal(original[0x1000], patched[0x1000]);
});

test('rejects encrypted, wrong-version and malformed DATA0 files', () => {
  assert.throws(() => parseTagForce1UsSave(new Uint8Array(saveSize + 16)), /criptografado/);
  assert.throws(() => parseTagForce1UsSave(new Uint8Array(saveSize - 1)), /Tamanho de DATA0/);

  const wrongVersion = makeSave();
  new DataView(wrongVersion.buffer).setUint32(0, 0x30000, true);
  assert.throws(() => parseTagForce1UsSave(wrongVersion), /Tag Force 1 US/);

  const invalidCount = makeSave();
  new DataView(invalidCount.buffer).setUint32(deckOffset, 81, true);
  assert.throws(() => parseTagForce1UsSave(invalidCount), /Contagem inválida/);
});

test('rejects invalid IDs and more than three copies when patching', () => {
  const save = makeSave();
  assert.throws(() => patchTagForce1UsSave(save, {
    main: Array(40).fill('missing'),
    extra: [],
    side: []
  }, new Map()), /não tem um ID interno/);

  assert.throws(() => patchTagForce1UsSave(save, {
    main: Array(40).fill('internal:12'),
    extra: [],
    side: []
  }, new Map()), /excede o limite/);
});
