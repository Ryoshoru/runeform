import { gunzipSync as unpack, unzlibSync } from 'fflate';
export const gunzipSync = (bytes) => Buffer.from(unpack(bytes));
export const inflateSync = (bytes) => Buffer.from(unzlibSync(bytes));
