/* V48.1C-A: timestamps y reserva confirmada. Sin activación ni RPC de cierre. */
(function(root){
  'use strict';
  const clone=x=>JSON.parse(JSON.stringify(x));
  const fail=code=>({ok:false,code});
  function localDate(ms,timezone){
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(ms));
    const get=k=>parts.find(p=>p.type===k).value;
    return `${get('year')}-${get('month')}-${get('day')}`;
  }
  function validTimeline(s){
    try {
      if(!s || !Number.isSafeInteger(s.startedAt) || s.startedAt<=0 || typeof s.timezone!=='string' || !s.timezone) return false;
      localDate(s.startedAt,s.timezone);
      return !s.lifecycle || (pending(s) && Number.isSafeInteger(s.lifecycle.endedAt) && s.lifecycle.endedAt>=s.startedAt);
    } catch(e){return false;}
  }
  function pending(s){return !!(s && s.lifecycle && s.lifecycle.status==='pending_finalization');}
  function elapsed(s,now=Date.now()){
    const end=pending(s)?s.lifecycle.endedAt:now;
    return Math.max(0,end-s.startedAt);
  }
  function clock(s,now){
    const seconds=Math.floor(elapsed(s,now)/1000);
    return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(x=>String(x).padStart(2,'0')).join(':');
  }
  function finish(s,now=Date.now()){
    if(pending(s)) return s.lifecycle;
    if(!root.VodaFitSession.isNative(s) || !validTimeline(s) || !Number.isSafeInteger(now) || now<s.startedAt) throw new Error('INVALID_END_TIME');
    // Copia estable de lo realizado y las decisiones. No se envía a ninguna RPC.
    s.lifecycle={status:'pending_finalization',endedAt:now,localStartDate:localDate(s.startedAt,s.timezone),
      finalization:{sessionId:s.sessionId,endedAt:now,sets:clone(s.sets),references:clone(s.references)}};
    return s.lifecycle;
  }
  function createAdapter({capabilities,rpc}){
    function ready(base){return !!(capabilities.metadata && capabilities.rpc && base && base.schemaReady && base.clienteV48 && Number.isSafeInteger(base.revision));}
    function reservation(result,request){
      if(result.error) return fail(result.error.code==='40001'?'REVISION_CONFLICT':result.error.message||'RESERVATION_FAILED');
      const e=result.data,s=e && e.data && e.data.sesionActiva;
      if(!e || !Number.isSafeInteger(e.revision) || e.revision<=request.revision || e.clienteV48!==true || e.terminal || !root.VodaFitSession.isNative(s) || !validTimeline(s)
        || s.sessionId!==request.sessionId || s.startedAt!==request.startedAt || s.timezone!==request.timezone
        || s.slot!==request.slot || s.dayId!==request.dayId || s.day.id!==request.dayId) return fail('INVALID_RESERVATION');
      return {ok:true,envelope:{...e,schemaReady:true}};
    }
    return {ready,async specialReady(owner){
      try{
        const result=await rpc(owner,'v514_capacidades',{}),c=result?.data;
        if(result?.error)return fail('V514_CAPABILITY_ERROR');
        return c && !Array.isArray(c) && c.version===1 && c.persistencia_v514===true?
          {ok:true}:fail('V514_NOT_READY');
      }catch(e){return fail('V514_CAPABILITY_ERROR');}
    },async lookup(owner,request){
      try{
        const result=await rpc(owner,'v48_estado',{p_sesion:request.sessionId});
        if(result?.error)return fail('START_LOOKUP_FAILED');
        const e=result?.data;
        if(!e || !Number.isSafeInteger(e.revision) || e.clienteV48!==true || !e.data)return fail('START_LOOKUP_FAILED');
        if(e.terminal)return fail('SESSION_TERMINAL');
        if(!e.data.sesionActiva)return {ok:true,absent:true};
        return reservation(result,request);
      }catch(e){return fail('START_LOOKUP_FAILED');}
    },async reserve(owner,request,base){
      if(!ready(base)) return fail('V48_NOT_READY');
      try {
        const result=await rpc(owner,'v48_iniciar',{
          p_revision:request.revision,p_sesion:request.sessionId,p_slot:request.slot,p_dia_id:request.dayId,
          p_inicio_ms:request.startedAt,p_zona:request.timezone,p_dia_especial:request.specialDay||null});
        return reservation(result,request);
      } catch(e){return fail('NETWORK_ERROR');}
    }};
  }
  function createController({cache,adapter,current,identity=()=>0,validate=()=>[],now=Date.now,uuid=()=>root.crypto.randomUUID(),zone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone}){
    const flights=new Map(),equal=root.VodaFitPersistence.equal;
    async function run(owner,base,day,slot,online,recover,clickedAt,epoch){
      const valid=()=>current(owner) && identity()===epoch;
      let row,request=null,durable=false,reused=false;
      const failure=code=>({ok:false,code,outcome:/CONFLICT|DIVERGENT|UNSYNCED|OPERATION_IN_PROGRESS/.test(code)?'conflict':durable?'pending':'rejected',
        pending:durable,...(durable?{request:clone(request),ownerId:owner}:{})});
      if(!valid())return failure('ACCOUNT_CHANGED');
      if(!adapter.ready(base))return failure('V48_NOT_READY');
      try{
        row=await cache.get(owner);
        if(!valid())return failure('ACCOUNT_CHANGED');
        request=row?.draft.__v48StartRequest||null;durable=!!request;reused=durable;
        const conflicts=await cache.conflicts(owner);
        if(!valid())return failure('ACCOUNT_CHANGED');
        if(conflicts.length)return failure('LOCAL_CONFLICT');
        if(row?.draft.__v48TerminalRequest || base.data.__v48TerminalRequest)return failure('OPERATION_IN_PROGRESS');
        if(!online)return failure('ONLINE_REQUIRED');
        if(!request){
          if(recover)return {ok:true,unchanged:true};
          if(base.data.sesionActiva || row?.draft.sesionActiva)return failure('ACTIVE_SESSION_EXISTS');
          if(row?.pending && !equal(row.draft,base.data))return failure('UNSYNCED_CHANGES');
          if(row && !equal(row.base,base))return failure('REVISION_CONFLICT');
          const errors=validate(day,slot);if(errors.length)return {...failure('INVALID_SPECIAL_DAY'),errors};
          if(slot==='especial'){
            const capability=await adapter.specialReady(owner);
            if(!valid())return failure('ACCOUNT_CHANGED');
            if(!capability.ok)return failure(capability.code);
          }
          const startedAt=clickedAt,timezone=zone();
          request={sessionId:uuid(),startedAt,timezone,localStartDate:localDate(startedAt,timezone),revision:base.revision,
            slot,dayId:day.id,specialDay:slot==='especial'?clone(day):null};
          if(!valid())return failure('ACCOUNT_CHANGED');
          const saved=await cache.put({version:1,ownerId:owner,base:clone(base),draft:{...clone(base.data),__v48StartRequest:request},pending:true,updatedAt:now()},row?row.localVersion:0);
          if(saved.conflict)return failure('LOCAL_CONFLICT');
          row=saved;durable=true;
          if(!valid())return failure('ACCOUNT_CHANGED');
        }else{
          // La solicitud durable es inmutable: ni siquiera un mismo dayId autoriza otro contenido.
          if(!recover && (request.dayId!==day.id || request.slot!==slot ||
            (slot==='especial' && !equal(request.specialDay,day))))return failure('START_PENDING');
          if(!equal(row.draft,{...clone(row.base.data),__v48StartRequest:request}))return failure('UNSYNCED_CHANGES');
        }
        if(!valid())return failure('ACCOUNT_CHANGED');
        if(!reused){const errors=validate(request.specialDay||day,request.slot);if(errors.length)return {...failure('INVALID_SPECIAL_DAY'),errors};}
        let result;
        if(reused && request.slot==='especial'){
          // Leer antes de reintentar: una respuesta perdida no exige volver a reservar
          // ni bloquear una sesión histórica ya confirmada por una capacidad ausente.
          result=await adapter.lookup(owner,clone(request));
          if(!valid())return failure('ACCOUNT_CHANGED');
          if(!result.ok)return failure(result.code);
          if(result.absent){
            const capability=await adapter.specialReady(owner);
            if(!valid())return failure('ACCOUNT_CHANGED');
            if(!capability.ok)return failure(capability.code);
            result=null;
          }
        }
        if(!result)result=await adapter.reserve(owner,clone(request),base);
        if(!valid())return failure('ACCOUNT_CHANGED');
        if(!result.ok)return {...result,...failure(result.code)};
        const actual=result.envelope.data.sesionActiva;
        // Primer envío: no aceptar otro plan. Recuperación: prevalece el estado real del servidor.
        if(!reused && request.slot==='especial' && !equal(actual.day,request.specialDay))return failure('DIVERGENT_RESERVATION');
        const saved=await cache.put({version:1,ownerId:owner,base:clone(result.envelope),draft:clone(result.envelope.data),pending:false,updatedAt:now()},row.localVersion);
        if(!valid())return failure('ACCOUNT_CHANGED');
        if(saved.conflict)return failure('LOCAL_CONFLICT');
        return {...result,outcome:reused?'recovered':'confirmed',ownerId:owner,request:clone(request),pending:false};
      }catch(e){return failure('LOCAL_STORAGE_ERROR');}
    }
    function start(owner,base,day,slot,online,recover=false){
      // Capturar antes del primer await. No retener objetos editables del llamador.
      const epoch=identity(),snapshot=day?clone(day):null,key={day:snapshot,slot,recover};
      const previous=flights.get(owner);
      if(previous)return previous.epoch===epoch && equal(previous.key,key)?previous.task:
        Promise.resolve({ok:false,code:'START_IN_PROGRESS',outcome:'conflict'});
      const task=run(owner,base?clone(base):null,snapshot,slot,online,recover,now(),epoch).finally(()=>{
        if(flights.get(owner)?.task===task)flights.delete(owner);
      });
      flights.set(owner,{key,epoch,task});return task;
    }
    return {start,recover:(owner,base,online)=>start(owner,base,null,null,online,true)};
  }
  root.VodaFitLifecycle=Object.freeze({localDate,validTimeline,pending,elapsed,clock,finish,createAdapter,createController});
})(window);
