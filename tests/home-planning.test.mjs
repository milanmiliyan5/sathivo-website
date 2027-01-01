import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {experienceCategories,experienceLabel} from '../js/experience-categories.js';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const home=read('index.html');
const visible=home.slice(home.indexOf('<section class="container home-planning"'),home.indexOf('<details class="premium-more'));
const directory=read('companions.html').split('class="directory-explainer directory-snapshot"')[1].split('</section>')[0];
const rates=read('meetup-planner.html').split('id="listed-rates"')[1].split('</section>')[0];

test('home planning links and dated figures agree with Explore and the planner',()=>{
  for(const page of ['booking-guide','companion-profile-guide','first-meeting-checklist','guides']){
    assert.ok(visible.includes('href="'+page+'.html"'),page);
  }
  for(const html of [visible,read('guides.html'),read('booking-guide.html')]){
    assert.ok(html.includes('href="meetup-planner.html#listed-rates"'));
  }
  assert.doesNotMatch(visible+rates,/public_id|companion\.html\?id=|<script|<img/i);
  const stamp=directory.match(/<time datetime="[^"]+">[^<]+<\/time>/)[0];
  const total=directory.match(/(\d+) published profiles/)[1];
  for(const html of [visible,rates]){
    assert.ok(html.includes(stamp)&&html.includes(total+' published profiles'));
  }
  const [,free,paid]=visible.match(/(\d+) Free · (\d+) paid/);
  assert.equal(Number(free)+Number(paid),Number(total));
  assert.ok(rates.includes(free+' offered their time for Free and '+paid+' listed'));
  const cities=html=>[...html.matchAll(/<li>([^<]+?)\s*<strong>(\d+)<\/strong><\/li>/g)].map(m=>m.slice(1));
  assert.deepEqual(cities(visible),cities(directory));
  const rows=[...rates.matchAll(/<th scope="row">([^<]+)<small>(\d+) Free · (\d+) paid<\/small><\/th>\s*<td>₹(\d+)–(\d+)<\/td><td><span data-category="[^"]+" data-rate="(\d+)">₹(\d+)/g)];
  assert.equal(rows.length,Number(visible.match(/Compare rates for (\d+) activities/)[1]));
  const names=experienceCategories.map(experienceLabel);
  const counts=new Map();
  for(const [,raw,f,p,low,high,rate,display] of rows){
    const name=raw.replaceAll('&amp;','&');
    assert.ok(names.includes(name)&&!counts.has(name));
    assert.ok(+f>=5&&+f<=+free&&+p>=10&&+p<=+paid);
    assert.ok(+low>0&&+low<=+rate&&+rate<=+high);
    assert.equal(rate,display);
    counts.set(name,[f,p,rate]);
  }
  const highlights=[...visible.matchAll(/category=([^"]+)">[^<]+<\/a><\/th><td>(\d+)<\/td><td>(\d+)<\/td><td>₹(\d+)/g)];
  assert.equal(highlights.length,4);
  for(const [,key,...values] of highlights)assert.deepEqual(counts.get(experienceLabel(decodeURIComponent(key))),values);
  for(const [,name,n] of directory.matchAll(/<span>([^<]+)<\/span><strong>(\d+)/g)){
    const [f,p]=counts.get(name);
    assert.equal(+f + +p,+n);
  }
});

const chrome=['/usr/bin/google-chrome','/opt/google/chrome/chrome'].find(path=>existsSync(path));
test('home planning fits mobile and desktop widths',{skip:!chrome},()=>{
  const folder=mkdtempSync(join(tmpdir(),'home-planning-'));
  try {
    const css=['styles','responsive','home-2d','site-2d','guides','home-clean','home-premium','home-planning'].map(name=>read(name+'.css')).join('\n');
    const frame=`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
      <style>${css}</style><body class="home-2d sathivo-2d home-clean home-premium static-mobile-nav"><main id="main">${visible}</main>
      <script>
        const nodes=document.querySelectorAll('.home-planning,.planning-links a,.planning-columns>div,.planning-columns table');
        const fits=el=>el.clientWidth>0 && el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=innerWidth+1;
        parent.document.body.setAttribute('data-w'+innerWidth,nodes.length===8&&Array.from(nodes).every(fits)?'ok':'overflow');
      </script>`;
    const src=frame.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
    const page=join(folder,'check.html');
    const widths=[320,390,900,1280];
    writeFileSync(page,'<!doctype html><body>'+widths.map(w=>'<iframe width="'+w+'" height="1600" srcdoc="'+src+'"></iframe>').join(''));
    const output=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking',
      '--user-data-dir='+join(folder,'chrome'),'--dump-dom',pathToFileURL(page).href],
      {encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe']});
    for(const width of widths)assert.ok(output.includes('data-w'+width+'="ok"'),output.slice(0,200));
  } finally {rmSync(folder,{force:true,recursive:true,maxRetries:3});}
});

test('the hero preload and picture use the same responsive images with a JPEG fallback',()=>{
  const preload=home.match(/<link rel="preload" as="image" type="image\/webp" imagesrcset="([^"]+)" imagesizes="([^"]+)"/);
  const source=home.match(/<source type="image\/webp" srcset="([^"]+)" sizes="([^"]+)"/);
  assert.deepEqual(source.slice(1),preload.slice(1));
  assert.match(home,/<img class="hero-photo" src="assets\/companionship-india.jpg"[^>]*fetchpriority="high"/);
  const original=readFileSync(new URL('../assets/companionship-india.jpg',import.meta.url));
  for(const candidate of source[1].split(', ')){
    const [path,width]=candidate.split(' ');
    const file=readFileSync(new URL('../'+path,import.meta.url));
    assert.equal(file.toString('ascii',8,16),'WEBPVP8 ');
    assert.equal((file.readUInt16LE(26)&16383)+'w',width);
    assert.ok(file.length<original.length);
  }
});

test('coffee guide points to filtered results and planner categories match discovery',()=>{
  const coffee=read('coffee-companion.html');
  assert.ok(coffee.includes('href="companions.html?category=Coffee"'));
  assert.ok(coffee.includes('meetup-planner.html?example=shortcoffee#cost-title'));
  const choices=[...rates.matchAll(/data-category="([^"]+)"/g)].map(m=>m[1].replaceAll('&amp;','&'));
  assert.deepEqual(choices.sort(),[...experienceCategories].sort());
});

test('Explore reserves the first screen during startup and releases it on errors or empty results',{skip:!chrome},()=>{
  const folder=mkdtempSync(join(tmpdir(),'explore-loading-'));
  try {
    const html=read('companions.html');
    const css=html.split('<style id="explore-loading-layout">')[1].split('</style>')[0];
    const main=html.slice(html.indexOf('<main'),html.indexOf('</main>')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
    const doc=`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
      <style>${css}</style><body class="sathivo-2d explore-premium">${main}</main>
      <script>
      const el=id=>document.getElementById(id);
      const height=()=>el('results').getBoundingClientRect().height;
      const ready=height()>=innerHeight;
      el('retry').hidden=false;
      const error=height()===0;
      el('retry').hidden=true;
      el('empty').hidden=false;
      const empty=height()===0;
      el('empty').hidden=true;
      document.body.classList.add('saved-companions-view');
      if(ready&&error&&empty&&height()===0)document.body.dataset.checked='yes';
      </script>`;
    const page=join(folder,'check.html');
    writeFileSync(page,doc);
    const output=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking',
      '--user-data-dir='+join(folder,'chrome'),'--window-size=390,844','--dump-dom',pathToFileURL(page).href],
      {encoding:'utf8',timeout:25000,maxBuffer:4*1024*1024,stdio:['ignore','pipe','pipe']});
    assert.ok(output.includes('data-checked="yes"'));
  } finally {rmSync(folder,{force:true,recursive:true,maxRetries:3});}
});
