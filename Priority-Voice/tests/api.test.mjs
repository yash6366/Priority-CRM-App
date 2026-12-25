import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../dist/server/index.js';
const db=new DatabaseSync(':memory:');
db.exec(readFileSync('drizzle/0000_priority_voice.sql','utf8'));
db.exec('PRAGMA foreign_keys=ON');
class D1{
 prepare(sql){return this.statement(sql,[]);}
 statement(sql,args){const self=this;return {bind(...v){return self.statement(sql,v)},async all(){return {results:db.prepare(sql).all(...args)}},async first(){return db.prepare(sql).get(...args)},async run(){return {meta:{changes:Number(db.prepare(sql).run(...args).changes)}}}}}
 async batch(items){db.exec('BEGIN');try{const result=[];for(const v of items)result.push(await v.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}
}
const files=new Map();
const env={DB:new D1(),BUCKET:{async put(k,stream){files.set(k,await new Response(stream).arrayBuffer())},async get(k){return files.has(k)?{body:files.get(k)}:null},async delete(k){files.delete(k)}}};
const origin='https://private.test';
const request=(path,actor='owner-a',method='GET',data,extra={})=>{
 const headers={origin,...extra};if(actor)headers['oai-authenticated-user-id']=actor;
 if(data!==undefined&&!(data instanceof FormData))headers['content-type']='application/json';
 return worker.fetch(new Request(origin+path,{method,headers,body:data===undefined?undefined:data instanceof FormData?data:JSON.stringify(data)}),env);
};
const agent={name:'Mira',faq:'Company information',question:'How can I help?',language:'Auto',transfer:true,open:{Kannada:'Hello',Hindi:'Hello',English:'Hello'}};
const w={name:'Agency',agents:[agent],campaigns:[{name:'Campaign',source:'Website',agent:0,from:'10:00',to:'19:00',retries:1,gap:30,clock:600,leads:[{name:'Sample',lang:1,target:'hot',consent:true,state:'wait',tries:0}],logs:[]}],active:0,blocked:[]};
let a,b,rec;
const contact={id:crypto.randomUUID(),name:'Sample',phone:'+919000000000',language:'English',stage:'New',notes:'',consent:true,consentNote:'Approved test',recordConsent:false,recordNote:''};
test('worker API: authenticated, persistent, isolated and consent-gated',async t=>{
 await t.test('anonymous and CSRF blocked',async()=>{assert.equal((await request('/api/workspaces',null)).status,401);assert.equal((await request('/api/workspaces','owner-a','POST',w,{origin:'https://evil.test'})).status,403);});
 await t.test('create two isolated tenants',async()=>{let r=await request('/api/workspaces','owner-a','POST',w);assert.equal(r.status,201);a=(await r.json()).workspace; r=await request('/api/workspaces','owner-b','POST',{...w,name:'Client'});assert.equal(r.status,201);b=(await r.json()).workspace;assert.notEqual(a.id,b.id);});
 await t.test('list only own and reject cross-tenant mutations',async()=>{const r=await request('/api/workspaces','owner-a');assert.deepEqual((await r.json()).workspaces.map(x=>x.id),[a.id]);assert.equal((await request('/api/workspaces/'+b.id,'owner-a','PUT',b)).status,404);assert.equal((await request('/api/workspaces/'+b.id+'/recordings','owner-a')).status,404);});
 await t.test('durable update and stale revision rejection',async()=>{a.contacts=[contact];let r=await request('/api/workspaces/'+a.id,'owner-a','PUT',a);assert.equal(r.status,200);assert.equal((await request('/api/workspaces/'+a.id,'owner-a','PUT',a)).status,409);a.revision=(await r.json()).revision;const saved=(await (await request('/api/workspaces')).json()).workspaces[0];assert.equal(saved.contacts[0].phone,contact.phone);});
 await t.test('invalid payload rejected',async()=>{assert.equal((await request('/api/workspaces/'+a.id,'owner-a','PUT',{...a,agents:[]})).status,400);});
 function upload(){const f=new FormData();f.set('contact',contact.id);f.set('confirmed','yes');f.set('file',new Blob(['audio-test'],{type:'audio/wav'}),'sample.wav');return f;}
 await t.test('recording blocked without explicit consent',async()=>{assert.equal((await request('/api/workspaces/'+a.id+'/recordings','owner-a','POST',upload())).status,403);});
 await t.test('consented audio upload, list, private download and delete',async()=>{a.contacts[0].recordConsent=true;a.contacts[0].recordNote='Consent specific to this sample';let r=await request('/api/workspaces/'+a.id,'owner-a','PUT',a);assert.equal(r.status,200);a.revision=(await r.json()).revision;r=await request('/api/workspaces/'+a.id+'/recordings','owner-a','POST',upload());assert.equal(r.status,201);rec=(await r.json()).id;let list=await (await request('/api/workspaces/'+a.id+'/recordings')).json();assert.equal(list.recordings.length,1);assert.equal(list.recordings[0].consent_note,a.contacts[0].recordNote);assert.equal((await request('/api/workspaces/'+a.id+'/recordings/'+rec,'owner-b')).status,404);assert.equal(await (await request('/api/workspaces/'+a.id+'/recordings/'+rec)).text(),'audio-test');assert.equal((await request('/api/workspaces/'+a.id+'/recordings/'+rec,'owner-a','DELETE')).status,200);assert.equal(files.size,0);});
 await t.test('paid test blocked, audit scoped',async()=>{assert.equal((await request('/api/workspaces/'+a.id+'/provider-test','owner-a','POST',{confirm:'AUTHORIZE ONE PAID TEST',id:crypto.randomUUID()})).status,503);const audit=await (await request('/api/workspaces/'+a.id+'/audit')).json();assert.ok(audit.events.some(e=>e.action==='recording.uploaded'));assert.equal((await request('/api/workspaces/'+a.id+'/audit','owner-b')).status,404);});
 await t.test('static assets and unknown routes',async()=>{const r=await request('/');assert.equal(r.status,200);assert.match(await r.text(),/Priority Voice/);assert.equal((await request('/app.js')).status,200);assert.equal((await request('/does-not-exist')).status,404);});
});
