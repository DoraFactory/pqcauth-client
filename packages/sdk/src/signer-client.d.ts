import type { SignerCapabilities } from './explorer.js';
export type { SignerCapabilities };

export interface ExplorerMessage {typeUrl:string;value:Record<string,unknown>;}
export type PqcOperation = 'rotate' | 'cancelRecovery' | 'register' | 'transfer' | 'disable' | 'enable' | 'send' | 'delegate' | 'explorer';
export interface WalletIdentity { owner: string; walletPublicKey: string; }
type TransferIntent = {kind:'send'; recipient:string; amount:string; memo:string} | {kind:'delegate'; validator:string; amount:string; memo:string} | {kind:'explorer'; messages:ExplorerMessage[]; memo:string};
type ManagementKind = Exclude<PqcOperation,TransferIntent['kind']>;
export type PqcIntent = WalletIdentity & (TransferIntent | {kind:ManagementKind});
export type PqcAlgorithm = 1 | 2;
export interface SignerPing extends SignerCapabilities {
  version: number;
  actions?: PqcOperation[];
  algorithms?: PqcAlgorithm[];
}
export interface PqcAccount { owner: string; signingPublicKey: string; recoveryPublicKey: string; backupReady: boolean; replacementPublicKey?:string; signingAlgorithm?:PqcAlgorithm; recoveryAlgorithm?:PqcAlgorithm; replacementAlgorithm?:PqcAlgorithm; }
type PlanAction = TransferIntent | {kind:Exclude<ManagementKind,'rotate'|'cancelRecovery'>}
  | {kind:'cancelRecovery';pendingKeyId:string;pendingPolicyVersion:string;effectiveHeight:string};
type Rotation = {kind:'rotate'; newKeyId:string; newSigningPublicKey:string};
export type PqcPlan = WalletIdentity & (
  ({v:1} & (PlanAction | Rotation)) |
  ({v:2; signingAlgorithm:PqcAlgorithm; recoveryAlgorithm:PqcAlgorithm} & (PlanAction | (Rotation & {newSigningAlgorithm:PqcAlgorithm})))
) & {
  chainId: string; networkId: string; accountNumber: string; sequence: string;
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
  request(method: 'ping', args?: Record<string,never>): Promise<SignerPing>;
  request(method: 'connect' | 'getAccount', args: WalletIdentity): Promise<PqcAccount>;
  request(method: 'sign', args: PqcIntent): Promise<PqcResult>;
  connect(wallet: WalletIdentity): Promise<PqcAccount>;
  getAccount(wallet: WalletIdentity): Promise<PqcAccount>;
  sign(intent: PqcIntent): Promise<PqcResult>;
}
