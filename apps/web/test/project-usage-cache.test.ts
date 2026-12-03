import { describe, expect, it, vi } from "vitest";
import { ProjectUsageCache } from "../src/application/services/project-usage-cache";
import type { ProjectUsage } from "../src/domain/entities/project-usage";
import { projectUsage } from "./helpers/project-usage";

const usage = (...args: Parameters<typeof projectUsage>) =>
  projectUsage(...args) as ProjectUsage;

const setup = (responses: Array<ProjectUsage | Error>, startMs = 1_000_000) => {
  let nowMs = startMs;
  const queue = [...responses];
  const get = vi.fn(async (projectId: string) => {
    const next = queue.length > 1 ? queue.shift()! : queue[0];
    if (next instanceof Error) throw next;
    return { ...next, projectId };
  });
  const cache = new ProjectUsageCache({ getProjectUsage: get }, () => nowMs);
  return {
    cache,
    get,
    advance: (seconds: number) => {
      nowMs += seconds * 1000;
    },
  };
};

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe("ProjectUsageCache", () => {
  it("allows an available project and reuses the answer until maxAgeSeconds", async () => {
    const { cache, get, advance } = setup([usage()]);
    expect(await cache.decideWrite("p1")).toEqual({ kind: "allow" });
    advance(59);
    await cache.decideWrite("p1");
    expect(get).toHaveBeenCalledTimes(1);
    advance(1);
    await cache.decideWrite("p1");
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("denies a view-only project", async () => {
    const { cache } = setup([usage("read_only")]);
    expect(await cache.decideWrite("p1")).toEqual({ kind: "read_only" });
  });

  it("denies a project once its deadline has passed, even from cache", async () => {
    const until = new Date(1_000_000 + 30_000).toISOString();
    const { cache, get, advance } = setup([usage("ending", { until })]);
    expect(await cache.decideWrite("p1")).toEqual({ kind: "allow" });
    advance(29);
    expect(await cache.decideWrite("p1")).toEqual({ kind: "allow" });
    advance(1);
    expect(await cache.decideWrite("p1")).toEqual({ kind: "read_only" });
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("keeps projects separate", async () => {
    const { cache, get } = setup([usage()]);
    await cache.decideWrite("p1");
    await cache.decideWrite("p2");
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("does not make a caller wait for another caller's lookup", async () => {
    const first = deferred<ProjectUsage>();
    const get = vi
      .fn<(projectId: string) => Promise<ProjectUsage>>()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(usage("available", { projectId: "p1" }));
    const cache = new ProjectUsageCache({ getProjectUsage: get });

    const pending = cache.decideWrite("p1");
    expect(await cache.decideWrite("p1")).toEqual({ kind: "allow" });

    first.resolve(usage("available", { projectId: "p1" }));
    await pending;
  });

  it("answers with the newer revision when an older one arrives later", async () => {
    const older = deferred<ProjectUsage>();
    const get = vi
      .fn<(projectId: string) => Promise<ProjectUsage>>()
      .mockReturnValueOnce(older.promise)
      .mockResolvedValue(usage("read_only", { projectId: "p1", revision: 2 }));
    const cache = new ProjectUsageCache({ getProjectUsage: get });

    const pending = cache.decideWrite("p1");
    await cache.decideWrite("p1");
    older.resolve(usage("available", { projectId: "p1", revision: 1 }));

    expect(await pending).toEqual({ kind: "read_only" });
  });

  it("keeps an answer another caller received when its own lookup fails", async () => {
    const failing = deferred<ProjectUsage>();
    const get = vi
      .fn<(projectId: string) => Promise<ProjectUsage>>()
      .mockReturnValueOnce(failing.promise)
      .mockResolvedValue(usage("available", { projectId: "p1" }));
    const cache = new ProjectUsageCache({ getProjectUsage: get });

    const pending = cache.decideWrite("p1");
    await cache.decideWrite("p1");
    failing.reject(new Error("down"));

    expect(await pending).toEqual({ kind: "allow" });
    await cache.decideWrite("p1");
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("fails closed when there is no cached answer and the fetch fails", async () => {
    const { cache } = setup([new Error("down")]);
    expect(await cache.decideWrite("p1")).toEqual({ kind: "unavailable" });
  });

  it("serves a stale answer for staleIfErrorSeconds after expiry, then fails closed", async () => {
    const { cache, advance } = setup([usage(), new Error("down")]);
    expect(await cache.decideWrite("p1")).toEqual({ kind: "allow" });
    advance(60 + 299);
    expect(await cache.decideWrite("p1")).toEqual({ kind: "allow" });
    advance(1);
    expect(await cache.decideWrite("p1")).toEqual({ kind: "unavailable" });
  });

  it("applies a newer answer immediately once the cache expires", async () => {
    const { cache, advance } = setup([
      usage(),
      usage("read_only", { revision: 2 }),
    ]);
    expect(await cache.decideWrite("p1")).toEqual({ kind: "allow" });
    advance(60);
    expect(await cache.decideWrite("p1")).toEqual({ kind: "read_only" });
  });

  it("does not move back to an older revision", async () => {
    const { cache, advance } = setup([
      usage("read_only", { revision: 5 }),
      usage("available", { revision: 4 }),
    ]);
    expect(await cache.decideWrite("p1")).toEqual({ kind: "read_only" });
    advance(60);
    expect(await cache.decideWrite("p1")).toEqual({ kind: "read_only" });
  });

  it("refetches after invalidate", async () => {
    const { cache, get } = setup([usage()]);
    await cache.decideWrite("p1");
    cache.invalidate("p1");
    await cache.decideWrite("p1");
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("rejects an answer for a different project", async () => {
    const cache = new ProjectUsageCache({
      getProjectUsage: async () => usage("available", { projectId: "other" }),
    });
    expect(await cache.decideWrite("p1")).toEqual({ kind: "unavailable" });
  });
});

describe("ProjectUsageCache revision watermark", () => {
  it("does not reopen a view-only project through an older revision after expiry", async () => {
    const { cache, advance } = setup([
      usage("read_only", { revision: 5 }),
      usage("available", { revision: 4 }),
    ]);
    expect(await cache.decideWrite("p1")).toEqual({ kind: "read_only" });
    advance(60 + 300);
    expect(await cache.decideWrite("p1")).toEqual({ kind: "unavailable" });
    expect(await cache.decideWrite("p1")).toEqual({ kind: "unavailable" });
  });
});
