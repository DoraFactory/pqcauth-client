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

export function algorithmLabel(id = 1, lang = 'en') {
  const spec = algorithms.get(id);
  if (!spec) throw Error(translate('Unsupported key algorithm', lang));
  const name = id === 1 ? 'ML-DSA-65' : 'SLH-DSA-SHA2-128s';
  return name + ' · ' + translate('Category ' + (id === 1 ? 3 : 1), lang);
}

export function supportsSlh(state) {
  const floor = state?.params?.params?.slh_verification_gas_floor;
  return !!state?.height && /^(0|[1-9][0-9]*)$/.test(String(floor)) && Number(floor) >= 1800 && Number(floor) <= 10000000;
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

export function renderAlgorithmChoices(get, state, rotation, busy, lang) {
  for (const [id, en] of choices) {
    const select = get(id);
    const locked = id === 'rotation-target' && !!rotation;
    get(id + '-label').textContent = translate(en, lang);
    get(id + '-ml').textContent = algorithmLabel(1, lang);
    const unavailable = supportsSlh(state) ? '' : lang.startsWith('zh') ? '（当前链不支持）' : ' (unavailable on this chain)';
    get(id + '-slh').textContent = algorithmLabel(2, lang) + unavailable;
    get(id + '-slh').disabled = !supportsSlh(state);
    if (locked) select.value = String(rotation.algorithm === undefined ? 1 : rotation.algorithm);
    else if (!select.value || (!supportsSlh(state) && select.value === '2')) select.value = '1';
    select.disabled = busy || locked;
  }
}
