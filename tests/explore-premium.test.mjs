import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('Explore 2.0 is compact and light with all existing filters and routes preserved',async()=>{
 const html=await read('companions.html'),css=await read('explore-premium.css'),account=await read('account.html');
 assert.match(html,/explore-premium\.css\?v=20261218-public-preview-2/);
 assert.match(html,/id="explore-title" class="explore-sr-only"/);
 assert.match(html,/class="notification-shortcut" href="notifications.html"/);
 assert.match(html,/id="explore-quick-categories"[^>]*hidden/);
 assert.deepEqual([...html.matchAll(/data-category="([^"]*)"/g)].map(m=>m[1]),['','Coffee','Movies','Shopping']);
 for(const id of ['state','district','city','category','mode','gender-filter','sort','saved-only','results','retry','status'])assert.ok(html.includes('id="'+id+'"'),id);
 assert.match(css,/:has\(\.mobile-bottom-nav\) \.site-header \.compact-header>\.mobile-header-menu\{display:none!important\}/);
 assert.match(account,/href="bookings.html"/);
 assert.match(css,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)!important/);
 assert.match(css,/color-scheme:light;background:#fcf9f4/);
 assert.doesNotMatch(css,/prefers-color-scheme:dark/);
});
test('card links, genuine metadata, filters and pagination share the existing data path',async()=>{
 const js=await read('js/companions-page.js'),card=js.slice(js.indexOf('function card(row)'),js.indexOf('function savedCard(row)'));
 assert.match(card,/link\.href=exploreProfileUrl\(row\.public_id\)/);
 assert.match(card,/namedHeading\('h2',row\)/);
 assert.match(card,/favoriteButton\(row\)/);
 assert.match(card,/experienceAndRating\(row\)/);
 assert.match(card,/cardRate\(row\.hourly_rate\)/);
 assert.doesNotMatch(card,/row\.bio|shareProfile|trustChips/);
 assert.match(js,/setupExploreCategories\(\)/);
 assert.match(js,/syncExploreCategories\(\)/);
 assert.match(js,/page=0;void list\(\)/);
 assert.match(js,/rows\.map\(savedView\?savedCard:card\)/);
 assert.match(js,/if\(!savedView&&rows.length\)void enrichDirectoryCards/);
});

test('quick categories use native selection and reset the current page without extra requests',async()=>{
 const vm=await import('node:vm');
 const source=await read('js/companions-page.js');
 const buttons=['','Coffee','Movies','Shopping'].map(value=>({dataset:{category:value},pressed:null,setAttribute(name,v){if(name==='aria-pressed')this.pressed=v;},addEventListener(name,fn){if(name==='click')this.click=fn;}}));
 const group={hidden:true,querySelectorAll(){return buttons;}};
 const category={value:'Movies',options:buttons.map(b=>({value:b.dataset.category}))};
 const disclosure={open:true};let calls=0;
 const nodes={'explore-quick-categories':group,category,'directory-filters':disclosure};
 const ctx=vm.createContext({$:id=>nodes[id],savedView:false,appliedFilters:{category:'Movies'},page:3,restoreDirectoryControls(filters){category.value=filters.category;},applyDirectoryFilters(){ctx.appliedFilters={category:category.value};ctx.page=0;calls++;ctx.syncExploreCategories();}});
 vm.runInContext(source.slice(source.indexOf('function syncExploreCategories('),source.indexOf('// State/district options are bundled locally')),ctx);
 ctx.setupExploreCategories();
 assert.equal(group.hidden,false);assert.equal(buttons[2].pressed,'true');
 buttons[1].click();assert.equal(category.value,'Coffee');assert.equal(ctx.page,0);assert.equal(calls,1);assert.equal(disclosure.open,false);assert.equal(buttons[1].pressed,'true');
 category.value='';ctx.syncExploreCategories();assert.equal(buttons[1].pressed,'true');assert.equal(calls,1);
 ctx.savedView=true;group.hidden=true;ctx.setupExploreCategories();assert.equal(group.hidden,true);
});

