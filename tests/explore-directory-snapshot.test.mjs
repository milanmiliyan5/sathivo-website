import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {experienceCategories,experienceLabel} from '../js/experience-categories.js';

const read=name=>readFile(new URL('../'+name,import.meta.url),'utf8');

test('Explore contains a public, dated, privacy-safe aggregate summary',async()=>{
 const html=await read('companions.html');
 const match=html.match(/<section class="directory-explainer directory-snapshot"[^>]*>([\s\S]*?)<\/section>/);
 assert.ok(match,'summary is present in initial HTML');
 const section=match[1];
 const total=Number(section.match(/class="directory-snapshot-total">([\d,]+) published profiles/)?.[1].replaceAll(',',''));
 assert.ok(Number.isSafeInteger(total)&&total>0);
 const date=section.match(/<time datetime="(\d{4}-\d{2}-\d{2})">([^<]+)<\/time>/);
 assert.ok(date);
 const dateText=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(date[1]+'T00:00:00Z'));
 assert.equal(date[2],dateText);
 assert.match(section,/not confirmed booking availability/);
 assert.match(section,/more than one activity/);
 assert.doesNotMatch(section,/<script|<img|public_id|@|companion\.html\?id=/i);
 assert.doesNotMatch(match[0],/\bhidden\b|aria-hidden/);
 const sitemap=await read('sitemap.xml');
 assert.ok(sitemap.includes('<loc>https://sathivo.co/companions.html</loc><lastmod>'+date[1]+'</lastmod>'));
 const activityList=section.match(/<ul class="directory-snapshot-activities"[^>]*>([\s\S]*?)<\/ul>/)?.[1];
 assert.ok(activityList);
 const links=[...activityList.matchAll(/<li><a href="companions\.html\?category=([^"]+)"><span>([^<]+)<\/span><strong>(\d+)<\/strong><\/a><\/li>/g)];
 assert.ok(links.length>0&&links.length<=8);
 assert.equal(links.length,(activityList.match(/<li>/g)||[]).length);
 const seen=new Set();
 for(const [,encoded,label,n] of links){
  const category=decodeURIComponent(encoded);
  assert.ok(experienceCategories.includes(category));
  assert.equal(label,experienceLabel(category));
  assert.ok(!seen.has(category));seen.add(category);
  assert.ok(Number(n)>=5&&Number(n)<=total);
 }
 const cityList=section.match(/<ul class="directory-snapshot-cities"[^>]*>([\s\S]*?)<\/ul>/)?.[1];
 const cities=[...cityList.matchAll(/<li>([^<]+) <strong>(\d+)<\/strong><\/li>/g)];
 assert.ok(cities.length>0&&cities.length<=6);
 assert.equal(cities.length,(cityList.match(/<li>/g)||[]).length);
 const allowedCities=['Delhi / New Delhi','Bengaluru','Gurugram','Mumbai','Pune','Hyderabad','Kolkata','Chennai','Bhubaneswar','Ahmedabad','Jaipur','Lucknow'];
 for(const [,city,n] of cities){assert.ok(allowedCities.includes(city));assert.ok(Number(n)>=5&&Number(n)<=total);}
 assert.equal(new Set(cities.map(c=>c[1])).size,cities.length);
 const source=await read('js/companions-page.js');
 assert.match(source,/new URLSearchParams\(location\.search\)\.get\('category'\)/);
 assert.match(source,/p_category:savedView\?null:\(selected\.category\|\|null\)/);
 assert.match(await read('companions.css'),/body\.saved-companions-view \.directory-explainer/);
});
