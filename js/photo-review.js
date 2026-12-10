import {avatarAsset} from './avatar-utils.js';
// Review only already-public listings; never sign private owner photos.
export function photoReviewKind(row){
 if(row?.published!==true||row?.moderation_status!=='active')return 'private';
 const path=row.photo_path;
 if(avatarAsset(path))return 'builtin';
 if(typeof row.user_id==='string'&&row.user_id&&path===row.user_id+'/avatar.webp')return 'uploaded';
 return 'unavailable';
}
