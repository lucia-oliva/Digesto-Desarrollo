import { jest, test, expect, afterAll } from "@jest/globals";
import db from "../../services/db.js";

afterAll(() => db.closePool());

test.each([true, false])("transaction, éxito=%s", async success => {
  const calls = [];
  const conn = {
    beginTransaction: () => calls.push("BEGIN"),
    async execute(sql) {
      expect(this).toBe(conn);
      calls.push(sql);
      if (!success && sql === "UPDATE b") throw new Error("fallo");
      return [[{ id: 1 }]];
    },
    commit: () => calls.push("COMMIT"),
    rollback: () => calls.push("ROLLBACK"),
    release: () => calls.push("release"),
  };
  jest.spyOn(db.pool, "getConnection").mockResolvedValue(conn);
  const operation = db.transaction(async tx => {
    expect(await tx.queryOne("SELECT a")).toEqual({ id: 1 });
    await tx.execute("UPDATE b");
    return "listo";
  });
  if (success) await expect(operation).resolves.toBe("listo");
  else await expect(operation).rejects.toThrow("fallo");
  expect(calls).toEqual(["BEGIN", "SELECT a", "UPDATE b", success ? "COMMIT" : "ROLLBACK", "release"]);
});
