'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {apply,grant,migration,stable,history,pending,fingerprint,git}=require('./engine.cjs');
const {isolated,previousCheck,restoreTest,legacy}=require('./rehearsal.cjs');
const {locked,consumeReview}=require('./run.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vf-tests-'));
try{
  locked(dir,()=>assert.throws(()=>locked(dir,()=>assert.fail()),{code:'EEXIST'}));
  const review='a'.repeat(64);
  const receipts=path.join(dir,'aprobaciones');
  fs.mkdirSync(receipts);
  fs.writeFileSync(path.join(receipts,review+'.json'),JSON.stringify({scope:'isolated-only',review,expires:Date.now()+60000}));
  assert.throws(()=>consumeReview(dir,'b'.repeat(64),dir),/SQL_REVIEW_REQUIRED/);
  consumeReview(dir,review,dir);
  assert.throws(()=>consumeReview(dir,review,dir),/SQL_REVIEW_REQUIRED/);
  isolated((source,create)=>{
    const {clone:db,proof}=restoreTest(source,create,dir);
    const original=legacy(source);
    assert.equal(original,legacy(db));
    const first=migration('20260101000000_probe','CREATE TABLE vf_release.probe(n int)',"to_regclass('vf_release.probe') is not null");
    const second=migration('20260102000000_write','INSERT INTO vf_release.probe VALUES(1)','(SELECT count(*)=1 FROM vf_release.probe)');
    const plan={head:git('rev-parse','HEAD').trim(),base:stable,target:db.target,backup:proof.hash,previousCheck,items:[first,second]};
    const approve=p=>grant(fingerprint(p));
    const once=approve(plan);
    assert.throws(()=>apply(db,{...plan,head:'1'.repeat(40)},once,proof),/NOT_APPROVED/);
    assert.throws(()=>apply(db,plan,once,proof),/ALREADY_USED/);
    assert.throws(()=>apply(db,{...plan,items:[]},approve(plan),proof),/NOT_APPROVED/);
    assert.throws(()=>apply(db,plan,approve(plan),{...proof,target:source.target}),/RESTORE_REQUIRED/);
    assert.throws(()=>apply({target:'production'},plan,approve(plan),proof),/REMOTE_DISABLED/);
    for(const bad of [
      {...plan,previousCheck:'false'},
      {...plan,items:[first,migration(second.id,second.sql,'false')]},
      {...plan,items:[first,migration(second.id,'COMMIT','true')]},
      {...plan,items:[first,migration(second.id,'DROP FUNCTION public.v514_capacidades()','true')]}
    ]){
      assert.throws(()=>apply(db,bad,approve(bad),proof),/FAILED_UNCHANGED/);
      assert.deepEqual(history(db),[]);
      assert.equal(db.query("select to_regclass('vf_release.probe') is null"),'t');
    }
    assert.equal(apply(db,plan,approve(plan),proof),2);
    const {reconcile,inspect}=require('./history.cjs');
    const evidence=JSON.parse(db.query(inspect));
    assert.deepEqual(JSON.parse(db.query('SET ROLE supabase_read_only_user; '+inspect)),evidence);
    for(const role of ['anon','authenticated','service_role'])
      assert.equal(db.query("SELECT has_schema_privilege('"+role+"','vf_release','usage')"),'f');
    assert.deepEqual(reconcile(evidence,plan.items),[]);
    assert.throws(()=>reconcile({...evidence,verified:false},plan.items),/BASELINE_UNVERIFIED/);
    assert.equal(legacy(db),original);
    assert.equal(apply(db,plan,approve(plan),proof),0);
    assert.throws(()=>pending([second,first],[]),/ORDER/);
    assert.throws(()=>pending([first],history(db)),/HISTORY_AHEAD/);
    assert.throws(()=>pending([first,migration(second.id,second.sql,'false')],history(db)),/DRIFT/);
    const third={...plan,items:[...plan.items,migration('20260103000000_lost','INSERT INTO vf_release.probe VALUES(2)','true')]};
    const lost={...db,query(sql){const result=db.query(sql);if(sql.startsWith('DO '))throw Error('lost');return result}};
    const offline={...db,query(sql){if(sql.startsWith('DO '))throw Error('offline');return db.query(sql)}};
    assert.throws(()=>apply(offline,third,approve(third),proof),/FAILED_UNCHANGED/);
    let down=false;
    const disconnected={...db,query(sql){if(sql.startsWith('DO '))down=true;if(down)throw Error('offline');return db.query(sql)}};
    assert.throws(()=>apply(disconnected,third,approve(third),proof),/COMMIT_UNKNOWN_STOP/);
    assert.equal(history(db).length,2);
    assert.throws(()=>apply(lost,third,approve(third),proof),/COMMITTED_RESPONSE_LOST_STOP/);
    assert.equal(history(db).length,3);
    const fourth={...third,items:[...third.items,migration('20260104000000_ack','INSERT INTO vf_release.probe VALUES(3)','true')]};
    let committed=false;
    const after={...db,query(sql){if(committed)throw Error('offline');const result=db.query(sql);committed=sql.startsWith('DO ');return result}};
    assert.throws(()=>apply(after,fourth,approve(fourth),proof),/POSTCOMMIT_VERIFICATION_FAILED_STOP/);
    assert.equal(db.query('select array_agg(n order by n) from vf_release.probe'),'{1,2,3}');
    assert.equal(legacy(db),original);
    assert.equal(history(source).length,0);
    const {adoption,query}=require('./preflight.cjs');
    source.query('DROP SCHEMA vf_release CASCADE');
    assert.throws(()=>source.query(adoption),/psql_FAILED/);
    assert.equal(source.query("SELECT to_regnamespace('vf_release') IS NULL"),'t');
    const local=JSON.parse(source.query('SELECT row_to_json(s) FROM ('+query+') s'));
    const fixtureSQL=adoption.replace(require('./history.cjs').stableSignature,local.signature)
      .replace(require('./preflight.cjs').expected,local.extended)
      .replace('items=86','items='+local.items).replace('total=198','total='+local.total);
    source.query(fixtureSQL);
    assert.deepEqual(history(source),[]);
    assert.throws(()=>source.query(fixtureSQL),/psql_FAILED/);
    assert.equal(legacy(source),original);
    console.log('PASS adoption guarded, fixture baseline, repeat refused');
    fs.truncateSync(proof.file,Math.floor(fs.statSync(proof.file).size/2));
    assert.throws(()=>apply(db,third,approve(third),proof),/RESTORE_REQUIRED/);
    assert.throws(()=>db.tool('pg_restore',['--exit-on-error','--file=NUL',proof.file]),/pg_restore_FAILED/);
    console.log('PASS isolation, restore, legacy RPC, lock, approval, rollback, idempotency, drift, lost commit response, truncated dump');
  });
}finally{fs.rmSync(dir,{recursive:true,force:true})}
