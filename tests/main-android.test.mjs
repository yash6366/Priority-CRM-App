import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createHash, randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { openStorage } from "../server/storage.mjs";
import { accounts } from "../server/accounts.mjs";
import { webServer } from "../server/http.mjs";
import { MAX, analyse, keys as agentKeys } from "../server/agent.mjs";
import { briefKeys } from "../server/local-ai.mjs";

async function fixture(t, localAI = null, external = false, aiKey = undefined) {
  const pg = new PGlite();
  await pg.waitReady;
  // Same production migration, SQL translator, auth and persistence handlers;
  // single isolated embedded PostgreSQL engine, not Neon or cloud credentials.
  const query = async (input, params = []) => {
    const {text,values} = typeof input==="string"?{text:input,values:params}:input;
    const r=await pg.query(text,values);
    return {rows:r.rows,rowCount:r.affectedRows ?? r.rows.length};
  };
  const pool={query,connect:async()=>({query,release(){}}),end:()=>pg.close()};
  const storage=await openStorage({poolOverride:pool});
  storage.CHANNEL_KEY=randomBytes(32).toString("base64");
  const auth=accounts(storage,{business:"QA business",workflows:[]});
  const origin="https://crm.test";
  const server=webServer({storage,auth,origin,localAI,external,aiKey});
  server.listen(0,"127.0.0.1");await once(server,"listening");
  t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await storage.close()});
  const port=server.address().port;
  const http=await import("node:http");
  let cookie="";
  const request=(path,body,headers={})=>new Promise((resolve,reject)=>{
    const binary=Buffer.isBuffer(body);
    const req=http.request({hostname:"127.0.0.1",port,path,method:"POST",headers:{host:"crm.test",origin,"x-priority":"1",cookie,"content-type":binary?"application/octet-stream":"application/json",...headers}},async res=>{
      const chunks=[];for await(const x of res)chunks.push(x);const raw=Buffer.concat(chunks);
      if(res.headers["set-cookie"])cookie=res.headers["set-cookie"][0].split(";")[0];
      resolve({code:res.statusCode,body:res.headers["content-type"]?.startsWith("application/json")?JSON.parse(raw):raw,headers:res.headers});
    });
    req.on("error",reject);req.end(binary?body:JSON.stringify(body));
  });
  const password="test-password-12345";
  const setup=await request("/api/auth",{action:"setup",name:"QA business",owner:"Test owner",email:"qa@example.invalid",services:["Repairs"],password});
  assert.equal(setup.code,200,JSON.stringify(setup.body));assert.match(setup.headers["set-cookie"][0],/__Host-crm=.*HttpOnly.*Secure/);
  return {request,crm:x=>request("/api/crm",x),voice:x=>request("/api/voice",x),password,storage};
}
test("shared database rate limiter is atomic across caller instances and resets its window",async t=>{
  const {storage}=await fixture(t);
  const at=1_900_000_000_000;
  const concurrent=await Promise.all(Array.from({length:8},()=>storage.consumeRateLimit("qa-client",3,60_000,at)));
  assert.equal(concurrent.filter(Boolean).length,3);
  assert.equal(await storage.consumeRateLimit("qa-client",3,60_000,at+60_000),true);
});
const lead={kind:"lead",id:"android-lead",name:"Android test",phone:"9876543210",service:"Repairs",channel:"Other",stage:"New",owner:"me",value:0,permission:"Unknown"};
test("native HTTPS API contract, PostgreSQL migrations, offline create and revision protection",async t=>{
  const {request,crm,password}=await fixture(t);
  const login=await request("/api/auth",{action:"login",email:"qa@example.invalid",password});assert.equal(login.code,200);
  const status=await request("/api/auth",{action:"status"});
  assert.equal(status.body.user.email,"qa@example.invalid");assert.ok(status.body.user.userId);assert.equal(status.body.maxAudioBytes,MAX);
  assert.equal(status.body.external,false);assert.equal(status.body.localAI,false);assert.equal(status.body.cloudAI,false);
  const initial=await crm({op:"load"});assert.equal(initial.code,200);assert.equal(initial.body.records[0].kind,"profile");
  const created=await crm({op:"save",data:lead});assert.equal(created.code,200,JSON.stringify(created.body));assert.equal(created.body.saved[0].rev,1);
  const other=await crm({op:"save",data:{...lead,id:"android-lead-other",phone:"9876543211",name:"Second lead"}});assert.equal(other.code,200,JSON.stringify(other.body));
  assert.equal((await crm({op:"save",data:{...other.body.saved[0],phone:lead.phone}})).code,400);
  assert.equal((await crm({op:"save",data:lead})).code,400);
  const updated=await crm({op:"save",data:{...created.body.saved[0],stage:"Qualified"}});assert.equal(updated.code,200);assert.equal(updated.body.saved[0].rev,2);
  assert.equal((await crm({op:"save",data:{...created.body.saved[0],stage:"Lost"}})).code,400);
  assert.equal((await crm({op:"load"})).body.records.find(r=>r.id===lead.id).stage,"Qualified");
  const task=await crm({op:"save",data:{id:"android-task",kind:"task",lead:lead.id,title:"Callback",due:Date.now()+10000,done:false,owner:"me"}});
  assert.equal(task.code,200,JSON.stringify(task.body));
  await request("/api/auth",{action:"logout"});assert.equal((await crm({op:"load"})).code,401);
});
test("Android incremental sync resets safely, returns changed records and deletion tombstones",async t=>{
  const {request,crm,password}=await fixture(t);
  assert.equal((await request("/api/auth",{action:"login",email:"qa@example.invalid",password})).code,200);
  const first=await crm({op:"android_sync"});
  assert.equal(first.code,200,JSON.stringify(first.body));assert.equal(first.body.reset,true);assert.ok(first.body.cursor);
  const saved=await crm({op:"save",data:{...lead,id:"sync-lead"}});assert.equal(saved.code,200,JSON.stringify(saved.body));
  const task=await crm({op:"save",data:{id:"sync-task",kind:"task",lead:"sync-lead",title:"Remove for tombstone",due:Date.now()+10000,done:false,owner:"me"}});assert.equal(task.code,200,JSON.stringify(task.body));
  const created=await crm({op:"android_sync",cursor:first.body.cursor});
  assert.equal(created.code,200,JSON.stringify(created.body));assert.equal(created.body.reset,false);
  assert.equal(created.body.records.find(r=>r.id==="sync-lead").rev,1);
  const edited=await crm({op:"save",data:{...saved.body.saved[0],stage:"Qualified"}});assert.equal(edited.code,200,JSON.stringify(edited.body));
  const update=await crm({op:"android_sync",cursor:created.body.cursor});assert.equal(update.body.records.find(r=>r.id==="sync-lead").stage,"Qualified");
  const deletion=await crm({op:"remove",id:"sync-task",rev:task.body.saved[0].rev});assert.equal(deletion.code,200,JSON.stringify(deletion.body));
  const removed=await crm({op:"android_sync",cursor:update.body.cursor});assert.ok(removed.body.removed.includes("sync-task"));
  const invalid=await crm({op:"android_sync",cursor:removed.body.cursor+"x"});assert.equal(invalid.body.reset,true);
});
test("native call record upload consent, 4 MB cap, fingerprint, playback, local AI gate",async t=>{
  const {request,crm,voice}=await fixture(t,{model:"mock",whisper:"/models/test.pt"});
  assert.equal((await request("/api/auth",{action:"status"})).body.localAI,true);
  assert.equal((await crm({op:"load"})).body.user.localAI,true);
  await crm({op:"save",data:lead});
  const saved=await crm({op:"save",data:{kind:"call",id:"android-call",lead:lead.id,outcome:"Connected",direction:"Outgoing",minutes:1,note:"QA"}});
  assert.equal(saved.code,200,JSON.stringify(saved.body));
  const id="android-call",path="/api/voice?call="+id+"&v=0&ext=wav";
  const audio=Buffer.from("RIFF    WAVEfmt "+" ".repeat(120));
  assert.equal((await request(path,audio)).code,400);
  assert.equal((await request(path,Buffer.alloc(MAX+1),{"x-confirmed":"yes","content-length":MAX+1})).code,413);
  const stored=await request(path,audio,{"x-confirmed":"yes"});assert.equal(stored.code,200,JSON.stringify(stored.body));
  assert.equal(stored.body.audio.sha256,createHash("sha256").update(audio).digest("hex"));assert.equal(stored.body.audio.key,undefined);
  assert.deepEqual((await voice({action:"audio",id,version:1})).body,audio);
  assert.equal((await voice({action:"text",id,version:1,text:"ನಾಳೆ call ಮಾಡಿ",consent:true})).code,200);
  let count=0;t.mock.method(globalThis,"fetch",async url=>{count++;assert.equal(url,"http://127.0.0.1:11434/api/chat");const b=Object.fromEntries(briefKeys.map(k=>[k,""]));b.summary="Callback tomorrow";b.evidence="ನಾಳೆ call ಮಾಡಿ";return Response.json({message:{content:JSON.stringify(b)}})});
  const op={action:"localAnalyse",id,version:2,nonce:"android-local-12345"};
  assert.equal((await voice(op)).code,400);assert.equal(count,0);
  const response=await voice({...op,consent:true});assert.equal(response.code,200,JSON.stringify(response.body));assert.equal(response.body.brief.summary,"Callback tomorrow");assert.equal(count,1);
  assert.equal((await voice({...op,consent:true})).code,400);assert.equal(count,1);
  assert.equal((await voice({action:"approve",id,version:3})).body.reviewed,true);
  assert.equal((await voice({action:"analyse",id,version:4,consent:true})).code,400);
  assert.equal((await voice({action:"erase",id,version:4,confirm:true})).code,200);
  assert.equal((await voice({action:"audio",id,version:5})).code,400);
});
test("local AI disabled by default and external services remain disconnected",async t=>{
  const {voice,crm}=await fixture(t);
  for(const action of ["localAnalyse","localTranscribe","analyse","transcribe","connect","dial"])assert.match((await voice({action})).body.error,/disabled/);
  assert.match((await crm({op:"connect"})).body.error,/disabled/);
});
test("workflow editor and native stage update share one PostgreSQL record",async t=>{
  const {crm}=await fixture(t);
  const {readFile}=await import("node:fs/promises");
  const config=JSON.parse(await readFile(new URL("../workflow-templates/00-blank-workflow.json",import.meta.url),"utf8"));
  const board=await crm({op:"studio",data:{id:"android-workflow",kind:"workflow",config}});
  assert.equal(board.code,200,JSON.stringify(board.body));
  const item=await crm({op:"studio",data:{id:"android-order",kind:"workitem",board:"android-workflow",title:"Sample order",contact:"Customer",stage:config.stages[0],due:null,amount:0,values:{},lead:"",owner:"me"}});
  assert.equal(item.code,200,JSON.stringify(item.body));
  const change=await crm({op:"studio",data:{...item.body.saved[0],stage:config.stages[1]}});
  assert.equal(change.code,200,JSON.stringify(change.body));
  assert.equal((await crm({op:"load"})).body.records.find(r=>r.id==="android-order").stage,config.stages[1]);
  assert.equal((await crm({op:"studio",data:{...item.body.saved[0],stage:config.stages[1]}})).code,400);
});
test("native staff authentication and disabled account handling",async t=>{
  const {crm,request}=await fixture(t);
  const login=await request("/api/auth",{action:"status"});assert.equal(login.body.user.owner,true);
  const owner=await request("/api/auth",{action:"login",email:"qa@example.invalid",password:"test-password-12345"});
  const ownerCookie=owner.headers["set-cookie"][0].split(";")[0];
  const staff=await crm({op:"save",data:{id:"android-staff",kind:"member",name:"Staff",email:"staff@example.invalid",role:"Sales",enabled:true}});
  assert.equal(staff.code,200,JSON.stringify(staff.body));
  const invite=await request("/api/auth",{action:"issue",id:"android-staff"});assert.equal(invite.code,200);
  const activated=await request("/api/auth",{action:"activate",code:invite.body.code,email:"staff@example.invalid",password:"staff-password-12345"});assert.equal(activated.code,200,JSON.stringify(activated.body));
  const state=await crm({op:"load"});assert.equal(state.body.user.owner,false);
  const staffCookie=(activated.headers["set-cookie"][0].split(";")[0]);
  assert.equal((await crm({op:"studio",data:{id:"not-owner",kind:"workflow"}})).code,400);
  const disabled=await request("/api/crm",{op:"save",data:{...staff.body.saved[0],enabled:false}},{cookie:ownerCookie});
  assert.equal(disabled.code,200,JSON.stringify(disabled.body));
  assert.equal((await crm({op:"load"})).code,401);
  const reenabled=await request("/api/crm",{op:"save",data:{...disabled.body.saved[0],enabled:true}},{cookie:ownerCookie});
  assert.equal(reenabled.code,200,JSON.stringify(reenabled.body));
  assert.equal((await request("/api/crm",{op:"load"},{cookie:staffCookie})).code,401);
});
test("native social drafts work while integrations disabled and publishing is blocked",async t=>{
  const {crm}=await fixture(t);
  const p=await crm({op:"save",data:{id:"post-offline",kind:"post",channel:"Facebook",body:"Test draft",image:"",due:null}});
  assert.equal(p.code,200,JSON.stringify(p.body));
  assert.equal((await crm({op:"load"})).body.records.find(r=>r.id==="post-offline").body,"Test draft");
  assert.match((await crm({op:"publish",id:"post-offline",rev:1,channel:"Facebook",account:"12345"})).body.error,/disabled/);
});
test("mock Meta approved WhatsApp template, Facebook post, duplicate-send protection; no live services",async t=>{
  const {crm}=await fixture(t,null,true);
  let sends=0,posts=0;
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    const u=new URL(url);assert.equal(u.hostname,"graph.facebook.com");
    if(u.pathname.endsWith("/12345"))return Response.json({id:"12345",display_phone_number:"TEST NUMBER",verified_name:"Mock business"});
    if(u.pathname.endsWith("/12345/messages")){sends++;const b=JSON.parse(opts.body);assert.equal(b.type,"template");assert.equal(b.template.name,"approved_test");return Response.json({messages:[{id:"mock-message"}]});}
    if(u.pathname.endsWith("/me"))return Response.json({id:"54321",name:"Mock Facebook Page"});
    if(u.pathname.endsWith("/54321/feed")){posts++;return Response.json({id:"mock-post"});}
    throw Error("Unexpected mock request: "+u.pathname);
  });
  for(const [channel,asset] of [["WhatsApp","12345"],["Facebook","54321"]]){
    const res=await crm({op:"connect",data:{channel,asset,token:"mock-not-a-real-token-1234"}});
    assert.equal(res.code,200,JSON.stringify(res.body));
  }
  const l=await crm({op:"save",data:{...lead,channel:"WhatsApp",permission:"Opted in"}});
  assert.equal(l.code,200);
  const send={op:"send",id:lead.id,rev:1,channel:"WhatsApp",account:"12345",nonce:"native-test-send",data:{body:"",template:"approved_test",language:"en",parameters:[]}};
  assert.equal((await crm(send)).code,200);assert.equal(sends,1);
  assert.equal((await crm(send)).code,400);assert.equal(sends,1);
  const optOut=await crm({op:"save",data:{...l.body.saved[0],permission:"Opted out"}});assert.equal(optOut.code,200);
  assert.equal((await crm({...send,rev:2,nonce:"native-optout-test"})).code,400);assert.equal(sends,1);
  const draft=await crm({op:"save",data:{kind:"post",id:"post-qa",channel:"Facebook",body:"Mock draft",image:"",due:null}});
  assert.equal(draft.code,200);
  const pub={op:"publish",id:"post-qa",rev:1,channel:"Facebook",account:"54321"};
  assert.equal((await crm(pub)).code,200);assert.equal(posts,1);
  assert.equal((await crm(pub)).code,400);assert.equal(posts,1);
  assert.ok((await crm({op:"load"})).body.records.find(r=>r.id==="post-qa").published);
});
test("mock optional cloud AI gate and transcript analysis requires explicit consent",async t=>{
  const {request,crm,voice}=await fixture(t,null,true,"mock-openai-key");
  assert.equal((await request("/api/auth",{action:"status"})).body.cloudAI,true);
  await crm({op:"save",data:lead});
  await crm({op:"save",data:{kind:"call",id:"cloud-call",lead:lead.id,outcome:"Connected",direction:"Outgoing",minutes:1,note:"QA"}});
  assert.equal((await voice({action:"text",id:"cloud-call",version:0,text:"Call tomorrow",consent:true})).code,200);
  let n=0;
  t.mock.method(globalThis,"fetch",async(url)=>{
    n++;assert.match(url,/^https:\/\/api\.openai\.com\//);
    const b=Object.fromEntries(briefKeys.map(k=>[k,""]));b.summary="Call tomorrow";b.evidence="Call tomorrow";
    return Response.json({output:[{content:[{type:"output_text",text:JSON.stringify(b)}]}],status:"completed"});
  });
  const review={action:"analyse",id:"cloud-call",version:1,nonce:"cloud-review-test"};
  assert.equal((await voice(review)).code,400);assert.equal(n,0);
  const result=await voice({...review,consent:true});assert.equal(result.code,200,JSON.stringify(result.body));assert.equal(n,1);assert.equal(result.body.brief.summary,"Call tomorrow");
});
test("Neon AI Gateway handles text analysis through its Responses endpoint",async t=>{
  const brief=Object.fromEntries(agentKeys.map(k=>[k,""]));
  brief.summary="Customer requests a callback";
  brief.evidence="Please call tomorrow";
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    assert.equal(url,"https://branch-api.ai.example/openai/v1/responses");
    assert.equal(options.headers.Authorization,"Bearer test-neon-token");
    assert.equal(JSON.parse(options.body).model,"gpt-5.4-mini");
    return Response.json({status:"completed",output:[{content:[{type:"output_text",text:JSON.stringify(brief)}]}]});
  });
  const result=await analyse({
    NEON_AI_GATEWAY_BASE_URL:"https://branch-api.ai.example/",
    NEON_AI_GATEWAY_TOKEN:"test-neon-token",
  },"Please call tomorrow about the quote.");
  assert.equal(result.summary,"Customer requests a callback");
  assert.equal(result.evidence,"Please call tomorrow");
});
test("authenticated CRM sessions receive sealed Realtime queries",async t=>{
  const previous={
    DATABASE_URL:process.env.DATABASE_URL,
    NEON_REALTIME_SECRET:process.env.NEON_REALTIME_SECRET,
    NEON_REALTIME_URL:process.env.NEON_REALTIME_URL,
  };
  process.env.DATABASE_URL="postgres://localhost/neondb";
  process.env.NEON_REALTIME_SECRET="nrt_live_1"+randomBytes(32).toString("base64url");
  process.env.NEON_REALTIME_URL="wss://realtime.example";
  try{
    const {crm}=await fixture(t);
    const result=await crm({op:"live"});
    assert.equal(result.code,200,JSON.stringify(result.body));
    assert.equal(result.body.url,"wss://realtime.example");
    assert.ok(result.body.capability);
    assert.ok(result.body.expiresAt>Date.now());
  }finally{
    for(const [key,value] of Object.entries(previous)){
      if(value===undefined)delete process.env[key];
      else process.env[key]=value;
    }
  }
});
