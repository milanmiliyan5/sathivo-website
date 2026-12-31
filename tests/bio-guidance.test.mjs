import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {bioGap,needsBioPrompt,bioHint,renderBioHelp} from '../js/bio-guidance.js';
import {listingBioReview} from '../js/listing-bio-review.js';
import {photoReviewKind} from '../js/photo-review.js';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('optional bio reminders cover only empty companion bios',()=>{
  for(const profile_kind of ['companion','both']){
    for(const bio of [null,'   ','']){
      assert.ok(needsBioPrompt({profile_kind,bio}));
    }
    for(const bio of ['X','Hi','ଖ','😊','123','Friendly','A'.repeat(49)]){
      assert.equal(needsBioPrompt({profile_kind,bio}),false);
      assert.equal(bioHint({bio}),'');
      assert.equal(listingBioReview({bio}).gap,'');
    }
  }
  for(const profile_kind of ['customer','',undefined])assert.equal(needsBioPrompt({profile_kind,bio:''}),false);
  assert.equal(bioGap('Hi'+' '.repeat(80)+'there'),'');
  assert.equal(needsBioPrompt(null),false);
});

test('prompts use selected activities, respect online mode and leave the draft unchanged',()=>{
  const draft=Object.freeze({bio:'',categories:['Coffee','Online chat'],meeting_mode:'both'});
  assert.match(bioHint(draft),/café/);
  assert.match(bioHint({...draft,meeting_mode:'online'}),/chat/);
  assert.match(bioHint({...draft,bio:'Contact @example'}),/contact details/);
  assert.equal(bioHint({bio:'I enjoy sharing my favourite films and books over coffee in a public café.'}),'');
  const nodes={'bio-count':{},'bio-hint':{}};
  const run=vm.runInNewContext('('+renderBioHelp.toString()+')',{bioHint,bioLength:s=>Array.from(s.trim()).length,document:{getElementById:id=>nodes[id]}});
  run(draft,false);
  assert.equal(nodes['bio-count'].textContent,'0 / 600');
  assert.match(nodes['bio-hint'].textContent,/café/);
  run({...draft,bio:'😊'},false);
  assert.equal(nodes['bio-count'].textContent,'1 / 600');
  assert.equal(nodes['bio-hint'].hidden,true);
  run(draft,true);
  assert.equal(nodes['bio-hint'].hidden,true);
});

test('one reminder per account per week, excluding stale sessions, corrections and busy dialogs',()=>{
  const stored=new Map();
  let now=10**12,other=false,task;
  const dialog={open:false,showModal(){this.open=true;},close(){this.open=false;}};
  const ctx=vm.createContext({
    document:{getElementById:()=>dialog,querySelector:()=>other,querySelectorAll:()=>[]},
    Date:{now:()=>now},localStorage:{getItem:k=>stored.get(k),setItem:(k,v)=>stored.set(k,v)},
    needsBioPrompt,classifyBio:v=>listingBioReview({bio:v}).severity,
    setTimeout:fn=>{task=fn;},clearTimeout:()=>{task=null;}
  });
  const code=read('js/bio-reminder.js').replace(/^import .+$/gm,'').replaceAll('export function','function');
  vm.runInContext(code,ctx);
  const show=(id,current=true,bio='')=>{
    ctx.scheduleBioReminder(id,{profile_kind:'both',bio},()=>current);
    task?.();
    return dialog.open;
  };
  assert.equal(show('a',true,'x'),false);
  assert.equal(show('a',false),false);
  other=true;assert.equal(show('a'),false);other=false;
  assert.equal(show('a',true,'paid dating'),false);
  assert.equal(stored.size,0);
  assert.equal(show('a'),true);
  ctx.cancelBioReminder();assert.equal(dialog.open,false);
  assert.equal(show('a'),false);
  assert.equal(show('b'),true);
  now+=7*86400000;
  assert.equal(show('a'),true);
  assert.ok([...stored.values()].every(x=>/^\d+$/.test(x)));
  ctx.localStorage.getItem=()=>{throw Error('disabled');};
  assert.equal(show('c'),false);
  assert.match(read('account.html'),/href="profile.html#bio">Edit bio/);
});

test('admin distinguishes optional quality tips, contact signals and higher-priority restrictions',()=>{
  const js=read('js/admin-page.js');
  const filter=vm.runInNewContext('('+js.slice(js.indexOf('function listingMatchesModerationFilter'),js.indexOf('function renderModerationOverview'))+')',{listingBioReview,photoReviewKind});
  const row={published:true,moderation_status:'active',bio:''};
  assert.ok(filter(row,'public-bio-gap'));
  assert.ok(!filter(row,'public-bio-review'));
  row.bio='A';
  assert.ok(!filter(row,'public-bio-gap'));
  row.bio='I am a loyal boyfriend';
  assert.ok(filter(row,'public-bio-review'));
  row.bio='For mental and physical needs';
  assert.ok(filter(row,'public-bio-review'));
  row.bio='No romantic or physical services. I enjoy walks and coffee.';
  assert.ok(filter(row,'public-no-bio-flag'));
  row.bio='Message me on @sample';
  assert.ok(filter(row,'public-bio-contact'));
  assert.ok(filter(row,'public-bio-review'));
  assert.ok(!filter({...row,published:false},'public-bio-contact'));
  assert.ok(!filter({...row,moderation_status:'suspended'},'public-bio-review'));
  row.bio='paid dating';
  assert.ok(filter(row,'public-bio-correction'));
  assert.ok(!filter(row,'public-bio-review'));
  assert.equal(row.moderation_status,'active');
});
