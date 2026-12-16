import { randomBytes, timingSafeEqual } from "node:crypto";
import { CSRF_COOKIE_NAME } from "../../shared/const";
import { readCookie } from "./cookies";

export const CSRF_TOKEN_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export function checkCsrfRequest(req: Request): { valid: boolean; refreshToken?: string } {
  const token = readCookie(req, CSRF_COOKIE_NAME);
  const validToken = !!token && /^[a-f0-9]{64}$/.test(token);
  if (["GET", "HEAD", "OPTIONS"].includes(req.method.toUpperCase())) return { valid: true, ...(!validToken ? { refreshToken: randomBytes(32).toString("hex") } : {}) };
  const origin = req.headers.get("origin");
  const supplied = req.headers.get("x-secerca-csrf");
  if (!origin || origin !== new URL(req.url).origin || !validToken || !supplied || !/^[a-f0-9]{64}$/.test(supplied)) return { valid: false };
  return { valid: timingSafeEqual(Buffer.from(token!), Buffer.from(supplied)) };
}
