import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';

const chrome=['/usr/bin/google-chrome','/opt/google/chrome/chrome'].find(path=>existsSync(path));

test('bio correction dialogs fit a 320px mobile viewport and support dismissal',{skip:!chrome},()=>{
  const folder=mkdtempSync(join(tmpdir(),'bio-notice-'));
  try {
    const code=readFileSync(new URL('../js/bio-correction.js',import.meta.url),'utf8');
    // Use the actual renderer without any account, SDK, network or delivery side effects.
    const renderer=code.slice(code.indexOf('export function bioNoticeCopy'),code.indexOf('export async function watchBioNotices'));
    const doc=join(folder,'test.html');
    const fixture=`<!doctype html><meta charset="utf-8"><style>body{font:16px Arial,sans-serif}</style><body>
      <script>window.onerror=(message)=>parent.document.body.dataset.error=message;</script>
      <script type="module">
      ${renderer}
      for (const kind of ['immediate','privacy','content']) {
        const dialog=makeDialog(bioNoticeCopy({id:'sample',kind}));
        dialog.showModal();
        const rect=dialog.getBoundingClientRect();
        if(innerWidth!==320 || rect.width<240 || rect.width>300 || rect.height>600 || dialog.scrollWidth>dialog.clientWidth) throw Error([kind,innerWidth,rect.width,rect.height,dialog.scrollWidth,dialog.clientWidth].join(' '));
        const buttons=dialog.querySelectorAll('button');
        if(buttons[1].getBoundingClientRect().height<44) throw Error('Tap target');
        buttons[0].click();
        if(dialog.open) throw Error('Dismiss failed');
        dialog.remove();
      }
      parent.document.body.dataset.result='passed';
      </script>`;
    // Desktop Chrome may enforce a minimum outer window width. Size the document itself.
    const src=fixture.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
    writeFileSync(doc,'<!doctype html><body><iframe width="320" height="640" srcdoc="'+src+'"></iframe></body>');
    const output=execFileSync(chrome,['--headless','--disable-background-networking','--no-first-run',
      '--user-data-dir='+join(folder,'profile'),'--window-size=800,900','--dump-dom',pathToFileURL(doc).href],
      {encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']});
    assert.ok(output.includes('<body data-result="passed">'),'Mobile dialog smoke test failed '+output.slice(0,140));
  } finally { rmSync(folder,{force:true,recursive:true,maxRetries:3}); }
});
