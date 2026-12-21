import test from "node:test";
import assert from "node:assert/strict";
import { writeFile, access } from "node:fs/promises";
import { join } from "node:path";
import { localConfig,localTranscribe,localAnalyse,briefKeys } from "../server/local-ai.mjs";
test("local AI off by default and requires locally downloaded model",()=>{
 assert.equal(localConfig({}),null);
 assert.throws(()=>localConfig({CRM_LOCAL_AI:"enabled"}));
 assert.equal(localConfig({CRM_LOCAL_AI:"enabled",CRM_WHISPER_MODEL:"/models/small.pt"}).model,"qwen2.5:3b");
});
test("Whisper adapter uses argv not shell, cleans temp data and preserves Kannada",async()=>{
 let dir;
 const result=await localTranscribe({executable:"whisper",whisper:"/models/small.pt"},new Uint8Array(64),{ext:"wav"},async(bin,args)=>{
  assert.equal(bin,"whisper");dir=args[args.indexOf("--output_dir")+1];
  assert.equal(args[args.indexOf("--model")+1],"/models/small.pt");
  await writeFile(join(dir,"call.txt"),"ನಾಳೆ call ಮಾಡಿ");
 });
 assert.equal(result,"ನಾಳೆ call ಮಾಡಿ");
 await assert.rejects(access(dir));
});
test("local model only contacts loopback, validates output and checks evidence",async()=>{
 const brief=Object.fromEntries(briefKeys.map(k=>[k,""]));brief.summary="Customer requests website";brief.evidence="invented";
 const got=await localAnalyse({model:"qwen2.5:3b"},"website",async(url,req)=>{
  assert.equal(url,"http://127.0.0.1:11434/api/chat");
  assert.equal(req.redirect,"error");
  assert.equal(JSON.parse(req.body).stream,false);
  return Response.json({message:{content:JSON.stringify(brief)}});
 });
 assert.equal(got.evidence,"");
 await assert.rejects(localAnalyse({model:"x"},"test",async()=>Response.json({message:{content:"{}"}})),/Invalid AI response/);
});
test("local AI refuses overlapping requests and recovers from errors",async()=>{
 let resolve;
 const pending=localAnalyse({model:"x"},"test",()=>new Promise(r=>{resolve=r}));
 await new Promise(r=>setImmediate(r));
 assert.throws(()=>localAnalyse({model:"x"},"test"),/busy/);
 resolve(new Response("",{status:500}));
 await assert.rejects(pending,/unavailable/);
 await assert.rejects(localAnalyse({model:"x"},"test",async()=>{throw Error("offline")}),/failed/);
});
