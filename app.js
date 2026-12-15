/* Mover alerts v2: the bot's alert mails as a list, an overview, and a page per stock.
   Rule: a number is shown only when it is certain. Otherwise the page says "at least" or keeps it hidden. */
(function () {
  'use strict';
  var P = window.MoverParser;
  var CACHE_KEY = 'mover.full.v1', TRIED_KEY = 'mover.tried.v1', SEEN_KEY = 'mover.seen.v1';
  var POOL = 3;
  var APP_LINK = (function () { try { return location.origin + location.pathname.replace(/index\.html$/, ''); } catch (e) { return ''; } })();
  var DEK_KEY = 'mover.dek.v1';

  /* ---------- words ---------- */
  var CAUSE = {
    clinical: { name: 'Drug, FDA or trial', short: 'Trial / FDA' },
    legal: { name: 'Probe, lawsuit or short report', short: 'Short report / legal' },
    mna: { name: 'Takeover or merger', short: 'Takeover' },
    results: { name: 'Results or guidance', short: 'Results' },
    mgmt: { name: 'Management change', short: 'Management' },
    issuance: { name: 'Share or debt issue', short: 'Share issue' },
    deal: { name: 'Contract or partnership', short: 'Contract' },
    filing: { name: 'Fresh filing, type unknown', short: 'Filing' },
    index: { name: 'Index change', short: 'Index' },
    analyst: { name: 'Analyst opinion', short: 'Analyst' },
    capital: { name: 'Dividend, split or buyback', short: 'Dividend / buyback' },
    rebound: { name: 'Rebound after a drop', short: 'Rebound' },
    reversal: { name: 'Pullback after a rise', short: 'Pullback' },
    market: { name: 'General market mood', short: 'Market mood' },
    unknown: { name: 'No reason found', short: 'No reason' },
    unrated: { name: 'Not classified (first bot version)', short: 'Unclassified' }
  };
  var CW = { clinical: 15, legal: 15, mna: 15, results: 12, mgmt: 10, issuance: 10, deal: 8, filing: 6, index: 6, analyst: 5, capital: 5, rebound: 3, reversal: 3, market: 2, unknown: 0, unrated: 0 };
  var CHECK = {
    clinical: ['Which trial phase, and was the main goal met? Look for the actual numbers, not only the headline.', 'How many patients, and was there a control group?', 'Is there an FDA decision or date, or only a company press release?', 'Does the company need cash? Companies often sell shares right after good data.'],
    legal: ['Who wrote the report or filed the case, and what is their track record?', 'Can the claims be checked in filings or public records?', 'Has the company answered, and has a regulator (SEC, DOJ) confirmed an investigation?', 'How heavily is the stock already sold short?'],
    mna: ['Is this company the target or the buyer? Targets usually trade toward the offer price, buyers often fall.', 'Cash or shares, at what price, and with what premium?', 'Which approvals or votes are still needed?', 'Will new shares be issued to pay for it?'],
    results: ['Revenue and profit against what analysts expected.', 'Did guidance go up or down?', 'Did the stock already run up before the report?', 'Read what management said on the call, not only the numbers.'],
    mgmt: ['Who left or joined, and was it planned or sudden?', 'Who is in charge now, and until when?', 'Was any other bad news released at the same time?', 'Did insiders buy or sell recently (Form 4)?'],
    issuance: ['How big is the offering compared with the company value?', 'At what price compared with the last close?', 'What will the money be used for?', 'Are warrants or convertible terms attached?'],
    deal: ['How large is the contract compared with yearly revenue?', 'Is the customer named, and is the deal binding or only an intention?', 'How long does it run, and when is it paid?'],
    filing: ['Open the filing on SEC EDGAR and read the form type first.', 'Form 4: was it an open-market purchase (code P) or a routine sale, option exercise or tax withholding?', 'Form 144 is a notice of a planned sale, not a purchase. For an 8-K, read the item number.'],
    index: ['Which index, and what is the effective date?', 'Fund buying or selling around that date is often priced in early.'],
    analyst: ['Upgrade, downgrade or new target, and from which firm?', 'Does it come with new facts or only an opinion?', 'Check the volume: analyst moves on thin volume often fade.'],
    capital: ['Regular or special dividend, and what are the ex-date and record date?', 'Buyback size compared with company value, and how is it paid for?', 'A split changes the share price, not the value of the company.'],
    rebound: ['What caused the drop yesterday, and has that changed?', 'Is the bounce on real volume or only a thin pre-market print?'],
    reversal: ['What drove yesterday\'s rise, and is it still true?', 'Is the pullback on real volume or only a thin print?'],
    market: ['How did SPY and QQQ move in the same session?', 'Are peers in the same sector moving the same way?'],
    unknown: ['Look for company news from the last 24 hours on its investor-relations page.', 'Check Stocktwits chatter, sector peers and the short interest.', 'Be careful with thin pre-market volume: tiny trades can move the price and reverse.'],
    unrated: ['This alert comes from the first bot version, which did not name a cause. Open the original mail or search the company news.']
  };
  var TAGINFO = {
    form4: { label: 'Form 4', hint: 'Form 4 is an insider trading report. Check the transaction code: P is an open-market purchase, S a sale, M an option exercise, F tax withholding. Only a purchase is a clear signal.' },
    form144: { label: 'Form 144', hint: 'Form 144 is a notice that an insider plans to sell. It is not a purchase.' },
    sc13: { label: '13D / 13G', hint: 'A 13D or 13G means a holder above 5% reported or changed its stake. Check who it is and whether they bought or sold.' },
    '8k': { label: '8-K filed', hint: 'An 8-K is the official report of a material event. Open it and read the item number to see what the company announced.' },
    phase: { label: 'Trial phase', hint: 'Phase 1 mostly tests safety in a small group, so a big price move on Phase 1 news deserves a close look at the data.' },
    topline: { label: 'Topline data', hint: 'Topline results are an early summary. The full data can change the picture, so compare both when they come out.' },
    fda: { label: 'FDA', hint: 'Check whether this is an FDA decision or only a company statement about talks with the FDA.' },
    shortreport: { label: 'Short report', hint: 'A short seller profits if the price falls, so read the claims critically. Look for the company response and any regulator statement.' },
    tech: { label: 'Product or tech news', hint: 'Check whether the product or breakthrough is confirmed independently, and when it could reach customers or revenue.' },
    offering: { label: 'Share offering', hint: 'A share offering adds shares and often pushes the price down. Compare its size with the company value and look at the offer price.' },
    dividend: { label: 'Dividend', hint: 'Check whether the dividend is regular or special, and the ex-date. The price usually drops by about the dividend on that day.' },
    split: { label: 'Split', hint: 'A split changes the share price, not the value of the company.' },
    buyback: { label: 'Buyback', hint: 'Compare the buyback size with the company value and how it is paid for.' },
    upgrade: { label: 'Upgrade', hint: 'Check which firm upgraded and whether new facts came with it.' },
    downgrade: { label: 'Downgrade', hint: 'Check which firm downgraded and whether new facts came with it.' },
    target: { label: 'Price target', hint: 'A price target is an opinion. Check the firm, the old target and the new one.' },
    guidance: { label: 'Guidance', hint: 'Check what the company expects now compared with before, and compared with what analysts expected.' },
    exec: { label: 'Leadership', hint: 'Check whether the change was planned or sudden, and who takes over.' }
  };
  var SES = { pre: 'Pre-market', 'in': 'Market hours', after: 'After hours' };
  var OC = { ok: 'Looks justified', part: 'Partly explained', unknown: 'No reason found', no: 'Not explained', unrated: 'Not rated' };

  /* ---------- small helpers ---------- */
  function $(s, el) { return (el || document).querySelector(s); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function mv(p) { return (p >= 0 ? '+' : '−') + Math.abs(p).toFixed(1) + '%'; }
  function money(x) { return '$' + Number(x).toFixed(2); }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  function thousands(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  var DF = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  var MF = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' });
  function dn(s) { var p = s.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000; }
  function dayLabel(s) { var p = s.split('-'); return DF.format(new Date(Date.UTC(+p[0], +p[1] - 1, +p[2], 12))).replace(',', ''); }
  function monthOf(s) { var p = s.split('-'); return MF.format(new Date(Date.UTC(+p[0], +p[1] - 1, +p[2], 12))); }
  function localTime(t) { try { return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }); } catch (e) { return ''; } }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function coded(code) { var e = new Error(code); e.code = code; return e; }

  /* ---------- the bot's Slovenian phrases, in English ---------- */
  function trCtx(s) {
    var out = [], rest = s || '', m;
    if ((m = rest.match(/^včeraj je delnica (zrasla|padla) za ([\d.]+) %\.?\s*/))) { out.push('Yesterday it ' + (m[1] === 'zrasla' ? 'rose ' : 'fell ') + m[2] + '%.'); rest = rest.slice(m[0].length); }
    else if ((m = rest.match(/^včeraj brez večjega premika \(([+-]?[\d.]+) %\)\.?\s*/))) { out.push('Yesterday: no big move (' + m[1] + '%).'); rest = rest.slice(m[0].length); }
    else if ((m = rest.match(/^danes v rednem delu je delnica (zrasla|padla) za ([\d.]+) %\.?\s*/))) { out.push('In the regular session today it ' + (m[1] === 'zrasla' ? 'rose ' : 'fell ') + m[2] + '%.'); rest = rest.slice(m[0].length); }
    if ((m = rest.match(/^Zdaj se obrača nazaj, to je verjetno odboj \((navzdol|navzgor)\), ne nujno nova novica\.?\s*/))) { out.push('Now it is turning back ' + (m[1] === 'navzdol' ? 'down' : 'up') + '. That is likely a rebound, not necessarily new news.'); rest = rest.slice(m[0].length); }
    if (rest.trim()) out.push(rest.trim());
    return out.join(' ');
  }
  function trWarn(s) {
    var m;
    if ((m = s.match(/^Vira cene se močno razlikujeta \((.*?): ([\d.]+) \$\)/))) return 'The two price sources disagree strongly. ' + m[1] + ' shows $' + m[2] + '.';
    if ((m = s.match(/^Promet je tanek \(([\d,]+) delnic/))) return 'Thin volume: only ' + m[1] + ' shares traded. The bot still reports it because a reason exists.';
    return s;
  }
  function trEarn(s) { var m = s.match(/^([\d\-]+ [\d:]+ UTC)\s*\((.*)\)\.?$/); return m ? m[1] + (/ni potrjeno/.test(m[2]) ? ' (not confirmed by a company release)' : ' (confirmed)') : s; }
  function trPar(s) { var m = s.match(/premik se je v zadnjih ~(\d+) min povečal za (\d+) točk(?: \(([^)]*)\))?/); return m ? 'Fast move: it grew by ' + m[2] + ' points in about ' + m[1] + ' minutes' + (m[3] ? ' (' + m[3] + ')' : '') + '. Such runs often reverse as quickly as they came.' : s; }

  /* ---------- state and data ---------- */
  var state = { tab: 'mails', view: 'mails', stack: [], mailId: null, ticker: null, range: 'month', srange: 'month', open: {}, days: 6, sdays: 8, job: null, msg: '', msgBad: false, mood: {}, noStore: false, unseenOnly: false, auto: true, role: 'unknown' };
  var seed = null, cacheFull = {}, tried = {}, pack = null, dekKey = null, badCodes = 0;
  var model = { digests: [], byId: {}, byD: {}, alerts: [], byT: {}, ref: 0, exactAll: false };

  function loadCache() {
    try { var s = localStorage.getItem(CACHE_KEY); if (s) cacheFull = JSON.parse(s) || {}; } catch (e) { cacheFull = {}; }
    try { var t = localStorage.getItem(TRIED_KEY); if (t) tried = JSON.parse(t) || {}; } catch (e2) { tried = {}; }
  }
  function saveCache() {
    var ok = false;
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(cacheFull)); ok = true; } catch (e) { ok = false; }
    if (!ok) {
      try {
        var slim = {};
        Object.keys(cacheFull).forEach(function (id) { var c = cacheFull[id]; slim[id] = { meta: c.meta, alerts: c.alerts.map(function (a) { var b = Object.assign({}, a); delete b.src; delete b.also; return b; }) }; });
        localStorage.setItem(CACHE_KEY, JSON.stringify(slim)); ok = true;
      } catch (e2) { ok = false; }
    }
    try { localStorage.setItem(TRIED_KEY, JSON.stringify(tried)); } catch (e3) { /* ignore */ }
    state.noStore = !ok && Object.keys(cacheFull).length > 0;
  }

  /* ---------- viewed marks ----------
     Each mark is a number per mail id: above 0 = viewed at that time, below 0 = marked "not viewed" at that time.
     The newer time wins when two copies meet. Marks are always saved on this device. When the page can reach the
     viewer's own private space (the db and user capabilities), they are also saved there, so they follow the
     person to other devices. That space is private to each person: nobody else sees or changes it. */
  var SEEN_BASE = '2026-12-15';   // mails from days before this one count as viewed from the start; a mark made by the person always wins
  var seenMap = {}, lastStamp = 0;
  var sync = { mode: 'local', col: null, pending: {}, timer: 0, busy: false, fails: 0 };
  var arm = { key: '', el: null, text: '', t: 0 };
  function okId(id) { return typeof id === 'string' && id.length > 0 && id.length < 80 && id !== '__proto__' && id !== 'constructor' && id !== 'prototype'; }
  function isSeen(id) {
    var v = seenMap[id];
    if (v) return v > 0;                      // someone marked it: that decides
    var d = model.byId[id];
    return !!(d && typeof d.day === 'string' && d.day < SEEN_BASE);   // otherwise: old mails count as viewed, new ones do not
  }
  function loadSeen() {
    try { var s = localStorage.getItem(SEEN_KEY); if (s) { var o = JSON.parse(s) || {}; if (o.m && typeof o.m === 'object') seenMap = o.m; state.unseenOnly = !!o.f; state.auto = o.a !== 0; } } catch (e) { seenMap = {}; }
  }
  function saveSeen() { try { localStorage.setItem(SEEN_KEY, JSON.stringify({ v: 1, m: seenMap, f: state.unseenOnly ? 1 : 0, a: state.auto ? 1 : 0 })); } catch (e) { /* ignore */ } }
  function unseenCount() { var n = 0; model.digests.forEach(function (d) { if (!isSeen(d.id)) n++; }); return n; }
  function setSeen(ids, on) {
    var n = 0;
    ids.forEach(function (id) {
      if (!okId(id) || isSeen(id) === on) return;
      lastStamp = Math.max(Date.now(), lastStamp + 1);
      var t = Math.max(lastStamp, Math.abs(seenMap[id] || 0) + 1);
      seenMap[id] = on ? t : -t; n++;
      queueSync(id, seenMap[id]);
    });
    if (n) saveSeen();
    return n;
  }
  function modeText() { return sync.mode === 'account' ? 'saved in your account, so they follow you to your other devices' : 'saved on this device'; }
  function setSeenMode() { var el = $('#seenMode'); if (el) el.textContent = modeText(); }
  function queueSync(id, ts) {
    var d = model.byId[id]; if (sync.mode !== 'account' || !d) return;
    (sync.pending[d.day] = sync.pending[d.day] || {})[id] = ts;
    if (!sync.timer && !sync.busy) sync.timer = setTimeout(flushSync, 700);
  }
  async function writeDay(ref, day, part) {
    for (var k = 0; k < 2; k++) {
      try { await ref.update({ m: part }); return; }
      catch (e) {
        var c = e && e.code;
        if (c === 'invalid_argument') { await ref.set({ day: day, m: part }); return; }   // a new day, or no right to write: the second call decides
        if (c === 'unavailable' && k === 0) { await sleep(900); continue; }
        throw e;
      }
    }
  }
  async function flushSync() {
    sync.timer = 0;
    if (sync.busy || sync.mode !== 'account') return;
    sync.busy = true;
    var failed = false;
    try {
      var days = Object.keys(sync.pending);
      for (var i = 0; i < days.length && sync.mode === 'account'; i++) {
        var day = days[i], part = sync.pending[day]; delete sync.pending[day];
        try { await writeDay(sync.col.doc('seen-' + day), day, part); }
        catch (e) {
          if (e && e.code === 'invalid_argument') { sync.mode = 'local'; sync.pending = {}; setSeenMode(); }
          else {
            failed = true;
            var q = sync.pending[day] = sync.pending[day] || {};
            Object.keys(part).forEach(function (id) { if (!(id in q) || Math.abs(part[id]) > Math.abs(q[id])) q[id] = part[id]; });
          }
        }
      }
    } finally {
      sync.busy = false;
      sync.fails = failed ? sync.fails + 1 : 0;
      if (sync.fails > 5) { sync.mode = 'local'; sync.pending = {}; setSeenMode(); }
      else if (sync.mode === 'account' && Object.keys(sync.pending).length && !sync.timer) sync.timer = setTimeout(flushSync, failed ? 10000 : 700);
    }
  }
  async function initSync() { setSeenMode(); }   // marks stay on this device; each person uses their own phone
  function disarm() {
    clearTimeout(arm.t);
    if (arm.el && arm.el.isConnected) { arm.el.textContent = arm.text; arm.el.classList.remove('armed'); }
    arm.key = ''; arm.el = null;
  }
  function confirmTap(el, key) {   // a bulk action needs a second tap within four seconds
    if (arm.key === key) { disarm(); return true; }
    disarm();
    arm.key = key; arm.el = el; arm.text = el.textContent; el.textContent = 'Tap again to confirm'; el.classList.add('armed');
    arm.t = setTimeout(disarm, 4000);
    return false;
  }

  /* ---------- marking mails as viewed while scrolling ----------
     Scrolling a mail past the top of the screen marks it as viewed (the person can turn this off with the switch above the list).
     Only mails that were still on or below the screen when the list was drawn count: mails that appear above the screen later
     (a refresh brings newer ones to the top) or that were already above it were never scrolled past, so they stay "not viewed".
     Marks are painted in place, so the list never jumps and a scroll in progress is never cut short. A short "Undo" bar follows each batch. */
  var scrollMark = { rows: [], pend: [], ready: false, timer: 0, flushT: 0, armT: 0, undo: [], undoT: 0, resizeT: 0 };
  function topEdge() { var b = document.querySelector('.tabs'); return b ? Math.max(0, b.getBoundingClientRect().bottom) : 0; }   // the sticky bar covers the top of the screen
  function cancelScrollMarks() {
    clearTimeout(scrollMark.armT); clearTimeout(scrollMark.timer); clearTimeout(scrollMark.flushT);
    scrollMark.timer = 0; scrollMark.ready = false; scrollMark.rows = []; scrollMark.pend = [];
  }
  function collectPassed() {   // the armed rows are in page order: the first ones that are above the screen now were scrolled past
    if (!scrollMark.ready) return;
    var top = topEdge(), rows = scrollMark.rows, n = 0;
    while (n < rows.length) {
      var el = rows[n];
      if (el.isConnected) {
        var r = el.getBoundingClientRect();
        if (r.height && r.bottom > top) break;   // this one and all after it are still on or below the screen
        if (r.height) { var id = el.getAttribute('data-v'); if (id) scrollMark.pend.push(id); }
      }
      n++;
    }
    if (n) rows.splice(0, n);
  }
  function flushNow() {   // mark what was scrolled past, now
    if (!scrollMark.ready) return;
    collectPassed();
    clearTimeout(scrollMark.flushT);
    if (scrollMark.pend.length) flushScrollMarks();
  }
  function armScrollMark() {
    flushNow(); cancelScrollMarks();
    if (!state.auto || state.view !== 'mails' || !seed) return;
    scrollMark.armT = setTimeout(function () {   // wait until the scroll place is restored: whatever is above the screen by then was not scrolled past now
      var top = topEdge(), rows = [];
      document.querySelectorAll('#view .mail.new').forEach(function (el) { if (el.getBoundingClientRect().bottom > top) rows.push(el); });
      scrollMark.rows = rows; scrollMark.ready = true;
    }, 120);
  }
  function checkScrollMarks() {
    scrollMark.timer = 0;
    if (!scrollMark.ready) return;
    collectPassed();
    if (scrollMark.pend.length) { clearTimeout(scrollMark.flushT); scrollMark.flushT = setTimeout(flushScrollMarks, 400); }   // wait until the scrolling pauses
  }
  function flushScrollMarks() {
    var ids = scrollMark.pend.splice(0).filter(function (id, i, a) { return a.indexOf(id) === i && !isSeen(id); });
    if (!ids.length || !setSeen(ids, true)) return;
    paintSeen(ids);
    showUndo(ids);
  }
  function paintSeen(ids) {   // show the new marks without drawing the list again
    ids.forEach(function (id) {
      var el = document.querySelector('#view .mail[data-v="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
      if (!el) return;
      el.classList.remove('new'); el.classList.add('seen');
      var sr = el.querySelector('.sr'); if (sr) sr.textContent = 'Viewed. ';
    });
    refreshCounts();
  }
  function refreshCounts() {
    syncTabs();
    document.querySelectorAll('#view .day').forEach(function (sec) {
      var nv = sec.querySelectorAll('.mail.new').length, tag = sec.querySelector('.dsub .nv'), btn = sec.querySelector('.dh .linkbtn');
      if (tag) { if (nv) tag.textContent = nv + ' not viewed'; else tag.parentNode.replaceChild(document.createTextNode('all viewed'), tag); }
      if (btn && !nv) btn.parentNode.removeChild(btn);
    });
    var nu = unseenCount(), c = document.querySelector('#view .seg [data-v="new"] .tabcount'), all = document.querySelector('#view [data-act="markall"]');
    if (c) { if (nu) c.textContent = thousands(nu); else c.parentNode.removeChild(c); }
    if (all && !nu) all.parentNode.removeChild(all);
  }
  function showUndo(ids) {
    scrollMark.undo = scrollMark.undo.concat(ids);
    var t = $('#toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.innerHTML = '<span>' + plural(scrollMark.undo.length, 'mail') + ' marked as viewed</span><button type="button" data-act="undomarks">Undo</button>';
    t.classList.add('on');
    clearTimeout(scrollMark.undoT); scrollMark.undoT = setTimeout(hideUndo, 7000);
  }
  function hideUndo() { clearTimeout(scrollMark.undoT); var t = $('#toast'); if (t) t.classList.remove('on'); scrollMark.undo = []; }
  window.addEventListener('scroll', function () {
    if (!scrollMark.ready || scrollMark.timer) return;
    scrollMark.timer = setTimeout(checkScrollMarks, 90);
  }, { passive: true });
  window.addEventListener('resize', function () { clearTimeout(scrollMark.resizeT); scrollMark.resizeT = setTimeout(function () { if (state.view === 'mails') armScrollMark(); }, 300); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flushNow(); });   // leaving the page: save at once
  window.addEventListener('pagehide', flushNow);

  function statsOK(d) { return d.k >= d.n && !d.cutAny && !d.trunc; }
  function detailOK(d) { return !!d.full && !d.trunc; }

  function build() {
    var ds = {};
    seed.digests.forEach(function (d) { ds[d.id] = { meta: Object.assign({}, d), alerts: [] }; });
    seed.alerts.forEach(function (a) { var d = seed.digests[a.g]; var b = Object.assign({}, a); delete b.g; ds[d.id].alerts.push(b); });
    Object.keys(cacheFull).forEach(function (id) { var c = cacheFull[id]; if (c && c.meta && c.alerts) ds[id] = { meta: Object.assign({}, c.meta), alerts: c.alerts }; });
    var digests = Object.keys(ds).map(function (id) { return ds[id].meta; }).sort(function (a, b) { return a.t < b.t ? -1 : a.t > b.t ? 1 : 0; });
    var alerts = [], byD = {}, byId = {}, ref = 0, exactAll = true;
    digests.forEach(function (d) {
      var x = ds[d.id];
      d.k = x.alerts.length; d.cutAny = x.alerts.some(function (a) { return a.cut; }); d.dn = dn(d.day); d.tried = !!tried[d.id];
      if (d.dn > ref) ref = d.dn;
      if (!statsOK(d)) exactAll = false;
      byId[d.id] = d; byD[d.id] = [];
      x.alerts.forEach(function (a, i) {
        var r = Object.assign({}, a);
        r.dg = d.id; r.t = d.t; r.day = d.day; r.dn = d.dn; r.ses = d.ses; r.et = d.et; r.ix = i; r.key = d.id + ':' + a.k;
        alerts.push(r); byD[d.id].push(r);
      });
    });
    alerts.sort(function (a, b) { return a.t < b.t ? 1 : a.t > b.t ? -1 : a.ix - b.ix; });
    var byT = {}; alerts.forEach(function (a) { (byT[a.k] = byT[a.k] || []).push(a); });
    model = { digests: digests, byId: byId, byD: byD, alerts: alerts, byT: byT, ref: ref, exactAll: exactAll };
    alerts.forEach(function (a) { a.w = weight(a); });
  }

  function weight(a) {
    var parts = [];
    parts.push({ k: 'Size', pts: Math.min(Math.abs(a.p), 25) / 25 * 40, max: 40, why: 'Move of ' + Math.abs(a.p).toFixed(1) + '%. A move of 25% or more earns the full 40.' });
    var named = a.c.filter(function (x) { return x !== 'unknown' && x !== 'unrated'; });
    var rs, rw;
    if (a.full) {
      if (a.off === 1) { rs = 35; rw = 'An official release or filing was found.'; }
      else if (a.why) { rs = a.ns > 1 ? 30 : 26; rw = a.ns > 1 ? 'News found in ' + a.ns + ' sources, none official.' : 'News found, not confirmed by an official source.'; }
      else if (a.none) { rs = 0; rw = 'No news or filing in the last 24 hours.'; }
      else { rs = named.length ? 15 : 3; rw = 'No clear source.'; }
    } else if (named.length) { rs = named.length > 1 ? 22 : 18; rw = named.length > 1 ? 'The bot named several causes.' : 'The bot named a cause.'; }
    else if (a.c.indexOf('unrated') >= 0) { rs = 0; rw = 'First bot version: no cause was named.'; }
    else { rs = a.cut ? 10 : 3; rw = a.cut ? 'The cause was cut off in the preview.' : 'The bot found no reason.'; }
    parts.push({ k: 'Reason', pts: rs, max: 35, why: rw });
    var cw = 0; a.c.forEach(function (c) { cw = Math.max(cw, CW[c] || 0); });
    parts.push({ k: 'Cause type', pts: cw, max: 15, why: cw ? 'Kinds of news that tend to matter more score higher.' : 'No cause type to weigh.' });
    var others = (model.byT[a.k] || []).filter(function (b) { return b.dg !== a.dg && Math.abs(b.dn - a.dn) <= 5; }).length;
    parts.push({ k: 'Repeat', pts: Math.min(others, 2) * 5, max: 10, why: others ? 'In ' + (model.exactAll ? '' : 'at least ') + plural(others, 'other mail') + ' within 5 days.' : (model.exactAll ? 'Not in other mails within 5 days.' : 'Not found in other loaded mails within 5 days.') });
    var pen = 0, pw = [];
    (a.warn || []).forEach(function (w) {
      if (/Promet je tanek/.test(w)) { pen += 8; pw.push('thin volume'); }
      else if (/Vira cene/.test(w)) { pen += 5; pw.push('price sources disagree'); }
    });
    var total = parts.reduce(function (s, p) { return s + p.pts; }, 0) - pen;
    total = Math.max(0, Math.min(100, Math.round(total)));
    return { total: total, level: total >= 55 ? 'High' : total >= 30 ? 'Medium' : 'Low', parts: parts.map(function (p) { return { k: p.k, pts: Math.round(p.pts), max: p.max, why: p.why }; }), pen: pen, penWhy: pw.join(' and ') };
  }

  /* ---------- periods and what is certain ---------- */
  function span(r) { return r === 'week' ? 7 : r === 'month' ? 30 : 100000; }
  function inWin(d, r) { return d > model.ref - span(r); }
  function winDigests(r) { return model.digests.filter(function (d) { return inWin(d.dn, r); }); }
  function winInfo(r) {
    var ds = winDigests(r), bad = ds.filter(function (d) { return !statsOK(d); });
    var todo = bad.filter(function (d) { return !d.tried; }).sort(function (a, b) { return a.t < b.t ? 1 : -1; }).map(function (d) { return d.id; });
    return { total: ds.length, bad: bad.length, todo: todo, exact: bad.length === 0, from: ds.length ? ds[0].day : '', to: ds.length ? ds[ds.length - 1].day : '' };
  }
  function stockStats(sym, r) {
    var list = (model.byT[sym] || []).filter(function (a) { return inWin(a.dn, r); });
    var days = {}, order = [];
    list.forEach(function (a) {
      var x = days[a.day];
      if (!x) { x = days[a.day] = { day: a.day, up: 0, down: 0, list: [], top: a }; order.push(a.day); }
      if (a.p >= 0) x.up++; else x.down++;
      x.list.push(a);
      if (Math.abs(a.p) > Math.abs(x.top.p)) x.top = a;
    });
    var arr = order.map(function (k) { return days[k]; });
    var top5 = arr.slice().sort(function (a, b) { return Math.abs(b.top.p) - Math.abs(a.top.p); }).slice(0, 5);
    return {
      days: arr, alerts: list.length, top5: top5,
      green: arr.filter(function (x) { return x.up > 0; }).length,
      red: arr.filter(function (x) { return x.down > 0; }).length,
      both: arr.filter(function (x) { return x.up > 0 && x.down > 0; }).length
    };
  }
  function overviewStats(r) {
    var list = model.alerts.filter(function (a) { return inWin(a.dn, r); });
    var cause = {}, tk = {}, best = {};
    list.forEach(function (a) {
      a.c.forEach(function (c) { var x = cause[c] = cause[c] || { n: 0, u: 0, d: 0 }; x.n++; if (a.p >= 0) x.u++; else x.d++; });
      var t = tk[a.k] = tk[a.k] || { k: a.k, days: {}, up: {}, down: {}, big: 0 };
      t.days[a.day] = 1; if (a.p >= 0) t.up[a.day] = 1; else t.down[a.day] = 1;
      if (Math.abs(a.p) > t.big) t.big = Math.abs(a.p);
      var key = a.k + '|' + a.day; if (!best[key] || Math.abs(a.p) > Math.abs(best[key].p)) best[key] = a;
    });
    var stocks = Object.keys(tk).map(function (k) { var t = tk[k]; return { k: k, days: Object.keys(t.days).length, up: Object.keys(t.up).length, down: Object.keys(t.down).length, big: t.big }; })
      .sort(function (a, b) { return b.days - a.days || b.big - a.big; });
    var big = Object.keys(best).map(function (k) { return best[k]; }).sort(function (a, b) { return Math.abs(b.p) - Math.abs(a.p); }).slice(0, 10);
    return { n: list.length, cause: cause, stocks: stocks.slice(0, 10), nstocks: stocks.length, big: big };
  }

  /* ---------- pieces of the page ---------- */
  function backBtn(label) { return '<button type="button" class="btn back" data-act="back">← ' + esc(label) + '</button>'; }
  function rangeSeg(act, cur, opts) {
    return '<div class="seg" role="group" aria-label="Time period">' + opts.map(function (o) { return '<button type="button" data-act="' + act + '" data-v="' + o[0] + '" aria-pressed="' + (cur === o[0]) + '">' + o[1] + '</button>'; }).join('') + '</div>';
  }
  function causeChips(a) {
    var h = a.c.length ? a.c.map(function (c) { return '<span class="chip">' + esc(CAUSE[c].short) + '</span>'; }).join('') : '<span class="chip chip-dash">' + (a.cut ? 'cause cut off' : 'no cause') + '</span>';
    (a.tg || []).forEach(function (t) { if (TAGINFO[t]) h += '<span class="chip chip-tag">' + esc(TAGINFO[t].label) + '</span>'; });
    if (a.full) h += a.off === 1 ? '<span class="chip chip-ok">official source</span>' : (a.why ? '<span class="chip">not confirmed</span>' : '');
    (a.warn || []).forEach(function (w) { if (/Promet je tanek/.test(w)) h += '<span class="chip chip-warn">thin volume</span>'; });
    return h;
  }
  function whyLine(a) {
    if (a.why) return '<p class="why">' + esc(a.why) + '</p>';
    if (a.none) return '<p class="why faint">No news or filing found in the last 24 hours.</p>';
    return '';
  }
  function detailHTML(a) {
    var h = '<div class="detail">';
    h += '<div><h4>What happened</h4>';
    if (a.full) {
      if (a.why) h += '<p>' + esc(a.why) + '</p>';
      else if (a.none) h += '<p>The bot found no news and no filing in the last 24 hours.</p>';
      if (a.also && a.also.length) h += '<p style="margin-top:8px"><b>Also reported</b></p><ul>' + a.also.map(function (x) { return '<li>' + esc(x.t) + '</li>'; }).join('') + '</ul>';
      if (a.par) h += '<p>' + esc(trPar(a.par)) + '</p>';
    } else {
      h += '<div class="preview-note">Only the first lines of this mail are loaded: the bot named ' + (a.c.length ? esc(a.c.map(function (c) { return CAUSE[c].name.toLowerCase(); }).join(' and ')) : 'no clear cause') + '.' +
        (state.job || state.role === 'guest' ? '' : ' <button type="button" class="btn" style="margin-top:8px" data-act="readmail" data-v="' + esc(a.dg) + '">Load this mail in full</button>') + '</div>';
    }
    h += '</div>';
    var f = [];
    f.push(['When', SES[a.ses] + ', ' + esc(a.et) + ' ET (' + esc(localTime(a.t)) + ' your time)']);
    f.push(['Price', money(a.x) + (a.prev ? ', previous close ' + money(a.prev) : '')]);
    if (a.vol != null) f.push(['Volume', thousands(a.sh) + ' shares, ' + a.vol + '% of a usual day']);
    if (a.d5 != null) f.push(['5 days', (a.d5 >= 0 ? '+' : '−') + Math.abs(a.d5).toFixed(1) + '%']);
    if (a.ctx) f.push(['Context', esc(trCtx(a.ctx))]);
    if (a.mkt) f.push(['Market', esc(a.mkt)]);
    if (a.earn) f.push(['Earnings date', esc(trEarn(a.earn))]);
    if (a.oc) f.push(['Bot rating', esc(OC[a.oc] || a.oc) + ' (rule-based, no AI)']);
    (a.warn || []).forEach(function (w) { f.push(['Caution', esc(trWarn(w))]); });
    h += '<div><h4>Facts</h4><dl class="facts">' + f.map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>'; }).join('') + '</dl></div>';
    var w = a.w;
    h += '<div><h4>Weight ' + w.total + ': ' + w.level + ' (my own score)</h4><ul class="parts">' + w.parts.map(function (p) {
      return '<li><span class="pn">' + esc(p.k) + '</span><span class="pb"><i style="width:' + Math.round(p.pts / p.max * 100) + '%"></i></span><span class="pv">' + p.pts + '/' + p.max + '</span><span class="pw">' + esc(p.why) + '</span></li>';
    }).join('') + (w.pen ? '<li><span class="pn">Caution</span><span class="pb"></span><span class="pv">−' + w.pen + '</span><span class="pw">Lowered for ' + esc(w.penWhy) + '.</span></li>' : '') + '</ul><p class="note-line" style="margin-top:8px">The weight shows how much this move deserves a look. It is not a prediction.</p></div>';
    var cs = a.c.filter(function (c) { return CHECK[c]; }).slice(0, 2);
    if (!cs.length) cs = ['unknown'];
    h += '<div><h4>What to check</h4>';
    cs.forEach(function (c) { h += '<p><b>' + esc(CAUSE[c].name) + '</b></p><ul>' + CHECK[c].slice(0, 4).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>'; });
    var th = (a.tg || []).filter(function (t) { return TAGINFO[t]; });
    if (th.length) h += '<p style="margin-top:10px"><b>Found in the headlines</b></p><ul>' + th.map(function (t) { return '<li><b>' + esc(TAGINFO[t].label) + ':</b> ' + esc(TAGINFO[t].hint) + '</li>'; }).join('') + '</ul>';
    h += '</div>';
    if (a.src && a.src.length) {
      var nolink = false;
      h += '<div><h4>Sources</h4><ul class="srcs">' + a.src.map(function (s) {
        var t = (s.u && /^https:\/\//.test(s.u)) ? '<a href="' + esc(s.u) + '" target="_blank" rel="noopener noreferrer">' + esc(s.t) + '</a>' : (nolink = true, '<span>' + esc(s.t) + '</span>');
        return '<li>' + t + ' <span class="chip ' + (s.off ? 'chip-ok' : '') + '">' + (s.off ? 'official' : 'not confirmed') + '</span></li>';
      }).join('') + '</ul>' + (nolink ? '<p class="note-line">No links stored for this mail.</p>' : '') + '</div>';
    }
    h += '<div class="actions"><button type="button" class="btn" data-act="stock" data-v="' + esc(a.k) + '">Page for ' + esc(a.k) + '</button><button type="button" class="btn" data-act="mail" data-v="' + esc(a.dg) + '">Open this mail</button></div>';
    return h + '</div>';
  }
  function cardHTML(a, ctx, showDate) {
    var key = ctx + '|' + a.key, open = !!state.open[key], up = a.p >= 0;
    return '<article class="card ' + (up ? 'is-up' : 'is-down') + (open ? ' open' : '') + '">' +
      '<button type="button" class="card-main" data-act="expand" data-id="' + esc(key) + '" aria-expanded="' + open + '">' +
      '<span class="line1"><span class="tk">' + esc(a.k) + '</span><span class="mv ' + (up ? 'up' : 'down') + '">' + (up ? '▲ ' : '▼ ') + mv(a.p) + '</span><span class="grow"></span><span class="wt" aria-label="Weight ' + a.w.total + ' of 100"><i style="--w:' + a.w.total + '%"></i>' + a.w.total + '</span></span>' +
      '<span class="sub">' + (showDate ? esc(dayLabel(a.day)) + ' · ' : '') + money(a.x) + ' · ' + (a.co ? esc(a.co) + ' · ' : '') + SES[a.ses] + ' ' + esc(a.et) + ' ET</span>' +
      '<span class="chips">' + causeChips(a) + '</span>' + whyLine(a) + '</button>' + (open ? detailHTML(a) : '') + '</article>';
  }
  function exactPanel(info, what, kind) {
    if (!info.total) return '';
    if (info.exact) return '<p class="exact">✓ All ' + thousands(info.total) + ' mails in this period are complete, so these numbers are exact.</p>';
    var todo = info.todo.length, stuck = info.bad - todo;
    var h = '<div class="panel notice"><h2>Not exact yet</h2><p>' + thousands(info.total - info.bad) + ' of ' + thousands(info.total) + ' mails in this period are complete. ' + what + '</p>';
    if (todo && state.role === 'guest') h += '<p class="note">The missing mails can only be loaded by people who can open the bot\'s mailbox.</p>';
    else if (todo && !state.job) h += '<div class="actions" style="margin-top:10px"><button type="button" class="btn btn-main" data-act="readmissing" data-v="' + kind + '">Read the ' + thousands(todo) + ' missing mails</button></div><p class="note">This can take a few minutes. You can stop at any time.</p>';
    if (stuck > 0) h += '<p class="note">' + plural(stuck, 'mail') + ' could not be read in full and stay incomplete.</p>';
    return h + '</div>';
  }

  /* ---------- page 1: the list of mails ---------- */
  function mailRow(d) {
    var al = (model.byD[d.id] || []).slice().sort(function (a, b) { return Math.abs(b.p) - Math.abs(a.p); }).slice(0, 3);
    var chips = al.map(function (a) { return '<span class="mchip ' + (a.p >= 0 ? 'up' : 'down') + '">' + (a.p >= 0 ? '▲' : '▼') + ' ' + esc(a.k) + ' ' + mv(a.p) + '</span>'; }).join('');
    var sn = isSeen(d.id);
    return '<button type="button" class="mail ' + (sn ? 'seen' : 'new') + '" data-act="mail" data-v="' + esc(d.id) + '">' +
      '<span class="m1"><i class="dot" aria-hidden="true"></i><span class="sr">' + (sn ? 'Viewed. ' : 'Not viewed. ') + '</span><span class="tm">' + esc(localTime(d.t)) + '</span><span class="ss">' + SES[d.ses] + (d.par ? '<span class="badge">fast move</span>' : '') + '</span><span class="cnt">' + plural(d.n, 'alert') + '</span></span>' +
      '<span class="m2"><span class="up">▲ ' + d.u + ' up</span><span class="down">▼ ' + d.d + ' down</span><span class="et">' + esc(d.et) + ' ET</span></span>' +
      (chips ? '<span class="m3"><span class="lbl">Biggest</span><span class="mchips">' + chips + '</span></span>' : '') + '</button>';
  }
  function viewMails() {
    var all = model.digests.slice().reverse(), nu = 0;
    all.forEach(function (d) { if (!isSeen(d.id)) nu++; });
    var ds = state.unseenOnly ? all.filter(function (d) { return !isSeen(d.id); }) : all, byDay = {}, order = [];
    ds.forEach(function (d) { if (!byDay[d.day]) { byDay[d.day] = []; order.push(d.day); } byDay[d.day].push(d); });
    var h = '<div class="findbox"><label class="sr" for="findInput">Stock symbol</label><input id="findInput" type="search" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Open a stock, for example PL"><button type="button" class="btn" data-act="find">Open</button></div>';
    h += '<div class="seg" role="group" aria-label="Which mails to show"><button type="button" data-act="filter" data-v="all" aria-pressed="' + (state.unseenOnly ? 'false' : 'true') + '">All mails</button><button type="button" data-act="filter" data-v="new" aria-pressed="' + (state.unseenOnly ? 'true' : 'false') + '">Not viewed' + (nu ? '<span class="tabcount">' + thousands(nu) + '</span>' : '') + '</button></div>';
    h += '<button type="button" class="autorow" role="switch" aria-checked="' + (state.auto ? 'true' : 'false') + '" data-act="auto"><span class="sw"><i></i></span><span>Mark as viewed when I scroll past</span></button>';
    h += '<div class="seenrow"><span class="lg"><span><i class="dot new" aria-hidden="true"></i>Not viewed</span><span><i class="dot seen" aria-hidden="true"></i>Viewed</span></span>' + (nu ? '<button type="button" class="linkbtn" data-act="markall">Mark all as viewed</button>' : '') + '</div>';
    h += '<p class="note-line">One row per mail the bot sent, newest first. The counts come from each mail\'s subject, so they are exact. A stock can come up in several mails on the same day. Times are in your time, days follow New York time. A mail counts as viewed when you open it or, with the switch above, when you scroll past it. Mails from before ' + esc(dayLabel(SEEN_BASE)) + ' were set to viewed from the start. Your marks are yours only: <span id="seenMode">' + modeText() + '</span>.</p>';
    if (!order.length) h += '<div class="empty">' + (state.unseenOnly ? 'Every mail is viewed. Tap "All mails" to see them again.' : 'No mails are loaded.') + '</div>';
    order.slice(0, state.days).forEach(function (day) {
      var list = byDay[day], n = 0, u = 0, dd = 0, nv = 0;
      list.forEach(function (d) { n += d.n; u += d.u; dd += d.d; if (!isSeen(d.id)) nv++; });
      var tail = state.unseenOnly ? '' : nv ? ' · <b class="nv">' + nv + ' not viewed</b>' : ' · all viewed';
      h += '<section class="day" id="d-' + day + '"><div class="dh"><h3>' + esc(dayLabel(day)) + '</h3>' + (nv ? '<button type="button" class="linkbtn" data-act="markday" data-v="' + esc(day) + '">Mark day as viewed</button>' : '') + '</div><p class="dsub">' + plural(list.length, 'mail') + (state.unseenOnly ? ' not viewed' : '') + ' · ' + thousands(n) + ' alerts · <span class="up">▲ ' + thousands(u) + '</span> <span class="down">▼ ' + thousands(dd) + '</span>' + tail + '</p>' + list.map(mailRow).join('') + '</section>';
    });
    if (order.length > state.days) h += '<button type="button" class="btn more" data-act="moredays">Show older days (' + (order.length - state.days) + ' more)</button>';
    return h;
  }
  function viewMail() {
    var d = model.byId[state.mailId];
    if (!d) return backBtn('Back to mails') + '<div class="empty">This mail is not loaded.</div>';
    var al = model.byD[d.id] || [];
    var h = backBtn('Back to mails');
    h += '<div class="mh"><h2 class="mt">' + SES[d.ses] + ', ' + esc(localTime(d.t)) + '</h2><p class="sub">' + esc(dayLabel(d.day)) + ', ' + esc(d.et) + ' ET · ' + plural(d.n, 'alert') + ': <span class="up">▲ ' + d.u + ' up</span>, <span class="down">▼ ' + d.d + ' down</span></p></div>';
    h += '<div class="actions seenact"><button type="button" class="btn" data-act="toggleseen" data-v="' + esc(d.id) + '">' + (isSeen(d.id) ? 'Mark as not viewed' : 'Mark as viewed') + '</button></div>';
    if (d.par) h += '<p class="note-line">Fast-move mail: the bot saw a very quick jump or drop.</p>';
    if (d.skip && d.skip.length) h += '<p class="note-line">Not sent because of the daily mail limit: ' + esc(d.skip.join(', ')) + '.</p>';
    if (d.rej && d.rej.length) h += '<p class="note-line">Left out because of thin trading: ' + esc(d.rej.join(', ')) + '.</p>';
    if (!detailOK(d) || d.k < d.n) {
      var msg = d.k < d.n ? 'Showing ' + d.k + ' of ' + d.n + ' alerts.' : 'Details of this mail are not loaded yet.';
      h += '<div class="panel notice"><p><b>' + msg + '</b></p>';
      if (d.tried && d.full) h += '<p class="note">This mail was read, but part of it could not be understood.</p>';
      else if (state.job) h += '<p class="note">Reading is running…</p>';
      else if (state.role === 'guest') h += '<p class="note">The rest of this mail can only be loaded by people who can open the bot\'s mailbox.</p>';
      else h += '<div class="actions" style="margin-top:8px"><button type="button" class="btn btn-main" data-act="readmail" data-v="' + esc(d.id) + '">Read this mail in full</button></div>';
      h += '</div>';
    }
    h += '<p class="note-line">Weight is my own score of how big and how well explained a move is. It is not a prediction.</p>';
    h += '<div class="cards">' + al.map(function (a) { return cardHTML(a, 'm', false); }).join('') + '</div>';
    return h;
  }

  /* ---------- page 2: the overview ---------- */
  function dayStr(n) { return new Date(n * 86400000).toISOString().slice(0, 10); }
  function dayChart(r) {
    var days = {};
    winDigests(r).forEach(function (d) { var x = days[d.day] = days[d.day] || { u: 0, d: 0, m: 0 }; x.u += d.u || 0; x.d += d.d || 0; x.m++; });
    var ks = Object.keys(days).sort();
    if (!ks.length) return '<div class="panel"><h2>Alerts per day</h2><p class="note">No days in this period.</p></div>';
    var hi = dn(ks[ks.length - 1]), lo = Math.max(dn(ks[0]), hi - 41), dk = [];
    for (var q = lo; q <= hi; q++) dk.push(dayStr(q));
    var W = 360, H = 138, base0 = 62, amp = 46, n = dk.length, slot = (W - 8) / n, bw = Math.min(20, slot * 0.62), step = n <= 14 ? 1 : n <= 28 ? 2 : 3;
    var none = { u: 0, d: 0, m: 0 }, mx = 1, maxU = null, maxD = null, gaps = 0;
    dk.forEach(function (k) {
      var d = days[k] || none; mx = Math.max(mx, d.u, d.d);
      if (d.u && (!maxU || d.u > days[maxU].u)) maxU = k;
      if (d.d && (!maxD || d.d > days[maxD].d)) maxD = k;
    });
    var svg = '<svg class="daychart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Alerts per day, up above the line and down below it">';
    dk.forEach(function (k, i) {
      var wd = new Date(dn(k) * 86400000).getUTCDay();
      if (wd === 0 || wd === 6) svg += '<rect x="' + (4 + i * slot) + '" y="2" width="' + slot + '" height="' + (H - 32) + '" fill="var(--surface-2)" opacity=".7"/>';
    });
    svg += '<line x1="4" x2="' + (W - 4) + '" y1="' + base0 + '" y2="' + base0 + '" stroke="var(--line)" stroke-width="1"/>';
    dk.forEach(function (k, i) {
      var cx = 4 + (i + 0.5) * slot, d = days[k] || none, wd = new Date(dn(k) * 86400000).getUTCDay(), p = k.split('-');
      if (days[k]) {
        var hu = d.u / mx * amp, hd = d.d / mx * amp;
        svg += '<g class="dc" data-act="day" data-v="' + k + '"><title>' + esc(dayLabel(k)) + ': ' + d.u + ' up, ' + d.d + ' down, ' + plural(d.m, 'mail') + '</title>';
        svg += '<rect class="hit" x="' + (cx - slot / 2) + '" y="0" width="' + slot + '" height="' + H + '"/>';
        if (d.u) svg += '<rect x="' + (cx - bw / 2) + '" y="' + (base0 - hu - 1) + '" width="' + bw + '" height="' + hu + '" rx="2" fill="var(--up)"/>';
        if (d.d) svg += '<rect x="' + (cx - bw / 2) + '" y="' + (base0 + 1) + '" width="' + bw + '" height="' + hd + '" rx="2" fill="var(--down)"/>';
        if (k === maxU) svg += '<text x="' + cx + '" y="' + Math.max(10, base0 - hu - 5) + '" text-anchor="middle">' + d.u + '</text>';
        if (k === maxD) svg += '<text x="' + cx + '" y="' + Math.min(H - 30, base0 + hd + 12) + '" text-anchor="middle">' + d.d + '</text>';
        svg += '</g>';
      } else if (wd !== 0 && wd !== 6) {
        gaps++;
        svg += '<circle cx="' + cx + '" cy="' + base0 + '" r="2.2" fill="var(--surface)" stroke="var(--ink-3)" stroke-width="1"><title>' + esc(dayLabel(k)) + ': no mails</title></circle>';
      }
      if (i % step === 0) svg += '<text x="' + cx + '" y="' + (H - 18) + '" text-anchor="middle">' + (+p[2]) + '</text>';
      if (i === 0 || monthOf(dk[i - 1]) !== monthOf(k)) svg += '<text x="' + cx + '" y="' + (H - 5) + '" text-anchor="middle">' + monthOf(k) + '</text>';
    });
    svg += '</svg>';
    return '<div class="panel"><h2>Alerts per day</h2>' + svg + '<div class="legend"><span><i style="background:var(--up)"></i>Up</span><span><i style="background:var(--down)"></i>Down</span></div><p class="note">Counted from the mail subjects, so exact. Tap a day to see its mails. Shaded days are weekends' + (gaps ? '. A small circle marks a weekday with no mails, for example when the bot was not running' : '') + '.</p></div>';
  }
  function overviewSections(r) {
    var s = overviewStats(r), h = '';
    var keys = Object.keys(s.cause).sort(function (a, b) { return s.cause[b].n - s.cause[a].n; });
    var max = keys.length ? s.cause[keys[0]].n : 1;
    h += '<div class="panel"><h2>What moved them</h2><ul class="bars">' + keys.map(function (c) {
      var x = s.cause[c];
      return '<li><div class="bar-row"><span class="name">' + esc(CAUSE[c].name) + '</span><span class="cnt">' + x.n + '<small>' + x.u + ' up, ' + x.d + ' down</small></span><span class="track"><span class="fill" style="width:' + Math.max(3, Math.round(x.n / max * 100)) + '%"></span></span></div></li>';
    }).join('') + '</ul><p class="note">Counted per alert. An alert can have more than one cause.</p></div>';
    h += '<div class="panel"><h2>Stocks that came up most often</h2><ul class="list">' + s.stocks.map(function (t) {
      return '<li><button type="button" class="srow" data-act="stock" data-v="' + esc(t.k) + '"><span class="tk">' + esc(t.k) + '</span><span class="sd">' + plural(t.days, 'day') + ' with an alert</span><span class="sg"><span class="up">▲ ' + t.up + '</span><span class="down">▼ ' + t.down + '</span></span></button></li>';
    }).join('') + '</ul><p class="note">Out of ' + thousands(s.nstocks) + ' stocks. ▲ counts days with an up alert, ▼ days with a down alert. Tap a stock for its page.</p></div>';
    h += '<div class="tv-sec"><h3>Biggest moves</h3><div class="cards">' + s.big.map(function (a) { return cardHTML(a, 'ov', true); }).join('') + '</div><p class="note-line">The largest single move per stock and day. The weight is my own score, not a prediction.</p></div>';
    return h;
  }
  function viewOverview() {
    var r = state.range, info = winInfo(r), ds = winDigests(r);
    var h = rangeSeg('range', r, [['week', '7 days'], ['month', '30 days'], ['all', 'All']]);
    if (!ds.length) return h + '<div class="empty">No mails in this period.</div>';
    var n = 0, u = 0, dd = 0; ds.forEach(function (d) { n += d.n; u += d.u; dd += d.d; });
    h += '<p class="sum-line"><b>' + thousands(ds.length) + ' mails</b> from ' + esc(dayLabel(info.from)) + ' to ' + esc(dayLabel(info.to)) + ', with <b>' + thousands(n) + ' alerts</b>: <span class="up"><b>' + thousands(u) + '</b> up</span> and <span class="down"><b>' + thousands(dd) + '</b> down</span>.</p>';
    h += dayChart(r);
    h += exactPanel(info, 'The other mails are only loaded as first lines. Counts of causes and stocks would be wrong from that, so they stay hidden until every mail is complete.', 'overview');
    if (info.exact) h += overviewSections(r);
    else h += '<div class="panel locked"><h2>Hidden until exact</h2><p class="note" style="margin:0">What moved them, the stocks that came up most often and the biggest moves.</p></div>';
    return h;
  }

  /* ---------- the page of one stock ---------- */
  function moodText(sym) {
    var m = state.mood[sym]; if (!m) return '';
    if (m.loading) return 'Asking Stocktwits…';
    if (m.err) return esc(m.err);
    var lab = String(m.label || '').toLowerCase().replace(/_/g, ' '); lab = lab.charAt(0).toUpperCase() + lab.slice(1);
    return '<b>' + esc(m.score) + ' of 100: ' + esc(lab) + '.</b> ' + (m.bull != null ? Math.round(m.bull) + '% of tagged messages are bullish, ' + Math.round(m.bear) + '% bearish.' : '');
  }
  function viewStock() {
    var sym = state.ticker, r = state.srange, all = model.byT[sym] || [];
    var h = backBtn('Back');
    var co = ''; all.forEach(function (a) { if (a.co && !co) co = a.co; });
    h += '<div class="tv-head"><span class="tk">' + esc(sym) + '</span>' + (co ? '<span class="co">' + esc(co) + '</span>' : '') + '</div>';
    h += rangeSeg('srange', r, [['week', '7 days'], ['month', '30 days'], ['all', 'All']]);
    var info = winInfo(r), st = stockStats(sym, r), plus = info.exact ? '' : '+';
    if (info.total) h += '<p class="note-line">Period: ' + esc(dayLabel(info.from)) + ' to ' + esc(dayLabel(info.to)) + '.</p>';
    if (!st.alerts) {
      h += '<div class="empty">' + (info.exact ? 'No alerts for ' + esc(sym) + ' in this period.' : 'No alerts for ' + esc(sym) + ' loaded for this period yet.') + '</div>';
    } else {
      h += '<div class="tiles"><div class="tile up"><b>' + st.green + plus + '</b><small>' + (info.exact ? 'green days' : 'green days, at least') + '<br>with an up alert</small></div><div class="tile down"><b>' + st.red + plus + '</b><small>' + (info.exact ? 'red days' : 'red days, at least') + '<br>with a down alert</small></div></div>';
      h += '<p class="note-line">' + (st.both ? plural(st.both, 'day') + ' had both an up and a down alert and count in both tiles. ' : '') + 'Days without an alert are not counted, because the app does not know how the stock moved on those days. Only alerts the bot mailed are counted.</p>';
    }
    h += exactPanel(info, 'Counts say "at least" until all are complete.', 'stock');
    if (st.alerts) {
      h += '<div class="tv-sec"><h3>' + (info.exact ? 'The 5 biggest events' : 'The 5 biggest events loaded so far') + '</h3><div class="cards">' + st.top5.map(function (x) { return cardHTML(x.top, 's5', true); }).join('') + '</div>' + (info.exact ? '<p class="note-line">One event per day: the biggest move of that day.</p>' : '<p class="note-line">Bigger events may be missing until all mails are complete.</p>') + '</div>';
      var shown = st.days.slice(0, state.sdays);
      h += '<div class="tv-sec"><h3>All days with an alert</h3>' + shown.map(function (x) {
        return '<section class="day"><h3>' + esc(dayLabel(x.day)) + '<small>' + (x.up ? '<span class="up">▲ ' + x.up + '</span> ' : '') + (x.down ? '<span class="down">▼ ' + x.down + '</span>' : '') + '</small></h3><div class="cards">' + x.list.map(function (a) { return cardHTML(a, 'st', false); }).join('') + '</div></section>';
      }).join('') + (st.days.length > state.sdays ? '<button type="button" class="btn more" data-act="moresdays">Show older days (' + (st.days.length - state.sdays) + ' more)</button>' : '') + '</div>';
    }
    var last = st.days.length ? st.days[0].top : all[0];
    if (last) {
      var cs = last.c.filter(function (c) { return CHECK[c]; }).slice(0, 2); if (!cs.length) cs = ['unknown'];
      h += '<div class="tv-sec"><h3>What to check for the latest alert</h3><div class="panel" style="margin-top:12px">' + cs.map(function (c) { return '<p style="margin:0 0 6px"><b>' + esc(CAUSE[c].name) + '</b></p><ul style="margin:0 0 12px;padding-left:18px;display:flex;flex-direction:column;gap:6px;font-size:14px">' + CHECK[c].slice(0, 4).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>'; }).join('') + '</div></div>';
    }
    return h;
  }

  /* ---------- drawing ---------- */
  function renderStatus() {
    var ds = model.digests, h = '';
    if (ds.length) {
      var last = ds[ds.length - 1];
      h = '<b>' + thousands(ds.length) + ' mails</b>, ' + esc(dayLabel(ds[0].day)) + ' to ' + esc(dayLabel(last.day)) + '. Last mail ' + esc(dayLabel(last.day)) + ', ' + esc(last.et) + ' ET (' + esc(localTime(last.t)) + ' your time).';
    }
    if (state.msg) h += ' <span class="' + (state.msgBad ? 'warn' : state.msgQuiet ? 'quiet' : 'okmsg') + '">' + esc(state.msg) + '</span>';
    if (state.noStore) h += ' <span class="warn">This view cannot keep what it read, so it will need reading again next time.</span>';
    $('#status').innerHTML = h;
    $('#readBtn').textContent = state.checking ? 'Checking…' : 'Refresh';
  }
  function renderJob() {
    var el = $('#job'), j = state.job;
    if (!j) { el.innerHTML = ''; return; }
    var pct = j.total ? Math.round(j.done / j.total * 100) : 0;
    el.innerHTML = '<div class="jobbar" role="status"><div class="jt"><b>' + esc(j.label) + '</b><span>' + (j.total ? j.done + ' of ' + j.total : '') + '</span></div><div class="pbar"><i style="width:' + pct + '%"></i></div><button type="button" class="btn" data-act="read">' + (j.stop ? 'Stopping…' : 'Stop') + '</button></div>';
  }
  function syncTabs() {
    var n = model.digests.length ? unseenCount() : 0;
    try { document.title = (n ? '(' + n + ') ' : '') + 'Mover alerts'; } catch (e) { /* ignore */ }
    document.querySelectorAll('#tabSeg button').forEach(function (b) {
      var v = b.getAttribute('data-v');
      b.setAttribute('aria-pressed', v === state.tab ? 'true' : 'false');
      if (v === 'mails') {
        var html = 'Mails' + (n ? '<span class="tabcount">' + thousands(n) + '</span>' : '');
        if (b.getAttribute('data-n') !== String(n)) { b.innerHTML = html; b.setAttribute('data-n', String(n)); }
        b.setAttribute('aria-label', n ? 'Mails, ' + n + ' not viewed' : 'Mails');
      }
    });
  }
  function softRender() {   // redraw the list or the open mail after a mark changed, without losing the scroll place
    syncTabs();
    if (state.view !== 'mails' && state.view !== 'mail') return;
    var inp = $('#findInput');
    if (inp && document.activeElement === inp) return;
    keepScroll(renderView);
  }
  function renderView() {
    if (!seed) return;
    flushNow();   // anything scrolled past but not yet marked is marked before the list is drawn again
    var h = state.view === 'mail' ? viewMail() : state.view === 'stock' ? viewStock() : state.view === 'overview' ? viewOverview() : viewMails();
    $('#view').innerHTML = h;
    if (state.view === 'mails') armScrollMark(); else cancelScrollMarks();
  }
  function renderAll() { renderStatus(); renderJob(); syncTabs(); renderView(); }
  function keepScroll(fn) { var y = window.scrollY; fn(); try { window.scrollTo(0, y); } catch (e) { /* ignore */ } }
  function go(view, p) {
    state.stack.push({ view: state.view, mailId: state.mailId, ticker: state.ticker, y: window.scrollY });
    state.view = view; if (p && p.mailId) state.mailId = p.mailId; if (p && p.ticker) state.ticker = p.ticker;
    renderAll(); try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
  }
  function back() {
    var s = state.stack.pop();
    if (s) { state.view = s.view; state.mailId = s.mailId; state.ticker = s.ticker; } else state.view = state.tab;
    renderAll(); try { window.scrollTo(0, s ? s.y || 0 : 0); } catch (e) { /* ignore */ }
  }
  function openDay(day) {
    var days = []; model.digests.forEach(function (d) { if (days.indexOf(d.day) < 0) days.push(d.day); });
    days.sort().reverse();
    var idx = days.indexOf(day); if (idx >= state.days) state.days = idx + 1;
    if (state.unseenOnly) { state.unseenOnly = false; saveSeen(); }
    state.tab = 'mails'; state.view = 'mails'; state.stack = [];
    renderAll();
    var el = document.getElementById('d-' + day); if (el) { try { el.scrollIntoView(); } catch (e) { /* ignore */ } }
  }
  function openFind() {
    var inp = $('#findInput'); if (!inp) return;
    var sym = inp.value.trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
    if (!sym) return;
    if (model.byT[sym]) go('stock', { ticker: sym }); else setMsg('No alerts loaded for ' + sym + '.', false);
  }
  function setMsg(s, bad, quiet) { state.msg = s || ''; state.msgBad = !!bad; state.msgQuiet = !!quiet; renderStatus(); }

  /* ---------- the live feed ----------
     After every run the bot publishes its newest alert mails as one locked file (feed.json). While this page is open it reads
     that file by itself every minute, opens it with the same data key as the saved list, and reads each mail with the same
     parser as before. No Claude and no mailbox are needed. */
  var FEED_URL = 'feed.json', lastCheckAt = 0, feedTimer = 0, lastCheckOk = false;
  function refreshView() {   // redraw after the data changed: keep the scroll place, never while someone types in the search box
    var inp = $('#findInput');
    if (inp && document.activeElement === inp) return;
    keepScroll(renderView);
  }
  async function inflate(bytes) {
    if (typeof DecompressionStream !== 'function' || typeof Response !== 'function' || typeof Blob !== 'function') throw coded('no_inflate');
    var s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  var lastTag = '';
  function tagOf(r) { var t = r.headers.get('etag') || ((r.headers.get('last-modified') || '') + '|' + (r.headers.get('content-length') || '')); return t === '|' ? '' : t; }
  async function feedChanged() {   // a cheap look at the file first: the full download only when it changed
    try {
      var r = await fetch(FEED_URL + '?t=' + Date.now(), { method: 'HEAD', cache: 'no-store' });
      if (!r.ok) return true;
      var tag = tagOf(r);
      return !tag || tag !== lastTag;
    } catch (e) { return true; }
  }
  async function readFeed() {
    var r = await fetch(FEED_URL + '?t=' + Date.now(), { cache: 'no-store' });
    if (r.status === 404) { lastTag = ''; return null; }
    if (!r.ok) throw coded('http_' + r.status);
    var tag = tagOf(r);
    var f = await r.json();
    if (!f || f.v !== 1 || !f.iv || !f.ct || !dekKey) throw coded('format');
    var plain;
    try { plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(f.iv) }, dekKey, b64d(f.ct))); }
    catch (e) { throw coded('decrypt'); }
    if (f.z) plain = await inflate(plain);
    var o = JSON.parse(new TextDecoder().decode(plain));
    if (!o || !Array.isArray(o.items)) throw coded('format');
    lastTag = tag;   // only a feed that was read in full counts as seen
    return o.items;
  }
  function addItem(it) {   // returns 0 = skipped, 1 = stored (an upgrade of a saved one), 2 = stored and truly new
    var id = it && it.id;
    if (!okId(id) || cacheFull[id]) return 0;
    var subj = String(it.subject || ''), body = String(it.body || '');
    if (!body || !P.isMoverSubject(subj)) return 0;
    var d = P.parseDigest(body, subj, false);
    tried[id] = 1;
    if (!d || !d.alerts || !d.alerts.length) return 0;
    var par = (d.par || /^\s*PARABOLA\b/.test(subj)) ? 1 : 0;
    var isNew = !model.byId[id];
    cacheFull[id] = { meta: { id: id, t: d.t, day: d.day, ses: d.ses, et: d.et, n: d.n, u: d.u, d: d.d, par: par, full: 1, trunc: it.trunc ? 1 : 0, rej: d.rej && d.rej.length ? d.rej : undefined, skip: d.skip && d.skip.length ? d.skip : undefined }, alerts: d.alerts };
    return isNew ? 2 : 1;
  }
  function prune() {   // keep about two months on the phone
    var cut = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
    Object.keys(cacheFull).forEach(function (id) { var c = cacheFull[id]; if (c && c.meta && typeof c.meta.day === 'string' && c.meta.day < cut) { delete cacheFull[id]; delete tried[id]; } });
  }
  function feedErr(e) {
    var c = e && e.code;
    if (c === 'no_inflate') return 'This browser is too old to read the live feed. Use a current Safari or Chrome.';
    if (c === 'decrypt') return 'The live feed could not be opened. Close the page and open it again. If that does not help, the key has changed: tap "Lock this device" below and enter the code again.';
    if (c && /^http_/.test(c)) return 'The live feed did not load (' + c.slice(5) + '). Trying again in a minute.';
    if (e && e.name === 'TypeError') return 'No connection. Showing what was saved.';
    return 'The live feed could not be read. Trying again in a minute.';
  }
  async function refresh(auto) {
    if (state.locked || !seed || state.checking) return;
    if (auto && document.visibilityState === 'hidden') return;
    state.checking = true; lastCheckAt = Date.now();
    renderStatus();
    var stored = 0, fresh = 0, msg = '', bad = false;
    try {
      if (auto && lastCheckOk && !(await feedChanged())) { msg = 'No new mails. Checked at ' + localTime(Date.now()) + '.'; }
      else {
        var items = await readFeed();
        if (!items) msg = 'The live feed has not started yet.';
        else {
          items.forEach(function (it) { try { var k = addItem(it); if (k) stored++; if (k === 2) fresh++; } catch (e) { /* one unreadable mail must not stop the rest */ } });
          if (stored) { prune(); saveCache(); build(); }
          msg = (fresh ? 'Found ' + plural(fresh, 'new mail') + '. ' : 'No new mails. ') + 'Checked at ' + localTime(Date.now()) + '.';
        }
      }
      lastCheckOk = true;
    } catch (e2) {
      bad = true; msg = feedErr(e2); lastTag = ''; lastCheckOk = false;
    }
    state.checking = false;
    renderStatus(); syncTabs();
    if (stored) refreshView();
    setMsg(msg, bad && !auto, auto);
  }
  function startTimer() { if (!feedTimer) feedTimer = setInterval(function () { refresh(true); }, 60000); }

  /* ---------- taps ---------- */
  document.addEventListener('click', function (e) {
    if (e.target && e.target.id === 'sheet') { closeShare(); return; }
    var el = e.target.closest ? e.target.closest('[data-act]') : null; if (!el) return;
    var act = el.getAttribute('data-act'), v = el.getAttribute('data-v');
    if (arm.key && act !== 'markall' && act !== 'markday') disarm();
    if (act === 'tab') { state.tab = v; state.view = v; state.stack = []; renderAll(); try { window.scrollTo(0, 0); } catch (x) { /* ignore */ } }
    else if (act === 'mail') { setSeen([v], true); go('mail', { mailId: v }); }
    else if (act === 'toggleseen') { setSeen([v], !isSeen(v)); softRender(); }
    else if (act === 'filter') { state.unseenOnly = v === 'new'; state.days = 6; saveSeen(); softRender(); }
    else if (act === 'markall') { if (confirmTap(el, 'all')) { setSeen(model.digests.map(function (d) { return d.id; }), true); softRender(); } }
    else if (act === 'markday') { if (confirmTap(el, 'day:' + v)) { setSeen(model.digests.filter(function (d) { return d.day === v; }).map(function (d) { return d.id; }), true); softRender(); } }
    else if (act === 'auto') { flushNow(); state.auto = !state.auto; saveSeen(); el.setAttribute('aria-checked', state.auto ? 'true' : 'false'); if (state.auto) armScrollMark(); else cancelScrollMarks(); }
    else if (act === 'undomarks') { var back1 = scrollMark.undo.slice(); hideUndo(); if (setSeen(back1, false)) softRender(); }
    else if (act === 'stock') go('stock', { ticker: v });
    else if (act === 'back') back();
    else if (act === 'range') { state.range = v; keepScroll(renderView); }
    else if (act === 'srange') { state.srange = v; state.sdays = 8; keepScroll(renderView); }
    else if (act === 'expand') { var id = el.getAttribute('data-id'); state.open[id] = !state.open[id]; keepScroll(renderView); }
    else if (act === 'moredays') { state.days += 6; keepScroll(renderView); }
    else if (act === 'moresdays') { state.sdays += 8; keepScroll(renderView); }
    else if (act === 'read') refresh(false);
    else if (act === 'day') openDay(v);
    else if (act === 'find') openFind();
    else if (act === 'share') openShare();
    else if (act === 'closeshare') closeShare();
    else if (act === 'copylink') copyText(APP_LINK, el);
    else if (act === 'sendlink') sendLink();
    else if (act === 'lockdevice') lockDevice();
  });
  document.addEventListener('submit', function (e) {
    if (e.target && e.target.id === 'lockForm') { e.preventDefault(); var i = $('#codeIn'); tryCode(i ? i.value : ''); }
  });
  document.addEventListener('visibilitychange', function () {   // coming back to the page after five minutes: look for new mails again
    if (document.visibilityState === 'visible' && Date.now() - lastCheckAt > 20 * 1000) refresh(true);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target && e.target.id === 'findInput') { e.preventDefault(); openFind(); }
    else if (e.key === 'Escape' && sheetOpen()) closeShare();
    else if (e.key === 'Tab' && sheetOpen()) trapTab(e);
    else if (e.key === 'Escape' && (state.view === 'stock' || state.view === 'mail')) back();
  });

  /* ---------- the lock ----------
     The built-in data is stored locked (locked.json). A random data key opens it; that key is itself locked with a key made
     from the access code. After a right code the data key is kept on this device, so the code is asked once per device.
     Wrong codes fail, because every locked part carries a check value (AES-GCM). */
  function b64d(t) { var b = atob(t), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
  function b64e(a) { var t = ''; for (var i = 0; i < a.length; i++) t += String.fromCharCode(a[i]); return btoa(t); }
  function normCode(t) {
    var s = String(t || '').toLowerCase();
    try { s = s.normalize('NFKD'); } catch (e) {}
    s = s.replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/ł/g, 'l').replace(/ø/g, 'o').replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/œ/g, 'oe');
    return s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }
  function cryptoOK() { return !!(window.crypto && window.crypto.subtle && window.TextEncoder && window.TextDecoder && window.atob); }
  async function openWithKey(raw) {
    var key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    dekKey = key;
    var plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(pack.d.iv) }, key, b64d(pack.d.ct));
    var o = JSON.parse(new TextDecoder().decode(plain));
    if (!o || !o.seed || !Array.isArray(o.seed.digests) || !Array.isArray(o.seed.alerts)) throw coded('bad_data');
    seed = o.seed;
  }
  async function openWithCode(code) {
    var km = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
    var it = Math.max(1000, Math.min(Number(pack.it) || 0, 2000000));
    var kek = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: b64d(pack.salt), iterations: it }, km, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    var raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(pack.w.iv) }, kek, b64d(pack.w.ct)));
    await openWithKey(raw);
    return raw;
  }
  function showLock(msg) {
    state.locked = true; document.body.classList.add('locked');
    $('#view').innerHTML = '<form class="lock" id="lockForm" autocomplete="off"><h2>This app is locked</h2><p>Type the access code you were given.</p>' +
      '<label class="sr" for="codeIn">Access code</label><input id="codeIn" type="text" inputmode="numeric" autocapitalize="none" autocorrect="off" autocomplete="off" spellcheck="false" placeholder="Access code">' +
      '<button class="btn btn-main" type="submit" id="codeBtn">Open</button><p class="lockmsg" id="lockMsg" role="alert">' + esc(msg || '') + '</p></form>';
  }
  async function tryCode(input) {
    var code = normCode(input), btn = $('#codeBtn'), msg = $('#lockMsg');
    if (!btn || !msg) return;
    if (code.length < 6) { msg.textContent = 'That code is too short.'; return; }
    btn.disabled = true; btn.textContent = 'Opening…'; msg.textContent = '';
    try {
      var raw = await openWithCode(code);
      try { localStorage.setItem(DEK_KEY, b64e(raw)); } catch (e) { /* the code is then asked again next time */ }
      badCodes = 0; afterUnlock();
    } catch (e) {
      badCodes++; await sleep(Math.min(badCodes, 5) * 600);
      var m2 = $('#lockMsg'), b2 = $('#codeBtn'); if (!m2 || !b2) return;
      m2.textContent = e && e.code === 'bad_data' ? 'The saved data could not be read. Reload the page.' : 'That code does not work. Check it and try again.';
      b2.disabled = false; b2.textContent = 'Open';
    }
  }
  function lockDevice() {
    try { localStorage.removeItem(DEK_KEY); } catch (e) { /* ignore */ }
    try { location.reload(); } catch (e2) { showLock(''); }
  }

  /* ---------- everyone who has the code sees the same page ---------- */
  function detectRole() { state.role = 'guest'; applyRole(); }   // 'guest' keeps the buttons that need Claude's mailbox hidden
  function applyRole() {
    var sb = $('#shareBtn'), rb = $('#readBtn');
    if (sb) sb.hidden = false;
    if (rb) rb.hidden = false;
  }

  /* ---------- the Share panel ---------- */
  function qrSvg(text) {
    if (typeof window.qrcode !== 'function') return '';
    try {
      var q = window.qrcode(0, 'M'); q.addData(text); q.make();
      var n = q.getModuleCount(), m = 4, sz = n + 2 * m, d = '';
      for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + (c + m) + ' ' + (r + m) + 'h1v1h-1z';
      return '<svg viewBox="0 0 ' + sz + ' ' + sz + '" role="img" aria-label="QR code with the link to this app" shape-rendering="crispEdges"><rect width="' + sz + '" height="' + sz + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
    } catch (e) { return ''; }
  }
  function sheetOpen() { var el = $('#sheet'); return !!el && !el.hidden; }
  function openShare() {
    if (state.locked) return;
    var el = $('#sheet'); if (!el) return;
    var svg = qrSvg(APP_LINK), canSend = typeof navigator.share === 'function';
    el.innerHTML = '<div class="shbox" role="dialog" aria-modal="true" aria-labelledby="shTitle">' +
      '<div class="shhead"><h2 id="shTitle">Invite people</h2><button type="button" class="btn" id="shClose" data-act="closeshare">Close</button></div>' +
      (svg ? '<div class="qrbox">' + svg + '</div><p class="shnote" style="text-align:center">Point the phone camera at the square. It opens the app.</p>' : '<p class="shnote">The QR code could not be drawn here. Use the link below.</p>') +
      '<div class="shrow"><label for="shLink">Link</label><input id="shLink" type="text" readonly value="' + esc(APP_LINK) + '"><button type="button" class="btn" data-act="copylink">Copy</button></div>' +
      '<p class="shnote">People also need the access code. Send it in a separate message from the link.</p>' +
      (canSend ? '<div class="actions" style="margin-top:10px"><button type="button" class="btn btn-main" data-act="sendlink">Send the link…</button></div>' : '') +
      '</div>';
    el.hidden = false; document.body.classList.add('sheetopen');
    var cb = $('#shClose'); if (cb) { try { cb.focus(); } catch (e) { /* ignore */ } }
  }
  function trapTab(e) {   // keep the keyboard focus inside the open panel
    var box = $('.shbox'); if (!box) return;
    var f = Array.prototype.slice.call(box.querySelectorAll('button, input')).filter(function (x) { return !x.disabled && x.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1], a = document.activeElement;
    if (e.shiftKey && (a === first || !box.contains(a))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (a === last || !box.contains(a))) { e.preventDefault(); first.focus(); }
  }
  function closeShare() {
    var el = $('#sheet'); if (!el) return;
    el.hidden = true; el.innerHTML = ''; document.body.classList.remove('sheetopen');
    var sb = $('#shareBtn'); if (sb && !sb.hidden) { try { sb.focus(); } catch (e) { /* ignore */ } }
  }
  async function copyText(text, btn) {
    if (!text) return;
    var ok = false;
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); ok = true; } } catch (e) { ok = false; }
    if (!ok) {
      try { var inp = btn && btn.parentNode ? btn.parentNode.querySelector('input') : null; if (inp) { inp.focus(); inp.select(); inp.setSelectionRange(0, 500); ok = !!document.execCommand('copy'); } } catch (e2) { ok = false; }
    }
    if (btn) { var old = btn.getAttribute('data-t') || btn.textContent; btn.setAttribute('data-t', old); btn.textContent = ok ? 'Copied' : 'Press and hold the text to copy'; setTimeout(function () { if (btn.isConnected) btn.textContent = old; }, 2200); }
  }
  async function sendLink() {
    try { await navigator.share({ title: 'Mover alerts', text: 'Mover alerts. You will need the access code.', url: APP_LINK }); } catch (e) { /* closed or not allowed */ }
  }

  /* ---------- start ---------- */
  function afterUnlock() {
    state.locked = false; document.body.classList.remove('locked');
    detectRole();
    build(); renderAll();
    initSync();
    setTimeout(function () { refresh(true); }, 150);
    startTimer();
  }
  function start() {
    loadCache(); loadSeen();
    fetch('locked.json').then(function (r) { if (!r.ok) throw new Error('data ' + r.status); return r.json(); }).then(function (p) {
      if (!p || p.v !== 1 || !p.salt || !p.w || !p.d) throw new Error('format');
      pack = p;
      if (!cryptoOK()) { showLock('This view cannot unlock the app. Open the link in Safari or Chrome.'); return; }
      var stored = null; try { stored = localStorage.getItem(DEK_KEY); } catch (e) { stored = null; }
      var raw = null; try { raw = stored ? b64d(stored) : null; } catch (e1) { raw = null; }
      if (!raw) { if (stored) { try { localStorage.removeItem(DEK_KEY); } catch (e3) { /* ignore */ } } showLock(''); return; }
      return openWithKey(raw).then(afterUnlock, function () { try { localStorage.removeItem(DEK_KEY); } catch (e2) { /* ignore */ } showLock(''); });
    }).catch(function () {
      $('#view').innerHTML = '<div class="empty">The saved alerts could not be loaded. Reload the page.</div>';
    });
  }
  start();
})();
