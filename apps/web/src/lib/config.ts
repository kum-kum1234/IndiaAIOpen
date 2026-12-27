/**
 * API base URL.
 * - Local dev: empty → requests go to /api on the Vite dev server,
 *   which proxies to the API (see vite.config.ts).
 * - Production: set VITE_API_URL to the deployed API origin,
 *   e.g. https://krikbuzz-api.onrender.com
 */
export const API_BASE: string = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

/** WebSocket base: ws(s)://<api-host> — derived from VITE_API_URL or same-origin. */
export function wsBase(): string {
  const explicit = import.meta.env.VITE_WS_URL as string | undefined;
  if (explicit) return explicit.replace(/\/$/, "");
  if (API_BASE) {
    return API_BASE.replace(/^http/, "ws");
  }
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${location.host}`;
}
