import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { readFileSync } from 'node:fs';

/**
 * `trust proxy` vs the IP-keyed auth limiters.
 *
 * Two failure modes this suite exists to keep out (see
 * config/trust-proxy.ts for the full reasoning):
 * - unset behind a same-host proxy: every user resolves to 127.0.0.1 and
 *   shares one login budget;
 * - too permissive (`true`): a client rotates a forged X-Forwarded-For and
 *   gets a fresh budget per request.
 *
 * supertest connects over loopback, exactly as a same-host proxy does. The
 * last X-Forwarded-For entry plays the address the proxy appends; anything
 * before it is what a client could have sent. Addresses are from the
 * RFC 5737 documentation ranges.
 */

jest.mock('../config/env.js', () => ({
  getEnv: () => ({
    AUTH_RATE_LIMIT_WINDOW_MS: 60_000,
    AUTH_LOGIN_RATE_LIMIT_MAX: 2,
    AUTH_PASSWORD_RESET_RATE_LIMIT_MAX: 2,
  }),
  loadEnv: jest.fn() as jest.MockedFunction<(...args: unknown[]) => unknown>,
}));

jest.mock('../lib/logger.js', () => ({
  logger: {
    info: jest.fn() as jest.MockedFunction<(...args: unknown[]) => unknown>,
    warn: jest.fn() as jest.MockedFunction<(...args: unknown[]) => unknown>,
    debug: jest.fn() as jest.MockedFunction<(...args: unknown[]) => unknown>,
    error: jest.fn() as jest.MockedFunction<(...args: unknown[]) => unknown>,
  },
}));

import { TRUST_PROXY } from '../config/trust-proxy.js';
import { loginRateLimit } from '../middleware/rateLimit.js';
import { errorHandler } from '../middleware/errorHandler.js';

let app: express.Express;

beforeEach(() => {
  // Fresh limiter per test: its counts live in the instance's memory store.
  app = express();
  app.set('trust proxy', TRUST_PROXY);
  app.post('/auth/login', loginRateLimit(), (req, res) => res.status(200).json({ ip: req.ip }));
  app.use(errorHandler);
});

const login = (xff: string) => request(app).post('/auth/login').set('X-Forwarded-For', xff);

describe('trust proxy behind a same-host proxy', () => {
  it('resolves req.ip to the address the proxy appended, not the proxy itself', async () => {
    const res = await login('203.0.113.7');
    expect(res.status).toBe(200);
    expect(res.body.ip).toBe('203.0.113.7');
  });

  it('gives two real clients separate login budgets', async () => {
    expect((await login('203.0.113.7')).status).toBe(200);
    expect((await login('203.0.113.7')).status).toBe(200);
    expect((await login('203.0.113.7')).status).toBe(429);
    // Unset, both clients resolve to 127.0.0.1 and this one is refused too.
    expect((await login('198.51.100.9')).status).toBe(200);
  });

  it('ignores a client-written prefix, so rotating it does not reset the budget', async () => {
    expect((await login('192.0.2.1, 203.0.113.7')).status).toBe(200);
    expect((await login('192.0.2.2, 203.0.113.7')).status).toBe(200);
    // With `true` each forged prefix would count as a new client and this
    // would pass -- the limiter defeated by one header.
    expect((await login('192.0.2.3, 203.0.113.7')).status).toBe(429);
  });

  it('never trusts a non-loopback peer', () => {
    // Express compiles the setting into this predicate.
    const trust = app.get('trust proxy fn') as (addr: string, i: number) => boolean;
    expect(trust('127.0.0.1', 0)).toBe(true);
    expect(trust('::1', 0)).toBe(true);
    expect(trust('198.51.100.20', 0)).toBe(false);
    expect(trust('203.0.113.7', 0)).toBe(false);
  });
});

describe('app.ts applies it', () => {
  it('sets trust proxy from TRUST_PROXY, before any middleware', () => {
    // Relative to backend/, as jest runs -- same as the boot-gate suite.
    const src = readFileSync('src/app.ts', 'utf8');
    const set = src.indexOf("app.set('trust proxy', TRUST_PROXY)");
    expect(set).toBeGreaterThan(-1);
    expect(set).toBeLessThan(src.indexOf('app.use('));
  });

  it('is loopback, never `true`', () => {
    expect(TRUST_PROXY).toBe('loopback');
  });
});
