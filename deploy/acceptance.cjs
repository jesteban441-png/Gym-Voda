'use strict';
// No remote adapter, user profile, real dumps or command-line targets.
const fs=require('node:fs'),os=require('node:os'),cp=require('node:child_process'),path=require('node:path');
const assert=require('node:assert/strict'),http=require('node:http');
const {cycle,hash}=require('./update.cjs');
const {tls}=require('./tls.cjs');
const {isolated,previousCheck,restoreTest}=require('./rehearsal.cjs');
const {digest,history,pending,migration,apply,grant,fingerprint}=require('./engine.cjs');
async function acceptance(){
  assert.equal(tls().PGSSLMODE,'verify-full');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vf-cmd-'));
  const repo=path.join(dir,'repo');fs.mkdirSync(repo);
  const git=(...args)=>cp.execFileSync('git',['-c','user.name=Fixture','-c','user.email=test@example.invalid',
    '-c','core.hooksPath=NUL','-c','commit.gpgsign=false',...args],{cwd:repo,encoding:'utf8',stdio:'pipe'}).trim();
  const server=http.createServer((req,res)=>res.end(fs.readFileSync(path.join(dir,'active'))));
  try{
    await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
    const url='http://127.0.0.1:'+server.address().port;
    git('init','-b','main');git('commit','--allow-empty','-m','stable');
    fs.writeFileSync(path.join(dir,'active'),'stable');
    await isolated(async(db,create)=>{
      const releases=[],items=[];
      let uploads=0,merges=0,writes=0,promotions=0,approvals=0;
      const original=db.query('select count(*) from public.rutinas');
      for(const scenario of ['no-sql','migration','lost-upload','consecutive']){
        const base=git('rev-parse','main'),previous=await (await fetch(url)).text();
        git('switch','-c',scenario);
        fs.writeFileSync(path.join(repo,'revision.txt'),scenario);
        if(scenario==='migration')items.push(migration('20300101000000_fixture',
          'CREATE TABLE public.fixture(id integer PRIMARY KEY)',"to_regclass('public.fixture') IS NOT NULL"));
        for(const m of items){
          for(const [folder,text] of [['migrations',m.sql],['checks',m.check]]){
            const into=path.join(repo,'supabase',folder);fs.mkdirSync(into,{recursive:true});
            fs.writeFileSync(path.join(into,m.id+'.sql'),text);
          }
        }
        git('add','.');git('commit','-m',scenario);
        const head=git('rev-parse','HEAD'),artifact=digest(git('show',head+':revision.txt'));
        git('switch','main');
        const tracked=git('ls-tree','-r','--name-only',head,'supabase/migrations').split('\n').filter(Boolean).map(f=>
          migration(path.basename(f,'.sql'),git('show',head+':'+f),git('show',head+':'+f.replace('/migrations/','/checks/'))));
        assert.deepEqual(tracked,items);
        const initial=pending(tracked,history(db)).map(m=>m.hash);
        const plan={head,base,artifact,previous,pending:initial,target:db.target};
        const index=path.join(dir,head+'.json');
        const io={
          discover:()=>plan,
          inspect(){
            const main=git('rev-parse','main');
            const merge=main===base?null:main;
            if(merge)assert.equal(git('show','-s','--format=%P %T',main),base+' '+head+' '+git('rev-parse',head+'^{tree}'));
            return {main,merge,schema:pending(items,history(db)).length?'before':'after',
              active:fs.readFileSync(path.join(dir,'active'),'utf8'),
              deployment:fs.existsSync(index)?JSON.parse(fs.readFileSync(index)).id:null};
          },
          backup(out){
            const {proof}=restoreTest(db,create,out);
            return {hash:proof.hash,file:path.basename(proof.file),at:Date.now()};
          },
          proof(copy,out){assert.equal(digest(fs.readFileSync(path.join(out,copy.file))),copy.hash)},
          confirm({key,...review}){assert.equal(hash(review),key);approvals++;return key},
          merge(){git('merge','--no-ff',head,'-m','accepted');merges++},
          rehearse(_,copy,out){
            const clone=create();
            clone.tool('pg_restore',['--exit-on-error','--single-transaction','-d',clone.target.split('/')[1],path.join(out,copy.file)]);
            const p={base,head,target:clone.target,items,previousCheck,backup:copy.hash};
            apply(clone,p,grant(fingerprint(p)),{...copy,base,target:clone.target,file:path.join(out,copy.file)});
            assert.equal(history(clone).length,items.length);
            assert.equal(history(db).length,0);
          },
          async migrate(_,copy,out,commit){
            await commit();
            const p={head,base,target:db.target,items,previousCheck,backup:copy.hash};
            writes+=apply(db,p,grant(fingerprint(p)),{...copy,target:db.target,base,file:path.join(out,copy.file)});
          },
          upload(){
            fs.writeFileSync(index,JSON.stringify({id:scenario}),{flag:'wx'});uploads++;
            if(scenario==='lost-upload')throw Error('CONNECTION_LOST');
          },
          promote(id){promotions++;fs.writeFileSync(path.join(dir,'active'),id)},
          async verify(id,live){
            assert.equal(digest(live?await (await fetch(url)).text():id),artifact);
            return {checked:1};
          }
        };
        if(scenario==='lost-upload'){
          await assert.rejects(cycle(dir,io),/CONNECTION_LOST/);
          assert.equal(await (await fetch(url)).text(),previous);
        }
        const result=await cycle(dir,io);
        assert.equal(result.stage,'VERIFIED');releases.push(result.merge);
        console.log('PASS CMD',scenario,'merge',result.merge);
      }
      assert.deepEqual([new Set(releases).size,uploads,merges,writes,promotions,approvals],[4,4,4,1,4,5]);
      assert.equal(db.query('select count(*) from public.rutinas'),original);
      assert.equal(history(db).length,1);
      assert.equal(db.query("select to_regclass('public.fixture') is not null"),'t');
      console.log('PASS PostgreSQL restore, 4 releases, 1 migration, 1 recovery, 0 duplicate effects');
    });
  }finally{
    server.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
acceptance().catch(e=>{console.error(e.message.slice(0,140),e.stack.split('\n').find(x=>x.includes('acceptance.cjs')));process.exitCode=1});
