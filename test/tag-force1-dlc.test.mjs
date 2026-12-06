import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseTagForce1Ygc,
  parseTagForce1Ygr
} from '../public/tag-force1-dlc.mjs';

const RANDOM_MULTIPLIER = 0x41c64e6d;
const RANDOM_INCREMENT = 0x3039;

function advanceRandom(state) {
  return (Math.imul(state, RANDOM_MULTIPLIER) + RANDOM_INCREMENT) >>> 0;
}

function getSwaps(seed, length) {
  let state = advanceRandom(seed);
  const swaps = [];
  for (let index = 0; index < ((state >>> 16) & 0x1ff); index += 1) {
    state = advanceRandom(state);
    const left = ((state >>> 16) & 0x7fff) % length;
    state = advanceRandom(state);
    const right = ((state >>> 16) & 0x7fff) % length;
    swaps.push([left, right]);
  }
  return swaps;
}

function checksumHeader(bytes, headerSize) {
  let sum = 0x4654;
  for (let index = 0; index < headerSize - 2; index += 1) {
    sum = (sum + bytes[index]) & 0xffff;
  }
  return sum;
}

function checksumData(bytes) {
  let sum = 0x5847;
  for (let index = 0; index < bytes.length; index += 1) {
    sum = (sum + (bytes[index] >> (index & 3))) & 0xffff;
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

function createDlcFile(type, payloadData, seed = 0x4998) {
  const names = Array(6).fill('DLC test');
  const namesSize = names.reduce((size, name) => size + 2 + (name.length + 1) * 2, 0);
  const dataOffset = 12 + namesSize + 2;
  const payload = new Uint8Array(258);
  payload.set(payloadData);
  const payloadView = new DataView(payload.buffer);
  payloadView.setUint16(256, checksumData(payload.subarray(0, 256)), true);

  const swaps = getSwaps(seed, payload.length);
  for (let index = swaps.length - 1; index >= 0; index -= 1) {
    const [left, right] = swaps[index];
    const value = payload[left];
    payload[left] = payload[right];
    payload[right] = value;
  }

  const output = new Uint8Array(dataOffset + payload.length + 2);
  const view = new DataView(output.buffer);
  output.set([0x59, 0x47, 0x54, 0x46], 0);
  view.setUint16(4, seed, true);
  view.setUint16(6, type, true);
  view.setUint32(8, dataOffset, true);
  let offset = 12;
  for (const name of names) {
    view.setUint16(offset, name.length + 1, true);
    offset += 2;
    for (let index = 0; index < name.length; index += 1) {
      view.setUint16(offset + index * 2, name.charCodeAt(index), true);
    }
    offset += (name.length + 1) * 2;
  }
  view.setUint16(dataOffset - 2, checksumHeader(output, dataOffset), true);
  output.set(payload, dataOffset);
  view.setUint16(output.length - 2, checksumFile(output), true);
  return output;
}

test('reads YGC localized card names and validates its YGTF container', () => {
  const payload = new Uint8Array(256);
  const parsed = parseTagForce1Ygc(createDlcFile(0, payload));

  assert.equal(parsed.name, 'DLC test');
  assert.deepEqual(parsed.names, Array(6).fill('DLC test'));
});

test('reads YGR main, Fusion and Side cards in their container order', () => {
  const payload = new Uint8Array(256);
  const view = new DataView(payload.buffer);
  let offset = 8;
  for (const cards of [[4007, 4008], [4010], [4012, 4013]]) {
    view.setUint16(offset, cards.length, true);
    offset += 2;
    for (const cardId of cards) {
      view.setUint16(offset, cardId, true);
      offset += 2;
    }
  }

  const parsed = parseTagForce1Ygr(createDlcFile(1, payload));
  assert.equal(parsed.name, 'DLC test');
  assert.deepEqual(parsed.deck, {
    main: [4007, 4008],
    extra: [4010],
    side: [4012, 4013]
  });
});

test('rejects mismatched and corrupted DLC containers', () => {
  const bytes = createDlcFile(0, new Uint8Array(256));
  assert.throws(() => parseTagForce1Ygr(bytes), /incompatível/);

  bytes[bytes.length - 1] ^= 0xff;
  assert.throws(() => parseTagForce1Ygc(bytes), /Checksum externo/);
});
