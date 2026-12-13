import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keyStage } from '../view-state.js';
import { translate, setupLanguage, uiText } from '../i18n.js';
const catalog = JSON.parse(readFileSync(new URL('../locales/zh-CN.json', import.meta.url)));
const html = readFileSync(new URL('../browser.html', import.meta.url), 'utf8');

test('presentation detects create, unlock, restore, sequential backup, ready and mismatch states', () => {
  const base = { connected: true };
  const cases = [
    [{}, 'create'], [{ stored: true }, 'resume'],
    [{ stored: true, signing: true }, 'backup-sign'],
    [{ stored: true, signing: true, signingVerified: true }, 'backup-recovery'],
    [{ stored: true, signing: true, signingVerified: true, recoveryVerified: true }, 'register'],
    [{ registered: true }, 'restore'], [{ registered: true, stored: true }, 'unlock'],
    [{ registered: true, stored: true, signing: true }, 'ready'],
    [{ registered: true, stored: true, signing: true, matches: false }, 'mismatch'],
    [{ registered: true, stored: true, importing: true, matches: false }, 'mismatch'],
    [{ registered: true, awaitingActivation: true, signing: true }, 'waiting'],
    [{ importing: true }, 'restore'],
  ];
  for (const [state, expected] of cases) assert.equal(keyStage({ ...base, ...state }), expected);
  assert.equal(keyStage({ ...base, connected: false, stored: true, signing: true }), 'connect');
});

test('every static UI label and placeholder has an explicit translation', () => {
  for (const match of html.matchAll(/<[^>]*\bdata-i18n[^>]*>(.*?)<\/[^>]+>/gs)) {
    const source = match[1].replace(/<[^>]+>/g, '').trim();
    assert(catalog[source], `Missing label: ${source}`);
  }
  for (const match of html.matchAll(/data-placeholder="([^"]+)"/g)) assert(catalog[match[1]]);
});

test('localized confirmation preserves addresses, hashes, amounts and expiry exactly', () => {
  const owner = 'dora1rnl0x4c644dlzct5a8fej29drft3va5njyvp52', hash = 'a'.repeat(64);
  const source = `Network: vota-testnet\nAccount: ${owner}\nOperation: Disable PQC self-protection\nSigning public key SHA-256: ${hash}\nEstimated fee: 0.001234567890123456 test DORA\nGas limit: 123456\nValid through block: 9007199254740993`;
  const localized = translate(source, 'zh-CN');
  assert.notEqual(localized, source);
  for (const value of [owner, hash, 'vota-testnet', '0.001234567890123456', '123456', '9007199254740993']) assert(localized.includes(value));
  assert(!localized.includes('Operation:'));
  assert.equal(translate(source, 'en'), source);
  assert.equal(translate('unrecognized node error: ABC123', 'zh-CN'), 'unrecognized node error: ABC123');
});

test('language switching updates the current dialog and persists preference without resetting inputs', () => {
  const elements = new Map();
  const element = id => { if (!elements.has(id)) elements.set(id, { textContent: '', value: '', checked: false }); return elements.get(id); };
  const labels = [{ textContent: 'Connect Keplr', dataset: { i18n: '' } }];
  const buttons = ['en', 'zh-CN'].map(language => ({ dataset: { language }, setAttribute() {} }));
  const doc = { documentElement: {}, getElementById: element, querySelectorAll: query => query === '[data-i18n]' ? labels : query === '[data-language]' ? buttons : [] };
  const stored = new Map(); let renders = 0;
  setupLanguage(doc, { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value) }, 'en', () => renders++);
  element('password').value = 'synthetic-test-password-R8mQ2vK9xT4pN7zF6bW3jH5c'; element('confirm-check').checked = true;
  const summary = 'Operation: Disable PQC self-protection\nGas limit: 123456';
  uiText('preview-text', summary); buttons[1].onclick();
  assert.equal(doc.documentElement.lang, 'zh-CN'); assert.notEqual(element('preview-text').textContent, summary);
  assert.equal(stored.get('pqcauth-ui-language'), 'zh-CN');
  assert.equal(element('password').value, 'synthetic-test-password-R8mQ2vK9xT4pN7zF6bW3jH5c'); assert.equal(element('confirm-check').checked, true);
  buttons[0].onclick(); assert.equal(element('preview-text').textContent, summary); assert.equal(labels[0].textContent, 'Connect Keplr'); assert.equal(renders, 2);
});

test('real HTML includes all literal element IDs used by the page', () => {
  const app = readFileSync(new URL('../browser-app.js', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length, 'No duplicate element IDs');
  for (const id of [...Array.from({length:5}, (_,i)=>`transaction-step-${i+1}`), ...['title','effect','owner','network','amount','fee','memo'].map(field=>`review-${field}`)]) assert(ids.includes(id), `Missing dynamic element ${id}`);
  for (const [, id] of app.matchAll(/(?:\$\(|uiText\(|show\()'([^']+)'/g)) assert(ids.includes(id), `Missing element ${id}`);
});
