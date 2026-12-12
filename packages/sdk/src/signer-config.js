import { SIGNER_ORIGINS } from '#signer-sites';
export const SIGNER_CHANNEL = 'dorafactory-pqc-signer-v1';
// Connection onboarding can include four backup steps. Signing remains short-lived.
export const SIGNER_IDLE_MS = 5 * 60 * 1000;
export const SIGNER_SETUP_MAX_MS = 30 * 60 * 1000;
export { SIGNER_EXPLORER_URL, SIGNER_ORIGINS } from '#signer-sites';
export const SIGNER_NETWORK = Object.freeze({
  chainId: 'vota-testnet', networkId: '0XSwgkx4YtjVQ27PGAvvRNVehBUCpPYruAazPamiX0M=',
  rest: 'https://vota-testnet-rest.dorafactory.org', rpc: 'https://vota-testnet-rpc.dorafactory.org',
  gasPrice: '10000000000', maxGas: '2000000',
  // Reference implementation for diagnostics. Compatibility is checked against chain state.
  commit: '2b2cc79a339f82d0351fed125bcdbdbc65f75f9e',
  origin: SIGNER_ORIGINS[0],
});
export const ACTIONS = ['register', 'rotate', 'cancelRecovery', 'transfer', 'send', 'delegate', 'explorer', 'disable', 'enable'];
export const MEMOS = Object.freeze({cancelRecovery:'Cancel pending PQC signing key recovery',rotate:'Rotate PQC signing key',register:'Enable PQC protection; no transfer; network fee only', transfer:'PQC + Keplr self-transfer test: 0.001 DORA', disable:'Turn off PQC protection; no transfer; network fee only', enable:'Re-enable PQC protection; no transfer; network fee only'});
