import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('unverified feature remains disabled, while current chat submission is preserved',()=>{
 const js=read('js/chat-page.js');
 assert.match(js,/let VOICE_NOTES_ENABLED=false/);
 assert.match(js,/enabled:VOICE_NOTES_ENABLED/);
 assert.match(js,/voiceComposer\?\.active/);
 assert.match(js,/sendStagedPhoto\(\)/);
 assert.match(js,/message_type:'text'/);
});
test('voice recorder requires explicit user action and does not auto-send',()=>{
 const js=read('js/chat-voice-composer.js');
 assert.match(js,/mic\.onclick=.*recorder\.start\(\)/);
 assert.match(js,/submit\.onclick=async/);
 assert.match(js,/await sendVoice\(draft\)/);
 assert.match(js,/recorder\.cancel\(\)/);
 assert.match(js,/visibilitychange/);
});
test('audio playback requests private storage only and reuses normal read receipts',()=>{
 const js=read('js/chat-page.js');
 assert.match(js,/storage\.from\('booking-chat-voice'\)\.download\(r\.voice_path\)/);
 assert.match(js,/r\.message_type==='voice'&&r\.voice_path&&!r\.deleted_for_everyone_at/);
 assert.match(js,/messageBlobUrls\.add\(url\)/);
 assert.match(js,/deliveryLabel\(r\)/);
 assert.match(js,/r\.seen_at\?' seen'/);
});
test('chat HTML uses versioned voice assets',()=>{
 const html=read('chat.html');
 assert.match(html,/chat-page\.js\?v=20261214-voice-4/);
 assert.match(html,/chat-voice\.css\?v=20261214-voice-4/);
});

test('microphone uses equal fixed dimensions, independent styling and centered SVG',()=>{
 const css=read('chat-voice.css'),js=read('js/chat-voice-composer.js');
 assert.match(js,/button\('voice-mic','Record voice message'\)/);
 assert.match(css,/width:var\(--voice-mic-size\);height:var\(--voice-mic-size\)/);
 assert.match(css,/aspect-ratio:1/);
 assert.match(css,/border-radius:50%!important/);
 assert.match(css,/--voice-mic-size:48px/);
 assert.match(css,/place-items:center/);
});
