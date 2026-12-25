/* 백업·복구 패널 (textbook-bank.html). 데이터 처리는 storage-guard.js 가 합니다. */
(function(){
  var G=window.StorageGuard; if(!G) return;
  var LAST='sg_last_backup', DONE='sg_done', pending=null;
  var css=document.createElement('style');
  css.textContent='#sgOv{position:fixed;inset:0;z-index:60;background:rgba(20,35,30,.45);display:none;overflow:auto;padding:30px 14px}'
   +'#sgBox{max-width:720px;margin:0 auto;background:#F1F6F3;border-radius:16px;padding:16px;font-size:16px;line-height:1.6;color:#24332E}'
   +'#sgBox .c{background:#fff;border:1px solid #D2E0DA;border-radius:14px;padding:18px 20px;margin-top:12px}'
   +'#sgBox h2{font-size:17px;margin:0 0 6px}#sgBox p{margin:0 0 12px;color:#5F6B66}'
   +'#sgBox .st{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:6px}#sgBox .st div{background:#F1F6F3;border-radius:10px;padding:10px;text-align:center;color:#5F6B66;font-size:14px}#sgBox .st strong{display:block;font-size:24px;color:#35493D}'
   +'#sgBox table{width:100%;border-collapse:collapse;margin-bottom:12px}#sgBox th,#sgBox td{padding:8px;border-bottom:1px solid #D2E0DA;text-align:right}#sgBox th:first-child,#sgBox td:first-child{text-align:left}'
   +'#sgBox .n{background:#E1EEE9;border-left:4px solid #35493D;border-radius:8px;padding:10px 12px;margin-bottom:12px;overflow-wrap:anywhere}'
   +'#sgBox button,#sgBtn{border:1px solid #D2E0DA;background:#fff;color:#24332E;border-radius:9px;padding:8px 15px;cursor:pointer}'
   +'#sgBox button.p,#sgBtn{background:#35493D;border-color:#35493D;color:#fff;font-weight:700}#sgBtn{white-space:nowrap}';
  document.head.appendChild(css);
  var ov=document.createElement('div'); ov.id='sgOv'; ov.innerHTML='<div id="sgBox" role="dialog" aria-label="백업·복구"></div>'; document.body.appendChild(ov);
  var box=ov.firstChild;
  var btn=document.createElement('button'); btn.id='sgBtn'; btn.textContent='💾 백업·복구';
  var who=document.getElementById('who'); who.parentNode.insertBefore(btn,who.nextSibling);
  var file=document.createElement('input'); file.type='file'; file.accept='.json,application/json'; file.hidden=true; document.body.appendChild(file);

  /* sessionStorage 는 안내 표시에만 쓴다. 실패해도 복원 뒤 새로고침은 반드시 되어야 한다. */
  function sget(k){try{return sessionStorage.getItem(k)}catch(e){return null}}
  function sset(k,v){try{sessionStorage.setItem(k,v)}catch(e){}}
  function sdel(k){try{sessionStorage.removeItem(k)}catch(e){}}
  function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
  function card(h){return '<div class="c">'+h+'</div>'}
  function button(a,label,p){return '<button data-sg="'+a+'"'+(p?' class="p"':'')+'>'+label+'</button> '}
  function render(body){box.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center"><b>백업·복구</b>'+button('close','닫기')+'</div>'+body; ov.style.display='block'}
  function hasSnap(){return localStorage.getItem(G.SNAPSHOT_KEY)!==null}

  /* 브라우저 저장 공간은 약 500만 글자. 복원 직전 상태도 함께 보관하므로 여유가 필요하다. */
  function usedPct(){var n=0;for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);n+=k.length+(localStorage.getItem(k)||'').length}return Math.min(100,Math.round(n/50000))}
  function home(msg){
    var pct=usedPct();
    var data=G.readStore(), d=data.keys['ohdap.v1']||{}, st=d.students||{}, sheets=0, fixes=0;
    Object.keys(st).forEach(function(n){sheets+=((st[n]||{}).hist||[]).length});
    Object.keys(d.ovr||{}).forEach(function(b){fixes+=Object.keys((d.ovr[b]||{}).q||{}).length+Object.keys((d.ovr[b]||{}).s||{}).length});
    var has=data.keys['ohdap.v1']||data.keys['mode_wrong_note_data_v1'];
    var v=has?G.validateStore(G.migrateStore(data)):null;
    var check=!has?'아직 기록이 없습니다':v.valid?'이상 없음':'확인이 필요한 항목 '+v.errors.length+'건';
    var last=localStorage.getItem(LAST), done=null;
    try{done=JSON.parse(sget(DONE))}catch(e){}
    var h=msg?card('<div class="n">'+esc(msg)+'</div>'):'';
    if(done&&hasSnap()) h+=card('<h2>불러오기를 마쳤어요</h2><p>추가 '+done.added+'건 · 변경 '+done.changed+'건 · 삭제 '+done.deleted+'건</p>'+button('undo','↩ 방금 불러오기 전으로 되돌리기'));
    h+=card('<h2>지금 이 컴퓨터의 기록</h2><div class="st"><div><strong>'+Object.keys(st).length+'</strong>학생</div><div><strong>'+sheets+'</strong>오답 학습지</div><div><strong>'+fixes+'</strong>영역 보정</div></div>'
      +'<p>검사 결과: '+check+' · 마지막 백업: '+(last?esc(last):'없음')+'</p><p>저장 공간: 약 '+pct+'% 사용</p>'
      +(pct>=60?'<div class="n">저장 공간이 많이 찼습니다. 백업 파일을 내려받아 두고 알려 주세요. 가득 차면 새 기록이 저장되지 않습니다.</div>':'')
      +(v&&!v.valid?'<div class="n">'+v.errors.slice(0,5).map(function(e){return esc(e.path+' — '+e.message)}).join('<br>')+'</div>':''));
    h+=card('<h2>백업 파일 내려받기</h2><p>학생별 오답 학습지와 채점 기록을 파일 하나로 저장합니다. 학생 이름이 들어 있으니 안전한 곳에 보관해 주세요.</p>'+button('export','⇩ 지금 백업하기',1));
    h+=card('<h2>백업 파일 불러오기</h2><p>고르면 바로 적용하지 않고, 바뀌는 내용을 먼저 보여드립니다.</p>'+button('pick','파일 고르기')+(!done&&hasSnap()?button('undo','↩ 마지막 불러오기 전으로 되돌리기'):''));
    render(h);
  }
  function bad(){
    render(card('<h2>저장된 기록을 읽지 못했어요</h2><div class="n">기존 기록을 지키기 위해 <b>저장을 멈췄습니다.</b> 원본은 그대로 남아 있어요.</div>'
      +button('export','손상된 원본 먼저 내려받기',1)+button('pick','백업 파일로 복구하기')));
  }
  function preview(raw,name){
    var p=G.previewImport(raw);
    if(!p.ok){ pending=null;
      return render(card('<h2>이 파일은 불러올 수 없습니다</h2><div class="n">'+esc(p.message)+(p.errors||[]).slice(0,5).map(function(e){return '<br>'+esc(e.path+' — '+e.message)}).join('')+'</div>'+button('home','돌아가기'))) }
    pending=raw;
    var names={students:'학생',sheets:'오답 학습지',corrections:'영역 보정',selections:'문제 선택',settings:'설정'};
    var rows=Object.keys(names).map(function(k){var c=p.summary.byType[k]||{added:0,changed:0,deleted:0};
      if(['selections','settings'].indexOf(k)>=0&&!(c.added+c.changed+c.deleted)) return '';
      return '<tr><td>'+names[k]+'</td><td>'+c.added+'</td><td>'+c.changed+'</td><td>'+c.deleted+'</td></tr>'}).join('');
    var warns=p.warnings.filter(function(w){return w.path.indexOf('note')!==0});
    render(card('<h2>불러오면 이렇게 바뀝니다</h2><p>'+esc(name)+' · 아직 적용 전입니다</p><table><tr><th>항목</th><th>추가</th><th>변경</th><th>삭제</th></tr>'+rows+'</table>'
      +(p.skippedNotes.total?'<div class="n">오답노트는 구글 시트 기준이라 불러오지 않습니다. (파일에 '+p.skippedNotes.total+'건'+(p.skippedNotes.invalid?', 이 중 형식이 이상한 기록 '+p.skippedNotes.invalid+'건':'')+')</div>':'')
      +'<div class="n"><b>합치기</b> 방식입니다. 지금 있는 기록은 지우지 않고, 겹치는 항목만 파일 내용으로 바뀝니다. 다른 탭에 열린 오답 프로그램은 닫아 주세요.</div>'
      +(warns.length?'<p>참고: '+warns.slice(0,3).map(function(w){return esc((w.path?w.path+' — ':'')+w.message)}).join('<br>')+'</p>':'')
      +button('apply','적용하기',1)+button('home','취소')));
  }
  function reload(){window.SG_FREEZE=true; location.reload()}
  var actions={
    close:function(){ov.style.display='none'},
    home:function(){window.SG_CORRUPT?bad():home()},
    pick:function(){file.value=''; file.click()},
    export:function(){
      var r=G.exportBackup();
      if(!r.ok) return alert(r.message);
      var d=new Date(); localStorage.setItem(LAST,d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'));
      if(!window.SG_CORRUPT) home(r.filename+' 파일을 내려받았습니다.');
    },
    apply:function(){
      var r=G.applyImport(pending);
      if(!r.ok) return alert(r.message);
      if(!r.reloadRequired) return home('바뀌는 내용이 없어 그대로 두었습니다.');
      sset(DONE,JSON.stringify(r.summary)); sdel(DONE+'_shown'); reload();
    },
    undo:function(){
      var r=G.rollbackBackup();
      if(!r.ok&&r.code==='CHANGED_SINCE_IMPORT'){
        if(!confirm('불러온 뒤에 새로 작업한 내용이 있습니다. 되돌리면 그 내용은 사라집니다.\n지금 상태를 백업 파일로 내려받고 되돌릴까요?')) return;
        if(!G.exportBackup().ok) return alert('백업을 만들지 못해 되돌리지 않았습니다.');
        r=G.rollbackBackup({force:true});
      }
      if(!r.ok) return alert(r.message);
      sdel(DONE); reload();
    }
  };
  btn.onclick=actions.home;
  box.onclick=function(e){var b=e.target.closest('[data-sg]'); if(b) actions[b.dataset.sg]()};
  file.onchange=function(){var f=file.files[0]; if(!f) return; f.text().then(function(t){preview(t,f.name)}).catch(function(){alert('파일을 읽지 못했습니다.')})};
  window.addEventListener('storage',function(e){if(e.key===G.SNAPSHOT_KEY) reload()});

  var reopened=sget(DONE);
  if(window.SG_CORRUPT) bad();
  else if(reopened&&!sget(DONE+'_shown')){sset(DONE+'_shown','1'); home()}
})();
