import { describe, it, expect } from "vitest";
import { checkCsrfRequest } from "./csrf";
import { appendCookie, getSessionCookieOptions } from "./cookies";

describe("request security", () => {
  it("issues a CSRF token on safe requests and rejects cross-origin writes", () => {
    const safe = checkCsrfRequest(new Request("https://example.test/api/trpc/auth.me"));
    expect(safe.valid).toBe(true);
    expect(safe.refreshToken).toMatch(/^[a-f0-9]{64}$/);
    expect(checkCsrfRequest(new Request("https://example.test/api/trpc/auth.logout", { method: "POST", headers: { origin: "https://evil.test", cookie: `secerca_csrf=${safe.refreshToken}`, "x-secerca-csrf": safe.refreshToken! } })).valid).toBe(false);
    expect(checkCsrfRequest(new Request("https://example.test/api/trpc/auth.logout", { method: "POST", headers: { origin: "https://example.test", cookie: `secerca_csrf=${safe.refreshToken}`, "x-secerca-csrf": safe.refreshToken! } })).valid).toBe(true);
  });
  it("writes secure HTTP-only session cookies with millisecond max age", () => {
    const headers = new Headers();
    appendCookie(headers, "session", "value", { ...getSessionCookieOptions(new Request("https://example.test")), maxAge: 120000 });
    expect(headers.get("set-cookie")).toContain("Max-Age=120");
    expect(headers.get("set-cookie")).toContain("Secure");
    expect(headers.get("set-cookie")).toContain("HttpOnly");
    expect(headers.get("set-cookie")).toContain("SameSite=Lax");
  });
});
