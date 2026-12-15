// Local outline artwork for the profile editor only; no network or HTML injection.
const shapes=Object.freeze({
  "Conversation": "M4 4h16v12H9l-5 4z M8 8h8 M8 12h5",
  "Coffee": "M4 7h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z M17 8h2a3 3 0 0 1 0 6h-2 M3 21h18 M8 2v2 M13 2v2",
  "Movies": "M3 10h18v11H3z M3 10 2 6 20 2l1 4z M7 5l3 4 M13 4l3 3 M3 14h18",
  "Shopping": "M5 8h14l1 13H4z M9 9V6a3 3 0 0 1 6 0v3",
  "Events": "M3 5h18v4a3 3 0 0 0 0 6v4H3v-4a3 3 0 0 0 0-6z M15 5v2 M15 11v2 M15 17v2",
  "Walking": "M13 4a2 2 0 1 0-4 0 2 2 0 0 0 4 0 M7 12l3-4 4 2 3 3 M12 9l-2 6-4 6 M10 15l5 2 2 4",
  "City Exploration": "M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0z M14.5 10a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0",
  "College Projects Help": "M3 4h7v16H3z M10 4h5v16h-5 M15 6l4-1 4 14-4 1z",
  "Study Partner": "M3 4c4-1 7 0 9 2v15c-2-2-5-3-9-2z M21 4c-4-1-7 0-9 2v15c2-2 5-3 9-2z",
  "Language Practice": "M3 4h12v10H8l-5 4z M17 8h4v10h-3v3l-5-3h-3v-2 M6 8h6 M8 8v3",
  "Interview Practice": "M9 3a3 3 0 0 1 6 0v8a3 3 0 0 1-6 0z M5 10v1a7 7 0 0 0 14 0v-1 M12 18v4 M9 22h6",
  "Digital Help": "M4 4h16v12H4z M2 20h20 M8 9l-2 2 2 2 M16 9l2 2-2 2",
  "New City Buddy": "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20 M15.5 8.5l-2 5-5 2 2-5z",
  "Hospital Visit Companion": "M4 21V5h16v16 M2 21h20 M9 21v-5h6v5 M12 7v6 M9 10h6",
  "Appointment Companion": "M3 6h18v15H3z M7 3v6 M17 3v6 M3 11h18 M8 16l3 3 5-5",
  "Senior Social Companion": "M12 20S3 15 3 9a4.5 4.5 0 0 1 9-1 4.5 4.5 0 0 1 9 1c0 6-9 11-9 11z M7 12h3l2-3 2 6 2-3h2",
  "Sports & Fitness Partner": "M3 8v8 M6 5v14 M18 5v14 M21 8v8 M6 12h12",
  "Gaming Partner": "M7 7h10c3 0 4 4 5 9 .5 3-2 4-4 2l-3-3H9l-3 3c-2 2-4.5 1-4-2 1-5 2-9 5-9z M7 9v6 M4 12h6 M16 10h.1 M19 13h.1",
  "Photography & Creative Partner": "M3 6h5l2-3h4l2 3h5v15H3z M16 13a4 4 0 1 0-8 0 4 4 0 1 0 8 0",
  "Online chat": "M3 4h18v13H9l-6 4z M7 10h.1 M12 10h.1 M17 10h.1",
  "Phone conversation": "M4 3h4l2 5-3 2c2 4 4 6 8 8l2-3 4 2v4c-9 2-20-9-17-18z"
});
const NS='http://www.w3.org/2000/svg';
export function profileActivityIcon(value,doc=document){
 const svg=doc.createElementNS(NS,'svg');
 for(const [key,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'}))svg.setAttribute(key,v);
 const path=doc.createElementNS(NS,'path');path.setAttribute('d',Object.hasOwn(shapes,value)?shapes[value]:'M12 3v18 M3 12h18');svg.append(path);
 return svg;
}
