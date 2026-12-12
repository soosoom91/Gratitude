/**
 * 우리집 가계부 · 구글 시트 저장소
 *
 * 하는 일
 *  1) 갤럭시의 MacroDroid가 카드 결제/입금 알림을 보내면 → 금액·내용·카드를 뽑아 '내역' 시트에 한 줄 추가
 *  2) 가계부 앱(웹앱)이 내역을 읽고, 분류를 붙이고, 직접 입력한 내역을 저장
 *
 * 처음 한 번: 위쪽 함수 선택에서 setup 을 고르고 ▶실행 → 실행 로그에 나오는 '열쇠'를 적어두기
 * 그 다음: 배포 → 새 배포 → 웹 앱 (실행: 나, 액세스: 모든 사용자) → 나오는 URL을 앱 설정에 넣기
 */

var SHEET = '내역', RULES = '규칙', CATS = '분류', SKIP = '무시';
var HEAD = ['id', '시각', '유형', '금액', '내용', '카드', '분류', '메모', '원문', '입력'];
var KEEP_RAW = true; // 알림 원문도 저장 (인식이 잘 되는지 확인용). 안정되면 false 로 바꿔도 됨
var DEFAULT_CATS = {
  '지출': ['식비', '외식', '남편 점심', '생활용품', '교통', '고정비', '의료', '경조사', '기타'],
  '입금': ['남편 월급', '내 월급', '기타 입금'],
  '출금': ['저축', '고정비', '기타 출금']
};

/* ───────── 처음 한 번 실행 ───────── */
function setup() {
  var ss = SpreadsheetApp.getActive();
  sheet_(SHEET, HEAD);
  sheet_(RULES, ['포함', '분류']);
  sheet_(SKIP, ['시각', '앱', '내용']);
  var c = sheet_(CATS, ['유형', '이름']);
  if (c.getLastRow() < 2) {
    var rows = [];
    Object.keys(DEFAULT_CATS).forEach(function (t) { DEFAULT_CATS[t].forEach(function (n) { rows.push([t, n]); }); });
    c.getRange(2, 1, rows.length, 2).setValues(rows);
  }
  var p = PropertiesService.getScriptProperties();
  var key = p.getProperty('TOKEN');
  if (!key) { key = Utilities.getUuid().replace(/-/g, '').slice(0, 16); p.setProperty('TOKEN', key); }
  var first = ss.getSheetByName('Sheet1') || ss.getSheetByName('시트1');
  if (first && first.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(first);
  Logger.log('열쇠: ' + key);
  return key;
}

function sheet_(name, head) {
  var ss = SpreadsheetApp.getActive(), s = ss.getSheetByName(name);
  if (!s) { s = ss.insertSheet(name); s.appendRow(head); s.setFrozenRows(1); }
  return s;
}

/* ───────── 들어오는 요청 ───────── */
function doGet(e) { return handle_(e); }
function doPost(e) { return handle_(e); }

function handle_(e) {
  var req = {};
  try {
    if (e.postData && e.postData.contents && /^\s*\{/.test(e.postData.contents)) req = JSON.parse(e.postData.contents);
  } catch (err) {}
  var q = e.parameter || {};
  Object.keys(q).forEach(function (k) { if (req[k] === undefined) req[k] = q[k]; });

  var key = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!key || req.token !== key) return out_({ ok: false, error: '열쇠가 맞지 않아요' });

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var a = req.action || 'ingest';
    if (a === 'ping') return out_({ ok: true });
    if (a === 'ingest') return out_(ingest_(req));
    if (a === 'list') return out_(list_(req.month));
    if (a === 'save') return out_(save_(req.item, req.remember));
    if (a === 'del') return out_(del_(req.id));
    if (a === 'rules') return out_(setRules_(req.rules));
    if (a === 'cats') return out_(setCats_(req.cats));
    return out_({ ok: false, error: '모르는 요청: ' + a });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ───────── 알림 → 내역 ───────── */
function ingest_(r) {
  var app = String(r.app || ''), title = String(r.title || ''), text = String(r.text || '');
  var p = parseNotice(app, title, text);
  if (!p) {
    sheet_(SKIP, ['시각', '앱', '내용']).appendRow([new Date(), app, (title + ' ' + text).slice(0, 80)]);
    return { ok: true, skipped: true };
  }
  var s = sheet_(SHEET, HEAD), now = new Date();
  var last = s.getLastRow(), rows = last > 1 ? s.getRange(Math.max(2, last - 40), 1, Math.min(41, last - 1), HEAD.length).getValues() : [];

  // 같은 결제가 문자 + 앱 알림으로 두 번 올 때 한 번만
  for (var i = rows.length - 1; i >= 0; i--) {
    var w = rows[i];
    if (w[2] === p.type && Number(w[3]) === p.amount && w[5] === p.card &&
        Math.abs(now - new Date(w[1])) < 3 * 60 * 1000) return { ok: true, duplicate: true };
  }

  var cat = matchRule_(p.merchant + ' ' + p.raw, p.type);
  if (p.type === '취소' && !cat) {          // 취소는 원래 결제의 분류를 따라감
    for (var j = rows.length - 1; j >= 0; j--) {
      if (rows[j][2] === '지출' && Number(rows[j][3]) === p.amount && rows[j][5] === p.card) { cat = rows[j][6]; break; }
    }
  }
  var id = Utilities.getUuid().slice(0, 8);
  s.appendRow([id, now, p.type, p.amount, p.merchant, p.card, cat || '', '', KEEP_RAW ? p.raw : '', '자동']);
  return { ok: true, id: id, parsed: p, category: cat || '' };
}

/**
 * 알림 글자에서 유형·금액·내용·카드를 뽑기. 인식할 게 없으면 null.
 * 카드사 문구는 회사마다 달라서 대략적인 규칙으로 읽어요. 틀리면 앱에서 고치면 돼요.
 */
function parseNotice(app, title, text) {
  var raw = (String(title || '') + ' ' + String(text || '')).replace(/\[Web발신\]/g, ' ').replace(/\s+/g, ' ').trim();
  var all = app + ' ' + raw;
  if (!raw) return null;

  var type = null;
  if (/승인\s*취소|취소\s*승인|결제\s*취소|사용\s*취소|취소/.test(raw)) type = '취소';
  else if (/승인|결제|사용/.test(raw) && !/입금/.test(raw)) type = '지출';
  else if (/입금/.test(raw)) type = '입금';
  else if (/출금|이체/.test(raw)) type = '출금';
  if (!type) return null;
  if (/한도|명세서|청구|결제\s*예정|이벤트|혜택|광고|\(광고\)/.test(raw) && !/승인/.test(raw)) return null;

  var amount = 0, m, re = /(누적|잔액|한도|총|이용가능|남은)?[^\d\s]{0,3}\s?(\d{1,3}(?:,\d{3})+|\d+)\s*원/g;
  while ((m = re.exec(raw))) { if (!m[1]) { amount = Number(m[2].replace(/,/g, '')); break; } }
  if (!amount) return null;

  var card = /카카오\s*뱅크|kakaobank|카뱅/i.test(all) ? '카뱅' : /하나/.test(all) ? '하나' : (app || '기타');
  var no = (raw.match(/\((\d{4})\)/) || raw.match(/[*＊](\d{4})(?!\d)/) || [])[1] || '';

  return { type: type, amount: amount, merchant: merchantOf_(raw), card: card, cardNo: no, raw: raw };
}

function merchantOf_(raw) {
  var tokens = raw.split(' ');
  var t = -1;
  tokens.forEach(function (k, i) { if (t < 0 && /^\d{1,2}:\d{2}/.test(k)) t = i; });
  var pick = function (list) {
    var outList = [];
    for (var i = 0; i < list.length; i++) {
      var k = list[i];
      if (/^(누적|잔액|한도|이용가능|남은)/.test(k)) break;
      if (!isNoise_(k)) outList.push(k);
    }
    return outList.join(' ');
  };
  var name = t >= 0 ? pick(tokens.slice(t + 1)) : '';
  if (!name) name = pick(tokens);
  return name.slice(0, 40);
}

function isNoise_(k) {
  var s = k
    .replace(/\d{1,3}(,\d{3})+원?|\d+원/g, '')
    .replace(/\d{1,2}[\/.-]\d{1,2}([\/.-]\d{2,4})?/g, '')
    .replace(/\d{1,2}:\d{2}(:\d{2})?/g, '')
    .replace(/\(\d{4}\)|[*＊]\d{4}/g, '')
    .replace(/[가-힣A-Z][*＊]+[가-힣A-Z]?님?/g, '')
    .replace(/카카오\s*뱅크|카카오뱅크|카뱅|하나카드|하나|체크카드|신용카드|체크|신용|카드|승인|취소|일시불|할부|\d*개월|결제|사용|국내|해외|금액|입금|출금|이체|KRW|원|님|안내|알림|내역|[\[\]():·,|/-]/g, '')
    .trim();
  return s === '';
}

function matchRule_(hay, type) {
  var s = sheet_(RULES, ['포함', '분류']), n = s.getLastRow();
  if (n < 2) return '';
  var rules = s.getRange(2, 1, n - 1, 2).getValues();
  for (var i = 0; i < rules.length; i++) {
    var inc = String(rules[i][0]).trim();
    if (inc && hay.indexOf(inc) >= 0) return String(rules[i][1]);
  }
  return '';
}

/* ───────── 앱이 쓰는 기능 ───────── */
function list_(month) {
  var s = sheet_(SHEET, HEAD), n = s.getLastRow();
  var rows = n > 1 ? s.getRange(2, 1, n - 1, HEAD.length).getValues() : [];
  var tz = Session.getScriptTimeZone();
  var items = [];
  rows.forEach(function (w) {
    if (!w[0]) return;
    var d = new Date(w[1]);
    if (month && Utilities.formatDate(d, tz, 'yyyy-MM') !== month) return;
    items.push({ id: String(w[0]), time: d.toISOString(), type: w[2], amount: Number(w[3]), merchant: String(w[4]),
      card: String(w[5]), category: String(w[6]), memo: String(w[7]), raw: String(w[8]), source: String(w[9]) });
  });
  return { ok: true, items: items, cats: cats_(), rules: rules_() };
}

function cats_() {
  var s = sheet_(CATS, ['유형', '이름']), n = s.getLastRow(), o = { '지출': [], '입금': [], '출금': [] };
  if (n > 1) s.getRange(2, 1, n - 1, 2).getValues().forEach(function (w) { if (o[w[0]] && w[1]) o[w[0]].push(String(w[1])); });
  return o;
}

function rules_() {
  var s = sheet_(RULES, ['포함', '분류']), n = s.getLastRow();
  return n > 1 ? s.getRange(2, 1, n - 1, 2).getValues().filter(function (w) { return w[0]; })
    .map(function (w) { return { match: String(w[0]), category: String(w[1]) }; }) : [];
}

function findRow_(s, id) {
  var n = s.getLastRow();
  if (n < 2) return -1;
  var ids = s.getRange(2, 1, n - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

function save_(it, remember) {
  if (!it) return { ok: false, error: '내용이 없어요' };
  var s = sheet_(SHEET, HEAD);
  var row = it.id ? findRow_(s, it.id) : -1;
  var time = it.time ? new Date(it.time) : new Date();
  if (row > 0) {
    var old = s.getRange(row, 1, 1, HEAD.length).getValues()[0];
    s.getRange(row, 1, 1, HEAD.length).setValues([[old[0], time, it.type || old[2], Number(it.amount) || old[3],
      it.merchant != null ? it.merchant : old[4], it.card != null ? it.card : old[5], it.category != null ? it.category : old[6],
      it.memo != null ? it.memo : old[7], old[8], old[9]]]);
  } else {
    it.id = Utilities.getUuid().slice(0, 8);
    s.appendRow([it.id, time, it.type || '지출', Number(it.amount) || 0, it.merchant || '', it.card || '', it.category || '', it.memo || '', '', '직접']);
  }
  if (remember && it.merchant && it.category) {   // "이 가게는 항상 이 분류로"
    var r = sheet_(RULES, ['포함', '분류']), list = rules_(), hit = -1;
    list.forEach(function (x, i) { if (x.match === it.merchant) hit = i; });
    if (hit >= 0) r.getRange(hit + 2, 2).setValue(it.category); else r.appendRow([it.merchant, it.category]);
  }
  return { ok: true, id: it.id };
}

function del_(id) {
  var s = sheet_(SHEET, HEAD), row = findRow_(s, id);
  if (row > 0) s.deleteRow(row);
  return { ok: true };
}

function setRules_(rules) {
  var s = sheet_(RULES, ['포함', '분류']);
  if (s.getLastRow() > 1) s.getRange(2, 1, s.getLastRow() - 1, 2).clearContent();
  var rows = (rules || []).filter(function (x) { return x.match; }).map(function (x) { return [x.match, x.category]; });
  if (rows.length) s.getRange(2, 1, rows.length, 2).setValues(rows);
  return { ok: true };
}

function setCats_(c) {
  var s = sheet_(CATS, ['유형', '이름']);
  if (s.getLastRow() > 1) s.getRange(2, 1, s.getLastRow() - 1, 2).clearContent();
  var rows = [];
  Object.keys(c || {}).forEach(function (t) { (c[t] || []).forEach(function (n) { if (n) rows.push([t, n]); }); });
  if (rows.length) s.getRange(2, 1, rows.length, 2).setValues(rows);
  return { ok: true };
}
