import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { POKEMON_PICTURES } from '../logic/pexeso';

/** SCRUM-398: one spoken name per Pokémon card, in the same MP3 format as the English words. */
const dir = 'public/audio/pokemon';

/** The 4-byte header of the first MPEG audio frame, after an ID3v2 tag if there is one. */
function firstFrameHeader(bytes: Uint8Array): number {
  let offset = 0;
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const size = (bytes[6] << 21) | (bytes[7] << 14) | (bytes[8] << 7) | bytes[9];
    offset = 10 + size + (bytes[5] & 0x10 ? 10 : 0);
  }
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

test('there is exactly one audio file per Pokémon picture', () => {
  const files = readdirSync(dir).sort();
  expect(files).toEqual(POKEMON_PICTURES.map((id) => `${id}.mp3`).sort());
});

test.each(POKEMON_PICTURES)('%s.mp3 is MPEG-2 Layer III, 24 kHz, mono, 64 kbps', (id) => {
  const header = firstFrameHeader(readFileSync(`${dir}/${id}.mp3`));
  expect(header >>> 21, 'frame sync').toBe(0x7ff);
  expect((header >>> 19) & 3, 'version (2 = MPEG-2)').toBe(2);
  expect((header >>> 17) & 3, 'layer (1 = Layer III)').toBe(1);
  expect((header >>> 12) & 15, 'bitrate index (8 = 64 kbps in MPEG-2 Layer III)').toBe(8);
  expect((header >>> 10) & 3, 'sample rate index (1 = 24 kHz in MPEG-2)').toBe(1);
  expect((header >>> 6) & 3, 'channel mode (3 = mono)').toBe(3);
});
