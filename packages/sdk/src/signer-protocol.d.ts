import type {PqcPlan,PqcIntent,PqcAccount,PqcResult,WalletIdentity} from './signer-client.js';
export function exact(value: unknown, keys: string[]): void;
export function publicBytes(value: string,size: number): Uint8Array;
export function walletRequest(value: WalletIdentity): WalletIdentity;
export function intentRequest(value: PqcIntent): PqcIntent;
export function validatePlan(value: PqcPlan): PqcPlan;
export interface TransactionParts { message: Uint8Array; auth: Uint8Array; body: Uint8Array; }
export function unsignedParts(plan: PqcPlan,proofs?: Record<string,string>): TransactionParts;
export function buildSignedParts(plan: PqcPlan,proofs: PqcResult['proofs']): TransactionParts;
export function proofDocument(plan: PqcPlan,role: 'signing'|'recovery'): Uint8Array;
export function rotationProofDocument(plan: Extract<PqcPlan,{kind:'rotate'}>): Uint8Array;
export function transactionDocument(plan: PqcPlan, proofs?: Record<string,string>): Uint8Array;
export function verifySignerResult(intent: PqcIntent,account: PqcAccount,result: PqcResult,algorithm?: {verify(signature: Uint8Array,message: Uint8Array,publicKey: Uint8Array): boolean}): TransactionParts;
export function canonical(value: unknown): string;
export function registerDoc(plan: PqcPlan, role: 'signing'|'recovery'): Uint8Array;
export function rotationDoc(plan: Extract<PqcPlan,{kind:'rotate'}>): Uint8Array;
export function txDoc(plan: PqcPlan, proofs?: Record<string,string>): Uint8Array;
