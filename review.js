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
.rvs .box .row{border:0;padding:0;margin-left:0;background:none}
.rvs .bar{display:flex;gap:8px;align-items:center;margin:5px 0}.rvs .bar span{width:200px}.rvs .bar i{display:block;height:10px;background:var(--g);border-radius:5px}
.rvs .r{display:inline-block;border:1px solid var(--ln);border-radius:6px;padding:0 7px;margin:1px 4px 1px 0;font-size:13px}.rvs .r.x{background:var(--g);color:#fff;border-color:var(--g)}
.rvs .tag{background:var(--cr);color:var(--g);border-radius:9px;padding:0 8px;font-size:12px;font-weight:700}
button.r{cursor:pointer;background:#fff;padding:1px 7px;font-size:13px;border-radius:6px}.rvs button.r.x{background:var(--g);color:#fff;border-color:var(--g)}
.rvs table.ut{min-width:520px}.rvs tr.u{cursor:pointer}.rvs tr.u.on{background:var(--cr)}.rvs button.lk{border:0;background:none;padding:0;color:var(--g);font-weight:700;text-decoration:underline}
.rvs-d label{display:flex;gap:8px;align-items:center;justify-content:space-between;margin:8px 0}.rvs-d select,.rvs-d input{font:inherit;padding:6px 10px;border:1px solid #E2DCC8;border-radius:8px}.rvs-l{max-height:40vh;overflow:auto;background:#F3EEDD;border-radius:8px;padding:8px 12px;margin-bottom:10px}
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

/* 집계 기준(프로그램 전체 공통)
   - 오답 학습지에 처음 담긴 것 = 최초 오답 1회 (교재에서 틀린 문제를 고른 것)
   - 이후 채점에서 「틀림」이 나올 때마다 +1 (학습지 하나당 한 번)
   - 2회 이상 = 반복 오답. 해결돼도 이력은 유지
   - 해결 = 가장 최근 채점이 「맞음」
   문항 고유번호는 교재|구간:번호. 유사 문제는 채점에서 틀렸을 때 그 문제 자체의 오답으로 셈 */
function items(st){
  const map=new Map(),stu_=S.data.students[st]||{},h=(stu_.hist||[]).slice().sort((a,b)=>a.id-b.id);
  const get=full=>{const [bid,key]=full.split('|');if(!bmeta(bid)||!key)return null;let it=map.get(full);if(!it)map.set(full,it={id:full,bid,key,init:null,log:[]});return it};
  h.forEach(e=>{
    const add=(it,k,isBase)=>{if(!it)return;
      let l=it.log.find(x=>x.sheet===e);
      const res=(e.res||{})[k],g=e.gradedAt&&e.gradedAt[k];
      if(l){if(res==='x'&&l.res!=='x')Object.assign(l,{k,res,date:g||e.date,est:!g});return}
      if(isBase&&!it.init)it.init=e;
      it.log.push({sheet:e,k,res,round:e.round||1,date:g||e.date,est:!g})};
    (e.keys||[]).forEach(k=>add(get(e.bookId+'|'+k),k,true));
    simKeysOf(e).forEach(k=>add(get(k.slice(1)),k,false));
  });
  const out=[];
  map.forEach(it=>{
    const graded=it.log.filter(l=>l.res),xs=graded.filter(l=>l.res==='x');
    it.wrong=(it.init?1:0)+xs.length;if(!it.wrong)return;
    it.lastG=graded[graded.length-1]||null;it.open=!it.lastG||it.lastG.res!=='o';it.rep=it.wrong>=2;
    it.first=it.init?{date:it.init.date,est:true}:xs[0];
    it.arch=!!it.log[it.log.length-1].sheet.archived;
    it.sig=it.lastG?it.lastG.sheet.id+':'+it.lastG.res+':'+it.lastG.date:'none';
    it.done=!!(stu_.done&&stu_.done[it.id]&&stu_.done[it.id].sig===it.sig);
    const set_=stu_.review&&stu_.review[it.id]; /* 날짜 형식이 아닌 값(손상된 백업 등)은 무시 */
    it.due=(typeof set_==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(set_)?set_:null)||(it.lastG&&it.lastG.res==='x'?addDays(it.lastG.date,days()):null);
    out.push(it)});
  return out.sort((a,b)=>a.bid.localeCompare(b.bid)||(+a.key.split(':')[0]-+b.key.split(':')[0])||(+a.key.split(':')[1]-+b.key.split(':')[1]));
}
function wrongCount(st,id){const it=items(st).find(i=>i.id===id);return it?it.wrong:0}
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
function popup(html){
  const ov=document.createElement('div');ov.className='delov';ov.innerHTML=`<div class="deld rvs-d" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(ov);const close=()=>ov.remove();ov.onclick=e=>{if(e.target===ov)close()};
  ov.querySelectorAll('[data-x]').forEach(b=>b.onclick=close);return{ov,close};
}
/* 만들기 전 문항 확인 */
function confirmMake(st,list,what){
  if(!list.length){toast('선택한 문항이 없습니다');return}
  if(new Set(list.map(i=>i.bid)).size>1){toast('학습지는 교재 하나씩 만듭니다. 교재를 골라 주세요');return}
  const p=popup(`<h3>${esc(st)} · ${esc(bname(list[0].bid))}</h3><p>아래 <b>${list.length}문제</b>로 학습지를 만듭니다.</p>
    <div class="rvs-l">${list.map((i,n)=>`<div>${n+1}. ${esc(iname(i))} <small>${i.wrong}번 틀림 · ${i.open?'미해결':'해결'}</small></div>`).join('')}</div>
    <button class="svo main" data-ok>상세 편집으로</button><button class="svo mid" data-x>취소</button>`);
  p.ov.querySelector('[data-ok]').onclick=()=>{p.close();make(st,list,what)};
}
function grade(st,it){S.student=st;const l=it.lastG||it.log[it.log.length-1];const i=S.data.students[st].hist.indexOf(l.sheet);if(i>=0)openGrade(i)}
/* 한 차수의 채점 수정·취소 */
function editOne(st,it,l){
  const p=popup(`<h3>${esc(iname(it))} · ${l.round}차</h3><p>${esc(htitle(l.sheet))}</p>
    <label>결과 <select data-r><option value="">채점 안 함(취소)</option><option value="o">맞음 ○</option><option value="x">틀림 ✕</option></select></label>
    <label>채점일 <input type="date" data-d></label><small>${l.res&&l.est?'채점일 기록이 없습니다. 비워 두면 그대로 둡니다.':'비워 두면 오늘로 저장합니다.'}</small>
    <button class="svo main" data-ok>저장</button><button class="svo mid" data-x>취소</button>`);
  const R=p.ov.querySelector('[data-r]'),D=p.ov.querySelector('[data-d]');R.value=l.res||'';D.value=l.res&&!l.est?iso(l.date):'';
  p.ov.querySelector('[data-ok]').onclick=()=>{
    const v=R.value||null,on=D.value?D.value.replace(/-/g,'.'):(l.res&&l.est?null:undefined);
    if(D.value&&D.value>iso(today())){toast('채점일은 오늘까지만 넣을 수 있습니다');return}
    S.student=st;setRes(l.sheet,l.k,v,on);save();p.close();refresh();toast('저장했습니다')};
}
const BADGE=l=>l.res==='x'?'✕':l.res==='o'?'○':'채점 전';
const dateText=l=>l.est?`${md(l.date)}<small> 생성일 기준</small>`:md(l.date);

/* ───── 학생 분석 ───── */
let aSt='',aBk='',aUnit='',picked=null,touched=false; /* 손대기 전에는 미해결 반복 오답이 기본 선택 */
const uname=i=>((BK[i.bid]?unitName(i.bid,i.key):'')||'단원 정보 없음');
function renderAn(){
  const el=document.getElementById('an'),N=names();if(!N.includes(aSt)){aSt=N[0]||'';picked=null;aUnit=''}
  if(!aSt){el.innerHTML='<div class="in"><div class="box">아직 학생이 없습니다.</div></div>';return}
  const all=items(aSt),books=[...new Set(all.map(i=>i.bid))];
  if(aBk!=='*'&&!books.includes(aBk)){aBk=books.slice().sort((a,b)=>all.filter(i=>i.bid===b&&i.open).length-all.filter(i=>i.bid===a&&i.open).length)[0]||'*';picked=null;aUnit=''}
  const L=aBk==='*'?all:all.filter(i=>i.bid===aBk);
  if(!picked)touched=false;
  if(!picked||!touched)picked=new Set(L.filter(i=>i.open&&i.rep).map(i=>i.id));
  const ukey=i=>(aBk==='*'?bmeta(i.bid).sub+' ':'')+uname(i);
  const units={};L.forEach(i=>{const v=units[ukey(i)]=units[ukey(i)]||{n:0,open:0,rep:0};v.n++;if(i.open)v.open++;if(i.rep)v.rep++});
  if(aUnit&&!units[aUnit])aUnit='';
  const V=aUnit?L.filter(i=>ukey(i)===aUnit):L;
  const open=L.filter(i=>i.open),rep=L.filter(i=>i.rep),repOpen=rep.filter(i=>i.open).length,done=L.length-open.length,ungraded=open.filter(i=>!i.lastG).length;
  const mx=Math.max(1,...Object.values(units).map(v=>v.n));
  const sel=L.filter(i=>picked.has(i.id)),solvedSel=sel.filter(i=>!i.open).length;
  const hidden=sel.filter(i=>!V.includes(i)).length;
  const label=!sel.length?'선택한 문항이 없습니다':solvedSel?`선택한 ${sel.length}문제로 학습지 만들기 (해결 ${solvedSel} 포함)`:`선택한 미해결 ${sel.length}문제로 학습지 만들기`;
  const edits=[];(S.data.students[aSt].hist||[]).forEach(e=>(e.edits||[]).forEach((x,n)=>edits.push({e,x,n})));
  const R=v=>v==='x'?'✕':v==='o'?'○':'취소';
  el.innerHTML=`<div class="in"><div class="row"><select id="aSt">${N.map(n=>`<option${n===aSt?' selected':''}>${esc(n)}</option>`).join('')}</select>
  <select id="aBk"><option value="*">전체 교재</option>${books.map(b=>`<option value="${b}"${b===aBk?' selected':''}>${esc(bname(b))}</option>`).join('')}</select><span style="flex:1"></span>
  <button class="pri" id="aMk"${sel.length?'':' disabled'}>${label}</button></div>
  <div class="cards"><div class="c"><small>누적 오답 문항</small><em>${L.length}</em></div>
  <div class="c"><small>지금 미해결</small><em>${open.length}</em><small>${ungraded?'그중 재시험 전 '+ungraded:'&nbsp;'}</small></div>
  <div class="c"><small>반복 오답 (2번 이상 틀림)</small><em>${rep.length}</em><small>미해결 ${repOpen} · 해결 ${rep.length-repOpen}</small></div>
  <div class="c"><small>해결률</small><em>${L.length?Math.round(done/L.length*100)+'%':'-'}</em><small>${L.length?L.length+'문항 중 '+done+'문항 해결':'기록 없음'}</small></div></div>
  ${L.length?`<div class="box"><h3>단원별 오답</h3><table class="ut"><tr><th>단원</th><th></th><th>전체</th><th>미해결</th><th>반복</th><th>해결률</th></tr>
  ${Object.entries(units).map(([u,v])=>`<tr class="u${u===aUnit?' on':''}" data-u="${esc(u)}"><td><button class="lk">${esc(u)}</button></td><td><i style="display:block;height:10px;background:var(--g);border-radius:5px;width:${Math.round(v.n/mx*180)}px"></i></td><td>${v.n}</td><td>${v.open}</td><td>${v.rep}</td><td>${Math.round((v.n-v.open)/v.n*100)}%</td></tr>`).join('')}</table></div>
  <div class="box" id="aList"><div class="row"><h3 style="margin:0">문항별 재시험 이력${aUnit?' · '+esc(aUnit):''}</h3>${aUnit?'<button id="aAllU">모든 단원 보기</button>':''}<span style="flex:1"></span>
   <button id="aAll">전체 선택</button><button id="aNone">선택 해제</button><button id="aRep">반복 미해결 우선 선택</button></div>
   <div class="row" style="margin:8px 0"><span>고른 미해결 문항을 복습 목록에</span><input type="date" id="aDate" value="${iso(today())}"><button id="aAdd"${sel.some(i=>i.open)?'':' disabled'}>오늘의 복습에 추가</button>${hidden?`<small>다른 단원에서 고른 ${hidden}문항 포함</small>`:''}</div>
  <table><tr><th></th><th>문항</th><th>차수 이력 <small>(눌러서 수정)</small></th><th>오답 횟수</th><th>처음 틀린 날</th><th>마지막 채점일</th><th>상태</th></tr>
  ${V.map(i=>`<tr><td><input type="checkbox" data-id="${i.id}"${picked.has(i.id)?' checked':''}></td><td>${esc((aBk==='*'?bname(i.bid)+' ':'')+iname(i))}</td>
  <td>${i.log.map((l,n)=>`<button class="r${l.res==='x'?' x':''}" data-h="${i.id}" data-n="${n}">${l.round}차 ${BADGE(l)}</button>`).join('')}</td>
  <td>${i.wrong}${i.rep?' <span class="tag">반복</span>':''}</td><td>${dateText(i.first)}</td><td>${i.lastG?dateText(i.lastG):'<small>기록 없음</small>'}</td><td>${i.open?'<b>미해결</b>':'해결'}</td></tr>`).join('')}</table>
  <small>처음 틀린 날짜는 따로 저장되지 않아 첫 학습지를 만든 날로 표시합니다.</small></div>
  ${edits.length?`<details class="box"><summary>채점 수정 기록 ${edits.length}건</summary>${edits.slice(-10).reverse().map(({e,x,n})=>{const k=x.k[0]==='~'?x.k.slice(1):e.bookId+'|'+x.k,[b,q]=k.split('|');return `<div class="row" style="margin-top:6px"><span>${md(x.on)} · ${esc(BK[b]?labOf(b,q):q)} · ${e.round||1}차 ${R(x.prev)} → ${R(x.next)}</span><button data-u1="${e.id}" data-n="${n}">이전 값으로</button></div>`}).join('')}</details>`:''}`
  :'<div class="box">아직 오답 기록이 없습니다. 「+ 오답 만들기」로 학습지를 저장하면 여기에 모입니다.</div>'}</div>`;
  const $1=q=>el.querySelector(q),on=(q,f)=>{const x=$1(q);if(x)x.onclick=f};
  $1('#aSt').onchange=e=>{aSt=e.target.value;aBk='';aUnit='';picked=null;renderAn()};
  $1('#aBk').onchange=e=>{aBk=e.target.value;aUnit='';picked=null;renderAn()};
  el.querySelectorAll('input[data-id]').forEach(c=>c.onchange=()=>{touched=true;c.checked?picked.add(c.dataset.id):picked.delete(c.dataset.id);renderAn()});
  on('#aAll',()=>{touched=true;V.forEach(i=>picked.add(i.id));renderAn()});
  on('#aNone',()=>{touched=true;picked=new Set();renderAn()});
  on('#aRep',()=>{touched=true;picked=new Set(V.filter(i=>i.open&&i.rep).map(i=>i.id));if(!picked.size)toast('미해결 반복 오답이 없습니다');renderAn()});
  on('#aAllU',()=>{aUnit='';renderAn()});
  el.querySelectorAll('tr.u').forEach(r=>r.onclick=()=>{aUnit=r.dataset.u;renderAn();document.getElementById('aList').scrollIntoView({behavior:'smooth'})});
  el.querySelectorAll('[data-h]').forEach(b=>b.onclick=()=>{const i=L.find(x=>x.id===b.dataset.h);editOne(aSt,i,i.log[+b.dataset.n])});
  el.querySelectorAll('[data-u1]').forEach(b=>b.onclick=()=>{const e=S.data.students[aSt].hist.find(z=>z.id===+b.dataset.u1),x=e.edits[+b.dataset.n];S.student=aSt;setRes(e,x.k,x.prev,x.prevAt);save();refresh();toast('이전 값으로 돌렸습니다')});
  on('#aAdd',()=>{const d=$1('#aDate').value||iso(today()),s=S.data.students[aSt],T=sel.filter(i=>i.open);
    s.review=s.review||{};T.forEach(i=>{s.review[i.id]=d;if(s.done)delete s.done[i.id]});save();refresh();
    const arch=T.filter(i=>i.arch).length;toast(`${T.length-arch}문항을 ${md(d)} 복습에 넣었습니다`+(arch?` (보관한 ${arch}문항은 표시되지 않습니다)`:''))});
  on('#aMk',()=>confirmMake(aSt,sel,sel.every(i=>i.rep)?'반복 오답':'오답'));
}

/* ───── 오늘의 복습 ───── */
function reviewList(){return names().flatMap(st=>items(st).filter(i=>i.open&&!i.arch&&!i.done&&i.due).map(i=>({st,i})))}
const prio=(a,b)=>(b.i.rep-a.i.rep)||(b.i.wrong-a.i.wrong)||a.i.due.localeCompare(b.i.due);
function renderRv(){
  const el=document.getElementById('rv'),t=iso(today()),all=reviewList(),due=all.filter(x=>x.i.due<=t).sort(prio),later=all.filter(x=>x.i.due>t).sort((a,b)=>a.i.due.localeCompare(b.i.due));
  const groups={};due.forEach(x=>{(groups[x.st+'\u0001'+x.i.bid]=groups[x.st+'\u0001'+x.i.bid]||[]).push(x)});
  const doneToday=names().flatMap(st=>items(st).filter(i=>i.done&&S.data.students[st].done[i.id].on===today()).map(i=>({st,i})));
  const row=(x,who)=>`<tr>${who?`<td><b>${esc(x.st)}</b></td>`:''}<td>${esc((who?bname(x.i.bid)+' ':'')+iname(x.i))}${x.i.rep?' <span class="tag">반복</span>':''}</td><td>${x.i.wrong}번</td>
    <td><input type="date" value="${x.i.due}" data-st="${esc(x.st)}" data-id="${x.i.id}">${x.i.due<t?' <span class="tag">지남</span>':''}</td>
    <td style="white-space:nowrap"><button data-g="${esc(x.st)}" data-id="${x.i.id}">채점</button> <button data-dn="${esc(x.st)}" data-id="${x.i.id}">복습 완료</button></td></tr>`;
  el.innerHTML=`<div class="in"><div class="row"><b style="font-size:19px;color:#2F493C">오늘의 복습 · ${md(t)}</b><span style="flex:1"></span>
   <label><small>틀리면 다음 복습일</small> <select id="rvDays">${[1,3,7,14].map(n=>`<option value="${n}"${n===days()?' selected':''}>${n}일 뒤</option>`).join('')}</select></label></div><br>
   ${Object.keys(groups).map((g,n)=>{const G=groups[g],x=G[0];return `<div class="box"><div class="row"><h3 style="margin:0">${esc(x.st)} · ${esc(bname(x.i.bid))}</h3><span style="flex:1"></span><button class="pri" data-mk="${n}">복습지 만들기 (${G.length}문제)</button></div>
     <table><tr><th>문항</th><th>틀린 횟수</th><th>복습 예정일</th><th></th></tr>${G.map(y=>row(y)).join('')}</table></div>`}).join('')||'<div class="box">오늘 복습할 문제가 없습니다.</div>'}
   ${later.length?`<details class="box"><summary>앞으로 예정 ${later.length}문항</summary><table><tr><th>학생</th><th>문항</th><th>틀린 횟수</th><th>복습 예정일</th><th></th></tr>${later.map(y=>row(y,1)).join('')}</table></details>`:''}
   ${doneToday.length?`<details class="box"><summary>오늘 복습 완료 ${doneToday.length}문항</summary>${doneToday.map(x=>`<div class="row" style="margin-top:6px"><span>${esc(x.st)} · ${esc(iname(x.i))}</span><button data-un="${esc(x.st)}" data-id="${x.i.id}">완료 취소</button></div>`).join('')}</details>`:''}
   <small>「복습 완료」는 목록에서만 빼며, 해결 여부는 「채점」 결과로 정해집니다. 맞음으로 채점한 문제와 보관한 학습지의 문제는 표시하지 않습니다.</small></div>`;
  const find=(st,id)=>items(st).find(i=>i.id===id);
  const log=(s,id,act)=>(s.reviewLog=s.reviewLog||[]).push({id,on:today(),act,at:Date.now()});
  el.querySelector('#rvDays').onchange=e=>{days();S.data.design.reviewDays=+e.target.value;save();refresh()};
  el.querySelectorAll('input[type=date]').forEach(c=>c.onchange=()=>{const s=S.data.students[c.dataset.st];s.review=s.review||{};
    if(c.value)s.review[c.dataset.id]=c.value;else delete s.review[c.dataset.id];save();refresh()});
  el.querySelectorAll('[data-g]').forEach(b=>b.onclick=()=>grade(b.dataset.g,find(b.dataset.g,b.dataset.id)));
  el.querySelectorAll('[data-dn]').forEach(b=>b.onclick=()=>{const st=b.dataset.dn,id=b.dataset.id,s=S.data.students[st];(s.done=s.done||{})[id]={on:today(),sig:find(st,id).sig};log(s,id,'done');save();refresh()});
  el.querySelectorAll('[data-un]').forEach(b=>b.onclick=()=>{const s=S.data.students[b.dataset.un];delete s.done[b.dataset.id];log(s,b.dataset.id,'undo');save();refresh()});
  el.querySelectorAll('[data-mk]').forEach(b=>b.onclick=()=>{const G=Object.values(groups)[+b.dataset.mk];confirmMake(G[0].st,G.map(y=>y.i),'복습')});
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
window.RV={refresh,bindPreview,items,reviewList,wrongCount};
})();
