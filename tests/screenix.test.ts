import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_PATH = ':memory:';
const { mintLiveCredential, screenixCredential } = await import('../backend/screenix');

test('inactive observer cannot obtain a Live credential', async () => {
  await assert.rejects(screenixCredential('no-agent'), { status: 409 });
});

test('invalid Live model configuration fails before contacting the provider', async () => {
  const old = process.env.SCREENIX_LIVE_MODEL;
  try {
    process.env.SCREENIX_LIVE_MODEL = '../unregistered';
    await assert.rejects(mintLiveCredential('test-only'), /Invalid SCREENIX/);
  } finally {
    if (old === undefined) delete process.env.SCREENIX_LIVE_MODEL;
    else process.env.SCREENIX_LIVE_MODEL = old;
  }
});

test('provider errors and non-Live models do not yield credentials (mocked HTTP)', async t => {
  for (const [status, message] of [[403, 'denied'], [429, 'quota'], [404, 'unavailable'], [200, 'does not support']] as const) {
    await t.test(String(status), async t => {
      t.mock.method(globalThis, 'fetch', async () => Response.json(status === 200
        ? { name: 'models/text-only', supportedGenerationMethods: ['generateContent'] }
        : { error: { code: status, message: 'private provider error' } }, {status}));
      await assert.rejects(mintLiveCredential('test-only'), new RegExp(message));
    });
  }
});
