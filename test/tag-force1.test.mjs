import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTagForce1CardCatalog,
  parseTagForce1Decks,
  parseTagForce1GameOriginalBanlist,
  parseTagForce1RecipeDeck
} from '../public/tag-force1.mjs';

function setUint32(bytes, offset, value) {
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint32(offset, value, true);
}

function setUint16(bytes, offset, value) {
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint16(offset, value, true);
}

function makeGameOriginalModule() {
  const dataOffset = 0x100;
  const namesOffset = 0x300;
  const sectionOffset = 0x400;
  const dataSize = 452;
  const sectionCount = 3;
  const bytes = new Uint8Array(sectionOffset + sectionCount * 40);
  bytes.set([0x7f, 0x45, 0x4c, 0x46, 1, 1], 0);
  setUint16(bytes, 18, 8);
  setUint32(bytes, 32, sectionOffset);
  setUint16(bytes, 46, 40);
  setUint16(bytes, 48, sectionCount);
  setUint16(bytes, 50, 2);

  const sectionNames = new TextEncoder().encode('\0.data\0.shstrtab\0');
  bytes.set(sectionNames, namesOffset);
  const view = new DataView(bytes.buffer);
  view.setUint32(sectionOffset + 40, 1, true);
  view.setUint32(sectionOffset + 44, 1, true);
  view.setUint32(sectionOffset + 56, dataOffset, true);
  view.setUint32(sectionOffset + 60, dataSize, true);
  view.setUint32(sectionOffset + 80, 7, true);
  view.setUint32(sectionOffset + 84, 3, true);
  view.setUint32(sectionOffset + 96, namesOffset, true);
  view.setUint32(sectionOffset + 100, sectionNames.length, true);

  for (let index = 0; index < 28; index += 1) {
    view.setUint32(dataOffset + 80 + index * 4, 4007 + index, true);
  }
  for (let index = 0; index < 65; index += 1) {
    view.setUint16(dataOffset + 192 + index * 4, 4200 + index, true);
    view.setUint16(dataOffset + 194 + index * 4, index % 2 + 1, true);
  }
  return bytes;
}

function encodeUtf16Le(text) {
  const bytes = new Uint8Array(text.length * 2);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < text.length; index += 1) {
    view.setUint16(index * 2, text.charCodeAt(index), true);
  }
  return bytes;
}

function makeStringTable(strings) {
  const encoded = strings.map((text) => encodeUtf16Le(`${text}\0`));
  const tableOffset = 12;
  const stringBase = tableOffset + strings.length * 4;
  const bytes = new Uint8Array(stringBase + encoded.reduce((size, value) => size + value.length, 0));
  setUint32(bytes, 0, strings.length);
  setUint32(bytes, 4, tableOffset);
  setUint32(bytes, 8, stringBase);

  let offset = 0;
  for (const [index, value] of encoded.entries()) {
    setUint32(bytes, tableOffset + index * 4, offset);
    bytes.set(value, stringBase + offset);
    offset += value.length;
  }
  return bytes;
}

function makeEhp(members) {
  const count = members.length;
  const headerSize = 16 + count * 8;
  const namesSize = members.reduce(
    (size, [name]) => size + new TextEncoder().encode(name).length + 5,
    0
  );
  const dataSize = members.reduce((size, [, data]) => size + data.length, 0);
  const bytes = new Uint8Array(headerSize + namesSize + dataSize);
  bytes.set([0x45, 0x48, 0x50, 0x03], 0);
  setUint32(bytes, 4, bytes.length);
  bytes.set([0x4e, 0x4f, 0x54, 0x20], 8);
  setUint32(bytes, 12, count);

  let nameOffset = headerSize;
  let dataOffset = headerSize + namesSize;
  for (const [index, [name, data]] of members.entries()) {
    const nameBytes = new TextEncoder().encode(name);
    setUint32(bytes, 16 + index * 8, nameOffset);
    setUint32(bytes, 20 + index * 8, dataOffset);
    bytes.set(nameBytes, nameOffset);
    nameOffset += nameBytes.length;
    bytes[nameOffset] = 0;
    nameOffset += 1;
    setUint32(bytes, nameOffset, data.length);
    nameOffset += 4;
    bytes.set(data, dataOffset);
    dataOffset += data.length;
  }
  return bytes;
}

function makeCardInfo(cards) {
  const rowCount = cards.length + 1;
  const properties = new Uint8Array(rowCount * 8);
  const indexes = new Uint8Array((rowCount + 1) * 8);
  const passes = new Uint8Array(rowCount * 4);
  const genres = new Uint8Array(rowCount * 6);
  const internalIds = new Uint8Array((6958 - 4000) * 2);
  const names = [];
  const descriptions = [];
  let nameOffset = 0;
  let descriptionOffset = 0;

  for (const [index, card] of cards.entries()) {
    const row = index + 1;
    const word0 = card.internalId
      | (((card.attack ?? 0) / 10) << 13)
      | (((card.defense ?? 0) / 10) << 22);
    const word1 = card.category
      | ((card.attribute || 0) << 4)
      | ((card.level || 0) << 8)
      | ((card.icon || 0) << 12)
      | ((card.race || 0) << 15);
    const view = new DataView(properties.buffer);
    view.setUint32(row * 8, word0, true);
    view.setUint32(row * 8 + 4, word1, true);
    new DataView(internalIds.buffer).setUint16(
      (card.internalId - 4000) * 2,
      row,
      true
    );
    setUint32(indexes, row * 8, nameOffset);
    setUint32(indexes, row * 8 + 4, descriptionOffset);
    new DataView(passes.buffer).setUint32(row * 4, card.passcode || 0, true);

    const name = encodeUtf16Le(`${card.name}\0`);
    const description = encodeUtf16Le(`${card.description}\0`);
    names.push(name);
    descriptions.push(description);
    nameOffset += name.length;
    descriptionOffset += description.length;
  }

  const nameBytes = new Uint8Array(names.reduce((size, value) => size + value.length, 0));
  const descriptionBytes = new Uint8Array(
    descriptions.reduce((size, value) => size + value.length, 0)
  );
  let offset = 0;
  for (const value of names) {
    nameBytes.set(value, offset);
    offset += value.length;
  }
  offset = 0;
  for (const value of descriptions) {
    descriptionBytes.set(value, offset);
    offset += value.length;
  }

  return new Map([
    ['card_prop.bin', properties],
    ['card_indx_e.bin', indexes],
    ['card_name_e.bin', nameBytes],
    ['card_desc_e.bin', descriptionBytes],
    ['card_genre.bin', genres],
    ['card_pass.bin', passes],
    ['card_intid.bin', internalIds]
  ]);
}

function makeRecipeDeck(main, extra = [], side = []) {
  const bytes = new Uint8Array(14 + (main.length + extra.length + side.length) * 2);
  const view = new DataView(bytes.buffer);
  let offset = 8;
  for (const cards of [main, extra, side]) {
    view.setUint16(offset, cards.length, true);
    offset += 2;
    for (const cardId of cards) {
      view.setUint16(offset, cardId, true);
      offset += 2;
    }
  }
  return bytes;
}

function makeNpcDeck(main, extra = [], side = []) {
  const bytes = new Uint8Array(14 + (main.length + extra.length + side.length) * 2);
  const view = new DataView(bytes.buffer);
  let offset = 8;
  for (const cards of [main, extra, side]) {
    view.setUint16(offset, cards.length, true);
    offset += 2;
    for (const cardId of cards) {
      view.setUint16(offset, cardId, true);
      offset += 2;
    }
  }
  return bytes;
}

test('decodes Tag Force 1 card properties and UTF-16 descriptions', () => {
  const cards = parseTagForce1CardCatalog(makeCardInfo([
    {
      internalId: 4007,
      passcode: 89631139,
      name: 'Blue-Eyes White Dragon',
      description: 'A powerful dragon.',
      category: 0,
      attribute: 1,
      level: 8,
      race: 1,
      attack: 3000,
      defense: 2500
    },
    {
      internalId: 4802,
      passcode: 41426869,
      name: 'Black Illusion Ritual',
      description: 'Ritual Spell Card.',
      category: 13,
      attribute: 8,
      icon: 6,
      race: 22
    },
    {
      internalId: 4887,
      passcode: 44095762,
      name: 'Mirror Force',
      description: 'Trap Card.',
      category: 14,
      attribute: 9,
      icon: 1,
      race: 23
    }
  ]));

  assert.deepEqual(
    (({ internalId, name, kind, category, attribute, level, race, attack, defense, description }) => ({
      internalId, name, kind, category, attribute, level, race, attack, defense, description
    }))(cards.get('89631139')),
    {
      internalId: 4007,
      name: 'Blue-Eyes White Dragon',
      kind: 'monster',
      category: 'Normal',
      attribute: 'Luz',
      level: 8,
      race: 'Dragão',
      attack: 3000,
      defense: 2500,
      description: 'A powerful dragon.'
    }
  );
  assert.equal(cards.get('89631139').catalogIndex, 1);
  assert.equal(cards.get('41426869').category, 'Ritual');
  assert.equal(cards.get('44095762').category, 'Contra-ataque');
});

test('reads the Game Original restrictions embedded in the Tag Force 1 ISO module', () => {
  const restrictions = parseTagForce1GameOriginalBanlist(makeGameOriginalModule());
  assert.equal(restrictions.size, 93);
  assert.equal(restrictions.get('internal:4007'), 0);
  assert.equal(restrictions.get('internal:4200'), 1);
  assert.equal(restrictions.get('internal:4201'), 2);
});

test('rejects invalid restriction records in the Tag Force 1 ISO module', () => {
  const bytes = makeGameOriginalModule();
  new DataView(bytes.buffer).setUint32(0x100 + 80, 4006, true);
  assert.throws(() => parseTagForce1GameOriginalBanlist(bytes), /ID de carta inválido/);
});

test('reads embedded recipe cards in main, Fusion, and Side order', () => {
  assert.deepEqual(
    parseTagForce1RecipeDeck(makeRecipeDeck([4007, 4010], [4022], [4075]), 'teste'),
    {
      main: [4007, 4010],
      extra: [4022],
      side: [4075]
    }
  );
  assert.equal(
    parseTagForce1RecipeDeck(makeRecipeDeck([4007], Array(18).fill(4010)), 'receita com Fusão longa').extra.length,
    18
  );
});

test('loads named recipes from BOOT and NPC recipe members', () => {
  const cards = parseTagForce1CardCatalog(makeCardInfo([
    {
      internalId: 4007,
      passcode: 89631139,
      name: 'Blue-Eyes White Dragon',
      description: '',
      category: 0,
      attribute: 1,
      level: 8,
      race: 1,
      attack: 3000,
      defense: 2500
    }
  ]));
  const archive = makeEhp([
    ['RCP000.ydc', makeRecipeDeck([4007, 4999])],
    ['recipe_name_e.bin', makeStringTable(['Personal Deck'])]
  ]);
  const boot = new Uint8Array(0x80 + archive.length);
  boot.set(archive, 0x80);
  const { decks, unresolvedCardIds } = parseTagForce1Decks(
    boot,
    new Map([['vwxyz.ydc', makeNpcDeck([4007], [4075], [4022])]]),
    cards
  );

  assert.equal(decks.length, 2);
  assert.deepEqual(unresolvedCardIds, [4999, 4075, 4022]);
  assert.deepEqual(
    decks.map(({ duelist, name, main, extra, side }) => ({
      duelist,
      name,
      main,
      extra,
      side
    })),
    [
      {
        duelist: 'Receitas do jogo',
        name: 'Personal Deck',
        main: ['89631139', 'internal:4999'],
        extra: [],
        side: []
      },
      {
        duelist: 'Decks NPC',
        name: 'Vwxyz',
        main: ['89631139'],
        extra: ['internal:4075'],
        side: ['internal:4022']
      }
    ]
  );
});
