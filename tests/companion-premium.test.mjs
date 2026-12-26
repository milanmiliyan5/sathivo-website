import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const js=read('js/companions-page.js');
test('premium detail separates photo, real about data, rate and booking, without altering booking route',()=>{
 const h=read('companion.html'),css=read('companion-premium.css');
 assert.match(h,/companion-premium static-mobile-nav/);
 assert.match(h,/companion-premium\.css\?v=20261221-about-clean-1/);
 assert.match(css,/body\.companion-premium\.sathivo-2d:not\(\.booking-page-view\)/);
 assert.match(css,/aspect-ratio:5\/4/);
 const photo=js.slice(js.indexOf('function detailPhotoFrame('),js.indexOf('function profileAbout('));
 assert.match(photo,/frame\.append\(portrait\(row,\{priority:true\}\)\)/);
 assert.doesNotMatch(photo,/photo-info|bio|shade/);
 const about=js.slice(js.indexOf('function profileAbout('),js.indexOf('// Compact profile notes:'));
 for(const value of ['row.bio','row.languages','row.interests','row.availability','See More','photo-info-full'])assert.ok(about.includes(value),value);
 assert.match(js,/rateRow\.append\(rateBox,bookingAction\)/);
 assert.match(js,/bookingAction\.replaceWith\(nextAction\)/);
 assert.match(js,/if\(about\)copy\.append\(about\)/);
 assert.match(js,/activities\.append\(el\('h2','Activities'\),tags\(r\)\)/);
 assert.match(js,/replaceChildren\(bookingForm\(r,access\)\)/);
 assert.match(js,/trustDisclosure\.content\.append\(trust,safetyControls\)/);
 assert.match(js,/copy\.insertBefore\(next,rateRow\)/);
 assert.doesNotMatch(read('companions.html'),/companion-premium\.css/);
});
function aboutContext(){
 const el=(tag,textContent='',className='')=>({
  tag,textContent,className,children:[],attrs:{},hidden:false,
  append(...items){this.children.push(...items)},
  setAttribute(k,v){this.attrs[k]=v},
  addEventListener(event,handler){this[event]=handler},
  scrollIntoView(){this.scrolled=true}
 });
 const ctx=vm.createContext({el});
 vm.runInContext(js.slice(js.indexOf('function profileAbout('),js.indexOf('// Compact profile notes:')),ctx);
 return ctx;
}
const find=(node,cls)=>node.className===cls?node:node.children.map(child=>find(child,cls)).find(Boolean);
const all=(node,cls)=>(node.className===cls?[node]:[]).concat(node.children.flatMap(child=>all(child,cls)));
test('about shows only one bio, expands original text, and keeps collapse control after preferences',()=>{
 const ctx=aboutContext();
 assert.equal(ctx.profileAbout({display_name:'A'}),null);
 const bio='A friendly conversation.\n\n'+ 'Coffee and movies. '.repeat(20);
 const row={display_name:'A',bio,languages:['Hindi','English'],interests:'Coffee',availability:'Weekends'};
 const card=ctx.profileAbout(row),text=find(card,'photo-info-full'),toggle=find(card,'photo-info-toggle'),prefs=find(card,'photo-info-preferences');
 assert.equal(all(card,'photo-info-full').length,1);
 assert.ok(text.textContent.endsWith('…'));
 const preview=text.textContent;
 assert.equal(prefs.hidden,true);
 assert.equal(toggle.attrs['aria-expanded'],'false');
 assert.equal(card.children.at(-1),toggle);
 assert.equal(toggle.attrs['aria-controls'],find(card,'photo-info-content').id);
 toggle.click();
 assert.equal(text.textContent,bio.trim());
 assert.equal(prefs.hidden,false);
 assert.equal(toggle.textContent,'See Less ↑');
 assert.equal(toggle.attrs['aria-expanded'],'true');
 for(const item of ['Hindi · English','Coffee','Weekends'])assert.ok(JSON.stringify(card).includes(item),item);
 toggle.click();
 assert.equal(text.textContent,preview);
 assert.equal(prefs.hidden,true);
 assert.equal(toggle.textContent,'See More ↓');
 assert.equal(toggle.attrs['aria-expanded'],'false');
 assert.equal(toggle.scrolled,true);
 assert.equal(row.bio,bio);
});
test('numbered interests become individual chips with emphasis markers removed, preserving plain text and emojis',()=>{
 const ctx=aboutContext();
 const row={display_name:'A',bio:'Hello!',interests:'1. *Coffee Conversations* ☕ 2. **Movies** 🎬 3. *Books & Stories* 📚 4. Music 🎵'};
 const card=ctx.profileAbout(row);
 assert.deepEqual(all(card,'photo-info-chip').map(n=>n.textContent),['Coffee Conversations ☕','Movies 🎬','Books & Stories 📚','Music 🎵']);
 assert.equal(row.interests,'1. *Coffee Conversations* ☕ 2. **Movies** 🎬 3. *Books & Stories* 📚 4. Music 🎵');
 const bullet=ctx.profileAbout({display_name:'B',interests:'- *Walking*\n• Reading'});
 assert.deepEqual(all(bullet,'photo-info-chip').map(n=>n.textContent),['Walking','Reading']);
 const plain=ctx.profileAbout({display_name:'B',interests:'I like to chat, read and cook <script>alert(1)</script>.'});
 assert.equal(find(plain,'photo-info-value').textContent,'I like to chat, read and cook <script>alert(1)</script>.');
 assert.equal(all(plain,'photo-info-chip').length,0);
 const short=ctx.profileAbout({display_name:'B',bio:'Hello',languages:'Hindi'});
 assert.equal(find(short,'photo-info-full').textContent,'Hello');
 assert.equal(find(short,'photo-info-toggle'),undefined);
 assert.equal(find(short,'photo-info-preferences').hidden,false);
});
