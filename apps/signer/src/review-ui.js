import {reviewMessageDetails} from '@dorafactory/pqcauth-sdk/explorer-messages';
import {algorithmLabel} from './algorithm-ui.js';
import {formatDora} from '@dorafactory/pqcauth-sdk';

// Build from validated fields, never by parsing display text or inserting HTML.
export function renderExplorerReview(doc,root,plan,tr=s=>s){
  const el=(tag,cls,text)=>{const n=doc.createElement(tag);n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  const row=(label,value)=>{const r=el('div','transaction-row');r.append(el('dt','',label),el('dd','',value));return r;};
  const cards=reviewMessageDetails(plan.messages,plan.owner,tr),nodes=[];
  for(const card of cards){
    const article=el('article','transaction-message'),header=el('div','transaction-heading');
    header.append(el('span','transaction-icon','↗'),el('h3','',card.title));
    if(card.total>1)header.append(el('span','transaction-count',`${card.index} / ${card.total}`));
    article.append(header);
    const fields=el('dl','transaction-fields');
    for(const field of card.rows)fields.append(row(field.label,field.value));
    article.append(fields);
    for(const note of card.notes)article.append(el('p','transaction-note',note));
    nodes.push(article);
  }
  const meta=el('dl','transaction-meta');
  meta.append(row(tr('Signing algorithm'),algorithmLabel(plan.signingAlgorithm,doc.documentElement?.lang)),
    row(tr('Recovery algorithm'),algorithmLabel(plan.recoveryAlgorithm,doc.documentElement?.lang)));
  meta.append(row(tr('Network fee'),formatDora(plan.feeAmount)+' DORA'));
  if(plan.memo){const memo=row(tr('Memo'),plan.memo);memo.className+=' transaction-memo';meta.append(memo);}
  meta.append(row(tr('Valid through block'),String(plan.timeoutHeight)));
  nodes.push(meta,el('p','transaction-next',tr('After this approval, confirm the same operation in Keplr.')));
  root.replaceChildren(...nodes);
}

export function renderOperationReview(doc,root,plan,tr=s=>s){
  if(plan.kind==='explorer')return renderExplorerReview(doc,root,plan,tr);
  const titles={cancelRecovery:'Cancel pending recovery',rotate:'Rotate signing key',send:'Send DORA',delegate:'Stake DORA',register:'Enable PQC protection',enable:'Re-enable PQC protection',disable:'Turn off PQC protection',transfer:'Test transfer'};
  if(!titles[plan.kind])throw Error('Unsupported operation');
  const el=(tag,cls,text)=>{const n=doc.createElement(tag);n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  const row=(label,value)=>{const r=el('div','transaction-row');r.append(el('dt','',tr(label)),el('dd','',value));return r;};
  const tone=['disable','cancelRecovery'].includes(plan.kind)?'caution':['enable','register'].includes(plan.kind)?'protection':'standard';
  const article=el('article','transaction-message review-'+tone),header=el('div','transaction-heading');header.append(el('h3','',tr(titles[plan.kind])));article.append(header);
  if(['send','delegate'].includes(plan.kind)){
    const fields=el('dl','transaction-fields');fields.append(row('Amount',formatDora(plan.amount)+' DORA'),row(plan.kind==='delegate'?'Validator address':'Recipient',plan.kind==='delegate'?plan.validator:plan.recipient));article.append(fields);
  }else{
    const notes={cancelRecovery:'Keep your current signing key and revoke the pending replacement. Your recovery key stays the same.',rotate:'Your current signing key authorizes the replacement. Your recovery key stays the same.',register:'After activation, transactions require PQC and Keplr approval. This transaction only pays a network fee.',enable:'After activation, transactions require PQC and Keplr approval. This transaction only pays a network fee.',disable:'PQC protection will be turned off. This transaction only pays a network fee.',transfer:'Transfer 0.001 test DORA to your own account.'};
    article.append(el('p','transaction-note',tr(notes[plan.kind])));
  }
  if(['register','enable','disable','rotate'].includes(plan.kind))article.append(el('p','transaction-timing',tr('The change takes effect in the block after this transaction is confirmed.')));
  if(plan.kind==='rotate'){
    const bridge=el('div','rotation-bridge');
    const oldNode=el('div','rotation-node');
    oldNode.append(el('strong','',tr('Current signing key')),el('span','',algorithmLabel(plan.signingAlgorithm,doc.documentElement?.lang)),el('small','',tr('Active until the change takes effect')));
    const newNode=el('div','rotation-node is-new');
    newNode.append(el('strong','',tr('Replacement signing key')),el('span','',algorithmLabel(plan.newSigningAlgorithm,doc.documentElement?.lang)),el('small','',tr('Activates in the next block after confirmation')));
    bridge.append(oldNode,el('span','rotation-arrow','→'),newNode);
    article.append(bridge);
  }
  const meta=el('dl','transaction-meta');
  if(plan.kind==='cancelRecovery'){
    meta.append(row('Pending signing key ID',plan.pendingKeyId),row('Recovery activation block',plan.effectiveHeight));
  }
  if(plan.kind!=='rotate')meta.append(row('Signing algorithm',algorithmLabel(plan.signingAlgorithm,doc.documentElement?.lang)));
  meta.append(row('Recovery algorithm',algorithmLabel(plan.recoveryAlgorithm,doc.documentElement?.lang)));
  meta.append(row('Network fee',formatDora(plan.feeAmount)+' DORA'));
  if(plan.memo){const memo=row('Memo',plan.memo);memo.className+=' transaction-memo';meta.append(memo);}meta.append(row('Valid through block',String(plan.timeoutHeight)));
  root.replaceChildren(article,meta,el('p','transaction-next',tr('After this approval, confirm the same operation in Keplr.')));
}
