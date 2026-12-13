import { gunzipSync, inflateSync } from 'zlib';
import Bzip from 'seek-bzip';
import worker from 'lzma/src/lzma_worker.js';

// JS5 groups and pre-JS5 subfiles omit the four-byte bzip header.
// Use one decoder for both, including RSMV's legacy archive reader.
export function legacybz2(bytes) {
  return Buffer.from(Bzip.decode(Buffer.concat([Buffer.from('BZh9'), bytes])));
}

export function decompress(data) {
  if (data.readUInt32BE(0) === 0x5a4c4201) return inflateSync(data.subarray(8)); // NXT SQLite
  const type = data[0];
  const size = data.readUInt32BE(1);
  const offset = type === 0 ? 5 : 9;
  if (size > data.length - offset) throw Error('Truncated cache group.');
  // The optional trailing group version is outside the compressed data.
  const bytes = data.subarray(offset, offset + size);
  switch (type) {
    case 0:
      return bytes;
    case 1:
      return legacybz2(bytes);
    case 2:
      return gunzipSync(bytes);
    case 3: {
      // The standalone LZMA format stores an eight-byte little-endian
      // output length between its five properties bytes and payload.
      const length = Buffer.alloc(8);
      length.writeUInt32LE(data.readUInt32BE(5));
      const stream = Buffer.concat([bytes.subarray(0, 5), length, bytes.subarray(5)]);
      return Buffer.from(worker.LZMA.decompress(stream));
    }
    default:
      throw Error('Unsupported cache compression ' + type);
  }
}
