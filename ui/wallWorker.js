import { probeWalls } from './wallProbes.js';

self.onmessage = ({ data: { job, tree, lane } }) => {
  const result = probeWalls(job, tree, lane);
  const transfers = [result.values.buffer, result.opposite.buffer];
  if (result.protectedFaces) transfers.push(result.protectedFaces.buffer);
  self.postMessage(result, transfers);
};
