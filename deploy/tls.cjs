'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {requireOK:check}=require('./engine.cjs');
// Public CA from Supabase Studio, cross-checked with the Supabase CLI DER.
const pin='807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa';
function tls(now=Date.now()){
  const file=path.join(__dirname,'supabase-root.crt');
  const pem=fs.readFileSync(file,'utf8').replaceAll('\r\n','\n');
  const cert=new crypto.X509Certificate(pem);
  check(cert.ca&&cert.toString().trim()===pem.trim()&&cert.verify(cert.publicKey)&&
    crypto.createHash('sha256').update(cert.raw).digest('hex')===pin,'CA_INVALID');
  check(Date.parse(cert.validFrom)<=now&&now<Date.parse(cert.validTo),'CA_EXPIRED');
  if(Date.parse(cert.validTo)-now<30*86400000)console.warn('Actualizar la CA oficial con huella revisada en el proximo PR.');
  return {PGSSLMODE:'verify-full',PGSSLROOTCERT:file};
}
function expiry(token,label,now=Date.now()){
  if(typeof token!=='string'||token.split('.').length!==3)return;
  let exp;
  try{exp=JSON.parse(Buffer.from(token.split('.')[1],'base64url')).exp}catch{return}
  if(!Number.isSafeInteger(exp))return;
  check(exp*1000>now,label+'_AUTH_REQUIRED');
  if(exp*1000-now<7*86400000)console.warn(label+': renovar acceso cifrado antes de '+new Date(exp*1000).toISOString());
}
module.exports={tls,expiry};
