import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter } from "../../server/routers";
import { createContext } from "../../server/_core/context";
import { appendCookie, getSessionCookieOptions } from "../../server/_core/cookies";
import { checkCsrfRequest, CSRF_TOKEN_MAX_AGE_MS } from "../../server/_core/csrf";
import { withRuntimeEnv } from "../../server/_core/runtimeEnv";
import { withRequestDatabase } from "../../server/db";
import { CSRF_COOKIE_NAME } from "../../shared/const";

type CloudflareEnv = Record<string, unknown> & {
  HYPERDRIVE?: { connectionString: string };
  DATABASE_URL?: string;
};

type PagesContext = { request: Request; env: CloudflareEnv };

export async function onRequest({ request, env }: PagesContext): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === "/api/health" && (request.method === "GET" || request.method === "HEAD")) {
    return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
  }
  if (url.pathname !== "/api/trpc" && !url.pathname.startsWith("/api/trpc/")) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const csrf = checkCsrfRequest(request);
  if (!csrf.valid) {
    return Response.json({ error: { message: "CSRF validation failed." } }, {
      status: 403,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const connectionString = env.HYPERDRIVE?.connectionString || env.DATABASE_URL;
  if (!connectionString) {
    return new Response("Database is not configured.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  return withRuntimeEnv(env, () => withRequestDatabase(connectionString, async () => {
    const response = await fetchRequestHandler({
    endpoint: "/api/trpc",
    req: request,
    router: appRouter,
    createContext: ({ req, resHeaders }) => {
      resHeaders.set("Cache-Control", "no-store");
      if (csrf.refreshToken) {
        appendCookie(resHeaders, CSRF_COOKIE_NAME, csrf.refreshToken, {
          ...getSessionCookieOptions(req),
          httpOnly: false,
          maxAge: CSRF_TOKEN_MAX_AGE_MS,
        });
      }
      return createContext({
        req,
        resHeaders,
        ipAddress: request.headers.get("cf-connecting-ip")?.trim() || "unknown",
      });
    },
    });
    // Buffer the tRPC response while the request-scoped pool is still open;
    // streaming bodies can resolve queries after withRequestDatabase closed it.
    return new Response(await response.arrayBuffer(), { status: response.status, statusText: response.statusText, headers: response.headers });
  }));
}
