import catalog from './locales/zh-CN.json' with { type: 'json' };
const patterns = Object.entries(catalog).filter(([source]) => source.includes('{')).map(([source, target]) => {
  const names = [];
  const escaped = source.split(/(\{[a-zA-Z]+\})/).map(part => {
    if (/^\{[a-zA-Z]+\}$/.test(part)) { names.push(part.slice(1, -1)); return '([\\s\\S]*?)'; }
    return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('');
  return { regex: new RegExp('^' + escaped + '$'), names, target };
});
export function translate(source, language = 'en') {
  if (language !== 'zh-CN' || !source) return source;
  if (Object.hasOwn(catalog, source)) return catalog[source];
  if (source.includes('\n')) return source.split('\n').map(line => translate(line, language)).join('\n');
  for (const { regex, names, target } of patterns) {
    const match = regex.exec(source);
    if (match) return target.replace(/\{([a-zA-Z]+)\}/g, (_, name) => translate(match[names.indexOf(name) + 1], language));
  }
  return source; // Preserve unknown node/wallet errors and protocol values verbatim.
}
let language = 'en', page, storage;
const dynamicText = new Map();
export function uiText(id, source) {
  dynamicText.set(id, source);
  (page || document).getElementById(id).textContent = translate(source, language);
}
export function setupLanguage(doc, store, preferred, onChange) {
  page = doc; storage = store;
  let saved; try { saved = storage.getItem('pqcauth-ui-language'); } catch {}
  language = ['en', 'zh-CN'].includes(saved) ? saved : /^zh/i.test(preferred || '') ? 'zh-CN' : 'en';
  const apply = () => {
    page.documentElement.lang = language;
    page.title = translate('PQCAuth | Dora Factory', language);
    for (const node of page.querySelectorAll('[data-i18n]')) {
      node.dataset.i18n ||= node.textContent.trim();
      node.textContent = translate(node.dataset.i18n, language);
    }
    for (const node of page.querySelectorAll('[data-placeholder]')) node.placeholder = translate(node.dataset.placeholder, language);
    for (const node of page.querySelectorAll('[data-i18n-aria-label]')) node.setAttribute('aria-label', translate(node.dataset.i18nAriaLabel, language));
    for (const node of page.querySelectorAll('[data-language]')) {
      node.setAttribute('aria-pressed', String(node.dataset.language === language));
      if (!node.lang) node.textContent = node.dataset.language === 'en' ? 'EN' : catalog.Chinese;
    }
    for (const [id, source] of dynamicText) page.getElementById(id).textContent = translate(source, language);
  };
  const setLanguage = (next, persist = false) => {
    if (!['en', 'zh-CN'].includes(next)) return;
    const changed = next !== language;
    language = next;
    if (persist) try { storage.setItem('pqcauth-ui-language', language); } catch {}
    apply(); if (changed) onChange?.();
  };
  for (const node of page.querySelectorAll('[data-language]')) node.onclick = () => setLanguage(node.dataset.language, true);
  apply();
  return { setLanguage, getLanguage: () => language };
}
