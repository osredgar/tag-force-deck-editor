import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseBanlistCsv,
  parseCardCsv,
  parseExplicitLinkedCardIds,
  parseFusionMaterialIds,
  parseRitualSpellIds,
  parseYdk,
  findCopyLimitViolations,
  removeDeckCopyLimitViolations,
  removeCopyLimitViolationsFromDecks,
  serializeBanlistCsv,
  serializeYdk,
  sortCards,
  validateDeck
} from '../public/deck-data.mjs';

test('parses and serializes YDK sections without losing card order', () => {
  const deck = parseYdk('#created by test\n#main\n123\n456\n#extra\n789\n!side\n101112\n');
  assert.deepEqual(deck, {
    main: ['123', '456'],
    extra: ['789'],
    side: ['101112']
  });
  assert.deepEqual(parseYdk(serializeYdk(deck)), deck);
});

test('rejects invalid IDs and unrecognized sections', () => {
  assert.throws(() => parseYdk('#main\nabc\n'), /código de carta inválido/);
  assert.throws(() => parseYdk('#unknown\n123\n'), /seção YDK não reconhecida/);
});

test('loads card names from comma- and semicolon-delimited CSV', () => {
  const commaCsv = parseCardCsv('id,name,description\n123,"Dark, Magician","Spellcaster"');
  const semicolonCsv = parseCardCsv('codigo;nome;descricao\n456;Dragão;Uma carta');
  assert.equal(commaCsv.get('123').name, 'Dark, Magician');
  assert.equal(commaCsv.get('123').description, 'Spellcaster');
  assert.equal(semicolonCsv.get('456').name, 'Dragão');
});

test('validates deck counts and imported forbidden/limited cards', () => {
  const main = Array.from({ length: 40 }, (_, index) => String(index + 1));
  const validDeck = {
    main,
    extra: Array.from({ length: 15 }, (_, index) => String(900 + index)),
    side: []
  };
  assert.deepEqual(validateDeck(validDeck), []);

  const banlist = parseBanlistCsv('id,status\n1,forbidden\n2,limited\n');
  const invalidDeck = {
    main: [...main, '2'],
    extra: Array(16).fill('900'),
    side: Array(16).fill('901')
  };
  assert.ok(validateDeck(invalidDeck, banlist).some((error) => error.includes('proibida')));
  assert.ok(validateDeck(invalidDeck, banlist).some((error) => error.includes('limitada a 1')));
  assert.ok(validateDeck(invalidDeck, banlist).some((error) => error.includes('máximo de 15')));
});

test('shows card names in copy-limit validation when a resolver is provided', () => {
  const deck = {
    main: [...Array.from({ length: 38 }, (_, index) => `card-${index}`), '31560081', '31560081'],
    extra: [],
    side: []
  };
  const errors = validateDeck(
    deck,
    new Map([['31560081', 0]]),
    (cardId) => cardId === '31560081' ? 'Forbidden Dragon' : `Carta #${cardId}`
  );
  assert.ok(errors.includes('Forbidden Dragon (#31560081): 2 cópias no deck; proibida.'));

  const singleCopyDeck = {
    main: [...Array.from({ length: 39 }, (_, index) => `other-${index}`), '55144522'],
    extra: [],
    side: []
  };
  assert.ok(validateDeck(
    singleCopyDeck,
    new Map([['55144522', 0]]),
    () => 'Another Forbidden Card'
  ).includes('Another Forbidden Card (#55144522): 1 cópia no deck; proibida.'));
});

test('removes only excess copies and preserves main-deck copies first', () => {
  const deck = {
    main: ['forbidden', 'limited', 'limited', ...Array.from({ length: 37 }, (_, i) => `other-${i}`)],
    extra: ['limited'],
    side: ['forbidden', 'limited']
  };
  const banlist = new Map([['forbidden', 0], ['limited', 1]]);

  assert.deepEqual(findCopyLimitViolations(deck, banlist), [
    { cardId: 'forbidden', count: 2, maxCopies: 0 },
    { cardId: 'limited', count: 4, maxCopies: 1 }
  ]);
  const result = removeDeckCopyLimitViolations(deck, banlist);
  assert.equal(result.removedCount, 5);
  assert.deepEqual(result.deck.main.filter((id) => id === 'forbidden'), []);
  assert.deepEqual(result.deck.main.filter((id) => id === 'limited'), ['limited']);
  assert.deepEqual(result.deck.extra, []);
  assert.deepEqual(result.deck.side, []);
  assert.equal(deck.main.filter((id) => id === 'forbidden').length, 1);
  assert.deepEqual(deck.extra, ['limited']);
});

test('removes all copies of the forbidden examples and keeps one of each limited card', () => {
  const deck = {
    main: [
      '12580477',
      '12580477',
      '35316708',
      '85742772',
      '85742772',
      '44095762',
      '44095762',
      ...Array.from({ length: 33 }, (_, index) => `filler-${index}`)
    ],
    extra: [],
    side: []
  };
  const banlist = new Map([
    ['12580477', 0],
    ['35316708', 0],
    ['85742772', 1],
    ['44095762', 1]
  ]);
  const result = removeDeckCopyLimitViolations(deck, banlist);

  assert.equal(result.removedCount, 5);
  assert.equal(result.deck.main.filter((id) => id === '12580477').length, 0);
  assert.equal(result.deck.main.filter((id) => id === '35316708').length, 0);
  assert.equal(result.deck.main.filter((id) => id === '85742772').length, 1);
  assert.equal(result.deck.main.filter((id) => id === '44095762').length, 1);
});

test('corrects copy-limit violations across every loaded deck', () => {
  const decks = [
    { working: { main: ['forbidden', 'forbidden'], extra: [], side: [] } },
    { working: { main: ['limited', 'limited'], extra: [], side: [] } },
    { working: { main: ['legal'], extra: [], side: [] } }
  ];
  const result = removeCopyLimitViolationsFromDecks(
    decks,
    new Map([['forbidden', 0], ['limited', 1]])
  );

  assert.deepEqual(result, { correctedDeckCount: 2, removedCount: 3 });
  assert.deepEqual(decks.map(({ working }) => working.main), [[], ['limited'], ['legal']]);
});

test('accepts Tag Force 1 main decks up to 80 cards', () => {
  const deck = {
    main: Array.from({ length: 80 }, (_, index) => String(index + 1)),
    extra: [],
    side: []
  };
  assert.deepEqual(validateDeck(deck), []);
  assert.ok(validateDeck({ ...deck, main: [...deck.main, '81'] })
    .some((error) => error.includes('permitido de 40 a 80')));
});

test('sorts cards by ATK or DEF with missing stats last', () => {
  const cards = [
    { id: '2', name: 'Beta', attack: 1600, defense: 300 },
    { id: '1', name: 'Alpha', attack: 2400, defense: 800 },
    { id: '4', name: 'Delta', attack: 1600, defense: 1200 },
    { id: '3', name: 'Gamma', attack: null, defense: null }
  ];

  assert.deepEqual(sortCards(cards, 'atk-desc').map((card) => card.name), [
    'Alpha', 'Beta', 'Delta', 'Gamma'
  ]);
  assert.deepEqual(sortCards(cards, 'atk-asc').map((card) => card.name), [
    'Beta', 'Delta', 'Alpha', 'Gamma'
  ]);
  assert.deepEqual(sortCards(cards, 'def-desc').map((card) => card.name), [
    'Delta', 'Alpha', 'Beta', 'Gamma'
  ]);
  assert.deepEqual(sortCards(cards, 'def-asc').map((card) => card.name), [
    'Beta', 'Alpha', 'Delta', 'Gamma'
  ]);
});

test('round-trips custom restrictions for passcodes and internal card IDs', () => {
  const banlist = new Map([
    ['46986414', 0],
    ['internal:3752', 2]
  ]);
  const csv = serializeBanlistCsv(banlist);

  assert.deepEqual(parseBanlistCsv(csv), banlist);
});

test('resolves named fusion materials from the card description', () => {
  const catalog = new Map([
    ['71625222', { id: '71625222', name: 'Time Wizard' }],
    ['88819587', { id: '88819587', name: 'Baby Dragon' }]
  ]);
  const fusion = {
    kind: 'monster',
    category: 'Fusão',
    description: '"Time Wizard" + "Baby Dragon"'
  };

  assert.deepEqual(parseFusionMaterialIds(fusion, catalog), ['71625222', '88819587']);
  assert.equal(parseFusionMaterialIds({
    ...fusion,
    description: '1 Dragon-Type monster + 1 Spellcaster-Type monster'
  }, catalog), null);
});

test('resolves ritual spells that explicitly name their ritual monster', () => {
  const ritualMonster = {
    id: '64631466',
    name: 'Relinquished',
    kind: 'monster',
    category: 'Ritual / Efeito'
  };
  const catalog = new Map([
    ['64631466', ritualMonster],
    ['41426869', {
      id: '41426869',
      name: 'Black Illusion Ritual',
      kind: 'spell',
      description: 'This card is used to Ritual Summon "Relinquished".'
    }],
    ['12345678', {
      id: '12345678',
      name: 'Other Ritual Spell',
      kind: 'spell',
      description: 'This card is used to Ritual Summon "Another Monster".'
    }]
  ]);

  assert.deepEqual(parseRitualSpellIds(ritualMonster, catalog), ['41426869']);
});

test('follows explicitly linked cards through fusion and ritual dependencies', () => {
  const thousandEyesRestrict = {
    id: '63519819',
    name: 'Thousand-Eyes Restrict',
    kind: 'monster',
    category: 'Fusão / Efeito',
    description: '"Relinquished" + "Thousand-Eyes Idol"'
  };
  const relinquished = {
    id: '64631466',
    name: 'Relinquished',
    kind: 'monster',
    category: 'Ritual / Efeito'
  };
  const catalog = new Map([
    ['63519819', thousandEyesRestrict],
    ['64631466', relinquished],
    ['27125110', { id: '27125110', name: 'Thousand-Eyes Idol', kind: 'monster' }],
    ['41426869', {
      id: '41426869',
      name: 'Black Illusion Ritual',
      kind: 'spell',
      description: 'This card is used to Ritual Summon "Relinquished".'
    }]
  ]);

  assert.deepEqual(
    parseExplicitLinkedCardIds(thousandEyesRestrict, catalog),
    ['64631466', '41426869', '27125110']
  );
});
