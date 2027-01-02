/**
 * Wraps a D1 binding and records every round trip to it. A statement that is
 * run counts as one, and so does a whole batch.
 */
export function countD1(db: D1Database) {
  const trips: string[] = [];
  const originals = new WeakMap<object, D1PreparedStatement>();
  const sqlOf = new WeakMap<object, string>();

  const wrap = (
    statement: D1PreparedStatement,
    sql: string,
  ): D1PreparedStatement => {
    const wrapped = new Proxy(statement, {
      get(target, property) {
        const value = Reflect.get(target, property);
        if (typeof value !== "function") return value;
        if (property === "bind") {
          return (...args: unknown[]) => wrap(target.bind(...args), sql);
        }
        if (["first", "all", "run", "raw"].includes(property as string)) {
          return (...args: unknown[]) => {
            trips.push(sql);
            return value.apply(target, args);
          };
        }
        return value.bind(target);
      },
    });
    originals.set(wrapped, statement);
    sqlOf.set(wrapped, sql);
    return wrapped;
  };

  const counted = new Proxy(db, {
    get(target, property) {
      if (property === "prepare") {
        return (sql: string) => wrap(target.prepare(sql), sql);
      }
      if (property === "batch") {
        return (statements: D1PreparedStatement[]) => {
          trips.push(
            `batch: ${statements.map((s) => sqlOf.get(s) ?? "?").join(" | ")}`,
          );
          return target.batch(statements.map((s) => originals.get(s) ?? s));
        };
      }
      const value = Reflect.get(target, property);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });

  return { db: counted, trips };
}
