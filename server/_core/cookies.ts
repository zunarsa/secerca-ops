export type CookieOptions = { httpOnly?: boolean; secure?: boolean; sameSite?: "Lax" | "Strict"; path?: string; maxAge?: number };
export function getSessionCookieOptions(req: Request): CookieOptions {
  return { httpOnly: true, secure: new URL(req.url).protocol === "https:", sameSite: "Lax", path: "/" };
}
export function appendCookie(headers: Headers, name: string, value: string, options: CookieOptions): void {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${options.path ?? "/"}`];
  if (options.maxAge !== undefined) parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAge / 1000))}`);
  if (options.httpOnly) parts.push("HttpOnly");
  if (options.secure) parts.push("Secure");
  if (options.sameSite) parts.push(`SameSite=${options.sameSite}`);
  headers.append("Set-Cookie", parts.join("; "));
}
export function readCookie(req: Request, name: string): string | undefined {
  const values = (req.headers.get("cookie") ?? "").split(";").map(p => p.trim()).filter(p => p.startsWith(`${name}=`));
  if (values.length !== 1) return undefined;
  try { return decodeURIComponent(values[0].slice(name.length + 1)); } catch { return undefined; }
}
