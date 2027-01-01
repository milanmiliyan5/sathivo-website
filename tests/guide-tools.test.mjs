import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {checkDraft} from '../js/bio-draft-check.js';

const read = file => readFileSync(new URL('../'+file,import.meta.url),'utf8');
const planner = read('meetup-planner.html');

test('the private guide checks length, common contact details and the same restricted wording as the editor',()=>{
  assert.deepEqual(checkDraft('I enjoy Odia books and meeting for coffee in busy cafés.'),[]);
  assert.deepEqual(checkDraft('  hi  '),[]);
  assert.match(checkDraft('  ').join(' '),/Add a bio/);
  for(const phrase of ['a@example.org','９８７６５４３２１０','000 000 0000','@myhandle','t.me/example']){
    assert.match(checkDraft('I enjoy photography. Reach me at '+phrase).join(' '),/Remove phone/);
  }
  assert.match(checkDraft('Please contact me for S.E.X').join(' '),/platonic/);
  assert.doesNotMatch(read('js/bio-draft-check.js'),/fetch\(|sendBeacon|localStorage|sessionStorage|innerHTML|console\.|\.rpc\(/);
});

test('the guide hub links to three usable tools and the examples match booking choices',()=>{
  const hub=read('guides.html');
  for (const link of ['meetup-planner.html','companion-profile-guide.html#bio-check','booking-status-help.html#choose']){
    assert.ok(hub.includes('href="'+link+'"'));
  }
  const options = [...planner.matchAll(/<option value="(\d+)"/g)].map(m=>Number(m[1]));
  assert.deepEqual(options,[30,60,90,120,180]);
  for(const name of ['coffee','movie','online']){
    assert.ok(read(name+'-companion.html').includes('meetup-planner.html?example='+name+'#cost-title'));
  }
});

const chrome=['/usr/bin/google-chrome','/opt/google/chrome/chrome'].find(path=>existsSync(path));
test('mobile guide tools recalculate, reject invalid input and clear a local draft',{skip:!chrome},()=>{
  const folder=mkdtempSync(join(tmpdir(),'guide-tools-'));
  try {
    // Isolate the actual guide markup and scripts from all external account services.
    const card=planner.slice(planner.indexOf('<section aria-labelledby="cost-title">'),planner.indexOf('</main>'));
    const logic=planner.split('<script>').at(-1).split('</script>')[0];
    const profile=read('companion-profile-guide.html');
    const checker=profile.slice(profile.indexOf('<section id="bio-check"'),profile.indexOf('<section id="location"'));
    const script=read('js/bio-length.js')+'\n'+read('js/bio-moderation.js')+'\n'+read('js/bio-draft-check.js').replace(/^import .*$/gm,'');
    const css=['styles.css','guides.css'].map(read).join('\n')+[planner,profile].map(page=>page.split('<style>')[1].split('</style>')[0]).join('\n');
    const frame=`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><style>${css}</style>
      <body><main class="container guide-wrap"><div class="guide-body">${card}${checker}</div></main>
      <script>window.onerror=message=>parent.document.body.dataset.error=message;</script>
      <script>${logic}</script>
      <script type="module">${script}
      const $=id=>document.getElementById(id);
      function verify(ok,name){if(!ok)throw Error(name)}
      verify($('grand-total').textContent==='₹600','default');
      $('free-plan').click();
      verify($('rate').disabled && $('grand-total').textContent==='₹300','free with extras');
      verify($('duration-options').children.length===5 && [...$('duration-options').children].every(li=>li.textContent.includes('₹300')),'free alternatives');
      document.querySelector('[value="paid"]').click();
      const set=(id,value)=>{$(id).value=value;$(id).dispatchEvent(new Event('input'))};
      set('duration',90);set('rate',250);
      verify($('grand-total').textContent==='₹675','paid 90 minutes');
      set('rate',0);
      verify($('grand-total').textContent==='Check amounts','zero on paid');
      set('rate',250);set('budget',675);
      verify($('duration-options').children[2].textContent.includes('exactly on budget'),'budget');
      $('free-plan').click();
      set('extras',180);set('travel',70);
      const median=document.querySelector('#listed-rates [data-rate]');
      median.querySelector('button').click();
      verify(!$('rate').disabled && $('rate').value===median.dataset.rate,'use median from Free');
      verify($('duration').value==='90' && $('budget').value==='675' && $('extras').value==='180' && $('travel').value==='70','keep budget and expenses');
      verify($('grand-total').textContent==='₹'+(Math.round(Number(median.dataset.rate)*1.5)+250).toLocaleString('en-IN'),'recalculate with median');
      verify(!$('example-label').hidden && document.activeElement===$('rate'),'rate source and focus');
      verify($('plan-activity').value==='Coffee'&&$('plan-activity').options.length===22,'median binds activity');
      verify($('plan-explore').href.endsWith('companions.html?category=Coffee'),'matching profiles');
      $('make-note').click();
      const original=$('note-text').value;
      verify(original.includes('90 minutes')&&original.includes($('grand-total').textContent)&&!original.includes('675'),'plan math and budget privacy');
      set('note-text','My draft');
      $('free-plan').click();
      verify($('copy-note').disabled && $('note-text').value==='My draft','preserve edits and block stale copies');
      $('make-note').click();
      verify($('note-text').value.includes('Free')&&$('note-text').value.includes('₹250')&&!$('note-text').value.includes('/hr'),'free costs');
      $('clear-note').click();
      verify(!$('note-text').value && $('note-editor').hidden,'remove note');
      document.querySelector('[value="paid"]').click();
      set('rate',0);
      verify($('make-note').disabled,'invalid offer');
      set('rate',300);
      verify($('example-label').hidden,'clear stale median label');
      document.querySelector('#listed-rates summary').click();
      verify(document.querySelector('#listed-rates details').open,'show other rates');
      set('bio-draft','I love coffee runs😊');
      document.querySelector('[data-check]').click();
      verify(document.querySelector('[data-count]').textContent==='19 / 600','emoji count');
      verify($('draft-panel').innerText.includes('No common issues found'),'short emoji bio');
      set('bio-draft','I like talking about books. Test@example.org');
      document.querySelector('[data-check]').click();
      verify($('draft-panel').innerText.includes('Remove phone'),'draft feedback');
      document.querySelector('[data-clear]').click();
      verify(!$('bio-draft').value && !$('draft-panel').innerText.includes('Remove phone'),'clear draft');
      for(const el of document.querySelectorAll('.plan-card,#draft-panel,#listed-rates,#listed-rates table')){
        verify(el.scrollWidth <= el.clientWidth+1 && el.getBoundingClientRect().right<=innerWidth+1,'overflow '+el.className+' '+el.scrollWidth+'/'+el.clientWidth);
      }
      parent.document.body.dataset.result='passed';
      </script>`;
    const page=join(folder,'check.html');
    const src=frame.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
    writeFileSync(page,'<!doctype html><body><iframe width="320" height="640" srcdoc="'+src+'"></iframe></body>');
    const output=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking',
      '--user-data-dir='+join(folder,'chrome'),'--dump-dom',pathToFileURL(page).href],
      {encoding:'utf8',timeout:20000,maxBuffer:4*1024*1024,stdio:['ignore','pipe','pipe']});
    assert.ok(output.includes('<body data-result="passed">'),output.slice(0,155));
  } finally { rmSync(folder,{force:true,recursive:true,maxRetries:3}); }
});
