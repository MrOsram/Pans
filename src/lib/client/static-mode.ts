/**
 * Build-mode helpers.
 *
 * `NEXT_PUBLIC_STATIC=1` produces the GitHub-Pages build: no server, no
 * PostgreSQL — requests are served by `src/lib/client/demo/*` in the browser.
 * The default (unset) build is the original full-stack app.
 */
export const IS_STATIC = process.env.NEXT_PUBLIC_STATIC === "1";

/** Room URLs. The static build cannot use dynamic segments, so the id travels in the query string. */
export const roomHref = (id: string) => `/rooms/view/?id=${encodeURIComponent(id)}`;
