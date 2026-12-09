const el=x=>document.getElementById('poll-test-'+x), form=el('open'), result=el('result');
const choice=i=>String.fromCharCode(65+i);
let round, pinned, busy=false, loading=false, seq=0, disabled=false;
const fmt=new Intl.NumberFormat('hu-HU');
const errors={poll_test_unavailable:'A teszt adatbázisa nem kész.',round_active:'Már van futó tesztkör.',
  invalid_settings:'Adj meg különböző válaszokat és érvényes időtartamot.',retry:'Az állapot megváltozott; próbáld újra.',
  not_waiting:'A szavazás még nincs lezárva.',not_found:'Nincs ilyen saját tesztkör.'};
const announce=text=>el('status').textContent=text;
function add(){
  const n=el('options').children.length;if(n>=8)return;
  const label=document.createElement('label'),input=document.createElement('input');
  label.append(choice(n)+' válasz');input.maxLength=70;input.required=true;
  label.append(input);
  if(n>=2){const remove=Object.assign(document.createElement('button'),{type:'button',className:'button secondary',textContent:'Eltávolítás'});
    remove.onclick=()=>{label.remove();[...el('options').children].forEach((e,i)=>e.firstChild.textContent=choice(i)+' válasz');el('add').disabled=false;};label.append(remove);}
  el('options').append(label);el('add').disabled=el('options').children.length>=8;
}
async function request(path='',data){
  const res=await fetch('/api/mod/poll-test'+path,{credentials:'same-origin',cache:'no-store',
    ...(data?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)}:{})});
  const payload=await res.json();if(!res.ok)throw Error(payload.error);
  return payload;
}
function draw(data){
  const old=round?.id;round=data.round;
  const waiting=round?.state==='waiting';
  result.hidden=!waiting;el('cancel').hidden=!round||round.state==='result';
  form.querySelector('[type=submit]').disabled=busy||disabled||!!round;
  const output=round?round.question+' · '+(waiting?'Eredményre várunk':round.state==='result'?'Kihirdetve':Math.max(0,Math.ceil((round.deadline-data.serverNow)/1000))+' mp'):'Nincs saját aktív tesztkör.';
  announce(output);
  el('balances').textContent=(data.balances??[]).map(b=>b.platform+': '+fmt.format(b.balance)+' tesztpont').join(' · ');
  const recent=new Set(data.probes?.map(p=>p.platform));
  el('probes').textContent='Utolsó 5 perc: '+['Kick','YouTube','Twitch'].map(p=>p+' '+(recent.has(p.toLowerCase())?'✓':'–')).join(' · ');
  for(const field of form.querySelectorAll('input[name="destination"]')){
    field.disabled=!!round||!recent.has(field.value);
    if(!round&&!recent.has(field.value))field.checked=false;
  }
  const delivered=(data.deliveries??[]).map(d=>d.platform+' / '+({open:'Indulás',close:'Idő lejárt',result:'Eredmény'}[d.kind]??d.kind));
  el('deliveries').textContent=delivered.length?'A botnak átadva: '+delivered.join(' · '):'';
  el('tallies').replaceChildren(...(round?.options??[]).map((o,i)=>Object.assign(document.createElement('li'),{textContent:`!${choice(i).toLowerCase()} · ${o.name} · ${o.people} szavazó · ${fmt.format(o.stakes)} tesztpont`})));
  if(old!==round?.id){seq++;pinned=null;el('correct').replaceChildren(new Option('Válassz…',''),...(round?.options??[]).map((o,i)=>new Option(o.name,i)));el('settlement').textContent='';result.querySelector('button').disabled=true;}
  const token=round?.id&&sessionStorage.getItem('poll-test-widget:'+round.id);
  if(token){el('widget-link').href='/obs/poll-test/#'+encodeURIComponent(token);el('widget-link').hidden=false;}else el('widget-link').hidden=true;
}
async function refresh(){if(loading||busy)return;loading=true;
  try{const data=await request();disabled=false;draw(data);}catch(e){disabled=true;form.querySelector('[type=submit]').disabled=true;announce(errors[e.message]??'A teszt szolgáltatása nem elérhető.');}finally{loading=false;}}
async function operation(fn){if(busy)return;busy=true;try{await fn();}catch(e){announce(errors[e.message]??'A kért művelet nem sikerült.');}finally{busy=false;await refresh();}}
form.onsubmit=e=>{e.preventDefault();const f=new FormData(form);
  operation(async()=>{const r=await request('/open',{question:f.get('question'),minutes:Number(f.get('minutes')),destinations:f.getAll('destination'),options:[...el('options').querySelectorAll('input')].map(i=>i.value)});
    sessionStorage.setItem('poll-test-widget:'+r.round.id,r.token);
  });};
el('correct').onchange=async()=>{
  const n=++seq,poll=round?.id,raw=el('correct').value;pinned=null;result.querySelector('button').disabled=true;el('settlement').textContent='';
  if(!poll||raw==='')return;
  try{const p=await request('/preview',{id:poll,correct:Number(raw)});
    if(n!==seq||round?.id!==poll)return;
    el('settlement').textContent=`Vesztes tét: ${p.losers} · Bónusz: ${p.pool} · Kiegészítés: ${p.supplement}. `+
      p.awards.map(a=>`${a.platform}: ${a.stake} visszajár + ${a.bonus} bónusz`).join(' · ');
    pinned={id:poll,correct:Number(raw)};result.querySelector('button').disabled=false;
  }catch(e){announce(errors[e.message]??'Az előnézet nem elérhető.');}};
result.onsubmit=e=>{e.preventDefault();if(!pinned||!confirm('Kihirdeted a teszt eredményét?'))return;
  const plan=pinned;operation(()=>request('/finish',plan));};
el('cancel').onclick=()=>{if(round&&confirm('Törlöd a próbakört?')){const id=round.id;operation(()=>request('/cancel',{id}));}};
el('add').onclick=add;add();add();document.addEventListener('poll-test-open',refresh);
setInterval(()=>{if(!document.hidden&&!document.getElementById('view-poll-test').hidden)refresh();},1500);
