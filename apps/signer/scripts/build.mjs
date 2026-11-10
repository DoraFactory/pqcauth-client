import {build} from 'esbuild';
import {rm,mkdir,copyFile,cp} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));process.chdir(root);
await rm('dist',{recursive:true,force:true});await mkdir('dist',{recursive:true});
for(const f of ['manifest.json','approve.html','manager.html','style.css'])await copyFile(f,'dist/'+f);
await cp('../playground/assets','dist/assets',{recursive:true});
await build({entryPoints:{worker:'src/worker.js',approve:'src/approve.js',manager:'src/manager.js'},outdir:'dist',bundle:true,format:'esm',target:'chrome120',legalComments:'eof'});
console.log('Signer built: '+root+'dist');
