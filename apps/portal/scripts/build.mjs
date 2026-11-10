import {build} from 'esbuild';import {rm,mkdir,copyFile,cp} from 'node:fs/promises';import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));await rm('dist',{recursive:true,force:true});await mkdir('dist',{recursive:true});
await copyFile('index.html','dist/index.html');await copyFile('../signer/style.css','dist/style.css');await cp('../playground/assets','dist/assets',{recursive:true});
await build({entryPoints:['src/app.js'],outdir:'dist',bundle:true,format:'esm',target:'chrome120',legalComments:'eof'});
console.log('Key-free signer portal built');
