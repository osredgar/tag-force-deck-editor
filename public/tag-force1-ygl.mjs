const MAGIC = [0x59, 0x47, 0x54, 0x46];
const LIST_KIND = 2;
const MIN_CARD_ID = 4007;
const MAX_CARD_ID = 6957;
const MAX_ENTRIES = 0x0a28;
const DEFAULT_SEED = 0x4998;
const RANDOM_MULTIPLIER = 0x41c64e6d;
const RANDOM_INCREMENT = 0x3039;

function asBytes(input) {
  if (input instanceof Uint8Array) {
    return input;
  }
  if (input instanceof ArrayBuffer) {
    return new Uint8Array(input);
  }
  throw new TypeError('O arquivo YGL precisa ser um Uint8Array ou ArrayBuffer.');
}

function checksumHeader(bytes, headerSize) {
  let sum = 0x4654;
  for (let index = 0; index < headerSize - 2; index += 1) {
    sum = (sum + bytes[index]) & 0xffff;
  }
  return sum;
}

function checksumData(bytes, offset, length) {
  let sum = 0x5847;
  for (let index = 0; index < length - 2; index += 1) {
    sum = (sum + (bytes[offset + index] >> (index & 3))) & 0xffff;
  }
  return sum;
}

function checksumFile(bytes) {
  let sum = 0x573;
  for (let index = 0; index < bytes.length - 2; index += 1) {
    sum = (~(sum + bytes[index])) & 0xffff;
  }
  return sum;
}

function readNames(bytes, headerSize) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const names = [];
  let offset = 12;

  for (let language = 0; language < 6; language += 1) {
    if (offset + 2 > headerSize - 2) {
      throw new Error('Cabeçalho YGL truncado na tabela de nomes.');
    }
    const length = view.getUint16(offset, true);
    offset += 2;
    if (length < 1 || offset + length * 2 > headerSize - 2) {
      throw new Error('Nome de idioma inválido no arquivo YGL.');
    }

    let name = '';
    let terminated = false;
    for (let index = 0; index < length; index += 1) {
      const code = view.getUint16(offset + index * 2, true);
      if (code === 0) {
        terminated = true;
        break;
      }
      name += String.fromCharCode(code);
    }
    if (!terminated) {
      throw new Error('Nome sem terminador UTF-16 no arquivo YGL.');
    }
    names.push(name);
    offset += length * 2;
  }

  if (offset !== headerSize - 2) {
    throw new Error('Tabela de nomes YGL não corresponde ao tamanho do cabeçalho.');
  }
  return names;
}

function advanceRandom(state) {
  return (Math.imul(state, RANDOM_MULTIPLIER) + RANDOM_INCREMENT) >>> 0;
}

function getSwaps(seed, length) {
  let state = advanceRandom(seed & 0xffff);
  const count = (state >>> 16) & 0x1ff;
  const swaps = [];
  for (let index = 0; index < count; index += 1) {
    state = advanceRandom(state);
    const left = ((state >>> 16) & 0x7fff) % length;
    state = advanceRandom(state);
    const right = ((state >>> 16) & 0x7fff) % length;
    swaps.push([left, right]);
  }
  return swaps;
}

function transformPayload(bytes, offset, length, seed, reverse) {
  const swaps = getSwaps(seed, length);
  if (reverse) {
    swaps.reverse();
  }
  for (const [left, right] of swaps) {
    const leftOffset = offset + left;
    const rightOffset = offset + right;
    const value = bytes[leftOffset];
    bytes[leftOffset] = bytes[rightOffset];
    bytes[rightOffset] = value;
  }
}

export function parseTagForce1Ygl(input) {
  const bytes = asBytes(input);
  if (bytes.length < 20 || MAGIC.some((value, index) => bytes[index] !== value)) {
    throw new Error('Arquivo YGL inválido: assinatura YGTF não encontrada.');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const seed = view.getUint16(4, true);
  const kind = view.getUint16(6, true);
  const dataOffset = view.getUint32(8, true);
  if (kind !== LIST_KIND) {
    throw new Error(`Tipo de arquivo YGTF não suportado: ${kind}.`);
  }
  if (dataOffset < 14 || dataOffset > bytes.length - 4 || dataOffset % 2 !== 0) {
    throw new Error('Offset de dados inválido no arquivo YGL.');
  }

  if (checksumFile(bytes) !== view.getUint16(bytes.length - 2, true)) {
    throw new Error('Checksum externo inválido no arquivo YGL.');
  }
  if (checksumHeader(bytes, dataOffset) !== view.getUint16(dataOffset - 2, true)) {
    throw new Error('Checksum do cabeçalho inválido no arquivo YGL.');
  }

  const names = readNames(bytes, dataOffset);
  const payload = bytes.slice();
  const payloadLength = bytes.length - dataOffset - 2;
  transformPayload(payload, dataOffset, payloadLength, seed, false);

  const payloadView = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const payloadChecksumOffset = bytes.length - 4;
  if (checksumData(payload, dataOffset, payloadLength)
    !== payloadView.getUint16(payloadChecksumOffset, true)) {
    throw new Error('Checksum dos dados inválido no arquivo YGL.');
  }

  const count = payloadView.getUint16(dataOffset, true);
  const entriesEnd = dataOffset + 2 + count * 4;
  if (count > MAX_ENTRIES || entriesEnd > payloadChecksumOffset) {
    throw new Error(`Quantidade inválida de entradas no arquivo YGL: ${count}.`);
  }

  const restrictions = new Map();
  for (let index = 0; index < count; index += 1) {
    const entryOffset = dataOffset + 2 + index * 4;
    const cardId = payloadView.getUint16(entryOffset, true);
    const limit = payloadView.getUint16(entryOffset + 2, true);
    if (cardId < MIN_CARD_ID || cardId > MAX_CARD_ID) {
      throw new Error(`ID de carta inválido na entrada YGL ${index + 1}: ${cardId}.`);
    }
    if (limit > 3) {
      throw new Error(`Limite inválido na entrada YGL ${index + 1}: ${limit}.`);
    }
    const key = `internal:${cardId}`;
    if (restrictions.has(key)) {
      throw new Error(`ID de carta duplicado no arquivo YGL: ${cardId}.`);
    }
    restrictions.set(key, limit);
  }

  return {
    name: names[1] || names[0],
    names,
    restrictions
  };
}

function resolveCardId(key, cardCatalog) {
  const internal = String(key).match(/^internal:(\d+)$/);
  const internalId = internal ? Number(internal[1]) : null;
  const card = internal
    ? [...cardCatalog.values()].find((candidate) => candidate.internalId === internalId)
    : cardCatalog.get(String(key));
  const cardId = card && card.internalId;
  if (!Number.isInteger(cardId) || cardId < MIN_CARD_ID || cardId > MAX_CARD_ID) {
    throw new Error(`A carta ${key} não tem um ID interno válido para o arquivo YGL.`);
  }
  return cardId;
}

function writeName(bytes, view, offset, name) {
  const length = name.length + 1;
  view.setUint16(offset, length, true);
  offset += 2;
  for (let index = 0; index < name.length; index += 1) {
    view.setUint16(offset + index * 2, name.charCodeAt(index), true);
  }
  view.setUint16(offset + name.length * 2, 0, true);
  return offset + length * 2;
}

export function serializeTagForce1Ygl(nameInput, restrictionsInput, cardCatalog, seed = DEFAULT_SEED) {
  if (!(restrictionsInput instanceof Map)) {
    throw new TypeError('A lista de restrições YGL precisa ser um Map.');
  }
  if (!(cardCatalog instanceof Map)) {
    throw new TypeError('O catálogo do Tag Force 1 precisa ser um Map.');
  }
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffff) {
    throw new RangeError('A semente do arquivo YGL deve estar entre 0 e 65535.');
  }

  const name = String(nameInput).trim();
  if (!name || name.includes('\0') || name.length > 63) {
    throw new Error('O nome da lista YGL deve ter entre 1 e 63 caracteres UTF-16.');
  }

  const entriesById = new Map();
  for (const [key, limit] of restrictionsInput) {
    if (!Number.isInteger(limit) || limit < 0 || limit > 3) {
      throw new Error(`Limite inválido para ${key}: ${limit}.`);
    }
    if (limit === 3) {
      continue;
    }
    const cardId = resolveCardId(key, cardCatalog);
    if (entriesById.has(cardId)) {
      throw new Error(`A carta ${cardId} aparece mais de uma vez na lista YGL.`);
    }
    entriesById.set(cardId, limit);
  }

  if (entriesById.size > MAX_ENTRIES) {
    throw new Error(`A lista YGL excede o limite de ${MAX_ENTRIES} entradas.`);
  }
  const entries = [...entriesById.entries()].sort(([left], [right]) => left - right);

  const languageNames = Array(6).fill(name);
  const namesSize = languageNames.reduce((size, value) => size + 2 + (value.length + 1) * 2, 0);
  const dataOffset = 12 + namesSize + 2;
  const payloadLength = 2 + entries.length * 4 + 2 + 2;
  const output = new Uint8Array(dataOffset + payloadLength + 2);
  const view = new DataView(output.buffer);

  output.set(MAGIC, 0);
  view.setUint16(4, seed, true);
  view.setUint16(6, LIST_KIND, true);
  view.setUint32(8, dataOffset, true);

  let nameOffset = 12;
  for (const languageName of languageNames) {
    nameOffset = writeName(output, view, nameOffset, languageName);
  }
  view.setUint16(dataOffset - 2, checksumHeader(output, dataOffset), true);

  view.setUint16(dataOffset, entries.length, true);
  for (const [index, [cardId, limit]] of entries.entries()) {
    const entryOffset = dataOffset + 2 + index * 4;
    view.setUint16(entryOffset, cardId, true);
    view.setUint16(entryOffset + 2, limit, true);
  }

  const payloadChecksumOffset = dataOffset + payloadLength - 2;
  view.setUint16(payloadChecksumOffset, checksumData(output, dataOffset, payloadLength), true);
  transformPayload(output, dataOffset, payloadLength, seed, true);
  view.setUint16(output.length - 2, checksumFile(output), true);
  return output;
}
