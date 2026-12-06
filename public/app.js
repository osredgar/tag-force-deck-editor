import {
  filterCards,
  sortCards,
  parseYdk,
  parseExplicitLinkedCardIds,
  parseFusionMaterialIds,
  serializeBanlistCsv,
  serializeYdk,
  findCopyLimitViolations,
  removeDeckCopyLimitViolations,
  removeCopyLimitViolationsFromDecks,
  validateDeck
} from './deck-data.mjs';
import { parseTagForce1UsSave, patchTagForce1UsSave } from './save-data.mjs';
import { parseTagForce1Game } from './tag-force1.mjs';
import { parseTagForce1Ygc, parseTagForce1Ygr } from './tag-force1-dlc.mjs';
import { parseTagForce1Ygl, serializeTagForce1Ygl } from './tag-force1-ygl.mjs';

const elements = Object.fromEntries([
  'game-iso',
  'deck-folder',
  'save-folder',
  'save-ygl-select',
  'save-backup-button',
  'save-export-button',
  'edit-banlist',
  'banlist-dialog',
  'close-banlist',
  'banlist-search',
  'banlist-search-results',
  'banlist-entries',
  'banlist-count',
  'banlist-name',
  'export-banlist',
  'export-ygl',
  'deck-search',
  'card-search',
  'card-effect-search',
  'card-filter-kind',
  'card-filter-category',
  'card-filter-attribute',
  'card-filter-race',
  'card-filter-level',
  'card-sort',
  'clear-card-filters',
  'filter-sidebar',
  'filter-summary',
  'toggle-card-filters',
  'close-card-filters',
  'deck-list',
  'deck-count',
  'card-count',
  'card-list',
  'deck-title',
  'duelist-label',
  'main-cards',
  'extra-cards',
  'side-cards',
  'validation',
  'remove-copy-limit-violations',
  'remove-copy-limit-violations-all',
  'main-count',
  'extra-count',
  'side-count',
  'card-tooltip',
  'export-button',
  'reset-button',
  'import-status'
].map((id) => [id, document.getElementById(id)]));

const decks = [];
const cardCatalog = new Map();
let gameCardCatalog = new Map();
let gameOriginalBanlist = new Map();
let gameDecks = [];
let importedYdkDecks = [];
let saveDlcDecks = [];
const gameDeckCardIds = new Set();
const gameUnresolvedCardIds = new Set();
const saveDeckCardIds = new Set();
const saveDlcDeckCardIds = new Set();
const dlcCardIds = new Set();
let saveDeck = null;
let saveRecipeDecks = [];
let saveDataBanlist = new Map();
let saveDataBanlistName = 'Lista ativa do save';
let saveFolderYglLists = [];
let saveOriginalBytes = null;
let activeDeckIndex = -1;
let draggedDeckCard = null;
let draggedCatalogCardId = null;
let activeTooltipTarget = null;
let banlist = new Map();
let banlistName = 'Lista personalizada';
let applyBanlistToSave = false;

function cloneDeck(deck) {
  return {
    main: [...deck.main],
    extra: [...deck.extra],
    side: [...deck.side]
  };
}

function markBanlistForSave() {
  applyBanlistToSave = true;
  const select = elements['save-ygl-select'];
  if (select) {
    select.value = 'custom';
    select.disabled = false;
  }
}

function displayName(cardId) {
  const card = getCardForDeckId(cardId);
  return card ? card.name : `Carta #${cardId}`;
}

function getCardForDeckId(cardId) {
  const internalId = String(cardId).match(/^internal:(\d+)$/);
  if (internalId) {
    const card = [...cardCatalog.values()].find((entry) => entry.internalId === Number(internalId[1]));
    if (card) {
      return card;
    }
  }
  return cardCatalog.get(cardId);
}

function formatCardId(cardId) {
  const card = getCardForDeckId(cardId);
  if (card && Number.isInteger(card.internalId) && String(card.id).startsWith('internal:')) {
    return `ID interno ${card.internalId}${card.passcode ? ` · código YDK ${card.passcode}` : ' · sem código YDK'}`;
  }
  return `ID ${card ? card.id : cardId}`;
}

function formatCardSummary(card) {
  const summary = [
    card.kindLabel,
    card.category === card.kindLabel ? '' : card.category,
    card.attribute,
    card.race,
    card.level ? `Nível ${card.level}` : '',
    card.attack !== null && card.attack !== undefined ? `ATK ${card.attack}` : '',
    card.defense !== null && card.defense !== undefined ? `DEF ${card.defense}` : ''
  ].filter(Boolean);
  const cardId = formatCardId(card.id);
  return summary.length ? `${cardId} · ${summary.join(' · ')}` : cardId;
}

function getCardTypeClass(card) {
  if (!card || !['monster', 'spell', 'trap'].includes(card.kind)) {
    return 'unknown';
  }
  if (card.kind === 'spell') {
    return 'spell';
  }
  if (card.kind === 'trap') {
    return 'trap';
  }
  if (card.category && card.category.startsWith('Fusão')) {
    return 'fusion';
  }
  if (card.category && card.category.startsWith('Ritual')) {
    return 'ritual';
  }
  return card.category === 'Normal' ? 'normal' : 'effect';
}

function isFusionCard(card) {
  return Boolean(card
    && card.kind === 'monster'
    && card.category
    && card.category.startsWith('Fusão'));
}

function canPlaceCardInSection(card, section) {
  if (!card || !['main', 'extra', 'side'].includes(section)) {
    return false;
  }
  if (section === 'side') {
    return true;
  }
  return section === 'extra' ? isFusionCard(card) : !isFusionCard(card);
}

function rebuildDeckList() {
  decks.splice(
    0,
    decks.length,
    ...(saveDeck ? [saveDeck, ...saveRecipeDecks, ...saveDlcDecks] : []),
    ...gameDecks,
    ...importedYdkDecks
  );
}

function importedDeckOffset() {
  return (saveDeck ? 1 + saveRecipeDecks.length + saveDlcDecks.length : 0) + gameDecks.length;
}

function currentDeck() {
  return activeDeckIndex >= 0 ? decks[activeDeckIndex] : null;
}

function setStatus(message, isError = false) {
  elements['import-status'].textContent = message;
  elements['import-status'].classList.toggle('error-text', isError);
}

function positionCardTooltip(target) {
  const tooltip = elements['card-tooltip'];
  const targetRect = target.getBoundingClientRect();
  if (targetRect.bottom <= 0 || targetRect.top >= window.innerHeight
    || targetRect.right <= 0 || targetRect.left >= window.innerWidth) {
    hideCardTooltip(target);
    return;
  }

  const tooltipRect = tooltip.getBoundingClientRect();
  const margin = 12;
  const left = Math.max(
    margin,
    Math.min(targetRect.left, window.innerWidth - tooltipRect.width - margin)
  );
  const top = targetRect.bottom + tooltipRect.height + margin <= window.innerHeight
    ? targetRect.bottom + 8
    : Math.max(margin, targetRect.top - tooltipRect.height - 8);
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
}

function showCardTooltip(card, target) {
  if (!card || !target) {
    return;
  }

  const tooltip = elements['card-tooltip'];
  tooltip.replaceChildren();

  const title = document.createElement('strong');
  title.textContent = card.name || displayName(card.id);
  const metadata = document.createElement('p');
  metadata.textContent = formatCardSummary(card);
  tooltip.append(title, metadata);
  if (card.description) {
    const description = document.createElement('p');
    description.textContent = card.description;
    tooltip.append(description);
  } else if (card.source === 'Tag Force 1') {
    const note = document.createElement('p');
    note.textContent = 'O ISO não contém uma descrição para esta carta.';
    tooltip.append(note);
  }

  if (activeTooltipTarget && activeTooltipTarget !== target) {
    activeTooltipTarget.removeAttribute('aria-describedby');
  }
  activeTooltipTarget = target;
  target.setAttribute('aria-describedby', 'card-tooltip');
  tooltip.hidden = false;
  tooltip.setAttribute('aria-hidden', 'false');
  positionCardTooltip(target);
}

function hideCardTooltip(target = null) {
  if (target && activeTooltipTarget !== target) {
    return;
  }

  if (activeTooltipTarget) {
    activeTooltipTarget.removeAttribute('aria-describedby');
    activeTooltipTarget = null;
  }
  elements['card-tooltip'].hidden = true;
  elements['card-tooltip'].setAttribute('aria-hidden', 'true');
}

function normalizeCardName(name) {
  return String(name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
}

function mapInternalDeck(rawDeck, missingCardIds = saveDlcDeckCardIds) {
  const idsByInternalId = new Map(
    [...gameCardCatalog.values()]
      .filter((card) => Number.isInteger(card.internalId))
      .map((card) => [card.internalId, card.id])
  );
  return Object.fromEntries(
    Object.entries(rawDeck).map(([section, ids]) => [
      section,
      ids.map((internalId) => {
        const cardId = idsByInternalId.get(internalId);
        if (cardId) {
          return cardId;
        }
        const placeholderId = `internal:${internalId}`;
        missingCardIds.add(placeholderId);
        return placeholderId;
      })
    ])
  );
}

function mapYglRestrictions(restrictions) {
  const idsByInternalId = new Map(
    [...gameCardCatalog.values()]
      .filter((card) => Number.isInteger(card.internalId))
      .map((card) => [card.internalId, card.id])
  );
  return new Map(
    [...restrictions].map(([key, limit]) => {
      const internalId = Number(String(key).slice('internal:'.length));
      return [idsByInternalId.get(internalId) || `internal:${internalId}`, limit];
    })
  );
}

function updateSaveYglOptions(lists) {
  const select = elements['save-ygl-select'];
  const previous = select.value;
  select.replaceChildren(new Option('Default Settings', 'default'));
  if (gameOriginalBanlist.size > 0) {
    select.add(new Option(`Game Original · ${gameOriginalBanlist.size} restrições`, 'game-original'));
  }
  if (saveOriginalBytes) {
    select.add(new Option('Lista ativa do DATA0', 'data0'));
  }
  select.add(new Option('Lista importada/editada', 'custom'));
  for (const [index, list] of lists.entries()) {
    select.add(new Option(
      `${list.fileName} · ${list.name} (${list.restrictions.size})`,
      `save-ygl:${index}`
    ));
  }
  const selectableValues = new Set([...select.options].map((option) => option.value));
  select.disabled = gameOriginalBanlist.size === 0 && !saveOriginalBytes && lists.length === 0;
  select.value = selectableValues.has(previous)
    ? previous
    : (saveOriginalBytes ? 'data0' : 'default');
}

function getDuelistName(relativePath) {
  const parts = relativePath.split(/[\\/]/).filter(Boolean);
  if (parts.length < 2) {
    return 'Receitas importadas';
  }

  return parts[parts.length - 2].replace(/^__TagForce\d+__$/, 'Receitas');
}

function friendlyDeckName(filename, index) {
  const name = filename.replace(/\.ydk$/i, '');
  const recipe = name.match(/RCP\d+/i);
  return recipe ? `Receita ${recipe[0]}` : (name || `Deck ${index + 1}`);
}

function addCardToCatalog(cardId) {
  gameDeckCardIds.add(cardId);
}

function rebuildCardCatalog() {
  cardCatalog.clear();
  for (const [cardId, card] of gameCardCatalog) {
    cardCatalog.set(cardId, card);
  }
  for (const cardId of new Set([...gameDeckCardIds, ...gameUnresolvedCardIds, ...saveDlcDeckCardIds])) {
    if (!cardCatalog.has(cardId)) {
      const internalMatch = String(cardId).match(/^internal:(\d+)$/);
      const internalId = internalMatch ? Number(internalMatch[1]) : null;
      cardCatalog.set(cardId, {
        id: cardId,
        ...(internalId ? { internalId } : {}),
        name: internalId ? `Carta interna ${internalId}` : `Carta #${cardId}`,
        description: ''
      });
    }
  }
  for (const cardId of saveDeckCardIds) {
    if (!cardCatalog.has(cardId)) {
      const internalId = Number(cardId.slice('internal:'.length));
      const card = [...cardCatalog.values()].find((entry) => entry.internalId === internalId);
      cardCatalog.set(cardId, card || {
        id: cardId,
        internalId,
        name: `Carta interna ${internalId}`,
        description: ''
      });
    }
  }
  updateCardFilterOptions();
}

function updateFilterOptions(select, values, allLabel) {
  const selected = select.value;
  const options = [...new Set(values.filter(Boolean))]
    .sort((left, right) => String(left).localeCompare(String(right), 'pt-BR', { numeric: true }));
  select.replaceChildren(new Option(allLabel, ''));
  for (const value of options) {
    select.add(new Option(String(value), String(value)));
  }
  if (options.some((value) => String(value) === selected)) {
    select.value = selected;
  }
}

function updateCardFilterOptions() {
  const cards = [...cardCatalog.values()];
  const selectedKind = elements['card-filter-kind'].value;
  const categoryCards = selectedKind ? cards.filter((card) => card.kind === selectedKind) : cards;
  updateFilterOptions(
    elements['card-filter-category'],
    categoryCards.map((card) => card.category),
    'Todas'
  );
  updateFilterOptions(elements['card-filter-attribute'], cards.map((card) => card.attribute), 'Todos');
  updateFilterOptions(elements['card-filter-race'], cards.map((card) => card.race), 'Todas');
  updateFilterOptions(elements['card-filter-level'], cards.map((card) => card.level), 'Todos');
}

function renderDeckList() {
  const query = elements['deck-search'].value.trim().toLocaleLowerCase();
  const visibleDecks = decks
    .map((deck, index) => ({ deck, index }))
    .filter(({ deck }) => `${deck.duelist} ${deck.name}`.toLocaleLowerCase().includes(query));

  elements['deck-count'].textContent = String(decks.length);
  elements['deck-list'].replaceChildren();
  elements['deck-list'].classList.toggle('empty-state', visibleDecks.length === 0);

  if (visibleDecks.length === 0) {
    elements['deck-list'].textContent = decks.length ? 'Nenhum resultado.' : 'Nenhum deck importado.';
    return;
  }

  for (const { deck, index } of visibleDecks) {
    const button = document.createElement('button');
    button.className = `deck-entry${index === activeDeckIndex ? ' active' : ''}`;
    button.type = 'button';
    button.addEventListener('click', () => {
      activeDeckIndex = index;
      render();
    });
    if (deck.source === 'Tag Force 1') {
      button.title = 'Dê duplo clique para renomear esta receita do jogo.';
      button.addEventListener('dblclick', (event) => {
        event.preventDefault();
        const name = window.prompt('Novo nome para esta receita:', deck.name);
        if (name === null) {
          return;
        }
        const trimmedName = name.trim();
        if (!trimmedName) {
          setStatus('O nome da receita não pode ficar vazio.', true);
          return;
        }
        deck.name = trimmedName;
        render();
        setStatus(`Receita renomeada para "${trimmedName}".`);
      });
    }

    const text = document.createElement('span');
    text.className = 'deck-entry-text';
    const title = document.createElement('strong');
    title.textContent = deck.name;
    const subtitle = document.createElement('small');
    subtitle.textContent = deck.duelist;
    text.append(title, subtitle);

    const count = document.createElement('span');
    count.className = 'count-pill';
    count.textContent = String(deck.working.main.length);
    button.append(text, count);
    elements['deck-list'].append(button);
  }
}

function renderFilterSummary() {
  const activeFilters = [];
  const searches = [
    ['card-search', 'Busca'],
    ['card-effect-search', 'Texto']
  ];
  for (const [id, label] of searches) {
    const value = elements[id].value.trim();
    if (value) {
      activeFilters.push(`${label}: ${value}`);
    }
  }

  const selects = [
    ['card-filter-kind', 'Tipo'],
    ['card-filter-category', 'Categoria'],
    ['card-filter-attribute', 'Atributo'],
    ['card-filter-race', 'Raça'],
    ['card-filter-level', 'Nível']
  ];
  for (const [id, label] of selects) {
    const select = elements[id];
    if (select.value) {
      activeFilters.push(`${label}: ${select.selectedOptions[0].textContent}`);
    }
  }

  if (elements['card-sort'].value !== 'name') {
    activeFilters.push(`Ordenação: ${elements['card-sort'].selectedOptions[0].textContent}`);
  }

  elements['filter-summary'].textContent = activeFilters.length
    ? activeFilters.join(' · ')
    : 'Sem filtros ativos';
  elements['toggle-card-filters'].textContent = activeFilters.length
    ? `Filtros (${activeFilters.length})`
    : 'Filtros';
}

function renderCardList() {
  renderFilterSummary();
  const filters = {
    query: elements['card-search'].value,
    effectQuery: elements['card-effect-search'].value,
    kind: elements['card-filter-kind'].value,
    category: elements['card-filter-category'].value,
    attribute: elements['card-filter-attribute'].value,
    race: elements['card-filter-race'].value,
    level: elements['card-filter-level'].value
  };
  const cards = sortCards(filterCards(cardCatalog.values(), filters), elements['card-sort'].value);

  elements['card-count'].textContent = cards.length === cardCatalog.size
    ? String(cardCatalog.size)
    : `${cards.length}/${cardCatalog.size}`;
  elements['card-list'].replaceChildren();
  elements['card-list'].classList.toggle('empty-state', cards.length === 0);
  if (cards.length === 0) {
    elements['card-list'].textContent = cardCatalog.size
      ? 'Nenhuma carta encontrada.'
      : 'Importe o ISO Tag Force 1 ou uma pasta de decks YDK.';
    return;
  }

  for (const card of cards) {
    const entry = document.createElement('div');
    entry.className = `card-entry card-type-${getCardTypeClass(card)}`;
    entry.draggable = true;
    entry.tabIndex = 0;
    entry.addEventListener('dragstart', (event) => {
      draggedCatalogCardId = card.id;
      draggedDeckCard = null;
      event.dataTransfer.effectAllowed = 'copy';
      event.dataTransfer.setData('text/plain', String(card.id));
    });
    entry.addEventListener('dragend', () => {
      draggedCatalogCardId = null;
      document.querySelectorAll('.deck-cards.drop-target').forEach((target) => {
        target.classList.remove('drop-target');
      });
    });
    entry.addEventListener('pointerenter', (event) => showCardTooltip(card, event.currentTarget));
    entry.addEventListener('pointerleave', (event) => hideCardTooltip(event.currentTarget));
    entry.addEventListener('focusin', () => showCardTooltip(card, entry));
    entry.addEventListener('focusout', (event) => {
      if (!entry.contains(event.relatedTarget)) {
        hideCardTooltip(entry);
      }
    });

    const text = document.createElement('span');
    const name = document.createElement('strong');
    name.textContent = card.name;
    const id = document.createElement('small');
    id.textContent = `${formatCardSummary(card)}${dlcCardIds.has(card.id) ? ' · DLC' : ''}`;
    text.append(name, id);
    text.className = 'card-entry-details';

    const add = document.createElement('button');
    add.className = 'add-mark';
    add.type = 'button';
    add.setAttribute('aria-label', `Adicionar ${card.name} ao deck`);
    add.textContent = '+';
    add.addEventListener('click', () => addCard(card.id));

    entry.append(text, add);
    elements['card-list'].append(entry);
  }
}

function renderBanlistEditor() {
  const query = elements['banlist-search'].value.trim();
  const results = elements['banlist-search-results'];
  results.replaceChildren();

  if (!cardCatalog.size) {
    results.textContent = 'Importe o ISO Tag Force 1 para pesquisar cartas.';
  } else if (query.length < 2) {
    results.textContent = 'Digite pelo menos 2 caracteres para pesquisar.';
  } else {
    const matches = filterCards(cardCatalog.values(), { query })
      .filter((card) => !banlist.has(card.id))
      .sort((left, right) => left.name.localeCompare(right.name) || Number(left.id) - Number(right.id))
      .slice(0, 25);
    if (matches.length === 0) {
      results.textContent = 'Nenhuma carta disponível para adicionar.';
    } else {
      for (const card of matches) {
        const button = document.createElement('button');
        button.className = 'banlist-search-result';
        button.type = 'button';

        const text = document.createElement('span');
        const name = document.createElement('strong');
        name.textContent = card.name;
        const detail = document.createElement('small');
        detail.textContent = formatCardSummary(card);
        text.append(name, detail);

        const add = document.createElement('span');
        add.className = 'banlist-add-label';
        add.textContent = 'Adicionar';
        button.append(text, add);
        button.addEventListener('click', () => {
          banlist.set(card.id, 0);
          markBanlistForSave();
          render();
          setStatus(`${card.name} adicionada como proibida à lista personalizada.`);
        });
        results.append(button);
      }
    }
  }
  results.classList.toggle('empty-state', !results.childElementCount);

  const entries = [...banlist.entries()]
    .sort(([left], [right]) => displayName(left).localeCompare(displayName(right)) || left.localeCompare(right));
  elements['banlist-count'].textContent = String(entries.length);
  const list = elements['banlist-entries'];
  list.replaceChildren();
  list.classList.toggle('empty-state', entries.length === 0);
  if (entries.length === 0) {
    list.textContent = 'Nenhuma restrição adicionada.';
    return;
  }

  const limitLabels = [
    ['0', 'Proibida'],
    ['1', 'Limitada'],
    ['2', 'Semi-limitada'],
    ['3', 'Ilimitada']
  ];
  for (const [cardId, limit] of entries) {
    const row = document.createElement('div');
    row.className = 'banlist-entry';

    const text = document.createElement('span');
    const name = document.createElement('strong');
    name.textContent = displayName(cardId);
    const detail = document.createElement('small');
    detail.textContent = formatCardId(cardId);
    text.append(name, detail);

    const limitSelect = document.createElement('select');
    limitSelect.className = 'banlist-limit-select';
    limitSelect.setAttribute('aria-label', `Limite de ${displayName(cardId)}`);
    for (const [value, label] of limitLabels) {
      limitSelect.add(new Option(label, value));
    }
    limitSelect.value = String(limit);
    limitSelect.addEventListener('change', () => {
      banlist.set(cardId, Number(limitSelect.value));
      markBanlistForSave();
      render();
      setStatus(`Restrição de ${displayName(cardId)} atualizada.`);
    });

    const remove = document.createElement('button');
    remove.className = 'banlist-remove';
    remove.type = 'button';
    remove.setAttribute('aria-label', `Remover ${displayName(cardId)} da lista`);
    remove.textContent = '×';
    remove.addEventListener('click', () => {
      banlist.delete(cardId);
      markBanlistForSave();
      render();
      setStatus(`${displayName(cardId)} removida da lista personalizada.`);
    });
    row.append(text, limitSelect, remove);
    list.append(row);
  }
}

function renderDeckSection(deck, section) {
  const list = elements[`${section}-cards`];
  const cards = deck ? deck.working[section] : [];
  list.replaceChildren();
  list.classList.toggle('empty-state', cards.length === 0);
  if (!deck || cards.length === 0) {
    list.textContent = deck
      ? 'Esta seção está vazia. Adicione cartas pelo catálogo ou arraste cartas do catálogo para cá.'
      : 'Selecione um deck para ver as cartas.';
    return;
  }

  const cardCounts = new Map();
  for (const cardId of cards) {
    cardCounts.set(cardId, (cardCounts.get(cardId) || 0) + 1);
  }

  for (const [cardId, count] of cardCounts) {
    const card = getCardForDeckId(cardId);
    const row = document.createElement('div');
    row.className = `deck-card card-type-${getCardTypeClass(card)}`;
    row.draggable = section !== 'extra';
    row.tabIndex = 0;
    row.addEventListener('pointerenter', (event) => showCardTooltip(card, event.currentTarget));
    row.addEventListener('pointerleave', (event) => hideCardTooltip(event.currentTarget));
    row.addEventListener('focus', () => showCardTooltip(card, row));
    row.addEventListener('blur', () => hideCardTooltip(row));
    if (row.draggable) {
      row.classList.add('draggable');
      row.addEventListener('dragstart', (event) => {
        draggedDeckCard = { cardId, section, deckIndex: activeDeckIndex };
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', String(cardId));
      });
      row.addEventListener('dragend', () => {
        draggedDeckCard = null;
        document.querySelectorAll('.deck-cards.drop-target').forEach((target) => {
          target.classList.remove('drop-target');
        });
      });
    }

    const label = document.createElement('span');
    const title = document.createElement('strong');
    title.textContent = card ? card.name : displayName(cardId);
    const detail = document.createElement('small');
    detail.textContent = card ? formatCardSummary(card) : formatCardId(cardId);
    label.append(title, detail);

    const quantityControl = document.createElement('label');
    quantityControl.className = 'quantity-control';
    const quantityLabel = document.createElement('span');
    quantityLabel.textContent = 'Qtd.';

    const quantity = document.createElement('select');
    quantity.className = 'quantity-select';
    quantity.setAttribute('aria-label', displayName(cardId));
    const copiesOutsideSection = ['main', 'extra', 'side']
      .filter((otherSection) => otherSection !== section)
      .reduce((total, otherSection) => total + deck.working[otherSection].filter((id) => id === cardId).length, 0);
    const allowedCopies = banlist.has(cardId) ? banlist.get(cardId) : 3;
    const maxQuantity = Math.min(3, Math.max(count, Math.max(0, allowedCopies - copiesOutsideSection)));
    for (let value = 1; value <= maxQuantity; value += 1) {
      quantity.add(new Option(String(value), String(value)));
    }
    quantity.value = String(count);
    const setQuantity = (desiredCount) => {
      const sectionCards = deck.working[section];
      let retainedCopies = 0;
      const updatedCards = sectionCards.filter((id) => {
        if (id !== cardId) {
          return true;
        }
        if (retainedCopies >= desiredCount) {
          return false;
        }
        retainedCopies += 1;
        return true;
      });
      while (retainedCopies < desiredCount) {
        updatedCards.push(cardId);
        retainedCopies += 1;
      }
      deck.working[section] = updatedCards;
      render();
    };
    quantity.addEventListener('change', () => setQuantity(Number(quantity.value)));

    const remove = document.createElement('button');
    remove.className = 'remove-deck-card';
    remove.type = 'button';
    remove.setAttribute('aria-label', `Remover ${displayName(cardId)} do deck`);
    remove.textContent = '×';
    remove.addEventListener('click', () => setQuantity(0));

    quantityControl.append(quantityLabel, quantity);
    row.append(label, quantityControl, remove);
    list.append(row);
  }
}

function configureDeckDropTarget(targetSection) {
  const target = elements[`${targetSection}-cards`];
  target.addEventListener('dragover', (event) => {
    if (draggedCatalogCardId !== null) {
      const card = cardCatalog.get(draggedCatalogCardId);
      if (!canPlaceCardInSection(card, targetSection)) {
        return;
      }
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      target.classList.add('drop-target');
      return;
    }

    if (!draggedDeckCard || draggedDeckCard.section === targetSection) {
      return;
    }
    const card = getCardForDeckId(draggedDeckCard.cardId);
    if (!canPlaceCardInSection(card, targetSection)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    target.classList.add('drop-target');
  });
  target.addEventListener('dragleave', (event) => {
    if (!target.contains(event.relatedTarget)) {
      target.classList.remove('drop-target');
    }
  });
  target.addEventListener('drop', (event) => {
    event.preventDefault();
    target.classList.remove('drop-target');

    if (draggedCatalogCardId !== null) {
      const cardId = draggedCatalogCardId;
      draggedCatalogCardId = null;
      addCard(cardId, targetSection);
      return;
    }

    const drag = draggedDeckCard;
    draggedDeckCard = null;
    if (!drag || drag.section === targetSection || drag.deckIndex !== activeDeckIndex) {
      return;
    }
    const card = getCardForDeckId(drag.cardId);
    if (!canPlaceCardInSection(card, targetSection)) {
      return;
    }

    const deck = currentDeck();
    const sourceCards = deck && deck.working[drag.section];
    const sourceIndex = sourceCards ? sourceCards.indexOf(drag.cardId) : -1;
    const targetCards = deck && deck.working[targetSection];
    if (!deck || sourceIndex < 0 || !targetCards) {
      return;
    }
    const maxSize = targetSection === 'main' ? 80 : 15;
    if (targetCards.length >= maxSize) {
      const sectionName = targetSection === 'main' ? 'Principal' : targetSection === 'extra' ? 'Fusion' : 'Side';
      setStatus(`A seção ${sectionName} já atingiu o limite de ${maxSize} cartas.`, true);
      return;
    }

    sourceCards.splice(sourceIndex, 1);
    targetCards.push(drag.cardId);
    render();
    const sectionName = targetSection === 'main' ? 'Principal' : targetSection === 'extra' ? 'Fusion' : 'Side';
    setStatus(`${displayName(drag.cardId)} movida para ${sectionName}.`);
  });
}

function renderEditor() {
  const deck = currentDeck();
  const enabled = Boolean(deck);
  elements['export-button'].disabled = !enabled;
  elements['reset-button'].disabled = !enabled;
  elements['save-backup-button'].disabled = !saveOriginalBytes;
  elements['export-ygl'].disabled = gameCardCatalog.size === 0;
  elements['save-export-button'].disabled = !deck
    || !['save', 'save-recipe'].includes(deck.source);

  if (!deck) {
    elements['duelist-label'].textContent = 'DECK SELECIONADO';
    elements['deck-title'].textContent = 'Importe o ISO ou abra uma pasta de decks';
    elements['validation'].textContent = 'Selecione um deck para ver as validações.';
    elements['validation'].classList.remove('invalid');
    elements['remove-copy-limit-violations'].parentElement.hidden = true;
    for (const section of ['main', 'extra', 'side']) {
      elements[`${section}-count`].textContent = '0';
      renderDeckSection(null, section);
    }
    return;
  }

  elements['duelist-label'].textContent = deck.duelist.toLocaleUpperCase();
  elements['deck-title'].textContent = deck.name;
  for (const section of ['main', 'extra', 'side']) {
    elements[`${section}-count`].textContent = String(deck.working[section].length);
    renderDeckSection(deck, section);
  }

  const errors = validateDeck(deck.working, banlist, displayName);
  const copyLimitViolations = findCopyLimitViolations(deck.working, banlist);
  const removeViolationsButton = elements['remove-copy-limit-violations'];
  const removeAllViolationsButton = elements['remove-copy-limit-violations-all'];
  removeViolationsButton.parentElement.hidden = banlist.size === 0;
  removeViolationsButton.disabled = copyLimitViolations.length === 0;
  removeAllViolationsButton.disabled = !decks.some(
    (candidate) => findCopyLimitViolations(candidate.working, banlist).length > 0
  );
  elements['save-export-button'].disabled = !['save', 'save-recipe'].includes(deck.source)
    || (errors.length > 0 && !applyBanlistToSave);
  elements['validation'].replaceChildren();
  elements['validation'].classList.toggle('invalid', errors.length > 0);
  if (errors.length === 0) {
    elements['validation'].textContent = 'Deck válido. Máximo padrão de 3 cópias por carta; importe uma lista para aplicar restrições do jogo.';
  } else {
    const list = document.createElement('ul');
    for (const error of errors) {
      const item = document.createElement('li');
      item.textContent = error;
      list.append(item);
    }
    elements['validation'].append(list);
  }
}

function render() {
  hideCardTooltip();
  renderDeckList();
  renderCardList();
  renderEditor();
  if (elements['banlist-dialog'].open) {
    renderBanlistEditor();
  }
}

function exportBanlist() {
  const blob = new Blob([serializeBanlistCsv(banlist)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'lista-personalizada.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setStatus(`Lista personalizada exportada com ${banlist.size} cartas.`);
}

function exportYglBanlist() {
  if (!gameCardCatalog.size) {
    setStatus('Importe primeiro o ISO Tag Force 1 para gerar um arquivo YGL.', true);
    return;
  }

  try {
    const bytes = serializeTagForce1Ygl(
      elements['banlist-name'].value,
      banlist,
      gameCardCatalog
    );
    downloadBytes(bytes, 'YGTF-CUSTOM.YGL');
    setStatus(
      `Arquivo YGL exportado com ${[...banlist.values()].filter((limit) => limit < 3).length} restrições. Copie-o para a pasta do save com um nome YGTF novo para manter os arquivos existentes.`
    );
  } catch (error) {
    setStatus(`Não foi possível gerar o arquivo YGL: ${error.message}`, true);
  }
}

function downloadBytes(bytes, filename, contentType = 'application/octet-stream') {
  const blob = new Blob([bytes], { type: contentType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportSaveBackup() {
  if (!saveOriginalBytes) {
    return;
  }
  downloadBytes(saveOriginalBytes, 'DATA0.original.bak');
  setStatus('Backup original do DATA0 baixado. O arquivo importado não foi alterado.');
}

function exportCurrentSave() {
  const deck = currentDeck();
  if (!deck || !['save', 'save-recipe'].includes(deck.source) || !saveDeck || !saveOriginalBytes) {
    return;
  }

  const errors = validateDeck(deck.working, banlist);
  if (errors.length > 0 && !applyBanlistToSave) {
    setStatus('Corrija as validações do deck antes de gerar o DATA0.', true);
    return;
  }

  try {
    const banlistState = applyBanlistToSave
      ? { entries: banlist, name: elements['banlist-name'].value }
      : null;
    const userRecipes = saveRecipeDecks.map((recipe) => ({
      index: recipe.recipeIndex,
      deck: recipe.working
    }));
    const patched = patchTagForce1UsSave(
      saveOriginalBytes,
      saveDeck.working,
      gameCardCatalog,
      banlistState,
      userRecipes
    );
    downloadBytes(patched, 'DATA0');
    const warning = errors.length
      ? ' Atenção: o deck ainda excede uma ou mais restrições da lista aplicada.'
      : '';
    setStatus(
      `DATA0 editado baixado com ${userRecipes.length} receita(s) salva(s)${applyBanlistToSave ? ' e a lista de restrições aplicada' : ''}. O original continua intacto; faça backup antes de substituir o arquivo do save.${warning}`
    );
  } catch (error) {
    setStatus(`Não foi possível gerar o DATA0: ${error.message}`, true);
  }
}

function addCard(cardId, requestedSection = null) {
  const deck = currentDeck();
  if (!deck) {
    setStatus('Selecione um deck antes de adicionar cartas.', true);
    return;
  }

  const card = cardCatalog.get(cardId);
  const isFusion = isFusionCard(card);
  const isRitual = card
    && card.kind === 'monster' && card.category && card.category.startsWith('Ritual');
  const targetSection = requestedSection || (isFusion ? 'extra' : 'main');
  if (!canPlaceCardInSection(card, targetSection)) {
    setStatus(`${card ? card.name : displayName(cardId)} não pode ser adicionado à seção ${targetSection}.`, true);
    return;
  }

  const max = targetSection === 'main' ? 80 : 15;
  if (deck.working[targetSection].length >= max) {
    renderEditor();
    setStatus(`A seção ${targetSection} já atingiu o máximo de ${max} cartas.`, true);
    return;
  }

  let linkedCardIds = [];
  let materialWarning = '';
  if (isFusion && targetSection === 'extra') {
    if (!parseFusionMaterialIds(card, cardCatalog)) {
      materialWarning = 'Não foi possível identificar automaticamente os materiais pela descrição.';
    } else {
      linkedCardIds = parseExplicitLinkedCardIds(card, cardCatalog);
    }
  } else if (isRitual && targetSection === 'main') {
    linkedCardIds = parseExplicitLinkedCardIds(card, cardCatalog);
  }

  let addedMaterials = [];
  const requiredCounts = new Map();
  for (const linkedCardId of linkedCardIds) {
    requiredCounts.set(linkedCardId, (requiredCounts.get(linkedCardId) || 0) + 1);
  }

  for (const [linkedCardId, requiredCount] of requiredCounts) {
    const mainCount = deck.working.main.filter((id) => id === linkedCardId).length;
    const missingCount = Math.max(0, requiredCount - mainCount);
    if (missingCount === 0) {
      continue;
    }

    const totalCount = [
      ...deck.working.main,
      ...deck.working.extra,
      ...deck.working.side
    ].filter((id) => id === linkedCardId).length;
    const allowedCopies = banlist.has(linkedCardId) ? banlist.get(linkedCardId) : 3;
    if (totalCount + missingCount > allowedCopies) {
      materialWarning = `${displayName(linkedCardId)} não foi adicionado porque excederia o limite de cópias.`;
      break;
    }
    addedMaterials.push(...Array(missingCount).fill(linkedCardId));
  }

  const cardsAddedToMain = addedMaterials.length + (targetSection === 'main' ? 1 : 0);
  if (deck.working.main.length + cardsAddedToMain > 80) {
    materialWarning = 'Não há espaço no Deck Principal para todas as cartas vinculadas.';
  }
  if (materialWarning) {
    addedMaterials = [];
  }

  deck.working[targetSection].push(cardId);
  deck.working.main.push(...addedMaterials);
  render();
  if (materialWarning) {
    const sectionLabel = targetSection === 'extra' ? 'Extra/Fusion' : 'Deck Principal';
    setStatus(`${card.name} adicionada ao ${sectionLabel}. ${materialWarning}`);
  } else if (addedMaterials.length > 0) {
    const names = [...new Set(addedMaterials.map(displayName))];
    if (isFusion) {
      setStatus(`${card.name} adicionada ao Extra/Fusion com materiais no Deck Principal: ${names.join(', ')}.`);
    } else {
      setStatus(`${card.name} adicionada ao Deck Principal com cartas vinculadas: ${names.join(', ')}.`);
    }
  } else {
    const sectionName = targetSection === 'main' ? 'Deck Principal' : targetSection === 'extra' ? 'Extra/Fusion' : 'Side';
    setStatus(`${card.name} adicionada ao ${sectionName}.`);
  }
}

function exportCurrentDeck() {
  const deck = currentDeck();
  if (!deck) {
    return;
  }

  const cardsWithoutYdkCode = new Set(
    [...deck.working.main, ...deck.working.extra, ...deck.working.side]
      .filter((cardId) => String(cardId).startsWith('internal:')
        && !getCardForDeckId(cardId)?.passcode)
  );
  if (cardsWithoutYdkCode.size > 0) {
    setStatus(
      `Não é possível exportar: ${cardsWithoutYdkCode.size} carta(s) deste deck não têm código YDK. Substitua-as antes de exportar.`,
      true
    );
    return;
  }

  const errors = validateDeck(deck.working, banlist);
  if (errors.length > 0) {
    setStatus('Corrija as validações antes de exportar o YDK.', true);
    return;
  }

  const ydkDeck = Object.fromEntries(
    Object.entries(deck.working).map(([section, ids]) => [
      section,
      ids.map((cardId) => String(getCardForDeckId(cardId)?.passcode || cardId))
    ])
  );
  const blob = new Blob([serializeYdk(ydkDeck)], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${deck.name.replace(/[<>:"/\\|?*]/g, '_')}.ydk`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setStatus(`Exportado ${link.download}. Isso não altera o save PSP.`);
}

elements['save-folder'].addEventListener('change', async (event) => {
  const files = [...event.target.files];
  if (files.length === 0) {
    return;
  }

  try {
    if (!gameCardCatalog.size) {
      throw new Error('Importe primeiro o ISO Tag Force 1 para mapear os IDs internos das cartas.');
    }

    const dataFiles = files.filter((file) => file.name.toUpperCase() === 'DATA0');
    if (dataFiles.length !== 1) {
      throw new Error(`A pasta deve conter exatamente um arquivo DATA0; encontrados ${dataFiles.length}.`);
    }

    const bytes = new Uint8Array(await dataFiles[0].arrayBuffer());
    const parsedSave = parseTagForce1UsSave(bytes, gameCardCatalog);
    const missingSaveCardIds = new Set();
    const missingDlcCardIds = new Set();
    const mapSaveDeck = (rawDeck, missingIds) => mapInternalDeck(rawDeck, missingIds);
    const mappedDeck = mapSaveDeck(parsedSave.deck, missingSaveCardIds);
    const name = parsedSave.name.trim() || 'Deck atual do Save';
    const nextSaveDeck = {
      duelist: 'SAVE DO JOGADOR · TAG FORCE 1 US',
      name,
      source: 'save',
      original: cloneDeck(mappedDeck),
      working: cloneDeck(mappedDeck)
    };
    const nextSaveRecipes = parsedSave.userRecipes.map((recipe) => {
      const recipeDeck = mapSaveDeck(recipe.deck, missingSaveCardIds);
      return {
        duelist: 'USER RECIPES · TAG FORCE 1 US',
        name: recipe.name,
        source: 'save-recipe',
        recipeIndex: recipe.index,
        original: cloneDeck(recipeDeck),
        working: cloneDeck(recipeDeck)
      };
    });

    const cardIdsByName = new Map(
      [...gameCardCatalog.values()].map((card) => [normalizeCardName(card.name), card.id])
    );
    const nextDlcCardIds = new Set();
    const unmatchedDlcCardNames = [];
    const fileWarnings = [];
    let loadedYgcCount = 0;
    for (const file of files.filter((entry) => /\.ygc$/i.test(entry.name))) {
      try {
        const parsed = parseTagForce1Ygc(new Uint8Array(await file.arrayBuffer()));
        loadedYgcCount += 1;
        const cardId = cardIdsByName.get(normalizeCardName(parsed.name));
        if (cardId) {
          nextDlcCardIds.add(cardId);
        } else {
          unmatchedDlcCardNames.push(parsed.name);
        }
      } catch (error) {
        fileWarnings.push(`${file.name}: ${error.message}`);
      }
    }

    const nextDlcDecks = [];
    for (const file of files.filter((entry) => /\.ygr$/i.test(entry.name))) {
      try {
        const parsed = parseTagForce1Ygr(new Uint8Array(await file.arrayBuffer()));
        const deck = mapInternalDeck(parsed.deck, missingDlcCardIds);
        nextDlcDecks.push({
          duelist: 'DECKS DLC',
          name: parsed.name.trim() || file.name.replace(/\.ygr$/i, ''),
          source: 'dlc-recipe',
          relativePath: file.webkitRelativePath || file.name,
          original: cloneDeck(deck),
          working: cloneDeck(deck)
        });
      } catch (error) {
        fileWarnings.push(`${file.name}: ${error.message}`);
      }
    }

    const nextYglLists = [];
    for (const file of files.filter((entry) => /\.ygl$/i.test(entry.name))) {
      try {
        const parsed = parseTagForce1Ygl(new Uint8Array(await file.arrayBuffer()));
        nextYglLists.push({
          fileName: file.name,
          name: parsed.name,
          restrictions: mapYglRestrictions(parsed.restrictions)
        });
      } catch (error) {
        fileWarnings.push(`${file.name}: ${error.message}`);
      }
    }

    saveDeckCardIds.clear();
    for (const cardId of missingSaveCardIds) {
      saveDeckCardIds.add(cardId);
    }
    saveDlcDeckCardIds.clear();
    for (const cardId of missingDlcCardIds) {
      saveDlcDeckCardIds.add(cardId);
    }
    dlcCardIds.clear();
    for (const cardId of nextDlcCardIds) {
      dlcCardIds.add(cardId);
    }
    saveDeck = nextSaveDeck;
    saveRecipeDecks = nextSaveRecipes;
    saveDlcDecks = nextDlcDecks;
    saveDataBanlist = new Map(parsedSave.banlist);
    saveDataBanlistName = parsedSave.banlistName || 'Lista ativa do save';
    saveFolderYglLists = nextYglLists;
    banlist = new Map(saveDataBanlist);
    banlistName = saveDataBanlistName;
    applyBanlistToSave = false;
    elements['banlist-name'].value = banlistName;
    saveOriginalBytes = bytes.slice();
    updateSaveYglOptions(saveFolderYglLists);
    elements['save-ygl-select'].value = 'data0';
    rebuildDeckList();
    rebuildCardCatalog();
    activeDeckIndex = 0;
    render();

    const warnings = [
      ...fileWarnings,
      ...unmatchedDlcCardNames.map((cardName) => `Carta DLC não encontrada no catálogo: ${cardName}`)
    ];
    const warningSummary = warnings.length
      ? ` Avisos (${warnings.length}): ${warnings.slice(0, 3).join(' · ')}${warnings.length > 3 ? ' · …' : ''}`
      : '';
    setStatus(
      `Pasta carregada: DATA0, ${loadedYgcCount} carta(s) YGC (${nextDlcCardIds.size} vinculada(s)), ${nextDlcDecks.length} deck(s) YGR e ${nextYglLists.length} lista(s) YGL. O original não foi sobrescrito.${warningSummary}`,
      warnings.length > 0
    );
  } catch (error) {
    setStatus(`Falha ao carregar a pasta do save: ${error.message}`, true);
  } finally {
    event.target.value = '';
  }
});

elements['save-ygl-select'].addEventListener('change', () => {
  const selected = elements['save-ygl-select'].value;
  if (selected === 'custom') {
    return;
  }
  if (selected === 'default') {
    banlist = new Map();
    banlistName = 'Default Settings';
    applyBanlistToSave = Boolean(saveOriginalBytes);
  } else if (selected === 'game-original') {
    banlist = new Map(gameOriginalBanlist);
    banlistName = 'Game Original';
    applyBanlistToSave = Boolean(saveOriginalBytes);
  } else if (selected === 'data0') {
    banlist = new Map(saveDataBanlist);
    banlistName = saveDataBanlistName;
    applyBanlistToSave = false;
  } else {
    const index = Number(selected.replace(/^save-ygl:/, ''));
    const list = selected.startsWith('save-ygl:') ? saveFolderYglLists[index] : null;
    if (!list) {
      setStatus(`Lista YGL selecionada inválida: ${selected}.`, true);
      return;
    }
    banlist = new Map(list.restrictions);
    banlistName = list.name;
    applyBanlistToSave = true;
  }
  elements['banlist-name'].value = banlistName;
  render();
  setStatus(`Banlist selecionada: ${banlistName}.`);
});

elements['save-backup-button'].addEventListener('click', exportSaveBackup);
elements['save-export-button'].addEventListener('click', exportCurrentSave);
elements['remove-copy-limit-violations'].addEventListener('click', () => {
  const deck = currentDeck();
  if (!deck) {
    return;
  }
  const { deck: updatedDeck, removedCount } = removeDeckCopyLimitViolations(deck.working, banlist);
  if (removedCount === 0) {
    return;
  }
  deck.working = updatedDeck;
  render();
  const copiesLabel = removedCount === 1 ? 'cópia removida' : 'cópias removidas';
  setStatus(`${removedCount} ${copiesLabel} acima do limite em "${deck.name}".`);
});
elements['remove-copy-limit-violations-all'].addEventListener('click', () => {
  const { correctedDeckCount, removedCount } = removeCopyLimitViolationsFromDecks(decks, banlist);
  if (removedCount === 0) {
    return;
  }
  render();
  const copiesLabel = removedCount === 1 ? 'cópia removida' : 'cópias removidas';
  const decksLabel = correctedDeckCount === 1 ? 'deck' : 'decks';
  setStatus(`${removedCount} ${copiesLabel} acima do limite em ${correctedDeckCount} ${decksLabel}.`);
});

elements['game-iso'].addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (!file) {
    return;
  }

  setStatus(`Lendo catálogo de cartas de ${file.name}...`);
  try {
    const gameData = await parseTagForce1Game(file);
    gameCardCatalog = gameData.cards;
   gameOriginalBanlist = mapYglRestrictions(gameData.gameOriginalBanlist);
   updateSaveYglOptions(saveFolderYglLists);
    gameUnresolvedCardIds.clear();
    for (const internalId of gameData.unresolvedCardIds) {
      gameUnresolvedCardIds.add(`internal:${internalId}`);
    }
    gameDecks = gameData.decks.map((recipe) => {
      const original = {
        main: recipe.main,
        extra: recipe.extra,
        side: recipe.side
      };
      return {
        duelist: recipe.duelist,
        name: recipe.name,
        source: 'Tag Force 1',
        recipeId: recipe.recipeId,
        original: cloneDeck(original),
        working: cloneDeck(original)
      };
    });
    rebuildDeckList();
    activeDeckIndex = saveDeck ? 0 : (gameDecks.length ? 0 : -1);
    rebuildCardCatalog();
    const cardsWithYdkCode = [...gameCardCatalog.values()].filter((card) => card.passcode).length;
    const duelistCount = new Set(gameDecks.map((deck) => deck.duelist)).size;
    const unresolvedLabels = [...gameUnresolvedCardIds]
      .slice(0, 5)
      .map((cardId) => cardId.replace(/^internal:/, ''))
      .join(', ');
    const unresolvedNote = gameUnresolvedCardIds.size
      ? ` IDs internos sem registro no catálogo: ${unresolvedLabels}${gameUnresolvedCardIds.size > 5 ? ', …' : ''}.`
      : '';
    setStatus(
      `Tag Force 1 carregado: ${gameCardCatalog.size} cartas (${cardsWithYdkCode} com código YDK), ${gameDecks.length} decks em ${duelistCount} grupos e lista Game Original com ${gameOriginalBanlist.size} restrições.${unresolvedNote}`
    );
    render();
  } catch (error) {
    setStatus(`Falha ao ler o ISO: ${error.message}`, true);
  } finally {
    event.target.value = '';
  }
});

elements['deck-folder'].addEventListener('change', async (event) => {
  importedYdkDecks = [];
  gameDeckCardIds.clear();
  const files = [...event.target.files].filter((file) => file.name.toLowerCase().endsWith('.ydk'));
  const errors = [];

  for (const file of files) {
    try {
      const parsed = parseYdk(await file.text());
      for (const cardId of [...parsed.main, ...parsed.extra, ...parsed.side]) {
        addCardToCatalog(cardId);
      }

      const relativePath = file.webkitRelativePath || file.name;
      importedYdkDecks.push({
        duelist: getDuelistName(relativePath),
        name: friendlyDeckName(file.name, importedYdkDecks.length),
        relativePath,
        original: parsed,
        working: cloneDeck(parsed)
      });
    } catch (error) {
      errors.push(`${file.webkitRelativePath || file.name}: ${error.message}`);
    }
  }

  rebuildDeckList();
  activeDeckIndex = importedYdkDecks.length
    ? importedDeckOffset()
    : (saveDeck || gameDecks.length ? 0 : -1);
  rebuildCardCatalog();
  if (errors.length) {
    setStatus(`Importados ${importedYdkDecks.length} decks YDK; ${errors.length} arquivo(s) não puderam ser lidos: ${errors.slice(0, 3).join(' · ')}`, true);
  } else if (importedYdkDecks.length === 0) {
    setStatus('A pasta selecionada não contém arquivos .ydk.', true);
  } else {
    setStatus(`${importedYdkDecks.length} decks YDK importados; ${gameDecks.length} decks do jogo disponíveis.`);
  }

  render();
});

elements['edit-banlist'].addEventListener('click', () => {
  elements['banlist-name'].value = banlistName;
  renderBanlistEditor();
  elements['banlist-dialog'].showModal();
});
elements['close-banlist'].addEventListener('click', () => elements['banlist-dialog'].close());
elements['banlist-search'].addEventListener('input', renderBanlistEditor);
elements['export-banlist'].addEventListener('click', exportBanlist);
elements['export-ygl'].addEventListener('click', exportYglBanlist);
elements['banlist-name'].addEventListener('input', () => {
  banlistName = elements['banlist-name'].value;
  markBanlistForSave();
});
window.addEventListener('scroll', () => {
  if (activeTooltipTarget) {
    positionCardTooltip(activeTooltipTarget);
  }
}, true);
window.addEventListener('resize', () => {
  if (activeTooltipTarget) {
    positionCardTooltip(activeTooltipTarget);
  }
});
elements['deck-search'].addEventListener('input', renderDeckList);
elements['card-search'].addEventListener('input', renderCardList);
elements['toggle-card-filters'].addEventListener('click', () => {
  const isOpen = !elements['filter-sidebar'].hidden;
  elements['filter-sidebar'].hidden = isOpen;
  elements['toggle-card-filters'].setAttribute('aria-expanded', String(!isOpen));
});
elements['close-card-filters'].addEventListener('click', () => {
  elements['filter-sidebar'].hidden = true;
  elements['toggle-card-filters'].setAttribute('aria-expanded', 'false');
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !elements['filter-sidebar'].hidden) {
    elements['filter-sidebar'].hidden = true;
    elements['toggle-card-filters'].setAttribute('aria-expanded', 'false');
  }
});
elements['card-filter-kind'].addEventListener('change', () => {
  updateCardFilterOptions();
  renderCardList();
});
for (const id of [
  'card-filter-category',
  'card-filter-attribute',
  'card-filter-race',
  'card-filter-level'
]) {
  elements[id].addEventListener('change', renderCardList);
}
elements['card-effect-search'].addEventListener('input', renderCardList);
elements['card-sort'].addEventListener('change', renderCardList);
elements['clear-card-filters'].addEventListener('click', () => {
  elements['card-search'].value = '';
  elements['card-effect-search'].value = '';
  elements['card-sort'].value = 'name';
  for (const id of [
    'card-filter-kind',
    'card-filter-category',
    'card-filter-attribute',
    'card-filter-race',
    'card-filter-level'
  ]) {
    elements[id].value = '';
  }
  updateCardFilterOptions();
  renderCardList();
});
elements['export-button'].addEventListener('click', exportCurrentDeck);
elements['reset-button'].addEventListener('click', () => {
  const deck = currentDeck();
  if (deck) {
    deck.working = cloneDeck(deck.original);
    render();
  }
});

configureDeckDropTarget('main');
configureDeckDropTarget('extra');
configureDeckDropTarget('side');

render();
