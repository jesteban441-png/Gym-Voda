'use strict';
const fs=require('node:fs'),path=require('node:path');
const {read,digest,history,migrationBlock,pending,backup,requireOK:check}=require('./engine.cjs');
const {baseline,inspect,reconcile,stableSignature}=require('./history.cjs');
const meta=require('./preflight.cjs');
const {trial}=require('./trial.cjs');
const {postgres}=require('./operations.cjs');
const {dialog}=require('./dialog.cjs');
const {verifyCopy}=require('./release.cjs');
const {migrations}=require('./candidate.cjs');
const {hash}=require('./update.cjs');
function profile(ref,items){
  if(!items.length)return {signature:stableSignature,items:86,extended:meta.expected,total:198};
  const {signature,items:n,extended,total}=JSON.parse(read(ref,'supabase/profiles/'+items.at(-1).id+'.json'));
  check([signature,extended].every(h=>/^[a-f0-9]{64}$/.test(h))&&
    [n,total].every(k=>Number.isSafeInteger(k)&&k>0),'SCHEMA_PROFILE_REQUIRED');
  return {signature,items:n,extended,total};
}
function contract(p){
  return 'EXISTS(SELECT FROM ('+meta.query+') q WHERE installed AND compatible AND signature='+
    "'"+p.signature+"' AND items="+p.items+" AND extended='"+p.extended+"' AND total="+p.total+')';
}
async function snapshot(ref,key,items){
  const result=await meta.read(ref,key,'SELECT row_to_json(q) AS schema, ('+inspect+') AS evidence FROM ('+meta.query+') q');
  const {schema:s,evidence}=result;
  check(s.installed===true&&s.compatible===true,'BASELINE_REQUIRED');
  const todo=reconcile(evidence,items);
  return {todo,rows:evidence.rows.map(({id,hash,commit_sha})=>({id,hash,commit_sha})),
    schema:{signature:s.signature,items:Number(s.items),extended:s.extended,total:Number(s.total)}};
}
function database(keys){
  let db,items,older,after,before;
  async function states(){
    const [prod,test]=await Promise.all([snapshot(meta.production,keys.production,items),snapshot(meta.testing,keys.testing,items)]);
    check(!test.todo.length&&hash(test.schema)===hash(after),'TESTING_PENDING');
    return {prod,test};
  }
  async function connect(dir){
    if(!db)db=postgres(await dialog('password'),dir);
    return db;
  }
  return {
    async discover({head,base},saved){
      items=migrations(head);older=migrations(base);
      pending(items,older);
      before=profile(base,older);after=profile(head,items);
      const {prod,test}=await states();
      const prior=saved?.history||prod.rows;
      check(prior.length===older.length,'BASE_HISTORY_MISMATCH');
      return {database:meta.production,before,after,history:prior,testing:hash(test),
        pending:items.slice(older.length).map(({id,hash})=>({id,hash}))};
    },
    async inspect(plan){
      const {prod,test}=await states();
      check(hash(test)===plan.testing&&hash(prod.rows.slice(0,older.length))===hash(plan.history),'HISTORY_CHANGED');
      if(prod.todo.length){
        check(hash(prod.schema)===hash(before)&&prod.rows.length===older.length,'SCHEMA_DRIFT');
        return 'before';
      }
      check(hash(prod.schema)===hash(after)&&prod.rows.slice(older.length).every(r=>r.commit_sha===plan.head),'SCHEMA_DRIFT');
      return 'after';
    },
    async backup(dir){
      const conn=await connect(dir),at=Date.now(),copy=backup(conn,dir);
      check(verifyCopy(conn,copy.file,at)===copy.hash,'BACKUP_CHANGED');
      trial(copy.file,copy.hash,dir);
      return {hash:copy.hash,at,file:path.basename(copy.file)};
    },
    proof(copy,dir){
      check(/^VodaFit_[\dTZ-]+\.dump$/.test(copy.file)&&digest(fs.readFileSync(path.join(dir,copy.file)))===copy.hash,'DUMP_CHANGED');
    },
    async rehearse(plan,copy,dir){
      const conn=await connect(dir),file=path.join(dir,copy.file);
      const todo=items.slice(older.length);
      check(todo.length&&hash(plan.pending)===hash(todo.map(({id,hash})=>({id,hash})))&&
        verifyCopy(conn,file,copy.at)===copy.hash,'SQL_CHANGED');
      // Only after the exact hashes are approved, test the statements on the isolated restore.
      trial(file,copy.hash,dir,clone=>{
        for(const m of todo){
          clone.tool('psql',['-X','-q','-w','-v','ON_ERROR_STOP=1','-f','-'],m.sql);
          check(clone.query('select ('+m.check+')::boolean')==='t','TRIAL_CHECK_FAILED');
        }
      });
    },
    async migrate(plan,copy,dir,recheck){
      const conn=await connect(dir),file=path.join(dir,copy.file),todo=items.slice(older.length);
      check(hash(plan.pending)===hash(todo.map(({id,hash})=>({id,hash})))&&
        verifyCopy(conn,file,copy.at)===copy.hash,'SQL_CHANGED');
      const query=sql=>conn.tool('psql',['-X','-qAt','-w','-v','ON_ERROR_STOP=1','-f','-'],sql);
      const previous=history({query});
      check(hash(previous.map(({id,hash,commit_sha})=>({id,hash,commit_sha})))===hash(plan.history),'HISTORY_CHANGED');
      const statement=migrationBlock({head:plan.head,previousCheck:'('+baseline+') AND '+contract(after)},previous,todo,contract(before));
      check(Date.now()-copy.at<3600000&&digest(fs.readFileSync(file))===copy.hash,'FRESH_BACKUP_REQUIRED');
      await recheck();
      query(statement);
    }
  };
}
module.exports={database,profile,contract};
