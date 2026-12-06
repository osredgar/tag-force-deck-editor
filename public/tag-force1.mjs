import {
  extractEhpMembers,
  findIsoFile,
  readUint32,
  readUtf16String
} from './iso-ehp.mjs';

const CARD_INFO_PATH = 'PSP_GAME/USRDIR/DUELSYS/CARDINFO_ENG.EHP';
const RECIPE_NPC_PATH = 'PSP_GAME/USRDIR/DUELSYS/RECIPE_NPC.EHP';
const BOOT_BIN_PATH = 'PSP_GAME/SYSDIR/BOOT.BIN';
const CARD_CATEGORIES = new Map([
  [0, 'Normal'],
  [1, 'Efeito'],
  [2, 'Fusão'],
  [3, 'Fusão / Efeito'],
  [4, 'Ritual'],
  [5, 'Ritual / Efeito'],
  [6, 'Toon'],
  [7, 'Espírito'],
  [8, 'União'],
  [9, 'Ficha'],
  [11, 'Efeito']
]);
const CARD_ATTRIBUTES = new Map([
  [1, 'Luz'],
  [2, 'Trevas'],
  [3, 'Água'],
  [4, 'Fogo'],
  [5, 'Terra'],
  [6, 'Vento']
]);
const SPELL_CATEGORIES = new Map([
  [0, 'Normal'],
  [2, 'Campo'],
  [3, 'Equipamento'],
  [4, 'Contínua'],
  [5, 'Rápida'],
  [6, 'Ritual']
]);
const TRAP_CATEGORIES = new Map([
  [0, 'Normal'],
  [1, 'Contra-ataque'],
  [4, 'Contínua']
]);
const CARD_RACES = new Map([
  [1, 'Dragão'],
  [2, 'Zumbi'],
  [3, 'Demônio'],
  [4, 'Piro'],
  [5, 'Serpente Marinha'],
  [6, 'Rocha'],
  [7, 'Máquina'],
  [8, 'Peixe'],
  [9, 'Dinossauro'],
  [10, 'Inseto'],
  [11, 'Besta'],
  [12, 'Besta-Guerreira'],
  [13, 'Planta'],
  [14, 'Aqua'],
  [15, 'Guerreiro'],
  [16, 'Besta Alada'],
  [17, 'Fada'],
  [18, 'Mago'],
  [19, 'Trovão'],
  [20, 'Réptil'],
  [21, 'Psíquico'],
  [22, 'Besta Divina'],
  [23, 'Magia'],
  [24, 'Armadilha']
]);
const GAME_ORIGINAL_FORBIDDEN_COUNT = 28;
const GAME_ORIGINAL_RESTRICTED_COUNT = 65;
const GAME_ORIGINAL_FORBIDDEN_OFFSET = 80;
const GAME_ORIGINAL_RESTRICTED_OFFSET = GAME_ORIGINAL_FORBIDDEN_OFFSET
  + GAME_ORIGINAL_FORBIDDEN_COUNT * 4;

function requireMember(members, name) {
  const member = members.get(name.toLowerCase());
  if (!member) {
    throw new Error(`O ISO do Tag Force 1 não contém ${name}.`);
  }
  return member;
}

export function parseTagForce1GameOriginalBanlist(input) {
  const bytes = input instanceof Uint8Array
    ? input
    : input instanceof ArrayBuffer ? new Uint8Array(input) : null;
  if (!bytes || bytes.length < 52
    || bytes[0] !== 0x7f
    || bytes[1] !== 0x45
    || bytes[2] !== 0x4c
    || bytes[3] !== 0x46
    || bytes[4] !== 1
    || bytes[5] !== 1) {
    throw new Error('Módulo de banlist do Tag Force 1 inválido.');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const machine = view.getUint16(18, true);
  const sectionOffset = view.getUint32(32, true);
  const sectionEntrySize = view.getUint16(46, true);
  const sectionCount = view.getUint16(48, true);
  const namesIndex = view.getUint16(50, true);
  if (machine !== 8 || sectionEntrySize < 40 || sectionCount === 0
    || namesIndex >= sectionCount
    || sectionOffset + sectionEntrySize * sectionCount > bytes.length) {
    throw new Error('Tabela de seções inválida no módulo de banlist.');
  }

  const sections = [];
  for (let index = 0; index < sectionCount; index += 1) {
    const offset = sectionOffset + index * sectionEntrySize;
    sections.push({
      nameOffset: view.getUint32(offset, true),
      type: view.getUint32(offset + 4, true),
      offset: view.getUint32(offset + 16, true),
      size: view.getUint32(offset + 20, true)
    });
  }

  const namesSection = sections[namesIndex];
  if (namesSection.type !== 3
    || namesSection.offset + namesSection.size > bytes.length) {
    throw new Error('Tabela de nomes inválida no módulo de banlist.');
  }
  const names = bytes.subarray(namesSection.offset, namesSection.offset + namesSection.size);
  const dataSection = sections.find((section) => {
    if (section.nameOffset >= names.length) {
      return false;
    }
    let end = section.nameOffset;
    while (end < names.length && names[end] !== 0) {
      end += 1;
    }
    return new TextDecoder().decode(names.subarray(section.nameOffset, end)) === '.data';
  });
  if (!dataSection || dataSection.offset + dataSection.size > bytes.length
    || dataSection.size < GAME_ORIGINAL_RESTRICTED_OFFSET + GAME_ORIGINAL_RESTRICTED_COUNT * 4) {
    throw new Error('Dados da lista Game Original ausentes ou truncados no módulo de banlist.');
  }

  const data = new DataView(bytes.buffer, bytes.byteOffset + dataSection.offset, dataSection.size);
  const restrictions = new Map();
  const addRestriction = (cardId, limit) => {
    if (cardId < 4007 || cardId > 6957) {
      throw new Error(`ID de carta inválido na lista Game Original: ${cardId}.`);
    }
    const key = `internal:${cardId}`;
    if (restrictions.has(key)) {
      throw new Error(`ID de carta duplicado na lista Game Original: ${cardId}.`);
    }
    restrictions.set(key, limit);
  };

  for (let index = 0; index < GAME_ORIGINAL_FORBIDDEN_COUNT; index += 1) {
    const offset = GAME_ORIGINAL_FORBIDDEN_OFFSET + index * 4;
    addRestriction(data.getUint32(offset, true), 0);
  }
  for (let index = 0; index < GAME_ORIGINAL_RESTRICTED_COUNT; index += 1) {
    const offset = GAME_ORIGINAL_RESTRICTED_OFFSET + index * 4;
    const cardId = data.getUint16(offset, true);
    const limit = data.getUint16(offset + 2, true);
    if (limit !== 1 && limit !== 2) {
      throw new Error(`Limite inválido na lista Game Original para a carta ${cardId}.`);
    }
    addRestriction(cardId, limit);
  }

  return restrictions;
}

function readTableString(bytes, offset, context) {
  if (offset === bytes.length) {
    return '';
  }
  return readUtf16String(bytes, offset, context);
}

function parseStringTable(bytes, context) {
  if (!bytes || bytes.length < 12) {
    throw new Error(`${context}: tabela de texto truncada.`);
  }

  const count = readUint32(bytes, 0, context);
  const tableOffset = readUint32(bytes, 4, context);
  const stringBase = readUint32(bytes, 8, context);
  if (count > 10000 || tableOffset < 12 || tableOffset + count * 4 > bytes.length
    || stringBase > bytes.length) {
    throw new Error(`${context}: tabela de offsets inválida.`);
  }

  const strings = [];
  for (let index = 0; index < count; index += 1) {
    const relativeOffset = readUint32(bytes, tableOffset + index * 4, context);
    const offset = stringBase + relativeOffset;
    if (offset > bytes.length || (offset < bytes.length && offset % 2 !== 0)) {
      throw new Error(`${context}: offset de texto inválido.`);
    }
    strings.push(readTableString(bytes, offset, context));
  }
  return strings;
}

export function parseTagForce1CardCatalog(members) {
  const propBytes = requireMember(members, 'CARD_Prop.bin');
  const indexBytes = requireMember(members, 'CARD_Indx_E.bin');
  const namesBytes = requireMember(members, 'CARD_Name_E.bin');
  const descriptionsBytes = requireMember(members, 'CARD_Desc_E.bin');
  const genreBytes = requireMember(members, 'CARD_Genre.bin');
  const passBytes = requireMember(members, 'CARD_Pass.bin');
  const internalIdBytes = requireMember(members, 'CARD_IntID.bin');

  if (propBytes.length === 0 || propBytes.length % 8 !== 0
    || indexBytes.length < propBytes.length + 8
    || passBytes.length < propBytes.length / 2
    || genreBytes.length < (propBytes.length / 8) * 6
    || internalIdBytes.length < (6958 - 4000) * 2) {
    throw new Error('Os dados do catálogo de cartas do Tag Force 1 estão corrompidos.');
  }

  const cardCount = propBytes.length / 8;
  const propView = new DataView(propBytes.buffer, propBytes.byteOffset, propBytes.byteLength);
  const indexView = new DataView(indexBytes.buffer, indexBytes.byteOffset, indexBytes.byteLength);
  const passView = new DataView(passBytes.buffer, passBytes.byteOffset, passBytes.byteLength);
  const internalIdView = new DataView(
    internalIdBytes.buffer,
    internalIdBytes.byteOffset,
    internalIdBytes.byteLength
  );
  const rawCards = [];
  const passcodeCounts = new Map();

  for (let index = 0; index < cardCount; index += 1) {
    const word0 = propView.getUint32(index * 8, true);
    const word1 = propView.getUint32(index * 8 + 4, true);
    const internalId = word0 & 0x1fff;
    if (!internalId) {
      continue;
    }
    if (internalId < 4000 || internalId > 6957
      || internalIdView.getUint16((internalId - 4000) * 2, true) !== index) {
      throw new Error(`O índice de carta interna ${internalId} do Tag Force 1 está inconsistente.`);
    }

    const nameOffset = indexView.getUint32(index * 8, true);
    const descriptionOffset = indexView.getUint32(index * 8 + 4, true);
    const name = readUtf16String(namesBytes, nameOffset, 'Nome da carta').trim();
    const description = readUtf16String(descriptionsBytes, descriptionOffset, 'Descrição da carta').trim();
    if (!name) {
      throw new Error(`A carta interna ${internalId} não tem nome no catálogo.`);
    }

    const attack = (word0 >> 13) & 0x1ff;
    const defense = (word0 >> 22) & 0x1ff;
    const categoryId = word1 & 0xf;
    const attributeId = (word1 >> 4) & 0xf;
    const level = (word1 >> 8) & 0xf;
    const iconId = (word1 >> 12) & 0x7;
    const raceId = (word1 >> 15) & 0x1f;
    const passcode = passView.getUint32(index * 4, true);
    const kind = categoryId === 13
      ? 'spell'
      : categoryId === 14 ? 'trap' : 'monster';

    if (passcode) {
      passcodeCounts.set(passcode, (passcodeCounts.get(passcode) || 0) + 1);
    }

    rawCards.push({
      internalId,
      catalogIndex: index,
      passcode,
      name,
      description,
      kind,
      kindLabel: kind === 'spell' ? 'Magia' : (kind === 'trap' ? 'Armadilha' : 'Monstro'),
      category: kind === 'spell'
        ? (SPELL_CATEGORIES.get(iconId) || 'Magia')
        : kind === 'trap'
          ? (TRAP_CATEGORIES.get(iconId) || 'Armadilha')
          : (CARD_CATEGORIES.get(categoryId) || `Tipo ${categoryId}`),
      attribute: kind === 'monster' ? (CARD_ATTRIBUTES.get(attributeId) || '') : '',
      level: kind === 'monster' && level > 0 ? level : null,
      race: kind === 'monster' ? (CARD_RACES.get(raceId) || '') : '',
      attack: kind === 'monster' && attack !== 0x1ff ? attack * 10 : null,
      defense: kind === 'monster' && defense !== 0x1ff ? defense * 10 : null,
      icon: ''
    });
  }

  const catalog = new Map();
  for (const card of rawCards) {
    const id = card.passcode && passcodeCounts.get(card.passcode) === 1
      ? String(card.passcode)
      : `internal:${card.internalId}`;
    if (catalog.has(id)) {
      throw new Error(`O ISO contém IDs internos duplicados: ${card.internalId}.`);
    }
    catalog.set(id, {
      ...card,
      id,
      passcode: card.passcode || null,
      source: 'Tag Force 1'
    });
  }

  if (catalog.size === 0) {
    throw new Error('O catálogo do Tag Force 1 não contém cartas válidas.');
  }
  return catalog;
}

function parseRecipeDeck(bytes, recipeName, sectionOrder) {
  if (bytes.length < 14) {
    throw new Error(`${recipeName}: cabeçalho de receita truncado.`);
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  const deck = {};
  for (const [section, maxCards] of sectionOrder) {
    if (offset + 2 > bytes.length) {
      throw new Error(`${recipeName}: contagem ${section} truncada.`);
    }
    const count = view.getUint16(offset, true);
    offset += 2;
    if (count > maxCards || offset + count * 2 > bytes.length) {
      throw new Error(`${recipeName}: tamanho ${section} inválido (${count}).`);
    }

    deck[section] = [];
    for (let index = 0; index < count; index += 1) {
      const internalId = view.getUint16(offset, true);
      if (internalId === 0) {
        throw new Error(`${recipeName}: ID interno inválido na seção ${section}.`);
      }
      deck[section].push(internalId);
      offset += 2;
    }
  }

  if (offset !== bytes.length) {
    throw new Error(`${recipeName}: dados extras inesperados.`);
  }
  return deck;
}

export function parseTagForce1RecipeDeck(bytes, recipeName = 'receita') {
  return parseRecipeDeck(bytes, recipeName, [['main', 80], ['extra', 30], ['side', 15]]);
}

function parseTagForce1NpcDeck(bytes, recipeName) {
  return parseRecipeDeck(bytes, recipeName, [['main', 80], ['extra', 15], ['side', 30]]);
}

function hasValidEmbeddedEhp(bytes, offset, size, count) {
  if (size < 16 || offset + size > bytes.length || count > 10000 || 16 + count * 8 > size) {
    return false;
  }

  for (let index = 0; index < count; index += 1) {
    const entryOffset = offset + 16 + index * 8;
    const nameOffset = readUint32(bytes, entryOffset, 'Tabela EHP');
    const dataOffset = readUint32(bytes, entryOffset + 4, 'Tabela EHP');
    if (nameOffset >= size || dataOffset >= size) {
      return false;
    }

    let nameEnd = offset + nameOffset;
    while (nameEnd < offset + size && bytes[nameEnd] !== 0) {
      nameEnd += 1;
    }
    if (nameEnd >= offset + size || nameEnd + 5 > offset + size) {
      return false;
    }
    const memberSize = readUint32(bytes, nameEnd + 1, 'Entrada EHP');
    if (dataOffset + memberSize > size) {
      return false;
    }
  }
  return true;
}

function findEmbeddedRecipeMembers(bytes) {
  let foundMembers = null;
  for (let offset = 0; offset + 16 <= bytes.length; offset += 1) {
    if (bytes[offset] !== 0x45 || bytes[offset + 1] !== 0x48
      || bytes[offset + 2] !== 0x50 || bytes[offset + 3] !== 0x03) {
      continue;
    }

    const size = readUint32(bytes, offset + 4, 'Arquivo executável');
    const count = readUint32(bytes, offset + 12, 'Arquivo executável');
    if (!hasValidEmbeddedEhp(bytes, offset, size, count)) {
      continue;
    }

    const members = extractEhpMembers(bytes.subarray(offset, offset + size));
    if (members.has('rcp000.ydc')) {
      if (foundMembers) {
        throw new Error('O executável contém mais de um arquivo EHP de receitas.');
      }
      foundMembers = members;
    }
    offset += size - 1;
  }

  if (!foundMembers) {
    throw new Error('Receitas de decks não encontradas no ISO do Tag Force 1.');
  }
  return foundMembers;
}

function mapRecipeDeck(deck, recipeName, cardsByInternalId, unresolvedCardIds) {
  const mapped = {};
  for (const section of ['main', 'extra', 'side']) {
    mapped[section] = deck[section].map((internalId) => {
      const cardId = cardsByInternalId.get(internalId);
      if (!cardId) {
        unresolvedCardIds.add(internalId);
        return `internal:${internalId}`;
      }
      return cardId;
    });
  }
  return mapped;
}

function recipeLabel(filename) {
  return filename
    .replace(/\.ydc$/i, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toLocaleUpperCase());
}

export function parseTagForce1Decks(bootBytes, npcMembers, cardCatalog) {
  const recipeMembers = findEmbeddedRecipeMembers(bootBytes);
  const recipeNames = parseStringTable(
    requireMember(recipeMembers, 'recipe_name_e.bin'),
    'Nomes das receitas'
  );
  const cardsByInternalId = new Map(
    [...cardCatalog.values()].map((card) => [card.internalId, card.id])
  );
  const decks = [];
  const unresolvedCardIds = new Set();

  for (let recipeId = 0; recipeId < recipeNames.length; recipeId += 1) {
    const filename = `rcp${String(recipeId).padStart(3, '0')}.ydc`;
    const bytes = recipeMembers.get(filename);
    if (!bytes) {
      continue;
    }

    const name = recipeNames[recipeId] || `Receita ${recipeId}`;
    const rawDeck = parseTagForce1RecipeDeck(bytes, `RCP${String(recipeId).padStart(3, '0')}`);
    decks.push({
      recipeId,
      duelist: 'Receitas do jogo',
      name,
      ...mapRecipeDeck(rawDeck, name, cardsByInternalId, unresolvedCardIds)
    });
  }

  for (const [filename, bytes] of [...npcMembers.entries()]
    .filter(([name]) => name.endsWith('.ydc'))
    .sort(([left], [right]) => left.localeCompare(right))) {
    const name = recipeLabel(filename);
    const rawDeck = parseTagForce1NpcDeck(bytes, filename);
    decks.push({
      duelist: 'Decks NPC',
      name,
      ...mapRecipeDeck(rawDeck, name, cardsByInternalId, unresolvedCardIds)
    });
  }

  if (decks.length === 0) {
    throw new Error('O ISO não contém receitas de decks do Tag Force 1.');
  }
  return { decks, unresolvedCardIds: [...unresolvedCardIds] };
}

export async function parseTagForce1Game(file) {
  const [cardInfoBytes, bootBytes, npcBytes, banlistBytes] = await Promise.all([
    findIsoFile(file, CARD_INFO_PATH),
    findIsoFile(file, BOOT_BIN_PATH),
    findIsoFile(file, RECIPE_NPC_PATH),
    findIsoFile(file, 'PSP_GAME/USRDIR/GMODULE/LIBLIMITLIST.PRX')
  ]);
  const cards = parseTagForce1CardCatalog(extractEhpMembers(cardInfoBytes));
  const { decks, unresolvedCardIds } = parseTagForce1Decks(
    bootBytes,
    extractEhpMembers(npcBytes),
    cards
  );
  const gameOriginalBanlist = parseTagForce1GameOriginalBanlist(banlistBytes);
  return { cards, decks, unresolvedCardIds, gameOriginalBanlist };
}
