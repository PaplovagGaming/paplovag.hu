const el=x=>document.getElementById('poll-test-'+x), form=el('open'), result=el('result');
const choice=i=>String.fromCharCode(65+i);
let round, pinned, busy=false, loading=false, seq=0, disabled=false, liveAvailable=false, sawMode=false, modeInView='test';
const testMode=el('mode'), submit=form.querySelector('[type=submit]');
const syncModeLabel=()=>{submit.textContent=testMode.checked?'Tesztkör indítása':'Szavazás indítása Garassal';};
testMode.addEventListener('change',syncModeLabel);
const fmt=new Intl.NumberFormat('hu-HU');
const errors={poll_test_unavailable:'A teszt adatbázisa nem kész.',round_active:'Már van futó szavazás.',live_garas_disabled:'Az éles Garas nincs bekapcsolva.',bot_not_ready:'A Garas-kapcsolat nem elérhető.',debit_pending:'Még van ellenőrzésre váró levonás.',
  invalid_settings:'Adj meg különböző válaszokat és érvényes időtartamot.',retry:'Az állapot megváltozott; próbáld újra.',
  not_waiting:'A szavazás még nincs lezárva.',not_found:'Nincs ilyen saját tesztkör.'};
const announce=text=>el('status').textContent=text;
function add(seed){
  const n=el('options').children.length;if(n>=8)return;
  const label=document.createElement('label'),input=document.createElement('input');
  label.append(choice(n)+' válasz');input.maxLength=70;input.required=true;
  if(typeof seed==='string')input.value=seed;label.append(input);
  if(n>=2){const remove=Object.assign(document.createElement('button'),{type:'button',className:'button secondary',textContent:'Eltávolítás'});
    remove.onclick=()=>{label.remove();[...el('options').children].forEach((e,i)=>e.firstChild.textContent=choice(i)+' válasz');el('add').disabled=false;};label.append(remove);}
  el('options').append(label);el('add').disabled=el('options').children.length>=8;
}
async function request(path='',data,mode='test'){
  const base=mode==='live'?'/api/mod/poll-garas':'/api/mod/poll-test';
  const res=await fetch(base+(mode==='live'&&path===''?'/status':path),{credentials:'same-origin',cache:'no-store',
    ...(data?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)}:{})});
  const payload=await res.json();if(!res.ok)throw Error(payload.error);
  return payload;
}
function draw(data){
  const old=round?.id;round=data.round;
  const waiting=round?.state==='waiting';
  result.hidden=!waiting||data.phase==='paying';el('cancel').hidden=!round||round.state==='result'||data.phase==='paying';
  form.querySelector('[type=submit]').disabled=busy||disabled||!!round||data.busy===true;
  const output=round?round.question+' · '+(data.phase==='paying'?'Elszámolás folyamatban':waiting?'Eredményre várunk':round.state==='result'?'Kihirdetve':Math.max(0,Math.ceil((round.deadline-data.serverNow)/1000))+' mp'):'Nincs saját aktív szavazás.';
  announce(output);
  el('balances').textContent=(data.balances??[]).map(b=>b.platform+': '+fmt.format(b.balance)+' tesztpont').join(' · ');
  const delivered=(data.deliveries??[]).map(d=>d.platform+' / '+({open:'Indulás',close:'Idő lejárt',result:'Eredmény'}[d.kind]??d.kind));
  el('deliveries').textContent=delivered.length?'A botnak átadva: '+delivered.join(' · '):round?'A botnak még nem adtunk át értesítést.':'';
  el('tallies').replaceChildren(...(round?.options??[]).map((o,i)=>Object.assign(document.createElement('li'),{textContent:`!${choice(i).toLowerCase()} · ${o.name} · ${o.people} szavazó · ${fmt.format(o.stakes)} ${modeInView==='live'?'Garas':'tesztpont'}`})));
  if(old!==round?.id){seq++;pinned=null;el('correct').replaceChildren(new Option('Válassz…',''),...(round?.options??[]).map((o,i)=>new Option(o.name,i)));el('settlement').textContent='';result.querySelector('button').disabled=true;}
  const token=modeInView==='test'&&round?.id&&sessionStorage.getItem('poll-test-widget:'+round.id);
  if(token){el('widget-link').href='/obs/poll-test/#'+encodeURIComponent(token);el('widget-link').hidden=false;}else el('widget-link').hidden=true;
}
async function refresh(){
  if(loading||busy)return;loading=true;
  try{
    const [test,live]=await Promise.all([request(),request('',undefined,'live').catch(()=>null)]);
    liveAvailable=live?.enabled===true;
    testMode.disabled=!liveAvailable||!!(test.round||live?.busy);
    if(!liveAvailable)testMode.checked=true;
    else if(!sawMode&&!test.round){testMode.checked=false;sawMode=true;}
    modeInView=live?.round||live?.busy?'live':'test';
    disabled=false;syncModeLabel();
    draw(modeInView==='live'?live:test);
  }catch(e){disabled=true;submit.disabled=true;announce(errors[e.message]??'A szavazás most nem elérhető.');}
  finally{loading=false;}
}
async function operation(fn){if(busy)return;busy=true;try{await fn();}catch(e){announce(errors[e.message]??'A kért művelet nem sikerült.');}finally{busy=false;await refresh();}}
form.onsubmit=e=>{e.preventDefault();const f=new FormData(form);
  operation(async()=>{const mode=testMode.checked?'test':'live';const r=await request('/open',{question:f.get('question'),minutes:Number(f.get('minutes')),options:[...el('options').querySelectorAll('input')].map(i=>i.value)},mode);
    if(mode==='test')sessionStorage.setItem('poll-test-widget:'+r.round.id,r.token);
  });};
el('correct').onchange=async()=>{
  const n=++seq,poll=round?.id,mode=modeInView,raw=el('correct').value;pinned=null;result.querySelector('button').disabled=true;el('settlement').textContent='';
  if(!poll||raw==='')return;
  try{const p=await request('/preview',{id:poll,correct:Number(raw)},mode);
    if(n!==seq||round?.id!==poll)return;
    el('settlement').textContent=`Vesztes tét: ${p.losers} · Bónusz: ${p.pool} · Kiegészítés: ${p.supplement}. `+
      (mode==='live'?`Nyertesek: ${p.winners}`:(p.awards??[]).map(a=>`${a.platform}: ${a.stake} visszajár + ${a.bonus} bónusz`).join(' · '));
    pinned={id:poll,correct:Number(raw),mode};result.querySelector('button').disabled=false;
  }catch(e){announce(errors[e.message]??'Az előnézet nem elérhető.');}};
result.onsubmit=e=>{e.preventDefault();if(!pinned||!confirm(pinned.mode==='live'?'Kihirdeted és elszámolod az éles szavazást?':'Kihirdeted a teszt eredményét?'))return;
  const plan=pinned;operation(async()=>{await request('/finish',{id:plan.id,correct:plan.correct},plan.mode);if(plan.mode==='test'&&library.open)await loadHistory();});};
el('cancel').onclick=()=>{if(round&&confirm(modeInView==='live'?'Törlöd a szavazást és visszaadod a téteket?':'Törlöd a próbakört?')){const id=round.id,mode=modeInView;operation(()=>request('/cancel',{id},mode));}};
el('add').onclick=()=>add();add();add();document.addEventListener('poll-test-open',refresh);
setInterval(()=>{if(!document.hidden&&!document.getElementById('view-poll-test').hidden)refresh();},1500);


const library=el('library'), historyList=el('history'), templatesList=el('templates'), more=el('more-history');
const defaultMinutes=2;
let cursor=null, paging=false, templateLoading=false;
const libStatus=msg=>el('library-status').textContent=msg;
const draft=()=>({question:form.elements.question.value.trim(),
  options:[...el('options').querySelectorAll('input')].map(e=>e.value.trim()),minutes:Number(form.elements.minutes.value)});
const labelTime=new Intl.DateTimeFormat('hu-HU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Budapest'});
function button(text,action){
  const btn=Object.assign(document.createElement('button'),{type:'button',className:'button secondary',textContent:text});
  btn.onclick=action;return btn;
}
function item(text,buttons){
  const li=document.createElement('li'),p=document.createElement('p');p.textContent=text;li.append(p,...buttons);return li;
}
function copyIntoForm(row){
  const old=draft();
  if((old.question||old.options.some(Boolean))&&!confirm('Felülírod az űrlap jelenlegi vázlatát?'))return;
  form.elements.question.value=row.question;
  form.elements.minutes.value=String(row.minutes??defaultMinutes);
  el('options').replaceChildren();row.options.forEach(o=>add(o));
  form.elements.question.focus();
  libStatus('Az űrlap kitöltve. Nem indult szavazás.');
}
async function loadHistory(append=false){
  if(paging)return;
  paging=true;more.disabled=true;
  const query=append&&cursor?'?'+new URLSearchParams(cursor).toString():'';
  try{
    const rows=await request('/history'+query);
    if(!append)historyList.replaceChildren();
    for(const row of rows.items??[]){
      const result=row.options[row.correct];
      historyList.append(item(labelTime.format(row.finished)+' · '+row.question+' · Helyes: '+result+' · '+row.votes+' szavazó',
        [button('Új kör ebből',()=>copyIntoForm(row)),button('Mentés sablonként',()=>saveTemplate(row))]));
    }
    if(!historyList.children.length)historyList.append(item('Még nincs elmentett lezárt kör.',[]));
    cursor=rows.next;more.hidden=!cursor;
  }catch{libStatus('Az előzmények most nem tölthetők be.');}
  finally{paging=false;more.disabled=false;}
}
async function loadTemplates(){
  if(templateLoading)return;templateLoading=true;
  try{
    const rows=await request('/templates');
    templatesList.replaceChildren();
    for(const row of rows.items??[]){
      templatesList.append(item(row.name+' · '+row.question,[button('Betöltés',()=>copyIntoForm(row)),
        button('Átnevezés',async()=>{
          const name=prompt('A sablon új neve:',row.name)?.trim();if(!name||name===row.name)return;
          await templateMutation('/templates/rename',{id:row.id,name},'A sablon átnevezve.');
        }),button('Törlés',async()=>{
          if(confirm('Törlöd ezt a sablont?'))await templateMutation('/templates/delete',{id:row.id},'A sablon törölve.');
        })]));
    }
    if(!templatesList.children.length)templatesList.append(item('Még nincs mentett sablon.',[]));
  }catch{libStatus('A sablonok most nem tölthetők be.');}
  finally{templateLoading=false;}
}
let templateBusy=false;
async function templateMutation(path,body,success){
  if(templateBusy)return;templateBusy=true;
  try{await request(path,body);libStatus(success);await loadTemplates();}
  catch(e){libStatus(({invalid_template:'Adj meg sablonnevet, kérdést, különböző válaszokat és 1–20 percet.',
    template_limit:'Legfeljebb 50 sablon menthető fiókonként.'})[e.message]??'A sablon módosítása nem sikerült.');}
  finally{templateBusy=false;}
}
async function saveTemplate(row){
  if(!row.question||row.options.length<2||row.options.some(o=>!o)){libStatus('Előbb adj meg egy kérdést és legalább két választ.');return;}
  const name=prompt('Sablon neve:',row.question.slice(0,80))?.trim();if(!name)return;
  await templateMutation('/templates/save',{name,question:row.question,options:row.options,minutes:row.minutes??defaultMinutes},'A sablon mentve.');
}
el('save-template').onclick=()=>saveTemplate(draft());
more.onclick=()=>loadHistory(true);
library.addEventListener('toggle',()=>{if(library.open){loadHistory();loadTemplates();}});
