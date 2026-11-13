export const SIGNER_CHANNEL = 'dorafactory-pqc-signer-v1';
export const SIGNER_NETWORK = Object.freeze({
  chainId: 'vota-testnet', networkId: '0XSwgkx4YtjVQ27PGAvvRNVehBUCpPYruAazPamiX0M=',
  rest: 'https://vota-testnet-rest.dorafactory.org', rpc: 'https://vota-testnet-rpc.dorafactory.org',
  commit: '7cd976b85de27f43fc06cc434299567f30ef23ca', gasPrice: '10000000000',
  origin: 'http://127.0.0.1:8787',
});
export const ACTIONS = ['register', 'transfer', 'send', 'delegate', 'explorer', 'disable', 'enable'];
export const MEMOS = Object.freeze({register:'Enable PQC protection; no transfer; network fee only', transfer:'PQC + Keplr self-transfer test: 0.001 DORA', disable:'Turn off PQC protection; no transfer; network fee only', enable:'Re-enable PQC protection; no transfer; network fee only'});

export const SIGNER_ORIGINS = Object.freeze([SIGNER_NETWORK.origin, 'http://127.0.0.1:5173']);
