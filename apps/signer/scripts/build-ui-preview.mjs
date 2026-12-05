import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {cp,writeFile,readFile,mkdir} from 'node:fs/promises';
const root=fileURLToPath(new URL('../../../',import.meta.url)).replace(/\/$/,''), dest=join(tmpdir(),'pqcauth-signer-ui-preview');await mkdir(dest,{recursive:true});await cp(root+'/apps/signer/dist',dest,{recursive:true});
const vectors=JSON.parse(await readFile(root+'/packages/sdk/tests/explorer-message-vectors.json','utf8')).vectors.map(v=>v.message);
const banner='const previewVectors='+JSON.stringify(vectors)+';\n'+await readFile(new URL('../tests/visual/adapter.js',import.meta.url),'utf8');
for(const name of ['popup','manager','approve'])await build({entryPoints:[root+'/apps/signer/src/'+name+'.js'],bundle:true,format:'esm',outfile:dest+'/'+name+'.js',plugins:[{name:'synthetic-chain',setup(b){b.onResolve({filter:/^@dorafactory\/pqcauth-sdk\/signer-chain$/},()=>({path:'chain',namespace:'synthetic'}));b.onLoad({filter:/.*/,namespace:'synthetic'},()=>({contents:`export function slhEnabled(){return false;} export class SignerChain {async snapshot(){if(previewCase==='network-error')throw Error('Network request timed out. Please retry.');if(previewCase==='loading')return new Promise(()=>{});return {height:100,params:{},policy:previewRegistered?{policy:{recovery_key_id:'2'},active_signing_key:{algorithm:'ALGORITHM_ML_DSA_65',public_key:previewPublic}}:null};} async query(){return {key:{public_key:previewPublic}};}} export function assertPlanState(){throw Error('Synthetic preview only');}`}));}}],banner:{js:banner}});
await writeFile(dest+'/signing.json',JSON.stringify({v:2,kdf:'PBKDF2-SHA256-600000',owner:'dora150rtrmj2f8vl9tem8qpfw36ylw5jg9j2se0yw0',role:'signing',chain_id:'vota-testnet',network_id:'0XSwgkx4YtjVQ27PGAvvRNVehBUCpPYruAazPamiX0M=',ct:'synthetic-no-key'}));

await writeFile(dest+'/recovery.json',JSON.stringify({...JSON.parse(await readFile(dest+'/signing.json','utf8')),role:'recovery'}));

console.log('Synthetic UI preview only (no credentials or signing): '+dest);
