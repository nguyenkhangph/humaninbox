import { beforeEach, describe, expect, it } from "vitest";
import { confirm, release, reserve, utcDay } from "@/lib/quota";
import { fresh } from "./helpers";

beforeEach(fresh);

describe("per-human daily quota", () => {
  it("is atomic: two agents racing get exactly one slot", async () => {
    const [a, b] = await Promise.all([reserve("human1", "agentA"), reserve("human1", "agentB")]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
  });
  it("release only frees an unconfirmed reservation", async () => {
    const r = (await reserve("h", "a"))!;
    await confirm(r, "m1", "a");
    await release(r);
    expect(await reserve("h", "b")).toBeNull();
  });
  it("resets the next UTC day", async () => {
    const day1 = Date.UTC(2026, 11, 1, 23, 0);
    const r = (await reserve("h", "a", day1))!;
    await confirm(r, "m", "a", day1);
    expect(await reserve("h", "a", day1)).toBeNull();
    expect(await reserve("h", "a", day1 + 2 * 3600_000)).not.toBeNull();
    expect(utcDay(day1)).toBe("2026-12-01");
  });
});
