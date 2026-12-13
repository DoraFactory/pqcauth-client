export interface ExplorerMessage {typeUrl:string;value:Record<string,unknown>;}
export type PqcOperation = 'rotate' | 'register' | 'transfer' | 'disable' | 'enable' | 'send' | 'delegate' | 'explorer';
export interface WalletIdentity { owner: string; walletPublicKey: string; }
type TransferIntent = {kind:'send'; recipient:string; amount:string; memo:string} | {kind:'delegate'; validator:string; amount:string; memo:string} | {kind:'explorer'; messages:ExplorerMessage[]; memo:string};
type ManagementKind = Exclude<PqcOperation,TransferIntent['kind']>;
export type PqcIntent = WalletIdentity & (TransferIntent | {kind:ManagementKind});
export interface PqcAccount { owner: string; signingPublicKey: string; recoveryPublicKey: string; backupReady: boolean; replacementPublicKey?:string; }
export type PqcPlan = WalletIdentity & (TransferIntent | {kind:Exclude<ManagementKind,'rotate'>}
  | {kind:'rotate'; newKeyId:string; newSigningPublicKey:string}) & {
  v: 1; chainId: string; networkId: string; accountNumber: string; sequence: string;
  keyId: string; policyVersion: string; timeoutHeight: string; gasLimit: string; feeAmount: string;
  memo: string; signingPublicKey: string; recoveryPublicKey: string;
}
export interface PqcResult { plan: PqcPlan; proofs: {signing: string; recovery: string} | {transaction: string; replacement?:string}; bodyBytes: string; authInfoBytes: string; }
export interface ChromeRuntimeTransport {
  lastError?: {message?: string};
  sendMessage(extensionId: string, request: unknown, callback: (response?: {ok: boolean; result?: unknown; error?: string}) => void): void;
}
export class PqcSignerClient {
  constructor(runtime?: ChromeRuntimeTransport);
  request(method: 'ping', args?: Record<string,never>): Promise<{version: number; extensionVersion?: string; actions?: PqcOperation[]}>;
  request(method: 'connect' | 'getAccount', args: WalletIdentity): Promise<PqcAccount>;
  request(method: 'sign', args: PqcIntent): Promise<PqcResult>;
  connect(wallet: WalletIdentity): Promise<PqcAccount>;
  getAccount(wallet: WalletIdentity): Promise<PqcAccount>;
  sign(intent: PqcIntent): Promise<PqcResult>;
}
