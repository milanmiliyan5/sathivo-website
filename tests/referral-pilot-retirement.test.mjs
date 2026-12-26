import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const sql=await readFile(new URL('../supabase/migrations/20261226173510_retire_expired_referral_pilot_entrypoints.sql',import.meta.url),'utf8');
const statements=sql.replace(/^--.*$/gm,'');
test('expired referral pilot retirement refuses an active preview',()=>{
  assert.match(statements,/IF EXISTS \(SELECT 1 FROM sathivo_referrals\.preview_accounts WHERE expires_at > clock_timestamp\(\)\)/);
  assert.match(statements,/RAISE EXCEPTION 'Active referral pilot; retirement aborted'/);
});
test('retirement revokes only obsolete invite and simulated reward entry points',()=>{
  assert.deepEqual([...statements.matchAll(/REVOKE EXECUTE ON FUNCTION (.*?) FROM PUBLIC, anon, authenticated;/g)].map(m=>m[1]),[
    'public.sathivo_test_invite_begin(text)',
    'public.sathivo_referral_preview_action(text)'
  ]);
  assert.equal((statements.match(/\bREVOKE\b/g)||[]).length,2);
  assert.doesNotMatch(statements,/\b(?:DELETE|UPDATE|INSERT|DROP|TRUNCATE|GRANT)\b/i);
});
