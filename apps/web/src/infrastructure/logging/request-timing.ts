import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Times of one request, reported to the caller in `Server-Timing` and kept
 * nowhere. Only numbers, the names fixed here and the D1 region are collected:
 * never SQL, URLs or anything about a story or a user.
 *
 * The Workers clock advances only across I/O, so these are waiting times and
 * leave CPU time out.
 */
type Collector = {
  d1Ms: number;
  d1Trips: number;
  sqlMs: number;
  usageMs: number;
  d1Region: string | null;
};

const collectors = new AsyncLocalStorage<Collector>();

type D1Meta = {
  duration?: number;
  served_by_region?: string;
  served_by_primary?: boolean;
};

function readMeta(collector: Collector, result: unknown) {
  const results = Array.isArray(result) ? result : [result];
  for (const item of results) {
    const meta = (item as { meta?: D1Meta } | null)?.meta;
    if (!meta) continue;
    collector.sqlMs += meta.duration ?? 0;
    if (meta.served_by_region && /^[A-Za-z]+$/.test(meta.served_by_region)) {
      collector.d1Region = meta.served_by_primary
        ? `${meta.served_by_region}-primary`
        : meta.served_by_region;
    }
  }
}

async function timeTrip<T>(run: () => Promise<T>): Promise<T> {
  const collector = collectors.getStore();
  if (!collector) return run();
  const startedAt = Date.now();
  try {
    const result = await run();
    readMeta(collector, result);
    return result;
  } finally {
    collector.d1Ms += Date.now() - startedAt;
    collector.d1Trips += 1;
  }
}

/** A D1 binding whose round trips are timed. A batch counts as one. */
export function timedD1(db: D1Database): D1Database {
  const originals = new WeakMap<object, D1PreparedStatement>();

  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => {
    const wrapped = new Proxy(statement, {
      get(target, property) {
        const value = Reflect.get(target, property);
        if (typeof value !== "function") return value;
        if (property === "bind") {
          return (...args: unknown[]) => wrap(target.bind(...args));
        }
        if (["first", "all", "run", "raw"].includes(property as string)) {
          return (...args: unknown[]) =>
            timeTrip(() => value.apply(target, args));
        }
        return value.bind(target);
      },
    });
    originals.set(wrapped, statement);
    return wrapped;
  };

  return new Proxy(db, {
    get(target, property) {
      if (property === "prepare") {
        return (sql: string) => wrap(target.prepare(sql));
      }
      if (property === "batch") {
        return (statements: D1PreparedStatement[]) =>
          timeTrip(() =>
            target.batch(statements.map((s) => originals.get(s) ?? s)),
          );
      }
      const value = Reflect.get(target, property);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** Counts the wait for the Control Plane of the current request, if timed. */
export async function timeUsageLookup<T>(run: () => Promise<T>): Promise<T> {
  const collector = collectors.getStore();
  if (!collector) return run();
  const startedAt = Date.now();
  try {
    return await run();
  } finally {
    collector.usageMs += Date.now() - startedAt;
  }
}

/** Runs `run` and returns the `Server-Timing` value of what it waited for. */
export async function collectTiming(
  colo: unknown,
  run: () => Promise<void>,
): Promise<string> {
  const collector: Collector = {
    d1Ms: 0,
    d1Trips: 0,
    sqlMs: 0,
    usageMs: 0,
    d1Region: null,
  };
  const startedAt = Date.now();
  await collectors.run(collector, run);

  const entries = [
    `total;dur=${Date.now() - startedAt}`,
    `d1;dur=${collector.d1Ms};desc="${collector.d1Trips}"`,
    `sql;dur=${Math.round(collector.sqlMs * 10) / 10}`,
    `usage;dur=${collector.usageMs}`,
  ];
  if (typeof colo === "string" && /^[A-Z]{3}$/.test(colo)) {
    entries.push(`colo;desc="${colo}"`);
  }
  if (collector.d1Region) entries.push(`db;desc="${collector.d1Region}"`);
  return entries.join(", ");
}
