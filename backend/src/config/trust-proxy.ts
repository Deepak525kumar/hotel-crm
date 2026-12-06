/**
 * Express `trust proxy` for this backend: honour X-Forwarded-For only when
 * the connection comes from loopback, i.e. a reverse proxy on the same host.
 *
 * Why 'loopback', and why not the obvious alternatives:
 * - `true` makes req.ip the LEFTMOST X-Forwarded-For entry -- the one the
 *   client writes itself. Every IP-keyed control (the auth rate limiters in
 *   middleware/rateLimit.ts above all) would then key on a value any caller
 *   can change per request.
 * - A hop count trusts that many entries regardless of who connected, so a
 *   caller reaching the app without going through the proxy could supply
 *   them.
 * - 'loopback' trusts only the local proxy. Express walks the header from
 *   the right and stops at the first untrusted address, which is the peer
 *   the proxy itself saw and appended; anything a client prepended is never
 *   reached. A non-loopback peer's header is ignored entirely.
 *
 * Unset (the previous state) is not safe either when a local proxy exists:
 * every proxied request then resolves to 127.0.0.1, and IP-keyed limits
 * become a single bucket shared by every user behind that proxy.
 *
 * Applied in app.ts. A constant so trust-proxy.test.ts exercises the exact
 * value production runs with.
 */
export const TRUST_PROXY = 'loopback' as const;
