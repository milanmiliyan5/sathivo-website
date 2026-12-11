import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
test('account deletion requires same authenticated account and explicit server success',async()=>{
 const js=await readFile(new URL('../js/delete-account-page.js',import.meta.url),'utf8');
 const html=await readFile(new URL('../delete-account.html',import.meta.url),'utf8');
 assert.ok(js.includes('login.data.user?.id!==user.id'));
 assert.ok(js.includes('identity.data.user?.id!==user.id'));
 assert.ok(js.includes('data?.ok!==true'));
 assert.ok(js.indexOf('data?.ok!==true')<js.indexOf('client.auth.signOut'));
 assert.ok(html.includes('account.html#forgot'));
 assert.match(html, /<label for="delete-method">Verify your identity<\/label>/);
 assert.match(html, /id="delete-word"[^>]*pattern="DELETE"[^>]*required/);
 assert.match(html, /id="delete-understand"[^>]*required/);
});
