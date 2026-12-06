const SECTION_HEADERS = new Map([
  ['#main', 'main'],
  ['#extra', 'extra'],
  ['#fusion', 'extra'],
  ['!side', 'side']
]);

function splitCsvRow(line, delimiter) {
  const fields = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"' && line[index + 1] === '"' && quoted) {
      field += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === delimiter && !quoted) {
      fields.push(field.trim());
      field = '';
    } else {
      field += character;
    }
  }

  if (quoted) {
    throw new Error('CSV contém aspas sem par correspondente.');
  }

  fields.push(field.trim());
  return fields;
}

function detectCsvDelimiter(line) {
  let commas = 0;
  let semicolons = 0;
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    if (line[index] === '"' && line[index + 1] === '"' && quoted) {
      index += 1;
    } else if (line[index] === '"') {
      quoted = !quoted;
    } else if (!quoted && line[index] === ',') {
      commas += 1;
    } else if (!quoted && line[index] === ';') {
      semicolons += 1;
    }
  }

  return semicolons > commas ? ';' : ',';
}

function parseId(value, context) {
  const normalized = value.trim();
  if (!/^\d{1,10}$/.test(normalized)) {
    throw new Error(`${context}: código de carta inválido "${value}".`);
  }

  const id = Number(normalized);
  if (!Number.isSafeInteger(id) || id < 1 || id > 0xffffffff) {
    throw new Error(`${context}: código de carta fora do intervalo permitido.`);
  }

  return String(id);
}

function parseBanlistCardId(value, context) {
  const internalId = value.trim().match(/^internal:(\d{1,4})$/i);
  if (internalId) {
    const id = Number(internalId[1]);
    if (id >= 1 && id <= 8191) {
      return `internal:${id}`;
    }
    throw new Error(`${context}: ID interno fora do intervalo permitido.`);
  }
  return parseId(value, context);
}

export function parseYdk(text) {
  const deck = { main: [], extra: [], side: [] };
  let section = 'main';
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (!line || line.startsWith('#created by')) {
      continue;
    }

    const nextSection = SECTION_HEADERS.get(line.toLowerCase());
    if (nextSection) {
      section = nextSection;
      continue;
    }

    if (line.startsWith('#') || line.startsWith('!')) {
      throw new Error(`Linha ${index + 1}: seção YDK não reconhecida.`);
    }

    deck[section].push(parseId(line, `Linha ${index + 1}`));
  }

  return deck;
}

export function serializeYdk(deck) {
  const sections = [
    ['#main', deck.main],
    ['#extra', deck.extra],
    ['!side', deck.side]
  ];
  return `#created by GX Tag Force Deck Editor\n${sections
    .map(([header, cards]) => `${header}\n${cards.join('\n')}`)
    .join('\n')}\n`;
}

export function parseCardCsv(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim());
  if (lines.length === 0) {
    return new Map();
  }

  const delimiter = detectCsvDelimiter(lines[0]);
  const firstRow = splitCsvRow(lines[0], delimiter);
  const hasHeader = firstRow.some((field) => /^(id|card.?id|código|codigo)$/i.test(field));
  const idIndex = hasHeader ? firstRow.findIndex((field) => /^(id|card.?id|código|codigo)$/i.test(field)) : 0;
  const nameIndex = hasHeader ? firstRow.findIndex((field) => /^(name|nome)$/i.test(field)) : 1;
  const descriptionIndex = hasHeader
    ? firstRow.findIndex((field) => /^(description|descrição|descricao)$/i.test(field))
    : 2;
  const result = new Map();

  for (const [offset, line] of lines.entries()) {
    if (hasHeader && offset === 0) {
      continue;
    }

    const fields = splitCsvRow(line, delimiter);
    if (idIndex < 0 || nameIndex < 0 || fields.length <= Math.max(idIndex, nameIndex)) {
      throw new Error(`CSV linha ${offset + 1}: esperados código e nome da carta.`);
    }

    const id = parseId(fields[idIndex], `CSV linha ${offset + 1}`);
    result.set(id, {
      id,
      name: fields[nameIndex] || `Carta #${id}`,
      description: descriptionIndex >= 0 ? (fields[descriptionIndex] || '') : ''
    });
  }

  return result;
}

export function parseBanlistCsv(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim());
  if (lines.length === 0) {
    return new Map();
  }

  const delimiter = detectCsvDelimiter(lines[0]);
  const firstRow = splitCsvRow(lines[0], delimiter);
  const hasHeader = firstRow.some((field) => /^(id|card.?id|código|codigo)$/i.test(field));
  const idIndex = hasHeader ? firstRow.findIndex((field) => /^(id|card.?id|código|codigo)$/i.test(field)) : 0;
  const limitIndex = hasHeader
    ? firstRow.findIndex((field) => /^(limit|status|máximo|max)$/i.test(field))
    : 1;
  const result = new Map();
  const limits = new Map([
    ['forbidden', 0],
    ['proibida', 0],
    ['banned', 0],
    ['limited', 1],
    ['limitada', 1],
    ['semi-limited', 2],
    ['semi limitada', 2],
    ['semi-limitada', 2],
    ['ilimitada', 3],
    ['unlimited', 3]
  ]);

  for (const [offset, line] of lines.entries()) {
    if (hasHeader && offset === 0) {
      continue;
    }

    const fields = splitCsvRow(line, delimiter);
    if (idIndex < 0 || limitIndex < 0 || fields.length <= Math.max(idIndex, limitIndex)) {
      throw new Error(`Lista de banidas, linha ${offset + 1}: esperados código e limite.`);
    }

    const id = parseBanlistCardId(fields[idIndex], `Lista de banidas, linha ${offset + 1}`);
    const rawLimit = fields[limitIndex].toLowerCase();
    const limit = /^\d+$/.test(rawLimit) ? Number(rawLimit) : limits.get(rawLimit);
    if (!Number.isInteger(limit) || limit < 0 || limit > 3) {
      throw new Error(`Lista de banidas, linha ${offset + 1}: limite deve ser 0–3 ou um status conhecido.`);
    }

    result.set(id, limit);
  }

  return result;
}

export function serializeBanlistCsv(banlist) {
  const rows = [...banlist.entries()]
    .sort(([left], [right]) => left.localeCompare(right, undefined, { numeric: true }))
    .map(([id, limit]) => `${id},${limit}`);
  return `id,limit\n${rows.join('\n')}\n`;
}

export function filterCards(cards, filters = {}) {
  const query = (filters.query || '').trim().toLocaleLowerCase();
  const effectQuery = (filters.effectQuery || '').trim().toLocaleLowerCase();

  return [...cards].filter((card) => {
    if (query) {
      const searchable = [
        card.name,
        card.id,
        card.description,
        card.kindLabel,
        card.category,
        card.attribute,
        card.race
      ].join(' ').toLocaleLowerCase();
      if (!searchable.includes(query)) {
        return false;
      }
    }

    if (effectQuery && !(card.description || '').toLocaleLowerCase().includes(effectQuery)) {
      return false;
    }

    return (!filters.kind || card.kind === filters.kind)
      && (!filters.category || card.category === filters.category)
      && (!filters.attribute || card.attribute === filters.attribute)
      && (!filters.race || card.race === filters.race)
      && (!filters.level || String(card.level) === String(filters.level));
  });
}

export function sortCards(cards, sortBy = 'name') {
  const sortOptions = {
    'atk-asc': { stat: 'attack', direction: 1 },
    'atk-desc': { stat: 'attack', direction: -1 },
    'def-asc': { stat: 'defense', direction: 1 },
    'def-desc': { stat: 'defense', direction: -1 }
  };
  const option = sortOptions[sortBy];
  const compareByName = (left, right) => left.name.localeCompare(right.name, 'pt-BR')
    || String(left.id).localeCompare(String(right.id), 'pt-BR', { numeric: true });

  if (!option) {
    return [...cards].sort(compareByName);
  }

  return [...cards].sort((left, right) => {
    const leftValue = Number.isFinite(left[option.stat]) ? left[option.stat] : null;
    const rightValue = Number.isFinite(right[option.stat]) ? right[option.stat] : null;
    if (leftValue === null || rightValue === null) {
      if (leftValue === rightValue) {
        return compareByName(left, right);
      }
      return leftValue === null ? 1 : -1;
    }

    return option.direction * (leftValue - rightValue) || compareByName(left, right);
  });
}

export function parseFusionMaterialIds(fusionCard, cardCatalog) {
  if (!fusionCard || fusionCard.kind !== 'monster'
    || !fusionCard.category || !fusionCard.category.startsWith('Fusão')) {
    return null;
  }

  const formula = (fusionCard.description || '').split(/\r?\n/, 1)[0].trim();
  const names = [...formula.matchAll(/"([^"]+)"/g)].map((match) => match[1].trim());
  const separators = formula.replace(/"[^"]+"/g, '').replace(/\s/g, '');
  if (names.length < 2 || separators !== '+'.repeat(names.length - 1)) {
    return null;
  }

  const cardsByName = new Map();
  for (const card of cardCatalog.values()) {
    const key = card.name.trim().toLocaleLowerCase();
    if (!cardsByName.has(key)) {
      cardsByName.set(key, card);
    }
  }

  const materials = names.map((name) => cardsByName.get(name.toLocaleLowerCase()));
  return materials.every(Boolean) ? materials.map((card) => card.id) : null;
}

export function parseRitualSpellIds(ritualMonster, cardCatalog) {
  if (!ritualMonster || ritualMonster.kind !== 'monster'
    || !ritualMonster.category || !ritualMonster.category.startsWith('Ritual')) {
    return [];
  }

  const ritualMonsterName = ritualMonster.name.trim().toLocaleLowerCase();
  const ritualSpellIds = [];
  for (const card of cardCatalog.values()) {
    if (card.kind !== 'spell') {
      continue;
    }

    const referencesMonster = [...(card.description || '').matchAll(
      /This card is used to Ritual Summon\s+"([^"]+)"/gi
    )].some((match) => match[1].trim().toLocaleLowerCase() === ritualMonsterName);
    if (referencesMonster) {
      ritualSpellIds.push(card.id);
    }
  }

  return ritualSpellIds;
}

export function parseExplicitLinkedCardIds(card, cardCatalog) {
  const collect = (currentCard, ancestors) => {
    if (!currentCard || ancestors.has(currentCard.id)) {
      return [];
    }

    const path = new Set(ancestors);
    path.add(currentCard.id);

    let directLinkedCardIds = [];
    if (currentCard.kind === 'monster' && currentCard.category
      && currentCard.category.startsWith('Fusão')) {
      directLinkedCardIds = parseFusionMaterialIds(currentCard, cardCatalog) || [];
    } else if (currentCard.kind === 'monster' && currentCard.category
      && currentCard.category.startsWith('Ritual')) {
      directLinkedCardIds = parseRitualSpellIds(currentCard, cardCatalog);
    }

    return directLinkedCardIds.flatMap((cardId) => {
      const linkedCard = cardCatalog.get(cardId);
      return [cardId, ...(linkedCard ? collect(linkedCard, path) : [])];
    });
  };

  return collect(card, new Set());
}

export function findCopyLimitViolations(deck, banlist = new Map()) {
  const counts = new Map();
  for (const cardId of [...deck.main, ...deck.extra, ...deck.side]) {
    counts.set(cardId, (counts.get(cardId) || 0) + 1);
  }

  return [...counts]
    .map(([cardId, count]) => ({
      cardId,
      count,
      maxCopies: banlist.has(cardId) ? banlist.get(cardId) : 3
    }))
    .filter(({ count, maxCopies }) => count > maxCopies);
}

export function removeDeckCopyLimitViolations(deck, banlist = new Map()) {
  const updatedDeck = {
    main: [...deck.main],
    extra: [...deck.extra],
    side: [...deck.side]
  };
  let removedCount = 0;

  for (const { cardId, count, maxCopies } of findCopyLimitViolations(deck, banlist)) {
    let remaining = count - maxCopies;
    for (const section of ['side', 'extra', 'main']) {
      const cards = updatedDeck[section];
      for (let index = cards.length - 1; index >= 0 && remaining > 0; index -= 1) {
        if (cards[index] === cardId) {
          cards.splice(index, 1);
          remaining -= 1;
          removedCount += 1;
        }
      }
    }
  }

  return { deck: updatedDeck, removedCount };
}

export function removeCopyLimitViolationsFromDecks(decks, banlist = new Map()) {
  let correctedDeckCount = 0;
  let removedCount = 0;

  for (const deck of decks) {
    const result = removeDeckCopyLimitViolations(deck.working, banlist);
    if (result.removedCount === 0) {
      continue;
    }
    deck.working = result.deck;
    correctedDeckCount += 1;
    removedCount += result.removedCount;
  }

  return { correctedDeckCount, removedCount };
}

export function validateDeck(deck, banlist = new Map(), resolveCardName = (cardId) => `Carta #${cardId}`) {
  const errors = [];
  if (deck.main.length < 40 || deck.main.length > 80) {
    errors.push(`Deck principal: ${deck.main.length} cartas; permitido de 40 a 80.`);
  }
  if (deck.extra.length > 15) {
    errors.push(`Extra/Fusion Deck: ${deck.extra.length} cartas; máximo de 15.`);
  }
  if (deck.side.length > 15) {
    errors.push(`Side Deck: ${deck.side.length} cartas; máximo de 15.`);
  }

  for (const { cardId, count, maxCopies } of findCopyLimitViolations(deck, banlist)) {
    const cardName = resolveCardName(cardId);
    const label = cardName === `Carta #${cardId}` ? cardName : `${cardName} (#${cardId})`;
    const state = maxCopies === 0 ? 'proibida' : `limitada a ${maxCopies}`;
    const copiesLabel = count === 1 ? 'cópia' : 'cópias';
    errors.push(`${label}: ${count} ${copiesLabel} no deck; ${state}.`);
  }

  return errors;
}
