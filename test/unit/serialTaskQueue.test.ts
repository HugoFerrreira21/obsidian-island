import { describe, expect, it } from "vitest";
import { createSerialTaskQueue } from "../../src/utils/serialTaskQueue";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("createSerialTaskQueue", () => {
  it("does not start a later native command before the previous one finishes", async () => {
    const queue = createSerialTaskQueue();
    const first = deferred<string>();
    const started: string[] = [];

    const firstResult = queue(async () => {
      started.push("first:start");
      await first.promise;
      started.push("first:end");
      return 1;
    });
    const secondResult = queue(async () => {
      started.push("second:start");
      return 2;
    });

    await Promise.resolve();
    expect(started).toEqual(["first:start"]);
    first.resolve("done");
    await expect(firstResult).resolves.toBe(1);
    await expect(secondResult).resolves.toBe(2);
    expect(started).toEqual(["first:start", "first:end", "second:start"]);
  });

  it("continues with the next command after a rejected command", async () => {
    const queue = createSerialTaskQueue();
    const failed = queue(() => Promise.reject(new Error("failed")));
    const expectation = expect(failed).rejects.toThrow("failed");
    const next = queue(() => Promise.resolve(42));

    await expectation;
    await expect(next).resolves.toBe(42);
  });
});
