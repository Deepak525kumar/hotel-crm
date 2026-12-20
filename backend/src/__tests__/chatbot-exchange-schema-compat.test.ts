import { describe, it, expect } from '@jest/globals';

// TEST-1 (2026-12-20 full-traversal audit): env.ts calls
// dotenv.config({ path: backend/.env }), so on any machine WITH a local .env
// the file's CHATBOT_CONFIRM_TOKEN_SECRET was loaded into the boot-guard cases
// below. "REFUSES to boot ... no secret" then resolved instead of rejecting,
// and because load() returned the parsed Env, Jest printed that resolved
// value, the whole config with real keys, into the failure log. CI has no
// .env, so CI stayed green and only a developer's terminal leaked.
// dotenv is a no-op here, and load() returns nothing, so no Env object can
// ever reach a printed assertion again.
jest.mock('dotenv', () => {
  const config = () => ({ parsed: {} });
  return { __esModule: true, default: { config }, config };
});
import { ExchangeMessageSchema } from '../modules/chatbot/types.js';

describe('ExchangeMessageSchema backward compatibility', () => {
  it('still accepts every request shape that worked before confirm_token existed', () => {
    expect(ExchangeMessageSchema.safeParse({ text: 'my shifts' }).success).toBe(true);
    expect(ExchangeMessageSchema.safeParse({ command_id: 'my_shifts' }).success).toBe(true);
  });
  it('accepts a confirmation-only turn', () => {
    expect(ExchangeMessageSchema.safeParse({ confirm_token: 'abc' }).success).toBe(true);
  });
  it('still rejects the combinations that were invalid before', () => {
    expect(ExchangeMessageSchema.safeParse({ text: 'x', command_id: 'y' }).success).toBe(false);
    expect(ExchangeMessageSchema.safeParse({}).success).toBe(false);
  });
  it('rejects mixing a confirmation with anything else', () => {
    expect(ExchangeMessageSchema.safeParse({ text: 'x', confirm_token: 'z' }).success).toBe(false);
    expect(ExchangeMessageSchema.safeParse({ command_id: 'y', confirm_token: 'z' }).success).toBe(false);
    expect(ExchangeMessageSchema.safeParse({ text: 'x', command_id: 'y', confirm_token: 'z' }).success).toBe(false);
  });
  it('bounds the token so an oversized string cannot be pushed through', () => {
    expect(ExchangeMessageSchema.safeParse({ confirm_token: 'a'.repeat(2049) }).success).toBe(false);
    expect(ExchangeMessageSchema.safeParse({ confirm_token: '' }).success).toBe(false);
  });
});

describe('CHATBOT_CONFIRM_TOKEN_SECRET boot guard', () => {
  const ORIGINAL = process.env;
  // The ambient env minus anything chatbot-related, so a secret exported in
  // the developer's shell cannot satisfy the "no secret" case either.
  const AMBIENT = Object.fromEntries(
    Object.entries(ORIGINAL).filter(([k]) => !k.startsWith('CHATBOT_') && k !== 'FEATURE_CHATBOT')
  );
  const BASE = {
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://u:p@localhost:5432/db?schema=public',
    JWT_SECRET: 'test-secret-key-minimum-32-characters-long',
    JWT_REFRESH_SECRET: 'test-refresh-secret-minimum-32-chars-xx',
  };
  async function load(over: Record<string, string> = {}): Promise<void> {
    jest.resetModules();
    process.env = { ...AMBIENT, ...BASE, ...over } as NodeJS.ProcessEnv;
    (await import('../config/env.js')).loadEnv();
  }
  afterEach(() => { process.env = ORIGINAL; });

  it('boots fine with the flag OFF and no secret — read-only deployments are unaffected', async () => {
    await expect(load({ FEATURE_CHATBOT: 'false' })).resolves.toBeUndefined();
  });

  it('REFUSES to boot with the flag ON and no secret', async () => {
    // Previously optional. The confirmation flow now exists, so this would
    // otherwise fail at runtime, in front of a user mid-task.
    await expect(load({ FEATURE_CHATBOT: 'true' })).rejects.toThrow(/CHATBOT_CONFIRM_TOKEN_SECRET is required/);
  });

  it('refuses a too-short secret with the flag on', async () => {
    await expect(load({ FEATURE_CHATBOT: 'true', CHATBOT_CONFIRM_TOKEN_SECRET: 'short' }))
      .rejects.toThrow(/at least 32 characters/);
  });

  it('boots with the flag on and a proper secret', async () => {
    await expect(load({ FEATURE_CHATBOT: 'true', CHATBOT_CONFIRM_TOKEN_SECRET: 'z'.repeat(40) }))
      .resolves.toBeUndefined();
  });
});
