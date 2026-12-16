import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('free rates are distinct from missing and invalid rates',async()=>{const s=await read('js/companions-page.js');const code=s.slice(s.indexOf('function validListingRate('),s.indexOf('function cardRate('));const context=vm.createContext({});vm.runInContext(code,context);assert.equal(context.rateText(0),'Free');assert.equal(context.rateText(null),'Rate not set');for(const v of [null,undefined,'',' ',-1,0.5,100001])assert.equal(context.validListingRate(v),false);assert.equal(context.validListingRate(100),true);});
test('free booking sends explicit zero and does not offer an editable rate',async()=>{const s=await read('js/companions-page.js');assert.match(s,/const offerRate=free\?0:Number\(offer.value\)/);assert.match(s,/if\(!free\)grid.append\(field\('Hourly offer/);const sql=await read('backend/free-companionship-staged.sql');assert.match(sql,/listed_hourly_rate = 0 AND offered_hourly_rate = 0/);assert.match(sql,/companion_row.hourly_rate = 0 and offer_rate <> 0/);});
