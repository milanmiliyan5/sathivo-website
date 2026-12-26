import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {prepareRollback,isWebsiteFile} from '../scripts/prepare-website-rollback.mjs';

const fixture=t=>{
  const cwd=mkdtempSync(join(tmpdir(),'sathivo-rollback-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  git('init','-b','main');git('config','user.email','ci@example.invalid');git('config','user.name','Fixture');
  const write=(path,value)=>{mkdirSync(dirname(join(cwd,path)),{recursive:true});writeFileSync(join(cwd,path),value);};
  const commit=message=>{git('add','-A');git('commit','-m',message);return git('rev-parse','HEAD');};
  write('index.html','working');write('js/old.js','old');write('assets/old.png','old asset');
  for(const path of ['supabase/migrations/1.sql','backend/fixture.sql','.github/workflows/ci.yml','js/auth-config.js','CNAME','package.json','tests/example.test.mjs']) write(path,'old protected');
  const target=commit('working baseline');
  write('index.html','broken');write('js/new.js','new');rmSync(join(cwd,'js/old.js'));
  write('assets/new.png','new asset');rmSync(join(cwd,'assets/old.png'));
  for(const path of ['supabase/migrations/1.sql','backend/fixture.sql','.github/workflows/ci.yml','js/auth-config.js','CNAME','package.json','tests/example.test.mjs']) write(path,'current protected');
  const head=commit('current');
  return {cwd,git,write,commit,target,head};
};

test('preview does not stage or write anything and excludes protected files',t=>{
  const f=fixture(t);const plan=prepareRollback({...f,apply:false});
  assert.equal(f.git('status','--porcelain'),'');assert.equal(readFileSync(join(f.cwd,'index.html'),'utf8'),'broken');
  assert.deepEqual(plan.restore.sort(),['assets/new.png','assets/old.png','index.html','js/new.js','js/old.js']);
  assert.ok(plan.excluded.includes('supabase/migrations/1.sql'));assert.ok(plan.excluded.includes('js/auth-config.js'));
});

test('prepare restores changed, added and deleted website files, but preserves database and workflow files',t=>{
  const f=fixture(t);prepareRollback({...f,apply:true});
  assert.equal(readFileSync(join(f.cwd,'index.html'),'utf8'),'working');
  assert.ok(existsSync(join(f.cwd,'js/old.js')));assert.ok(!existsSync(join(f.cwd,'js/new.js')));
  assert.ok(existsSync(join(f.cwd,'assets/old.png')));assert.ok(!existsSync(join(f.cwd,'assets/new.png')));
  for(const path of ['supabase/migrations/1.sql','backend/fixture.sql','.github/workflows/ci.yml','js/auth-config.js','CNAME','package.json','tests/example.test.mjs']) assert.equal(readFileSync(join(f.cwd,path),'utf8'),'current protected');
  assert.equal(f.git('rev-parse','HEAD'),f.head);
});

test('rejects non-main history, invalid input, and dirty checkout',t=>{
  const f=fixture(t);assert.throws(()=>prepareRollback({...f,target:'main'}),/40-character/);
  f.git('switch','-c','feature');f.write('other.html','feature');const feature=f.commit('feature');
  f.git('switch','main');assert.throws(()=>prepareRollback({...f,target:feature}),/first-parent/);
  f.write('index.html','dirty');assert.throws(()=>prepareRollback(f),/clean checkout/);
});

test('same version is a no-op and rollback scope is intentionally narrow',t=>{
  const f=fixture(t);assert.deepEqual(prepareRollback({...f,target:f.head,apply:true}).restore,[]);
  for(const p of ['CNAME','package-lock.json','supabase/staged/test.js','.github/a.js','js/.secret','js/firebase-config.js','android/app.js','tests/example.js']) assert.equal(isWebsiteFile(p),false,p);
  for(const p of ['index.html','service-worker.js','styles.css','js/booking.js','assets/icons.svg','manifest.json']) assert.equal(isWebsiteFile(p),true,p);
});
