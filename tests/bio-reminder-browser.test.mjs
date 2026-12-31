import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
const chrome=['/usr/bin/google-chrome','/opt/google/chrome/chrome'].find(existsSync);
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('Account bio reminder fits small screens and the later button closes it',{skip:!chrome},()=>{
  const folder=mkdtempSync(join(tmpdir(),'bio-tip-'));
  try{
    const dialog=read('account.html').match(/<dialog id="bio-reminder"[\s\S]*?<\/dialog>/)[0];
    const doc=join(folder,'test.html');
    const fixture=`<!doctype html><meta charset="utf-8"><style>body{font:16px Arial,sans-serif}
    ${read('bio-guidance.css')}</style><body>${dialog}
    <script>
      const d=document.querySelector('dialog');
      d.showModal();
      const fits=innerWidth===320&&d.clientWidth>=240&&d.scrollWidth<=d.clientWidth&&d.scrollHeight<=d.clientHeight&&
        [...d.querySelectorAll('a,button')].every(el=>el.getBoundingClientRect().height>=44);
      d.querySelector('button').click();
      if(fits&&!d.open)parent.document.body.dataset.result='passed';
    </script>`;
    const src=fixture.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
    writeFileSync(doc,'<!doctype html><body><iframe width="320" height="640" srcdoc="'+src+'"></iframe></body>');
    const output=execFileSync(chrome,['--headless','--disable-background-networking','--no-first-run',
      '--user-data-dir='+join(folder,'profile'),'--window-size=800,900','--dump-dom',pathToFileURL(doc).href],
      {encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']});
    assert.ok(output.includes('<body data-result="passed">'));
  }finally{rmSync(folder,{force:true,recursive:true,maxRetries:3});}
});
