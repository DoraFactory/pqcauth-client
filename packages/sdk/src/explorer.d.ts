/** Local testnet integration boundary; secrets never cross this interface. */
export interface ExplorerOptions {
  chain?: unknown;
  signer?: unknown;
  keplr?: () => unknown;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  locks?: LockManager;
  capture(owner: string): () => void;
  progress?(step: string): void;
  receipt?(result: unknown): void;
}
export interface ExplorerTransaction {
  chainId: string;
  signerAddress: string;
  messages: readonly {typeUrl: string; value: unknown}[];
  fee: {gas: string; amount: readonly {denom: string; amount: string}[]; payer?: string; granter?: string};
  memo: string;
  signerData: {accountNumber: number | bigint | string; sequence: number | bigint | string; chainId?: string};
}
export class SignerChain {
  constructor(fetcher?: typeof fetch, rest?: string, rpc?: string);
  snapshot(owner: string): Promise<unknown>;
  recoveryKeyRecordAtHeight(owner: string, id: string | bigint, height: string): Promise<{algorithm: 1 | 2; publicKey: string}>;
  recoveryKeyAtHeight(owner: string, id: string | bigint, height: string): Promise<string>;
  query(path: string, body?: unknown, optional?: boolean, height?: string): Promise<unknown>;
}
export class ExplorerCoordinator {
  constructor(options: ExplorerOptions);
  connect(owner: string, onStage?: (stage: 'keplr' | 'detect' | 'signer') => void): Promise<unknown>;
  settle(owner: string, hash: string): Promise<unknown>;
  feeMode(owner: string): Promise<'signer' | 'manual'>;
  refresh(owner: string): Promise<unknown>;
  pending(owner: string): unknown;
  canCancelPastPending(owner: string, snapshot: unknown): boolean;
  unresolved(owner: string): Array<{txhash: string}>;
  manage(kind: 'register' | 'enable' | 'disable' | 'rotate' | 'cancelRecovery', owner: string, assertActive?: () => void): Promise<unknown>;
  execute<T>(context: {transaction: ExplorerTransaction; wallet: string; manualFeesEdited?: boolean; assertActive?: () => void; onBroadcast?: (hash: string) => void}, classic: (checkpoint?: (stage: string, details?: {hash: string; timeoutHeight: string; sequence: string}) => Promise<void | string>) => Promise<T>): Promise<T | {tx_response: unknown}>;
}
export const SIGNER_NETWORK: Readonly<{chainId: string; networkId: string; rpc: string; rest: string; commit: string; gasPrice: string; maxGas: string; origin: string}>;
export const SIGNER_ORIGINS: readonly string[];
export function formatDora(amount: string | bigint): string;
export function requiresPqc(snapshot: unknown): boolean;

export function assertSignerCapabilities(capabilities: {version?: number; actions?: string[]; algorithms?: number[]}, state: {policy?: {active_signing_key?: {algorithm?: string} | null} | null; recoveryKey?: {algorithm: number} | null}, kind?: string): void;
