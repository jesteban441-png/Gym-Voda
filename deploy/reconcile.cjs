'use strict';
// One-off bridge for a previously published release. No remote mutations.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {git,digest,requireOK:check}=require('./engine.cjs');
const {hash,acquire}=require('./update.cjs');
const {hosting}=require('./hosting.cjs');
const {access,productionRead}=require('./run.cjs');
const {protection}=require('./integration.cjs');
const meta=require('./preflight.cjs');
const tables=['profiles','rutinas','entrenos','registros','peso_corporal','sesiones_v48_control','sesiones_planes'];
async function audit(root,incident,dir){
  const events=fs.readFileSync(path.join(root,'events.jsonl'),'utf8').trim().split(/\r?\n/).map(x=>JSON.parse(x));
  const stop=events.filter(e=>e.nonce===incident.nonce).at(-1);
  check(stop.stage==='PUBLISHED_PUBLIC_CHECK_STOP'&&stop.head===incident.sha&&
    /^dpl_[a-zA-Z0-9]+$/.test(stop.deployment)&&stop.domain==='gym-voda.vercel.app','UNKNOWN_INCIDENT');
  const promotion=path.join(root,'promotion-'+stop.deployment);
  const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
  const plan=read(path.join(promotion,'plan.json'));
  const pin=digest(fs.readFileSync(path.join(promotion,'plan.json')));
  check(events.some(e=>e.nonce===incident.nonce&&e.stage==='VERIFY_EXISTING'&&e.planHash===pin)&&
    fs.existsSync(path.join(promotion,pin+'.promotion-used'))&&plan.deployment===stop.deployment&&
    plan.incident===incident.nonce&&plan.project===incident.project&&plan.database===meta.production&&
    plan.domain===stop.domain&&plan.backup===incident.backup&&plan.package===incident.sha&&
    plan.artifact===stop.artifact,'INCIDENT_MISMATCH');
  const main=git('ls-remote','origin','refs/heads/main').split(/\s/)[0];
  git('merge-base','--is-ancestor',plan.main,main);
  git('merge-base','--is-ancestor',incident.sha,plan.main);
  check(!git('diff','--name-only',plan.main,main,'--','index.html','sw.js','manifest.json','vendor','ejercicios','supabase'),'BASE_CHANGED');
  await protection();
  const keys=access();keys.production=productionRead();
  const db=await meta.live(keys,[]);
  check(!db.adopt&&db.signature===plan.signature&&db.extended===plan.extended,'SCHEMA_DRIFT');
  const base=fs.readdirSync(root).filter(name=>/^premerge-[a-f0-9]+-[\w-]+$/.test(name))
    .map(name=>path.join(root,name,'evidence.json')).filter(f=>fs.existsSync(f))
    .map(read).filter(e=>e.restored&&Array.isArray(e.before)&&e.head===git('rev-parse',plan.main+'^2').trim());
  check(base.length===1,'DATA_REFERENCE_REQUIRED');
  const query=tables.map(t=>"select '"+t+"' as name,count(*) as n,encode(sha256(convert_to(coalesce(string_agg(md5(to_jsonb(s)::text),'' order by md5(to_jsonb(s)::text)),''),'UTF8')),'hex') as signature from public."+t+" s").join(' union all ');
  const {rows}=await meta.read(meta.production,keys.production,'select json_agg(q) as rows from ('+query+') q');
  check(tables.every(t=>base[0].before.some(([name,n,h])=>name===t&&rows.some(x=>x.name===t&&x.n===n&&x.signature===h))),'DATA_CHANGED_REVIEW');
  const evidence=await hosting(dir).audit(plan.package,plan.deployment);
  check(evidence.artifact===plan.artifact&&evidence.files===plan.files,'ARTIFACT_CHANGED');
  return {scope:'close-local-incident',incident:incident.nonce,main,pin,domain:plan.domain,
    deployment:plan.deployment,data:hash(base[0].before),...evidence};
}
async function reconcile(close=false){
  const root=path.join(os.homedir(),'VodaFit-Actualizaciones'),file=path.join(root,'unresolved.json');
  const unlock=acquire(root);
  try{
    const raw=fs.readFileSync(file),incident=JSON.parse(raw);
    const dir=fs.mkdtempSync(path.join(root,'audit-'));
    const report=await audit(root,incident,dir);
    console.log('AUDIT_OK',report.files,report.privateFiles,report.artifact);
    if(!close)return;
    require('./recurring.cjs').authorizeEngine();
    const review={...report,expires:Date.now()+600000,nonce:crypto.randomUUID()};
    const key=hash(review);
    check(await require('./dialog.cjs').dialog('authorize',{...review,key})===key,'NOT_APPROVED');
    check(hash(await audit(root,incident,dir))===hash(report)&&Date.now()<review.expires&&
      digest(fs.readFileSync(file))===digest(raw),'STATE_CHANGED');
    fs.writeFileSync(path.join(dir,key+'.used'),JSON.stringify(review),{flag:'wx',flush:true});
    fs.renameSync(file,path.join(dir,'resolved.json'));
    fs.appendFileSync(path.join(root,'events.jsonl'),JSON.stringify({...report,stage:'RECONCILED',at:Date.now()})+'\n',{flush:true});
  }finally{unlock()}
}
module.exports={reconcile};
