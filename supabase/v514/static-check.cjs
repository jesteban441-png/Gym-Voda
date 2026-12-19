const fs=require('fs'),path=require('path'),assert=require('assert/strict'),crypto=require('crypto');
const dir=__dirname,read=p=>fs.readFileSync(p,'utf8');
const sql=read(path.join(dir,'01_planes_candidata.sql'));
const source2=read(path.join(dir,'../v48/02_rpc.sql')),source12=read(path.join(dir,'../v48/12_omitidos_extras.sql'));
function signature(s,n){return s.match(new RegExp('FUNCTION public\\.'+n+'\\([\\s\\S]*?RETURNS jsonb'))?.[0].replace(/\s+/g,' ');}
for(const n of ['v48_iniciar','v48_finalizar','v48_cancelar']){assert(signature(sql,n),'missing candidate signature '+n);assert(signature(n==='v48_finalizar'?source12:source2,n),'missing baseline '+n);assert.equal(signature(sql,n),signature(n==='v48_finalizar'?source12:source2,n));}
assert(!/CREATE(?: OR REPLACE)? FUNCTION public\.(v48_guardar_sesion|v48_eliminar)\(/.test(sql));
assert(sql.includes('LOCK TABLE public.rutinas IN ACCESS EXCLUSIVE MODE'));
assert(sql.includes('REFERENCES public.entrenos(id,profile_id) ON DELETE CASCADE'));
assert(sql.includes("IF c.estado<>'finalizada' THEN RETURN"));
assert(sql.includes("'SESSION_TERMINAL'"));
assert(sql.includes('ENABLE ROW LEVEL SECURITY'));
assert(sql.includes("USING(profile_id=auth.uid() AND entreno_id IS NOT NULL)"));
assert(!/CREATE OR REPLACE FUNCTION v48_private.hash_cierre/.test(sql));
assert(sql.trimEnd().endsWith('COMMIT;'));
for(const file of fs.readdirSync(dir).filter(x=>x.endsWith('.sql'))){
 const s=read(path.join(dir,file));assert.equal((s.match(/\$\$/g)||[]).length%2,0,file+' dollar delimiters');
 for(const m of s.matchAll(/^\\ir (.+)$/gm))assert(fs.existsSync(path.resolve(dir,m[1].trim())),'missing include '+m[1]);
 assert(!/https:\/\/|postgres(?:ql)?:\/\//i.test(s),file+' unexpected connection URI');
}
console.log('PASS static checks: RPC signatures, structural guards, local includes, dollar-pair balance. Not a SQL parser or execution.');
for(const p of ['index.html','v48-lifecycle.js','v48-persistence.js','sw.js'])console.log(p,crypto.createHash('sha256').update(fs.readFileSync(path.join(dir,'../..',p))).digest('hex'));
