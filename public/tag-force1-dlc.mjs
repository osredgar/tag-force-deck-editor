const MAGIC = [0x59, 0x47, 0x54, 0x46];
const FILE_TYPES = { ygc: 0, ygr: 1 };
const RANDOM_MULTIPLIER = 0x41c64e6d;
const RANDOM_INCREMENT = 0x3039;

function asBytes(input, extension) {
  if (input instanceof Uint8Array) {
    return input;
  }
  if (input instanceof ArrayBuffer) {
    return new Uint8Array(input);
  }
  throw new TypeError(`O arquivo ${extension.toUpperCase()} precisa ser um Uint8Array ou ArrayBuffer.`);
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
      throw new Error('Cabeçalho DLC truncado na tabela de nomes.');
    }
    const length = view.getUint16(offset, true);
    offset += 2;
    if (length < 1 || offset + length * 2 > headerSize - 2) {
      throw new Error('Nome de idioma inválido no arquivo DLC.');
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
      throw new Error('Nome sem terminador UTF-16 no arquivo DLC.');
    }
    names.push(name);
    offset += length * 2;
  }

  if (offset !== headerSize - 2) {
    throw new Error('Tabela de nomes DLC não corresponde ao tamanho do cabeçalho.');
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

function transformPayload(bytes, offset, length, seed) {
  for (const [left, right] of getSwaps(seed, length)) {
    const leftOffset = offset + left;
    const rightOffset = offset + right;
    const value = bytes[leftOffset];
    bytes[leftOffset] = bytes[rightOffset];
    bytes[rightOffset] = value;
  }
}

function parseContainer(input, extension) {
  const bytes = asBytes(input, extension);
  if (bytes.length < 20 || MAGIC.some((value, index) => bytes[index] !== value)) {
    throw new Error(`Arquivo ${extension.toUpperCase()} inválido: assinatura YGTF não encontrada.`);
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const seed = view.getUint16(4, true);
  const kind = view.getUint16(6, true);
  const dataOffset = view.getUint32(8, true);
  if (kind !== FILE_TYPES[extension]) {
    throw new Error(`Tipo de arquivo YGTF incompatível com ${extension.toUpperCase()}: ${kind}.`);
  }
  if (dataOffset < 14 || dataOffset > bytes.length - 4 || dataOffset % 2 !== 0) {
    throw new Error(`Offset de dados inválido no arquivo ${extension.toUpperCase()}.`);
  }
  if (checksumFile(bytes) !== view.getUint16(bytes.length - 2, true)) {
    throw new Error(`Checksum externo inválido no arquivo ${extension.toUpperCase()}.`);
  }
  if (checksumHeader(bytes, dataOffset) !== view.getUint16(dataOffset - 2, true)) {
    throw new Error(`Checksum do cabeçalho inválido no arquivo ${extension.toUpperCase()}.`);
  }

  const names = readNames(bytes, dataOffset);
  const payload = bytes.slice();
  const payloadLength = bytes.length - dataOffset - 2;
  transformPayload(payload, dataOffset, payloadLength, seed);
  const payloadView = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  if (checksumData(payload, dataOffset, payloadLength)
    !== payloadView.getUint16(bytes.length - 4, true)) {
    throw new Error(`Checksum dos dados inválido no arquivo ${extension.toUpperCase()}.`);
  }

  return {
    name: names[1] || names[0],
    names,
    payload,
    dataOffset
  };
}

export function parseTagForce1Ygc(input) {
  return parseContainer(input, 'ygc');
}

export function parseTagForce1Ygr(input) {
  const parsed = parseContainer(input, 'ygr');
  const view = new DataView(parsed.payload.buffer, parsed.payload.byteOffset, parsed.payload.byteLength);
  const dataEnd = parsed.payload.length - 4;
  let offset = parsed.dataOffset + 8;

  const readSection = (section, capacity) => {
    if (offset + 2 > dataEnd) {
      throw new Error(`Contagem truncada na seção ${section} do arquivo YGR.`);
    }
    const count = view.getUint16(offset, true);
    offset += 2;
    if (count > capacity || offset + count * 2 > dataEnd) {
      throw new Error(`Contagem inválida na seção ${section} do arquivo YGR: ${count}.`);
    }
    const cards = [];
    for (let index = 0; index < count; index += 1) {
      const cardId = view.getUint16(offset, true);
      offset += 2;
      if (cardId === 0 || cardId > 0x1fff) {
        throw new Error(`ID interno inválido na seção ${section} do arquivo YGR: ${cardId}.`);
      }
      cards.push(cardId);
    }
    return cards;
  };

  const main = readSection('Principal', 80);
  const extra = readSection('Fusion', 15);
  const side = readSection('Side', 15);
  return {
    name: parsed.name,
    names: parsed.names,
    deck: { main, extra, side }
  };
}
