import {revision,isCurrent,documents} from '../src/legal.js';
import {translate} from '../../playground/i18n.js';
import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
import {assessPassword,generateStrongPassword} from '@dorafactory/pqcauth-core/password';
const source=readFileSync(new URL('../src/keyring-ui.js',import.meta.url),'utf8').replace(/^import[^\n]*\n/gm,'').replace('export function','function');
function fixture(exists=false,extra={},options={}){
  const nodes=[],events={},calls=[],changes=[];let status={exists,unlocked:false,epoch:0,...extra},poll;
  const node=tag=>{const n={tag,children:[],value:'',textContent:'',append(...x){this.children.push(...x);},attributes:{},setAttribute(k,v){this.attributes[k]=v;},focus(){this.focused=true;},click(){return this.onclick?.();}};nodes.push(n);return n;};
  const ctx=vm.createContext({revision,isCurrent,trackSignerActivity(){},assessPassword,generateStrongPassword,translate,MutationObserver:class{observe(){}disconnect(){}},document:{querySelectorAll:()=>[],createElementNS:(_,tag)=>node(tag),documentElement:{lang:'en'},createElement:node},window:{addEventListener:(e,cb)=>events[e]=cb},setInterval:fn=>{poll=fn;return 1;},clearInterval(){},
    keyringCall:async(action,args={})=>{calls.push({action,args});if(action==='acceptLegal')return {revision:args.revision,terms:documents.terms.version,privacy:documents.privacy.version,checkedAt:args.checkedAt,acceptedAt:Date.now()};if(action==='status'){if(status.fail)throw Error('Storage unavailable');return {...status};}if(action==='unlock'&&args.password==='wrong')throw Error('Wrong signer password');if(action==='lock')status={...status,unlocked:false,epoch:status.epoch+1};else status={exists:true,unlocked:true,epoch:status.epoch};return {...status};},
  });const host=node('main');ctx.host=host;ctx.options=options;ctx.changed=s=>changes.push(s);vm.runInContext(source+'\nvar gate=mountKeyring(host,changed,options);',ctx);
  return {languageChange:language=>{ctx.document.documentElement.lang=language;ctx.gate.languageChanged();},gate:ctx.gate,nodes,calls,changes,events,host,get:id=>nodes.find(n=>n.id===id),button:text=>nodes.find(n=>n.tag==='button'&&n.textContent===text),flush:()=>new Promise(r=>setTimeout(r,0)),expire:async()=>{status={...status,unlocked:false,epoch:status.epoch+1};await poll();},panel:()=>host.children[1]};
}
test('signer setup requires strong matching password; generated value clears after setup',async()=>{
  const f=fixture();await f.flush();agree(f);const p=f.get('signer-password'),c=f.get('signer-password-confirm');p.value=c.value='MissingSymbol123456';p.oninput();assert.equal(f.button('Create password').disabled,false);await f.button('Create password').onclick();assert.equal(f.calls.some(x=>x.action==='setup'),false);assert.equal(p.attributes['aria-invalid'],'true');
  f.button('Generate').onclick();const generated=p.value;assert.match(generated,/^[A-Za-z0-9_-]{43}A1!$/);assert.equal(c.value,'');
  c.value=generated;c.oninput();assert.equal(f.button('Create password').disabled,false);await f.button('Create password').onclick();assert.equal(f.panel().hidden,true);assert.equal(p.value,'');assert.equal(c.value,'');assert.equal(f.calls.filter(x=>x.action==='setup').length,1);
});
test('unlock failure clears input; successful session exposes lock and expiry returns to unlock',async()=>{
  const f=fixture(true);await f.flush();const p=f.get('signer-password');assert.equal(f.get('signer-password-confirm').hidden,true);
  p.value='wrong';p.oninput();await f.button('Unlock signer').onclick();assert.equal(p.value,'');assert.equal(f.panel().hidden,false);
  p.value='synthetic';p.oninput();await f.button('Unlock signer').onclick();assert.equal(f.panel().hidden,true);assert.equal(f.button('Lock signer').hidden,false);
  await f.expire();await f.flush();assert.equal(f.panel().hidden,false);assert.equal(f.changes.at(-1).unlocked,false);assert.equal(p.value,'');
  p.value='transient';f.events.pagehide();assert.equal(p.value,'');
});

test('matching short passwords explain exact shortfall and never call setup; mismatch stays actionable',async()=>{
  const f=fixture();await f.flush();agree(f);const p=f.get('signer-password'),c=f.get('signer-password-confirm');
  p.value=c.value='test-only-12';p.oninput();assert.match(f.get('signer-password-strength').textContent,/12\/15/);
  await f.button('Create password').onclick();assert.equal(f.calls.some(x=>x.action==='setup'),false);assert.equal(p.focused,true);assert.equal(p.value,'test-only-12');
  f.button('Generate').onclick();
  c.value=p.value.slice(0,3);c.oninput();assert.equal(f.get('signer-password-match').textContent,'');
  c.onblur();assert.match(f.get('signer-password-match').textContent,/don't match/);
  c.value='different';c.oninput();assert.match(f.get('signer-password-match').textContent,/don't match/);
  await f.button('Create password').onclick();assert.equal(f.calls.some(x=>x.action==='setup'),false);assert.equal(c.focused,true);
});
test('show and hide controls operate independently; empty submission explains required input',async()=>{
  const f=fixture();await f.flush();agree(f);await f.button('Create password').onclick();assert.equal(f.calls.some(x=>x.action==='setup'),false);
  const eye=id=>f.nodes.find(n=>n.attributes['aria-controls']===id);
  const primary=eye('signer-password'),confirm=eye('signer-password-confirm');
  assert.equal(primary.attributes['aria-label'],'Show password');
  primary.click();assert.equal(f.get('signer-password').type,'text');assert.equal(f.get('signer-password-confirm').type,'password');
  assert.equal(primary.attributes['aria-label'],'Hide password');
  confirm.click();primary.click();assert.equal(f.get('signer-password').type,'password');assert.equal(f.get('signer-password-confirm').type,'text');
  confirm.click();assert.equal(f.get('signer-password-confirm').type,'password');
  f.languageChange('zh-CN');assert.equal(primary.title,translate('Show password','zh-CN'));
});
test('exactly 15 mixed characters can complete signer setup through the form',async()=>{
  const f=fixture();await f.flush();agree(f);const p=f.get('signer-password'),c=f.get('signer-password-confirm');
  p.value=c.value='q7!Rm2@Vx9#Lp4z';p.oninput();c.oninput();assert.equal(p.attributes['aria-invalid'],'false');
  await f.button('Create password').onclick();assert.equal(f.calls.filter(x=>x.action==='setup').length,1);assert.equal(f.panel().hidden,true);
});
test('setup explains a blocked password and does not send it to the worker',async()=>{
  const f=fixture();await f.flush();agree(f);const p=f.get('signer-password'),c=f.get('signer-password-confirm');
  p.value=c.value='Password123456!';p.oninput();
  await f.button('Create password').onclick();
  assert.equal(p.attributes['aria-invalid'],'true');
  assert.ok(f.nodes.some(n=>n.textContent.includes('too common')));
  assert.equal(f.calls.some(x=>x.action==='setup'),false);
});
test('compliant passwords complete setup without a heuristic score gate',async()=>{
  for(const value of ['Maple-pine-7456!','k9!Rx2@Vk9!Rx2@','k9!Rx2@Vk9!Rx2@V']){
    const f=fixture();await f.flush();agree(f);const p=f.get('signer-password'),c=f.get('signer-password-confirm');
    assert.doesNotMatch(f.get('signer-password-requirements').textContent,/predictability/);
    p.value=c.value=value;p.oninput();
    assert.equal(p.attributes['aria-invalid'],'false');
    await f.button('Create password').onclick();assert.equal(f.calls.filter(x=>x.action==='setup').length,1);
  }
});


test('saved legacy keys explain password setup without offering replacement keys',async()=>{
  const f=fixture(false,{hasSavedKeys:true});await f.flush();
  assert.ok(f.nodes.some(n=>n.textContent==='Keep your existing PQC keys'));
  assert.ok(f.nodes.some(n=>n.textContent.includes('The keys and registered account stay the same.')));
  assert.equal(f.button('Create password'),undefined);
  assert.equal(f.button('Set unlock password').hidden,false);
});
test('unknown account, storage failure and missing keyring never expose password setup',async()=>{
  for(const [extra,options] of [[{},{accountState:'loading'}],[{fail:true},{}],[{hasSavedKeys:true,recoveryRequired:true},{}]]){
    const f=fixture(false,extra,options);await f.flush();assert.equal(f.get('signer-password').hidden,true);
    const submit=f.nodes.find(n=>n.className==='primary');assert.equal(submit.hidden,true);await submit.onclick();
    assert.equal(f.calls.some(c=>c.action==='setup'),false);
  }
});
test('registered account requires its original backup; saved managed account only unlocks',async()=>{
  const f=fixture(false,{}, {accountState:'loading'});await f.flush();f.gate.setAccountState('registered');
  assert.ok(f.nodes.some(n=>n.textContent==='Set up this device'));
  assert.ok(f.nodes.some(n=>n.textContent.includes('No new PQC key will be created.')));
  assert.ok(f.nodes.some(n=>n.textContent.includes('Older passwords may be shorter than 15 characters')));
  assert.equal(f.button('Continue to backup import').hidden,false);
  const managed=fixture(true,{}, {accountState:'saved'});await managed.flush();
  assert.equal(managed.button('Unlock signer').hidden,false);assert.equal(managed.get('signer-password-confirm').hidden,true);
  assert.equal(managed.button('Set unlock password'),undefined);
});

test('existing signer unlock accepts a short original password without setup validation',async()=>{
  const f=fixture(true,{}, {accountState:'registered'});await f.flush();const p=f.get('signer-password');
  p.value='old-13-chars!';p.oninput();assert.equal(p.attributes['aria-invalid'],'false');
  assert.equal(f.get('signer-password-requirements').hidden,true);
  await f.button('Unlock signer').onclick();
  assert.equal(f.calls.find(x=>x.action==='unlock').args.password,'old-13-chars!');
  assert.equal(f.calls.some(x=>x.action==='setup'),false);
});

test('language updates retranslate existing unlock errors and clear transient password inputs',async()=>{
 const f=fixture(true);await f.flush();f.get('signer-password').value='wrong';await f.button('Unlock signer').onclick();f.get('signer-password').value='transient';f.languageChange('zh-CN');
 assert.equal(f.get('signer-password').value,'');assert.ok(f.nodes.some(n=>n.textContent===translate('Wrong signer password','zh-CN')));assert.ok(f.button(translate('Unlock signer','zh-CN')));assert.equal(f.panel().hidden,false);
});

function agree(f){
  const check=f.get('setup-consent');
  check.checked=true;check.onchange();
}

test('first setup requires explicit consent and records it only on a valid submission',async()=>{
  const f=fixture();await f.flush();
  const box=f.get('setup-consent'),submit=f.button('Create password');
  assert.ok(!box.checked&&submit.disabled);
  for(const name of ['terms','privacy']){
    const link=f.nodes.find(n=>n.href===name+'.html');
    assert.equal(link.target,'_blank');assert.match(link.rel,/noopener/);
  }
  const p=f.get('signer-password'),c=f.get('signer-password-confirm');
  p.value=c.value='q7!Rm2@Vx9#Lp4z';p.oninput();
  await submit.click();assert.equal(box.focused,true);
  agree(f);assert.equal(submit.disabled,false);
  box.checked=false;box.onchange();assert.equal(submit.disabled,true);
  await submit.click();assert.deepEqual(f.calls.map(x=>x.action),['status']);
  agree(f);await submit.click();
  assert.deepEqual(f.calls.map(x=>x.action),['status','acceptLegal','setup','status']);
  assert.equal(f.calls[1].args.revision,revision);
  assert.ok(f.calls[1].args.checkedAt>0);
});
