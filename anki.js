/* 단어장을 Anki 덱 파일(.apkg)로 만든다.
   .apkg의 정체는 zip이고, 그 안에 카드가 담긴 SQLite 데이터베이스(collection.anki2)와 그림 파일이 들어 있다.
   카드마다 고유 번호(guid)를 단어에서 만들어 붙이므로, 같은 단어를 다시 가져와도 카드가 늘지 않고
   내용만 새로워지며 복습 기록은 그대로 남는다.
   list: 단어장 항목들, html(s): 글자를 안전한 HTML로 바꾸는 함수 */
const ANKI_MODEL = 1734900000001, ANKI_DECK = 1734900000002;      // 고정값. 바꾸면 Anki에 다른 덱·카드 종류로 생긴다
const ANKI_FIELDS = ["단어", "문장", "표제어", "읽기", "뜻", "설명", "쪼개기", "유래", "쓰임새", "예문", "그림"];
const ANKI_FRONT = `<div class="w">{{단어}}</div>{{#문장}}<div class="ctx">{{문장}}</div>{{/문장}}`;
const ANKI_BACK = `<div class="hw">{{표제어}}</div><div class="r">{{읽기}}</div>
<div class="gloss">{{뜻}}</div>{{#설명}}<p>{{설명}}</p>{{/설명}}{{#문장}}<div class="ctx">{{문장}}</div>{{/문장}}
{{#쪼개기}}<h4>쪼개 보기</h4>{{쪼개기}}{{/쪼개기}}{{#유래}}<h4>왜 이런 뜻인가</h4><p>{{유래}}</p>{{/유래}}
{{#쓰임새}}<h4>쓰임새</h4><p>{{쓰임새}}</p>{{/쓰임새}}{{#예문}}<h4>예문</h4>{{예문}}{{/예문}}{{#그림}}<div class="pic">{{그림}}</div>{{/그림}}`;
const ANKI_CSS = `.card{font-family:"Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif;font-size:17px;line-height:1.6;color:#18211d;background:#f4f6f2;text-align:left;max-width:620px;margin:0 auto;padding:16px}
.w,.hw{font-family:"Noto Serif KR","Noto Serif CJK KR","AppleMyungjo",serif;font-weight:700;font-size:2em;line-height:1.3}
.w{text-align:center;margin:1em 0 .5em}.r{color:#5d6b64}.gloss{font-size:1.15em;font-weight:700;margin:.4em 0}
.ctx,.ex{border-left:3px solid #e0bf2e;padding-left:12px;margin:.6em 0}.ex small{display:block;color:#5d6b64}
h4{font-size:.8em;color:#5d6b64;margin:1.4em 0 .3em}p{margin:.3em 0}
.part{border-top:1px dashed #b9c3bb;padding:.5em 0}.part b{font-size:1.5em;color:#1c6a50;margin-right:.4em}
.pic img{width:100%;background:#fbfcf8;border-radius:10px;margin-top:1em}img.gw{height:1.15em;width:1.15em;vertical-align:-.2em}
.nightMode.card,.night_mode.card{color:#e6ede8;background:#121815}.nightMode .part b,.night_mode .part b{color:#74d3a6}
.nightMode .r,.nightMode h4,.nightMode small,.night_mode .r,.night_mode h4,.night_mode small{color:#9aa9a1}
.nightMode img.gw,.night_mode img.gw{filter:invert(1)}`;

async function makeApkg(list, html, SQL, JSZip){
  const now = Date.now(), sec = Math.floor(now / 1000);
  const zip = new JSZip(), media = {};
  const db = new SQL.Database();
  db.run(`CREATE TABLE col(id integer primary key,crt integer not null,mod integer not null,scm integer not null,ver integer not null,dty integer not null,usn integer not null,ls integer not null,conf text not null,models text not null,decks text not null,dconf text not null,tags text not null);
CREATE TABLE notes(id integer primary key,guid text not null,mid integer not null,mod integer not null,usn integer not null,tags text not null,flds text not null,sfld integer not null,csum integer not null,flags integer not null,data text not null);
CREATE TABLE cards(id integer primary key,nid integer not null,did integer not null,ord integer not null,mod integer not null,usn integer not null,type integer not null,queue integer not null,due integer not null,ivl integer not null,factor integer not null,reps integer not null,lapses integer not null,left integer not null,odue integer not null,odid integer not null,flags integer not null,data text not null);
CREATE TABLE revlog(id integer primary key,cid integer not null,usn integer not null,ease integer not null,ivl integer not null,lastIvl integer not null,factor integer not null,time integer not null,type integer not null);
CREATE TABLE graves(usn integer not null,oid integer not null,type integer not null);
CREATE INDEX ix_notes_usn on notes(usn);CREATE INDEX ix_cards_usn on cards(usn);CREATE INDEX ix_revlog_usn on revlog(usn);
CREATE INDEX ix_cards_nid on cards(nid);CREATE INDEX ix_cards_sched on cards(did,queue,due);CREATE INDEX ix_revlog_cid on revlog(cid);CREATE INDEX ix_notes_csum on notes(csum);`);
  const deck = (id, name) => ({id, name, mod: sec, usn: -1, desc: "", dyn: 0, conf: 1, collapsed: false, browserCollapsed: false,
    extendNew: 10, extendRev: 50, newToday: [0, 0], revToday: [0, 0], lrnToday: [0, 0], timeToday: [0, 0]});
  const model = {id: ANKI_MODEL, name: "Loupe 단어", type: 0, mod: sec, usn: -1, sortf: 0, did: ANKI_DECK, css: ANKI_CSS,
    latexPre: "\\documentclass[12pt]{article}\n\\begin{document}\n", latexPost: "\\end{document}", tags: [], vers: [], req: [[0, "any", [0]]],
    flds: ANKI_FIELDS.map((name, ord) => ({name, ord, sticky: false, rtl: false, font: "Arial", size: 20, media: []})),
    tmpls: [{name: "단어 → 뜻", ord: 0, qfmt: ANKI_FRONT, afmt: ANKI_BACK, bqfmt: "", bafmt: "", did: null}]};
  const dconf = {id: 1, name: "Default", mod: 0, usn: 0, maxTaken: 60, autoplay: true, timer: 0, replayq: true, dyn: false,
    new: {bury: false, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 0], order: 1, perDay: 20},
    rev: {bury: false, ease4: 1.3, ivlFct: 1, maxIvl: 36500, perDay: 200, hardFactor: 1.2},
    lapse: {delays: [10], leechAction: 1, leechFails: 8, minInt: 1, mult: 0}};
  const conf = {nextPos: 1, estTimes: true, activeDecks: [1], sortType: "noteFld", timeLim: 0, sortBackwards: false, addToCur: true,
    curDeck: 1, newBury: true, newSpread: 0, dueCounts: true, curModel: String(ANKI_MODEL), collapseTime: 1200};
  db.run("INSERT INTO col VALUES(1,?,?,?,11,0,0,0,?,?,?,?,'{}')", [sec, now, now, JSON.stringify(conf),
    JSON.stringify({[ANKI_MODEL]: model}), JSON.stringify({1: deck(1, "Default"), [ANKI_DECK]: deck(ANKI_DECK, "Loupe")}), JSON.stringify({1: dconf})]);

  [...list].reverse().forEach((w, i) => {                        // 먼저 찾은 단어가 먼저 나오게 한다
    const L = w.lines || [], one = t => L.find(l => l.t === t) || {}, all = t => L.filter(l => l.t === t);
    const head = one("head"), j = (...a) => a.filter(Boolean).join(" · ");
    let pic = "";
    if (w.svg) {
      const n = String(Object.keys(media).length), name = "loupe-" + w.id + ".svg";
      media[n] = name; zip.file(n, w.svg); pic = `<img src="${name}">`;
    }
    const f = [html(w.word), html(w.ctx), html(head.word || w.word), html(j(head.reading, head.pos)),
      html(head.gloss || w.gloss), html(one("mean").text),
      all("part").map(p => `<div class="part"><b>${html(p.piece)}</b>${html(p.reading)}<br><strong>${html(p.sense)}</strong><br>${html(p.note)}</div>`).join(""),
      html(one("origin").text), html(one("use").text),
      all("ex").map(x => `<div class="ex">${html(x.src)}${x.r ? `<small>${html(x.r)}</small>` : ""}${x.ko ? `<small>${html(x.ko)}</small>` : ""}</div>`).join(""), pic]
      .map(s => s.replace(/\x1f/g, ""));
    db.run("INSERT INTO notes VALUES(?,?,?,?,-1,'',?,?,0,0,'')", [now + i, "loupe-" + w.id, ANKI_MODEL, sec, f.join("\x1f"), w.word]);
    db.run("INSERT INTO cards VALUES(?,?,?,0,?,-1,0,0,?,0,0,0,0,0,0,0,0,'')", [now + i, now + i, ANKI_DECK, sec, i + 1]);
  });
  zip.file("collection.anki2", db.export()); db.close();
  zip.file("media", JSON.stringify(media));
  return zip.generateAsync({type: "uint8array", compression: "DEFLATE"});
}
if (typeof module !== "undefined") module.exports = {makeApkg};
