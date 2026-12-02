// Explicit, decoded allowlist for the transaction buttons exposed by Explorer.
// Never accepts opaque protobuf, unknown messages, or another account's authority.
import {uint64,encodeExplorerMessage} from '@dorafactory/pqcauth-core/protocol';
import {decodeAddress} from './wallet.js';
import {bytesEqual} from '@dorafactory/pqcauth-core/bytes';
const B='/cosmos.bank.v1beta1.',S='/cosmos.staking.v1beta1.',D='/cosmos.distribution.v1beta1.',G='/cosmos.gov.v1.';
export const EXPLORER_TYPES=Object.freeze([B+'MsgSend',S+'MsgDelegate',S+'MsgUndelegate',S+'MsgBeginRedelegate',D+'MsgWithdrawDelegatorReward',D+'MsgWithdrawValidatorCommission',G+'MsgVote',G+'MsgDeposit','/ibc.applications.transfer.v1.MsgTransfer']);
function fields(v,required,optional=[]){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>![...required,...optional].includes(k))||required.some(k=>!Object.hasOwn(v,k)))throw Error('Invalid transaction message fields');}
export function transactionText(v,max=256){
  if(typeof v!=='string'||new TextEncoder().encode(v).length>max||/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(v))
    throw Error('Invalid transaction text');
  return v;
}
function address(v,operator=false){decodeAddress(v,operator?'doravaloper':'dora');return v;}
function signer(v,owner){if(address(v)!==owner)throw Error('Transaction signer mismatch');return v;}
function number(v,positive=false){const n=uint64(v);if(positive&&n===0n)throw Error('Expected positive identifier');return n.toString();}
function coin(v){fields(v,['denom','amount']);if(typeof v.denom!=='string'||! /^[a-zA-Z][a-zA-Z0-9/:._-]{2,127}$/.test(v.denom)||typeof v.amount!=='string'||! /^[1-9][0-9]{0,77}$/.test(v.amount)||BigInt(v.amount)>=(1n<<256n))throw Error('Invalid token amount or denomination');return {denom:v.denom,amount:v.amount};}
function coins(v){if(!Array.isArray(v)||v.length<1||v.length>16)throw Error('Invalid token list');const c=v.map(coin);if(c.some((x,i)=>i&&c[i-1].denom>=x.denom))throw Error('Token denominations must be unique and sorted');return c;}
export function normalizeMessages(messages,owner){
  address(owner);
  if(!Array.isArray(messages)||messages.length<1||messages.length>64)throw Error('Expected 1 to 64 transaction messages');
  const out=messages.map(m=>{
    fields(m,['typeUrl','value']);const t=m.typeUrl,v=m.value;let value;
    switch(t){
      case B+'MsgSend':fields(v,['fromAddress','toAddress','amount']);value={fromAddress:signer(v.fromAddress,owner),toAddress:address(v.toAddress),amount:coins(v.amount)};break;
      case S+'MsgDelegate':case S+'MsgUndelegate':
        fields(v,['delegatorAddress','validatorAddress','amount']);value={delegatorAddress:signer(v.delegatorAddress,owner),validatorAddress:address(v.validatorAddress,true),amount:coin(v.amount)};if(value.amount.denom!=='peaka')throw Error('Staking requires native DORA');break;
      case S+'MsgBeginRedelegate':
        fields(v,['delegatorAddress','validatorSrcAddress','validatorDstAddress','amount']);value={delegatorAddress:signer(v.delegatorAddress,owner),validatorSrcAddress:address(v.validatorSrcAddress,true),validatorDstAddress:address(v.validatorDstAddress,true),amount:coin(v.amount)};
        if(value.amount.denom!=='peaka'||value.validatorSrcAddress===value.validatorDstAddress)throw Error('Invalid redelegation');break;
      case D+'MsgWithdrawDelegatorReward':fields(v,['delegatorAddress','validatorAddress']);value={delegatorAddress:signer(v.delegatorAddress,owner),validatorAddress:address(v.validatorAddress,true)};break;
      case D+'MsgWithdrawValidatorCommission':fields(v,['validatorAddress']);value={validatorAddress:address(v.validatorAddress,true)};
        if(!bytesEqual(decodeAddress(owner),decodeAddress(value.validatorAddress,'doravaloper')))throw Error('Validator commission signer mismatch');break;
      case G+'MsgVote':fields(v,['proposalId','voter','option'],['metadata']);
        if(!Number.isInteger(v.option)||v.option<1||v.option>4)throw Error('Invalid vote option');value={proposalId:number(v.proposalId,true),voter:signer(v.voter,owner),option:v.option,metadata:transactionText(v.metadata??'')};break;
      case G+'MsgDeposit':fields(v,['proposalId','depositor','amount']);value={proposalId:number(v.proposalId,true),depositor:signer(v.depositor,owner),amount:coins(v.amount)};break;
      case '/ibc.applications.transfer.v1.MsgTransfer':{
        fields(v,['sourcePort','sourceChannel','token','sender','receiver'],['timeoutHeight','timeoutTimestamp','memo']);
        if(v.sourcePort!=='transfer'||typeof v.sourceChannel!=='string'||!/^channel-(0|[1-9][0-9]{0,19})$/.test(v.sourceChannel))throw Error('Invalid IBC source channel');
        const h=v.timeoutHeight??{revisionNumber:'0',revisionHeight:'0'};fields(h,['revisionNumber','revisionHeight']);
        value={sourcePort:v.sourcePort,sourceChannel:v.sourceChannel,token:coin(v.token),sender:signer(v.sender,owner),receiver:transactionText(v.receiver),timeoutHeight:{revisionNumber:number(h.revisionNumber),revisionHeight:number(h.revisionHeight)},timeoutTimestamp:number(v.timeoutTimestamp??'0'),memo:transactionText(v.memo??'')};
        if(!value.receiver||value.receiver.trim()!==value.receiver||(!BigInt(value.timeoutTimestamp)&&!BigInt(value.timeoutHeight.revisionHeight)))throw Error('IBC receiver or timeout is missing');
        if(/\p{Default_Ignorable_Code_Point}/u.test(value.receiver))throw Error('Invalid transaction text');
        break;
      }
      default:throw Error('This operation is not supported for protected accounts yet. No transaction was signed.');
    }
    return {typeUrl:t,value};
  });
  if(new TextEncoder().encode(JSON.stringify(out)).length>24000)throw Error('Transaction review is too large');
  return out;
}
export function validateMessages(messages,owner){const normalized=normalizeMessages(messages,owner);if(JSON.stringify(normalized)!==JSON.stringify(messages))throw Error('Noncanonical transaction messages');return normalized;}
export function encodeMessages(messages,owner){return validateMessages(messages,owner).map(encodeExplorerMessage);}
function displayCoin(c,tr){if(c.denom!=='peaka')return c.amount+' '+c.denom+' ('+tr('base units')+')';const n=BigInt(c.amount),fraction=(n%10n**18n).toString().padStart(18,'0').replace(/0+$/,'');return (n/10n**18n).toString()+(fraction?'.'+fraction:'')+' DORA';}
export function reviewMessageDetails(messages,owner,tr=s=>s){
  return validateMessages(messages,owner).map((m,i)=>{
    const v=m.value,t=m.typeUrl,rows=[],notes=[],add=(k,x)=>rows.push({label:tr(k),value:x});
    const names={MsgSend:'Send tokens',MsgDelegate:'Stake DORA',MsgUndelegate:'Unstake DORA',MsgBeginRedelegate:'Redelegate DORA',MsgWithdrawDelegatorReward:'Claim staking rewards',MsgWithdrawValidatorCommission:'Claim validator commission',MsgVote:'Vote on a proposal',MsgDeposit:'Deposit to a proposal',MsgTransfer:'IBC transfer'};
    const title=tr(names[t.split('.').at(-1)]);
    if(v.toAddress)add('Recipient',v.toAddress);
    if(v.validatorAddress)add('Validator address',v.validatorAddress);
    if(v.validatorSrcAddress){add('From validator',v.validatorSrcAddress);add('To validator',v.validatorDstAddress);}
    if(v.proposalId)add('Proposal ID',v.proposalId);
    if(v.option)add('Vote option',tr(['','Yes','Abstain','No','No with veto'][v.option]));
    if(v.amount)add('Amount',(Array.isArray(v.amount)?v.amount:[v.amount]).map(c=>displayCoin(c,tr)).join('\n'));
    if(t.includes('Withdraw'))notes.push(tr('Claim amount is determined on chain. No fixed payout is signed.'));
    if(t.endsWith('MsgUndelegate'))notes.push(tr('Tokens become available after the chain unbonding period.'));
    if(v.token){add('Amount',displayCoin(v.token,tr));add('Recipient',v.receiver);add('Source port / channel',v.sourcePort+' / '+v.sourceChannel);add('IBC timeout height',v.timeoutHeight.revisionNumber+'-'+v.timeoutHeight.revisionHeight);add('IBC timeout time (UTC)',v.timeoutTimestamp==='0'?tr('Not set'):new Date(Number(BigInt(v.timeoutTimestamp)/1000000n)).toISOString());add('IBC timeout timestamp (nanoseconds)',v.timeoutTimestamp);if(v.memo)add('IBC memo',v.memo);notes.push(tr('IBC delivery is confirmed separately on the destination chain.'));}
    if(v.metadata)add('Vote metadata',v.metadata);
    return {title,index:i+1,total:messages.length,rows,notes};
  });
}

export function reviewMessages(messages,owner,tr=s=>s){return reviewMessageDetails(messages,owner,tr).map(c=>[`${c.index} / ${c.total} · ${c.title}`,...c.rows.map(r=>r.label+': '+r.value),...c.notes].join('\n')).join('\n\n');}
