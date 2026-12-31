import {bioLength} from './bio-length.js?v=20261230-1';
import {countBioWords} from './profile-quality.js?v=20261228-quality-1';

// Editorial hints only. Never use these signals to publish, hide or suspend a listing.
export function bioGap(value){
  const text=String(value??'').trim().replace(/\s+/gu,' ');
  if(!text)return 'Empty bio';
  if(bioLength(text)<50)return 'Short bio';
  return /\p{L}/u.test(text)?'':'Add words';
}

export function hasContactHint(value){
  const text=String(value??'').normalize('NFKC');
  return /(?:\p{Nd}[\s().+_-]*){10}|[\w.%+-]+@[\w.-]+\.[a-z]{2,}|(?:^|\s)@[\w.]{2,}|(?:wa\.me|t\.me|instagram\.com)\/|\b(?:whatsapp|telegram|instagram|snapchat|insta)\b/iu.test(text);
}

export function needsBioPrompt(profile){
  return ['companion','both'].includes(profile?.profile_kind)&&Boolean(bioGap(profile.bio));
}

const questions=new Map([
  ['Coffee','What kind of café would you choose for a first conversation?'],
  ['Movies','Which films do you enjoy discussing after the credits?'],
  ['Walking','Do you prefer a relaxed park walk or a brisk morning stroll?'],
  ['Study Partner','What subject do you enjoy studying with someone?'],
  ['Language Practice','Which language would you like to practise together?'],
  ['Gaming Partner','Which games do you enjoy playing with a new teammate?'],
  ['Conversation','What topic could you talk about for hours?'],
  ['Online chat','What would you chat about to break the ice?'],
  ['Phone conversation','What would make a first call feel comfortable?']
]);

export function bioHint({bio,categories=[],meeting_mode,interests}){
  const size=bioLength(bio);
  if(size>600)return 'Trim '+(size-600)+' characters to fit your bio.';
  if(hasContactHint(bio))return 'Leave out contact details and social handles. Use Sathivo chat instead.';
  if(!bioGap(bio)&&countBioWords(bio)>=10)return '';
  for(const category of categories){
    if(meeting_mode==='online'&&['Coffee','Walking'].includes(category))continue;
    if(meeting_mode==='in-person'&&['Online chat','Phone conversation'].includes(category))continue;
    if(questions.has(category))return questions.get(category);
  }
  if(meeting_mode==='online')return 'What would you like to do together online? Mention a topic or a shared hobby.';
  if(interests?.trim())return 'Pick one interest from your profile. How would you share it with someone new?';
  return 'Describe one activity you enjoy and what a first meetup could look like.';
}

export function renderBioHelp(draft,blocked){
  const count=document.getElementById('bio-count');
  const tip=document.getElementById('bio-hint');
  if(!count||!tip)return;
  const hint=blocked?'':bioHint(draft);
  count.textContent=bioLength(draft.bio)+' / 600';
  if(tip.textContent!==hint)tip.textContent=hint;
  tip.hidden=!hint;
}
