// Advisory copy only. Never use these heuristics to change publication,
// account permissions, moderation, ranking or the existing completeness score.
const companionKind=kind=>kind==='companion'||kind==='both';
const hasText=value=>typeof value==='string'&&value.trim().length>0;
const wordSegmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'word'}):null;
const letter=/\p{L}/u;

// Recognize words in Indian languages as well as English; ignore standalone
// punctuation, emojis and numbers. A word count is not a quality judgment.
export function countBioWords(value){
 if(!hasText(value))return 0;
 if(wordSegmenter)return [...wordSegmenter.segment(value)].filter(part=>part.isWordLike&&letter.test(part.segment)).length;
 return (value.match(/[\p{L}][\p{L}\p{M}]*(?:['’\-][\p{L}][\p{L}\p{M}]*)*/gu)||[]).length;
}
export const profileQualityFields=Object.freeze({
 bio:Object.freeze({label:'Bio',tab:'personal',action:'Edit bio'}),
 interests:Object.freeze({label:'Interests',tab:'personal',action:'Add interests'}),
 availability:Object.freeze({label:'Availability',tab:'companion',action:'Add availability'})
});
export function profileQualitySuggestions(profile){
 if(!companionKind(profile?.profile_kind))return [];
 const result=[];
 if(countBioWords(profile.bio)<10)result.push('bio');
 if(!hasText(profile.interests))result.push('interests');
 if(!hasText(profile.availability))result.push('availability');
 return result;
}

// Keep saved suggestions visible until the relevant section is saved. Only
// offer navigation to a tab the existing guided-save flow has unlocked.
export function profileQualityReminder(saved,draft,allowedTabs){
 if(!companionKind(draft?.profile_kind))return null;
 const fields=profileQualitySuggestions(saved).filter(field=>allowedTabs.includes(profileQualityFields[field].tab));
 if(!fields.length)return null;
 const pending=profileQualitySuggestions(draft);
 return {fields,next:fields.find(field=>pending.includes(field))||null};
}
