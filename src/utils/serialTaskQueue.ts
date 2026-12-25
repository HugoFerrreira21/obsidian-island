export type SerialTaskQueue = <T>(task: () => Promise<T>) => Promise<T>;

/** Runs tasks in invocation order and keeps the queue usable after a failure. */
export function createSerialTaskQueue(): SerialTaskQueue {
  let tail: Promise<void> = Promise.resolve();

  return <T>(task: () => Promise<T>): Promise<T> => {
    const result = tail.then(task);
    tail = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  };
}
