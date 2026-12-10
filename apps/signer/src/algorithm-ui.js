import { slhEnabled } from '@dorafactory/pqcauth-sdk/signer-chain';
import { translate } from '../../playground/i18n.js';

const choices = [
  ['create-signing', 'Signing algorithm'],
  ['create-recovery', 'Recovery algorithm'],
  ['restart-signing', 'New signing algorithm'],
  ['restart-recovery', 'New recovery algorithm'],
  ['rotation-target', 'Replacement signing algorithm'],
];

const algorithms = new Map([
  [1, {name:'ML-DSA-65', category:3}],
  [2, {name:'SLH-DSA-SHA2-128s', category:1}],
]);

export function algorithmName(id = 1, lang = 'en') {
  const spec = algorithms.get(id);
  if (!spec) throw Error(translate('Unsupported key algorithm', lang));
  return spec.name;
}

export function algorithmLabel(id = 1, lang = 'en') {
  return algorithmName(id, lang) + ' · ' + translate('Category ' + algorithms.get(id).category, lang);
}

export function supportsSlh(state) {
  try { return !!state?.height && slhEnabled(state.params); }
  catch { return false; }
}

export function assertChainAlgorithm(id, state, lang) {
  algorithmLabel(id, lang);
  if (id === 2 && !supportsSlh(state)) {
    throw Error(translate('This chain does not support SLH-DSA', lang));
  }
  return id;
}

export function readAlgorithm(select, state, lang) {
  const id = select.value === '1' ? 1 : select.value === '2' ? 2 : NaN;
  return assertChainAlgorithm(id, state, lang);
}

export function readCreateAlgorithms(get, customRecovery, state, lang) {
  const signingAlgorithm = readAlgorithm(get('create-signing'), state, lang);
  const recoveryAlgorithm = customRecovery
    ? readAlgorithm(get('create-recovery'), state, lang)
    : signingAlgorithm;
  return { signingAlgorithm, recoveryAlgorithm };
}

export function syncCreateRecovery(get, state, customRecovery, busy) {
  const toggle = get('customize-recovery');
  const panel = get('create-recovery-wrap');
  const signing = get('create-signing');
  const recovery = get('create-recovery');
  const available = supportsSlh(state);
  if (toggle) {
    toggle.disabled = busy;
    toggle.setAttribute?.('aria-expanded', String(!!customRecovery));
  }
  if (panel) panel.hidden = !customRecovery;
  if (!customRecovery && signing && recovery) {
    const value = signing.value === '2' && (!state || available) ? '2' : '1';
    if (signing.value === '1' || signing.value === '2') recovery.value = value;
  }
}

export function renderAlgorithmChoices(get, state, rotation, busy, lang) {
  const available=supportsSlh(state);
  for (const [id, en] of choices) {
    const select = get(id);
    const locked = id === 'rotation-target' && !!rotation;
    get(id + '-label').textContent = translate(en, lang);
    const creating = id === 'create-signing' || id === 'create-recovery';
    get(id + '-ml').textContent = creating ? algorithms.get(1).name : algorithmLabel(1, lang);
    const unavailable = !state || available ? '' : translate(' (unavailable on this chain)', lang);
    get(id + '-slh').textContent = (creating ? algorithms.get(2).name : algorithmLabel(2, lang)) + unavailable;
    get(id + '-slh').disabled = !available;
    if (locked) select.value = String(rotation.algorithm === undefined ? 1 : rotation.algorithm);
    else if (!select.value || (state && !available && select.value==='2')) select.value='1';
    select.disabled = busy || locked;
  }
}
