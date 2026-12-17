import { describe, expect, it, vi } from "vitest";

import { createSerialSaveQueue } from "./serial-save-queue";

const deferred = () => {
  let resolve!: (saved: boolean) => void;
  const promise = new Promise<boolean>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

describe("createSerialSaveQueue", () => {
  it("starts a save only after the previous one finished", async () => {
    const enqueue = createSerialSaveQueue();
    const first = deferred();
    const second = vi.fn(async () => true);
    const resync = vi.fn();

    void enqueue(() => first.promise, resync);
    const done = enqueue(second, resync);
    await Promise.resolve();
    expect(second).not.toHaveBeenCalled();

    first.resolve(true);
    await done;
    expect(second).toHaveBeenCalledTimes(1);
    expect(resync).not.toHaveBeenCalled();
  });

  it("drops the saves queued behind a failed one and resyncs once", async () => {
    const enqueue = createSerialSaveQueue();
    const first = deferred();
    const queued = vi.fn(async () => true);
    const resync = vi.fn();

    void enqueue(() => first.promise, resync);
    const done = enqueue(queued, resync);
    first.resolve(false);
    await done;

    expect(queued).not.toHaveBeenCalled();
    expect(resync).toHaveBeenCalledTimes(1);
  });

  it("runs a save made after a failure", async () => {
    const enqueue = createSerialSaveQueue();
    const later = vi.fn(async () => true);
    const resync = vi.fn();

    await enqueue(async () => {
      throw new Error("network");
    }, resync);
    await enqueue(later, resync);

    expect(later).toHaveBeenCalledTimes(1);
    expect(resync).toHaveBeenCalledTimes(1);
  });

  it("resyncs after a superseded save skipped its response", async () => {
    const enqueue = createSerialSaveQueue();
    const first = deferred();
    const seen: boolean[] = [];
    const resync = vi.fn();

    void enqueue(async (isSuperseded) => {
      await first.promise;
      seen.push(isSuperseded());
      return true;
    }, resync);
    const done = enqueue(async (isSuperseded) => {
      seen.push(isSuperseded());
      return true;
    }, resync);
    first.resolve(true);
    await done;

    expect(seen).toEqual([true, false]);
    expect(resync).toHaveBeenCalledTimes(1);
  });

  it("resyncs again when a drop arrives while a resync is running", async () => {
    const enqueue = createSerialSaveQueue();
    const refetch = deferred();
    const resync = vi.fn(() => refetch.promise);

    await enqueue(async () => false, resync);
    await enqueue(async () => true, resync);
    refetch.resolve(true);

    expect(resync).toHaveBeenCalledTimes(2);
  });
});
