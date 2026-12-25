import { describe, expect, it } from "vitest";
import { assertSeparateTestDb } from "../../lib/db/env";

const main = "postgresql://u:p@ep-main-123.region.aws.neon.tech/app?sslmode=require";

describe("assertSeparateTestDb", () => {
  it("rejects the same database, even through the pooler with another user", () => {
    const same = "postgresql://other:x@ep-main-123-pooler.region.aws.neon.tech/app";
    expect(() => assertSeparateTestDb(same, main)).toThrow(/separate Neon branch/);
  });

  it("accepts a different branch host", () => {
    const branch = "postgresql://u:p@ep-test-456.region.aws.neon.tech/app";
    expect(() => assertSeparateTestDb(branch, main)).not.toThrow();
  });
});
