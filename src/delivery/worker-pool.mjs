export function createWorkerPool(capacity) {
  if (!Number.isSafeInteger(capacity) || capacity < 1) throw new Error('Worker capacity must be positive.');
  let active = 0;
  const waiting = [];

  function drain() {
    while (active < capacity && waiting.length > 0) {
      const { work, resolve, reject } = waiting.shift();
      active++;
      Promise.resolve().then(work).then(resolve, reject).finally(() => {
        active--;
        drain();
      });
    }
  }

  return work => new Promise((resolve, reject) => {
    waiting.push({ work, resolve, reject });
    drain();
  });
}
