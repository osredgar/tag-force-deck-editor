const SECTOR_SIZE = 2048;

export function readUint32(bytes, offset, context) {
  if (offset < 0 || offset + 4 > bytes.length) {
    throw new Error(`${context}: arquivo truncado.`);
  }

  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, true);
}

async function readRange(file, offset, length) {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length)
    || offset < 0 || length < 0 || offset + length > file.size) {
    throw new Error('O ISO contém um endereço de arquivo inválido.');
  }

  return new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());
}

function parseDirectoryRecord(bytes, offset, context) {
  const recordLength = bytes[offset];
  if (recordLength < 34 || offset + recordLength > bytes.length) {
    throw new Error(`${context}: registro ISO inválido.`);
  }

  const nameLength = bytes[offset + 32];
  if (33 + nameLength > recordLength) {
    throw new Error(`${context}: nome de arquivo ISO inválido.`);
  }

  const rawName = bytes.subarray(offset + 33, offset + 33 + nameLength);
  const name = rawName.length === 1 && rawName[0] < 2
    ? ''
    : String.fromCharCode(...rawName).replace(/;\d+$/, '');
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, recordLength);

  return {
    name,
    extent: view.getUint32(2, true),
    size: view.getUint32(10, true),
    isDirectory: Boolean(bytes[offset + 25] & 2)
  };
}

async function readDirectory(file, extent, size) {
  const bytes = await readRange(file, extent * SECTOR_SIZE, size);
  const entries = [];
  let offset = 0;

  while (offset < bytes.length) {
    if (bytes[offset] === 0) {
      offset = (Math.floor(offset / SECTOR_SIZE) + 1) * SECTOR_SIZE;
      continue;
    }

    const entry = parseDirectoryRecord(bytes, offset, 'Diretório');
    if (entry.name) {
      entries.push(entry);
    }
    offset += bytes[offset];
  }

  return entries;
}

export async function findIsoFile(file, path) {
  if (!file || typeof file.slice !== 'function' || !Number.isSafeInteger(file.size)) {
    throw new Error('Selecione um arquivo ISO válido.');
  }

  const descriptor = await readRange(file, 16 * SECTOR_SIZE, SECTOR_SIZE);
  const descriptorText = String.fromCharCode(...descriptor.subarray(1, 6));
  if (descriptor[0] !== 1 || descriptorText !== 'CD001' || descriptor[6] !== 1) {
    throw new Error('O arquivo selecionado não contém um ISO 9660 válido.');
  }

  const blockSize = new DataView(
    descriptor.buffer,
    descriptor.byteOffset,
    descriptor.byteLength
  ).getUint16(128, true);
  if (blockSize !== SECTOR_SIZE) {
    throw new Error(`Tamanho de bloco ISO não suportado: ${blockSize}.`);
  }

  const root = parseDirectoryRecord(descriptor, 156, 'Diretório raiz');
  let current = { extent: root.extent, size: root.size, isDirectory: true };

  for (const component of path.split('/').filter(Boolean)) {
    if (!current.isDirectory) {
      throw new Error(`O caminho ISO não é um diretório: ${component}.`);
    }

    const entries = await readDirectory(file, current.extent, current.size);
    const target = component.toUpperCase();
    current = entries.find((entry) => entry.name.toUpperCase() === target);
    if (!current) {
      throw new Error(`Arquivo não encontrado no ISO: ${component}.`);
    }
  }

  if (current.isDirectory) {
    throw new Error(`O caminho ISO aponta para um diretório: ${path}.`);
  }

  return readRange(file, current.extent * SECTOR_SIZE, current.size);
}

export function extractEhpMembers(bytes) {
  if (bytes.length < 16
    || bytes[0] !== 0x45
    || bytes[1] !== 0x48
    || bytes[2] !== 0x50
    || bytes[3] !== 0x03) {
    throw new Error('Arquivo EHP inválido no ISO do jogo.');
  }

  const declaredSize = readUint32(bytes, 4, 'Cabeçalho EHP');
  const count = readUint32(bytes, 12, 'Cabeçalho EHP');
  if (declaredSize > bytes.length || declaredSize < 16 || 16 + count * 8 > declaredSize) {
    throw new Error('Tabela de arquivos EHP inválida.');
  }

  const members = new Map();
  for (let index = 0; index < count; index += 1) {
    const entryOffset = 16 + index * 8;
    const nameOffset = readUint32(bytes, entryOffset, 'Tabela EHP');
    const dataOffset = readUint32(bytes, entryOffset + 4, 'Tabela EHP');
    if (nameOffset >= declaredSize || dataOffset >= declaredSize) {
      throw new Error('Entrada EHP aponta para fora do arquivo.');
    }

    let nameEnd = nameOffset;
    while (nameEnd < declaredSize && bytes[nameEnd] !== 0) {
      nameEnd += 1;
    }
    if (nameEnd >= declaredSize || nameEnd + 5 > declaredSize) {
      throw new Error('Nome de arquivo EHP truncado.');
    }

    const name = String.fromCharCode(...bytes.subarray(nameOffset, nameEnd));
    const memberSize = readUint32(bytes, nameEnd + 1, 'Entrada EHP');
    if (dataOffset + memberSize > declaredSize) {
      throw new Error(`Conteúdo EHP truncado: ${name}.`);
    }
    members.set(name.toLowerCase(), bytes.slice(dataOffset, dataOffset + memberSize));
  }

  return members;
}

export function readUtf16String(bytes, offset, context) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset + 1 >= bytes.length || offset % 2 !== 0) {
    throw new Error(`${context}: endereço UTF-16 inválido.`);
  }

  let end = offset;
  while (end + 1 < bytes.length && (bytes[end] !== 0 || bytes[end + 1] !== 0)) {
    end += 2;
  }
  if (end + 1 >= bytes.length) {
    throw new Error(`${context}: texto sem terminador.`);
  }

  return new TextDecoder('utf-16le').decode(bytes.subarray(offset, end));
}
