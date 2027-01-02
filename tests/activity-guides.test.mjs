import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cinemaTiming} from '../js/movie-runtime.js';

const read = path => readFileSync(new URL('../'+path, import.meta.url), 'utf8');

test('cinema timing uses available durations and warns when no booking fits', () => {
  assert.match(cinemaTiming(125,50), /175 minutes total.*3-hour.*5 minutes to spare/);
  assert.match(cinemaTiming(120,0), /2-hour.*no time to spare/);
  assert.match(cinemaTiming(80,9), /90-minute.*1 minute to spare/);
  assert.match(cinemaTiming(25,6), /1-hour/);
  assert.match(cinemaTiming(20,10), /30-minute/);
  assert.match(cinemaTiming(131,50), /exceeds the longest booking/);
  for (const pair of [[NaN,5],[125,NaN],[0,2],[10,-1],[10.5,0],[5,1441]]) {
    assert.match(cinemaTiming(...pair), /whole minutes/);
  }
});

test('guide examples match the planner and retain activity-specific Explore links', () => {
  const planner = read('meetup-planner.html');
  for (const [guide,category,key,minutes,cost,split] of [
    ['movie','Movies','movie',180,180,'each'],
    ['movie','Movies','movietwo',180,360,'both'],
    ['online','Online chat','online',30,0,'none'],
    ['online','Online chat','onlinehour',60,0,'none']
  ]) {
    const page = read(guide+'-companion.html');
    assert.ok(page.includes('href="companions.html?category='+encodeURIComponent(category)+'"'));
    const row = page.split('href="meetup-planner.html?example='+key+'#cost-title"')[1]?.split('</a>')[0];
    assert.ok(row?.includes('<span>₹'+cost+'</span><strong>₹'+(cost+200*minutes/60)+'</strong>'),key);
    const preset = planner.split('\n').find(line=>line.trimStart().startsWith(key+':['));
    assert.ok(preset?.includes(",200,"+minutes+","+cost+",0,'"+category+"'"+(split==='each'?'':",'"+split+"'")+"]"),key);
  }
});

test('online guidance distinguishes the booking length from the per-call timer', () => {
  const limit = Number(read('js/chat-video-call.js').match(/CALL_SECONDS\s*=\s*(\d+)/)[1]);
  assert.ok(read('online-companion.html').includes((limit/60)+'-minute limit'));
});
