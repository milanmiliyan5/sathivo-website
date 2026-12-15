// Profile-only outline artwork. No network assets or changes to stored category values.
const paths=Object.freeze({
 'Conversation':'M20 11a7 7 0 0 1-7 7H8l-4 3v-6a7 7 0 0 1 3-12h6a7 7 0 0 1 7 8ZM8 10h8m-8 4h5',
 'Coffee':'M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8Zm13 1h2a3 3 0 0 1 0 6h-2M3 22h18M8 2v3m5-3v3',
 'Movies':'M3 9h18v11H3ZM3 9l-1-4 18-3 1 4L3 9Zm5-5 3 3m4-4 3 3M8 14h8',
 'Shopping':'M5 7h14l2 14H3L5 7Zm4 1V6a3 3 0 0 1 6 0v2',
 'Events':'M4 5h16v16H4ZM4 10h16M8 3v4m8-4v4m-8 7h3m2 0h3m-8 4h3',
 'Walking':'M13 5a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm-4 7 3-5 4 3 4 1m-8-4-2 8 4 3 1 4m-5-7-5 6M8 9l-4 4',
 'City Exploration':'M12 22s7-6 7-13a7 7 0 0 0-14 0c0 7 7 13 7 13Zm0-10a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
 'College Projects Help':'M5 3h14v18H5ZM8 7h8M8 11h8m-8 4h5M3 5h2m-2 5h2m-2 5h2',
 'Study Partner':'M12 6Q7 2 2 5v15q5-3 10 0 5-3 10 0V5q-5-3-10 1Zm0 0v14',
 'Language Practice':'M3 4h12v12H8l-5 3V4Zm14 4h4v12l-4-3h-3M6 8h6m-3-2v7m-3 0 3-3 3 3',
 'Interview Practice':'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3ZM5 11a7 7 0 0 0 14 0m-7 7v4m-4 0h8',
 'Digital Help':'M4 4h16v12H4ZM2 20h20M9 16l-1 4m7-4 1 4',
 'New City Buddy':'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm4-14-3 5-5 3 3-5 5-3Z',
 'Hospital Visit Companion':'M4 7h16v14H4ZM9 7V3h6v4m-3 3v7m-3-3h6',
 'Appointment Companion':'M4 5h16v16H4ZM8 3v4m8-4v4M4 10h16m-12 5 3 3 5-5',
 'Senior Social Companion':'M8 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2 21v-3a6 6 0 0 1 12 0v3m0-8a6 6 0 0 1 8 5v3',
 'Sports & Fitness Partner':'M3 9v6m3-9v12m12-12v12m3-9v6M6 12h12',
 'Gaming Partner':'M6 7h12l3 10a2 2 0 0 1-3 2l-4-3h-4l-4 3a2 2 0 0 1-3-2L6 7Zm2 3v6m-3-3h6m5-1h.1m3 3h.1',
 'Photography & Creative Partner':'M3 7h4l2-3h6l2 3h4v14H3ZM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
 'Online chat':'M3 4h18v13H8l-5 4V4Zm4 5h10m-10 4h6',
 'Phone conversation':'M5 3h4l2 5-3 2a14 14 0 0 0 6 6l2-3 5 2v4q0 2-2 2A18 18 0 0 1 3 5q0-2 2-2Z'
});
export function profileActivityPath(value){
 return Object.hasOwn(paths,value)?paths[value]:'M12 3v18M3 12h18';
}
export function createProfileActivityIcon(value,doc=document){
 const ns='http://www.w3.org/2000/svg';
 const icon=doc.createElement('span');
 icon.className='category-choice-icon';
 icon.setAttribute('aria-hidden','true');
 const svg=doc.createElementNS(ns,'svg');
 for(const [key,val] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.65','stroke-linecap':'round','stroke-linejoin':'round',focusable:'false'}))svg.setAttribute(key,val);
 const path=doc.createElementNS(ns,'path');path.setAttribute('d',profileActivityPath(value));
 svg.append(path);icon.append(svg);return icon;
}
