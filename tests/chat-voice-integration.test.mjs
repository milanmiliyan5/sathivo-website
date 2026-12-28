import {assertVersionedAsset} from './versioned-asset.mjs';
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
 assertVersionedAsset(html,'js/chat-page.js','20261219');
 assert.match(html,/chat-voice\.css\?v=20261215-voice-5/);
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

test('initial composer never shows the legacy send label or premature send action',()=>{
 const html=read('chat.html'),js=read('js/chat-page.js'),voice=read('js/chat-voice-composer.js'),css=read('chat-voice.css');
 const markup=html.match(/<button id="send-message"[^>]*>[\s\S]*?<\/button>/)?.[0]||'';
 assert.match(markup,/type="submit"[^>]* hidden>/);
 assert.doesNotMatch(markup,/chat-send-label|>Send</);
 assert.match(js,/composerReady=false/);
 assert.match(js,/message-form'\)\.hidden=!\(open&&composerReady\)/);
 assert.ok(js.indexOf('const voiceAvailability=')<js.indexOf('const initialMessages='));
 assert.ok(js.indexOf('VOICE_NOTES_ENABLED=await voiceAvailability')<js.indexOf('voiceComposer=mountVoiceComposer('));
 assert.ok(js.indexOf("message-form').onsubmit=")<js.indexOf('composerReady=true;syncComposer();fitComposer()'));
 assert.ok(js.indexOf('composerReady=true;syncComposer();fitComposer()')<js.indexOf('await initialMessages;'));
 assert.match(voice,/if\(!recorder.supported\)\{send.hidden=false;return noop;\}/);
 assert.match(voice,/if\(!enabled[^\n]*\{if\(send\)send.hidden=false;return noop;\}/);
 assert.match(voice,/mic.hidden=mode!=='mic'/);
 assert.match(voice,/send.hidden=active\|\|!mic.hidden/);
 assert.match(css,/#send-message\[hidden\]\{display:none!important\}/);
 assert.match(css,/#send-message\{--voice-mic-size:48px\}/);
});

