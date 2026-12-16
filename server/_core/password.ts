import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
export function hashSessionToken(token: string): string { return createHash("sha256").update(token).digest("hex"); }
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `$scrypt$16384$8$1$${salt}$${hash}`;
}
export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 7 || parts[1] !== "scrypt" || parts[2] !== "16384" || parts[3] !== "8" || parts[4] !== "1" || !/^[a-f0-9]{32}$/.test(parts[5]) || !/^[a-f0-9]{128}$/.test(parts[6])) return false;
  const hash = scryptSync(password, parts[5], 64);
  return timingSafeEqual(hash, Buffer.from(parts[6], "hex"));
}
