/**
 * 녹색당 캘린더 프록시 — 비공개 ICS 토큰을 서버(이 스크립트)에만 두고,
 * 브라우저에는 일정 JSON만 내려줍니다. (브라우저는 CORS 때문에 .ics를 직접 못 읽음)
 *
 * 배포 방법:
 *  1) script.google.com → 새 프로젝트 → 이 파일 내용 붙여넣기
 *  2) 배포 > 새 배포 > 유형: 웹 앱
 *     - 실행: 나(본인) / 액세스 권한: 모든 사용자
 *  3) 생성된 웹 앱 URL(.../exec)을 복사해 index.html 의 CALENDAR_API_URL 에 붙여넣기
 *
 * 캘린더를 바꾸려면 ICS_URL 만 교체하면 됩니다. 토큰은 이 파일 밖으로 나가지 않습니다.
 */
// 구글 캘린더 설정 > 통합 > "비공개 주소(iCal)"의 .ics URL 을 여기에 붙여넣으세요.
// (비밀 토큰이 포함되므로 공개 저장소에는 실제 값을 올리지 마세요.)
var ICS_URL = 'PASTE_PRIVATE_ICS_URL_HERE';

function doGet() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('events');
  if (!hit) {
    var ics = UrlFetchApp.fetch(ICS_URL, { muteHttpExceptions: true }).getContentText();
    var minYear = new Date().getFullYear() - 1;   // 작년~ 이후만 (지난 연도 대량 데이터 제외)
    hit = JSON.stringify(parseICS(ics, minYear));
    cache.put('events', hit, 300);                // 5분 캐시
  }
  return ContentService.createTextOutput(hit).setMimeType(ContentService.MimeType.JSON);
}

// 한국은 UTC+9 고정(서머타임 없음) → Z 시각은 +9h 로만 변환하면 됨. (라이브러리 불필요)
function parseICS(text, minYear) {
  var raw = text.replace(/\r\n/g, '\n').split('\n');
  var lines = [];
  for (var i = 0; i < raw.length; i++) {
    var ln = raw[i];
    if ((ln[0] === ' ' || ln[0] === '\t') && lines.length) lines[lines.length - 1] += ln.slice(1);
    else lines.push(ln);
  }
  var unesc = function (s) { return (s || '').replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\'); };
  var pad = function (n) { return String(n).padStart(2, '0'); };

  function parseDT(propParams, val) {
    var isDate = /VALUE=DATE(?!-TIME)/.test(propParams);
    var m = val.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/);
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3], h = m[4], mi = m[5], z = m[7];
    if (isDate || h == null) return { d: y + '-' + pad(mo) + '-' + pad(d), time: '', allDay: true };
    h = +h; mi = +mi;
    if (z === 'Z') {
      var k = new Date(Date.UTC(y, mo - 1, d, h, mi) + 9 * 3600 * 1000);
      return { d: k.getUTCFullYear() + '-' + pad(k.getUTCMonth() + 1) + '-' + pad(k.getUTCDate()), time: pad(k.getUTCHours()) + ':' + pad(k.getUTCMinutes()), allDay: false };
    }
    return { d: y + '-' + pad(mo) + '-' + pad(d), time: pad(h) + ':' + pad(mi), allDay: false };
  }

  var out = [], cur = null;
  for (var j = 0; j < lines.length; j++) {
    var line = lines[j];
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') {
      if (cur && cur.start && cur.t && !cur.recurring) {
        if (!minYear || +cur.start.d.slice(0, 4) >= minYear) {
          out.push({ d: cur.start.d, end: (cur.end && cur.end.d) || cur.start.d, t: cur.t, time: cur.start.time, place: cur.place || '', desc: cur.desc || '' });
        }
      }
      cur = null; continue;
    }
    if (!cur) continue;
    var c = line.indexOf(':');
    if (c < 0) continue;
    var key = line.slice(0, c), val = line.slice(c + 1), name = key.split(';')[0];
    if (name === 'DTSTART') cur.start = parseDT(key, val);
    else if (name === 'DTEND') cur.end = parseDT(key, val);
    else if (name === 'SUMMARY') cur.t = unesc(val).trim();
    else if (name === 'LOCATION') cur.place = unesc(val).trim();
    else if (name === 'DESCRIPTION') cur.desc = unesc(val).trim();
    else if (name === 'RRULE') cur.recurring = true; // ponytail: 현재 반복일정은 전부 종료된 것뿐이라 첫 회차만. 반복 재도입 시 여기서 RRULE 전개.
  }
  out.sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; });
  return out;
}
