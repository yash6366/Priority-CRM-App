'use strict';
const $=id=>document.getElementById(id), app=$('app'), dlg=$('modal');
const paths={
routing:'M12 20V4M5 20v-5l7-6 7 6v5M9 6l3-3 3 3M2 17l3 3 3-3m8 0 3 3 3-3',
usage:'M4 4h16v16H4zM8 8h8m-8 3h8m-8 0q8 1 5-3M8 11l6 6',
logo:'M3 10v4m4-9v14m5-17v20m5-16v12m4-9v6',
campaign:'M3 5h3m-3 7h3m-3 7h3M10 5h11m-11 7h7m-7 7h11',
agents:'M3 9v6m5-10v14m4-17v20m5-16v12m4-9v6',
calls:'M6 3h3l2 5-2.5 2.5a13 13 0 0 0 5 5L16 13l5 2v3q0 3-3 3A17 17 0 0 1 3 6q0-3 3-3',
booking:'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4m-8 7h2m4 0h2m-8 3h2',
report:'M3 4v17h18M8 16v-5m5 5V5m5 11V9',
world:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20',
chev:'m6 9 6 6 6-6',right:'m9 6 6 6-6 6',add:'M12 5v14M5 12h14',close:'M6 6l12 12M6 18 18 6',bars:'M3 6h18M3 12h18M3 18h18',
play:'M6 4l13 8-13 8z',pause:'M8 5v14m8-14v14',clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
tune:'M3 7h5m4 0h9M8 4h4v6H8zM3 17h11m4 0h3m-7-3h4v6h-4z',
hot:'M13 2c1 7-5 6-3 11-3-1-3-4-3-4-9 13 11 18 12 5 0-4-3-9-6-12Z',
people:'M12 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 21v-2q0-4 6-4t6 4v2M16 5q7 3 0 7m1 3q5 0 5 6',
info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v5m0-9v.5',
lab:'M9 3h6M10 3v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M8 14h8',
save:'M4 16v5h16v-5M12 3v13m-5-5 5 5 5-5',tick:'m5 13 4 4L20 6',org:'M4 21V4h11v17M2 21h20M15 9h5v12M8 8h3m-3 4h3m-3 4h3',
redo:'M3 4v6h6M4 10a9 9 0 1 1 2 9'
};
const icon=n=>`<svg aria-hidden="true" viewBox="0 0 24 24" fill="${n==='play'?'currentColor':'none'}" stroke="currentColor" stroke-width="${n==='logo'?2.9:1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[n]}"/></svg>`;
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
const btn=(action,label,ic='',cl='',attrs='')=>`<button type="button" class="${cl}" data-do="${action}" ${attrs}>${ic?icon(ic):''}${esc(label)}</button>`;
const av=(s,i=0)=>`<span aria-hidden="true" class="avatar ${['','hot','call','handoff'][i%4]}">${esc(s.split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase())}</span>`;
const langs=['Kannada','English','Hindi'];
const copy={
English:['Hi, I’m {agent}, the AI assistant at {business}. Is now a good time to talk about your enquiry?','Yes, I’d like to know more.','Could you call me tomorrow at four?','Sure. I’ll note a callback for tomorrow at 4 pm.','Could we meet tomorrow at 11?','I’ll request 11 am tomorrow. Our team will confirm the slot.','Please stop calling me.','Understood. I’ll remove you from future calls.','Could I talk to a person?','I’ll ask a team member to follow up.','Thanks. I’ll pass your enquiry to the team.','Yes, I’m interested. Please send the details.'],
Kannada:['ನಮಸ್ಕಾರ, ನಾನು {agent}, {business} ಇಂದ ಕರೆ ಮಾಡ್ತಿರೋ AI ಸಹಾಯಕಿ. ನಿಮ್ಮ ವಿಚಾರಣೆ ಬಗ್ಗೆ ಈಗ ಮಾತಾಡಬಹುದಾ?','ಹೌದು, ಸ್ವಲ್ಪ ಮಾಹಿತಿ ಬೇಕಿತ್ತು.','ನಾಳೆ ಸಂಜೆ ನಾಲ್ಕಕ್ಕೆ ಕರೆ ಮಾಡ್ತೀರಾ?','ಸರಿ, ನಾಳೆ ಸಂಜೆ ನಾಲ್ಕಕ್ಕೆ ಕರೆ ಮಾಡಲು ತಿಳಿಸುತ್ತೇನೆ.','ನಾಳೆ ಬೆಳಗ್ಗೆ ಹನ್ನೊಂದು ಗಂಟೆಗೆ ಭೇಟಿಯಾಗಬಹುದಾ?','ನಾಳೆ ಹನ್ನೊಂದು ಗಂಟೆಗೆ ಸಮಯ ಕೇಳುತ್ತೇನೆ. ನಮ್ಮ ತಂಡ ಖಚಿತಪಡಿಸುತ್ತದೆ.','ಇನ್ನು ನನಗೆ ಕರೆ ಮಾಡಬೇಡಿ.','ಸರಿ, ಇನ್ನು ನಿಮಗೆ ಕರೆ ಮಾಡುವುದಿಲ್ಲ.','ನಿಮ್ಮ ತಂಡದವರ ಜೊತೆ ಮಾತಾಡಬಹುದಾ?','ಖಂಡಿತ, ನಮ್ಮ ತಂಡದವರಿಗೆ ತಿಳಿಸುತ್ತೇನೆ.','ಧನ್ಯವಾದ, ನಮ್ಮ ತಂಡಕ್ಕೆ ನಿಮ್ಮ ವಿಚಾರಣೆ ತಿಳಿಸುತ್ತೇನೆ.','ಹೌದು, ಆಸಕ್ತಿ ಇದೆ. ವಿವರ ಕಳಿಸಿ.'],
Hindi:['नमस्ते, मैं {business} की एआई सहायक {agent} हूँ। क्या आपकी पूछताछ के बारे में अभी बात कर सकते हैं?','हाँ, मुझे जानकारी चाहिए।','कल शाम चार बजे कॉल कर सकते हैं?','जी, कल शाम चार बजे कॉल के लिए नोट कर रही हूँ।','क्या कल सुबह ग्यारह बजे मिल सकते हैं?','कल ग्यारह बजे के लिए अनुरोध दर्ज कर रही हूँ। हमारी टीम पुष्टि करेगी।','मुझे दोबारा कॉल मत कीजिए।','जी, आपको दोबारा कॉल नहीं किया जाएगा।','क्या किसी व्यक्ति से बात हो सकती है?','मैं टीम को आपसे संपर्क करने को कहूँगी।','धन्यवाद, हमारी टीम आपसे संपर्क करेगी।','हाँ, कृपया जानकारी भेजिए।']
};
const states={wait:'Queued',on:'Simulating',hot:'Hot lead',book:'Booking requested',call:'Callback',stop:'Opted out',miss:'No answer',handoff:'Human requested',retry:'Retry due',skip:'No consent',done:'Booked',declined:'Slot declined'};
const steps={wait:'Awaiting simulation',on:'In conversation',hot:'Send details',book:'Review time',call:'Schedule follow-up',stop:'Do not call',miss:'Attempts exhausted',handoff:'Assign to team',retry:'Retry later',skip:'Skipped',done:'Confirmed',declined:'Offer a new slot'};
const results=['hot','call','book','handoff','miss','stop'];
const makeAgent=(name,faq)=>({name,faq,language:'Auto',open:Object.fromEntries(langs.map(l=>[l,copy[l][0]])),question:'What are you looking for?',transfer:true});
const sample=(name,lang,target,consent=true)=>({name,lang,target,consent,state:'wait',tries:0});
function campaign(name,source,leads=[],agent=0){return {name,source,agent,from:'10:00',to:'19:00',retries:1,gap:30,clock:600,leads,logs:[]}}
function space(name,agent,faq){return {name,agents:[makeAgent(agent,faq)],campaigns:[],active:0,blocked:[]}}
function seed(){
 const p=space('Priority Ads Agency','Kavya','We help businesses with Meta Ads, Google Ads and website development.');
 const d=space('Willow Dental','Mira','We offer dental check-ups and cleaning appointments.');
 p.campaigns.push(campaign('Meta Ads enquiries','Facebook Lead Ads',[sample('Ananya Rao',0,'hot'),sample('Rohit Jain',2,'call'),sample('Nisha K',1,'book'),sample('Sanjay Gowda',0,'handoff'),sample('Priya Shah',2,'miss'),sample('Kiran M',0,'stop'),sample('Leena Das',1,'hot'),sample('Dev Kumar',1,'call',false)]),
 campaign('Website enquiries','Website',[sample('Manoj Bhat',0,'book'),sample('Isha Sharma',1,'call'),sample('Suraj S',2,'hot')]));
 d.campaigns.push(campaign('Check-up bookings','Website',[sample('Aditi Das',1,'book'),sample('Ravi S',0,'hot'),sample('Devika R',0,'call'),sample('Rashmi Shah',2,'handoff')]));
 return {spaces:[p,d],current:0}
}
const key='pv-sandbox-2';
let store=seed(), session=null, saving=Promise.resolve(), saveError=false, records=[], history=[];
const ws=()=>store.spaces[store.current], current=()=>ws().campaigns[ws().active],agentOf=c=>ws().agents[c.agent];
async function api(path,method='GET',data){
 const options={method,credentials:'same-origin'};
 if(data instanceof FormData)options.body=data;
 else if(data!==undefined){options.headers={'Content-Type':'application/json'};options.body=JSON.stringify(data)}
 const r=await fetch('/api/'+path,options);const j=await r.json();if(!r.ok)throw new Error(j.error||'Request failed');return j;
}
function status(message){const el=$('saveStatus');if(el)el.textContent=message;}
function save(){
 const w=ws();
 status('Saving…');
 saving=saving.then(async()=>{
  if(saveError)throw new Error('A previous save failed. Reload or export your unsaved workspace.');
  if(!w.id){const r=await api('workspaces','POST',w);Object.assign(w,{id:r.workspace.id,revision:r.workspace.revision});}
  else{const r=await api('workspaces/'+w.id,'PUT',w);w.revision=r.revision;}
  status('Saved to cloud');
 }).catch(e=>{saveError=true;pause();status('Not saved — reload required');notify(e.message);});
 return saving;
}
function recover(){const data=JSON.stringify(ws(),null,2),a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'application/json'}));a.download='priority-voice-workspace-recovery.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
async function boot(){
 app.innerHTML='<main class="content"><section class="surface card"><h1>Priority Voice</h1><p>Connecting to your private workspace…</p></section></main>';
 try{
  session=await api('session');const r=await api('workspaces');
  if(r.workspaces.length)store={spaces:r.workspaces,current:0};
  else{
   let old;try{old=JSON.parse(localStorage.getItem(key))}catch{}
   if(old?.spaces?.length&&confirm('Import your previous device-local simulation into private cloud storage?'))store=old;
   else{store=seed();const c=current();c.leads.slice(0,3).forEach(l=>outcome(c,l));}
   for(let i=0;i<store.spaces.length;i++){const w=store.spaces[i];const a=await api('workspaces','POST',w);Object.assign(w,a.workspace);}
   store.current=0;
  }
  for(const w of store.spaces)for(const c of w.campaigns)for(const log of c.logs)clockId=Math.max(clockId,log.seq);
  render();
 }catch(e){app.innerHTML='<main class="content"><section class="surface card"><h1>Unable to load workspace</h1><p>'+esc(e.message)+'</p><a href="/">Try again</a> · <a href="/signin-with-chatgpt?return_to=/" target="_top">Sign in</a></section></main>';}
}

let page='campaign',running=false,timer,filter='',toast,clockId=0;
const pages={campaign:'Campaigns',agents:'Voice agents',calls:'Call history',booking:'Bookings',routing:'Inbound routing',people:'CRM contacts',recordings:'Recordings',report:'Client report',usage:'Usage & pricing',billing:'Billing',integrations:'Integrations',audit:'Audit log'};
Object.assign(paths,{recordings:paths.calls,billing:paths.usage,integrations:paths.tune,audit:paths.clock});
const minute=s=>+s.slice(0,2)*60 + +s.slice(3), hm=t=>String(Math.floor(t%1440/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0');
const timeLabel=t=>(t>=1440?'Day '+(1+Math.floor(t/1440))+' · ':'')+hm(t);
function windowTime(c,m){
 let day=m-m%1440,start=minute(c.from),end=minute(c.to);
 return m%1440>=end?day+1440+start:Math.max(m,day+start)
}
function outcome(c,l){
 const a=agentOf(c),lang=a.language==='Auto'?langs[l.lang]:a.language,v=copy[lang],id=l.name.toLowerCase().trim(),when=windowTime(c,Math.max(c.clock,l.due||0));
 const blocked=ws().blocked.includes(id);
 let state=blocked?'stop':!l.consent?'skip':l.target;
 const turns=[];
 if(!blocked&&l.consent){
 l.tries++;
 if(state==='miss'){
 if(l.tries<=c.retries){state='retry';l.due=windowTime(c,when+c.gap)}
 }else{
 turns.push(a.open[lang].replaceAll('{agent}',()=>a.name).replaceAll('{business}',()=>ws().name));
 if(state==='hot'){turns.push(v[1],lang==='English'?a.question:lang==='Kannada'?'ನಿಮಗೆ ಯಾವ ಸೇವೆ ಬೇಕು?':'आपको कौन सी सेवा चाहिए?',v[11],lang==='English'?a.faq+' '+v[10]:v[10])}
 else{let n={call:2,book:4,stop:6,handoff:8}[state];turns.push(v[n],v[n+1])}
 if(state==='handoff'&&!a.transfer)state='call';
 if(state==='stop')ws().blocked.push(id);
 }
 }
 const nextDay=Math.floor(when/1440)+2;
 let step=steps[state];
 if(state==='retry')step=timeLabel(l.due)+' IST';
 if(state==='call'&&l.target==='call')step='Day '+nextDay+' · 16:00 IST';
 if(state==='book')step='Day '+nextDay+' · 11:00 IST';
 if(blocked)step='Suppressed before dial';
 if(state==='handoff')step='Transfer to a person';
 Object.assign(l,{state,step,actualLanguage:lang,called:!blocked&&l.consent});
 c.logs.push({name:l.name,lang,state,step,agent:a.name,turns,when,campaign:c.name,attempt:l.tries,called:!blocked&&l.consent,seq:++clockId,index:c.leads.indexOf(l),id:Date.now()+Math.random()});
 c.clock=when+1;
}

function nextLead(c){return c.leads.find(l=>l.state==='wait')||c.leads.filter(l=>l.state==='retry').sort((a,b)=>a.due-b.due)[0]}
function notify(s){clearTimeout(toast);$('notice').textContent=s;toast=setTimeout(()=>$('notice').textContent='',3300)}
function pause(){clearTimeout(timer);running=false}
function run(){
 const c=current();if(!c||!nextLead(c))return;
 running=true;filter='';render();
 function tick(){if(!running)return;const l=nextLead(c);if(l)outcome(c,l);save();if(nextLead(c))timer=setTimeout(tick,1600);else{pause();notify('Simulation complete. Review each lead for details.')}render()}
 timer=setTimeout(tick,1300)
}

const wave=(()=>{let lines='';
for(let i=0;i<39;i++){
 let path='';
 for(let x=0;x<=650;x+=4){
 const y=133+(Math.sin(x*.016+i*.07+1.9)*(16+70*Math.exp(-(((x-385)/108)**2)))+Math.cos(x*.029-i*.053)*21+Math.sin(x*.007+i*.04)*14);
 path+=(x?'L':'M')+x+' '+y.toFixed(1)
 }
 lines+=`<path d="${path}" stroke="url(#fg)" stroke-width="1.4" opacity="${.36+.55*Math.sin(i/39*Math.PI)}"/>`
}
return `<svg class="wave" aria-hidden="true" viewBox="0 0 650 260" preserveAspectRatio="none"><defs><linearGradient id="fg"><stop stop-color="#4d88f7"/><stop offset=".47" stop-color="#57f1f5"/><stop offset=".73" stop-color="#c3dbff"/><stop offset="1" stop-color="#9294ff"/></linearGradient></defs><g fill="none">${lines}</g></svg>`})();
const pill=state=>`<span class="badge ${state}">${states[state]}</span>`;
const logs=()=>ws().campaigns.flatMap((c,i)=>c.logs.map((l,j)=>({...l,c:i,j}))).sort((a,b)=>b.seq-a.seq);
const connected=l=>!['wait','skip','miss','retry'].includes(l.state)&&l.called!==false;
function metrics(leads){
 const done=leads.filter(l=>l.state!=='wait').length;
 return '<div class="metrics">'+[['people','Leads processed',done,' / '+leads.length,'#3654dd'],['calls','Connected',leads.filter(connected).length,'','#008268'],['hot','Hot leads',leads.filter(l=>l.state==='hot').length,'','#db542c'],['clock','Callbacks',leads.filter(l=>l.state==='call').length,'','#9254da']].map(([i,label,n,sub,color])=>`<div class="metric" style="--accent:${color}"><div class="row">${icon(i)}${label}</div><b>${n}<span>${sub}</span></b></div>`).join('')+'</div>'
}
function summary(){
 const c=current();if(!c)return `<div class="surface empty">Create a campaign to add fictional leads.</div>`;
 const a=agentOf(c),next=nextLead(c),status=running?'Running':!next&&c.leads.length?'Complete':c.logs.length?'Paused':c.leads.length?'Ready':'Draft';
 const main=next?btn('run',running?'Pause simulation':c.logs.length?'Resume simulation':'Run simulation',running?'pause':'play'):c.leads.length?btn('replay','Run again','redo'):btn('add','Add test lead','add');
 return `<section class="surface"><div class="hero ${running?'running':''}">${wave}
 <div class="row"><span class="kicker">Selected campaign</span><span class="flag">${status}</span></div>
 <button data-do="choose" aria-label="Select campaign, ${esc(c.name)}" class="pick">${esc(c.name)}${icon('chev')}</button>
 <div class="meta"><span>${icon('agents')}${esc(a.name)}</span><span>${icon('clock')}${c.from} – ${c.to} IST</span><span>${icon('world')}${a.language==='Auto'?'3 languages':a.language}</span></div>
 <div class="actions">${main}${btn('settings','Settings','tune','ghost')}</div>
 </div>${metrics(c.leads)}</section>`+table('queue',c.leads.map((l,i)=>({...l,i})))
}
function options(items,selected){return items.map(([v,n])=>`<option value="${esc(v)}" ${String(v)===String(selected)?'selected':''}>${esc(n)}</option>`).join('')}
function table(kind,items){
 const queue=kind==='queue',report=kind==='report',booking=kind==='booking';
 const title=queue?'Lead queue':report?'Campaign outcomes':booking?'Appointment requests':'Activity log';
 const list=filter&&!report?items.filter(l=>l.state===filter):items;
 const all=[...new Set(items.map(l=>l.state))];if(filter&&!all.includes(filter))all.push(filter);
 return `<section class="surface list"><div class="spread tools"><h2>${title}</h2><div class="actions">
 ${report?'':`<select id="filter" aria-label="Filter by outcome">${options([['','All outcomes'],...all.map(s=>[s,states[s]])],filter)}</select>`}
 ${queue?btn('add','Add test lead','add'):''}</div></div>
 <div class="line cols"><span>Lead</span><span>Language</span><span>Outcome</span><span>${booking?'Slot (IST)':'Next step'}</span><span></span></div>
 ${list.map((l,i)=>{
 const active=queue&&running&&nextLead(current())===current().leads[l.i],s=active?'on':l.state;
 const lang=queue||report?(l.actualLanguage||(agentOf(current()).language==='Auto'?langs[l.lang]:agentOf(current()).language)):l.lang;
 return `<${report?'div':'button'} class="line" ${report?'':`data-do="${queue?'lead:'+l.i:'log:'+l.c+':'+l.j}"`}>
 <span class="identity">${av(l.name,i)}<span><b>${esc(l.name)}</b><small>${esc(queue||report?current().source:l.campaign+' · '+timeLabel(l.when))}</small></span></span>
 <span class="lang">${lang}</span><span>${pill(s)}</span><span class="step muted">${esc(active?steps.on:l.step||steps[s])}</span>${report?'':icon('right')}</${report?'div':'button'}>`
 }).join('')||'<div class="empty">'+(filter?'No matching outcomes.':booking?'Booking requests will appear here after simulation.':queue?'Add test leads to begin.':'Run a simulation to see results.')+'</div>'}</section>`
}
function body(){
 const w=ws(),c=current();
 if(page==='campaign')return summary();
 if(page==='people')return crmView();
 if(page==='recordings')return recordingView();
 if(page==='billing')return billingView();
 if(page==='integrations')return integrationView();
 if(page==='audit')return auditView();
 if(page==='routing')return routingView();
 if(page==='usage')return usage();
 if(page==='agents')return `<div class="cards">${w.agents.map((a,i)=>`<section class="surface card"><div class="identity">${av(a.name)}<div><h2>${esc(a.name)}</h2><small>${esc(w.name)}</small></div></div><div class="row"><span class="badge on">${a.language==='Auto'?'Kannada · English · Hindi':a.language}</span><span class="muted">${w.campaigns.filter(c=>c.agent===i).length} campaigns</span></div><p class="details">${esc(a.faq)}</p><div class="actions">${btn('agent:'+i,'Edit agent','tune','primary')}${btn('preview:'+i,'Test script','play')}</div></section>`).join('')}</div>`;
 if(page==='report')return c?`<div class="surface"><div class="tools spread"><div><small>${esc(w.name)} · Sample data</small><h2>${esc(c.name)}</h2></div>${btn('choose','Choose campaign','campaign')}</div>${metrics(c.leads)}</div>${table('report',c.leads)}`:'<p>Create a campaign first.</p>';
 return table(page,page==='calls'?logs():logs().filter(l=>['book','done','declined'].includes(l.state)))
}
function render(){
 let w=ws();document.title='Priority Voice · '+pages[page];
 const nav=k=>btn('page:'+k,pages[k],k,page===k?'active':'');
 app.className='';
 app.innerHTML=`<div class="cover" data-do="menu"></div><aside><div class="logo">${icon('logo')}<div>Priority <span>Voice</span></div>${btn('menu','','close','mobile flat icon','aria-label="Close menu"')}</div>
 <button class="org" data-do="work" aria-label="Switch workspace">${av(w.name)}<span class="orgname"><small>Workspace</small>${esc(w.name)}</span>${icon('chev')}</button>
 <div class="nav"><div class="section">Workspace</div>${['campaign','agents','people','calls','recordings','booking','routing'].map(nav).join('')}</div>
 <div class="nav"><div class="section">Reporting</div>${nav('report')}${nav('usage')}${nav('billing')}<div class="section">Administration</div>${nav('integrations')}${nav('audit')}</div>
 <div style="flex:1"></div>${btn('help','How to test','info','bottom')}
 <div class="identity">${av('PO')}<div>Signed-in owner<small title="${esc(session?.name||'')}">${esc(session?.name||'')}</small><small id="saveStatus">${saveError?'Not saved — reload required':'Cloud workspace'}</small><a href="/signout-with-chatgpt" target="_top">Sign out</a></div></div></aside>
 <main><header><div class="row">${btn('menu','','bars','flat icon mobile','aria-label="Open menu"')}<span class="muted crumb">${icon('org')}</span><button class="flat" data-do="work" style="max-width:43vw"><span style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${esc(w.name)}</span>${icon('chev')}</button><span class="crumb">${icon('right')} &nbsp; ${pages[page]}</span></div>${btn('help','Calls: simulation','lab','sim')}</header>
 <div class="content"><div class="spread title"><h1>${pages[page]}</h1>${page==='campaign'?btn('new','New campaign','add','primary'):page==='agents'?btn('agent','New agent','add','primary'):page==='report'&&current()?btn('export','Export CSV','save','primary'):page==='people'?btn('contact','Add contact','add','primary'):page==='recordings'?btn('upload','Upload recording','add','primary'):page==='billing'?btn('bill','New invoice draft','add','primary'):''}</div>${body()}</div></main>`
 if(page==='usage'){estimate();$('cost').oninput=estimate;$('cost').onsubmit=e=>{e.preventDefault();ws().pricing=estimate();save();notify('Saved for this workspace')}}
}
function popup(title,html){
 window.speechSynthesis?.cancel();
 if(running){pause();render()}
 dlg.innerHTML=`<div class="spread dhead"><h2 id="modal-title">${esc(title)}</h2>${btn('close','','close','flat icon','aria-label="Close dialog"')}</div><div class="body">${html}</div>`;
 dlg.setAttribute('aria-labelledby','modal-title');if(!dlg.open)dlg.showModal();dlg.scrollTop=0
}
function input(label,key,value='',type='text',extra=''){return `<label>${label}<input required type="${type}" name="${key}" value="${esc(value)}" ${type==='text'?'maxlength="48"':''} ${extra}></label>`}
const select=(label,key,opts,val)=>`<label>${label}<select name="${key}">${options(opts,val)}</select></label>`;
const area=(label,key,value)=>`<label>${label}<textarea maxlength="600" required name="${key}">${esc(value)}</textarea></label>`;
const check=(key,label,v)=>`<label class="row"><input type="checkbox" name="${key}" ${v?'checked':''}>${label}</label>`;
function finish(message=''){save();dlg.close();render();if(message)notify(message)}
function form(title,contents,submit,apply){
 popup(title,`<form id="edit" style="display:grid;gap:16px">${contents}<p id="err" style="color:#a12b30" role="alert" hidden></p><button class="primary">${submit}</button></form>`);
 $('edit').onsubmit=e=>{e.preventDefault();let d=Object.fromEntries(new FormData(e.target));for(const k in d)d[k]=d[k].trim();
 const error=Object.values(d).some(v=>!v)?'Please fill each required field.':apply(d);
 if(error){$('err').hidden=false;$('err').textContent=error}
 }
}

function config(edit){
 const w=ws(),c=edit?current():campaign('','Website');
 form(edit?'Campaign settings':'New campaign',input('Campaign name','name',c.name)+select('Voice agent','agent',w.agents.map((a,i)=>[i,a.name]),c.agent)+select('Sample lead source','source',['Facebook Lead Ads','Website','Google Ads','Spreadsheet','IndiaMART'].map(a=>[a,a]),c.source)+select('Agent for incoming callbacks','route',agentOptions(),c.route??'same')+
 `<div class="split">${input('Start (IST)','from',c.from,'time')}${input('End (IST)','to',c.to,'time')}${input('Retry limit','retries',c.retries,'number','min="0" max="5"')}${input('Retry in minutes','gap',c.gap,'number','min="1" max="180"')}</div>`+
 (edit?'':check('samples','Include five fictional leads',true))+'<p class="muted">The simulated clock advances through these hours. No real calls are placed.</p>',edit?'Save settings':'Create campaign',d=>{
 if(d.from>=d.to)return 'End time must be later than start time.';
 if(w.campaigns.some(x=>x!==c&&x.name.toLowerCase()===d.name.toLowerCase()))return 'Choose a different campaign name.';
 Object.assign(c,{name:d.name,route:d.route,from:d.from,to:d.to,agent:+d.agent,source:d.source,retries:+d.retries,gap:+d.gap});
 if(!edit){if(d.samples)c.leads=['Asha Rao','Neha Singh','Kumar S','Leela Roy','Vijay R'].map((n,i)=>sample(n,[0,2,1,1,0][i],results[i]));w.active=w.campaigns.push(c)-1}
 if(!c.logs.length)c.clock=minute(c.from);filter='';finish('Campaign saved')
 })
}
function agentForm(index){
 const w=ws(),agent=index===undefined?makeAgent('',''):w.agents[index];
 form(index===undefined?'New voice agent':'Edit voice agent',input('Agent name','name',agent.name)+select('Language','language',[['Auto','Match each lead’s language'],...langs.map(v=>[v,v])],agent.language)+area('Business information for English replies','faq',agent.faq)+area('English qualification question','question',agent.question)+
 '<p class="muted">The greeting replaces {agent} and {business} with the names you set.</p>'+langs.map((l,i)=>area(l+' greeting','g'+i,agent.open[l])).join('')+check('transfer','Route human requests to a team member',agent.transfer),
 'Save agent',d=>{
 if(w.agents.some(a=>a!==agent&&a.name.toLowerCase()===d.name.toLowerCase()))return 'Choose another agent name.';
 Object.assign(agent,{name:d.name,faq:d.faq,language:d.language,question:d.question,transfer:!!d.transfer,open:Object.fromEntries(langs.map((l,i)=>[l,d['g'+i]]))});
 if(index===undefined)w.agents.push(agent);finish('Saved for future simulations')
 })
}
const conversation=log=>`<div class="chat">${log.turns.map((s,i)=>`<div class="bubble ${i%2?'reply':''}"><small>${esc(i%2?log.name:log.agent)}</small>${esc(s)}</div>`).join('')||'<p class="muted">'+(log.called?'The fictional lead did not answer.':'Skipped before dialling. No conversation took place.')+'</p>'}</div>`;
function testScript(index,language){
 const a=ws().agents[index],l=a.language==='Auto'?language:a.language,c=campaign('Preview','',[],index),lead=sample('Test lead',langs.indexOf(l),'hot');c.leads.push(lead);outcome(c,lead);
 popup('Script preview',`<p class="muted">Scripted text only. This preview does not add a call to your history.</p>${a.language==='Auto'?`<div class="actions">${langs.map(x=>btn('preview:'+index+':'+x,x,'',l===x?'primary':'')).join('')}</div>`:''}<div>${btn('listen:'+l,'Hear greeting','agents')}<small style="margin-top:6px" id="audioFeedback">Uses an offline ${l} voice if your device has one.</small></div>${conversation(c.logs[0])}${btn('agent:'+index,'Edit agent','tune')}`)
}
function details(ci,j){
 const c=ws().campaigns[ci],log=c.logs[j];
 popup(log.name,`<div class="spread">${pill(log.state)} <small>${esc(log.lang)} · ${timeLabel(log.when)} IST</small></div>
 <div class="note">${esc(log.step)}${log.called?' · Attempt '+esc(log.attempt):''}</div>
 <p class="muted">${esc(log.campaign)} · ${esc(log.agent)} · Simulated</p>${conversation(log)}
 ${log.state==='book'?`<div class="actions">${btn('confirm:'+ci+':'+j,'Confirm slot','tick','primary')}${btn('decline:'+ci+':'+j,'Decline slot')}</div><small>Updates this demo only. No calendar invites are sent.</small><p id="conflict" role="alert"></p>`:''}`)
}
function csv(){
 const c=current(),rows=[['Campaign','Lead','Outcome','Next step'],...c.leads.map(l=>[c.name,l.name,states[l.state],l.step||steps[l.state]])];
 const data=rows.map(r=>r.map(v=>'"'+(/^[=+@-]/.test(v)?"'":'')+v.replaceAll('"','""')+'"').join(',')).join('\r\n');
 const el=document.createElement('a');el.href=URL.createObjectURL(new Blob(['\uFEFF'+data],{type:'text/csv;charset=utf-8'}));el.download='Priority-Voice-Simulation.csv';el.click();setTimeout(()=>URL.revokeObjectURL(el.href),1000)
}
document.addEventListener('click',e=>{
 const target=e.target.closest('[data-do]');if(!target)return;
 const [k,i,j]=target.dataset.do.split(':'),w=ws(),c=current();
 if(k==='run'){if(running){pause();render()}else run();return}
 if(running){pause();render()}
 switch(k){
 case 'close':dlg.close();break;
 case 'contact':contactForm(i);break;
 case 'import':importContacts();break;
 case 'upload':uploadForm();break;
 case 'deleteRecording':deleteRecording(i);break;
 case 'bill':billForm(i);break;
 case 'providerTest':providerTest();break;
 case 'recovery':recover();break;
 case 'route':case 'default':{
 const x=k==='route'?w.campaigns[+i]:w,key=k==='route'?'route':'fallback';
 form(k==='route'?'Campaign callback rule':'Default for new callers',select('Who answers?','agent',agentOptions(k==='route'),x[key]??(k==='route'?'same':0)),'Save routing',d=>{x[key]=d.agent;finish('Routing updated')});break
 }
 case 'incoming':inbound();break;
 case 'listen':listen(i);break;
 case 'menu':app.classList.toggle('open');break;
 case 'page':if(dlg.open)dlg.close();filter='';page=i;records=[];history=[];render();loadPage();window.scrollTo(0,0);break;
 case 'work':popup('Switch workspace',store.spaces.map((s,n)=>`<button data-do="org:${n}" class="choice ${n===store.current?'selected':''}"><span class="row">${av(s.name,n)}${esc(s.name)}</span>${n===store.current?icon('tick'):''}</button>`).join('')+btn('newspace','New workspace','add')+'<p class="muted">Workspaces use separate cloud records scoped to your signed-in account. Client access is not enabled.</p>');break;
 case 'org':store.current=+i;page='campaign';filter='';finish();break;
 case 'newspace':form('New workspace',input('Business name','name')+input('First voice agent','agent','Mira')+'<p class="muted">This creates a separate private cloud workspace with a sample campaign.</p>','Create workspace',d=>{
 if(store.spaces.some(s=>s.name.toLowerCase()===d.name.toLowerCase()))return 'That workspace already exists.';
 const s=space(d.name,d.agent,'Our team can help you choose a service.');s.campaigns.push(campaign('New enquiries','Website',[sample('Riya S',1,'hot'),sample('Prakash B',0,'call')]));
 store.current=store.spaces.push(s)-1;filter='';page='campaign';finish()});break;
 case 'choose':popup('Choose campaign',w.campaigns.map((x,n)=>`<button class="choice ${w.active===n?'selected':''}" data-do="select:${n}"><span>${esc(x.name)}<small>${esc(agentOf(x).name)} · ${x.leads.length} leads</small></span>${w.active===n?icon('tick'):''}</button>`).join('')+(page==='campaign'?btn('new','New campaign','add'):''));break;
 case 'select':w.active=+i;filter='';finish();break;
 case 'new':case 'settings':config(k==='settings');break;
 case 'agent':agentForm(i===undefined?undefined:+i);break;
 case 'preview':testScript(+i,j||'English');break;
 case 'add':form('Add test lead','<p class="note">Use a fictional name only. No contact details are needed.</p>'+input('Test name','name')+select('Preferred language','lang',langs.map((l,n)=>[n,l]),0)+select('Scripted response','state',results.map(s=>[s,states[s]]),'hot')+check('consent','Simulate permission to call',true),'Add to queue',d=>{
 if(c.leads.some(l=>l.name.toLowerCase()===d.name.toLowerCase()))return 'That name is already in the queue.';
 c.leads.push(sample(d.name,+d.lang,d.state,!!d.consent));filter='';finish('Added a test lead')});break;
 case 'lead':{const x=c.leads[i],n=c.logs.map(l=>l.index).lastIndexOf(+i);if(n>=0)details(w.active,n);else popup(x.name,`<p>${langs[x.lang]} · ${x.consent?states[x.target]:'No consent'}</p><p class="muted">The test uses a scripted reply. Resume the simulation to process this queue in order.</p>${btn('start','Run queue','play','primary')}`);break}
 case 'start':dlg.close();run();break;
 case 'log':details(+i,+j);break;
 case 'confirm':case 'decline':{
 const x=w.campaigns[i],l=x.logs[j];if(k==='confirm'&&logs().some(t=>t.state==='done'&&t.step===l.step)){$('conflict').textContent='That slot is already confirmed. Decline this request and offer another time.';break}
 l.state=k==='confirm'?'done':'declined';if(x.logs.filter(a=>a.index===l.index).at(-1)===l)Object.assign(x.leads[l.index],{state:l.state,step:l.state==='done'?l.step:steps.declined});filter='';finish('Request updated');break}
 case 'export':csv();break;
 case 'replay':popup('Run a fresh simulation?',`<p>Create a copy of this campaign with a new queue. Prior results stay in your history. Opted-out names remain blocked in this workspace.</p>${btn('copy','Copy and run','play','primary')}`);break;
 case 'copy':{
 const x={...c,name:c.name.split(' · Run ')[0]+' · Run '+(w.campaigns.length+1),leads:c.leads.map(l=>sample(l.name,l.lang,l.target,l.consent)),logs:[],clock:minute(c.from)};
 w.active=w.campaigns.push(x)-1;filter='';finish();run();break}
 case 'help':popup('How to test Priority Voice',`<p class="note">Private cloud workspace with simulated calls. All conversations are scripted. No phone calls, AI requests, calendar updates or messages leave this demo.</p><p><b>Run a campaign.</b> Select the campaign name to switch queues. Start or resume the simulation to process one fictional lead at a time. Opening a record pauses the queue.</p><p><b>Test an agent.</b> Edit greetings in Voice agents, then preview the Kannada, Hindi or English script. Changes apply to future simulations.</p><p><b>Review results.</b> Open a lead to read the conversation, review appointments in Bookings, or export the sample client report.</p><p><b>Switch business.</b> Select the workspace name to try another business. Campaigns use fictional data. CRM records are saved in your signed-in private workspace.</p>`);break;
 }
});
app.addEventListener('change',e=>{if(e.target.id==='filter'){pause();filter=e.target.value;render()}});
document.addEventListener('keydown',e=>{if(e.key==='Escape')app.classList.remove('open')});


function routingView(){
 const w=ws(),c=current(),v=x=>x.route==='off'?'No agent':x.route==null||x.route==='same'?'Campaign agent · '+agentOf(x).name:w.agents[+x.route].name;
 return `<div class="surface card"><div class="spread actions"><div><h2>Simulate an incoming call</h2><p class="muted">Test how the workspace answers a returning lead or a new caller.</p></div>${btn('incoming','Test routing','calls','primary')}</div></div>
 <section class="surface list"><div class="tools spread"><h2>Callback rules</h2>${btn('default','Edit default','tune')}</div><div class="route"><div><b>New callers</b><small>Business default</small></div><span>${esc(w.fallback==='off'?'No agent':w.agents[+(w.fallback||0)].name)}</span></div>
 ${w.campaigns.map((x,i)=>`<div class="route"><div><b>${esc(x.name)}</b><small>${x.from} – ${x.to} IST</small></div><span>${esc(v(x))}</span>${btn('route:'+i,'Edit','tune')}</div>`).join('')}</section>
 <div class="surface card list"><h2>Do-not-call list</h2><p class="muted">Opt-outs stop future outbound simulations across ${esc(w.name)}. This demo matches fictional names.</p><div class="actions">${w.blocked.map(n=>`<span class="badge stop">${esc(n)}</span>`).join('')||'No opt-outs recorded.'}</div></div>`
}
function agentOptions(override=true){
 return [...(override?[['same','Use the campaign agent']]:[]),...ws().agents.map((a,i)=>[i,a.name]),['off','Leave unanswered']]
}
function inbound(){
 const w=ws(),ls=[...new Set(w.campaigns.flatMap(x=>x.leads.map(l=>l.name)))];
 form('Incoming call test',select('Simulated caller','who',[['new','New caller'],...ls.map((n,i)=>[i,n])],'new')+input('Incoming time (IST)','time','11:30','time')+'<p class="muted">A returning caller goes to the last campaign that dialled them. New callers use the business default.</p>','Check route',d=>{
 const name=ls[+d.who],last=name&&logs().find(l=>l.called&&l.name.toLowerCase()===name.toLowerCase()),c=last&&w.campaigns[last.c];
 const route=c?(c.route??'same'):w.fallback??0,agent=w.agents[route==='same'?c.agent:+route],closed=c&&(d.time<c.from||d.time>=c.to);
 const result=route==='off'?'Unanswered':closed?'Closed greeting':agent.name+' answers';
 popup('Routing result',`<p class="muted">${esc(name||'New caller')} · ${d.time} IST</p><h2>${esc(result)}</h2><div class="note">${c?'Last outbound campaign was '+esc(c.name)+'. Its answer window is '+c.from+' – '+c.to+' IST.':'No previous outbound attempt. The business default applies.'}</div>${btn('incoming','Try another caller','redo')}`)
 })
}
function usage(){
 const w=ws(),arr=logs(),p=w.pricing||{minutes:1000,voice:0,phone:0,rate:0,base:0};
 return `<section class="surface card"><h2>Simulated activity</h2><p class="muted">Across all ${esc(w.name)} campaigns</p>
 <div class="stats">${[['Dial attempts',arr.filter(l=>l.called).length],['Connected',arr.filter(connected).length],['Retries',arr.filter(l=>l.attempt>1&&l.called).length],['Skipped',arr.filter(l=>!l.called).length]].map(([label,v])=>`<div><small>${label}</small><h2>${v}</h2></div>`).join('')}</div></section>
 <section class="surface list card"><h2>Plan a client subscription</h2><p class="muted">Use your own estimates in rupees. This covers voice AI and phone costs only. No payments are collected.</p>
 <form id="cost" class="body" style="padding:20px 0 0"><div class="split">${[['Monthly minutes','minutes'],['Monthly plan fee (₹)','base'],['AI cost per min (₹)','voice'],['Phone cost per min (₹)','phone'],['Client rate per min (₹)','rate']].map(([label,k])=>input(label,k,p[k],'number','min="0" max="10000000" step="'+(k==='minutes'?'1':'0.01')+'"')).join('')}</div><div class="note" id="estimate" aria-live="polite"></div><button class="primary">Save estimate</button></form></section>`
}
function estimate(){
 const form=$('cost'),p=Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,+v||0]));
 const amount=n=>n.toLocaleString('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}),cost=p.minutes*(p.phone+p.voice),bill=p.minutes*p.rate+p.base;
 $('estimate').textContent='Monthly bill '+amount(bill)+'  ·  Voice and phone costs '+amount(cost)+'  ·  Balance before other costs '+amount(bill-cost);
 return p
}
function voicesFor(language){
 if(!window.speechSynthesis)return [];
 const code={Kannada:'kn',Hindi:'hi',English:'en'}[language];
 return window.speechSynthesis.getVoices().filter(v=>v.localService&&v.lang.toLowerCase().startsWith(code)).sort((a,b)=>Number(/[-_]in$/i.test(b.lang))-Number(/[-_]in$/i.test(a.lang)))
}
function listen(language){
 const v=voicesFor(language)[0];if(!v){$('audioFeedback').textContent='No offline '+language+' voice was found on this device. The text preview is available below.';return}
 const utterance=new SpeechSynthesisUtterance(dlg.querySelector('.bubble').lastChild.textContent);
 utterance.voice=v;utterance.lang=v.lang;
 utterance.onerror=()=>{if($('audioFeedback'))$('audioFeedback').textContent='The offline voice is unavailable.'};
 speechSynthesis.cancel();speechSynthesis.speak(utterance)
}
dlg.addEventListener('close',()=>window.speechSynthesis?.cancel());


const stages=['New','Qualified','Follow-up','Won','Lost','Do not contact'];
const contacts=()=>ws().contacts ||= [];
const bills=()=>ws().bills ||= [];
const cash=v=>Number(v).toLocaleString('en-IN',{style:'currency',currency:'INR'});
const contactName=id=>contacts().find(c=>c.id===id)?.name||'Archived contact';
function crmView(){
 return '<section class="surface card"><div class="spread"><div><h2>Contact directory</h2><p class="muted">Real contact records are separate from fictional campaign simulations.</p></div>'+btn('import','Bulk add','add')+'</div><div class="stats">'+[['Contacts',contacts().length],['Qualified',contacts().filter(c=>c.stage==='Qualified').length],['Follow-up',contacts().filter(c=>c.stage==='Follow-up').length],['Suppressed',contacts().filter(c=>c.stage==='Do not contact').length]].map(([a,b])=>'<div><small>'+a+'</small><h2>'+b+'</h2></div>').join('')+'</div></section><section class="surface list card"><div class="spread"><h2>Contacts</h2><small>Consent must be documented before live calls.</small></div>'+contacts().map(c=>'<div class="route"><div><b>'+esc(c.name)+'</b><small>'+esc(c.phone)+' · '+esc(c.language)+'</small></div><span class="badge '+(c.stage==='Do not contact'?'stop':'on')+'">'+esc(c.stage)+'</span><small>'+ (c.consent?'Call consent noted':'No call consent')+' · '+(c.recordConsent?'Recording consent noted':'No recording consent')+'</small>'+btn('contact:'+c.id,'Edit','tune')+'</div>').join('')+(contacts().length?'':'<p class="empty">No contacts yet.</p>')+'</section>';
}
function contactForm(id){
 const c=contacts().find(c=>c.id===id)||{id:crypto.randomUUID(),name:'',phone:'',language:'Kannada',stage:'New',notes:'',consent:false,consentNote:'',recordConsent:false,recordNote:''};
 popup(id?'Edit contact':'Add contact','<form id="contactForm" class="body" style="padding:0">'+input('Name','name',c.name)+input('Phone (international format, e.g. +91…)','phone',c.phone,'tel','maxlength="16"')+select('Language','language',langs.map(x=>[x,x]),c.language)+select('Stage','stage',stages.map(x=>[x,x]),c.stage)+'<label>Notes<textarea name="notes" maxlength="2000">'+esc(c.notes)+'</textarea></label>'+check('consent','Permission to call is documented',c.consent)+'<label>Call consent evidence<textarea name="consentNote" maxlength="500">'+esc(c.consentNote)+'</textarea></label>'+check('recordConsent','Recording consent is documented separately',c.recordConsent)+'<label>Recording consent evidence<textarea name="recordNote" maxlength="500">'+esc(c.recordNote)+'</textarea></label><p class="muted">Only record consent you actually received. Use Do not contact for opt-outs.</p><p id="err" role="alert"></p><button class="primary">Save contact</button></form>');
 $('contactForm').onsubmit=e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target));for(const k in d)d[k]=d[k].trim();
 if(!/^\+[1-9]\d{7,14}$/.test(d.phone)||!d.name||contacts().some(x=>x.id!==c.id&&x.phone===d.phone)||d.consent&&!d.consentNote||d.recordConsent&&!d.recordNote){$('err').textContent='Enter a unique international phone number, a name, and evidence for each selected consent.';return;}
 const updated={...c,...d,consent:!!d.consent&&d.stage!=='Do not contact',recordConsent:!!d.recordConsent};
 if(id)Object.assign(c,updated);else contacts().push(updated);finish('Contact saved locally; syncing to cloud');
 };
}
function importContacts(){
 popup('Bulk add contacts','<form id="bulk" class="body"><p>Enter one contact per line: name, international phone number. Imported contacts have no consent.</p><textarea required name="rows" rows="8" placeholder="Sample Contact,+919000000000"></textarea><p id="err" role="alert"></p><button class="primary">Import</button></form>');
 $('bulk').onsubmit=e=>{e.preventDefault();const rows=new FormData(e.target).get('rows').trim().split(/\r?\n/).filter(Boolean),seen=new Set(contacts().map(c=>c.phone)),items=[];
 for(const row of rows){const [name,phone,...rest]=row.split(',').map(s=>s.trim());if(rest.length||!name||name.length>100||!/^\+[1-9]\d{7,14}$/.test(phone)||seen.has(phone)){ $('err').textContent='Check rows for valid names, international numbers, or duplicates. No changes imported.';return;}seen.add(phone);items.push({id:crypto.randomUUID(),name,phone,language:'Kannada',stage:'New',notes:'',consent:false,consentNote:'',recordConsent:false,recordNote:''});}
 if(items.length>500||contacts().length+items.length>2000){$('err').textContent='Import up to 500 contacts at a time and 2,000 per workspace.';return;}contacts().push(...items);finish('Contacts imported');
 };
}
async function loadPage(){
 const w=ws(),where=page;if(!w.id)return;
 try{
  await saving;
  if(where==='recordings'){const r=await api('workspaces/'+w.id+'/recordings');if(ws()===w&&page===where){records=r.recordings;render();}}
  if(where==='audit'){const r=await api('workspaces/'+w.id+'/audit');if(ws()===w&&page===where){history=r.events;render();}}
 }catch(e){notify(e.message);}
}
function recordingView(){
 return '<section class="surface card"><h2>Consent-based recordings</h2><p class="muted">Upload audio you already lawfully recorded. No automatic phone recording is enabled. Each file needs a contact with separate documented recording consent.</p></section><section class="surface card"><h2>Private recordings</h2>'+records.map(r=>'<div class="route"><div><b>'+esc(r.filename)+'</b><small>'+esc(contactName(r.contact_id))+' · '+esc(new Date(r.created_at).toLocaleDateString())+'</small><small>'+esc(r.consent_note)+'</small></div><a href="/api/workspaces/'+ws().id+'/recordings/'+r.id+'">Download</a>'+btn('deleteRecording:'+r.id,'Delete','close')+'</div>').join('')+(records.length?'':'<p class="empty">No recordings found.</p>')+'</section>';
}
function uploadForm(){
 const allowed=contacts().filter(c=>c.recordConsent&&c.recordNote);
 if(!allowed.length){popup('Recording consent required','<p>Add a CRM contact and document separate recording consent first.</p>'+btn('page:people','Open CRM','people','primary'));return;}
 popup('Upload recording','<form id="uploadForm" class="body">'+select('Contact','contact',allowed.map(c=>[c.id,c.name]),allowed[0].id)+'<label>Audio file (up to 20 MB)<input name="file" type="file" accept="audio/mpeg,audio/wav,audio/mp4,audio/aac,audio/ogg,audio/webm" required></label><label class="row"><input type="checkbox" name="confirmed" value="yes" required> I confirm permission covers this specific recording.</label><p id="err" role="alert"></p><button class="primary">Upload privately</button></form>');
 $('uploadForm').onsubmit=async e=>{e.preventDefault();const f=e.target,b=f.querySelector('button');b.disabled=true;try{await saving;if(saveError)throw Error('Save contact changes first.');await api('workspaces/'+ws().id+'/recordings','POST',new FormData(f));dlg.close();notify('Recording uploaded');loadPage();}catch(e){$('err').textContent=e.message;b.disabled=false;}};
}
async function deleteRecording(id){if(!confirm('Permanently delete this recording?'))return;try{await api('workspaces/'+ws().id+'/recordings/'+id,'DELETE');notify('Recording deleted');loadPage();}catch(e){notify(e.message);}}
function billingView(){
 return '<section class="surface card"><h2>Client billing ledger</h2><p class="muted">Manual INR invoice drafts and payment status. No payments or tax invoices are generated automatically.</p><div class="stats">'+[['Draft',bills().filter(b=>b.status==='Draft')],['Outstanding',bills().filter(b=>b.status==='Issued')],['Paid',bills().filter(b=>b.status==='Paid')]].map(([label,items])=>'<div><small>'+label+'</small><h2>'+cash(items.reduce((a,b)=>a+b.amount,0))+'</h2></div>').join('')+'</div></section><section class="surface card"><h2>Invoices</h2>'+bills().map(b=>'<div class="route"><div><b>'+esc(b.description)+'</b><small>'+esc(b.date)+'</small></div><b>'+cash(b.amount)+'</b><span class="badge on">'+esc(b.status)+'</span>'+btn('bill:'+b.id,'Edit','tune')+'</div>').join('')+(bills().length?'':'<p class="empty">No invoice drafts yet.</p>')+'</section>';
}
function billForm(id){
 const b=bills().find(b=>b.id===id)||{id:crypto.randomUUID(),description:'',amount:0,date:new Date().toISOString().slice(0,10),status:'Draft'};
 form(id?'Update invoice':'New invoice draft',input('Description','description',b.description)+input('Amount (₹)','amount',b.amount,'number','min="0" max="10000000" step="0.01"')+input('Date','date',b.date,'date')+select('Status','status',['Draft','Issued','Paid','Void'].map(s=>[s,s]),b.status),'Save invoice',d=>{Object.assign(b,d,{amount:+d.amount});if(!id)bills().push(b);finish('Invoice ledger updated');});
}
function integrationView(){
 return '<section class="surface card"><h2>Telephony</h2><div class="spread"><div><b>Twilio connectivity adapter</b><p class="muted">A single approved test number only. No campaign dialling, inbound webhooks, live conversational AI, or automatic recording.</p></div><span class="badge '+(session.liveTest?'on':'stop')+'">'+(session.liveTest?'Test configured':'Disabled')+'</span></div>'+ (session.liveTest?btn('providerTest','Authorized test call','calls','primary'):'<p class="note">Provider credentials, approved test number, and explicit live-test approval are required. No paid service is active.</p>')+'</section><section class="surface card"><h2>Other integrations</h2>'+[['Lead import','Available · bulk add through CRM'],['AI voice engine','Pending · real-time audio and model credentials'],['Meta / Google / CRM webhooks','Pending · OAuth and secure callback ingress'],['Payments','Pending · gateway approval; manual ledger available'],['Calendar','Pending · bookings are internal requests']].map(([a,b])=>'<div class="route"><b>'+a+'</b><small>'+b+'</small></div>').join('')+'</section>';
}
async function providerTest(){
 const confirmText=prompt('One approved test phone will receive a short non-recorded message. Provider charges may apply. Type AUTHORIZE ONE PAID TEST to proceed.');
 if(confirmText!=='AUTHORIZE ONE PAID TEST')return;
 try{await saving;if(saveError)throw Error('Save workspace before testing.');const r=await api('workspaces/'+ws().id+'/provider-test','POST',{confirm:confirmText,id:crypto.randomUUID()});notify('Provider accepted test: '+r.sid);}catch(e){notify(e.message);}
}
function auditView(){
 return '<section class="surface card"><div class="spread"><h2>Recent cloud changes</h2>'+btn('recovery','Export workspace backup','save')+'</div><p class="muted">Latest 50 server-recorded changes for this workspace. Backup contains sensitive CRM information.</p>'+history.map(item=>'<div class="route"><b>'+esc(item.action)+'</b><small>'+esc(new Date(item.created_at).toLocaleString())+'</small></div>').join('')+(history.length?'':'<p class="empty">No changes to display.</p>')+'</section>';
}
boot();
