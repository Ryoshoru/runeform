// Run the browser helper module in real threads for local parity benchmarks.
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

if (!isMainThread) {
  globalThis.self = { postMessage: (data, transfer) => parentPort.postMessage(data, transfer) };
  await import(workerData);
  parentPort.on('message', (data) => self.onmessage({ data }));
}

export class WallWorker {
  static replies = 0;
  static sent = 0;
  constructor(url) {
    this.thread = new Worker(new URL(import.meta.url), { workerData: url.href });
    this.thread.on('message', (data) => {
      WallWorker.replies++;
      this.onmessage?.({ data });
    });
    this.thread.on('error', (error) => this.onerror?.({ error, preventDefault() {} }));
  }
  postMessage(data) {
    WallWorker.sent++;
    this.thread.postMessage(data);
  }
  terminate() {
    this.thread.terminate();
  }
}
