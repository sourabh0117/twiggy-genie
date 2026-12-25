import { describe, expect, it } from "vitest";
import { hashPassword, hashToken, newToken, verifyPassword } from "../../lib/domain/secrets";

describe("secrets", () => {
  it("salts password hashes and verifies them", async () => {
    const a = await hashPassword("correct horse");
    const b = await hashPassword("correct horse");
    expect(a).toMatch(/^scrypt\$131072\$8\$1\$/);
    expect(a).not.toBe(b);
    expect(await verifyPassword("correct horse", a)).toBe(true);
    expect(await verifyPassword("wrong horse", a)).toBe(false);
  });

  it("makes long random tokens and stores only a digest", () => {
    const token = newToken();
    expect(token).toHaveLength(43);
    expect(newToken()).not.toBe(token);
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
  });
});
