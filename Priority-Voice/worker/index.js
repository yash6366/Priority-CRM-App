const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
const error=(status,message)=>json({error:message},status);
const now=()=>new Date().toISOString(), uid=()=>crypto.randomUUID();
const phone=/^\+[1-9]\d{7,14}$/;
const short=(x,max=200)=>typeof x==='string'&&x.length<=max;
const safeId=x=>typeof x==='string'&&/^[a-f0-9-]{36}$/.test(x);
const checked=x=>Array.isArray(x);
const langs=['Kannada','English','Hindi','Auto'];
const outcomes=['wait','on','hot','book','call','stop','miss','handoff','retry','skip','done','declined'];
const validText=(x,max)=>short(x,max)&&x.trim().length>0;
function validWorkspace(w){
 if(!w||!validText(w.name,100)||!checked(w.agents)||w.agents.length<1||w.agents.length>100||!checked(w.campaigns)||w.campaigns.length>100||!checked(w.blocked)||w.blocked.some(x=>!short(x,200)))return false;
 if(!Number.isInteger(w.active)||w.active<0||w.active>=Math.max(1,w.campaigns.length))return false;
 if(w.agents.some(a=>!a||!validText(a.name,100)||!short(a.faq,2000)||!short(a.question,1000)||!langs.includes(a.language)||typeof a.transfer!=='boolean'||!a.open||langs.slice(0,3).some(l=>!short(a.open[l],2000))))return false;
 const route=x=>x===undefined||x==='off'||x==='same'||(String(x).match(/^\d+$/)&&+x<w.agents.length);
 if(!route(w.fallback)||w.fallback==='same')return false;
 for(const c of w.campaigns){
  if(!c||!validText(c.name,150)||!short(c.source,100)||!Number.isInteger(c.agent)||!w.agents[c.agent]||!route(c.route)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(c.from)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(c.to)||c.from>=c.to||!Number.isInteger(c.retries)||c.retries<0||c.retries>5||!Number.isInteger(c.gap)||c.gap<1||c.gap>180||!Number.isFinite(c.clock)||c.clock<0||!checked(c.leads)||!checked(c.logs)||c.leads.length>2000||c.logs.length>10000)return false;
  if(c.leads.some(l=>!l||!validText(l.name,100)||!Number.isInteger(l.lang)||l.lang<0||l.lang>2||!outcomes.includes(l.state)||!['hot','call','book','handoff','miss','stop'].includes(l.target)||typeof l.consent!=='boolean'||!Number.isInteger(l.tries)||l.tries<0||(l.actualLanguage!==undefined&&!langs.slice(0,3).includes(l.actualLanguage))))return false;
  if(c.logs.some(l=>!l||!validText(l.name,100)||!validText(l.agent,100)||!short(l.campaign,150)||!short(l.step,500)||!langs.slice(0,3).includes(l.lang)||!outcomes.includes(l.state)||!Number.isFinite(l.when)||!Number.isInteger(l.seq)||!Number.isInteger(l.index)||!c.leads[l.index]||!checked(l.turns)||l.turns.length>20||l.turns.some(t=>!short(t,4000))))return false;
 }
 const contacts=w.contacts??[],bills=w.bills??[];
 if(!checked(contacts)||contacts.length>2000||new Set(contacts.map(c=>c.id)).size!==contacts.length||contacts.some(c=>!c||!safeId(c.id)||!validText(c.name,100)||!phone.test(c.phone)||!['New','Qualified','Follow-up','Won','Lost','Do not contact'].includes(c.stage)||!langs.slice(0,3).includes(c.language)||!short(c.notes,2000)||typeof c.consent!=='boolean'||!short(c.consentNote,500)||c.consent&&!c.consentNote.trim()||typeof c.recordConsent!=='boolean'||!short(c.recordNote,500)||c.recordConsent&&!c.recordNote.trim()))return false;
 if(!checked(bills)||bills.length>500||bills.some(b=>!b||!safeId(b.id)||!validText(b.description,150)||!Number.isFinite(b.amount)||b.amount<0||b.amount>10000000||!['Draft','Issued','Paid','Void'].includes(b.status)||!short(b.date,40)))return false;
 return true;
}
function payload(w){const {id,revision,...rest}=w;return rest}
function workspace(row){return {...JSON.parse(row.payload),id:row.id,revision:row.revision}}
const audit=(db,id,actor,action)=>db.prepare('INSERT INTO audit (id,workspace_id,actor,action,created_at) VALUES (?,?,?,?,?)').bind(uid(),id,actor,action,now());
const providerReady=env=>env.PV_LIVE_TEST_APPROVED==='true'&&/^AC[a-fA-F0-9]{32}$/.test(env.TWILIO_ACCOUNT_SID||'')&&!!env.TWILIO_AUTH_TOKEN&&phone.test(env.TWILIO_FROM||'')&&phone.test(env.PV_APPROVED_TEST_NUMBER||'');
async function twilioTest(env){
 const body=new URLSearchParams({To:env.PV_APPROVED_TEST_NUMBER,From:env.TWILIO_FROM,Twiml:'<Response><Say>This is an authorized Priority Voice connectivity test. This call is not recorded.</Say><Hangup/></Response>',TimeLimit:'30',Timeout:'15'});
 const response=await fetch('https://api.twilio.com/2010-04-01/Accounts/'+env.TWILIO_ACCOUNT_SID+'/Calls.json',{method:'POST',headers:{authorization:'Basic '+btoa(env.TWILIO_ACCOUNT_SID+':'+env.TWILIO_AUTH_TOKEN),'content-type':'application/x-www-form-urlencoded'},body,signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw new Error('Provider rejected the test');
 const data=await response.json();if(!/^CA[a-fA-F0-9]{32}$/.test(data.sid||''))throw new Error('Unknown provider result');return data.sid;
}
async function api(request,env,url){
 const actor=request.headers.get('oai-authenticated-user-id');
 if(!actor)return error(401,'Sign in with ChatGPT to continue.');
 if(!env.DB)return error(503,'Persistent database unavailable.');
 const method=request.method,parts=url.pathname.split('/').filter(Boolean),db=env.DB;
 if(!['GET','HEAD'].includes(method)){const origin=request.headers.get('origin');if(origin!==url.origin)return error(403,'Invalid request origin.');}
 if(parts.length===2&&parts[1]==='session'&&method==='GET')return json({name:request.headers.get('oai-authenticated-user-email')||'Signed-in owner',liveTest:providerReady(env)});
 if(parts[1]!=='workspaces')return error(404,'Not found.');
 if(parts.length===2){
  if(method==='GET'){const {results}=await db.prepare('SELECT * FROM workspaces WHERE owner_id=? ORDER BY updated_at,id').bind(actor).all();return json({workspaces:results.map(workspace)});}
  if(method==='POST'){
   if(Number(request.headers.get('content-length')||0)>900000)return error(413,'Workspace too large.');
   const w=payload(await request.json());if(!validWorkspace(w))return error(400,'Invalid workspace.');
   const text=JSON.stringify(w);if(text.length>900000)return error(413,'Workspace too large.');
   const id=uid();await db.batch([db.prepare('INSERT INTO workspaces (id,owner_id,name,payload,updated_at) VALUES (?,?,?,?,?)').bind(id,actor,w.name,text,now()),audit(db,id,actor,'workspace.created')]);return json({workspace:{...w,id,revision:1}},201);
  }
  return error(405,'Method not allowed.');
 }
 const id=parts[2];if(!safeId(id))return error(404,'Workspace not found.');
 const row=await db.prepare('SELECT * FROM workspaces WHERE id=? AND owner_id=?').bind(id,actor).first();
 if(!row)return error(404,'Workspace not found.');
 const w=workspace(row);
 if(parts.length===3&&method==='PUT'){
  if(Number(request.headers.get('content-length')||0)>900000)return error(413,'Workspace too large.');
  const next=await request.json();const rev=next.revision,p=payload(next);if(!validWorkspace(p)||!Number.isInteger(rev))return error(400,'Invalid workspace.');
  const text=JSON.stringify(p);if(text.length>900000)return error(413,'Workspace too large.');
  const result=await db.prepare('UPDATE workspaces SET name=?,payload=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=? AND revision=?').bind(p.name,text,now(),id,actor,rev).run();
  if(!result.meta.changes)return error(409,'Workspace changed elsewhere. Reload before saving.');
  await audit(db,id,actor,'workspace.updated').run();return json({revision:rev+1});
 }
 if(parts[3]==='audit'&&method==='GET'){const {results}=await db.prepare('SELECT action,created_at FROM audit WHERE workspace_id=? ORDER BY created_at DESC LIMIT 50').bind(id).all();return json({events:results});}
 if(parts[3]==='recordings'){
  if(!env.BUCKET)return error(503,'Private file storage unavailable.');
  if(parts.length===4&&method==='GET'){const {results}=await db.prepare('SELECT id,contact_id,filename,mime,bytes,consent_note,created_at FROM recordings WHERE workspace_id=? ORDER BY created_at DESC').bind(id).all();return json({recordings:results});}
  if(parts.length===4&&method==='POST'){
   if(Number(request.headers.get('content-length')||0)>21000000)return error(413,'Maximum file size is 20 MB.');
   const data=await request.formData(),contact=(w.contacts||[]).find(c=>c.id===data.get('contact')),file=data.get('file');
   if(!contact?.recordConsent||!contact.recordNote.trim()||data.get('confirmed')!=='yes')return error(403,'Document recording consent before uploading.');
   if(!file||typeof file.arrayBuffer!=='function'||file.size<1||file.size>20000000||!['audio/mpeg','audio/wav','audio/x-wav','audio/mp4','audio/aac','audio/ogg','audio/webm','audio/m4a'].includes(file.type))return error(400,'Select a supported audio file under 20 MB.');
   const rec=uid(),key=id+'/'+rec,name=file.name.replace(/[^a-zA-Z0-9._-]/g,'_').slice(0,100)||'recording';
   await env.BUCKET.put(key,file.stream(),{httpMetadata:{contentType:file.type}});
   try{await db.batch([db.prepare('INSERT INTO recordings VALUES (?,?,?,?,?,?,?,?,?,?)').bind(rec,id,contact.id,key,name,file.type,file.size,contact.recordNote,now(),actor),audit(db,id,actor,'recording.uploaded')]);}catch(e){await env.BUCKET.delete(key);throw e;}
   return json({id:rec},201);
  }
  if(parts.length===5&&safeId(parts[4])){
   const rec=await db.prepare('SELECT * FROM recordings WHERE id=? AND workspace_id=?').bind(parts[4],id).first();if(!rec)return error(404,'Recording not found.');
   if(method==='GET'){const file=await env.BUCKET.get(rec.object_key);if(!file)return error(404,'File not found.');return new Response(file.body,{headers:{'content-type':'application/octet-stream','content-disposition':'attachment; filename="'+rec.filename+'"','cache-control':'no-store','x-content-type-options':'nosniff'}});}
   if(method==='DELETE'){await env.BUCKET.delete(rec.object_key);await db.batch([db.prepare('DELETE FROM recordings WHERE id=? AND workspace_id=?').bind(rec.id,id),audit(db,id,actor,'recording.deleted')]);return json({ok:true});}
  }
 }
 if(parts[3]==='provider-test'&&method==='POST'){
  if(!providerReady(env))return error(503,'Live tests are disabled. Provider setup and owner approval required.');
  const data=await request.json();if(data.confirm!=='AUTHORIZE ONE PAID TEST'||!safeId(data.id))return error(400,'Explicit test authorization required.');
  const contact=(w.contacts||[]).find(c=>c.phone===env.PV_APPROVED_TEST_NUMBER&&c.consent&&c.stage!=='Do not contact');if(!contact||(w.contacts||[]).some(c=>c.phone===env.PV_APPROVED_TEST_NUMBER&&c.stage==='Do not contact'))return error(403,'Approved test number needs documented call consent and must not be suppressed.');
  const existing=await db.prepare('SELECT id FROM provider_tests WHERE workspace_id=? AND created_at>?').bind(id,new Date(Date.now()-60000).toISOString()).first();if(existing)return error(429,'Wait one minute before another test.');
  try{await db.prepare('INSERT INTO provider_tests (id,workspace_id,created_at,status) VALUES (?,?,?,?)').bind(data.id,id,now(),'requested').run();}catch{return error(409,'Test already requested.');}
  try{const sid=await twilioTest(env);await db.prepare('UPDATE provider_tests SET status=?,provider_sid=? WHERE id=?').bind('accepted',sid,data.id).run();await audit(db,id,actor,'provider.test.accepted').run();return json({status:'accepted',sid});}
  catch{await db.prepare('UPDATE provider_tests SET status=? WHERE id=?').bind('unknown',data.id).run();return error(502,'Provider result unknown. Check provider dashboard before retrying.');}
 }
 return error(404,'Not found.');
}
export default {async fetch(request,env){
 const url=new URL(request.url);
 try{
  if(url.pathname.startsWith('/api/'))return await api(request,env,url);
  const file=url.pathname==='/'?'index.html':url.pathname.slice(1);const body=ASSETS[file];if(!['index.html','style.css','app.js'].includes(file)||!body)return error(404,'Not found.');
  return new Response(body,{headers:{'content-type':{'index.html':'text/html','style.css':'text/css','app.js':'text/javascript'}[file]+'; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'same-origin','content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; media-src 'self' blob:"}});
 }catch(e){console.error('Priority Voice request failed',e?.message);return error(500,'Request could not be completed.');}
}};
