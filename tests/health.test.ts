// @vitest-environment node
import { hostname } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/health/route";

describe("GET /api/health", () => {
  it('returns HTTP 200 with { status: "ok" }', async () => {
    const res = GET();

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/application\/json/);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ status: "ok" });
  });
});

describe("GET /api/health information disclosure", () => {
  const CANARY_KEY = "HEALTH_TEST_CANARY_SECRET";
  const CANARY_VALUE = "canary-7f3a9c1e-do-not-leak";

  afterEach(() => {
    delete process.env[CANARY_KEY];
  });

  it("does not leak environment or host details", async () => {
    process.env[CANARY_KEY] = CANARY_VALUE;

    const res = GET();
    const body = await res.text();

    // Only the fixed status field, nothing else.
    expect(Object.keys(JSON.parse(body))).toEqual(["status"]);

    for (const secret of [
      CANARY_KEY,
      CANARY_VALUE,
      process.version,
      hostname(),
      process.cwd(),
    ]) {
      expect(body).not.toContain(secret);
    }

    for (const [, value] of res.headers) {
      expect(value).not.toContain(CANARY_VALUE);
      expect(value).not.toContain(process.version);
    }
  });
});
