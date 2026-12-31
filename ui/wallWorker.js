import { probeWalls } from './wallProbes.js';

let topology;
self.onmessage = ({ data: { job, tree, lane, retain } }) => {
  job.faces ??= topology;
  topology = retain ? job.faces : null;
  // An older print worker in an open tab can load the new helper
  // after an update. Its requests omit retain and expect full arrays.
  const result = probeWalls(job, tree, lane, retain !== undefined);
  const transfers = [result.values.buffer, result.opposite.buffer];
  if (result.protectedFaces) transfers.push(result.protectedFaces.buffer);
  self.postMessage(result, transfers);
};
