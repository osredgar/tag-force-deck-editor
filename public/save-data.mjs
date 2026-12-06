const SAVE_SIZE = 0x10000;
const SAVE_VERSION = 0x10002;
const DECK_OFFSET = 0x4820;
const DECK_NAME_OFFSET = 0x4936;
const PLAYER_NAME_OFFSET = 0x4b76;
const INVENTORY_OFFSET = 0x1558;
const INVENTORY_CAPACITY = 2600;
const USER_RECIPE_OFFSET = 0x6060;
const USER_RECIPE_COUNT = 32;
const USER_RECIPE_STRIDE = 0x15c;
const USER_RECIPE_SECTIONS = [
  { section: 'main', countOffset: 0x50, cardsOffset: 0x5c, capacity: 80, max: 80 },
  { section: 'side', countOffset: 0x54, cardsOffset: 0xfc, capacity: 15, max: 15 },
  { section: 'extra', countOffset: 0x58, cardsOffset: 0x11a, capacity: 15, max: 15 }
];
const DECK_LISTS = [
  { section: 'main', countOffset: 0, cardsOffset: 0x0c, capacity: 80, max: 80 },
  { section: 'side', countOffset: 4, cardsOffset: 0xac, capacity: 15, max: 15 },
  { section: 'extra', countOffset: 8, cardsOffset: 0xca, capacity: 31, max: 15 }
];

function asBytes(input) {
  if (input instanceof Uint8Array) {
    return input;
  }
  if (input instanceof ArrayBuffer) {
    return new Uint8Array(input);
  }
  throw new TypeError('DATA0 precisa ser um Uint8Array ou ArrayBuffer.');
}

function decodeDeckName(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const characters = [];
  for (let offset = DECK_NAME_OFFSET; offset < DECK_NAME_OFFSET + 64; offset += 2) {
    const code = view.getUint16(offset, true);
    if (code === 0) {
      break;
    }
    characters.push(code);
  }
  return String.fromCharCode(...characters);
}

function decodePlayerName(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const characters = [];
  for (let index = 0; index < 64; index += 1) {
    const code = view.getUint16(PLAYER_NAME_OFFSET + index * 2, true);
    if (code === 0) {
      break;
    }
    characters.push(code);
  }
  return String.fromCharCode(...characters);
}

function decodeUserRecipeName(bytes, offset) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const characters = [];
  for (let index = 0; index < 32; index += 1) {
    const code = view.getUint16(offset + index * 2, true);
    if (code === 0) {
      break;
    }
    characters.push(code);
  }
  return String.fromCharCode(...characters).trim();
}

function parseUserRecipeDeck(bytes, recordOffset, recipeName) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const deck = { main: [], extra: [], side: [] };
  for (const { section, countOffset, cardsOffset, capacity } of USER_RECIPE_SECTIONS) {
    const count = view.getUint32(recordOffset + countOffset, true);
    if (count > capacity) {
      throw new Error(`Contagem inválida na seção ${section} da receita ${recipeName}: ${count}.`);
    }
    for (let index = 0; index < count; index += 1) {
      const cardId = view.getUint16(recordOffset + cardsOffset + index * 2, true);
      if (cardId === 0) {
        throw new Error(`ID de carta inválido na seção ${section} da receita ${recipeName}, posição ${index + 1}.`);
      }
      deck[section].push(cardId);
    }
  }
  return deck;
}

function parseUserRecipes(bytes) {
  const recipes = [];
  for (let index = 0; index < USER_RECIPE_COUNT; index += 1) {
    const recordOffset = USER_RECIPE_OFFSET + index * USER_RECIPE_STRIDE;
    const name = decodeUserRecipeName(bytes, recordOffset);
    if (!name) {
      continue;
    }
    recipes.push({
      index,
      name,
      deck: parseUserRecipeDeck(bytes, recordOffset, name)
    });
  }
  return recipes;
}

function parseSave(input) {
  const bytes = asBytes(input);
  if (bytes.length === SAVE_SIZE + 16) {
    throw new Error(
      'Este DATA0 ainda está criptografado. Feche o PPSSPP e ajuste EncryptSave = False na seção [SystemParam] do ppsspp.ini; reabra o jogo e salve novamente. O editor não descriptografa saves.'
    );
  }
  if (bytes.length !== SAVE_SIZE) {
    throw new Error(`Tamanho de DATA0 não reconhecido: esperado ${SAVE_SIZE} bytes descriptografados.`);
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint32(0, true);
  if (version !== SAVE_VERSION) {
    throw new Error(`Versão de DATA0 não suportada: 0x${version.toString(16)} (esperado 0x10002, Tag Force 1 US).`);
  }

  const deck = { main: [], extra: [], side: [] };
  for (const { section, countOffset, cardsOffset, capacity } of DECK_LISTS) {
    const count = view.getUint32(DECK_OFFSET + countOffset, true);
    if (count > capacity) {
      throw new Error(`Contagem inválida na seção ${section}: ${count}.`);
    }
    for (let index = 0; index < count; index += 1) {
      const cardId = view.getUint16(DECK_OFFSET + cardsOffset + index * 2, true);
      if (cardId === 0) {
        throw new Error(`ID de carta inválido na seção ${section}, posição ${index + 1}.`);
      }
      deck[section].push(cardId);
    }
  }

  return {
    name: decodeDeckName(bytes),
    deck,
    userRecipes: parseUserRecipes(bytes)
  };
}

function parseActiveBanlist(bytes, cardCatalog) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const banlist = new Map();
  for (const card of cardCatalog.values()) {
    if (!Number.isInteger(card.catalogIndex) || card.catalogIndex < 1
      || card.catalogIndex >= INVENTORY_CAPACITY) {
      continue;
    }
    const limit = view.getUint8(INVENTORY_OFFSET + card.catalogIndex * 4 + 2) & 0x03;
    if (limit < 3) {
      banlist.set(String(card.id), limit);
    }
  }
  return banlist;
}

export function parseTagForce1UsSave(input, cardCatalog = null) {
  const bytes = asBytes(input);
  const save = parseSave(bytes);
  if (cardCatalog !== null) {
    if (!(cardCatalog instanceof Map)) {
      throw new TypeError('O catálogo do Tag Force 1 precisa ser um Map.');
    }
    save.banlist = parseActiveBanlist(bytes, cardCatalog);
    save.banlistName = decodePlayerName(bytes);
  }
  return save;
}

function resolveInternalCardId(cardId, cardCatalog) {
  const internal = String(cardId).match(/^internal:(\d+)$/);
  if (internal) {
    const value = Number(internal[1]);
    if (Number.isInteger(value) && value > 0 && value <= 0x1fff) {
      return value;
    }
    throw new Error(`ID interno inválido: ${cardId}.`);
  }

  const card = cardCatalog.get(String(cardId));
  if (!card || !Number.isInteger(card.internalId) || card.internalId < 1 || card.internalId > 0x1fff) {
    throw new Error(`${card ? card.name : `Carta ${cardId}`} não tem um ID interno Tag Force 1 válido.`);
  }
  return card.internalId;
}

function patchSave(input, deck, cardCatalog) {
  const bytes = asBytes(input);
  parseSave(bytes);

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const resolved = new Map();
  for (const { section, max } of DECK_LISTS) {
    const cards = deck[section];
    if (!Array.isArray(cards) || cards.length > max) {
      throw new Error(`Quantidade inválida de cartas na seção ${section}; máximo ${max}.`);
    }
    resolved.set(section, cards.map((cardId) => resolveInternalCardId(cardId, cardCatalog)));
  }

  const deckCopies = new Map();
  for (const cards of resolved.values()) {
    for (const cardId of cards) {
      deckCopies.set(cardId, (deckCopies.get(cardId) || 0) + 1);
    }
  }
  for (const [cardId, count] of deckCopies) {
    if (count > 3) {
      throw new Error(`ID interno ${cardId} excede o limite padrão de 3 cópias.`);
    }
  }

  const output = bytes.slice();
  const outputView = new DataView(output.buffer, output.byteOffset, output.byteLength);
  for (const { section, countOffset, cardsOffset } of DECK_LISTS) {
    const cards = resolved.get(section);
    const previousCount = view.getUint32(DECK_OFFSET + countOffset, true);
    const clearCount = Math.max(previousCount, cards.length);
    outputView.setUint32(DECK_OFFSET + countOffset, cards.length, true);
    for (let index = 0; index < clearCount; index += 1) {
      outputView.setUint16(DECK_OFFSET + cardsOffset + index * 2, cards[index] || 0, true);
    }
  }
  return output;
}

function patchUserRecipes(output, recipes, cardCatalog) {
  if (!Array.isArray(recipes)) {
    throw new TypeError('As receitas salvas precisam ser um Array.');
  }
  const view = new DataView(output.buffer, output.byteOffset, output.byteLength);
  const updatedIndexes = new Set();
  for (const { index, deck } of recipes) {
    if (!Number.isInteger(index) || index < 0 || index >= USER_RECIPE_COUNT) {
      throw new RangeError(`Índice de receita salvo inválido: ${index}.`);
    }
    if (updatedIndexes.has(index)) {
      throw new Error(`A receita salva ${index} foi informada mais de uma vez.`);
    }
    updatedIndexes.add(index);

    const recordOffset = USER_RECIPE_OFFSET + index * USER_RECIPE_STRIDE;
    const resolved = new Map();
    for (const { section, max } of USER_RECIPE_SECTIONS) {
      const cards = deck[section];
      if (!Array.isArray(cards) || cards.length > max) {
        throw new Error(`Quantidade inválida na seção ${section} da receita ${index}; máximo ${max}.`);
      }
      resolved.set(section, cards.map((cardId) => resolveInternalCardId(cardId, cardCatalog)));
    }

    const copies = new Map();
    for (const cards of resolved.values()) {
      for (const cardId of cards) {
        copies.set(cardId, (copies.get(cardId) || 0) + 1);
      }
    }
    for (const [cardId, count] of copies) {
      if (count > 3) {
        throw new Error(`ID interno ${cardId} excede o limite padrão de 3 cópias na receita ${index}.`);
      }
    }

    for (const { section, countOffset, cardsOffset } of USER_RECIPE_SECTIONS) {
      const cards = resolved.get(section);
      const previousCount = view.getUint32(recordOffset + countOffset, true);
      const clearCount = Math.max(previousCount, cards.length);
      view.setUint32(recordOffset + countOffset, cards.length, true);
      for (let cardIndex = 0; cardIndex < clearCount; cardIndex += 1) {
        view.setUint16(
          recordOffset + cardsOffset + cardIndex * 2,
          cards[cardIndex] || 0,
          true
        );
      }
    }
  }
}

function patchActiveBanlist(output, banlistState, cardCatalog) {
  if (!(banlistState.entries instanceof Map)) {
    throw new TypeError('A lista de restrições do save precisa ser um Map.');
  }
  const cardsByInternalId = new Map();
  const catalogIndexes = new Set();
  for (const card of cardCatalog.values()) {
    if (!Number.isInteger(card.catalogIndex)) {
      continue;
    }
    if (card.catalogIndex < 1 || card.catalogIndex >= INVENTORY_CAPACITY
      || catalogIndexes.has(card.catalogIndex)) {
      throw new Error(`Índice de inventário inválido no catálogo: ${card.catalogIndex}.`);
    }
    catalogIndexes.add(card.catalogIndex);
    cardsByInternalId.set(card.internalId, card);
  }
  if (catalogIndexes.size === 0) {
    throw new Error('O catálogo não contém índices de inventário para aplicar a lista.');
  }

  const view = new DataView(output.buffer, output.byteOffset, output.byteLength);
  for (const index of catalogIndexes) {
    const offset = INVENTORY_OFFSET + index * 4 + 2;
    view.setUint8(offset, (view.getUint8(offset) & 0xfc) | 3);
  }

  for (const [cardKey, limit] of banlistState.entries) {
    if (!Number.isInteger(limit) || limit < 0 || limit > 3) {
      throw new Error(`Limite inválido para ${cardKey}: ${limit}.`);
    }
    const internal = String(cardKey).match(/^internal:(\d+)$/);
    const card = internal
      ? cardsByInternalId.get(Number(internal[1]))
      : cardCatalog.get(String(cardKey));
    if (!card || !Number.isInteger(card.catalogIndex)
      || !Number.isInteger(card.internalId)
      || cardsByInternalId.get(card.internalId) !== card) {
      throw new Error(`A carta ${cardKey} não existe no catálogo do Tag Force 1.`);
    }
    const offset = INVENTORY_OFFSET + card.catalogIndex * 4 + 2;
    view.setUint8(offset, (view.getUint8(offset) & 0xfc) | limit);
  }

  const name = String(banlistState.name || '').trim();
  if (!name || name.includes('\0') || name.length > 63) {
    throw new Error('O nome da lista deve ter entre 1 e 63 caracteres UTF-16.');
  }
  for (let index = 0; index < 64; index += 1) {
    view.setUint16(PLAYER_NAME_OFFSET + index * 2, 0, true);
  }
  for (let index = 0; index < name.length; index += 1) {
    view.setUint16(PLAYER_NAME_OFFSET + index * 2, name.charCodeAt(index), true);
  }
}

export function patchTagForce1UsSave(
  input,
  deck,
  cardCatalog,
  banlistState = null,
  userRecipes = []
) {
  const output = patchSave(input, deck, cardCatalog);
  patchUserRecipes(output, userRecipes, cardCatalog);
  if (banlistState !== null) {
    patchActiveBanlist(output, banlistState, cardCatalog);
  }
  return output;
}
