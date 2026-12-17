import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {documents} from '../src/legal.js';

function inline(text) {
  return text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    .replaceAll('\\$', '$').replaceAll('\\*','&#42;')
    .replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>').replace(/\*([^*]+)\*/g,'<em>$1</em>')
    .replace(/`([^`]+)`/g,'<code>$1</code>')
    .replaceAll('[Dora PQC Signer Terms of Use](./dora-pqc-signer-terms-of-use-latest.md)','<a href="terms.html">Dora PQC Signer Terms of Use</a>');
}

// Only the headings, lists, table and inline notation used in the reviewed drafts.
function render(block) {
  const heading = block.match(/^(#{1,3}) (.*)$/);
  if (heading) {
    const n = heading[1].length;
    return `<h${n}>${inline(heading[2])}</h${n}>`;
  }
  if (block === '---') return '<hr>';
  if (block.startsWith('| ')) {
    const rows = block.split('\n').filter(line => !line.startsWith('| :---'));
    return '<table>'+rows.map((row,i)=>{
      const tag = i ? 'td' : 'th';
      return '<tr>'+row.slice(1,-1).split('|').map(cell=>`<${tag}>${inline(cell.trim())}</${tag}>`).join('')+'</tr>';
    }).join('')+'</table>';
  }
  if (block.startsWith('- ')) return '<ul>'+block.split(/\n- /).map(item=>'<li>'+inline(item.replace(/^- /,''))+'</li>').join('')+'</ul>';
  return '<p>'+inline(block).replaceAll('\n','<br>')+'</p>';
}
export async function buildLegalPages(outdir) {
  await writeFile(outdir+'/legal.css',`
    :root{color-scheme:dark;background:#111116;color:#efeff4;font:16px/1.7 system-ui,sans-serif}
    main{max-width:760px;margin:auto;padding:24px 12px 64px;overflow-wrap:anywhere}
    h1,h2,h3{line-height:1.3;letter-spacing:-.025em}h1{font-size:clamp(26px,5vw,36px)}
    p,li,td{color:#c8c8d1}strong,th{color:#f5f5f7}a,nav{color:#ffb363}
    table{border-collapse:collapse}th,td{border:1px solid #44444f;text-align:left;padding:10px}
    hr{border:0;border-top:1px solid #33333e;margin:32px 0}
    @media print{:root{background:white}*{color:black!important}}
  `);
  for (const [key,slug] of [['terms','terms-of-use'],['privacy','privacy-policy']]) {
    const md=(await readFile('legal/dora-pqc-signer-'+slug+'-latest.md','utf8')).replaceAll('\r\n','\n');
    if(createHash('sha256').update(md).digest('hex')!==documents[key].hash)
      throw Error('Review and update the legal revision for '+key+' before building');
    const title=inline(md.split('\n')[0].slice(2));
    await writeFile(outdir+'/'+key+'.html',`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<link rel="stylesheet" href="legal.css"></head><body><main>
<nav><a href="terms.html">Terms of Use</a> &nbsp; / &nbsp; <a href="privacy.html">Privacy Policy</a></nav>
${md.trim().split(/\n\s*\n/).map(render).join('\n')}
</main></body></html>`);
  }
}
