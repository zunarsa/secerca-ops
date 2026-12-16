import { AsyncLocalStorage } from "node:async_hooks";

const envContext = new AsyncLocalStorage<Record<string, unknown>>();

export function withRuntimeEnv<T>(env: Record<string, unknown>, fn: () => T | Promise<T>): Promise<T> | T {
  return envContext.run(env, fn);
}

export function getRuntimeEnv(): Record<string, unknown> {
  const env = envContext.getStore();
  if (!env) throw new Error("Runtime env context not initialized");
  return env;
}
