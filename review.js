/* review.js — 학생 분석 · 오늘의 복습 · 문항별 출력 조절 (textbook-bank.html 전용)
   ohdap.v1 에 더하는 것: 학습지.gradedAt{문항:채점일}, 학습지.lay{교재|문항:설정}, 학생.review{교재|문항:예정일}, design.reviewDays */
(function(){
'use strict';
const css=document.createElement('style');css.textContent=`
@media(max-width:1300px){header{flex-wrap:wrap;row-gap:6px;gap:8px;padding-left:12px;padding-right:12px}.tnav button{padding:8px 9px}}
.rvs{--g:#2F493C;--cr:#F3EEDD;--ln:#E2DCC8;background:#FBF9F2;padding:16px 20px 40px}.rvs .in{max-width:1100px;margin:0 auto}
.rvs button,.rvs select,.rvs input[type=date],#qbar button{font:inherit;border:1px solid var(--ln,#E2DCC8);background:#fff;border-radius:8px;padding:6px 12px;cursor:pointer}
.rvs button.pri{background:var(--g);border-color:var(--g);color:#fff;font-weight:700}.rvs button:disabled{opacity:.45;cursor:default}
.rvs .row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}.rvs .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:12px 0}
.rvs .c,.rvs .box{background:#fff;border:1px solid var(--ln);border-radius:12px;padding:12px 14px}.rvs .box{margin-bottom:12px;overflow-x:auto}.rvs small{color:#6F746C}
.rvs .c small{display:block}.rvs .c em{font-style:normal;font-size:28px;font-weight:800;color:var(--g)}.rvs h3{margin:0 0 8px;color:var(--g);font-size:17px}
.rvs table{width:100%;border-collapse:collapse;min-width:620px}.rvs th{background:var(--cr);text-align:left;font-size:14px}.rvs th,.rvs td{padding:8px;border-bottom:1px solid var(--ln)}
.rvs .bar{display:flex;gap:8px;align-items:center;margin:5px 0}.rvs .bar span{width:200px}.rvs .bar i{display:block;height:10px;background:var(--g);border-radius:5px}
.rvs .r{display:inline-block;border:1px solid var(--ln);border-radius:6px;padding:0 7px;margin:1px 4px 1px 0;font-size:13px}.rvs .r.x{background:var(--g);color:#fff;border-color:var(--g)}
.rvs .tag{background:var(--cr);color:var(--g);border-radius:9px;padding:0 8px;font-size:12px;font-weight:700}
#rvBadge:not(:empty){background:#F3EEDD;color:#2F493C;border-radius:9px;padding:0 7px;font-size:12px;font-weight:800;margin-left:5px}
#qbar{padding:8px 12px;background:#FBF9F2;border-bottom:1px solid #E2DCC8;gap:12px;flex-wrap:wrap;align-items:center;font-size:14px}
#qbar button{padding:3px 9px}#qbar button.on{background:#2F493C;color:#fff;border-color:#2F493C}#qbar button:disabled{opacity:.4}
#pvw .pg{position:relative;flex:none;width:calc(var(--z,100)*1%)}#pvw .pg img{width:100%;display:block;cursor:pointer}#pvw .hl{position:absolute;border:3px solid #2F493C;border-radius:4px;pointer-events:none}`;
document.head.appendChild(css);

const days=()=>{const d=S.data.design=S.data.design||{};return d.reviewDays||3};
const iso=d=>String(d).replace(/\./g,'-');
const addDays=(d,n)=>{const t=new Date(iso(d)+'T12:00:00');t.setDate(t.getDate()+n);return t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0')};
const md=d=>d?iso(d).slice(5).replace('-','.'):'-';
const names=()=>Object.keys(S.data.students||{});
const bname=bid=>{const b=bmeta(bid);return b?b.title+' '+b.sub:bid};
const iname=it=>BK[it.bid]?labOf(it.bid,it.key):it.key;

/* 학생의 문항별 이력. 유사 문제를 채점한 결과는 그 문제 자체의 기록으로 셈 */
function items(st){
  const map=new Map(),stu_=S.data.students[st]||{},h=(stu_.hist||[]).slice().sort((a,b)=>a.id-b.id);
  h.forEach(e=>{for(const k in (e.res||{})){
    const sim=k[0]==='~',full=sim?k.slice(1):e.bookId+'|'+k,[bid,key]=full.split('|');
    if(!bmeta(bid)||!key)continue;
    const it=map.get(full)||{id:full,bid,key,log:[]};map.set(full,it);
    const g=e.gradedAt&&e.gradedAt[k];
    it.log.push({sheet:e,res:e.res[k],round:e.round||1,date:g||e.date,est:!g});
  }});
  const out=[];
  map.forEach(it=>{
    const xs=it.log.filter(l=>l.res==='x');if(!xs.length)return;
    const last=it.log[it.log.length-1];
    it.wrong=xs.length;it.first=xs[0];it.last=last;it.open=last.res==='x';
    it.arch=!!last.sheet.archived;
    it.due=(stu_.review&&stu_.review[it.id])||addDays(last.date,days());
    out.push(it)});
  return out.sort((a,b)=>a.bid.localeCompare(b.bid)||(+a.key.split(':')[0]-+b.key.split(':')[0])||(+a.key.split(':')[1]-+b.key.split(':')[1]));
}
/* 고른 문항으로 새 학습지: 기존 2단계(상세 편집)로 넘김 */
async function make(st,list,what){
  if(!list.length){toast('문항을 골라 주세요');return}
  if(new Set(list.map(i=>i.bid)).size>1){toast('학습지는 교재 하나씩 만듭니다. 교재를 골라 주세요');return}
  const bid=list[0].bid,round=list.reduce((m,i)=>Math.max(m,...i.log.map(l=>l.round)),0)+1;
  await openBook(bid);S.student=st;renderStudents();
  S.sim.on=false;S.simOnly=false;S.sel=new Set(list.map(i=>i.key).filter(hasKey));S.manual=false;persist();S._edit=null;
  S._next={from:null,round,title:`${bname(bid)} ${what} ${round}차 · ${st}`,bookId:bid};
  await renderSim();renderList();goStep(2);
}
function grade(st,it){S.student=st;const i=S.data.students[st].hist.indexOf(it.last.sheet);if(i>=0)openGrade(i)}

/* ───── 학생 분석 ───── */
let aSt='',aBk='',picked=null;
function renderAn(){
  const el=document.getElementById('an'),N=names();if(!N.includes(aSt)){aSt=N[0]||'';picked=null}
  if(!aSt){el.innerHTML='<div class="in"><div class="box">아직 학생이 없습니다.</div></div>';return}
  const all=items(aSt),books=[...new Set(all.map(i=>i.bid))];
  if(aBk!=='*'&&!books.includes(aBk)){aBk=books.slice().sort((a,b)=>all.filter(i=>i.bid===b&&i.open).length-all.filter(i=>i.bid===a&&i.open).length)[0]||'*';picked=null}
  const L=aBk==='*'?all:all.filter(i=>i.bid===aBk);
  if(!picked)picked=new Set(L.filter(i=>i.open&&i.wrong>=2).map(i=>i.id));
  const open=L.filter(i=>i.open).length,rep=L.filter(i=>i.wrong>=2).length,done=L.length-open;
  const units={};L.forEach(i=>{const u=(BK[i.bid]?unitName(i.bid,i.key):'')||'단원 정보 없음',k=(aBk==='*'?bmeta(i.bid).sub+' ':'')+u,v=units[k]=units[k]||[0,0];v[0]++;if(i.open)v[1]++});
  const mx=Math.max(1,...Object.values(units).map(v=>v[0]));
  const sel=L.filter(i=>picked.has(i.id)),est=L.some(i=>i.first.est||i.last.est);
  el.innerHTML=`<div class="in"><div class="row"><select id="aSt">${N.map(n=>`<option${n===aSt?' selected':''}>${esc(n)}</option>`).join('')}</select>
  <select id="aBk"><option value="*">전체 교재</option>${books.map(b=>`<option value="${b}"${b===aBk?' selected':''}>${esc(bname(b))}</option>`).join('')}</select><span style="flex:1"></span>
  <button id="aRep">반복 미해결만 고르기</button><button class="pri" id="aMk"${sel.length?'':' disabled'}>고른 문제로 새 학습지 (${sel.length}문제)</button></div>
  <div class="cards"><div class="c"><small>누적 오답 문항</small><em>${L.length}</em></div><div class="c"><small>지금 미해결</small><em>${open}</em></div>
  <div class="c"><small>반복 오답 (2번 이상 틀림)</small><em>${rep}</em></div><div class="c"><small>해결률</small><em>${L.length?Math.round(done/L.length*100)+'%':'-'}</em><small>${L.length?L.length+'문항 중 '+done+'문항 해결':'채점 기록 없음'}</small></div></div>
  ${L.length?`<div class="box"><h3>단원별 오답</h3>${Object.entries(units).map(([u,v])=>`<div class="bar"><span>${esc(u)}</span><i style="width:${Math.round(v[0]/mx*220)}px"></i>${v[0]} (미해결 ${v[1]})</div>`).join('')}</div>
  <div class="box"><h3>문항별 재시험 이력</h3><table><tr><th></th><th>문항</th><th>차수 이력</th><th>처음 틀린 날</th><th>마지막 채점일</th><th>상태</th></tr>
  ${L.map(i=>`<tr><td><input type="checkbox" data-id="${i.id}"${picked.has(i.id)?' checked':''}></td><td>${esc((aBk==='*'?bname(i.bid)+' ':'')+iname(i))}</td>
  <td>${i.log.map(l=>`<span class="r${l.res==='x'?' x':''}">${l.round}차 ${l.res==='x'?'✕':'○'}</span>`).join('')}</td>
  <td>${md(i.first.date)}${i.first.est?'*':''}</td><td>${md(i.last.date)}${i.last.est?'*':''}</td><td>${i.open?'<b>미해결</b>':'해결'}</td></tr>`).join('')}</table>
  ${est?'<small>* 채점한 날짜가 저장되기 전의 기록이라 <b>학습지를 만든 날</b>입니다.</small>':''}</div>`:'<div class="box">틀림으로 채점한 기록이 아직 없습니다. 「내 오답 학습지」에서 채점하면 여기에 모입니다.</div>'}</div>`;
  el.querySelector('#aSt').onchange=e=>{aSt=e.target.value;aBk='';picked=null;renderAn()};
  el.querySelector('#aBk').onchange=e=>{aBk=e.target.value;picked=null;renderAn()};
  el.querySelectorAll('input[data-id]').forEach(c=>c.onchange=()=>{c.checked?picked.add(c.dataset.id):picked.delete(c.dataset.id);renderAn()});
  el.querySelector('#aRep').onclick=()=>{picked=null;renderAn()};
  el.querySelector('#aMk').onclick=()=>make(aSt,sel,'반복 오답');
}

/* ───── 오늘의 복습 ───── */
function reviewList(){return names().flatMap(st=>items(st).filter(i=>i.open&&!i.arch).map(i=>({st,i})))}
function renderRv(){
  const el=document.getElementById('rv'),t=iso(today()),all=reviewList(),due=all.filter(x=>x.i.due<=t),later=all.filter(x=>x.i.due>t).sort((a,b)=>a.i.due.localeCompare(b.i.due));
  const groups={};due.forEach(x=>{(groups[x.st+'\u0001'+x.i.bid]=groups[x.st+'\u0001'+x.i.bid]||[]).push(x)});
  const row=(x,who)=>`<tr>${who?`<td><b>${esc(x.st)}</b></td>`:''}<td>${esc((who?bname(x.i.bid)+' ':'')+iname(x.i))}</td><td>${x.i.wrong}번 틀림</td>
    <td><input type="date" value="${x.i.due}" data-st="${esc(x.st)}" data-id="${x.i.id}">${x.i.due<t?' <span class="tag">지남</span>':''}</td><td><button data-g="${esc(x.st)}" data-id="${x.i.id}">채점</button></td></tr>`;
  el.innerHTML=`<div class="in"><div class="row"><b style="font-size:19px;color:#2F493C">오늘의 복습 · ${md(t)}</b><span style="flex:1"></span>
   <label><small>틀리면 다음 복습일</small> <select id="rvDays">${[1,3,7,14].map(n=>`<option value="${n}"${n===days()?' selected':''}>${n}일 뒤</option>`).join('')}</select></label></div><br>
   ${Object.keys(groups).map((g,n)=>{const G=groups[g],x=G[0];return `<div class="box"><div class="row"><h3 style="margin:0">${esc(x.st)} · ${esc(bname(x.i.bid))}</h3><span style="flex:1"></span><button class="pri" data-mk="${n}">복습지 만들기 (${G.length}문제)</button></div>
     <table><tr><th>문항</th><th>틀린 횟수</th><th>복습 예정일</th><th></th></tr>${G.map(y=>row(y)).join('')}</table></div>`}).join('')||'<div class="box">오늘 복습할 문제가 없습니다.</div>'}
   ${later.length?`<details class="box"><summary>앞으로 예정 ${later.length}문항</summary><table><tr><th>학생</th><th>문항</th><th>틀린 횟수</th><th>복습 예정일</th><th></th></tr>${later.map(y=>row(y,1)).join('')}</table></details>`:''}
   <small>맞음으로 채점한 문제는 목록에서 빠집니다. 보관한 학습지의 문제는 표시하지 않습니다.</small></div>`;
  el.querySelector('#rvDays').onchange=e=>{days();S.data.design.reviewDays=+e.target.value;save();refresh()};
  el.querySelectorAll('input[type=date]').forEach(c=>c.onchange=()=>{const s=S.data.students[c.dataset.st];s.review=s.review||{};
    if(c.value)s.review[c.dataset.id]=c.value;else delete s.review[c.dataset.id];save();refresh()});
  el.querySelectorAll('[data-g]').forEach(b=>b.onclick=()=>{const x=all.find(y=>y.st===b.dataset.g&&y.i.id===b.dataset.id);grade(x.st,x.i)});
  el.querySelectorAll('[data-mk]').forEach(b=>b.onclick=()=>{const G=Object.values(groups)[+b.dataset.mk];make(G[0].st,G.map(y=>y.i),'복습')});
}
const shown=id=>document.getElementById(id).style.display!=='none';
function refresh(){
  const t=iso(today()),n=reviewList().filter(x=>x.i.due<=t).length;
  document.getElementById('rvBadge').textContent=n||'';
  if(shown('an'))renderAn();if(shown('rv'))renderRv();
}
document.getElementById('navAn').onclick=()=>{picked=null;showScr('an');renderAn()};
document.getElementById('navRv').onclick=()=>{showScr('rv');refresh()};

/* ───── 문항별 출력 조절 (3단계 미리보기에서 문제를 누름) ───── */
let PG=[];
function bindPreview(pages){
  PG=pages;const pvw=document.getElementById('pvw');
  pvw.querySelectorAll(':scope>img').forEach((img,n)=>{
    const w=document.createElement('div');w.className='pg';img.replaceWith(w);w.appendChild(img);
    img.onclick=ev=>{const r=img.getBoundingClientRect(),x=(ev.clientX-r.left)*PW/r.width,y=(ev.clientY-r.top)*PH/r.height;
      const b=(pages[n].boxes||[]).find(b=>x>=b.x&&x<=b.x+b.w&&y>=b.y-10&&y<=b.y+b.h);
      if(b){S._cur=b.id;bar();mark()}};
  });
  mark();bar();
}
function mark(){
  const pvw=document.getElementById('pvw');pvw.querySelectorAll('.hl').forEach(e=>e.remove());
  pvw.querySelectorAll('.pg').forEach((w,n)=>{const b=((PG[n]||{}).boxes||[]).find(b=>b.id===S._cur);if(!b)return;
    const h=document.createElement('div');h.className='hl';Object.assign(h.style,{left:(b.x-12)/PW*100+'%',top:(b.y-8)/PH*100+'%',width:(b.w+24)/PW*100+'%',height:(b.h+12)/PH*100+'%'});w.appendChild(h)});
}
function bar(){
  const el=document.getElementById('qbar'),all=PG.flatMap(p=>p.boxes||[]),b=all.find(x=>x.id===S._cur);
  el.style.display=all.length?'flex':'none';if(!all.length)return;
  if(!b){el.innerHTML='<span>문제 하나만 바꾸려면 아래 미리보기에서 <b>그 문제를 누르세요</b>.</span>';return}
  const o=(S._lay&&S._lay[b.id])||{},split=+dz().split;
  const seg=(k,label,opts,off)=>`<span>${label} ${opts.map(([v,t])=>`<button data-k="${k}" data-v="${v}"${String(o[k]===undefined?'':o[k])===String(v)?' class="on"':''}${off?' disabled title="기본 배치에서 쓸 수 있습니다"':''}>${t}</button>`).join('')}</span>`;
  el.innerHTML=`<b>${String(b.no).padStart(2,'0')}번</b>${seg('s','풀이 공간',[['','기본'],[0,'없음'],[160,'작게'],[280,'보통'],[420,'크게'],[640,'아주 크게']])}
   ${seg('z','그림',[[70,'70%'],[85,'85%'],['','100%'],[115,'115%']])}${seg('w','폭',[['','반쪽'],[2,'전체']],split)}${seg('m','위 여백',[['','기본'],[60,'넓게']])}
   <label><input type="checkbox" id="qb"${o.b?' checked':''}> 다음 칸에서 시작</label><button id="qr">기본값</button><button id="qc">닫기</button>`;
  const set=(k,v)=>{S._lay=S._lay||{};const cur=S._lay[b.id]=S._lay[b.id]||{};if(v===''||v===false)delete cur[k];else cur[k]=v;if(!Object.keys(cur).length)delete S._lay[b.id];bar();schedPV()};
  el.querySelectorAll('button[data-k]').forEach(x=>x.onclick=()=>set(x.dataset.k,x.dataset.v===''?'':+x.dataset.v));
  el.querySelector('#qb').onchange=e=>set('b',e.target.checked?1:'');
  el.querySelector('#qr').onclick=()=>{delete S._lay[b.id];bar();schedPV()};
  el.querySelector('#qc').onclick=()=>{S._cur=null;bar();mark()};
}
window.RV={refresh,bindPreview,items,reviewList};
})();
