/*
 * storage-guard.js — 오답관리(textbook-bank.html)·오답노트(note.html)의 브라우저 데이터 안전망
 * 외부 라이브러리 없음. 전역에는 window.StorageGuard 하나만 만듭니다.
 *
 * 백업 형식(schemaVersion 1):
 *   { app, schemaVersion, exportedAt, keys: { "ohdap.v1": {...}, "mode_wrong_note_data_v1": {...}, "poff:<bookId>": "1" },
 *     corrupt: { "<key>": "<해석하지 못한 원문>" } }
 *
 * 주의: applyImport / rollbackBackup 이 성공하면 반드시 location.reload() 하세요.
 *       화면이 메모리에 들고 있는 옛 데이터가 다음 저장 때 복원 내용을 덮어씁니다. 다른 탭도 닫아야 합니다.
 */
(function (root) {
  'use strict';

  var VERSION = 1;
  var APP = 'ikkeullim-storage-guard';
  var OHDAP = 'ohdap.v1';
  var NOTE = 'mode_wrong_note_data_v1';
  var SNAP = '__backup_before_import__';
  var SECRET = /token|auth|password|secret/i;      // 로그인 정보는 백업에 넣지 않음
  var CACHE_ONLY = /^(kiosk_students|seen_)/;      // 다시 받을 수 있는 캐시(학생 정보 포함 가능)
  var RENAMED_CAUSE = { '조건 오독': '조건 놓침' }; // note.html 의 CAUSE_RENAMES 와 동일
  var KEY_RE = /^\d+:\d+$/;                        // 문제 키 "구간:번호"
  var BOOK_RE = /^[\w-]+$/;

  /* ───── 공통 도우미 ───── */
  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function clone(v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); }
  function parse(text) {
    return JSON.parse(text, function (k, v) { return (k === '__proto__') ? undefined : v; });
  }
  function canon(v) { // 키 순서와 무관한 비교용 문자열
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    if (isObj(v)) return '{' + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + canon(v[k]); }).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  // 오답노트는 구글 시트가 기준이라 불러오지 않는다(열린 note.html 이 덮어쓰고, 동기화가 시트에 없는 기록을 지움).
  // 내보내기에는 보관용으로 계속 담는다.
  function isImportable(k) { return k === OHDAP || /^poff:[\w-]+$/.test(k); }
  function isQuota(e) {
    return !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22);
  }
  function fail(code, message, extra) {
    var r = { ok: false, code: code, message: message };
    for (var k in extra || {}) r[k] = extra[k];
    return r;
  }
  function realDate(s, sep) {
    var m = typeof s === 'string' && s.match(sep === '.' ? /^(\d{4})\.(\d{2})\.(\d{2})$/ : /^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return false;
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  }
  function getStorage(s) { return s || root.localStorage; }
  function hashStr(s) { // FNV-1a 32bit
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16);
  }

  /** 저장소를 백업 형식 객체로 읽습니다. 해석 못 하는 값은 버리지 않고 corrupt 에 원문을 보관합니다. */
  function readStore(storage) {
    var st = getStorage(storage);
    var out = { app: APP, schemaVersion: VERSION, exportedAt: new Date().toISOString(), keys: {}, corrupt: {} };
    for (var i = 0; i < st.length; i++) {
      var k = st.key(i);
      if (k === SNAP || SECRET.test(k) || CACHE_ONLY.test(k)) continue;
      var raw = st.getItem(k);
      if (k === OHDAP || k === NOTE) {
        try {
          var v = parse(raw);
          if (!isObj(v)) throw new Error('not object');
          out.keys[k] = v;
        } catch (e) { out.corrupt[k] = raw; }
      } else out.keys[k] = raw;
    }
    return out;
  }

  /* ───── 1. 검증 ───── */
  /**
   * 백업 형식 데이터를 검사합니다. errors 가 하나라도 있으면 복원하지 않습니다.
   * 금액 항목은 브라우저 데이터에 없어 검사 대상이 아닙니다(수강료는 구글 시트).
   * @param {object} data 백업 형식 객체
   * @returns {{valid:boolean, errors:{path:string,message:string}[], warnings:{path:string,message:string}[]}}
   * @example // 정상
   *   { valid: true, errors: [], warnings: [] }
   * @example // 오류
   *   { valid: false, errors: [{ path: 'ohdap.students.가.hist[0].date', message: '날짜가 올바르지 않음(YYYY.MM.DD)' }], warnings: [] }
   */
  function validateStore(data) {
    var errors = [], warnings = [], badNotes = {};
    function E(p, m) { errors.push({ path: p, message: m }); }
    function W(p, m) { warnings.push({ path: p, message: m }); }
    function done() { return { valid: !errors.length, errors: errors, warnings: warnings, invalidNotes: Object.keys(badNotes).length }; }

    if (!isObj(data)) { E('', '데이터가 객체가 아님'); return done(); }
    if (data.schemaVersion === undefined) E('schemaVersion', '없음');
    else if (data.schemaVersion !== VERSION) E('schemaVersion', '지원하지 않는 버전: ' + data.schemaVersion);
    if (!isObj(data.keys)) { E('keys', '없거나 객체가 아님'); return done(); }
    if (!own(data.keys, OHDAP) && !own(data.keys, NOTE)) E('keys', '오답관리·오답노트 데이터가 하나도 없음');

    Object.keys(data.keys).forEach(function (k) {
      if (k.indexOf('poff:') === 0 && !/^-?\d+$/.test(String(data.keys[k]))) E('keys.' + k, '쪽 보정값이 정수가 아님');
    });
    if (own(data.keys, OHDAP)) checkOhdap(data.keys[OHDAP], E, W);
    // 오답노트 문제는 경고만 남긴다. 기록 1건 때문에 오답관리 복원이 막히면 안 된다.
    if (own(data.keys, NOTE)) checkNote(data.keys[NOTE], function (p, m) {
      W(p, m); var hit = p.match(/^note\.records\[(\d+)\]/); if (hit) badNotes[hit[1]] = true;
    }, W);
    return done();
  }

  function checkOhdap(d, E, W) {
    if (!isObj(d)) return E('ohdap', '객체가 아님');
    if (!isObj(d.students)) return E('ohdap.students', '없거나 객체가 아님');
    var names = Object.keys(d.students);
    names.forEach(function (name) {
      var p = 'ohdap.students.' + name, s = d.students[name];
      if (!name.trim()) E(p, '학생 이름이 비어 있음');
      if (name !== name.trim()) W(p, '이름 앞뒤에 공백');
      if (/[<>"]/.test(name)) E(p, '이름에 사용할 수 없는 문자');
      names.forEach(function (o) { if (o !== name && name && o.indexOf(name) !== -1) W(p, '다른 이름 "' + o + '"에 포함됨(혼동 위험)'); });
      if (!isObj(s)) return E(p, '객체가 아님');
      if (s.hist === undefined) return W(p + '.hist', '없음(빈 목록으로 처리)');
      if (!Array.isArray(s.hist)) return E(p + '.hist', '배열이 아님');
      var ids = {};
      s.hist.forEach(function (h, i) {
        var q = p + '.hist[' + i + ']';
        if (!isObj(h)) return E(q, '객체가 아님');
        if (!Number.isInteger(h.id) || h.id <= 0) E(q + '.id', '양의 정수가 아님');
        else if (ids[h.id]) E(q + '.id', '중복 ID ' + h.id);
        ids[h.id] = true;
        if (!realDate(h.date, '.')) E(q + '.date', '날짜가 올바르지 않음(YYYY.MM.DD)');
        if (h.archived !== undefined && !realDate(h.archived, '.')) E(q + '.archived', '날짜가 올바르지 않음');
        if (h.round !== undefined && !(Number.isInteger(h.round) && h.round >= 1)) E(q + '.round', '회차는 1 이상의 정수');
        if (!BOOK_RE.test(h.bookId || '')) W(q + '.bookId', '교재 ID 없음 또는 형식 이상');
        if (!Array.isArray(h.keys)) E(q + '.keys', '배열이 아님');
        else h.keys.forEach(function (key) { if (!KEY_RE.test(key)) E(q + '.keys', '문제 키 형식 이상: ' + key); });
        if (h.res !== undefined) {
          if (!isObj(h.res)) E(q + '.res', '객체가 아님');
          else Object.keys(h.res).forEach(function (key) {
            if (h.res[key] !== 'o' && h.res[key] !== 'x') E(q + '.res.' + key, "채점값은 'o' 또는 'x'");
          });
        }
      });
      s.hist.forEach(function (h, i) {
        if (isObj(h) && h.from != null && !ids[h.from]) W(p + '.hist[' + i + '].from', '이전 학습지(' + h.from + ')가 없음');
      });
    });
    if (d.ovr !== undefined) {
      if (!isObj(d.ovr)) return E('ohdap.ovr', '객체가 아님');
      Object.keys(d.ovr).forEach(function (bid) {
        ['q', 's'].forEach(function (kind) {
          var m = (d.ovr[bid] || {})[kind] || {};
          Object.keys(m).forEach(function (key) {
            var ok = Array.isArray(m[key]) && m[key].every(function (seg) {
              return Array.isArray(seg) && seg.length >= 5 && seg.slice(0, 5).every(Number.isFinite);
            });
            if (!ok) E('ohdap.ovr.' + bid + '.' + kind + '.' + key, '영역 좌표 형식 이상');
          });
        });
      });
    }
    var design = d.design, hdr = d.hdr;
    if (isObj(design) && design.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(design.color)) E('ohdap.design.color', '색상 형식 이상');
    if (isObj(hdr) && hdr.logo && !/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+\/=]+$/.test(hdr.logo)) E('ohdap.hdr.logo', '이미지 데이터가 아님');
  }

  function checkNote(d, E, W) {
    if (!isObj(d) || !Array.isArray(d.records)) return E('note.records', '없거나 배열이 아님');
    var ids = {};
    d.records.forEach(function (r, i) {
      var p = 'note.records[' + i + ']';
      if (!isObj(r)) return E(p, '객체가 아님');
      ['id', 'studentName', 'unit', 'cause'].forEach(function (f) {
        if (typeof r[f] !== 'string' || !r[f].trim()) E(p + '.' + f, '필수 문자열 누락');
      });
      if (typeof r.id === 'string') {
        if (!/^[\w-]+$/.test(r.id)) E(p + '.id', 'ID 형식 이상');
        if (own(ids, r.id)) E(p + '.id', '중복 ID ' + r.id);
        ids[r.id] = true;
      }
      if (!realDate(r.date, '-')) E(p + '.date', '날짜가 올바르지 않음(YYYY-MM-DD)');
    });
    if (!d.records.length) W('note.records', '기록이 0건');
  }

  /* ───── 2. 마이그레이션 ───── */
  /**
   * 구버전 데이터를 최신 백업 형식으로 바꾼 새 객체를 돌려줍니다. 원본은 수정하지 않습니다.
   * 받는 형태: 백업 형식 / ohdap.v1 원본({students}) / 오답노트 원본({records})
   * @param {object} data
   * @returns {object}
   * @throws {Error} 알 수 없는 형식이거나 더 새로운 버전인 경우
   * @example migrateStore({ students: { '가': {} } })
   *   // → { app, schemaVersion: 1, keys: { 'ohdap.v1': { schemaVersion: 1, students: { '가': { sel: [], hist: [] } }, ovr: {} } }, corrupt: {} }
   * @example migrateStore({ schemaVersion: 9, keys: {} })  // → Error: 더 새로운 버전(9)의 백업입니다
   */
  function migrateStore(data) {
    if (!isObj(data)) throw new Error('알 수 없는 형식입니다');
    var src = clone(data), out;
    if (isObj(src.keys)) out = src;
    else if (isObj(src.students)) { out = { schemaVersion: src.schemaVersion, keys: {} }; out.keys[OHDAP] = src; }
    else if (Array.isArray(src.records)) { out = { schemaVersion: src.schemaVersion, keys: {} }; out.keys[NOTE] = src; }
    else throw new Error('알 수 없는 형식입니다(영역 보정 파일은 여기서 불러올 수 없습니다)');

    var from = out.schemaVersion === undefined ? 0 : out.schemaVersion;
    if (!Number.isInteger(from) || from < 0) throw new Error('schemaVersion 이 올바르지 않습니다');
    if (from > VERSION) throw new Error('더 새로운 버전(' + from + ')의 백업입니다');
    out.app = APP;
    out.schemaVersion = VERSION;
    out.corrupt = out.corrupt || {};

    var d = out.keys[OHDAP];
    if (isObj(d)) {
      d.schemaVersion = VERSION;
      if (d.ovr === undefined) d.ovr = {};
      if (isObj(d.students)) Object.keys(d.students).forEach(function (n) {
        var s = d.students[n];
        if (!isObj(s)) return;
        if (s.sel === undefined) s.sel = [];
        if (s.hist === undefined) s.hist = [];
      });
    }
    var note = out.keys[NOTE];
    if (isObj(note)) {
      note.schemaVersion = VERSION;
      if (Array.isArray(note.records)) note.records.forEach(function (r) {
        if (!isObj(r)) return;
        if (r.testName === undefined) r.testName = '';
        if (r.memo === undefined) r.memo = '';
        if (own(RENAMED_CAUSE, r.cause)) r.cause = RENAMED_CAUSE[r.cause];
      });
    }
    return out;
  }

  /* ───── 3. 내보내기 ───── */
  /**
   * 저장소 전체(로그인 정보·캐시 제외)를 JSON 파일로 내려받습니다. 손상된 값도 원문 그대로 담습니다.
   * @param {Storage} [store=localStorage]
   * @returns {{ok:boolean, filename?:string, json?:string, warnings?:string[], code?:string, message?:string}}
   * @example // 정상
   *   { ok: true, filename: 'backup_20261225_1223_v1.json', json: '{...}', warnings: [] }
   * @example // 접근 불가
   *   { ok: false, code: 'READ_FAILED', message: '저장소를 읽지 못했습니다: SecurityError' }
   */
  function exportBackup(store) {
    var data;
    try { data = readStore(store); }
    catch (e) { return fail('READ_FAILED', '저장소를 읽지 못했습니다: ' + e.name); }
    var d = new Date(), p = function (n) { return String(n).padStart(2, '0'); };
    var filename = 'backup_' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + '_v' + VERSION + '.json';
    var json = JSON.stringify(data, null, 1);
    var warnings = Object.keys(data.corrupt).map(function (k) { return k + ': 해석할 수 없어 원문 그대로 담았습니다'; });
    try {
      if (root.document && root.Blob && root.URL) {
        var url = root.URL.createObjectURL(new root.Blob([json], { type: 'application/json' }));
        var a = root.document.createElement('a');
        a.href = url; a.download = filename;
        root.document.body.appendChild(a); a.click(); a.remove();
        root.setTimeout(function () { root.URL.revokeObjectURL(url); }, 1000);
      }
    } catch (e) { return fail('DOWNLOAD_FAILED', '다운로드를 시작하지 못했습니다: ' + e.name, { json: json }); }
    return { ok: true, filename: filename, json: json, warnings: warnings };
  }

  /* ───── 비교·병합 ───── */
  function flatten(keys) { // 비교 단위: 학생 / 학습지 / 선택 / 영역보정 / 오답기록 / 설정
    var m = {};
    function put(type, id, v) { m[type + '\u0001' + id] = v; }
    var d = keys[OHDAP];
    if (isObj(d)) {
      Object.keys(d.students || {}).forEach(function (n) {
        var s = d.students[n] || {};
        put('students', n, true);
        (s.hist || []).forEach(function (h) { put('sheets', n + '\u0001' + h.id, h); });
        var sv = { sel: s.sel || [], sels: s.sels || {} };
        ['review', 'done', 'reviewLog'].forEach(function (f) { if (s[f]) sv[f] = s[f]; });
        put('selections', n, sv);
      });
      Object.keys(d.ovr || {}).forEach(function (b) {
        ['q', 's'].forEach(function (kind) {
          var o = (d.ovr[b] || {})[kind] || {};
          Object.keys(o).forEach(function (k) { put('corrections', b + '/' + kind + '/' + k, o[k]); });
        });
      });
      ['hdr', 'design'].forEach(function (f) { if (d[f] !== undefined) put('settings', f, d[f]); });
    }
    if (isObj(keys[NOTE])) (keys[NOTE].records || []).forEach(function (r) {
      var v = clone(r); delete v.synced; delete v.pending; // 동기화 표시는 내용 변경으로 보지 않음
      put('notes', r.id, v);
    });
    Object.keys(keys).forEach(function (k) { if (k.indexOf('poff:') === 0) put('settings', k, String(keys[k])); });
    return m;
  }

  function summarize(before, after) {
    var a = flatten(before), b = flatten(after);
    var total = { added: 0, changed: 0, deleted: 0, unchanged: 0 }, byType = {};
    function hit(key, kind) {
      var t = key.split('\u0001')[0];
      byType[t] = byType[t] || { added: 0, changed: 0, deleted: 0, unchanged: 0 };
      byType[t][kind]++; total[kind]++;
    }
    Object.keys(b).forEach(function (k) { hit(k, !own(a, k) ? 'added' : canon(a[k]) === canon(b[k]) ? 'unchanged' : 'changed'); });
    Object.keys(a).forEach(function (k) { if (!own(b, k)) hit(k, 'deleted'); });
    total.byType = byType;
    return total;
  }

  function byId(cur, inc) { // id 기준 합치기: 겹치면 파일 내용, 현재에만 있으면 유지
    var map = new Map();
    (cur || []).forEach(function (x) { map.set(x.id, x); });
    (inc || []).forEach(function (x) { map.set(x.id, x); });
    return Array.from(map.values());
  }
  function mergeOhdap(cur, inc) {
    var out = Object.assign({}, clone(cur), clone(inc));
    out.students = clone(cur.students || {});
    Object.keys(inc.students || {}).forEach(function (n) {
      var a = own(out.students, n) ? out.students[n] : {}, b = clone(inc.students[n]);
      var s = Object.assign({}, a, b);
      s.hist = byId(a.hist, b.hist).sort(function (x, y) { return x.id - y.id; });
      s.sels = Object.assign({}, a.sels, b.sels);
      if (a.review || b.review) s.review = Object.assign({}, a.review, b.review);
      if (a.done || b.done) s.done = Object.assign({}, a.done, b.done);
      if (a.reviewLog || b.reviewLog) {
        var seen = {};
        s.reviewLog = (a.reviewLog || []).concat(b.reviewLog || []).filter(function (x) { var k = JSON.stringify(x); if (seen[k]) return false; seen[k] = 1; return true; });
      }
      out.students[n] = s;
    });
    out.ovr = clone(cur.ovr || {});
    Object.keys(inc.ovr || {}).forEach(function (bid) {
      var a = out.ovr[bid] || {}, b = inc.ovr[bid] || {};
      out.ovr[bid] = { q: Object.assign({}, a.q, b.q), s: Object.assign({}, a.s, b.s) };
    });
    return out;
  }

  /** 복원 후 저장소에 들어갈 값(키 → 객체/문자열)을 계산합니다. */
  function plan(incoming, current, mode) {
    var next = {};
    Object.keys(incoming.keys).filter(isImportable).forEach(function (k) {
      var inc = incoming.keys[k], cur = current.keys[k];
      if (mode === 'merge' && k === OHDAP && isObj(cur) && isObj(cur.students)) next[k] = mergeOhdap(cur, inc);
      else next[k] = inc;
    });
    return next;
  }

  /* ───── 4. 미리보기(드라이런) ───── */
  /**
   * 아무것도 저장하지 않고 복원 결과를 요약합니다.
   * @param {string} rawJson 백업 파일 내용
   * @param {object|Storage} [currentStore=localStorage] 백업 형식 객체 또는 Storage
   * @param {{mode?:'merge'|'replace'}} [opts] 기본 merge: 현재에만 있는 기록을 지우지 않음
   * @returns {object}
   * @example // 정상
   *   { ok: true, mode: 'merge', summary: { added: 3, changed: 1, deleted: 0, unchanged: 8, byType: {...} }, warnings: [], ignoredKeys: [] }
   * @example // 손상된 파일
   *   { ok: false, code: 'PARSE_ERROR', message: 'JSON 파일이 손상되었습니다', errors: [], warnings: [] }
   * @example // 검증 실패
   *   { ok: false, code: 'INVALID', message: '데이터 검증에 실패했습니다', errors: [{path, message}], warnings: [] }
   */
  function previewImport(rawJson, currentStore, opts) {
    var mode = (opts && opts.mode) === 'replace' ? 'replace' : 'merge';
    var incoming, current;
    try { incoming = parse(rawJson); }
    catch (e) { return fail('PARSE_ERROR', 'JSON 파일이 손상되었습니다', { errors: [], warnings: [] }); }
    try { incoming = migrateStore(incoming); }
    catch (e) { return fail('UNSUPPORTED', e.message, { errors: [], warnings: [] }); }
    var v = validateStore(incoming);
    if (!v.valid) return fail('INVALID', '데이터 검증에 실패했습니다', { errors: v.errors, warnings: v.warnings });
    try { current = (currentStore && currentStore.keys) ? clone(currentStore) : readStore(currentStore); }
    catch (e) { return fail('READ_FAILED', '현재 데이터를 읽지 못했습니다: ' + e.name, { errors: [], warnings: v.warnings }); }

    var warnings = v.warnings.slice();
    Object.keys(current.corrupt || {}).filter(isImportable).forEach(function (k) {
      warnings.push({ path: k, message: '현재 값이 손상됨 — 원문은 롤백 스냅샷에 보관합니다' });
    });
    var next, summary;
    try {
      next = plan(incoming, current, mode);
      var before = {};
      Object.keys(next).forEach(function (k) { if (own(current.keys, k)) before[k] = current.keys[k]; });
      summary = summarize(before, next);
    } catch (e) {
      return fail('CURRENT_INVALID', '현재 데이터 구조가 이상해 합칠 수 없습니다. 먼저 내보내기를 한 뒤 replace 로 시도하세요', { errors: [], warnings: warnings });
    }
    if (mode === 'replace' && summary.deleted) warnings.push({ path: '', message: '현재 항목 ' + summary.deleted + '건이 사라집니다' });
    return {
      ok: true, mode: mode, summary: summary, errors: [], warnings: warnings,
      skippedNotes: {
        total: isObj(incoming.keys[NOTE]) && Array.isArray(incoming.keys[NOTE].records) ? incoming.keys[NOTE].records.length : 0,
        invalid: v.invalidNotes
      },
      ignoredKeys: Object.keys(incoming.keys).filter(function (k) { return !isImportable(k); }),
      next: next
    };
  }

  /* 여러 키를 한 번에 쓰고, 중간에 실패하면 모두 원래대로 되돌립니다. 값 null 은 삭제. */
  function writeAll(st, values) {
    var keys = Object.keys(values), before = {};
    keys.forEach(function (k) { before[k] = st.getItem(k); });
    try {
      keys.forEach(function (k) { if (values[k] === null) st.removeItem(k); else st.setItem(k, values[k]); });
    } catch (e) {
      try {
        // 실제로 바뀐 키만 되돌린다. 쓰기에 실패해 그대로인 키는 지우지 않는다(다시 못 쓰면 사라짐).
        var dirty = keys.filter(function (k) { return st.getItem(k) !== before[k]; });
        dirty.forEach(function (k) { st.removeItem(k); }); // 먼저 비워 공간 확보
        dirty.forEach(function (k) { if (before[k] !== null) st.setItem(k, before[k]); });
      } catch (e2) { e.restoreFailed = true; }
      throw e;
    }
  }

  /* 스냅샷에는 쓴 값 전체 대신 지문만 남긴다. sig 는 형식만 바뀐 재저장을 구분하기 위한 내용 해시. */
  function contentHash(k, raw) {
    var o = {}; o[k] = parse(raw);
    return hashStr(canon(flatten(o)));
  }
  function fingerprint(k, raw) {
    var f = { len: raw.length, hash: hashStr(raw) };
    if (k === OHDAP) f.sig = contentHash(k, raw);
    return f;
  }
  function sameAsWritten(k, now, w) {
    if (now === null) return false;
    if (typeof w === 'string') w = fingerprint(k, w); // 이전 형식 스냅샷
    if (!w) return false;
    if (now.length === w.len && hashStr(now) === w.hash) return true;
    try { return w.sig !== undefined && contentHash(k, now) === w.sig; }
    catch (e) { return false; }
  }

  /* 되돌리기용 복사본은 압축해서 보관한다(직전 데이터를 통째로 한 벌 더 쓰면 복원이 일찍 막힌다).
     압축 코드: lz-string 1.5.0 (pieroxy, MIT License) */
  var LZ = (function(){var r=String.fromCharCode,o="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=",n="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$",e={};function t(r,o){if(!e[r]){e[r]={};for(var n=0;n<r.length;n++)e[r][r.charAt(n)]=n}return e[r][o]}var i={compressToBase64:function(r){if(null==r)return"";var n=i._compress(r,6,function(r){return o.charAt(r)});switch(n.length%4){default:case 0:return n;case 1:return n+"===";case 2:return n+"==";case 3:return n+"="}},decompressFromBase64:function(r){return null==r?"":""==r?null:i._decompress(r.length,32,function(n){return t(o,r.charAt(n))})},compressToUTF16:function(o){return null==o?"":i._compress(o,15,function(o){return r(o+32)})+" "},decompressFromUTF16:function(r){return null==r?"":""==r?null:i._decompress(r.length,16384,function(o){return r.charCodeAt(o)-32})},compressToUint8Array:function(r){for(var o=i.compress(r),n=new Uint8Array(2*o.length),e=0,t=o.length;e<t;e++){var s=o.charCodeAt(e);n[2*e]=s>>>8,n[2*e+1]=s%256}return n},decompressFromUint8Array:function(o){if(null==o)return i.decompress(o);for(var n=new Array(o.length/2),e=0,t=n.length;e<t;e++)n[e]=256*o[2*e]+o[2*e+1];var s=[];return n.forEach(function(o){s.push(r(o))}),i.decompress(s.join(""))},compressToEncodedURIComponent:function(r){return null==r?"":i._compress(r,6,function(r){return n.charAt(r)})},decompressFromEncodedURIComponent:function(r){return null==r?"":""==r?null:(r=r.replace(/ /g,"+"),i._decompress(r.length,32,function(o){return t(n,r.charAt(o))}))},compress:function(o){return i._compress(o,16,function(o){return r(o)})},_compress:function(r,o,n){if(null==r)return"";var e,t,i,s={},u={},a="",p="",c="",l=2,f=3,h=2,d=[],m=0,v=0;for(i=0;i<r.length;i+=1)if(a=r.charAt(i),Object.prototype.hasOwnProperty.call(s,a)||(s[a]=f++,u[a]=!0),p=c+a,Object.prototype.hasOwnProperty.call(s,p))c=p;else{if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;e<h;e++)m<<=1,v==o-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;e<8;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;e<h;e++)m=m<<1|t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;e<16;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}0==--l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;0==--l&&(l=Math.pow(2,h),h++),s[p]=f++,c=String(a)}if(""!==c){if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;e<h;e++)m<<=1,v==o-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;e<8;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;e<h;e++)m=m<<1|t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;e<16;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}0==--l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;0==--l&&(l=Math.pow(2,h),h++)}for(t=2,e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;for(;;){if(m<<=1,v==o-1){d.push(n(m));break}v++}return d.join("")},decompress:function(r){return null==r?"":""==r?null:i._decompress(r.length,32768,function(o){return r.charCodeAt(o)})},_decompress:function(o,n,e){var t,i,s,u,a,p,c,l=[],f=4,h=4,d=3,m="",v=[],g={val:e(0),position:n,index:1};for(t=0;t<3;t+=1)l[t]=t;for(s=0,a=Math.pow(2,2),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;switch(s){case 0:for(s=0,a=Math.pow(2,8),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;c=r(s);break;case 1:for(s=0,a=Math.pow(2,16),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;c=r(s);break;case 2:return""}for(l[3]=c,i=c,v.push(c);;){if(g.index>o)return"";for(s=0,a=Math.pow(2,d),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;switch(c=s){case 0:for(s=0,a=Math.pow(2,8),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;l[h++]=r(s),c=h-1,f--;break;case 1:for(s=0,a=Math.pow(2,16),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;l[h++]=r(s),c=h-1,f--;break;case 2:return v.join("")}if(0==f&&(f=Math.pow(2,d),d++),l[c])m=l[c];else{if(c!==h)return null;m=i+i.charAt(0)}v.push(m),l[h++]=i+m.charAt(0),i=m,0==--f&&(f=Math.pow(2,d),d++)}}};return i})();

  function packPrevious(previous) {
    var out = {}, packed = false;
    Object.keys(previous).forEach(function (k) {
      var raw = previous[k], z;
      out[k] = raw;
      if (typeof raw !== 'string' || raw.length < 20000) return;
      z = LZ.compressToUTF16(raw);
      if (z.length < raw.length && LZ.decompressFromUTF16(z) === raw) { out[k] = { z: z, len: raw.length }; packed = true; }
    });
    return { packed: packed, values: out };
  }
  // 옛 코드가 압축본을 문자열로 잘못 쓰지 않도록, 압축한 스냅샷은 필드 이름(prevZ)을 달리한다.
  function unpackPrevious(snap) {
    if (!isObj(snap.prevZ)) return snap.previous;
    var out = {};
    Object.keys(snap.prevZ).forEach(function (k) {
      var v = snap.prevZ[k], raw = v;
      if (isObj(v)) {
        raw = LZ.decompressFromUTF16(v.z);
        if (typeof raw !== 'string' || raw.length !== v.len) throw new Error('unpack');
      }
      out[k] = raw;
    });
    return out;
  }

  /* ───── 5. 적용 ───── */
  /**
   * 미리보기 → 직전 상태 스냅샷 저장 → 적용. 스냅샷을 저장하지 못하면 아무것도 바꾸지 않습니다.
   * @param {string} rawJson
   * @param {{mode?:'merge'|'replace', storage?:Storage}} [opts]
   * @returns {object}
   * @example // 정상
   *   { ok: true, applied: ['ohdap.v1'], summary: {...}, warnings: [], reloadRequired: true }
   * @example // 용량 초과
   *   { ok: false, code: 'QUOTA_EXCEEDED', message: '저장 공간이 부족해 중단했습니다. 기존 데이터는 그대로입니다' }
   * @example // 바뀔 것이 없음 (이전 스냅샷을 덮어쓰지 않음)
   *   { ok: true, applied: [], summary: {...}, warnings: [], reloadRequired: false }
   */
  function applyImport(rawJson, opts) {
    opts = opts || {};
    var st;
    try { st = getStorage(opts.storage); }
    catch (e) { return fail('READ_FAILED', '저장소에 접근할 수 없습니다: ' + e.name); }
    var pre = previewImport(rawJson, st, opts);
    if (!pre.ok) return pre;
    var s = pre.summary;
    var hasCorrupt = Object.keys(pre.next).some(function (k) {
      return k === OHDAP && st.getItem(k) !== null && !readStore(st).keys[k];
    });
    if (!s.added && !s.changed && !s.deleted && !hasCorrupt) {
      return { ok: true, applied: [], summary: s, warnings: pre.warnings, reloadRequired: false };
    }
    var values = {}, previous = {}, written = {};
    Object.keys(pre.next).forEach(function (k) {
      previous[k] = st.getItem(k);
      values[k] = typeof pre.next[k] === 'string' ? pre.next[k] : JSON.stringify(pre.next[k]);
      written[k] = fingerprint(k, values[k]);
    });
    try {
      var kept = packPrevious(previous), snapshot = { schemaVersion: VERSION, createdAt: new Date().toISOString(), written: written };
      snapshot[kept.packed ? 'prevZ' : 'previous'] = kept.values;
      st.setItem(SNAP, JSON.stringify(snapshot));
    } catch (e) {
      return fail(isQuota(e) ? 'QUOTA_EXCEEDED' : 'SNAPSHOT_FAILED', '되돌리기용 백업을 저장하지 못해 중단했습니다. 기존 데이터는 그대로입니다');
    }
    try { writeAll(st, values); }
    catch (e) {
      if (e.restoreFailed) return fail('RESTORE_FAILED', '적용과 원상복구에 모두 실패했습니다. 화면을 닫지 말고 rollbackBackup({force:true}) 을 실행하세요');
      return fail(isQuota(e) ? 'QUOTA_EXCEEDED' : 'WRITE_FAILED', (isQuota(e) ? '저장 공간이 부족해' : '저장에 실패해') + ' 중단했습니다. 기존 데이터는 그대로입니다');
    }
    return { ok: true, applied: Object.keys(values), summary: s, warnings: pre.warnings, reloadRequired: true };
  }

  /* ───── 6. 되돌리기 ───── */
  /**
   * 마지막 가져오기 직전 상태로 되돌립니다. 스냅샷은 남겨 둡니다.
   * 가져오기 뒤에 새로 작업한 내용이 있으면 멈추고, force:true 일 때만 덮어씁니다.
   * @param {{force?:boolean, storage?:Storage}} [opts]
   * @returns {object}
   * @example // 정상
   *   { ok: true, restored: ['ohdap.v1'], createdAt: '2026-12-25T03:23:00.000Z', reloadRequired: true }
   * @example // 스냅샷 없음
   *   { ok: false, code: 'NO_SNAPSHOT', message: '되돌릴 백업이 없습니다' }
   * @example // 가져오기 뒤에 변경이 있음
   *   { ok: false, code: 'CHANGED_SINCE_IMPORT', keys: ['ohdap.v1'], message: '...' }
   */
  function rollbackBackup(opts) {
    opts = opts || {};
    var st, snap, raw;
    try {
      st = getStorage(opts.storage);
      raw = st.getItem(SNAP);
      if (raw === null) return fail('NO_SNAPSHOT', '되돌릴 백업이 없습니다');
      snap = JSON.parse(raw);
      var saved = unpackPrevious(snap);
      if (!isObj(saved) || !isObj(snap.written) || !Object.keys(saved).every(function (k) { return k === NOTE || isImportable(k); })) throw new Error('shape');
    } catch (e) { return fail('SNAPSHOT_CORRUPT', '백업 스냅샷을 읽지 못했습니다. 아무것도 바꾸지 않았습니다'); }

    var previous = {}; // 이전 형식 스냅샷의 오답노트는 되돌리지 않는다
    Object.keys(saved).filter(isImportable).forEach(function (k) { previous[k] = saved[k]; });
    var changed = Object.keys(previous).filter(function (k) {
      var now = st.getItem(k);
      return now !== previous[k] && !sameAsWritten(k, now, snap.written[k]);
    });
    if (changed.length && !opts.force) {
      return fail('CHANGED_SINCE_IMPORT', '가져오기 뒤에 바뀐 내용이 있습니다. 먼저 내보내기를 한 뒤 force:true 로 실행하세요', { keys: changed });
    }
    try { writeAll(st, previous); }
    catch (e) {
      if (e.restoreFailed) return fail('RESTORE_FAILED', '되돌리기와 원상복구에 모두 실패했습니다. 이 화면을 닫지 말고 「되돌리기」를 다시 눌러 주세요. 되돌리기용 백업은 남아 있습니다');
      return fail(isQuota(e) ? 'QUOTA_EXCEEDED' : 'WRITE_FAILED', '되돌리지 못했습니다. 스냅샷은 남아 있습니다');
    }
    // 스냅샷 키를 바꿔야 다른 탭에 storage 이벤트가 가서, 옛 데이터를 든 탭이 새로고침된다.
    snap.rolledBackAt = new Date().toISOString();
    try { st.setItem(SNAP, JSON.stringify(snap)); }
    catch (e) { // 공간이 부족하면 같은 스냅샷을 지웠다 다시 써서라도 알린다
      try { st.removeItem(SNAP); st.setItem(SNAP, raw); } catch (e2) { /* 되돌리기 자체는 성공 */ }
    }
    return { ok: true, restored: Object.keys(previous), createdAt: snap.createdAt, reloadRequired: true };
  }

  var api = {
    VERSION: VERSION, SNAPSHOT_KEY: SNAP,
    readStore: readStore, validateStore: validateStore, migrateStore: migrateStore,
    exportBackup: exportBackup, previewImport: previewImport, applyImport: applyImport, rollbackBackup: rollbackBackup
  };
  root.StorageGuard = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
