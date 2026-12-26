import test from 'node:test';import assert from 'node:assert/strict';
import {createAdminSectionLoader,sectionDataset} from '../js/admin-section-loader.js';
import {readFile} from 'node:fs/promises';
test('only requested section loads, concurrent requests coalesce and successful snapshots are reused',async()=>{
 let calls=0,other=0,finish;
 const loader=createAdminSectionLoader({users:()=>{calls++;return new Promise(r=>finish=r)},bookings:()=>{other++}});
 const one=loader.request('users'),two=loader.request('users');assert.equal(one,two);await Promise.resolve();assert.equal(calls,1);assert.equal(other,0);finish(true);assert.equal(await one,true);
 assert.equal(await loader.request('users'),true);assert.equal(calls,1);
 const forced=loader.request('users',{force:true});await Promise.resolve();assert.equal(calls,2);finish(true);await forced;assert.equal(other,0);
});
test('failed snapshots retry, unsupported dataset never loads; related sections share a dataset',async()=>{
 let count=0;const events=[];const loader=createAdminSectionLoader({supports:()=>++count===2},(k,s)=>events.push(s));
 assert.equal(sectionDataset['support-section'],sectionDataset['feedback-section']);
 assert.equal(await loader.request('supports'),false);assert.equal(loader.ready('supports'),false);assert.equal(await loader.request('supports'),true);assert.equal(await loader.request('supports'),true);assert.equal(count,2);assert.equal(await loader.request('unknown'),false);assert.deepEqual(events,['loading','error','loading','ready']);
});
test('initial dashboard only queries summaries; section visibility and authorization are enforced',async()=>{
 const page=await readFile(new URL('../js/admin-page.js',import.meta.url),'utf8');
 const initial=page.split('async function refreshOverview(){')[1].split('async function refreshAll(){')[0];
 assert.match(initial,/loadStats\(\)/);assert.doesNotMatch(initial,/loadUsers|loadBookings|loadListings|loadReports|loadSupports|refreshAll\(/);
 assert.match(page,/if\(!authorized\|\|!allowedSections.has\(section\)\)return/);
 assert.match(page,/panel.hidden=panel.id!==section/);
 assert.match(page,/sectionLoader.request\(key/);
});
