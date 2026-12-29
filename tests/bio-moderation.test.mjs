import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyBio,bioContainsRestrictedContent} from '../js/bio-moderation.js';
test('Context-aware bio classification',()=>{for(const [bio,expected] of [["Sex","block"],["I offer sex services","block"],["S3x","block"],["S€x","block"],["s.e.x","block"],["sexual services","block"],["escort service","block"],["Dating","block"],["Rental boyfriend","correction"],["Boyfriend experience","correction"],["Romantic moments","review"],["Non-sexual companionship","allow"],["No sex, strictly platonic","allow"],["Not dating, only coffee","allow"],["I love music and travelling","allow"],["Essex and Sussex","allow"],["Non-sexual companionship but sex available","block"],["Friendly coffee companion","allow"],["My boyfriend likes music","review"],["","allow"],["Coffee date and movie date","allow"],["Romantic personality","allow"],["Opposite sex friendships","allow"],["No sexual services, no dating","allow"],["Sex education volunteer","allow"],["Paid dating","correction"],["Dating with me","correction"],["Temporary girlfriend","correction"],["Casual dating","correction"],["Relaxing massage","review"],["Overnight travel","review"],["Friendly boyfriend","review"],["No sex but paid dating","correction"],["Escort services available","block"],["Not dating but sex available","block"],["No sexual services but rental boyfriend","correction"]]){assert.equal(classifyBio(bio),expected,bio);assert.equal(bioContainsRestrictedContent(bio),['block','correction'].includes(expected),bio);}});

import { readFileSync } from 'node:fs';
import {
  blockedPattern, correctionPattern, safePhrases, separators, maskSeparators, substitutions,
} from '../js/bio-moderation.js';

const restricted = [
  "Sex",
  "Sexy",
  "Sexual",
  "Nude",
  "Naked",
  "Nudes",
  "Blowjob",
  "Handjob",
  "Porn",
  "XXX",
  "NSFW",
  "Dirty talk",
  "Sexting",
  "Oral sex",
  "Full sex",
  "Hot video call",
  "Escort",
  "Call girl",
  "Call boy",
  "Gigolo",
  "Playboy",
  "Body massage with extras",
  "Full service",
  "Happy ending",
  "Paid fun",
  "Paid intimacy",
  "Night service",
  "Bed service",
  "Hookup",
  "FWB",
  "One-night stand",
  "Romance",
  "Dating",
  "Physical relationship",
  "Friends with benefits",
  "Sugar daddy",
  "Sugar baby",
  "OYO",
  "Hotel room",
  "Private room",
  "Chudai",
  "Chodna",
  "Sex karna",
  "Jism ka maza",
  "Raat bitana",
  "Kamre mein milna",
  "Sharirik sambandh",
  "Gandi baatein",
  "F.U.C.K",
  "N#D3",
  "S3XY",
  "P0RN",
  "H00KUP",
  "C@LL G!RL",
  "E S C O R T",
  "S*X",
  "S.E.X",
  "S😈E😈X",
  "ＳＥＸ",
  "seeeeeex",
  "S#X",
  "P*RN",
  "s​e‍x",
  "seх",
  "d@t!ng",
  "से क्स",
  "गंदी बातें",
  "शारीरिक संबंध",
  "कमरे में मिलना",
  "चोदना",
  "चुदाई",
  "paid adult companionship",
  "physical intimacy",
  "Non-sexual companionship but s.ex for money",
  "No dating but FWB"
];
const safeExamples = [
  "Friendly coffee companion",
  "No sexual services, no dating",
  "Strictly non-sexual companionship.",
  "nonsexual conversations",
  "No sex, only platonic coffee",
  "Not dating, only coffee",
  "No dating or hookups",
  "Sex education volunteer",
  "Opposite sex friendships",
  "Essex and Sussex",
  "Updating my profile after work",
  "Romance novels and films",
  "Coffee date and movie date",
  "Love the beach and nature",
  "I enjoy reading and music",
  "Public places only",
  "पढ़ना और संगीत पसंद है",
  "Travel with friends 😊",
  "Coffee and a chat",
  "No hookups",
  "No physical intimacy",
  "I enjoy art and books"
];

test('explicit offers, dating, contact-for-intimacy phrases and obfuscated forms cannot be saved',()=>{
  for (const bio of restricted) {
    assert.ok(bioContainsRestrictedContent(bio),bio);
    assert.ok(bioContainsRestrictedContent('I offer '+bio+' today.'),bio);
  }
});

test('letter separators and emoji are covered across the dictionary',()=>{
  for (const phrase of restricted.slice(0,48)) {
    const text=phrase.toUpperCase().replace(/[^A-Z]/g,'').split('').join('😈.');
    assert.ok(bioContainsRestrictedContent(text),phrase);
  }
});

test('boundaries and genuine disclaimers remain usable without overriding later offers',()=>{
  for(const bio of safeExamples) {
    assert.equal(bioContainsRestrictedContent(bio),false,bio);
    assert.ok(bioContainsRestrictedContent(bio+' but P0RN available'),bio);
  }
});

test('the database guard uses the same expressions, aliases and normalization',()=>{
  const sql=readFileSync(new URL('../supabase/migrations/20261229121259_strengthen_profile_bio_filter.sql',import.meta.url),'utf8');
  for(const exp of [blockedPattern,correctionPattern,safePhrases,separators,maskSeparators]){
    assert.ok(sql.includes("'"+exp+"'"));
  }
  for(const [a,b] of substitutions)assert.equal(a.length,b.length);
  for(const pos of [0,1])assert.ok(sql.includes("'"+substitutions.map(pair=>pair[pos]).join('')+"'"));
  assert.match(sql,/lower\(normalize\(new.bio, NFKC\)\)/);
  assert.match(sql,/SATHIVO_BIO_RESTRICTED/);
});
