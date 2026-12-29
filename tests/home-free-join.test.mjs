import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('homepage has one easily reversible fee-free growth banner below hero',async()=>{
 const html=await read('index.html');
 const css=await read('home-free-join.css');
 assert.equal((html.match(/id="free-join-promo"/g)||[]).length,1);
 assert.ok(html.indexOf('id="free-join-promo"')>html.indexOf('class="hero container"'));
 assert.ok(html.indexOf('id="free-join-promo"')<html.indexOf('id="how-it-works"'));
 assert.match(html,/home-free-join\.css\?v=20261124-1/);
 assert.match(html,/class="free-join-promo-cta" href="profile.html"/);
 assert.match(html,/Companions can offer their time for free or set an hourly rate/);
 assert.doesNotMatch(html,/Their service is not free|Choose a time and send an hourly offer/i);
 assert.match(html,/any payment is agreed directly between users/);
 assert.match(css,/:has\(#free-join-promo\) \.hero-fee-banner\{display:none\}/);
 assert.match(css,/@media\(max-width:640px\)/);
 assert.match(css,/:focus-visible/);
});

test('home explains who pays for time, what is separate and when to enter an offer',async()=>{
 const html=await read('index.html');
 const flow=html.split('id="how-it-works"')[1].split('</section>')[0];
 const faq=html.split('id="faq"')[1].split('</section>')[0];
 assert.match(flow,/Add an hourly offer for paid bookings only/);
 assert.match(faq,/Free profiles have no companionship fee/);
 assert.match(faq,/hourly offer becomes the agreed rate when accepted/);
 assert.match(faq,/Agree separately on expenses such as food, travel and tickets/);
});
