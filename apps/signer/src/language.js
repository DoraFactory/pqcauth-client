import { setupLanguage, translate } from '../../playground/i18n.js';

// One extension-wide preference. No wallet or signing RPC is involved.
export const LANGUAGE_KEY = 'ui:language';
const valid = value => value === 'en' || value === 'zh-CN';
export function setupSignerLanguage(doc, legacyStore, preferred, onChange, extension = chrome, lifecycle = window) {
  const renderer = setupLanguage(doc, legacyStore, preferred, onChange);
  onChange?.();
  const buttons = [...doc.querySelectorAll('[data-language]')];
  const notices = ['language-feedback', 'language-choice-feedback'].map(id => doc.getElementById(id)).filter(Boolean);
  let disposed = false, busy = false, revision = 0, error = '';
  const controls = () => { for (const button of buttons) button.disabled = busy; };
  const feedback = source => {
    error = source;
    for (const notice of notices) {
      notice.textContent = translate(source, renderer.getLanguage());
      notice.hidden = !source;
    }
  };
  const apply = value => {
    if (disposed || !valid(value)) return;
    renderer.setLanguage(value);
    // Retain the old preference only as an offline fallback for existing installations.
    try { legacyStore.setItem('pqcauth-ui-language', value); } catch {}
    feedback(error);
  };
  const changed = (changes, area) => {
    if (disposed || area !== 'local' || !Object.hasOwn(changes, LANGUAGE_KEY)) return;
    revision++;
    const next = changes[LANGUAGE_KEY].newValue;
    if (valid(next)) { feedback(''); apply(next); }
  };
  extension.storage.onChanged.addListener(changed);
  for (const button of buttons) button.onclick = async () => {
    if (disposed || busy || !valid(button.dataset.language)) return;
    const next = button.dataset.language, token = revision;
    busy = true; controls(); feedback('');
    try {
      await extension.storage.local.set({ [LANGUAGE_KEY]: next });
      if (!disposed && token === revision) apply(next);
    } catch {
      if (!disposed) feedback('Could not save the language. Please select it again to retry.');
    } finally { busy = false; if (!disposed) controls(); }
  };
  busy = true; controls();
  const token = revision;
  const ready = (async () => {
    try {
      const saved = await extension.storage.local.get(LANGUAGE_KEY);
      if (!disposed && token === revision && valid(saved[LANGUAGE_KEY])) apply(saved[LANGUAGE_KEY]);
    } catch {
      if (!disposed && token === revision) feedback('Could not load the language. Select a language in signer settings to retry.');
    } finally { busy = false; if (!disposed) controls(); }
  })();
  const dispose = () => { disposed = true; extension.storage.onChanged.removeListener(changed); };
  lifecycle.addEventListener('pagehide', dispose, { once: true });
  return { ready, dispose };
}
