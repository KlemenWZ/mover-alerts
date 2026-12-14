/* Reads one alert mail from the stock mover bot (Slovenian text) and returns clean records.
   Works on a full mail body and on the first 200 characters of one (a preview).
   Shared by the page and by the Node build of the starter data. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MoverParser = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* The bot's own cause labels, mapped to short keys. */
  var LABELS = {
    'sveža objava, vrsta neznana': 'filing',
    'rezultati ali napoved podjetja': 'results',
    'razlog ni znan': 'unknown',
    'mnenje analitikov': 'analyst',
    'pogodba ali partnerstvo': 'deal',
    'prevzem ali združitev': 'mna',
    'zdravilo, FDA ali klinična študija': 'clinical',
    'sprememba vodstva': 'mgmt',
    'delitev delnic, odkup ali dividenda': 'capital',
    'odboj po padcu včeraj': 'rebound',
    'odboj po rasti včeraj': 'reversal',
    'preiskava, tožba ali poročilo kratkih prodajalcev': 'legal',
    'splošno razpoloženje na trgu': 'market',
    'uvrstitev ali izločitev iz indeksa': 'index',
    'izdaja delnic ali dolga': 'issuance',
    'ni ocenjeno (brez AI)': 'unrated'
  };
  var LABEL_KEYS = Object.keys(LABELS);

  /* "a + b + c" -> keys. truncated=true when the text may have been cut off at the end. */
  function labelToCats(raw, truncated) {
    var parts = raw.split(' + ').map(function (s) { return s.trim(); }).filter(Boolean);
    var c = [], cut = false;
    parts.forEach(function (p, i) {
      if (LABELS[p]) { if (c.indexOf(LABELS[p]) < 0) c.push(LABELS[p]); return; }
      var last = i === parts.length - 1;
      if (truncated && last) {
        var cand = LABEL_KEYS.filter(function (k) { return k.indexOf(p) === 0; });
        if (cand.length === 1 && p.length >= 2) { var key = LABELS[cand[0]]; if (c.indexOf(key) < 0) c.push(key); }
        else cut = true;
      }
    });
    return { c: c, cut: cut };
  }

  /* Eastern time wall clock -> UTC milliseconds (handles summer and winter time). */
  function etToUtcMs(y, mo, d, H, M) {
    var f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    function wall(ms) {
      var p = {}; f.formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; });
      return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    }
    var guess = Date.UTC(y, mo - 1, d, H, M);
    var utc = guess - (wall(guess) - guess);
    utc = guess - (wall(utc) - utc);
    return utc;
  }

  var HEADER = /PREMIKI DELNIC,\s*([a-z\-]+),\s*(\d\d)\.(\d\d)\.(\d{4})\s+(\d\d):(\d\d) ET/;
  var ROW = /^([A-Z][A-Z0-9.\-]{0,9})\s+([+-]\d+(?:\.\d+)?) %\s+([\d,]+(?:\.\d+)?) \$\s+(.*)$/;
  var SESSIONS = { 'pre-market': 'pre', 'in-market': 'in', 'after-hours': 'after' };

  function num(s) { return parseFloat(String(s).replace(/,/g, '')); }

  /* Headline words that say more than the bot's coarse label. Found in the headline text only. */
  var TAGS = [
    ['form4', /\bForm 4\b/],
    ['form144', /\bForm 144\b/],
    ['sc13', /\b(?:13D|13G|SC 13)\b/],
    ['8k', /\b8-K\b/],
    ['phase', /\bPhase\s*(?:1|2|3|I{1,3}|one|two|three)\b/i],
    ['topline', /top-?line/i],
    ['fda', /\bFDA\b|PDUFA/],
    ['shortreport', /short[- ]?seller|short report|short position/i],
    ['tech', /breakthrough|first-ever|patent|unveil|launch|new (?:chip|model|platform|product)/i],
    ['offering', /offering|issue up to|share issuance|convertible|at-the-market/i],
    ['dividend', /dividend/i],
    ['split', /stock split|share split|reverse split/i],
    ['buyback', /buyback|repurchase/i],
    ['upgrade', /upgrade/i],
    ['downgrade', /downgrade/i],
    ['target', /price target|\bPT\b/i],
    ['guidance', /guidance|outlook|forecast|expects?\b/i],
    ['exec', /\b(?:CEO|CFO|COO|chair(?:man)?|president)\b.*\b(?:resign|steps? down|appoint|named|names|depart|retire|succe)/i]
  ];
  function tagsFrom(texts) {
    var s = texts.join(' | '), out = [];
    TAGS.forEach(function (t) { if (t[1].test(s)) out.push(t[0]); });
    return out;
  }

  function parseWhy(text) {
    var o = { text: '', off: null, type: '', ns: 0 };
    var t = text.trim();
    if (/ni najdene nobene sveže novice/.test(t)) { o.none = true; return o; }
    var m = t.match(/^(?:Tudi|Sveža [^()]*?)\s*\((uradna objava|ni potrjeno z uradnim virom)\):\s*/);
    if (m) { o.off = m[1] === 'uradna objava'; t = t.slice(m[0].length); }
    var tm = t.match(/\s*Vrsta:\s*([^.]+?)\.?(?:\s*Vidno v (\d+) vir\w*\.?)?\s*$/);
    if (tm) { o.type = tm[1].trim(); if (tm[2]) o.ns = +tm[2]; t = t.slice(0, tm.index); }
    else { var vm = t.match(/\s*Vidno v (\d+) vir\w*\.?\s*$/); if (vm) { o.ns = +vm[1]; t = t.slice(0, vm.index); } }
    o.text = t.replace(/\.\s*$/, '').trim();
    return o;
  }

  function parseBlock(title, lines) {
    var comma = title.indexOf(', ');
    var b = { k: comma > 0 ? title.slice(0, comma) : title, co: comma > 0 ? title.slice(comma + 2) : '', warn: [], also: [], src: [] };
    var inSrc = false;
    lines.forEach(function (ln) {
      var l = ln.replace(/\s+$/, '');
      if (!l) return;
      var m;
      if (inSrc && /^\s*-\s/.test(l)) { addSrc(b, l); return; }
      if (/^Viri:/.test(l)) { inSrc = true; var rest = l.replace(/^Viri:\s*/, ''); if (rest) addSrc(b, rest); return; }
      inSrc = false;
      if ((m = l.match(/^Premik:\s*([+-]\d+(?:\.\d+)?) % \(([^)]+)\), ([\d.,]+) \$ \(zaprtje ([\d.,]+) \$\)\.?(?:\s*Promet: ([\d,]+) delnic = ([\d.]+) % običajnega dnevnega prometa)?/))) {
        b.px = num(m[3]); b.prev = num(m[4]); if (m[5]) { b.sh = num(m[5]); b.vol = num(m[6]); }
      } else if ((m = l.match(/^POZOR:\s*(.*)$/))) b.warn.push(m[1]);
      else if ((m = l.match(/^PARABOLA:\s*(?:PARABOLA:\s*)?(.*)$/))) b.par = m[1];
      else if ((m = l.match(/^Zakaj:\s*(.*)$/))) b.why = parseWhy(m[1]);
      else if ((m = l.match(/^Tudi\s.*$/))) b.also.push(parseWhy(l));
      else if ((m = l.match(/^Kontekst:\s*(.*)$/))) b.ctx = m[1];
      else if ((m = l.match(/^V zadnjih 5 dneh:\s*([+-]?\d+(?:\.\d+)?) %/))) b.d5 = num(m[1]);
      else if ((m = l.match(/^Trg v isti seji:\s*(.*)$/))) b.mkt = m[1];
      else if ((m = l.match(/^Poročilo o rezultatih po Yahoo koledarju:\s*(.*)$/))) b.earn = m[1];
      else if ((m = l.match(/^Ocena:\s*(.*)$/))) b.ocena = m[1];
    });
    return b;
  }
  function addSrc(b, l) {
    var m = l.match(/^\s*-?\s*(.*?)\s+\((uradno|ni potrjeno)\)\s+(https?:\/\/\S+)\s*$/);
    if (m) b.src.push({ t: m[1].replace(/\s+/g, ' ').trim(), off: m[2] === 'uradno', url: m[3] });
  }

  function ocenaKey(s) {
    if (!s) return '';
    if (/ni ocenjeno/.test(s)) return 'unrated';
    if (/razlog ni znan/.test(s)) return 'unknown';
    if (/delno/.test(s)) return 'part';
    if (/neupravičeno/.test(s)) return 'no';
    if (/upravičeno|pojasnjeno/.test(s)) return 'ok';
    return '';
  }

  /* subject: the mail subject (gives the counts). body: full body text or a 200 character preview.
     partial: true when body is only a preview. */
  function parseDigest(body, subject, partial) {
    var hm = body.match(HEADER);
    if (!hm) return null;
    var Y = +hm[4], Mo = +hm[3], D = +hm[2], H = +hm[5], Mi = +hm[6];
    var out = {
      ses: SESSIONS[hm[1]] || hm[1], et: hm[5] + ':' + hm[6], day: hm[4] + '-' + hm[3] + '-' + hm[2],
      t: new Date(etToUtcMs(Y, Mo, D, H, Mi)).toISOString(),
      n: 0, u: 0, d: 0, par: 0, rows: [], rej: [], skip: [], full: !partial
    };
    var sm = (subject || '').match(/(\d+) \((\d+) gor, (\d+) dol\)/);
    if (sm) { out.n = +sm[1]; out.u = +sm[2]; out.d = +sm[3]; }
    var split = body.indexOf('\nPODROBNOSTI');
    var head = split >= 0 ? body.slice(0, split) : body;
    var lines = head.split('\n');
    var parab = {};
    var inPar = false;
    lines.forEach(function (raw, i) {
      var l = raw.replace(/\s+$/, '');
      if (/^PARABOLA, ZELO HITER PREMIK/.test(l)) { inPar = true; out.par = 1; return; }
      if (inPar) {
        var pm = l.match(/^\s+([A-Z][A-Z0-9.\-]*)\s+([+-]\d+(?:\.\d+)?) %\s+(.*)$/);
        if (pm) { parab[pm[1]] = pm[3]; return; }
        if (!l.trim()) { inPar = false; }
        return;
      }
      var m = l.match(ROW);
      if (!m) return;
      var lastLine = partial && i === lines.length - 1 && body.length >= 190;
      var lc = labelToCats(m[4], lastLine);
      if (lastLine) lc.cut = true; /* the last row of a preview may go on with " + another cause" that was cut off */
      out.rows.push({ k: m[1], p: num(m[2]), x: num(m[3]), c: lc.c, cut: lc.cut ? 1 : 0, raw: m[4] });
    });
    /* detail blocks */
    var details = {};
    if (split >= 0 && !partial) {
      var rest = body.slice(split);
      var tail = rest.search(/\n(?:Zavrnjeno zaradi|OPOZORILO:|Razlog je sestavljen|To je analiza)/);
      var blocksText = tail >= 0 ? rest.slice(0, tail) : rest;
      var cur = null, buf = [];
      blocksText.split('\n').forEach(function (l) {
        var m = l.match(/^--- (.+) ---\s*$/);
        if (m) { if (cur) details[cur.k] = parseBlock(cur.title, buf); cur = { title: m[1], k: m[1].split(', ')[0] }; buf = []; }
        else if (cur) buf.push(l);
      });
      if (cur) details[cur.k] = parseBlock(cur.title, buf);
      var foot = tail >= 0 ? rest.slice(tail) : '';
      var rj = foot.match(/Zavrnjeno zaradi tankega prometa:\s*([^\n]+)/);
      if (rj) out.rej = rj[1].split(/,\s*/).map(function (s) { return s.trim(); }).filter(Boolean);
      var sk = foot.match(/preskočeno:\s*([^\n.]+)/);
      if (sk) out.skip = sk[1].split(/,\s*/).map(function (s) { return s.trim(); }).filter(Boolean);
    }
    /* merge rows and details into records */
    out.alerts = out.rows.map(function (r) {
      var a = { k: r.k, p: r.p, x: r.x, c: r.c.slice() };
      if (r.cut) a.cut = 1;
      var b = details[r.k];
      if (b) {
        if (b.co) a.co = b.co;
        if (b.prev != null) a.prev = b.prev;
        if (b.vol != null) { a.vol = b.vol; a.sh = b.sh; }
        if (b.why && b.why.text) {
          a.why = b.why.text; if (b.why.off != null) a.off = b.why.off ? 1 : 0;
          if (b.why.ns) a.ns = b.why.ns;
        } else if (b.why && b.why.none) a.none = 1;
        if (b.also.length) a.also = b.also.filter(function (x) { return x.text; }).map(function (x) { return { t: x.text, off: x.off ? 1 : 0 }; });
        if (b.ctx) a.ctx = b.ctx;
        if (b.d5 != null) a.d5 = b.d5;
        if (b.mkt) a.mkt = b.mkt;
        if (b.earn) a.earn = b.earn;
        var ok = ocenaKey(b.ocena); if (ok) a.oc = ok;
        if (b.warn.length) a.warn = b.warn;
        if (b.src.length) a.src = b.src.filter(function (s) { return /^https:\/\//.test(s.url); }).map(function (s) { return { t: s.t, off: s.off ? 1 : 0, u: s.url }; });
        a.par = parab[r.k] || b.par || undefined;
        var texts = []; if (b.why && b.why.text) texts.push(b.why.text);
        b.also.forEach(function (x) { if (x.text) texts.push(x.text); });
        b.src.forEach(function (s) { texts.push(s.t); });
        var tg = tagsFrom(texts); if (tg.length) a.tg = tg;
        a.full = 1;
      } else if (parab[r.k]) a.par = parab[r.k];
      Object.keys(a).forEach(function (k) { if (a[k] === undefined) delete a[k]; });
      return a;
    });
    delete out.rows;
    return out;
  }

  function isMoverSubject(s) {
    return /premiki/i.test(s || '') && !/^TEST|SUHI ZAGON|TEST PRIMER|preverjanje prejemnikov/i.test(s || '') && !/^\[SUHI/.test(s || '');
  }

  return { parseDigest: parseDigest, isMoverSubject: isMoverSubject, labelToCats: labelToCats, tagsFrom: tagsFrom, etToUtcMs: etToUtcMs, LABELS: LABELS };
});
