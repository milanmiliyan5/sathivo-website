import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
test('home hero fees remain clear and separate Android release is marked coming soon',async()=>{
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const css=await readFile(new URL('../hero-fee-banner.css',import.meta.url),'utf8');
 const visible=html.split('<main id="main">')[1].split('<details class="premium-more container" id="home-more">')[0];
 assert.match(visible,/No platform fees right now\. Profiles show Free or an hourly rate\./);
 assert.match(visible,/Strictly platonic · 18\+ · Free to join/);
 assert.match(html,/id="android-coming-soon"/);
 assert.match(html,/Sathivo for Android/);
 assert.match(html,/Not yet available on Google Play/);
 assert.doesNotMatch(html,/href="[^"]*(?:play\\.google\\.com|\\.apk)"/i);
 for(const message of ['No Sathivo platform fees currently','Companions can offer their time for free or set an hourly rate','any payment is agreed directly between users'])assert.ok(html.includes(message));
 assert.ok(html.includes('hero-fee-banner.css?v=20261119-1'));
 assert.ok(css.includes('prefers-reduced-motion'));
});
