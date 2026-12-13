import assert from 'node:assert/strict';
import test from 'node:test';
import { validateExternal } from '../src/gateway.js';
import { openExplorer } from '../src/explorer-link.js';
import { SIGNER_CHANNEL } from '@dorafactory/pqcauth-sdk/signer-config';

const origin = 'https://vota-testnet-explorer.dorafactory.org';
const url = origin + '/doravotatestnet/pqcauth';
const ping = { channel: SIGNER_CHANNEL, method: 'ping', args: {} };
const sender = { origin, url, frameId: 0, documentId: 'top', tab: { id: 1 } };

test('public signer accepts only the exact HTTPS origin in a top-level page', () => {
  assert.equal(validateExternal(ping, sender), ping);
  for (const other of ['http://127.0.0.1:5173', 'http://127.0.0.1:8787',
    'http://vota-testnet-explorer.dorafactory.org', origin + ':8443', origin + '.example']) {
    assert.throws(() => validateExternal(ping, { ...sender, origin: other, url: other + '/' }));
  }
  assert.throws(() => validateExternal(ping, { ...sender, frameId: 1 }));
});

test('public signer opens PQCAuth and reuses the same Explorer for rotation', async () => {
  const opened = [], updated = [];
  globalThis.chrome = {
    tabs: {
      async query(filter) {
        assert.deepEqual(filter, { url: origin + '/*' });
        return opened;
      },
      async create({ url }) { opened.push({ id: 1, windowId: 2, url }); },
      async update(id, options) { updated.push({ id, ...options }); },
    },
    windows: { async update(id) { assert.equal(id, 2); } },
  };
  try {
    await openExplorer();
    assert.equal(opened[0].url, url);
    await openExplorer('test-owner');
    assert.deepEqual(updated, [{ id: 1, active: true, url: url + '?rotateFor=test-owner' }]);
  } finally {
    delete globalThis.chrome;
  }
});
