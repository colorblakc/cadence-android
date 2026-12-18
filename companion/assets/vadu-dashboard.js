(function (global) {
  "use strict";

  var IST = "Asia/Kolkata";
  var ET = "America/New_York";
  var GOOD = 2;
  var TARGET = 2.5;
  var HR = 36e5;
  var IST_OFF = 5.5 * HR;
  var TABS = ["overview", "calls", "month", "season", "leave"];
  var NIGHT_HUES = ["var(--h1, #6ea8ff)", "var(--h2, #34c77b)", "var(--h3, #ff9640)", "var(--h4, #b49cff)", "var(--h5, #f5d33f)"];
  var TYPE_LABELS = {
    paid_leave: "Paid leave",
    personal_leave: "Unpaid leave",
    public_holiday: "Public holiday",
    overtime: "Overtime"
  };
  var MONS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

  var ICONS = {
    left: '<path d="M15 6 9 12l6 6"/>',
    right: '<path d="m9 6 6 6-6 6"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    down: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>'
  };

  function ico(name) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || "") + "</svg>";
  }

  /* ================= persistent UI state ================= */

  var S = {
    container: null,
    data: null,
    tab: "overview",
    opts: {},
    selectedDay: null,
    focusCallKey: null,
    tipIdx: null,
    callsRange: 7,
    selNight: null,
    weekOffset: 0,
    callFilter: "",
    expandedCalls: {},
    monthDate: null,
    monSel: null,
    seasonCalMonth: null,
    cycleSelMonth: null,
    openEditors: { season: null, shift: false, contract: false, backup: false, delhistory: false },
    pendingDelete: null,
    localNote: "",
    localNoteErr: false,
    drafts: {
      adminCode: "",
      season: null,
      shift: null,
      contract: null,
      leave: { date: null, type: "paid_leave", label: "" }
    },
    sigs: { season: "", shift: "", profile: "" },
    clockTimer: null,
    boundContainer: null,
    listeners: null
  };

  /* ================= date & formatting helpers ================= */

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function parts(ts, tz) {
    var o = {};
    new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    }).formatToParts(new Date(ts)).forEach(function (p) {
      if (p.type !== "literal") o[p.type] = +p.value;
    });
    return o;
  }

  function key(y, m, d) {
    return y + "-" + pad2(m) + "-" + pad2(d);
  }

  function utcOf(k) {
    return Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10));
  }

  function shiftKey(k, days) {
    var d = new Date(utcOf(k) + days * 864e5);
    return key(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }

  function isKey(k) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(k || ""));
  }

  function dateIn(ts, tz) {
    var p = parts(ts, tz);
    return key(p.year, p.month, p.day);
  }

  /* Workday resets at 05:00 AM IST */
  function workday(ts) {
    var p = parts(ts, IST);
    var k = key(p.year, p.month, p.day);
    return p.hour < 5 ? shiftKey(k, -1) : k;
  }

  function weekday(k) {
    return new Date(utcOf(k)).getUTCDay();
  }

  function fmtKey(k, opts) {
    if (!isKey(k)) return "—";
    return new Intl.DateTimeFormat("en-GB", Object.assign({ timeZone: "UTC" }, opts)).format(new Date(utcOf(k)));
  }

  function istMidnight(k) {
    return utcOf(k) - IST_OFF;
  }

  function hm(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    var h = (sec / 3600) | 0;
    var m = Math.round((sec % 3600) / 60);
    if (m === 60) { h++; m = 0; }
    return h ? h + "h " + m + "m" : m + "m";
  }

  function mins(sec) {
    var m = (sec || 0) / 60;
    return (m >= 100 ? Math.round(m) : Math.round(m * 10) / 10) + " min";
  }

  function hrs(sec) {
    sec = sec || 0;
    return sec >= 3600 ? (Math.round(sec / 360) / 10) + " h" : Math.round(sec / 60) + " min";
  }

  function shortMin(sec) {
    var m = (sec || 0) / 60;
    return m >= 60 ? hm(sec) : (m >= 10 ? Math.round(m) : Math.round(m * 10) / 10) + "m";
  }

  function xx(t) {
    return t ? t.toFixed(2) + "×" : "—";
  }

  function tone(t) {
    return !t ? "none" : t <= GOOD ? "good" : t <= TARGET ? "ok" : "over";
  }

  function toneLabel(t) {
    var tn = tone(t);
    return tn === "good" ? "Steady pace" : tn === "ok" ? "On target" : tn === "over" ? "Running long" : "—";
  }

  function timeIn(ts, tz, sec) {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "numeric",
      minute: "2-digit",
      second: sec ? "2-digit" : undefined,
      hour12: true
    }).format(new Date(ts));
  }

  function ago(ts) {
    var s = (Date.now() - ts) / 1000;
    if (s < 90) return "just now";
    if (s < 3600) return Math.round(s / 60) + "m ago";
    if (s < 86400) return Math.round(s / 3600) + "h ago";
    return Math.round(s / 86400) + "d ago";
  }

  function span(a, b) {
    var x = timeIn(a, IST);
    var y = timeIn(b, IST);
    return x.slice(-2) === y.slice(-2) ? x.slice(0, -3) + "–" + y : x + " – " + y;
  }

  function mmss(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    return Math.floor(sec / 60) + ":" + pad2(sec % 60);
  }

  function setLabel(r) {
    var f = r.files || [];
    return f.length ? "S" + f[0] + (f.length > 1 ? "–" + f[f.length - 1] : "") : "Set";
  }

  function niceStep(x) {
    var c = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240];
    for (var i = 0; i < c.length; i++) if (c[i] >= x) return c[i];
    return Math.max(30, Math.ceil(x / 60) * 60);
  }

  function dayIdx(k) {
    return ((Math.round(utcOf(k) / 864e5) % 5) + 5) % 5;
  }

  function dayHue(k) {
    return NIGHT_HUES[dayIdx(k)];
  }

  function weekOf(k) {
    return shiftKey(k, -((weekday(k) + 6) % 7));
  }

  /* ================= host bridge helpers ================= */

  function bridge() {
    return global.App || global.Phone || null;
  }

  function isAdminPaired() {
    try {
      if (typeof S.opts.adminPaired === "function") return Boolean(S.opts.adminPaired());
      var b = bridge();
      if (b && typeof b.adminPaired === "function") return Boolean(b.adminPaired());
    } catch (e) {}
    return false;
  }

  function getCommandState() {
    try {
      if (typeof S.opts.commandState === "function") {
        var res = S.opts.commandState();
        if (typeof res === "string") return JSON.parse(res);
        if (res && typeof res === "object") return res;
      }
      var b = bridge();
      if (b && typeof b.commandState === "function") {
        var raw = b.commandState();
        if (typeof raw === "string") return JSON.parse(raw);
        if (raw && typeof raw === "object") return raw;
      }
      if (b && typeof b.leaveStatus === "function") {
        var st = String(b.leaveStatus() || "");
        return { pending: /Sending|Waiting/i.test(st), status: st, lastResult: null };
      }
    } catch (e) {}
    return { pending: false, status: "", lastResult: null };
  }

  function requestAdminUnlock(code) {
    var trimmed = String(code || "").trim();
    if (!/^[A-Za-z0-9_-]{43}$/.test(trimmed)) {
      S.localNote = "Enter the full 43-character editing code.";
      S.localNoteErr = true;
      renderCurrent();
      return;
    }
    S.localNote = "";
    S.localNoteErr = false;
    if (typeof S.opts.onRequestAdmin === "function") {
      S.opts.onRequestAdmin(trimmed);
    } else {
      var b = bridge();
      if (b && typeof b.requestAdmin === "function") b.requestAdmin(trimmed);
      else if (b && typeof b.setAdminCode === "function") b.setAdminCode(trimmed);
    }
    S.drafts.adminCode = "";
    renderCurrent();
  }

  function sendCommand(obj) {
    S.localNote = "";
    S.localNoteErr = false;
    if (typeof S.opts.onSendCommand === "function") {
      S.opts.onSendCommand(obj);
    } else {
      var b = bridge();
      if (b && typeof b.sendCommand === "function") {
        b.sendCommand(JSON.stringify(obj));
      } else if (obj.action === "add_leave" && b && typeof b.addLeave === "function") {
        b.addLeave(obj.day, obj.type, obj.note || "");
      } else {
        S.localNote = "Command bridge is unavailable in this view.";
        S.localNoteErr = true;
      }
    }
    renderCurrent();
  }

  function clearCommandNote() {
    S.localNote = "";
    S.localNoteErr = false;
    if (typeof S.opts.onClearCommandNote === "function") {
      S.opts.onClearCommandNote();
    } else {
      var b = bridge();
      if (b && typeof b.clearCommandNote === "function") b.clearCommandNote();
    }
    renderCurrent();
  }

  function exportBackup(jsonStr, filename) {
    if (typeof S.opts.onExportBackup === "function") {
      S.opts.onExportBackup(jsonStr, filename);
      return;
    }
    var b = bridge();
    if (b && typeof b.exportBackup === "function") {
      b.exportBackup(jsonStr, filename);
      return;
    }
    try {
      var blob = new Blob([jsonStr], { type: "application/json" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
      S.localNote = "Exported " + filename;
      S.localNoteErr = false;
      renderCurrent();
    } catch (e) {
      S.localNote = "Export failed in this browser.";
      S.localNoteErr = true;
      renderCurrent();
    }
  }

  function changeTab(tab) {
    if (TABS.indexOf(tab) < 0) tab = "overview";
    if (typeof S.opts.onTabChange === "function") {
      S.tab = tab;
      S.opts.onTabChange(tab);
    } else {
      S.tab = tab;
      renderCurrent();
    }
  }

  /* ================= snapshot & data normalization ================= */

  function dashRoot() {
    var d = S.data || {};
    return (d.dashboard && typeof d.dashboard === "object") ? d.dashboard : null;
  }

  function hasFullDashboard() {
    var dash = dashRoot();
    return Boolean(dash && (Array.isArray(dash.history) || dash.ledger || dash.live !== undefined));
  }

  function etMs(txt) {
    var m = /(\d{1,2})\s+([A-Za-z]{3})\w*\s+(\d{4})\s+(\d{1,2}):(\d{2})\s*([AP]M)/i.exec(txt || "");
    if (!m) return 0;
    var h = (+m[4] % 12) + (/p/i.test(m[6]) ? 12 : 0);
    var mo = MONS[m[2].toLowerCase()];
    if (mo == null) return 0;
    var guess = Date.UTC(+m[3], mo, +m[1], h, +m[5]);
    var p = {};
    new Intl.DateTimeFormat("en-US", {
      timeZone: ET,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric"
    }).formatToParts(new Date(guess)).forEach(function (x) { p[x.type] = +x.value; });
    return guess - (Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute) - guess);
  }

  function fixStart(raw) {
    var r = Object.assign({}, raw);
    if (r.fixed != null || !r.files || !r.files.length) return r;
    var at = etMs(r.callDate);
    var first = Math.min.apply(null, r.files);
    var earliest = at + first * 60000;
    r.fixed = false;
    if (!at || Math.abs(r.start - at) > 12 * HR || !(r.start < earliest && earliest < r.end)) return r;
    var cut = (earliest - r.start) / 1000;
    r.movedFrom = r.start;
    r.start = earliest;
    r.fixed = true;
    r.workSec = Math.max(0, Math.round((r.workSec || 0) - cut));
    if (r.audioSec) r.tat = Math.round((r.workSec / r.audioSec) * 100) / 100;
    return r;
  }

  function liveRec() {
    var dash = dashRoot();
    var l = (dash && dash.live) || (S.data && S.data.live) || null;
    if (!l || !l.start || !l.at || Date.now() - l.at > 120000) return null;
    var extra = l.paused ? 0 : Math.max(0, (Date.now() - l.at) / 1000);
    return Object.assign({}, l, { live: true, workSec: (l.workSec || 0) + extra, end: Date.now() });
  }

  function records() {
    var dash = dashRoot();
    var rawH = (dash && Array.isArray(dash.history))
      ? dash.history
      : ((S.data && Array.isArray(S.data.history)) ? S.data.history : []);
    var h = rawH.filter(function (r) { return r && r.start && r.audioSec > 0; }).map(fixStart);
    var l = liveRec();
    if (l && l.audioSec > 0) h = h.concat([l]);
    return h;
  }

  function onDay(recs, k) {
    return recs.filter(function (r) { return workday(r.start) === k; }).sort(function (a, b) { return a.start - b.start; });
  }

  function sums(recs) {
    var a = 0;
    var w = 0;
    recs.forEach(function (r) { a += r.audioSec || 0; w += r.workSec || 0; });
    return { audio: a, work: w, tat: a ? w / a : 0, sets: recs.length };
  }

  function calls(recs) {
    var map = {};
    var out = [];
    recs.forEach(function (r) {
      var callKey = r.callKey || r.ws || r.ticker || "?";
      var day = workday(r.start);
      var k = callKey + "|" + day;
      var c = map[k];
      if (!c) {
        c = map[k] = {
          id: k,
          ws: r.ws || "",
          callKey: callKey,
          ticker: r.ticker || "—",
          company: r.company || "",
          event: r.event || "",
          day: day,
          sets: 0,
          audio: 0,
          work: 0,
          start: r.start,
          end: 0,
          live: false,
          callSec: 0,
          callFiles: 0,
          files: 0,
          recs: []
        };
        out.push(c);
      }
      c.sets++;
      c.audio += r.audioSec || 0;
      c.work += r.workSec || 0;
      c.files += (r.files || []).length;
      c.start = Math.min(c.start, r.start);
      c.end = Math.max(c.end, r.end || (r.start + (r.workSec || 0) * 1000));
      c.callSec = Math.max(c.callSec, r.callSec || 0);
      c.callFiles = Math.max(c.callFiles, r.callFiles || 0);
      c.recs.push(r);
      if (r.live) c.live = true;
    });
    out.forEach(function (c) {
      c.tat = c.audio ? c.work / c.audio : 0;
      c.recs.sort(function (a, b) { return a.start - b.start; });
      if (c.callSec && c.callSec < c.audio) c.callSec = c.audio;
    });
    return out.sort(function (a, b) { return a.start - b.start; });
  }

  function idleByNight(all) {
    var out = {};
    var last = {};
    calls(all).forEach(function (c) {
      if (last[c.day] && c.start > last[c.day]) out[c.day] = (out[c.day] || 0) + (c.start - last[c.day]) / 1000;
      last[c.day] = Math.max(last[c.day] || 0, c.end);
    });
    return out;
  }

  function callTotal(cl) {
    return cl.reduce(function (a, c) { return a + (c.callSec || 0); }, 0);
  }

  function ledger() {
    var d = S.data || {};
    var dash = dashRoot();
    var src = (dash && dash.ledger) || d.ledger || null;
    var days = {};
    var profile = { contractStart: "", annualPaidLeave: 12 };
    var seasonConfig = { start: "", end: "", next: "", timeZone: "IST" };
    var shift = {
      start: (dash && dash.shiftStart) || d.shiftStart || "18:30",
      end: (dash && dash.shiftEnd) || d.shiftEnd || "04:00"
    };

    if (src && typeof src === "object") {
      if (src.days && typeof src.days === "object") {
        Object.keys(src.days).forEach(function (k) {
          if (isKey(k) && src.days[k]) days[k] = Object.assign({}, src.days[k]);
        });
      }
      if (src.profile) profile = Object.assign(profile, src.profile);
      if (src.seasonConfig) seasonConfig = Object.assign(seasonConfig, src.seasonConfig);
      if (src.shift) shift = Object.assign(shift, src.shift);
    } else if (d.leave && typeof d.leave === "object") {
      if (isKey(d.leave.cycle)) profile.contractStart = d.leave.cycle;
      if (d.leave.annual) profile.annualPaidLeave = Number(d.leave.annual) || 12;
      if (Array.isArray(d.leave.entries)) {
        d.leave.entries.forEach(function (entry) {
          if (entry && isKey(entry.day) && entry.type) {
            days[entry.day] = { type: entry.type, label: entry.note || "" };
          }
        });
      }
    }
    var deletionHistory = [];
    if (src && Array.isArray(src.deletionHistory)) {
      src.deletionHistory.forEach(function (item) {
        if (item && isKey(item.day)) deletionHistory.push(Object.assign({}, item));
      });
    }
    return { seasonConfig: seasonConfig, profile: profile, days: days, shift: shift, deletionHistory: deletionHistory };
  }

  function syncDraftsWithLedger(l) {
    var sSig = JSON.stringify(l.seasonConfig);
    if (S.sigs.season && S.sigs.season !== sSig) S.drafts.season = null;
    S.sigs.season = sSig;

    var shSig = JSON.stringify(l.shift);
    if (S.sigs.shift && S.sigs.shift !== shSig) S.drafts.shift = null;
    S.sigs.shift = shSig;

    var pSig = JSON.stringify(l.profile);
    if (S.sigs.profile && S.sigs.profile !== pSig) S.drafts.contract = null;
    S.sigs.profile = pSig;
  }

  function isWorking(k, l) {
    var d = l.days[k];
    if (d && d.type === "overtime") return true;
    if (d && /^(public_holiday|paid_leave|personal_leave)$/.test(d.type)) return false;
    var w = weekday(k);
    return w >= 1 && w <= 5;
  }

  function countWorking(a, b, l) {
    if (!isKey(a) || !isKey(b) || a > b) return 0;
    var n = 0;
    for (var c = a; c <= b; c = shiftKey(c, 1)) if (isWorking(c, l)) n++;
    return n;
  }

  function countBreaks(a, b, l) {
    if (!isKey(a) || !isKey(b) || a > b) return 0;
    var n = 0;
    for (var c = a; c <= b; c = shiftKey(c, 1)) if (!isWorking(c, l)) n++;
    return n;
  }

  function season(l) {
    var cfg = l.seasonConfig;
    var today = dateIn(Date.now(), cfg.timeZone === "ET" ? ET : IST);
    var valid = isKey(cfg.start) && isKey(cfg.end) && cfg.start <= cfg.end;
    var o = { cfg: cfg, today: today, valid: valid, total: 0, done: 0, left: 0, pct: 0, breaks: 0, phase: "unset" };
    if (!valid) return o;
    o.total = countWorking(cfg.start, cfg.end, l);
    o.breaks = countBreaks(cfg.start, cfg.end, l);
    if (today < cfg.start) {
      o.phase = "upcoming";
      o.until = Math.round((utcOf(cfg.start) - utcOf(today)) / 864e5);
    } else if (today <= cfg.end) {
      o.phase = "active";
      o.done = today > cfg.start ? countWorking(cfg.start, shiftKey(today, -1), l) : 0;
      o.left = countWorking(today, cfg.end, l);
      o.pct = o.total ? (o.done / o.total) * 100 : 0;
    } else {
      o.phase = "complete";
      o.done = o.total;
      o.pct = 100;
      if (isKey(cfg.next)) {
        if (today >= cfg.next) o.phase = "stale";
        else {
          o.untilNext = Math.round((utcOf(cfg.next) - utcOf(today)) / 864e5);
          o.gap = Math.round((utcOf(cfg.next) - utcOf(cfg.end)) / 864e5);
          o.breakPct = o.gap > 0 ? Math.min(100, Math.max(0, ((o.gap - o.untilNext) / o.gap) * 100)) : 0;
        }
      }
    }
    return o;
  }

  function leaveBalance(l) {
    var today = dateIn(Date.now(), IST);
    var start = l.profile.contractStart;
    var annual = +l.profile.annualPaidLeave || 12;
    if (!isKey(start) || today < start) {
      return { accrued: 0, used: 0, balance: 0, cycleStart: "", cycleEnd: "", annual: annual };
    }
    var sm = +start.slice(5, 7);
    var sd = +start.slice(8, 10);
    var ty = +today.slice(0, 4);
    var cs = key(ty, sm, sd);
    if (today < cs) cs = key(ty - 1, sm, sd);
    if (cs < start) cs = start;
    var ce = shiftKey(key(+cs.slice(0, 4) + 1, sm, sd), -1);
    /* Credit each calendar month on its 1st day, capped at annual */
    var months = (ty - +cs.slice(0, 4)) * 12 + (+today.slice(5, 7) - +cs.slice(5, 7)) + 1;
    var accrued = Math.min(annual, Math.max(0, months) * annual / 12);
    var used = Object.keys(l.days).filter(function (k) {
      var d = l.days[k];
      return d && d.type === "paid_leave" && k >= cs && k <= ce && k <= today;
    }).length;
    return { accrued: accrued, used: used, balance: accrued - used, cycleStart: cs, cycleEnd: ce, annual: annual };
  }

  function hhmm(v, def) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(v || "");
    return m ? +m[1] + +m[2] / 60 : def;
  }

  function shiftWindow(day, l) {
    var sh = (l || ledger()).shift;
    var a = hhmm(sh.start, 18.5);
    var b = hhmm(sh.end, 4);
    var s0 = istMidnight(day) + a * HR;
    return [s0, s0 + (b > a ? b - a : b + 24 - a) * HR];
  }

  function shiftLabel(l) {
    var sh = (l || ledger()).shift;
    var fmt = function (v) {
      var val = hhmm(v, 0);
      var h = Math.floor(val);
      var m = Math.round((val - h) * 60);
      return (h % 12 || 12) + (m ? ":" + pad2(m) : "") + (h < 12 ? " AM" : " PM");
    };
    return fmt(sh.start) + " – " + fmt(sh.end) + " IST";
  }

  function floorHourIST(t) {
    return Math.floor((t + IST_OFF) / HR) * HR - IST_OFF;
  }

  function ceilHourIST(t) {
    return Math.ceil((t + IST_OFF) / HR) * HR - IST_OFF;
  }

  function hudStatusInfo() {
    var d = S.data || {};
    var now = Date.now();
    var l = liveRec();
    var hist = records();
    var last = 0;
    if (hist.length) last = hist[hist.length - 1].end || hist[hist.length - 1].start;
    if (d.seen) last = Math.max(last, Number(d.seen) || 0);
    var dash = dashRoot();
    var hudSeen = (dash && dash.hudSeen) || d.hudSeen || d.seen || 0;
    if (l) return { cls: "live", label: "HUD live" };
    if (d.online === false && (!hudSeen || now - hudSeen > 120000)) {
      return { cls: "warn", label: last ? "Offline · " + ago(last) : "Waiting for HUD" };
    }
    if (hudSeen && now - hudSeen < 90000) {
      return { cls: "ok", label: "HUD connected" };
    }
    return { cls: "", label: last ? "Synced " + ago(last) : "Waiting for HUD" };
  }

  /* ================= shared UI fragments ================= */

  function renderCommandFeedback() {
    var cs = getCommandState();
    var text = S.localNote || cs.status || "";
    if (!text) return "";
    var isErr = S.localNoteErr || /reject|invalid|error|fail|could not|check/i.test(text);
    return '<div class="vd-cmd-note' + (isErr ? " err" : "") + '" role="status">' +
      "<span>" + esc(text) + "</span>" +
      '<button type="button" class="vd-btn ghost sm" data-vd-clear-cmd aria-label="Dismiss status">Dismiss</button>' +
      "</div>";
  }

  function renderUnlockBox(contextLabel) {
    return '<div class="vd-unlock-box">' +
      '<div style="display:flex;align-items:center;gap:8px;font-weight:600;font-size:13.5px">' +
        '<span style="width:18px;height:18px;display:inline-flex;color:var(--vd-acc)">' + ico("lock") + "</span>" +
        "<span>Unlock editing</span>" +
      "</div>" +
      '<div class="vd-meta">Enter your 43-character editing code to ' + esc(contextLabel) + ".</div>" +
      '<form data-vd-form="admin-unlock" class="vd-form-grid">' +
        '<label>Editing code<input type="password" name="code" autocomplete="off" placeholder="43-char editing code" value="' + esc(S.drafts.adminCode) + '" data-vd-draft="adminCode"></label>' +
        '<button type="submit" class="vd-btn primary">Unlock</button>' +
      "</form>" +
      renderCommandFeedback() +
      "</div>";
  }

  /* ================= TAB 1: OVERVIEW ================= */

  function overviewStatus(today, dsm, live, l, sw) {
    var now = Date.now();
    var d = S.data || {};
    var dash = dashRoot();
    var hudSeen = (dash && dash.hudSeen) || d.hudSeen || d.seen || 0;
    var hudRecent = Boolean(d.online || (hudSeen && now - hudSeen < 120000));

    if (live) {
      return {
        dot: "live",
        headline: "On a set now",
        msg: setLabel(live) + " · " + hm(live.workSec) + " worked · " + (live.ticker || "Live call")
      };
    }
    if (dsm.sets > 0) {
      var tn = tone(dsm.tat);
      if (tn === "good") return { dot: "good", headline: "Steady pace", msg: "Average " + xx(dsm.tat) + " across " + dsm.sets + " set" + (dsm.sets === 1 ? "" : "s") };
      if (tn === "ok") return { dot: "ok", headline: "On target", msg: "Average " + xx(dsm.tat) + ", inside the " + TARGET + "× limit" };
      return { dot: "over", headline: "Running long", msg: "Average " + xx(dsm.tat) + ", over the " + TARGET + "× limit" };
    }
    if (!today) {
      return { dot: "", headline: "No sets this night", msg: "Use the arrows to pick another shift." };
    }
    /* Fallback basic snapshot live check when dashboard.live isn't populated yet */
    if (d.start && d.online && now - (d.seen || 0) < 60000) {
      return { dot: "live", headline: "On a set now", msg: (d.callName ? d.callName + " · " : "") + "Working since " + timeIn(d.start, IST) + " IST" };
    }
    if (!hudRecent && !hasFullDashboard()) {
      return { dot: "", headline: "Waiting for Mac HUD", msg: "Open Cadence on your Mac to stream live sets and TAT." };
    }
    if (now >= sw[0] && now <= sw[1]) {
      return { dot: "idle", headline: "Idle between sets", msg: "HUD connected · waiting for your next set." };
    }
    return { dot: "", headline: "Between shifts", msg: "Shift " + shiftLabel(l) + " · resets 5:00 AM IST" };
  }

  function renderOverview() {
    var all = records();
    var cur = workday(Date.now());
    var day = S.selectedDay || cur;
    var today = day === cur;
    var l = ledger();
    var sw = shiftWindow(day, l);
    var dayRecs = onDay(all, day);
    var cl = calls(dayRecs);
    var live = today ? liveRec() : null;

    /* Graceful fallback if dashboard history is absent but top-level calls exist */
    var basicCalls = [];
    if (!hasFullDashboard() && Array.isArray(S.data && S.data.calls)) {
      basicCalls = S.data.calls.filter(function (row) {
        return Array.isArray(row) && row[0] && workday(row[0]) === day;
      }).map(function (row, idx) {
        var s = Number(row[0]);
        var e = Number(row[1]) || Date.now();
        return {
          id: "basic|" + s + "|" + idx,
          ticker: row[2] || "Call",
          event: "",
          company: "",
          start: s,
          end: e,
          sets: 0,
          audio: 0,
          work: Math.max(0, (e - s) / 1000),
          tat: 0,
          callSec: 0,
          live: Boolean(S.data.start && Math.abs(S.data.start - s) < 2000),
          recs: []
        };
      });
    }

    var focus = S.focusCallKey ? cl.filter(function (c) { return c.id === S.focusCallKey; })[0] : null;
    if (S.focusCallKey && !focus) S.focusCallKey = null;

    var recs = focus ? focus.recs : dayRecs;
    var sm = sums(recs);
    var dsm = sums(dayRecs);
    var st = overviewStatus(today, dsm, live, l, sw);
    var hud = hudStatusInfo();
    var now = Date.now();

    var dayKeys = Array.from(new Set(all.map(function (r) { return workday(r.start); }))).sort();
    var earliest = dayKeys.length ? dayKeys[0] : cur;
    var callSec = focus ? focus.callSec : callTotal(cl);
    var scopeTxt = focus ? esc(focus.ticker) : (today ? "tonight" : "this night");

    var liveCardHtml = "";
    if (live) {
      var lt = live.audioSec ? live.workSec / live.audioSec : 0;
      var filesMeta = S.data && S.data.left != null
        ? (S.data.left + " left · " + (S.data.mine || 0) + " mine")
        : ((live.files || []).length + " file" + ((live.files || []).length === 1 ? "" : "s"));
      liveCardHtml =
        '<div class="vd-live-card">' +
          '<div class="vd-live-head">' +
            '<span class="vd-live-title">' + esc(live.ticker || "Live set") + (live.event ? " · " + esc(live.event) : "") + "</span>" +
            '<span class="vd-tag ' + tone(lt) + '">' + esc(setLabel(live)) + " · " + esc(filesMeta) + "</span>" +
          "</div>" +
          '<div class="vd-live-stats">' +
            '<div class="vd-live-stat"><span>Audio</span><b>' + esc(mmss(live.audioSec)) + "</b></div>" +
            '<div class="vd-live-stat"><span>Worked</span><b data-vd-live-work="' + Math.round(live.workSec) + '" data-vd-live-at="' + now + '" data-vd-live-paused="' + (live.paused ? "1" : "0") + '">' + esc(hm(live.workSec)) + "</b></div>" +
            '<div class="vd-live-stat"><span>Live TAT</span><b data-vd-live-tat data-vd-live-audio="' + (live.audioSec || 0) + '">' + esc(xx(lt)) + "</b></div>" +
          "</div>" +
        "</div>";
    }

    /* Timeline calculations */
    var tlCalls = cl.length ? cl : basicCalls;
    var ws = floorHourIST(sw[0]);
    var we = ceilHourIST(sw[1]);
    tlCalls.forEach(function (c) {
      ws = Math.min(ws, floorHourIST(c.start));
      we = Math.max(we, ceilHourIST(c.end));
    });
    var spanMs = Math.max(HR, we - ws);
    var shiftLeft = Math.max(0, Math.min(100, ((sw[0] - ws) / spanMs) * 100));
    var shiftWidth = Math.max(0, Math.min(100 - shiftLeft, ((sw[1] - sw[0]) / spanMs) * 100));
    var nowPct = today && now >= ws && now <= we ? ((now - ws) / spanMs) * 100 : null;

    var axisHours = [];
    var totalH = Math.max(1, Math.round(spanMs / HR));
    var stepH = Math.max(1, Math.ceil(totalH / 4));
    var hf = new Intl.DateTimeFormat("en-US", { timeZone: IST, hour: "numeric", hour12: true });
    for (var hi = 0; hi <= totalH; hi += stepH) {
      axisHours.push(hf.format(new Date(ws + hi * HR)).replace(" ", ""));
    }
    if (axisHours[axisHours.length - 1] !== hf.format(new Date(we)).replace(" ", "")) {
      axisHours.push(hf.format(new Date(we)).replace(" ", ""));
    }

    var segsHtml = tlCalls.map(function (c) {
      var left = Math.max(0, Math.min(98, ((c.start - ws) / spanMs) * 100));
      var width = Math.max(2.5, Math.min(100 - left, ((c.end - c.start) / spanMs) * 100));
      var isSel = S.focusCallKey === c.id;
      return '<button type="button" class="vd-tl-seg ' + tone(c.tat) + (isSel ? " sel" : "") + '"' +
        (cl.length ? ' data-vd-call="' + esc(c.id) + '"' : "") +
        ' style="left:' + left.toFixed(2) + "%;width:" + width.toFixed(2) + '%"' +
        ' aria-label="' + esc(c.ticker + " " + span(c.start, c.end)) + '"' +
        ' aria-pressed="' + isSel + '"></button>';
    }).join("");

    var chipsHtml = cl.map(function (c) {
      var isSel = S.focusCallKey === c.id;
      return '<button type="button" class="vd-chip" data-vd-call="' + esc(c.id) + '" aria-pressed="' + isSel + '">' +
        '<i class="vd-chip-dot ' + tone(c.tat) + '"></i>' +
        "<span><b>" + esc(c.ticker) + '</b> <span class="vd-chip-sub">' + c.sets + "s · " + shortMin(c.audio) + " · " + xx(c.tat) + (c.live ? " · live" : "") + "</span></span>" +
        "</button>";
    }).join("");
    if (focus) {
      chipsHtml += '<button type="button" class="vd-chip" data-vd-call="" aria-pressed="false"><span>All night</span></button>';
    }

    /* TAT per set bar chart */
    var chartSets = recs.slice(-16).map(function (r) {
      return { r: r, t: r.audioSec ? r.workSec / r.audioSec : 0 };
    });
    if (S.tipIdx != null && (S.tipIdx < 0 || S.tipIdx >= chartSets.length)) S.tipIdx = null;
    var barsHtml = "";
    if (!chartSets.length) {
      barsHtml = '<div class="vd-empty">Each finished set becomes a TAT bar here.</div>';
    } else {
      var maxT = Math.max(3, Math.max.apply(null, chartSets.map(function (s) { return s.t; })) * 1.12);
      var goodPct = Math.min(96, (GOOD / maxT) * 100);
      var targetPct = Math.min(96, (TARGET / maxT) * 100);
      barsHtml = '<div class="vd-tat-chart">' +
        '<div class="vd-ref-line" style="bottom:' + goodPct.toFixed(1) + '%"><span>2×</span></div>' +
        '<div class="vd-ref-line target" style="bottom:' + targetPct.toFixed(1) + '%"><span>2.5×</span></div>' +
        chartSets.map(function (s, idx) {
          var h = Math.max(6, Math.min(100, (s.t / maxT) * 100));
          var isSel = S.tipIdx === idx;
          return '<button type="button" class="vd-set-bar ' + tone(s.t) + (isSel ? " sel" : "") + '" data-vd-set-bar="' + idx + '" aria-label="' + esc(setLabel(s.r) + " " + xx(s.t)) + '">' +
            '<i style="height:' + h.toFixed(1) + '%"></i></button>';
        }).join("") +
        "</div>";
      if (S.tipIdx != null && chartSets[S.tipIdx]) {
        var picked = chartSets[S.tipIdx];
        barsHtml += '<div class="vd-bar-tip">' +
          "<div><b>" + esc(setLabel(picked.r)) + (picked.r.ticker ? " · " + esc(picked.r.ticker) : "") + "</b>" +
          " <span>(" + esc(timeIn(picked.r.start, IST)) + ")</span></div>" +
          "<div><span>Audio " + esc(mins(picked.r.audioSec)) + " · Work " + esc(hm(picked.r.workSec)) + " · </span><b>" + esc(xx(picked.t)) + "</b></div>" +
          "</div>";
      } else {
        barsHtml += '<div class="vd-meta" style="margin-top:8px">Tap any bar for set # / audio / work / TAT.</div>';
      }
    }

    /* Night insights */
    var done = recs.filter(function (r) { return !r.live && r.audioSec; });
    var insightsHtml = "";
    if (done.length) {
      var dDone = sums(done);
      var hours = dDone.work / 3600;
      var fastest = done.reduce(function (b, r) {
        return !b || (r.workSec / r.audioSec) < (b.workSec / b.audioSec) ? r : b;
      }, null);
      var over = done.filter(function (r) { return r.workSec / r.audioSec > TARGET; }).length;
      var prev = all.filter(function (r) {
        var k = workday(r.start);
        return !r.live && k < day && k >= shiftKey(day, -7);
      });
      var ps = sums(prev);
      var delta7 = ps.tat && dDone.tat ? ((dDone.tat - ps.tat) / ps.tat) * 100 : null;

      insightsHtml =
        '<section class="vd-panel">' +
          '<div class="vd-panel-head"><h2>Night insights</h2><span class="vd-meta">' + done.length + " finished set" + (done.length === 1 ? "" : "s") + "</span></div>" +
          '<div class="vd-insights">' +
            (delta7 != null
              ? '<div class="vd-ins span-2"><span>vs last 7 nights</span><b>' + (delta7 > 0 ? "+" : "") + Math.round(delta7) + '%</b><em class="' + (delta7 <= 0 ? "good" : "over") + '">' + xx(dDone.tat) + " now · " + xx(ps.tat) + " before</em></div>"
              : "") +
            '<div class="vd-ins"><span>Sets per hour</span><b>' + (hours > 0.05 ? (done.length / hours).toFixed(1) : "—") + '</b><em>pace</em></div>' +
            '<div class="vd-ins"><span>Average set takes</span><b>' + esc(hm(dDone.work / done.length)) + '</b><em>' + esc(shortMin(dDone.audio / done.length)) + " audio</em></div>" +
            '<div class="vd-ins"><span>Fastest set</span><b>' + esc((fastest.workSec / fastest.audioSec).toFixed(2) + "×") + '</b><em class="good">' + esc(setLabel(fastest) + (focus ? "" : " · " + (fastest.ticker || ""))) + "</em></div>" +
            '<div class="vd-ins"><span>Over ' + TARGET + '×</span><b>' + over + " of " + done.length + '</b><em class="' + (over ? "over" : "good") + '">' + (over ? "sets ran long" : "none ran long") + "</em></div>" +
          "</div>" +
        "</section>";
    }

    var fallbackBanner = !hasFullDashboard()
      ? '<div class="vd-fallback-note">Syncing full set &amp; TAT history from Mac HUD…</div>'
      : "";

    var dayTitle = today ? "Tonight" : "Night of " + fmtKey(day, { weekday: "short", day: "numeric", month: "short" });
    var daySub = fmtKey(day, { weekday: "long", day: "numeric", month: "long" }) + (today ? " · resets 5:00 AM IST" : "");

    return '<div class="vd-stack">' +
      fallbackBanner +
      '<section class="vd-panel vd-hero">' +
        '<div class="vd-top-meta">' +
          '<div class="vd-clocks">' +
            '<span>ET <b data-vd-clock="et">' + esc(timeIn(now, ET, true)) + "</b></span>" +
            '<span>IST <b data-vd-clock="ist">' + esc(timeIn(now, IST, false)) + "</b></span>" +
          "</div>" +
          '<span class="vd-hud-pill ' + hud.cls + '"><i></i>' + esc(hud.label) + "</span>" +
        "</div>" +
        '<div class="vd-hero-status">' +
          '<i class="vd-status-dot ' + st.dot + '"></i>' +
          '<div><h1 class="vd-hero-title">' + esc(st.headline) + '</h1><div class="vd-hero-sub">' + esc(st.msg) + "</div></div>" +
        "</div>" +
        liveCardHtml +
        '<div class="vd-day-nav">' +
          '<button type="button" class="vd-icon-btn" data-vd-day="-1" aria-label="Previous night"' + (day <= earliest ? " disabled" : "") + ">" + ico("left") + "</button>" +
          '<div class="vd-day-center"><b>' + esc(dayTitle) + "</b><span>" + esc(daySub) + "</span>" + (!today ? '<button type="button" class="vd-today-btn" data-vd-today>Today</button>' : "") + "</div>" +
          '<button type="button" class="vd-icon-btn" data-vd-day="1" aria-label="Next night"' + (today ? " disabled" : "") + ">" + ico("right") + "</button>" +
        "</div>" +
      "</section>" +

      '<section class="vd-panel">' +
        '<div class="vd-panel-head"><h2>Shift timeline</h2><span class="vd-meta">' + esc(shiftLabel(l)) + "</span></div>" +
        '<div class="vd-tl-bar-wrap">' +
          '<div class="vd-tl-rail">' +
            '<div class="vd-tl-shift" style="left:' + shiftLeft.toFixed(2) + "%;width:" + shiftWidth.toFixed(2) + '%"></div>' +
            segsHtml +
            (nowPct != null ? '<div class="vd-tl-now" style="left:' + nowPct.toFixed(2) + '%"></div>' : "") +
          "</div>" +
          '<div class="vd-tl-axis">' + axisHours.map(function (h) { return "<span>" + esc(h) + "</span>"; }).join("") + "</div>" +
        "</div>" +
        (chipsHtml ? '<div class="vd-chips">' + chipsHtml + "</div>" : '<div class="vd-empty">Calls timed with the Mac HUD appear here.</div>') +
      "</section>" +

      '<div class="vd-kpi-grid">' +
        '<article class="vd-kpi-card"><div class="vd-kpi-label"><span><i class="vd-kpi-dot" style="background:var(--h1, var(--vd-acc))"></i>Your audio</span></div><div class="vd-kpi-val">' + (sm.sets ? esc(hm(sm.audio)) : "—") + '</div><div class="vd-kpi-sub">' + (callSec ? "of " + esc(shortMin(callSec)) + " total" : esc(scopeTxt)) + "</div></article>" +
        '<article class="vd-kpi-card"><div class="vd-kpi-label"><span><i class="vd-kpi-dot" style="background:var(--h4, var(--vd-acc2))"></i>Time spent</span></div><div class="vd-kpi-val">' + (sm.sets ? esc(hm(sm.work)) : "—") + '</div><div class="vd-kpi-sub">' + (cl.length ? cl.length + " call" + (cl.length === 1 ? "" : "s") : "No calls") + "</div></article>" +
        '<article class="vd-kpi-card"><div class="vd-kpi-label"><span><i class="vd-kpi-dot" style="background:var(--h2, var(--vd-good))"></i>Sets</span></div><div class="vd-kpi-val">' + sm.sets + '</div><div class="vd-kpi-sub">' + (focus ? esc(focus.ticker) : (today ? "Tonight" : "Selected night")) + "</div></article>" +
        '<article class="vd-kpi-card hero-tat" data-tone="' + tone(sm.tat) + '"><div class="vd-kpi-label"><span>Average TAT</span></div><div class="vd-kpi-val">' + (sm.tat ? sm.tat.toFixed(2) + "<small>×</small>" : "—") + '</div><div class="vd-kpi-sub">' + esc(sm.tat ? toneLabel(sm.tat) : "Target ≤ " + TARGET + "×") + "</div></article>" +
      "</div>" +

      '<section class="vd-panel">' +
        '<div class="vd-panel-head"><h2>TAT per set</h2><span class="vd-meta">' + (focus ? esc(focus.ticker) + " · " : "") + "Target ≤ " + TARGET + "×</span></div>" +
        barsHtml +
      "</section>" +

      insightsHtml +
    "</div>";
  }

  /* ================= TAB 2: CALLS ================= */

  function renderSetDetails(c) {
    return '<div class="vd-sets-wrap">' + c.recs.map(function (r) {
      var f = r.files || [];
      var t = r.audioSec ? r.workSec / r.audioSec : 0;
      var durs = r.durs && r.durs.length === f.length ? r.durs : null;
      var chips = f.map(function (n, idx) {
        return '<span class="vd-fl"><b>#' + esc(n) + "</b>" + (durs ? " " + esc(mmss(durs[idx])) : "") + "</span>";
      }).join("");
      return '<div class="vd-set-card">' +
        '<div class="vd-set-top">' +
          '<span class="vd-set-id">' + esc(setLabel(r)) + "</span>" +
          '<span class="vd-meta">' + esc(timeIn(r.start, IST)) + (r.fixed ? " (adj)" : "") + " · " + f.length + " file" + (f.length === 1 ? "" : "s") + "</span>" +
          '<span class="vd-tag ' + tone(t) + '"><i></i>' + esc(xx(t)) + (r.live ? " · live" : "") + "</span>" +
        "</div>" +
        '<div class="vd-meta">Audio ' + esc(mmss(r.audioSec)) + " · Work " + esc(hm(r.workSec)) + "</div>" +
        (chips ? '<div class="vd-files">' + chips + "</div>" : "") +
      "</div>";
    }).join("") + "</div>";
  }

  function renderCallsListOnly(all, nights, idle) {
    var cur = workday(Date.now());
    var q = S.callFilter.trim().toLowerCase();
    var weeks = Math.max(1, Math.round((utcOf(weekOf(cur)) - utcOf(weekOf(nights[0]))) / 6048e5) + 1);
    S.weekOffset = Math.max(0, Math.min(weeks - 1, S.weekOffset || 0));
    var wk0 = shiftKey(weekOf(cur), -7 * S.weekOffset);
    var wk1 = shiftKey(wk0, 6);
    var from = wk0 < nights[0] ? nights[0] : wk0;

    var list = calls(all).filter(function (c) {
      if (c.day < nights[0]) return false;
      if (!q && (c.day < from || c.day > wk1)) return false;
      return !q || (c.ticker + " " + c.company + " " + c.event).toLowerCase().indexOf(q) >= 0;
    }).reverse();

    var wkAudio = 0;
    var wkWork = 0;
    list.forEach(function (c) { wkAudio += c.audio; wkWork += c.work; });

    var wkName = S.weekOffset === 0 ? "This week" : S.weekOffset === 1 ? "Last week" : "Week of " + fmtKey(wk0, { day: "numeric", month: "short" });
    var wkRange = fmtKey(from, { day: "numeric", month: "short" }) + " – " + fmtKey(wk1 > cur ? cur : wk1, { day: "numeric", month: "short" });

    var pagerHtml = q ? "" :
      '<div class="vd-week-pager">' +
        '<button type="button" class="vd-icon-btn" data-vd-cweek="1" aria-label="Previous week"' + (S.weekOffset >= weeks - 1 ? " disabled" : "") + ">" + ico("left") + "</button>" +
        '<div class="vd-week-meta"><b>' + esc(wkName) + "</b><span>" + esc(wkRange) + " · " + esc(shortMin(wkAudio)) + " · " + esc(hm(wkWork)) + "</span></div>" +
        '<button type="button" class="vd-icon-btn" data-vd-cweek="-1" aria-label="Next week"' + (S.weekOffset === 0 ? " disabled" : "") + ">" + ico("right") + "</button>" +
      "</div>";

    var byNight = [];
    var seen = {};
    list.forEach(function (c) {
      if (!seen[c.day]) { seen[c.day] = { day: c.day, calls: [] }; byNight.push(seen[c.day]); }
      seen[c.day].calls.push(c);
    });

    var groupsHtml = byNight.map(function (g) {
      var a = 0;
      var w = 0;
      var cs = 0;
      g.calls.forEach(function (c) { a += c.audio; w += c.work; cs += c.callSec; });
      var cardsHtml = g.calls.map(function (c) {
        var open = Boolean(S.expandedCalls[c.id]);
        var pct = c.callSec ? Math.min(100, (c.audio / c.callSec) * 100) : 0;
        return '<div class="vd-call-item' + (open ? " open" : "") + '">' +
          '<button type="button" class="vd-call-btn" data-vd-open-call="' + esc(c.id) + '" aria-expanded="' + open + '">' +
            '<div class="vd-call-top">' +
              '<div class="vd-call-id"><span class="vd-call-tk">' + esc(c.ticker) + '</span>' + (c.company ? '<span class="vd-call-co">' + esc(c.company) + "</span>" : "") + "</div>" +
              '<span class="vd-tag ' + tone(c.tat) + '"><i></i>' + esc(xx(c.tat)) + (c.live ? " · live" : " · " + toneLabel(c.tat)) + "</span>" +
              '<span class="vd-chev" aria-hidden="true"></span>' +
            "</div>" +
            (c.event ? '<div class="vd-call-ev">' + esc(c.event) + "</div>" : "") +
            '<div class="vd-call-metrics">' +
              "<span>" + c.sets + " set" + (c.sets === 1 ? "" : "s") + "</span>" +
              "<span><b>" + esc(shortMin(c.audio)) + "</b>" + (c.callSec ? " / " + esc(shortMin(c.callSec)) : " your audio") + "</span>" +
              "<span>" + esc(hm(c.work)) + " spent</span>" +
            "</div>" +
            (c.callSec ? '<span class="vd-sharebar"><i style="width:' + pct.toFixed(1) + '%"></i></span>' : "") +
          "</button>" +
          (open ? renderSetDetails(c) : "") +
        "</div>";
      }).join("");

      return '<div class="vd-night-grp" style="--gc:' + dayHue(g.day) + '">' +
        '<div class="vd-ng-head">' +
          "<b>" + esc(fmtKey(g.day, { weekday: "long", day: "numeric", month: "short" })) + "</b>" +
          "<span>" + g.calls.length + " call" + (g.calls.length === 1 ? "" : "s") + " · " + esc(shortMin(a)) + (cs ? " of " + esc(shortMin(cs)) : "") + " · " + esc(hm(w)) + " · " + esc(xx(a ? w / a : 0)) + (idle[g.day] >= 60 ? " · " + esc(hm(idle[g.day])) + " idle" : "") + "</span>" +
        "</div>" +
        cardsHtml +
      "</div>";
    }).join("");

    return pagerHtml +
      (list.length
        ? '<div class="vd-meta" style="margin-bottom:4px">' + list.length + " call" + (list.length === 1 ? "" : "s") + (q ? " matching" : "") + " · tap a call for sets</div>" + groupsHtml
        : '<div class="vd-empty">' + (q ? "No calls match <b>" + esc(S.callFilter) + "</b>." : "No calls recorded in this window yet.") + "</div>");
  }

  function renderCalls() {
    var all = records();
    var cur = workday(Date.now());
    var n = S.callsRange || 7;
    var nights = [];
    for (var i = n - 1; i >= 0; i--) nights.push(shiftKey(cur, -i));
    var idle = idleByNight(all);
    var per = {};
    nights.forEach(function (k) { per[k] = { audio: 0, work: 0, sets: 0, idle: idle[k] || 0 }; });
    all.forEach(function (r) {
      var k = workday(r.start);
      if (per[k]) {
        per[k].audio += r.audioSec || 0;
        per[k].work += r.workSec || 0;
        per[k].sets++;
      }
    });

    var maxA = Math.max(30 * 60, Math.max.apply(null, nights.map(function (k) { return per[k].audio; })));
    var step = niceStep(maxA / 60 / 4);
    var top = step * 4;
    var sel = S.selNight && per[S.selNight] ? S.selNight : (nights.slice().reverse().find(function (k) { return per[k].sets; }) || cur);
    var tot = nights.reduce(function (a, k) {
      a.audio += per[k].audio; a.work += per[k].work; a.sets += per[k].sets; a.idle += per[k].idle;
      return a;
    }, { audio: 0, work: 0, sets: 0, idle: 0 });

    var yAxis = "";
    for (var j = 0; j <= 4; j++) yAxis += "<span>" + (j * step) + "m</span>";

    var cols = nights.map(function (k, idx) {
      var p = per[k];
      var h = p.audio ? Math.max(4, (p.audio / 60 / top) * 100) : 0;
      var lab = n <= 7
        ? fmtKey(k, { weekday: "short" }).slice(0, 2)
        : n <= 31
          ? (idx === 0 || idx === nights.length - 1 || +k.slice(8, 10) % 5 === 0 ? +k.slice(8, 10) : "")
          : (k.slice(8, 10) === "01" ? fmtKey(k, { month: "short" }) : "");
      return '<button type="button" class="vd-col' + (k === sel ? " sel" : "") + (p.audio ? " has" : "") + '" data-vd-night="' + k + '" style="--gc:' + dayHue(k) + '" aria-label="' + esc(fmtKey(k, { day: "numeric", month: "short" }) + " " + mins(p.audio)) + '">' +
        '<span class="vd-col-bar" style="height:' + (p.audio ? h.toFixed(1) + "%" : "4px") + '"></span>' +
        (lab ? '<span class="vd-col-lbl">' + esc(lab) + "</span>" : "") +
      "</button>";
    }).join("");

    var selP = per[sel];
    var flagHtml = selP ?
      '<div class="vd-flag-card" style="--gc:' + dayHue(sel) + '">' +
        '<div class="vd-flag-title"><i></i><span>' + esc(fmtKey(sel, { weekday: "short", day: "numeric", month: "short" })) + "</span></div>" +
        '<div class="vd-meta">' + (selP.audio ? esc(mins(selP.audio)) + " · " + selP.sets + " set" + (selP.sets === 1 ? "" : "s") + " · " + esc(xx(selP.work / selP.audio)) : "No audio recorded") + (selP.idle >= 60 ? " · " + esc(hm(selP.idle)) + " idle" : "") + "</div>" +
      "</div>" : "";

    return '<div class="vd-stack">' +
      '<section class="vd-panel">' +
        '<div class="vd-panel-head">' +
          '<div><h2>Your audio per night</h2><div class="vd-meta">' + esc(hrs(tot.audio)) + " · " + esc(hm(tot.work)) + " spent · " + esc(xx(tot.audio ? tot.work / tot.audio : 0)) + "</div></div>" +
          '<div class="vd-seg" role="group" aria-label="Range">' +
            [7, 30, 90].map(function (r) {
              return '<button type="button" data-vd-range="' + r + '" aria-pressed="' + (r === n) + '">' + (r === 7 ? "7d" : r === 30 ? "1m" : "3m") + "</button>";
            }).join("") +
          "</div>" +
        "</div>" +
        '<div class="vd-growth">' +
          '<div class="vd-yaxis">' + yAxis + "</div>" +
          '<div class="vd-plot' + (n <= 7 ? " wide-gap" : "") + '">' + cols + "</div>" +
        "</div>" +
        flagHtml +
      "</section>" +

      '<section class="vd-panel">' +
        '<div class="vd-panel-head"><h2>Calls</h2></div>' +
        '<div class="vd-search-wrap">' +
          ico("search") +
          '<input type="search" id="vd-call-search" placeholder="Filter ticker, company or event…" value="' + esc(S.callFilter) + '" aria-label="Filter calls">' +
          (S.callFilter ? '<button type="button" class="vd-search-clear" data-vd-clear-search aria-label="Clear filter">' + ico("x") + "</button>" : "") +
        "</div>" +
        '<div id="vd-calls-list-wrap">' + renderCallsListOnly(all, nights, idle) + "</div>" +
      "</section>" +
    "</div>";
  }

  /* ================= TAB 3: MONTH ================= */

  function monthAgg(all, mon, uptoDay) {
    var recs = all.filter(function (r) {
      var k = workday(r.start);
      return k.slice(0, 7) === mon && (!uptoDay || +k.slice(8, 10) <= uptoDay);
    });
    var per = {};
    recs.forEach(function (r) {
      var k = workday(r.start);
      var p = per[k] || (per[k] = { audio: 0, work: 0, sets: 0, recs: [] });
      p.audio += r.audioSec || 0;
      p.work += r.workSec || 0;
      p.sets++;
      p.recs.push(r);
    });
    var pace = { good: 0, ok: 0, over: 0 };
    recs.forEach(function (r) {
      var t = r.audioSec ? r.workSec / r.audioSec : 0;
      if (t) pace[tone(t)]++;
    });
    return { recs: recs, per: per, sm: sums(recs), nights: Object.keys(per).length, calls: calls(recs), pace: pace };
  }

  function deltaBadge(a, b, lowerBetter) {
    if (!b || !a) return "";
    var d = ((a - b) / b) * 100;
    if (!isFinite(d)) return "";
    if (Math.abs(d) < 0.5) return '<span class="vd-tag">±0%</span>';
    var better = lowerBetter ? d < 0 : d > 0;
    return '<span class="vd-tag ' + (better ? "good" : "over") + '"><i></i>' + (d > 0 ? "+" : "") + Math.round(d) + "%</span>";
  }

  function renderDonutSvg(partsList) {
    var live = partsList.filter(function (p) { return p.n; });
    var tot = live.reduce(function (a, p) { return a + p.n; }, 0);
    if (!tot) {
      return '<div class="vd-empty" style="text-align:center">No sets recorded this month.</div>';
    }
    var max = Math.max.apply(null, live.map(function (p) { return p.n; }).concat([1]));
    var cx = 100;
    var cy = 100;
    var r0 = 26;
    var gap = live.length > 1 ? 0.03 : 0;
    var a = -Math.PI / 2;
    var defs = "";
    var wedges = "";
    var chips = "";
    function pt(r, t) { return (cx + r * Math.cos(t)).toFixed(2) + " " + (cy + r * Math.sin(t)).toFixed(2); }

    partsList.forEach(function (p, i) {
      if (!p.n) return;
      var sweep = Math.min((p.n / tot) * Math.PI * 2, Math.PI * 2 - 0.002);
      var a0 = a + gap / 2;
      var a1 = a + sweep - gap / 2;
      var r1 = 50 + 34 * Math.pow(p.n / max, 1.6);
      var big = a1 - a0 > Math.PI ? 1 : 0;
      var mid = (a0 + a1) / 2;
      defs += '<radialGradient id="vd-pg' + i + '" gradientUnits="userSpaceOnUse" cx="' + cx + '" cy="' + cy + '" r="' + r1.toFixed(1) + '">' +
        '<stop offset=".35" style="stop-color:color-mix(in srgb,' + p.c + ' 35%,#0b0c0f)"/>' +
        '<stop offset=".85" style="stop-color:' + p.c + '"/>' +
        '<stop offset="1" style="stop-color:color-mix(in srgb,' + p.c + ' 80%,#fff)"/></radialGradient>';
      wedges += '<path fill="url(#vd-pg' + i + ')" d="M' + pt(r1, a0) + "A" + r1.toFixed(1) + " " + r1.toFixed(1) + " 0 " + big + " 1 " + pt(r1, a1) +
        "L" + pt(r0, a1) + "A" + r0 + " " + r0 + " 0 " + big + " 0 " + pt(r0, a0) + 'Z"/>';
      var pct = Math.round((p.n / tot) * 100);
      var cr = r1 + 14;
      chips += '<span class="vd-pchip" style="left:' + (((cx + cr * Math.cos(mid) + 30) / 2.6)).toFixed(1) + "%;top:" + (((cy + cr * Math.sin(mid) + 30) / 2.6)).toFixed(1) + '%"><b>' + pct + "%</b><small>" + esc(p.l) + "</small></span>";
      a += (p.n / tot) * Math.PI * 2;
    });

    return '<div class="vd-donut-box">' +
      '<svg viewBox="-30 -30 260 260" class="vd-donut" aria-hidden="true">' +
        "<defs>" + defs + "</defs>" +
        '<circle class="orbit" cx="100" cy="100" r="94"/>' +
        '<circle cx="100" cy="100" r="60" fill="rgba(255,255,255,.03)"/>' +
        "<g>" + wedges + "</g>" +
        '<circle class="hub" cx="100" cy="100" r="' + (r0 - 2) + '"/>' +
      "</svg>" + chips +
    "</div>";
  }

  function renderMonth() {
    var all = records();
    var l = ledger();
    var cur = workday(Date.now());
    if (!S.monthDate) S.monthDate = cur.slice(0, 7);
    var mon = S.monthDate;
    var y = +mon.slice(0, 4);
    var m = +mon.slice(5, 7);
    var nDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
    var pd = new Date(Date.UTC(y, m - 2, 1));
    var prev = pd.getUTCFullYear() + "-" + pad2(pd.getUTCMonth() + 1);
    var isCur = mon === cur.slice(0, 7);
    var upto = isCur ? +cur.slice(8, 10) : 0;
    var A = monthAgg(all, mon);
    var P = monthAgg(all, prev, upto);

    var keys = [];
    for (var d = 1; d <= nDays; d++) keys.push(key(y, m, d));
    var monName = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
    var prevName = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(pd);
    var firstMon = all.length ? workday(all.reduce(function (a, r) { return Math.min(a, r.start); }, Infinity)).slice(0, 7) : mon;

    var sel = S.monSel && S.monSel.slice(0, 7) === mon ? S.monSel : (keys.slice().reverse().find(function (k) { return A.per[k]; }) || null);
    var maxA = Math.max(30 * 60, Math.max.apply(null, keys.map(function (k) { return A.per[k] ? A.per[k].audio : 0; })));
    var step = niceStep(maxA / 60 / 4);
    var top = step * 4;
    var yAxis = "";
    for (var j = 0; j <= 4; j++) yAxis += "<span>" + (j * step) + "m</span>";

    var cols = keys.map(function (k) {
      var p = A.per[k];
      var h = p ? Math.max(4, (p.audio / 60 / top) * 100) : 0;
      var dn = +k.slice(8, 10);
      return '<button type="button" class="vd-col' + (k === sel ? " sel" : "") + (p ? " has" : "") + '" data-vd-mnight="' + k + '" style="--gc:' + dayHue(k) + '" aria-label="' + esc(fmtKey(k, { day: "numeric", month: "short" })) + '">' +
        '<span class="vd-col-bar" style="height:' + (p ? h.toFixed(1) + "%" : "4px") + '"></span>' +
        (dn === 1 || dn % 5 === 0 ? '<span class="vd-col-lbl">' + dn + "</span>" : "") +
      "</button>";
    }).join("");

    /* Heat calendar */
    var first = Date.UTC(y, m - 1, 1);
    var off = (new Date(first).getUTCDay() + 6) % 7;
    var heatCells = ["M", "T", "W", "T", "F", "S", "S"].map(function (w) { return '<div class="vd-wd">' + w + "</div>"; }).join("");
    for (var i = 0; i < off; i++) heatCells += '<div class="vd-day out"></div>';
    keys.forEach(function (k) {
      var p = A.per[k];
      var rec = l.days[k];
      var cls = ["vd-day", "heat"];
      var wd = weekday(k);
      if (p) cls.push("has");
      if (wd === 0 || wd === 6) cls.push("we");
      if (rec) cls.push(rec.type === "paid_leave" ? "paid" : rec.type === "personal_leave" ? "unpaid" : "hol");
      if (k === sel) cls.push("picked");
      if (k === cur) cls.push("today");
      var alpha = p ? (0.18 + 0.64 * Math.min(1, p.audio / maxA)) : 0;
      heatCells += '<button type="button" class="' + cls.join(" ") + '" data-vd-mnight="' + k + '"' + (p ? ' style="--heat:' + alpha.toFixed(2) + '"' : "") + ">" +
        "<b>" + (+k.slice(8, 10)) + "</b>" + (p ? "<small>" + Math.round(p.audio / 60) + "m</small>" : "") +
      "</button>";
    });
    var tail = (off + nDays) % 7;
    if (tail) for (var t2 = tail; t2 < 7; t2++) heatCells += '<div class="vd-day out"></div>';

    var selSummaryHtml = "";
    if (sel) {
      var sp = A.per[sel];
      var sRec = l.days[sel];
      var sNote = sp
        ? esc(mins(sp.audio)) + " · " + sp.sets + " set" + (sp.sets === 1 ? "" : "s") + " · " + esc(xx(sp.work / sp.audio))
        : (sRec ? esc(TYPE_LABELS[sRec.type] || sRec.type) + (sRec.label && sRec.label !== TYPE_LABELS[sRec.type] ? " — " + esc(sRec.label) : "") : "No sets recorded");
      selSummaryHtml = '<div class="vd-day-summary">' +
        '<div><b>' + esc(fmtKey(sel, { weekday: "short", day: "numeric", month: "short" })) + '</b><div class="vd-meta">' + sNote + "</div></div>" +
        (sp ? '<button type="button" class="vd-btn sm primary" data-vd-open-night="' + sel + '">Overview</button>' : "") +
      "</div>";
    }

    var nights = Object.keys(A.per).sort().reverse();
    var bestNight = nights.slice().sort(function (a, b) { return A.per[b].audio - A.per[a].audio; })[0];
    var withinPct = A.recs.length ? Math.round(((A.pace.good + A.pace.ok) / A.recs.length) * 100) : 0;
    var partsList = [
      { n: A.pace.good, c: "var(--vd-good)", l: "Under " + GOOD + "×" },
      { n: A.pace.ok, c: "var(--vd-warn)", l: GOOD + "–" + TARGET + "×" },
      { n: A.pace.over, c: "var(--vd-bad)", l: "Over " + TARGET + "×" }
    ];

    var nightsHtml = nights.length
      ? nights.map(function (k) {
        var p = A.per[k];
        var cc = calls(p.recs).length;
        var t = p.audio ? p.work / p.audio : 0;
        return '<button type="button" class="vd-night-row' + (k === sel ? " picked" : "") + '" data-vd-open-night="' + k + '">' +
          '<div><b>' + esc(fmtKey(k, { weekday: "short", day: "2-digit", month: "short" })) + '</b><div class="vd-meta">' + cc + " call" + (cc === 1 ? "" : "s") + " · " + p.sets + " set" + (p.sets === 1 ? "" : "s") + " · " + esc(mins(p.audio)) + "</div></div>" +
          '<div style="display:flex;align-items:center;gap:8px"><span class="vd-tag ' + tone(t) + '"><i></i>' + esc(xx(t)) + '</span><span class="vd-chev" style="transform:rotate(-45deg)"></span></div>' +
        "</button>";
      }).join("")
      : '<div class="vd-empty">Nights you work show up here once the HUD times a set.</div>';

    return '<div class="vd-stack">' +
      '<section class="vd-panel vd-hero">' +
        '<div class="vd-day-nav" style="margin-top:0;padding-top:0;border-top:0">' +
          '<button type="button" class="vd-icon-btn" data-vd-mon="-1" aria-label="Previous month"' + (mon <= firstMon ? " disabled" : "") + ">" + ico("left") + "</button>" +
          '<div class="vd-day-center"><b>' + esc(monName) + '</b><span>' + (A.nights ? A.nights + " night" + (A.nights === 1 ? "" : "s") + (bestNight ? " · best " + esc(fmtKey(bestNight, { day: "numeric", month: "short" })) : "") : "No nights recorded") + "</span></div>" +
          '<button type="button" class="vd-icon-btn" data-vd-mon="1" aria-label="Next month"' + (isCur ? " disabled" : "") + ">" + ico("right") + "</button>" +
        "</div>" +
      "</section>" +

      '<div class="vd-kpi-grid">' +
        '<article class="vd-kpi-card"><div class="vd-kpi-label"><span><i class="vd-kpi-dot" style="background:var(--h1, var(--vd-acc))"></i>Nights</span></div><div class="vd-kpi-val">' + A.nights + deltaBadge(A.nights, P.nights) + "</div></article>" +
        '<article class="vd-kpi-card"><div class="vd-kpi-label"><span><i class="vd-kpi-dot" style="background:var(--h4, var(--vd-acc2))"></i>Calls</span></div><div class="vd-kpi-val">' + A.calls.length + deltaBadge(A.calls.length, P.calls.length) + "</div></article>" +
        '<article class="vd-kpi-card"><div class="vd-kpi-label"><span><i class="vd-kpi-dot" style="background:var(--h2, var(--vd-good))"></i>Your audio</span></div><div class="vd-kpi-val">' + esc(hrs(A.sm.audio)) + deltaBadge(A.sm.audio, P.sm.audio) + "</div></article>" +
        '<article class="vd-kpi-card"><div class="vd-kpi-label"><span><i class="vd-kpi-dot" style="background:var(--h3, var(--vd-warn))"></i>Time spent</span></div><div class="vd-kpi-val">' + esc(hrs(A.sm.work)) + deltaBadge(A.sm.work, P.sm.work) + "</div></article>" +
        '<article class="vd-kpi-card span-2 hero-tat" data-tone="' + tone(A.sm.tat) + '"><div class="vd-kpi-label"><span>Average TAT</span></div><div class="vd-kpi-val">' + (A.sm.tat ? A.sm.tat.toFixed(2) + "<small>×</small>" : "—") + deltaBadge(A.sm.tat, P.sm.tat, true) + "</div></article>" +
      "</div>" +
      (P.recs.length ? '<div class="vd-meta" style="padding:0 4px">Deltas compare with ' + esc(prevName) + (upto ? " 1–" + upto : "") + ". Lower TAT is better.</div>" : "") +

      '<section class="vd-panel">' +
        '<div class="vd-panel-head"><h2>Audio per night</h2><span class="vd-meta">' + esc(hrs(A.sm.audio)) + "</span></div>" +
        '<div class="vd-growth"><div class="vd-yaxis">' + yAxis + '</div><div class="vd-plot">' + cols + "</div></div>" +
      "</section>" +

      '<section class="vd-panel">' +
        '<div class="vd-panel-head"><h2>Month at a glance</h2></div>' +
        '<div class="vd-cal-grid">' + heatCells + "</div>" +
        '<div class="vd-legend"><span><i class="l-heat"></i>More audio</span><span><i class="l-paid"></i>Paid</span><span><i class="l-unpaid"></i>Unpaid</span><span><i class="l-hol"></i>Holiday / OT</span></div>' +
        selSummaryHtml +
      "</section>" +

      '<section class="vd-panel">' +
        '<div class="vd-panel-head"><h2>Pace</h2><span class="vd-meta">' + A.recs.length + " sets" + (A.recs.length ? " · " + withinPct + "% ≤ " + TARGET + "×" : "") + "</span></div>" +
        renderDonutSvg(partsList) +
        '<ul class="vd-pace-legend">' + partsList.map(function (p) {
          return '<li><i style="background:' + p.c + '"></i>' + esc(p.l) + "<b>" + p.n + "</b><span>" + (A.recs.length ? Math.round((p.n / A.recs.length) * 100) : 0) + "%</span></li>";
        }).join("") + "</ul>" +
        (A.nights ? '<dl class="vd-mini-3"><div><dt>Per night</dt><dd>' + esc(shortMin(A.sm.audio / A.nights)) + "</dd></div><div><dt>Sets / night</dt><dd>" + (A.recs.length / A.nights).toFixed(1) + "</dd></div><div><dt>Biggest night</dt><dd>" + esc(bestNight ? fmtKey(bestNight, { day: "numeric", month: "short" }) : "—") + "</dd></div></dl>" : "") +
      "</section>" +

      '<section class="vd-panel">' +
        '<div class="vd-panel-head"><h2>Nights</h2><span class="vd-meta">Tap to open in Overview</span></div>' +
        nightsHtml +
      "</section>" +
    "</div>";
  }

  /* ================= TAB 4: SEASON ================= */

  function renderSeasonCalendar(l, s, worked) {
    var mon = S.seasonCalMonth || s.today.slice(0, 7);
    var y = +mon.slice(0, 4);
    var m = +mon.slice(5, 7);
    var cfg = l.seasonConfig;
    var first = Date.UTC(y, m - 1, 1);
    var off = (new Date(first).getUTCDay() + 6) % 7;
    var start = first - off * 864e5;
    var title = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(first));

    var cells = ["M", "T", "W", "T", "F", "S", "S"].map(function (d) { return '<div class="vd-wd">' + d + "</div>"; }).join("");
    for (var i = 0; i < 42; i++) {
      var dt = new Date(start + i * 864e5);
      var k = key(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
      var out = dt.getUTCMonth() !== m - 1;
      if (out && i >= 35) break;
      var rec = l.days[k];
      var cls = ["vd-day"];
      if (out) {
        cls.push("out");
      } else {
        if (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) cls.push("we");
        if (s.valid && k >= cfg.start && k <= cfg.end) {
          cls.push("ss");
          if (k === cfg.start || k === cfg.end) cls.push("edge");
        }
        if (k === cfg.next) cls.push("next");
        if (rec) cls.push(rec.type === "paid_leave" ? "paid" : rec.type === "personal_leave" ? "unpaid" : "hol");
        if (worked.has(k)) cls.push("worked");
        if (k === s.today) cls.push("today");
      }
      cells += '<div class="' + cls.join(" ") + '">' + (out ? "" : dt.getUTCDate()) + "</div>";
    }

    return '<div class="vd-cal-head">' +
      '<button type="button" class="vd-icon-btn" data-vd-smonth="-1" aria-label="Previous month">' + ico("left") + "</button>" +
      "<h3>" + esc(title) + "</h3>" +
      '<button type="button" class="vd-icon-btn" data-vd-smonth="1" aria-label="Next month">' + ico("right") + "</button>" +
    "</div>" +
    '<div class="vd-cal-grid">' + cells + "</div>" +
    '<div class="vd-legend"><span><i class="l-ss"></i>Season</span><span><i class="l-paid"></i>Paid</span><span><i class="l-unpaid"></i>Unpaid</span><span><i class="l-hol"></i>Hol / OT</span><span><i class="l-next"></i>Next</span><span><i class="l-w"></i>Worked</span></div>';
  }

  function renderSeason() {
    var l = ledger();
    syncDraftsWithLedger(l);
    var s = season(l);
    var cfg = l.seasonConfig;
    var all = records();
    var worked = new Set(all.map(function (r) { return workday(r.start); }));
    if (!S.seasonCalMonth) S.seasonCalMonth = s.today.slice(0, 7);

    var inSeason = s.valid ? all.filter(function (r) { var k = workday(r.start); return k >= cfg.start && k <= cfg.end; }) : [];
    var ss = sums(inSeason);
    var cs = calls(inSeason);
    var nights = {};
    inSeason.forEach(function (r) { var k = workday(r.start); nights[k] = (nights[k] || 0) + (r.audioSec || 0); });
    var workedCount = Object.keys(nights).length;

    var dl = function (k, y) { return fmtKey(k, { weekday: "short", day: "numeric", month: "short", year: y ? "numeric" : undefined }); };
    var chip, headline, unit, detail;
    if (s.phase === "unset") {
      chip = ["", "Configure season"];
      headline = "—";
      unit = "Set your season dates below";
      detail = "Workdays count Mon–Fri, minus recorded leave or public holidays.";
    } else if (s.phase === "upcoming") {
      chip = ["soon", "Upcoming"];
      headline = s.until;
      unit = "day" + (s.until === 1 ? "" : "s") + " until start";
      detail = s.total + " workdays from " + dl(cfg.start) + " to " + dl(cfg.end, true);
    } else if (s.phase === "active") {
      chip = ["on", "Season active"];
      headline = s.left;
      unit = "workday" + (s.left === 1 ? "" : "s") + " left (today incl.)";
      detail = s.done + " of " + s.total + " done · ends " + dl(cfg.end);
    } else if (s.phase === "stale") {
      chip = ["soon", "Configure season"];
      headline = "—";
      unit = "Next season began " + dl(cfg.next);
      detail = "Update season dates below to track the current season.";
    } else if (isKey(cfg.next)) {
      chip = ["off", "Complete"];
      headline = s.untilNext;
      unit = "day" + (s.untilNext === 1 ? "" : "s") + " until next season";
      detail = "Next starts " + dl(cfg.next, true) + " · ended " + dl(cfg.end);
    } else {
      chip = ["off", "Complete"];
      headline = "—";
      unit = "Season complete";
      detail = "Ended " + dl(cfg.end, true) + ". Add next season dates below.";
    }

    var tickHtml = "";
    var tickLbl = "Elapsed";
    var tickPct = s.pct;
    if (s.phase === "complete" && s.gap) {
      tickLbl = "Break";
      tickPct = s.breakPct;
      for (var c0 = shiftKey(cfg.end, 1); c0 < cfg.next; c0 = shiftKey(c0, 1)) {
        tickHtml += '<i class="' + (c0 < s.today ? "d" : c0 === s.today ? "t" : "") + '"></i>';
      }
    } else if (s.valid) {
      for (var c = cfg.start; c <= cfg.end; c = shiftKey(c, 1)) {
        var d = l.days[c];
        if (isWorking(c, l)) tickHtml += '<i class="' + (c < s.today ? "d" : c === s.today ? "t" : "") + '"></i>';
        else if (d && weekday(c) % 6 !== 0) tickHtml += '<i class="l"></i>';
      }
    }

    var sDraft = S.drafts.season || cfg;
    var shDraft = S.drafts.shift || l.shift;
    var paired = isAdminPaired();
    var seasonOpen = S.openEditors.season != null ? S.openEditors.season : !s.valid;
    var shiftOpen = Boolean(S.openEditors.shift);

    return '<div class="vd-stack">' +
      '<section class="vd-panel vd-hero">' +
        '<div class="vd-panel-head">' +
          '<span class="vd-status-chip ' + chip[0] + '"><i></i>' + esc(chip[1]) + "</span>" +
          '<span class="vd-meta">' + (s.valid ? esc(fmtKey(cfg.start, { day: "numeric", month: "short" }) + " – " + fmtKey(cfg.end, { day: "numeric", month: "short", year: "numeric" })) : "Not set") + " · " + esc(cfg.timeZone) + "</span>" +
        "</div>" +
        '<div class="vd-stat-big"><b>' + esc(headline) + "</b><span>" + esc(unit) + "</span></div>" +
        '<div class="vd-meta" style="margin-top:6px">' + esc(detail) + "</div>" +
        (s.valid ? '<div class="vd-progress-box">' +
          '<div class="vd-progress-head"><span>' + esc(tickLbl) + (s.breaks ? " · " + s.breaks + " break" + (s.breaks === 1 ? "" : "s") : "") + "</span><b>" + Math.round(tickPct) + "%</b></div>" +
          '<div class="vd-progress-bar"><i style="width:' + Math.min(100, Math.max(0, tickPct)).toFixed(1) + '%"></i></div>' +
          (tickHtml ? '<div class="vd-ticks">' + tickHtml + "</div>" : "") +
        "</div>" : "") +
        '<div class="vd-kv-grid">' +
          '<div class="vd-kv-item"><span>Total nights</span><b>' + (s.valid ? s.total : "—") + "</b></div>" +
          '<div class="vd-kv-item"><span>Worked</span><b>' + workedCount + "</b></div>" +
          '<div class="vd-kv-item"><span>Calls</span><b>' + cs.length + "</b></div>" +
          '<div class="vd-kv-item"><span>Your audio</span><b>' + (ss.audio ? esc(hrs(ss.audio)) : "0 min") + "</b></div>" +
          '<div class="vd-kv-item"><span>Sets</span><b>' + ss.sets + "</b></div>" +
          '<div class="vd-kv-item"><span>Avg TAT</span><b>' + esc(xx(ss.tat)) + "</b></div>" +
        "</div>" +
      "</section>" +

      '<section class="vd-panel">' + renderSeasonCalendar(l, s, worked) + "</section>" +

      '<section class="vd-panel">' +
        '<details class="vd-fold" data-vd-details="season"' + (seasonOpen ? " open" : "") + ">" +
          '<summary><div><h2 style="margin:0;font-size:16px">Season dates</h2><div class="vd-meta">' + (s.valid ? esc(dl(cfg.start) + " – " + dl(cfg.end, true)) : "Not set") + '</div></div><span class="vd-chev"></span></summary>' +
          (paired
            ? '<form data-vd-form="season" class="vd-form-grid">' +
                '<div class="vd-form-2">' +
                  '<label>Starts<input type="date" name="start" value="' + esc(sDraft.start || "") + '" data-vd-draft="season.start"></label>' +
                  '<label>Ends<input type="date" name="end" value="' + esc(sDraft.end || "") + '" data-vd-draft="season.end"></label>' +
                "</div>" +
                '<div class="vd-form-2">' +
                  '<label>Target / Next start<input type="date" name="next" value="' + esc(sDraft.next || "") + '" data-vd-draft="season.next"></label>' +
                  '<label>Time zone<select name="timeZone" data-vd-draft="season.timeZone"><option value="IST"' + (sDraft.timeZone !== "ET" ? " selected" : "") + '>IST · India</option><option value="ET"' + (sDraft.timeZone === "ET" ? " selected" : "") + ">ET · New York</option></select></label>" +
                "</div>" +
                '<button type="submit" class="vd-btn primary">Save season</button>' +
                renderCommandFeedback() +
              "</form>"
            : renderUnlockBox("edit season dates")) +
        "</details>" +
      "</section>" +

      '<section class="vd-panel">' +
        '<details class="vd-fold" data-vd-details="shift"' + (shiftOpen ? " open" : "") + ">" +
          '<summary><div><h2 style="margin:0;font-size:16px">Shift hours</h2><div class="vd-meta">' + esc(shiftLabel(l)) + '</div></div><span class="vd-chev"></span></summary>' +
          (paired
            ? '<form data-vd-form="shift" class="vd-form-grid">' +
                '<div class="vd-form-2">' +
                  '<label>Starts (IST)<input type="time" name="start" value="' + esc(shDraft.start || "18:30") + '" data-vd-draft="shift.start"></label>' +
                  '<label>Ends (IST)<input type="time" name="end" value="' + esc(shDraft.end || "04:00") + '" data-vd-draft="shift.end"></label>' +
                "</div>" +
                '<button type="submit" class="vd-btn primary">Save shift</button>' +
                renderCommandFeedback() +
              "</form>"
            : renderUnlockBox("update shift hours")) +
        "</details>" +
      "</section>" +
    "</div>";
  }

  /* ================= TAB 5: LEAVE ================= */

  function renderCycleStrip(l, b, today) {
    if (!b.cycleStart) {
      return '<section class="vd-panel"><div class="vd-panel-head"><h2>This cycle</h2></div><div class="vd-empty">Set your contract start date below to track monthly accrual.</div></section>';
    }
    var cs = b.cycleStart;
    var y = +cs.slice(0, 4);
    var m = +cs.slice(5, 7);
    var monthsData = [];
    for (var i = 0; i < 12; i++) {
      var d = new Date(Date.UTC(y, m - 1 + i, 1));
      var mk = d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1);
      var paid = 0;
      var unpaid = 0;
      var hol = 0;
      var ot = 0;
      Object.keys(l.days).forEach(function (k) {
        if (k.slice(0, 7) === mk && k >= cs && k <= b.cycleEnd) {
          var t = l.days[k].type;
          if (t === "paid_leave") paid++;
          else if (t === "personal_leave") unpaid++;
          else if (t === "public_holiday") hol++;
          else if (t === "overtime") ot++;
        }
      });
      monthsData.push({ mk: mk, paid: paid, unpaid: unpaid, hol: hol, ot: ot, d: d });
    }

    var curMk = today.slice(0, 7);
    var cells = monthsData.map(function (x) {
      var dots = "";
      for (var p = 0; p < Math.min(4, x.paid); p++) dots += '<i class="p"></i>';
      for (var u = 0; u < Math.min(4, x.unpaid); u++) dots += '<i class="u"></i>';
      for (var h = 0; h < Math.min(3, x.hol); h++) dots += '<i class="h"></i>';
      for (var o = 0; o < Math.min(3, x.ot); o++) dots += '<i class="o"></i>';
      var isNow = x.mk === curMk;
      var isFut = x.mk > curMk;
      var isSel = S.cycleSelMonth === x.mk;
      var monShort = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(x.d);
      return '<button type="button" class="vd-cm' + (isNow ? " now" : "") + (isFut ? " fut" : "") + (isSel ? " sel" : "") + '" data-vd-cycle-mon="' + x.mk + '">' +
        '<div class="dots">' + dots + "</div>" +
        "<span>" + esc(monShort) + "</span>" +
      "</button>";
    }).join("");

    var selInfo = "";
    if (S.cycleSelMonth) {
      var found = monthsData.filter(function (x) { return x.mk === S.cycleSelMonth; })[0];
      if (found) {
        var fullName = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(found.d);
        var partsTxt = [];
        if (found.paid) partsTxt.push(found.paid + " paid");
        if (found.unpaid) partsTxt.push(found.unpaid + " unpaid");
        if (found.hol) partsTxt.push(found.hol + " holiday");
        if (found.ot) partsTxt.push(found.ot + " overtime");
        selInfo = '<div class="vd-meta" style="margin-top:10px"><b>' + esc(fullName) + ":</b> " + (partsTxt.length ? esc(partsTxt.join(" · ")) : "No entries") + "</div>";
      }
    }

    return '<section class="vd-panel">' +
      '<div class="vd-panel-head"><h2>This cycle</h2><span class="vd-meta">' + esc(fmtKey(b.cycleStart, { day: "numeric", month: "short" }) + " – " + fmtKey(b.cycleEnd, { day: "numeric", month: "short", year: "numeric" })) + "</span></div>" +
      '<div class="vd-cycle-grid">' + cells + "</div>" +
      selInfo +
      '<div class="vd-legend"><span><i class="l-dp"></i>Paid</span><span><i class="l-du"></i>Unpaid</span><span><i class="l-hol"></i>Holiday</span></div>' +
    "</section>";
  }

  function renderLeave() {
    var l = ledger();
    syncDraftsWithLedger(l);
    var b = leaveBalance(l);
    var today = dateIn(Date.now(), IST);
    if (!S.drafts.leave.date) S.drafts.leave.date = today;

    var entries = Object.keys(l.days).sort().reverse().map(function (k) { return [k, l.days[k]]; });
    var taken = entries.filter(function (e) { return e[0] <= today; });
    var paidAll = taken.filter(function (e) { return e[1].type === "paid_leave"; }).length;
    var unpaidAll = taken.filter(function (e) { return e[1].type === "personal_leave"; }).length;
    var holAll = entries.filter(function (e) { return e[1].type === "public_holiday"; }).length;
    var otAll = entries.filter(function (e) { return e[1].type === "overtime"; }).length;
    var fmtN = function (n) { return Number.isInteger(n) ? String(n) : n.toFixed(1); };

    var paired = isAdminPaired();
    var ld = S.drafts.leave;
    var cd = S.drafts.contract || l.profile;
    var contractOpen = Boolean(S.openEditors.contract);

    var addLeaveBody = paired
      ? '<form data-vd-form="leave" class="vd-form-grid">' +
          '<div class="vd-type-pills" role="group" aria-label="Leave type">' +
            [
              ["paid_leave", "Paid leave"],
              ["personal_leave", "Unpaid leave"],
              ["public_holiday", "Public holiday"],
              ["overtime", "Overtime"]
            ].map(function (pair) {
              return '<button type="button" class="vd-type-pill" data-t="' + pair[0] + '" data-vd-leave-type="' + pair[0] + '" aria-pressed="' + (ld.type === pair[0]) + '"><i></i><span>' + esc(pair[1]) + "</span></button>";
            }).join("") +
          "</div>" +
          '<label>Date<input type="date" name="date" value="' + esc(ld.date || today) + '" required data-vd-draft="leave.date"></label>' +
          '<label>Note<input type="text" name="note" maxlength="120" placeholder="Note (optional)" value="' + esc(ld.label || "") + '" data-vd-draft="leave.label"></label>' +
          '<button type="submit" class="vd-btn primary">' + ico("plus") + "Add entry</button>" +
          renderCommandFeedback() +
        "</form>"
      : renderUnlockBox("add or delete leave days");

    var entriesHtml = entries.length
      ? entries.map(function (e) {
        var k = e[0];
        var d = e[1];
        var tCls = d.type === "paid_leave" ? "paid" : d.type === "personal_leave" ? "unpaid" : "hol";
        var note = d.label && d.label !== TYPE_LABELS[d.type] ? d.label : "";
        return '<div class="vd-leave-row">' +
          '<div class="vd-leave-top">' +
            '<div style="min-width:0">' +
              '<div style="font-size:14.5px;font-weight:550">' + esc(fmtKey(k, { weekday: "short", day: "2-digit", month: "short", year: "numeric" })) +
                (k > today ? ' <span class="vd-tag" style="margin-left:4px">upcoming</span>' : "") + "</div>" +
              '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:4px">' +
                '<span class="vd-tag ' + tCls + '"><i></i>' + esc(TYPE_LABELS[d.type] || d.type) + "</span>" +
                (note ? '<span class="vd-meta" style="overflow-wrap:anywhere">' + esc(note) + "</span>" : "") +
              "</div>" +
            "</div>" +
            '<button type="button" class="vd-icon-btn" data-vd-del-ask="' + k + '" aria-label="Move ' + k + ' to deletion history">' + ico("trash") + "</button>" +
          "</div>" +
        "</div>";
      }).join("")
      : '<div class="vd-empty">No leave recorded yet. Add days above.</div>';

    var delHistory = (l.deletionHistory || []).slice().reverse();
    var delHistoryOpen = Boolean(S.openEditors.delhistory);
    var delHistoryRows = delHistory.length
      ? delHistory.map(function (item) {
        var hk = item.day || "";
        var tCls = item.type === "paid_leave" ? "paid" : item.type === "personal_leave" ? "unpaid" : "hol";
        var note = item.label && item.label !== TYPE_LABELS[item.type] ? item.label : "";
        var movedAt = item.deletedAt ? dateIn(item.deletedAt, IST) + " · " + timeIn(item.deletedAt, IST) : "";
        return '<div class="vd-leave-row">' +
          '<div class="vd-leave-top">' +
            '<div style="min-width:0">' +
              '<div style="font-size:14px;font-weight:550">' + esc(fmtKey(hk, { weekday: "short", day: "2-digit", month: "short", year: "numeric" })) + "</div>" +
              '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:4px">' +
                '<span class="vd-tag ' + tCls + '"><i></i>' + esc(TYPE_LABELS[item.type] || item.type || "Entry") + "</span>" +
                (note ? '<span class="vd-meta" style="overflow-wrap:anywhere">' + esc(note) + "</span>" : "") +
                (movedAt ? '<span class="vd-meta">Moved ' + esc(movedAt) + "</span>" : "") +
              "</div>" +
            "</div>" +
            (paired
              ? '<button type="button" class="vd-btn sm" data-vd-restore-day="' + esc(hk) + '" data-vd-restore-id="' + esc(item.id || "") + '">Restore</button>'
              : "") +
          "</div>" +
        "</div>";
      }).join("")
      : '<div class="vd-empty">No entries moved to deletion history.</div>';

    var delModalHtml = "";
    if (S.pendingDelete && l.days[S.pendingDelete]) {
      var pd = l.days[S.pendingDelete];
      var pdSummary = fmtKey(S.pendingDelete, { weekday: "short", day: "numeric", month: "short", year: "numeric" }) +
        " · " + (TYPE_LABELS[pd.type] || pd.type) +
        (pd.label && pd.label !== TYPE_LABELS[pd.type] ? " · " + pd.label : "");
      delModalHtml =
        '<div class="vd-modal-backdrop" data-vd-del-backdrop="1" role="alertdialog" aria-modal="true" aria-labelledby="vd-del-title">' +
          '<div class="vd-modal">' +
            '<h3 id="vd-del-title">Move leave entry to history?</h3>' +
            '<div class="vd-modal-item">' + esc(pdSummary) + "</div>" +
            '<p class="vd-modal-desc">This entry will be removed from active leave lists and balances and moved to Deletion history, where you can restore it anytime.</p>' +
            '<div class="vd-modal-actions">' +
              '<button type="button" class="vd-btn sm" data-vd-del-cancel>Cancel</button>' +
              '<button type="button" class="vd-btn sm danger" data-vd-del-confirm="' + esc(S.pendingDelete) + '">Move to history</button>' +
            "</div>" +
          "</div>" +
        "</div>";
    }

    return '<div class="vd-stack">' +
      '<div class="vd-kpi-grid">' +
        '<article class="vd-kpi-card hero-tat" data-tone="good"><div class="vd-kpi-label"><span>Remaining</span></div><div class="vd-kpi-val">' + esc(fmtN(b.balance)) + '</div><div class="vd-kpi-sub">' + (l.profile.contractStart ? "Paid days this cycle" : "Set contract below") + "</div></article>" +
        '<article class="vd-kpi-card"><div class="vd-kpi-label"><span>Used</span></div><div class="vd-kpi-val">' + b.used + '</div><div class="vd-kpi-sub">' + paidAll + " paid · " + unpaidAll + " unpaid total</div></article>" +
        '<article class="vd-kpi-card"><div class="vd-kpi-label"><span>Accrued</span></div><div class="vd-kpi-val">' + esc(fmtN(b.accrued)) + '</div><div class="vd-kpi-sub">1st of month credit</div></article>' +
        '<article class="vd-kpi-card"><div class="vd-kpi-label"><span>Annual allowance</span></div><div class="vd-kpi-val">' + (l.profile.annualPaidLeave || 12) + '</div><div class="vd-kpi-sub">' + holAll + " holiday · " + otAll + " OT</div></article>" +
      "</div>" +

      renderCycleStrip(l, b, today) +

      '<section class="vd-panel">' +
        '<div class="vd-panel-head"><h2>Add leave</h2></div>' +
        addLeaveBody +
      "</section>" +

      '<section class="vd-panel">' +
        '<div class="vd-panel-head"><h2>Leave taken &amp; upcoming</h2><span class="vd-meta">' + entries.length + " recorded</span></div>" +
        entriesHtml +
      "</section>" +

      '<section class="vd-panel">' +
        '<details class="vd-fold" data-vd-details="contract"' + (contractOpen ? " open" : "") + ">" +
          '<summary><div><h2 style="margin:0;font-size:16px">Contract &amp; Backup</h2><div class="vd-meta">' + (l.profile.contractStart ? "Since " + esc(fmtKey(l.profile.contractStart, { day: "numeric", month: "short", year: "numeric" })) + " · " + (l.profile.annualPaidLeave || 12) + "/yr" : "Configure contract or export JSON") + '</div></div><span class="vd-chev"></span></summary>' +
          '<div class="vd-form-grid">' +
            (paired
              ? '<form data-vd-form="contract" class="vd-form-grid">' +
                  '<div class="vd-form-2">' +
                    '<label>Contract start<input type="date" name="contractStart" value="' + esc(cd.contractStart || "") + '" data-vd-draft="contract.contractStart"></label>' +
                    '<label>Annual paid leave<input type="number" name="annualPaidLeave" min="1" max="365" step="1" value="' + esc(cd.annualPaidLeave != null ? cd.annualPaidLeave : 12) + '" data-vd-draft="contract.annualPaidLeave"></label>' +
                  "</div>" +
                  '<button type="submit" class="vd-btn primary">Save contract</button>' +
                "</form>"
              : renderUnlockBox("edit contract settings")) +
            '<div style="padding-top:10px;border-top:1px solid var(--vd-line);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">' +
              '<span class="vd-meta">Export full ledger JSON</span>' +
              '<button type="button" class="vd-btn" data-vd-export>' + ico("down") + "Export JSON</button>" +
            "</div>" +
          "</div>" +
        "</details>" +
      "</section>" +
      '<section class="vd-panel">' +
        '<details class="vd-fold" data-vd-details="delhistory"' + (delHistoryOpen ? " open" : "") + ">" +
          '<summary><div><h2 style="margin:0;font-size:16px">Deletion history</h2><div class="vd-meta">' + delHistory.length + " moved · out of sight</div></div><span class=\"vd-chev\"></span></summary>" +
          delHistoryRows +
        "</details>" +
      "</section>" +
      delModalHtml +
    "</div>";
  }

  /* ================= DOM reconciliation (preserves focus, drafts & <details>) ================= */

  function isFormControl(el) {
    return el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA");
  }

  function reconcile(node, fresh) {
    if (node.nodeType === 3) {
      if (node.nodeValue !== fresh.nodeValue) node.nodeValue = fresh.nodeValue;
      return;
    }
    if (node.nodeType !== 1 || fresh.nodeType !== 1) return;

    var activeEl = document.activeElement;
    var protectVal = (node === activeEl && isFormControl(node)) || (node.dataset && node.dataset.vdDirty === "1");
    var isDetails = node.tagName === "DETAILS" && node.dataset && node.dataset.vdDetails;

    var oldAttrs = node.getAttributeNames();
    for (var i = 0; i < oldAttrs.length; i++) {
      var aname = oldAttrs[i];
      if (!fresh.hasAttribute(aname)) {
        if (isDetails && aname === "open") continue;
        if (protectVal && (aname === "value" || aname === "checked")) continue;
        node.removeAttribute(aname);
      }
    }
    var newAttrs = fresh.attributes;
    for (var j = 0; j < newAttrs.length; j++) {
      var attr = newAttrs[j];
      if (isDetails && attr.name === "open") continue;
      if (protectVal && (attr.name === "value" || attr.name === "checked")) continue;
      if (node.getAttribute(attr.name) !== attr.value) node.setAttribute(attr.name, attr.value);
    }

    if (isDetails) {
      var dKey = node.dataset.vdDetails;
      if (S.openEditors[dKey] != null) node.open = Boolean(S.openEditors[dKey]);
    }
    if (node.tagName === "INPUT" && !protectVal) {
      if (node.type === "checkbox" || node.type === "radio") node.checked = fresh.checked;
      else if (node.value !== fresh.value) node.value = fresh.value;
    }
    if (node.tagName === "SELECT" && !protectVal) {
      if (node.value !== fresh.value) node.value = fresh.value;
    }
    if (node.tagName === "TEXTAREA" && !protectVal) {
      if (node.value !== fresh.value) node.value = fresh.value;
    }

    var freshChildren = Array.prototype.slice.call(fresh.childNodes);
    for (var c = 0; c < freshChildren.length; c++) {
      var child = freshChildren[c];
      var old = node.childNodes[c];
      if (!old) {
        node.appendChild(child);
      } else if (old.nodeType !== child.nodeType || old.nodeName !== child.nodeName) {
        node.replaceChild(child, old);
      } else {
        reconcile(old, child);
      }
    }
    while (node.childNodes.length > freshChildren.length) {
      node.removeChild(node.lastChild);
    }
  }

  /* ================= 1s live clock & timer tick ================= */

  function tickLive() {
    if (!S.container || !S.container.isConnected) return;
    var now = Date.now();
    var etEl = S.container.querySelector('[data-vd-clock="et"]');
    if (etEl) etEl.textContent = timeIn(now, ET, true);
    var istEl = S.container.querySelector('[data-vd-clock="ist"]');
    if (istEl) istEl.textContent = timeIn(now, IST, false);

    var workEl = S.container.querySelector("[data-vd-live-work]");
    if (workEl) {
      var base = Number(workEl.dataset.vdLiveWork) || 0;
      var at = Number(workEl.dataset.vdLiveAt) || now;
      var paused = workEl.dataset.vdLivePaused === "1";
      var curWork = base + (paused ? 0 : Math.max(0, (now - at) / 1000));
      workEl.textContent = hm(curWork);
      var tatEl = S.container.querySelector("[data-vd-live-tat]");
      if (tatEl) {
        var audio = Number(tatEl.dataset.vdLiveAudio) || 0;
        if (audio > 0) tatEl.textContent = xx(curWork / audio);
      }
    }
  }

  function ensureClockTimer() {
    if (S.clockTimer) return;
    S.clockTimer = setInterval(tickLive, 1000);
  }

  /* ================= event delegation ================= */

  function setDraftField(path, value) {
    if (path === "adminCode") {
      S.drafts.adminCode = value;
      return;
    }
    var partsPath = path.split(".");
    var grp = partsPath[0];
    var fld = partsPath[1];
    if (grp === "leave") {
      S.drafts.leave[fld] = value;
      return;
    }
    var l = ledger();
    if (grp === "season") {
      if (!S.drafts.season) S.drafts.season = Object.assign({}, l.seasonConfig);
      S.drafts.season[fld] = value;
    } else if (grp === "shift") {
      if (!S.drafts.shift) S.drafts.shift = Object.assign({}, l.shift);
      S.drafts.shift[fld] = value;
    } else if (grp === "contract") {
      if (!S.drafts.contract) S.drafts.contract = Object.assign({}, l.profile);
      S.drafts.contract[fld] = value;
    }
  }

  function attachListeners(containerEl) {
    if (S.boundContainer === containerEl) return;
    detachListeners();

    var onClick = function (e) {
      if (e.target && e.target.hasAttribute && e.target.hasAttribute("data-vd-del-backdrop")) {
        S.pendingDelete = null;
        renderCurrent();
        return;
      }
      var btn = e.target.closest("button, [data-vd-day], [data-vd-mnight]");
      if (!btn || !containerEl.contains(btn)) return;

      if (btn.hasAttribute("data-vd-day")) {
        var cur = workday(Date.now());
        var dd = +btn.getAttribute("data-vd-day");
        var nextDay = shiftKey(S.selectedDay || cur, dd);
        S.selectedDay = nextDay >= cur ? null : nextDay;
        S.focusCallKey = null;
        S.tipIdx = null;
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-today")) {
        S.selectedDay = null;
        S.focusCallKey = null;
        S.tipIdx = null;
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-call")) {
        var cid = btn.getAttribute("data-vd-call");
        S.focusCallKey = cid && S.focusCallKey !== cid ? cid : null;
        S.tipIdx = null;
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-set-bar")) {
        var idx = +btn.getAttribute("data-vd-set-bar");
        S.tipIdx = S.tipIdx === idx ? null : idx;
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-range")) {
        S.callsRange = +btn.getAttribute("data-vd-range");
        S.selNight = null;
        S.weekOffset = 0;
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-night")) {
        var nk = btn.getAttribute("data-vd-night");
        S.selNight = nk;
        S.weekOffset = Math.max(0, Math.round((utcOf(weekOf(workday(Date.now()))) - utcOf(weekOf(nk))) / 6048e5));
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-cweek")) {
        S.weekOffset = Math.max(0, (S.weekOffset || 0) + (+btn.getAttribute("data-vd-cweek")));
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-clear-search")) {
        S.callFilter = "";
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-open-call")) {
        var ocid = btn.getAttribute("data-vd-open-call");
        S.expandedCalls[ocid] = !S.expandedCalls[ocid];
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-mon")) {
        var dmo = +btn.getAttribute("data-vd-mon");
        var baseMon = S.monthDate || workday(Date.now()).slice(0, 7);
        var md = new Date(Date.UTC(+baseMon.slice(0, 4), +baseMon.slice(5, 7) - 1 + dmo, 1));
        S.monthDate = md.getUTCFullYear() + "-" + pad2(md.getUTCMonth() + 1);
        S.monSel = null;
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-mnight")) {
        S.monSel = btn.getAttribute("data-vd-mnight");
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-open-night")) {
        var targetNight = btn.getAttribute("data-vd-open-night");
        S.selectedDay = targetNight === workday(Date.now()) ? null : targetNight;
        S.focusCallKey = null;
        S.tipIdx = null;
        changeTab("overview");
        return;
      }
      if (btn.hasAttribute("data-vd-smonth")) {
        var dm = +btn.getAttribute("data-vd-smonth");
        var sMon = S.seasonCalMonth || dateIn(Date.now(), IST).slice(0, 7);
        var sd = new Date(Date.UTC(+sMon.slice(0, 4), +sMon.slice(5, 7) - 1 + dm, 1));
        S.seasonCalMonth = sd.getUTCFullYear() + "-" + pad2(sd.getUTCMonth() + 1);
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-cycle-mon")) {
        var cm = btn.getAttribute("data-vd-cycle-mon");
        S.cycleSelMonth = S.cycleSelMonth === cm ? null : cm;
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-leave-type")) {
        S.drafts.leave.type = btn.getAttribute("data-vd-leave-type");
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-del-ask")) {
        S.pendingDelete = btn.getAttribute("data-vd-del-ask");
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-del-cancel")) {
        S.pendingDelete = null;
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-del-confirm")) {
        var delKey = btn.getAttribute("data-vd-del-confirm");
        S.pendingDelete = null;
        if (!isAdminPaired()) {
          S.localNote = "Unlock editing before deleting entries.";
          S.localNoteErr = true;
          renderCurrent();
          return;
        }
        sendCommand({ action: "delete_leave", day: delKey });
        return;
      }
      if (btn.hasAttribute("data-vd-restore-day")) {
        var rDay = btn.getAttribute("data-vd-restore-day");
        var rId = btn.getAttribute("data-vd-restore-id") || "";
        if (!isAdminPaired()) {
          S.localNote = "Unlock editing before restoring entries.";
          S.localNoteErr = true;
          renderCurrent();
          return;
        }
        sendCommand({ action: "restore_leave", day: rDay, historyId: rId });
        return;
      }
      if (btn.hasAttribute("data-vd-export")) {
        var l = ledger();
        var fname = "cadence-backup-" + dateIn(Date.now(), IST) + ".json";
        exportBackup(JSON.stringify(l, null, 2), fname);
        return;
      }
      if (btn.hasAttribute("data-vd-clear-cmd")) {
        clearCommandNote();
        return;
      }
    };

    var onInput = function (e) {
      var target = e.target;
      if (!target || !containerEl.contains(target)) return;
      if (target.id === "vd-call-search") {
        S.callFilter = target.value;
        var wrap = containerEl.querySelector("#vd-calls-list-wrap");
        if (wrap) {
          var all = records();
          var cur = workday(Date.now());
          var n = S.callsRange || 7;
          var nights = [];
          for (var i = n - 1; i >= 0; i--) nights.push(shiftKey(cur, -i));
          wrap.innerHTML = renderCallsListOnly(all, nights, idleByNight(all));
        }
        return;
      }
      if (target.dataset && target.dataset.vdDraft) {
        target.dataset.vdDirty = "1";
        setDraftField(target.dataset.vdDraft, target.value);
      }
    };

    var onChange = function (e) {
      var target = e.target;
      if (target && target.dataset && target.dataset.vdDraft) {
        target.dataset.vdDirty = "1";
        setDraftField(target.dataset.vdDraft, target.value);
      }
    };

    var onToggle = function (e) {
      var det = e.target;
      if (det && det.tagName === "DETAILS" && det.dataset && det.dataset.vdDetails) {
        S.openEditors[det.dataset.vdDetails] = det.open;
      }
    };

    var onSubmit = function (e) {
      var form = e.target;
      if (!form || !form.dataset || !form.dataset.vdForm || !containerEl.contains(form)) return;
      e.preventDefault();
      var kind = form.dataset.vdForm;
      var fd = new FormData(form);

      if (kind === "admin-unlock") {
        requestAdminUnlock(fd.get("code"));
        return;
      }
      if (kind === "season") {
        var start = String(fd.get("start") || "").trim();
        var end = String(fd.get("end") || "").trim();
        var next = String(fd.get("next") || "").trim();
        var tz = fd.get("timeZone") === "ET" ? "ET" : "IST";
        if ((start || end) && !(isKey(start) && isKey(end) && start <= end)) {
          S.localNote = "Set both start and end dates, with end on or after start.";
          S.localNoteErr = true;
          renderCurrent();
          return;
        }
        if (next && end && next <= end) {
          S.localNote = "Next season start must be after current season end.";
          S.localNoteErr = true;
          renderCurrent();
          return;
        }
        form.querySelectorAll("[data-vd-dirty]").forEach(function (el) { delete el.dataset.vdDirty; });
        sendCommand({ action: "save_season", season: { start: start, end: end, next: next, timeZone: tz } });
        return;
      }
      if (kind === "shift") {
        var sa = String(fd.get("start") || "").trim();
        var sb = String(fd.get("end") || "").trim();
        if (!/^\d{2}:\d{2}$/.test(sa) || !/^\d{2}:\d{2}$/.test(sb) || sa === sb) {
          S.localNote = "Set distinct shift start and end times.";
          S.localNoteErr = true;
          renderCurrent();
          return;
        }
        form.querySelectorAll("[data-vd-dirty]").forEach(function (el) { delete el.dataset.vdDirty; });
        sendCommand({ action: "save_shift", shift: { start: sa, end: sb } });
        return;
      }
      if (kind === "leave") {
        var day = String(fd.get("date") || "").trim();
        var type = S.drafts.leave.type || "paid_leave";
        var note = String(fd.get("note") || "").trim();
        if (!isKey(day)) {
          S.localNote = "Choose a valid date.";
          S.localNoteErr = true;
          renderCurrent();
          return;
        }
        if (!/^(paid_leave|personal_leave|public_holiday|overtime)$/.test(type)) {
          S.localNote = "Choose a valid leave type.";
          S.localNoteErr = true;
          renderCurrent();
          return;
        }
        S.drafts.leave.label = "";
        form.querySelectorAll("[data-vd-dirty]").forEach(function (el) { delete el.dataset.vdDirty; });
        sendCommand({ action: "add_leave", day: day, type: type, note: note });
        return;
      }
      if (kind === "contract") {
        var cs = String(fd.get("contractStart") || "").trim();
        var an = Number(fd.get("annualPaidLeave"));
        if (!isKey(cs) || !(an >= 0 && an <= 60)) {
          S.localNote = "Enter a valid contract start date and annual leave (0–60).";
          S.localNoteErr = true;
          renderCurrent();
          return;
        }
        form.querySelectorAll("[data-vd-dirty]").forEach(function (el) { delete el.dataset.vdDirty; });
        sendCommand({ action: "save_contract", profile: { contractStart: cs, annualPaidLeave: Math.round(an) } });
      }
    };

    containerEl.addEventListener("click", onClick);
    containerEl.addEventListener("input", onInput);
    containerEl.addEventListener("change", onChange);
    containerEl.addEventListener("toggle", onToggle, true);
    containerEl.addEventListener("submit", onSubmit);

    S.boundContainer = containerEl;
    S.listeners = { onClick: onClick, onInput: onInput, onChange: onChange, onToggle: onToggle, onSubmit: onSubmit };
  }

  function detachListeners() {
    if (!S.boundContainer || !S.listeners) return;
    S.boundContainer.removeEventListener("click", S.listeners.onClick);
    S.boundContainer.removeEventListener("input", S.listeners.onInput);
    S.boundContainer.removeEventListener("change", S.listeners.onChange);
    S.boundContainer.removeEventListener("toggle", S.listeners.onToggle, true);
    S.boundContainer.removeEventListener("submit", S.listeners.onSubmit);
    S.boundContainer = null;
    S.listeners = null;
  }

  /* ================= main render & destroy ================= */

  function renderCurrent() {
    if (!S.container) return;
    var tab = TABS.indexOf(S.tab) >= 0 ? S.tab : "overview";
    var bodyHtml = "";
    if (tab === "overview") bodyHtml = renderOverview();
    else if (tab === "calls") bodyHtml = renderCalls();
    else if (tab === "month") bodyHtml = renderMonth();
    else if (tab === "season") bodyHtml = renderSeason();
    else bodyHtml = renderLeave();

    var html = '<div class="vadu-dash" data-vd-tab="' + tab + '">' + bodyHtml + "</div>";
    var existing = S.container.firstElementChild;
    if (existing && existing.classList && existing.classList.contains("vadu-dash") && existing.dataset.vdTab === tab) {
      var temp = document.createElement("div");
      temp.innerHTML = html;
      reconcile(existing, temp.firstElementChild);
    } else {
      S.container.innerHTML = html;
    }
  }

  function render(containerEl, snapshotData, activeTab, options) {
    if (!containerEl) return;
    S.container = containerEl;
    S.data = snapshotData && typeof snapshotData === "object" ? snapshotData : {};
    S.tab = TABS.indexOf(activeTab) >= 0 ? activeTab : "overview";
    S.opts = options && typeof options === "object" ? options : {};

    attachListeners(containerEl);
    ensureClockTimer();
    renderCurrent();
  }

  function destroy() {
    if (S.clockTimer) {
      clearInterval(S.clockTimer);
      S.clockTimer = null;
    }
    detachListeners();
    if (S.container) {
      S.container.innerHTML = "";
    }
    S.container = null;
    S.data = null;
    S.opts = {};
  }

  global.VaduDashboard = {
    render: render,
    destroy: destroy
  };
})(typeof window !== "undefined" ? window : globalThis);
