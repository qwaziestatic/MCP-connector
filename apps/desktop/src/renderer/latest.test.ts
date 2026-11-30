import { describe, expect, it } from "vitest";
import { latestOnly } from "./latest";

function deferred<T>(): { readonly promise: Promise<T>; readonly resolve: (value: T) => void; readonly reject: (cause: unknown) => void } {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("latestOnly", () => {
  it("keeps the newest answer when an older one arrives after it", async () => {
    const applied: string[] = [];
    const load = latestOnly<string>((value) => applied.push(value));
    const older = deferred<string>();
    const newer = deferred<string>();
    const first = load(older.promise);
    const second = load(newer.promise);
    newer.resolve("newer");
    await second;
    older.resolve("older");
    await first;
    expect(applied).toEqual(["newer"]);
  });

  it("applies each answer when they come back in order", async () => {
    const applied: number[] = [];
    const load = latestOnly<number>((value) => applied.push(value));
    await load(Promise.resolve(1));
    await load(Promise.resolve(2));
    expect(applied).toEqual([1, 2]);
  });

  it("passes a failure on to the caller and applies nothing", async () => {
    const applied: number[] = [];
    const load = latestOnly<number>((value) => applied.push(value));
    const failing = deferred<number>();
    const result = load(failing.promise);
    failing.reject(new Error("refused"));
    await expect(result).rejects.toThrow("refused");
    expect(applied).toEqual([]);
  });
});
