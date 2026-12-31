import {classifyBio} from './bio-moderation.js?v=20261229-1';
import {bioGap,hasContactHint} from './bio-guidance.js?v=20261231-brief-1';

// A listing can appear in several filters. Reuse its analysis across searches
// and counts, and let it expire when the admin refreshes the snapshot.
const cache=new WeakMap();
export function listingBioReview(row){
  const bio=String(row.bio??'');
  const cached=cache.get(row);
  if(cached?.bio===bio)return cached.result;
  const severity=classifyBio(bio);
  const reasons=[];
  if(severity==='review')reasons.push('Context review');
  if(severity==='block')reasons.push('Explicit content');
  if(severity==='correction')reasons.push('Bio correction');
  const contact=hasContactHint(bio);
  if(contact)reasons.push('Possible contact details');
  const text=bio.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}]+/gu,' ')
    .replace(/\b(?:no|without|not offering|not looking for) (?:romantic (?:or |and )?)?physical (?:services?|contact|intimacy|relationship|needs?)\b/g,' ');
  if(/\b(?:physical (?:needs?|meets?|meeting|services?|pleasure)|intimate meetings?|paid dates?|private meetups?)\b/.test(text)){
    reasons.push('Check meetup boundaries');
  }
  const review=reasons.length>0&&!['block','correction'].includes(severity);
  const result={severity,gap:bioGap(bio),reasons,contact,review};
  cache.set(row,{bio,result});
  return result;
}
