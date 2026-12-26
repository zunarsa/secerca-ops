import { trpc } from "@/lib/trpc";
import { CSRF_COOKIE_NAME } from "@shared/const";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink } from "@trpc/client";
import { createRoot } from "react-dom/client";
import superjson from "superjson";
import App from "./App";
import "./index.css";
import "./responsive.css";
import "./appearance.css";

try {
  if (localStorage.getItem("theme") === "dark") document.documentElement.classList.add("dark");
} catch {
  // The default light theme remains usable when browser storage is unavailable.
}

const queryClient = new QueryClient();

queryClient.getQueryCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.query.state.error;
    console.error("[API Query Error]", error);
  }
});

queryClient.getMutationCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.mutation.state.error;
    console.error("[API Mutation Error]", error);
  }
});

const trpcClient = trpc.createClient({
  links: [
    httpBatchLink({
      url: "/api/trpc",
      transformer: superjson,
      headers() {
        const requestHeaders: Record<string, string> = {};
        if (typeof document !== "undefined") {
          const csrfPrefix = `${CSRF_COOKIE_NAME}=`;
          const csrfPair = document.cookie.split(";").map(value => value.trim()).find(value => value.startsWith(csrfPrefix));
          if (csrfPair) {
            const csrfToken = csrfPair.slice(csrfPrefix.length);
            try {
              requestHeaders["x-secerca-csrf"] = decodeURIComponent(csrfToken);
            } catch {
              requestHeaders["x-secerca-csrf"] = csrfToken;
            }
          }
        }
        return requestHeaders;
      },
      fetch(input, init) {
        return globalThis.fetch(input, {
          ...(init ?? {}),
          credentials: "include",
        });
      },
    }),
  ],
});

const root = createRoot(document.getElementById("root")!);
root.render(
  <trpc.Provider client={trpcClient} queryClient={queryClient}>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </trpc.Provider>
);

// Drop the inline boot screen from index.html once React owns the page.
requestAnimationFrame(() => {
  requestAnimationFrame(() => document.getElementById("boot")?.remove());
});
