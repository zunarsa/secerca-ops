import { beforeAll, afterAll, beforeEach, expect, it, describe } from "vitest";
import { Pool } from "pg";
import { authRouter } from "./auth";
import { withRequestDatabase } from "./db";
import { hashPassword } from "./_core/password";

const url = process.env.AUTH_TEST_DATABASE_URL;
describe.skipIf(!url)("authentication with PostgreSQL", () => {
  const pool = new Pool({ connectionString: url });
  beforeAll(async () => {
    const parsed = new URL(url!);
    if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsed.hostname) || !parsed.pathname.endsWith('_it')) throw new Error('Integration database must be local and end in _it');
    await pool.query(`CREATE TYPE user_role AS ENUM ('user','admin');
      CREATE TABLE users (id serial PRIMARY KEY, "openId" varchar(64) NOT NULL, name text, email varchar(320), "loginMethod" varchar(64), role user_role NOT NULL DEFAULT 'user', "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(), "lastSignedIn" timestamptz NOT NULL DEFAULT now());
      CREATE TABLE local_credentials ("userId" integer PRIMARY KEY REFERENCES users(id), "passwordHash" varchar(256) NOT NULL, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now());
      CREATE TABLE local_sessions ("tokenHash" varchar(64) PRIMARY KEY, "userId" integer NOT NULL REFERENCES users(id), "expiresAt" timestamptz NOT NULL, "createdAt" timestamptz NOT NULL DEFAULT now());
      CREATE TABLE local_login_attempts ("attemptKey" varchar(64) PRIMARY KEY, failures integer NOT NULL DEFAULT 0, "windowStartedAt" timestamptz NOT NULL, "lockedUntil" timestamptz, "updatedAt" timestamptz NOT NULL DEFAULT now());`);
  });
  afterAll(async () => { await pool.end(); });
  beforeEach(async () => {
    await pool.query('TRUNCATE local_sessions, local_credentials, local_login_attempts, users RESTART IDENTITY');
    await pool.query('INSERT INTO users ("openId",email) VALUES ($1,$2)', ['u','person@example.com']);
    await pool.query('INSERT INTO local_credentials ("userId","passwordHash") VALUES (1,$1)', [hashPassword('correct-password')]);
  });
  const login = (email: string, password: string, ipAddress = '192.0.2.1') => withRequestDatabase(url!, () => authRouter.createCaller({ req: new Request('https://example.test'), resHeaders: new Headers(), ipAddress } as never).localLogin({email,password}));
  it('does not issue a session with a password reset while login is waiting', async () => {
    const client = await pool.connect();
    await client.query('BEGIN');
    await client.query('SELECT id FROM users WHERE id=1 FOR UPDATE');
    const pending = login('person@example.com','correct-password');
    await new Promise(resolve => setTimeout(resolve, 150));
    await client.query('UPDATE local_credentials SET "passwordHash"=$1 WHERE "userId"=1', [hashPassword('new-password')]);
    await client.query('DELETE FROM local_sessions WHERE "userId"=1');
    await client.query('COMMIT'); client.release();
    await expect(pending).rejects.toMatchObject({code:'UNAUTHORIZED'});
    expect(Number((await pool.query('SELECT count(*) FROM local_sessions')).rows[0].count)).toBe(0);
  });
  it('rejects a password change from a session revoked after context creation', async () => {
    const user = (await pool.query('SELECT * FROM users WHERE id=1')).rows[0];
    const change = () => withRequestDatabase(url!, () => authRouter.createCaller({ user, sessionTokenHash: 'a'.repeat(64) } as never).changeOwnLocalPassword({currentPassword:'correct-password',newPassword:'new-password'}));
    await expect(change()).rejects.toMatchObject({code:'UNAUTHORIZED'});
  });
  it('rejects setting a password from a revoked session', async () => {
    const user = (await pool.query('SELECT * FROM users WHERE id=1')).rows[0];
    await pool.query('DELETE FROM local_credentials WHERE "userId"=1');
    const set = () => withRequestDatabase(url!, () => authRouter.createCaller({ user, sessionTokenHash: 'a'.repeat(64) } as never).setOwnLocalPassword({newPassword:'attacker-password'}));
    await expect(set()).rejects.toMatchObject({code:'UNAUTHORIZED'});
    expect(Number((await pool.query('SELECT count(*) FROM local_credentials')).rows[0].count)).toBe(0);
  });
  it('serializes concurrent invalid logins for the same account', async () => {
    const outcomes = await Promise.allSettled(Array.from({length: 8}, (_, i) => login('missing@example.com', 'wrong', `192.0.2.${i + 1}`)));
    const codes = outcomes.map(x => x.status === 'rejected' ? x.reason.code : 'SUCCESS');
    expect(codes.filter(x => x === 'UNAUTHORIZED')).toHaveLength(5);
    expect(codes.filter(x => x === 'TOO_MANY_REQUESTS')).toHaveLength(3);
    expect(Number((await pool.query('SELECT count(*) FROM local_sessions')).rows[0].count)).toBe(0);
  });
  it('permits setting a password with an active session', async () => {
    const user = (await pool.query('SELECT * FROM users WHERE id=1')).rows[0];
    await pool.query('DELETE FROM local_credentials WHERE "userId"=1');
    await pool.query('INSERT INTO local_sessions ("tokenHash", "userId", "expiresAt") VALUES ($1, 1, now() + interval \'1 hour\')', ['a'.repeat(64)]);
    await expect(withRequestDatabase(url!, () => authRouter.createCaller({ user, sessionTokenHash: 'a'.repeat(64) } as never).setOwnLocalPassword({newPassword:'new-password'}))).resolves.toEqual({success:true});
    await expect(login('person@example.com', 'new-password')).resolves.toEqual({success:true});
  });
  it('blocks repeated invalid logins across requests, including unknown accounts', async () => {
    for (let i=0;i<5;i++) await expect(login('missing@example.com','wrong')).rejects.toMatchObject({code:'UNAUTHORIZED'});
    await expect(login('missing@example.com','wrong')).rejects.toMatchObject({code:'TOO_MANY_REQUESTS'});
  });
});
