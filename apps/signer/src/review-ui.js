import {reviewMessageDetails} from '@dorafactory/pqcauth-sdk/explorer-messages';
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
  meta.append(row(tr('Network fee'),formatDora(plan.feeAmount)+' DORA'));
  if(plan.memo)meta.append(row(tr('Memo'),plan.memo));
  meta.append(row(tr('Valid through block'),String(plan.timeoutHeight)));
  nodes.push(meta,el('p','transaction-next',tr('After this approval, confirm the same operation in Keplr.')));
  root.replaceChildren(...nodes);
}
