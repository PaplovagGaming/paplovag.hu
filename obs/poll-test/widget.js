const id=s=>document.getElementById(s), root=id('widget');
let state=null,stamp=0, renderedKey='';
const cache=[];
function render(){
  const r=state?.round, now=state?state.serverNow+performance.now()-stamp:0;
  if(!r||(r.hideAt&&now>=r.hideAt)){root.hidden=true;return;}
  root.hidden=false;
  root.classList.toggle('result',r.state==='result');
  root.classList.toggle('fade',r.state==='result'&&now>=r.hideAt-2000);
  id('question').textContent=r.question;
  id('status').textContent=r.state==='result'?'HELYES VÁLASZ':now>=r.deadline?'Eredményre várunk':Math.ceil((r.deadline-now)/1000)+' mp';
  const key=r.id+':'+r.state;
  if(key!==renderedKey){
    renderedKey=key;
    root.style.setProperty('--since', -Math.max(0,now-(r.finished??now))+'ms');
    cache.splice(0,cache.length,...r.options.map((o,i)=>{
      const row=document.createElement('article');
      const name=document.createElement('strong'),meta=document.createElement('span');
      row.className='choice'+(r.state==='result'?(i===r.correct?' win':' lose'):'');
      name.textContent='!'+String.fromCharCode(97+i)+' · '+o.name;
      row.append(name,meta);
      return {row,meta};
    }));
    id('options').replaceChildren(...cache.map(c=>c.row));
  }
  for(const [i,o] of r.options.entries())cache[i].meta.textContent=o.people+' szavazó · '+o.stakes.toLocaleString('hu-HU')+' tesztpont';
}
const token=location.hash.slice(1);
let stopped=!/^[A-Za-z0-9_-]{20,128}$/.test(token);
async function refresh(){
  if(stopped)return;
  try {
    const reply=await fetch('/api/mod/poll-test/widget',{headers:{authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(3000)});
    if(reply.status===401||reply.status===403){stopped=true;state=null;render();return;}
    if(!reply.ok)return;
    const next=await reply.json();
    if(state?.round&&!next.round)stopped=true;
    stamp=performance.now();state=next;render();
  } catch {} finally {if(!stopped)setTimeout(refresh,state?.round?1000:2500);}
}
if(!stopped){refresh();setInterval(render,150);}
