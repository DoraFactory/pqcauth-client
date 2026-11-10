export type PqcOperation = 'register' | 'transfer' | 'disable' | 'enable';
export interface WalletIdentity { owner: string; walletPublicKey: string; }
export interface PqcIntent extends WalletIdentity { kind: PqcOperation; }
export interface PqcAccount { owner: string; signingPublicKey: string; recoveryPublicKey: string; backupReady: boolean; }
export interface PqcPlan extends PqcIntent {
  v: 1; chainId: string; networkId: string; accountNumber: string; sequence: string;
  keyId: string; policyVersion: string; timeoutHeight: string; gasLimit: string; feeAmount: string;
  memo: string; signingPublicKey: string; recoveryPublicKey: string;
}
export interface PqcResult { plan: PqcPlan; proofs: {signing: string; recovery: string} | {transaction: string}; bodyBytes: string; authInfoBytes: string; }
export interface ChromeRuntimeTransport {
  lastError?: {message?: string};
  sendMessage(extensionId: string, request: unknown, callback: (response?: {ok: boolean; result?: unknown; error?: string}) => void): void;
}
export class PqcSignerClient {
  constructor(runtime?: ChromeRuntimeTransport);
  request(method: 'ping', args?: Record<string,never>): Promise<{version: number}>;
  request(method: 'connect' | 'getAccount', args: WalletIdentity): Promise<PqcAccount>;
  request(method: 'sign', args: PqcIntent): Promise<PqcResult>;
  connect(wallet: WalletIdentity): Promise<PqcAccount>;
  getAccount(wallet: WalletIdentity): Promise<PqcAccount>;
  sign(intent: PqcIntent): Promise<PqcResult>;
}
