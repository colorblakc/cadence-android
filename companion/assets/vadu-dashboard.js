(function (global) {
  "use strict";

  var View = global.CadenceView;
  var IST = "Asia/Kolkata";
  var ET = "America/New_York";
  var GOOD = 2;
  var TARGET = 2.5;
  var HR = 36e5;
  var IST_OFF = 5.5 * HR;
  var TABS = ["overview", "calls", "month", "season", "leave"];
  var TYPE_LABELS = {
    paid_leave: "Paid leave",
    personal_leave: "Unpaid leave",
    public_holiday: "Public holiday",
    overtime: "Overtime"
  };
  var MONS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

  var DRAFTS_STORAGE_KEY = "cadenceVaduDrafts";

  var ICONS = {
    left: '<path d="M15 6 9 12l6 6"/>',
    right: '<path d="m9 6 6 6-6 6"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    down: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
    refresh: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>'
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
    seasonDay: null,
    cycleSelMonth: null,
    openEditors: { season: null, shift: false, contract: false, backup: false, delhistory: false },
    pendingDelete: null,
    undoDelete: null,
    undoTimer: null,
    syncing: false,
    syncTimer: null,
    localNote: "",
    localNoteErr: false,
    drafts: {
      adminCode: "",
      season: null,
      shift: null,
      contract: null,
      leave: { date: null, type: "paid_leave", label: "", _edited: false }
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

  function timeIn(ts, tz, sec) {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "numeric",
      minute: "2-digit",
      second: sec ? "2-digit" : undefined,
      hour12: true
    }).format(new Date(ts));
  }

  /* The HUD's own rounding of minutes, and of a range of them. */
  function mm(sec) {
    var m = Math.round(sec / 60);
    return m >= 60 ? Math.floor(m / 60) + "h " + m % 60 + "m" : m + "m";
  }
  function workLeft(lo, hi) {
    var a = mm(lo), b = mm(hi);
    return a === b ? a : /h/.test(a + b) ? a + "<small> to " + b + "</small>" : Math.round(lo / 60) + "–" + b;
  }

  function ago(ts) {
    var s = (Date.now() - ts) / 1000;
    return s < 90 ? "just now" : s < 3600 ? Math.round(s / 60) + " min ago" : s < 86400 ? Math.round(s / 3600) + " h ago" : Math.round(s / 86400) + " d ago";
  }

  function mmss(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    return Math.floor(sec / 60) + ":" + pad2(sec % 60);
  }

  function setLabel(r) {
    var f = r.files || [];
    return f.length ? "S" + f[0] + (f.length > 1 ? "–" + f[f.length - 1] : "") : "Set";
  }

  function weekOf(k) {
    return shiftKey(k, -((weekday(k) + 6) % 7));
  }

  /* ================= host bridge helpers ================= */

  function bridge() {
    return global.App || global.Phone || null;
  }

  function vdHaptic(kind) {
    try {
      var p = global.Phone || bridge();
      if (p && typeof p.haptic === "function") p.haptic(kind || "light");
    } catch (e) {}
  }

  function triggerSync() {
    S.syncing = true;
    if (S.syncTimer) clearTimeout(S.syncTimer);
    S.syncTimer = setTimeout(function () {
      S.syncing = false;
      S.syncTimer = null;
      renderCurrent();
    }, 1200);
    renderCurrent();
    try {
      if (typeof global.triggerCadenceSync === "function") {
        global.triggerCadenceSync();
      } else {
        var p = global.Phone || bridge();
        if (p && typeof p.forceSync === "function") p.forceSync();
      }
    } catch (e) {}
  }

  function saveDraftsToStorage() {
    try {
      if (!global.localStorage) return;
      var out = {};
      var ld = S.drafts.leave;
      if (ld && (ld._edited || ld.label || (ld.type && ld.type !== "paid_leave"))) {
        out.leave = {
          date: isKey(ld.date) ? ld.date : null,
          type: /^(paid_leave|personal_leave|public_holiday|overtime)$/.test(ld.type || "") ? ld.type : "paid_leave",
          label: String(ld.label || "")
        };
      }
      if (S.drafts.season && typeof S.drafts.season === "object") {
        var ss = S.drafts.season;
        if (ss.start || ss.end || ss.next || ss.timeZone) {
          out.season = {
            start: String(ss.start || ""),
            end: String(ss.end || ""),
            next: String(ss.next || ""),
            timeZone: ss.timeZone === "ET" ? "ET" : "IST"
          };
        }
      }
      if (S.drafts.shift && typeof S.drafts.shift === "object") {
        var sh = S.drafts.shift;
        if (sh.start || sh.end) {
          out.shift = {
            start: String(sh.start || ""),
            end: String(sh.end || "")
          };
        }
      }
      if (S.drafts.contract && typeof S.drafts.contract === "object") {
        var ct = S.drafts.contract;
        if (ct.contractStart || ct.annualPaidLeave != null) {
          out.contract = {
            contractStart: String(ct.contractStart || ""),
            annualPaidLeave: ct.annualPaidLeave != null ? ct.annualPaidLeave : ""
          };
        }
      }
      if (Object.keys(out).length === 0) {
        global.localStorage.removeItem(DRAFTS_STORAGE_KEY);
      } else {
        global.localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(out));
      }
    } catch (e) {}
  }

  function loadDraftsFromStorage() {
    try {
      if (!global.localStorage) return;
      var raw = global.localStorage.getItem(DRAFTS_STORAGE_KEY);
      if (!raw) return;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return;
      if (parsed.leave && typeof parsed.leave === "object") {
        S.drafts.leave = {
          date: isKey(parsed.leave.date) ? parsed.leave.date : null,
          type: /^(paid_leave|personal_leave|public_holiday|overtime)$/.test(parsed.leave.type || "") ? parsed.leave.type : "paid_leave",
          label: String(parsed.leave.label || ""),
          _edited: true
        };
      }
      if (parsed.season && typeof parsed.season === "object" && (parsed.season.start || parsed.season.end || parsed.season.next || parsed.season.timeZone)) {
        S.drafts.season = {
          start: String(parsed.season.start || ""),
          end: String(parsed.season.end || ""),
          next: String(parsed.season.next || ""),
          timeZone: parsed.season.timeZone === "ET" ? "ET" : "IST"
        };
      }
      if (parsed.shift && typeof parsed.shift === "object" && (parsed.shift.start || parsed.shift.end)) {
        S.drafts.shift = {
          start: String(parsed.shift.start || ""),
          end: String(parsed.shift.end || "")
        };
      }
      if (parsed.contract && typeof parsed.contract === "object" && (parsed.contract.contractStart || parsed.contract.annualPaidLeave != null)) {
        S.drafts.contract = {
          contractStart: String(parsed.contract.contractStart || ""),
          annualPaidLeave: parsed.contract.annualPaidLeave != null ? parsed.contract.annualPaidLeave : 12
        };
      }
    } catch (e) {}
  }
  loadDraftsFromStorage();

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

  /* The Mac leaves out the oldest sets when they don't all fit. Nights up to this one, tonight at the latest, are then missing or incomplete. */
  function cutDay() {
    var dash = dashRoot() || {}, sent = Array.isArray(dash.history) ? dash.history.length : 0;
    if (!(View.num(dash.historyTotal) > sent)) return "";
    return View.num(dash.historyFrom) ? workday(dash.historyFrom) : workday(Date.now());
  }
  function isCut(k) {
    return k <= cutDay();
  }
  function cutNote(k) {
    return isCut(k) ? '<p class="c-sub">Older nights are on your Mac.</p>' : "";
  }

  /* What a backup from this phone lacks, or nothing when it holds every set. */
  function cutText() {
    var dash = dashRoot() || {};
    return !cutDay() ? "" : "Holds " + (Array.isArray(dash.history) ? dash.history.length : 0) + " of " + dash.historyTotal + " sets" +
      (View.num(dash.historyFrom) ? ", from " + fmtKey(cutDay(), { day: "numeric", month: "short", year: "numeric" }) : "") + ". The older ones are on the Mac.";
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
    var changed = false;
    var sSig = JSON.stringify(l.seasonConfig);
    if (S.sigs.season && S.sigs.season !== sSig && S.drafts.season) {
      S.drafts.season = null;
      changed = true;
    }
    S.sigs.season = sSig;

    var shSig = JSON.stringify(l.shift);
    if (S.sigs.shift && S.sigs.shift !== shSig && S.drafts.shift) {
      S.drafts.shift = null;
      changed = true;
    }
    S.sigs.shift = shSig;

    var pSig = JSON.stringify(l.profile);
    if (S.sigs.profile && S.sigs.profile !== pSig && S.drafts.contract) {
      S.drafts.contract = null;
      changed = true;
    }
    S.sigs.profile = pSig;
    if (changed) saveDraftsToStorage();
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

  function head(title, sub, prev, next) {
    return '<header class="c-head"><div><h1>' + title + "</h1><p>" + sub + "</p></div>" + (prev ? '<div class="c-arrows">' + prev + next + "</div>" : "") + "</header>";
  }
  function arrow(attr, dir, label, off) {
    return '<button type="button" class="vd-icon-btn" ' + attr + ' aria-label="' + label + '"' + (off ? " disabled" : "") + ">" + ico(dir) + "</button>";
  }
  function h2(title, note) {
    return "<h2>" + title + (note ? " <span>" + note + "</span>" : "") + "</h2>";
  }
  function pace(t) {
    return t ? (t > TARGET ? "over" : "good") : "";
  }
  function ptone(t) {
    return t ? (t > TARGET ? "orange" : "green") : "acc";
  }
  function plural(n, word) {
    return n + " " + word + (n === 1 ? "" : "s");
  }
  function nightRow(k, recs) {
    var cl = calls(recs), s = sums(recs), one = cl.length === 1 ? cl[0] : null;
    return '<button type="button" class="c-row" data-vd-open-night="' + k + '"><b>' + esc(fmtKey(k, { day: "numeric", month: "short" })) + "</b><p>" +
      esc(one ? (one.company || one.ticker) : plural(cl.length, "call")) + "<small>" + esc(fmtKey(k, { weekday: "short" })) + ", " + plural(s.sets, "set") + ", " + esc(shortMin(s.audio)) + ", " + esc(hm(s.work)) + " spent</small></p>" +
      '<em class="' + pace(s.tat) + '">' + esc(xx(s.tat)) + "</em></button>";
  }

  /* ================= TAB 1: TONIGHT ================= */

  function renderOverview() {
    var now = Date.now();
    var all = records();
    var cur = workday(now);
    var day = S.selectedDay || cur;
    var today = day === cur;
    var l = ledger();
    var d = S.data || {};
    var dayRecs = onDay(all, day);
    var cl = calls(dayRecs);
    var focus = S.focusCallKey ? cl.filter(function (c) { return c.id === S.focusCallKey; })[0] : null;
    if (S.focusCallKey && !focus) S.focusCallKey = null;
    /* The hero's strip is always tonight, whatever night the page is showing. */
    var gl = View.glance(d, { mode: "vadu", now: now, paired: S.opts.paired, paused: S.opts.paused }), f = View.fields(d);
    var free = gl.key === "next" || gl.key === "idle";
    var running = null; // the call in progress, which the recorded sets may not cover yet
    if ((gl.key === "call" || gl.key === "fin" || (gl.key === "lost" && gl.label === "On a call at")) && Number(f.start) > 0) running = [Number(f.start), gl.key === "lost" ? Number(d.seen) : now];
    /* A finished set keeps the call's length from when it was saved. The call on screen may have grown since. */
    var grown = running && today ? cl.filter(function (c) { return c.recs[c.recs.length - 1].start >= running[0] - 1000; }).pop() : null;
    if (grown) grown.callSec = Math.max(grown.callSec || 0, View.num(f.totalSec) || 0);
    var hero = View.hero(d, { mode: "vadu", now: now, paired: S.opts.paired, paused: S.opts.paused,
      items: nightItems(cur, today ? cl : calls(onDay(all, cur)), today ? focus : null, now, running) });
    var onCall = today && (running || free && View.num(f.total)) ? gl.key : ""; // there is a call to show, or a progress bar between sets
    var off = hero.key === "off" || hero.key === "rest";

    var worked = Array.from(new Set(all.map(function (r) { return workday(r.start); }))).sort();
    var last = worked.filter(function (k) { return k < cur; }).pop();
    var lastHtml = last ? h2("Last night you worked") + nightRow(last, onDay(all, last)) : "";

    var html = "";
    if (today && off && !dayRecs.length) {
      html = renderWeek(all, cur, l) + lastHtml;
    } else {
      html = '<div class="c-title">' + h2(today ? "Tonight" : esc(fmtKey(day, { weekday: "short", day: "numeric", month: "long" })),
          today ? "" : '<button type="button" class="c-link" data-vd-today>Back to tonight</button>') +
        '<div class="c-arrows">' + arrow('data-vd-day="-1"', "left", "Previous night", !worked.length || day <= worked[0]) + arrow('data-vd-day="1"', "right", "Next night", today) + "</div></div>" +
        (today ? "" : cutNote(day)) +
        renderNight(day, today, dayRecs, cl, focus, now, today && free, last ? sums(onDay(all, last)) : null, hero.html.indexOf("c-strip") >= 0, onCall) +
        (dayRecs.length ? "" : (onCall && hasFullDashboard() ? "" : '<p class="c-sub">' + (hasFullDashboard() ? (today ? "Your first set tonight will show up here." : "No sets this night.") : "Waiting for your sets from the Mac.") + "</p>") + (today ? lastHtml : ""));
    }
    return hero.html + '<div class="c-body">' + html +
      '<div class="c-foot"><span><b data-vd-clock="et">' + esc(timeIn(now, ET, true)) + "</b> in New York<br><b data-vd-clock=\"ist\">" + esc(timeIn(now, IST)) + "</b> IST" + lastSet() + "</span>" +
      '<button type="button" class="c-link' + (S.syncing ? " busy" : "") + '" data-vd-refresh>' + (S.syncing ? "Syncing…" : "Sync now") + "</button></div></div>";
  }

  function lastSet() {
    var dash = dashRoot() || {}, h = Array.isArray(dash.history) ? dash.history : [], r = h[h.length - 1] || {};
    var at = Math.max(r.end || r.start || 0, dash.live && dash.live.at || 0);
    return at && !liveRec() ? '<br>Last set <span data-vd-ago="' + Number(at) + '">' + ago(at) + "</span>" : "";
  }

  /* The night's calls as strip items. An older Mac sends call times without the sets. */
  function nightItems(day, cl, focus, now, running) {
    var items = cl.length ? cl.map(function (c) {
      return [c.start, Math.max(c.start, c.end), "call" + (focus && focus !== c ? " dim" : "")];
    }) : ((S.data || {}).calls || []).filter(function (c) { return Array.isArray(c) && workday(c[0]) === day; }).map(function (c) { return [c[0], c[1] || now, "call"]; });
    if (running) {
      var hit = items.filter(function (x) { return x[1] >= running[0] - 1000; }).pop();
      if (hit) { hit[0] = Math.min(hit[0], running[0]); hit[1] = Math.max(hit[1], running[1]); } else items.push([running[0], running[1], "call"]);
    }
    return items;
  }

  function renderWeek(all, cur, l) {
    var monday = weekOf(cur), week = function (k) { return all.filter(function (r) { return weekOf(workday(r.start)) === k; }); };
    var recs = week(monday);
    if (!recs.length) recs = week(monday = shiftKey(monday, -7));
    var s = sums(recs), b = leaveBalance(l), html = "";
    if (recs.length) html = h2("Your week", esc(fmtKey(monday, { day: "numeric", month: "short" }) + " to " + fmtKey(shiftKey(monday, 4), { day: "numeric", month: "short" }))) +
      View.tiles([["Calls", calls(recs).length, "blue"], ["Audio", esc(hrs(s.audio)), "violet"], ["Sets", s.sets, "pink"], ["Average pace", xx(s.tat), ptone(s.tat), true]]);
    if (b.cycleStart) html += h2("Leave") + '<p class="c-sub">' + plural(+b.balance.toFixed(1), "paid day") + " left this cycle." + (b.accrued < b.annual ? " The next one is credited on 1 " +
      new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(+cur.slice(0, 4), +cur.slice(5, 7), 1))) + "." : "") + "</p>";
    return html;
  }

  /* The call in progress as the HUD counts it: its workload card, then its progress bar. `f` holds the live fields. */
  function renderCall(d, f, key) {
    var n = function (k) { return View.num(f[k]); }, small = function (t) { return "<small> " + t + "</small>"; };
    var left = n("left"), mine = n("mine"), sets = n("sets"), total = n("total"), len = n("fileLen"), rows = [], started = Number(f.start) > 0;
    /* The card's own file count; a HUD before 1.14.28 sends it with the set only. */
    var l = (dashRoot() || {}).live || {}, files = n("callFiles");
    if (files == null && (l.callStart == null || l.callStart === f.start)) files = View.num(l.callFiles);
    var mode = f.split === "solo" ? "Just you" : f.split === "watch" ? "Split?" : f.split === "split" ? (n("people") > 2 ? "Split 1/" + f.people : "Split ½") : "";
    if (mine != null) rows.push(["Your files left", mine + (mine && sets ? small("in " + plural(sets, "set")) : ""), "pink"]);
    if (mine === 0 || (n("low") != null && n("high"))) rows.push(["Your work left", mine === 0 ? "0m" : workLeft(f.low, f.high), "violet"]);
    if (left != null) rows.push(["Whole call left", left + small((left === 1 ? "file" : "files") + (n("allLeftSec") == null ? "" : ", " + mm(f.allLeftSec))), "orange"]);
    if (n("totalSec") != null) rows.push([f.ended === false ? "Length so far" : "Call length", files != null ? files + small((files === 1 ? "file, " : "files, ") + mm(f.totalSec)) : mm(f.totalSec), "blue"]);
    var html = h2("This call", [mode, key === "lost" ? "as of " + esc(View.range(d.seen, d.seen)) : ""].filter(Boolean).join(", ")) + View.tiles(rows);
    var pct = files == null || left == null ? null : files ? Math.min(100, Math.max(0, Math.round((1 - left / files) * 100))) : 0;
    var begun = started ? esc(View.range(f.start, f.start)) : "", said = pct == null ? "" : "<b>" + pct + "%</b> done";
    /* The hero counts the time on the call until the stream ends; from then on this line does. */
    if (begun && key === "fin") said += (said ? ". " : "") + "On this call for <b data-vd-on-call=\"" + f.start + '">' + View.clock(Date.now() - f.start) + "</b>, since " + begun + ".";
    else if (begun) said += (said ? ", started " : "Started ") + begun;
    if (said) html += '<p class="c-sub">' + said + "</p>";
    if (pct != null) html += '<div class="c-progress"><i style="width:' + pct + '%"></i></div>';
    /* The bar counts every file it can see, also the blank ones that arrive after a call has ended, so it can differ from the tiles. */
    if (total) {
      var rest = n("you") == null || n("other") == null ? null : Math.max(0, total - f.you - f.other - (n("empty") || 0));
      var count = function (v, text, time) { return "<span><span><b>" + v + "</b> " + text + (time && len ? ", " + View.clock(v * len * 1000) : "") + "</span></span>"; };
      html += '<p class="c-sub">On the Mac’s progress bar</p><div class="c-key">' + count(total, total === 1 ? "file" : "files", true) + (n("you") == null ? "" : count(f.you, "done by you", true)) + (n("other") == null ? "" : count(f.other, "done by others", true)) +
        (n("empty") ? count(f.empty, "empty") : "") + (rest == null || rest === left ? "" : count(rest, "not done, blanks included", true)) + "</div>";
    }
    var eta = d.eta;
    if (started && eta && eta.label && eta.at >= f.start - 60000 && Date.now() - eta.at < 12 * HR) html += '<p class="c-sub">At ' + esc(View.range(eta.at, eta.at)) + " you told <b>" + esc(eta.name || "Jaanu") + "</b>: " + esc(eta.label) + (eta.message ? ". " + esc(eta.message) : "") + "</p>";
    return html;
  }

  /* `call` is the hero's key while there is a call to show. */
  function renderNight(day, today, dayRecs, cl, focus, now, free, lastSums, heroStrip, call) {
    var sw = shiftWindow(day), recs = focus ? focus.recs : dayRecs, s = sums(recs), live = today ? liveRec() : null, d = S.data || {}, f = View.fields(d);
    /* Tonight's strip is in the hero, unless the hero has none (after the shift, paused, unpaired). */
    var items = today && heroStrip ? [] : View.gaps(nightItems(day, cl, focus, now), 0);
    var html = today && !items.length ? "" : '<div class="c-night">' + View.strip(items, { from: sw[0], to: sw[1] }, {}) + "</div>";

    if (free) {
      var ready = Number(f.next) - 300000, idle = ["Idle", f.idle ? View.length(now - f.idle) : "—", "acc"]; // the HUD's five-minute cue
      /* Always a pair where there are two things to say. Without sets tonight, last night has its own row below, and the hero may count the idle time. */
      html += View.tiles(ready > now ? [["Get ready at", esc(View.range(ready, ready)), "orange"], idle]
        : dayRecs.length || !lastSums ? [idle, ["Last night’s pace", lastSums && lastSums.tat ? esc(xx(lastSums.tat)) : "—", lastSums ? ptone(lastSums.tat) : "acc"]]
        : Number(f.next) > now ? [idle] : []);
      if (View.waiting(f) && View.callName(f)) html += '<p class="c-sub">On screen: <b>' + esc(View.callName(f)) + "</b></p>";
    }
    if (dayRecs.length) {
      var callSec = focus ? focus.callSec : callTotal(cl);
      html += (focus ? h2(esc(focus.ticker), focus.event ? esc(focus.event) : "") : "") + View.tiles([
        ["Your audio", esc(shortMin(s.audio)) + (callSec ? "<small> of " + esc(shortMin(callSec)) + "</small>" : ""), "blue"],
        ["Time spent", esc(hm(s.work)), "violet"], ["Sets", s.sets, "pink"], ["Average pace", esc(xx(s.tat)), ptone(s.tat), true]
      ]);
    }

    /* While one other call is picked, the running call's numbers would read as that call's. */
    if (call && (!focus || focus.live || focus.end >= f.start)) html += renderCall(d, f, call);

    if (live) {
      var lt = live.audioSec ? live.workSec / live.audioSec : 0;
      html += h2("This set", esc(setLabel(live)) + (live.paused ? ", paused" : "")) + View.tiles([
        ["Audio", esc(mmss(live.audioSec)), "blue"],
        ["Worked", '<span data-vd-live-work="' + Math.round(live.workSec) + '" data-vd-live-at="' + now + '" data-vd-live-paused="' + (live.paused ? "1" : "0") + '">' + esc(hm(live.workSec)) + "</span>", "violet"],
        ["Pace", '<span data-vd-live-tat data-vd-live-audio="' + (live.audioSec || 0) + '">' + esc(xx(lt)) + "</span>", ptone(lt), true]
      ]) + (live.fileSec ? '<p class="c-sub">Pace of each file</p>' + fileChips(live) : "");
    }
    if (!dayRecs.length) return html;

    /* Pace per set */
    var sets = recs.slice(-16).map(function (r) { return { r: r, t: r.audioSec ? r.workSec / r.audioSec : 0 }; });
    if (S.tipIdx != null && !sets[S.tipIdx]) S.tipIdx = null;
    var top = Math.max(3, Math.max.apply(null, sets.map(function (x) { return x.t; })) * 1.1);
    var line = (TARGET / top * 100).toFixed(1);
    html += h2("Pace per set", "limit " + TARGET + "×") + '<div class="c-pace' + (sets.length > 7 ? " many" : "") + '">' + sets.map(function (x, i) {
      return '<button type="button" class="' + pace(x.t) + '" data-vd-set-bar="' + i + '" aria-pressed="' + (S.tipIdx === i) + '" aria-label="' + esc(setLabel(x.r) + ", " + xx(x.t)) + '">' +
        '<i style="height:' + Math.max(5, x.t / top * 100).toFixed(1) + '%"><em>' + x.t.toFixed(2) + "</em></i></button>";
    }).join("") + '<span class="c-limit" style="bottom:' + line + '%"><b>' + TARGET + "×</b></span></div>";
    var tip = S.tipIdx == null ? null : sets[S.tipIdx];
    html += '<p class="c-sub">' + (tip
      ? "<b>" + esc(setLabel(tip.r)) + (tip.r.ticker ? ", " + esc(tip.r.ticker) : "") + "</b> at " + esc(timeIn(tip.r.start, IST)) + ". " + esc(mmss(tip.r.audioSec)) + " of audio in " + esc(hm(tip.r.workSec)) + "."
      : "Tap a bar for that set.") + "</p>";

    html += h2("Calls", focus ? "" : "tap one to see it alone") + '<div class="vd-chips">' + cl.map(function (c) {
      return '<button type="button" class="vd-chip" data-vd-call="' + esc(c.id) + '" aria-pressed="' + (focus === c) + '"><b>' + esc(c.ticker) + "</b> " + plural(c.sets, "set") + ", " + esc(xx(c.tat)) + "</button>";
    }).join("") + "</div>" + (focus ? '<p class="c-sub">You worked <b>' + esc(focus.ticker) + "</b> " + esc(View.range(focus.start, focus.end)) + ": " + esc(shortMin(focus.audio) + (focus.callSec ? " of " + shortMin(focus.callSec) : "") + ", " + hm(focus.work)) + " spent.</p>" : "");

    /* How the night went */
    var done = recs.filter(function (r) { return !r.live && r.audioSec; });
    if (!done.length) return html;
    var ds = sums(done), hours = ds.work / 3600;
    var fastest = done.reduce(function (b, r) { return !b || r.workSec / r.audioSec < b.workSec / b.audioSec ? r : b; }, null);
    var over = done.filter(function (r) { return r.workSec / r.audioSec > TARGET; }).length;
    var before = sums(records().filter(function (r) { var k = workday(r.start); return !r.live && k < day && k >= shiftKey(day, -7); }));
    var change = before.tat && ds.tat && !isCut(shiftKey(day, -7)) ? (ds.tat - before.tat) / before.tat * 100 : null;
    return html + h2("How it went") + View.tiles([
      ["Fastest", esc(xx(fastest.workSec / fastest.audioSec)) + "<small> " + esc(setLabel(fastest) + (focus || !fastest.ticker ? "" : ", " + fastest.ticker)) + "</small>", "green"],
      ["Over " + TARGET + "×", over + " of " + done.length, over ? "orange" : "green"],
      ["Per set", esc(hm(ds.work / done.length)) + "<small> " + esc(shortMin(ds.audio / done.length)) + " audio</small>", "violet"],
      ["Sets an hour", hours > .05 ? (done.length / hours).toFixed(1) : "—", "blue"]
    ].concat(change == null ? [] : [["Against last 7", (change > 0 ? "+" : "") + Math.round(change) + "%<small> " + esc(xx(ds.tat)) + " now, " + esc(xx(before.tat)) + " before</small>", change <= 0 ? "green" : "orange"]]));
  }

  /* ================= TAB 2: CALLS ================= */
  /* Each file of a set: its number, its length and, when the HUD timed it, its own pace. Like the HUD, it counts a
     file of the running set without a length as a full one. */
  function fileChips(r) {
    var f = r.files || [], fits = function (a) { return Array.isArray(a) && a.length === f.length ? a : null; }, durs = fits(r.durs), secs = fits(r.fileSec), full = r.live ? View.num(View.fields(S.data || {}).fileLen) : null;
    if (!f.length) return "";
    return '<div class="vd-files">' + f.map(function (n, i) {
      var len = durs && View.num(durs[i]) || full, t = secs && len && View.num(secs[i]) >= 1 ? secs[i] / len : 0;
      return '<span class="vd-fl"><b>#' + esc(n) + "</b>" + (durs ? " " + esc(mmss(durs[i])) : "") + (t ? ' <span class="' + tone(t) + '">' + xx(t) + "</span>" : "") + "</span>";
    }).join("") + "</div>";
  }
  function renderSetDetails(c) {
    return '<div class="vd-sets-wrap">' + c.recs.map(function (r) {
      var f = r.files || [];
      var t = r.audioSec ? r.workSec / r.audioSec : 0;
      return '<div class="vd-set-card">' +
        '<div class="vd-set-top">' +
          '<span class="vd-set-id">' + esc(setLabel(r)) + "</span>" +
          '<span class="vd-meta">' + esc(timeIn(r.start, IST)) + (r.fixed ? " (adj)" : "") + " · " + f.length + " file" + (f.length === 1 ? "" : "s") + "</span>" +
          '<span class="vd-tag ' + tone(t) + '"><i></i>' + esc(xx(t)) + (r.live ? " · live" : "") + "</span>" +
        "</div>" +
        '<div class="vd-meta">Audio ' + esc(mmss(r.audioSec)) + " · Work " + esc(hm(r.workSec)) + "</div>" +
        fileChips(r) +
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
    var wkRange = fmtKey(from, { day: "numeric", month: "short" }) + " to " + fmtKey(wk1 > cur ? cur : wk1, { day: "numeric", month: "short" });
    var pagerHtml = q ? "" : '<div class="c-title">' + h2(esc(wkName), esc(wkRange)) + '<div class="c-arrows">' +
      arrow('data-vd-cweek="1"', "left", "Previous week", S.weekOffset >= weeks - 1) + arrow('data-vd-cweek="-1"', "right", "Next week", S.weekOffset === 0) + "</div></div>";

    var byNight = [];
    var seen = {};
    list.forEach(function (c) {
      if (!seen[c.day]) { seen[c.day] = { day: c.day, calls: [] }; byNight.push(seen[c.day]); }
      seen[c.day].calls.push(c);
    });
    return pagerHtml + '<p class="c-sub">' + (list.length
      ? plural(list.length, "call") + (q ? " matching" : ", " + esc(shortMin(wkAudio)) + " of audio in " + esc(hm(wkWork))) + ". Tap a call for its sets."
      : q ? "No calls match " + esc(S.callFilter) + "." : "No calls recorded this week.") + "</p>" +
    byNight.map(function (g) {
      var a = 0, w = 0, whole = callTotal(g.calls);
      g.calls.forEach(function (c) { a += c.audio; w += c.work; });
      return "<h3>" + esc(fmtKey(g.day, { weekday: "long", day: "numeric", month: "short" })) + "<span>" + plural(g.calls.length, "call") + ", " + esc(shortMin(a) + (whole ? " of " + shortMin(whole) : "") + ", " + hm(w) + " spent, " + xx(a ? w / a : 0)) +
        (idle[g.day] >= 60 ? ", " + esc(hm(idle[g.day])) + " idle" : "") + "</span></h3>" +
      g.calls.map(function (c) {
        var open = Boolean(S.expandedCalls[c.id]);
        return '<button type="button" class="c-row" data-vd-open-call="' + esc(c.id) + '" aria-expanded="' + open + '"><b>' + esc(c.ticker) + "</b><p>" + esc(c.company || c.event || "Call") +
          "<small>" + esc([c.company ? c.event : "", plural(c.sets, "set"), shortMin(c.audio) + (c.callSec ? " of " + shortMin(c.callSec) : ""), hm(c.work) + " spent"].filter(Boolean).join(", ")) + "</small></p>" +
          '<em class="' + pace(c.tat) + '">' + esc(xx(c.tat)) + (c.live ? "<small>live</small>" : "") + "</em></button>" + (open ? renderSetDetails(c) : "");
      }).join("");
    }).join("");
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
    var sel = S.selNight && per[S.selNight] ? S.selNight : (nights.slice().reverse().find(function (k) { return per[k].sets; }) || cur);
    var tot = nights.reduce(function (a, k) {
      a.audio += per[k].audio; a.work += per[k].work; a.sets += per[k].sets; a.idle += per[k].idle;
      return a;
    }, { audio: 0, work: 0, sets: 0, idle: 0 });

    var cols = nights.map(function (k, idx) {
      var p = per[k];
      var lab = n <= 7 ? fmtKey(k, { weekday: "short" }).slice(0, 2)
        : n <= 31 ? (idx === 0 || idx === nights.length - 1 || +k.slice(8, 10) % 5 === 0 ? +k.slice(8, 10) : "")
          : (k.slice(8, 10) === "01" ? fmtKey(k, { month: "short" }) : "");
      return '<button type="button" data-vd-night="' + k + '" aria-pressed="' + (k === sel) + '" aria-label="' + esc(fmtKey(k, { day: "numeric", month: "short" }) + ", " + mins(p.audio)) + '">' +
        '<i' + (n <= 7 && p.audio ? ' data-m="' + esc(shortMin(p.audio)) + '"' : "") + ' style="height:' + (p.audio ? Math.max(4, p.audio / maxA * 100).toFixed(1) + "%" : "3px") + '"></i><span>' + esc(lab) + "</span></button>";
    }).join("");
    var p = per[sel];
    return '<div class="c-page">' + head("Calls", esc(hrs(tot.audio)) + " of your audio in the last " + (n === 7 ? "7 nights" : n === 30 ? "month" : "3 months")) + cutNote(nights[0]) +
      '<div class="c-seg" role="group" aria-label="Range">' + [[7, "7 nights"], [30, "1 month"], [90, "3 months"]].map(function (r) {
        return '<button type="button" data-vd-range="' + r[0] + '" aria-pressed="' + (r[0] === n) + '">' + r[1] + "</button>";
      }).join("") + "</div>" +
      '<div class="c-bars' + (n > 31 ? " thin" : "") + '">' + cols + "</div>" +
      '<p class="c-sub"><b>' + esc(fmtKey(sel, { weekday: "short", day: "numeric", month: "short" })) + "</b> " + (p.audio
        ? esc(shortMin(p.audio)) + ", " + plural(p.sets, "set") + " at " + esc(xx(p.work / p.audio)) : "No audio") + (p.idle >= 60 ? ", " + esc(hm(p.idle)) + " idle" : "") + "</p>" +
      View.tiles([["Time spent", esc(hm(tot.work)), "violet"], ["Average pace", esc(xx(tot.audio ? tot.work / tot.audio : 0)), ptone(tot.audio ? tot.work / tot.audio : 0), true]].concat(tot.idle >= 60 ? [["Idle", esc(hm(tot.idle)), "acc"]] : [])) +
      '<div class="vd-search-wrap">' + ico("search") +
        '<input type="search" id="vd-call-search" placeholder="Ticker, company or event" value="' + esc(S.callFilter) + '" aria-label="Search calls">' +
        (S.callFilter ? '<button type="button" class="vd-search-clear" data-vd-clear-search aria-label="Clear search">' + ico("x") + "</button>" : "") +
      "</div>" +
      '<div id="vd-calls-list-wrap">' + renderCallsListOnly(all, nights, idle) + "</div></div>";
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

  /* How a number changed since last month, or nothing when there is no last month to compare with. */
  function delta(a, b, lowerBetter) {
    if (!a || !b) return "";
    var d = (a - b) / b * 100;
    if (Math.abs(d) < 0.5) return "<small> ±0%</small>";
    return '<small class="' + ((lowerBetter ? d < 0 : d > 0) ? "good" : "over") + '"> ' + (d > 0 ? "+" : "") + Math.round(d) + "%</small>";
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
    var P = monthAgg(isCut(prev + "-01") ? [] : all, prev, upto); // a month with missing nights can't be compared with

    var keys = [];
    for (var d = 1; d <= nDays; d++) keys.push(key(y, m, d));
    var monName = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
    var prevName = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(pd);
    var firstMon = all.length ? workday(all.reduce(function (a, r) { return Math.min(a, r.start); }, Infinity)).slice(0, 7) : mon;

    var sel = S.monSel && S.monSel.slice(0, 7) === mon ? S.monSel : (keys.slice().reverse().find(function (k) { return A.per[k]; }) || null);
    var maxA = Math.max(30 * 60, Math.max.apply(null, keys.map(function (k) { return A.per[k] ? A.per[k].audio : 0; })));
    var MARK = { paid_leave: "L", personal_leave: "U", public_holiday: "H", overtime: "O" };
    var cells = ["M", "T", "W", "T", "F", "S", "S"].map(function (w) { return "<span>" + w + "</span>"; }).join("");
    for (var i = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; i > 0; i--) cells += "<div></div>";
    keys.forEach(function (k) {
      var p = A.per[k], mark = l.days[k] && MARK[l.days[k].type], share = p ? p.audio / maxA : 0;
      cells += '<button type="button" class="' + (p ? "w" : "") + (share && share < .3 ? " low" : "") + (k === cur ? " t" : "") + (weekday(k) % 6 === 0 ? " off" : "") + '" data-vd-mnight="' + k + '" aria-pressed="' + (k === sel) + '"' +
        (p ? ' style="--heat:' + Math.round(32 + 68 * share) + '%"' : "") + ">" + +k.slice(8, 10) + (p ? "<b>" + Math.round(p.audio / 60) + "</b>" : mark ? '<b class="mark">' + mark + "</b>" : "") + "</button>";
    });

    var note = "";
    if (sel) {
      var e = l.days[sel];
      note = A.per[sel] ? nightRow(sel, A.per[sel].recs) : '<p class="c-sub"><b>' + esc(fmtKey(sel, { weekday: "short", day: "numeric", month: "short" })) + "</b> " +
        (e ? esc(TYPE_LABELS[e.type] || e.type) + (e.label && e.label !== TYPE_LABELS[e.type] ? ", " + esc(e.label) : "") : "No sets recorded") + "</p>";
    }
    var nights = Object.keys(A.per).sort().reverse();
    var best = nights.slice().sort(function (a, b) { return A.per[b].audio - A.per[a].audio; })[0];
    var n = A.recs.length, parts = [["good", A.pace.good, "under " + GOOD + "×"], ["ok", A.pace.ok, GOOD + " to " + TARGET + "×"], ["over", A.pace.over, "over " + TARGET + "×"]];
    return '<div class="c-page">' + head(esc(monName), "Minutes of your audio each night",
        arrow('data-vd-mon="-1"', "left", "Previous month", mon <= firstMon), arrow('data-vd-mon="1"', "right", "Next month", isCur)) + cutNote(mon + "-01") +
      '<div class="c-cal">' + cells + "</div>" + note +
      View.tiles([
        ["Nights", A.nights + delta(A.nights, P.nights), "acc"], ["Calls", A.calls.length + delta(A.calls.length, P.calls.length), "blue"],
        ["Audio", esc(hrs(A.sm.audio)) + delta(A.sm.audio, P.sm.audio), "violet"], ["Time spent", esc(hrs(A.sm.work)) + delta(A.sm.work, P.sm.work), "pink"],
        ["Sets", n, "green"], ["Average pace", esc(xx(A.sm.tat)) + delta(A.sm.tat, P.sm.tat, true), ptone(A.sm.tat), true]
      ].concat(A.nights ? [["Per night", esc(shortMin(A.sm.audio / A.nights)), "blue"], ["Sets a night", (n / A.nights).toFixed(1), "pink"],
        ["Biggest night", esc(fmtKey(best, { day: "numeric", month: "short" })) + "<small> " + Math.round(A.per[best].audio / 60) + "m</small>", "orange"]] : [])) +
      (P.recs.length ? '<p class="c-sub">Changes compare with ' + esc(prevName) + (upto ? " 1 to " + upto : "") + ". A lower average is better.</p>" : "") +
      (n ? h2("Sets by pace", Math.round((A.pace.good + A.pace.ok) / n * 100) + "% inside the limit") +
        '<div class="c-split">' + parts.map(function (p) { return p[1] ? '<i class="' + p[0] + '" style="flex:' + p[1] + '">' + p[1] + "</i>" : ""; }).join("") + "</div>" +
        '<div class="c-key">' + parts.map(function (p) { return '<span><i class="' + p[0] + '"></i>' + p[2] + ", " + Math.round(p[1] / n * 100) + "%</span>"; }).join("") + "</div>" +
        h2("Nights") + nights.map(function (k) { return nightRow(k, A.per[k].recs); }).join("") : "") + "</div>";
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

    var sel = S.seasonDay && S.seasonDay.slice(0, 7) === mon ? S.seasonDay : s.today.slice(0, 7) === mon ? s.today : "";
    var note = "";
    var cells = ["M", "T", "W", "T", "F", "S", "S"].map(function (d) { return '<div class="vd-wd">' + d + "</div>"; }).join("");
    for (var i = 0; i < 42; i++) {
      var dt = new Date(start + i * 864e5);
      var k = key(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
      var out = dt.getUTCMonth() !== m - 1;
      if (out && i >= 35) break;
      var rec = l.days[k];
      var cls = ["vd-day"], notes = [];
      if (out) {
        cls.push("out");
      } else {
        if (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) { cls.push("we"); notes.push("weekend"); }
        if (s.valid && k >= cfg.start && k <= cfg.end) {
          cls.push("ss");
          notes.push("season");
          if (k === cfg.start || k === cfg.end) cls.push("edge");
        }
        if (k === cfg.next) { cls.push("next"); notes.push("next season starts"); }
        if (rec) {
          cls.push(rec.type === "paid_leave" ? "paid" : rec.type === "personal_leave" ? "unpaid" : rec.type === "overtime" ? "hol o" : "hol");
          notes.push(rec.label && rec.label !== TYPE_LABELS[rec.type] ? String(rec.label) : (TYPE_LABELS[rec.type] || String(rec.type)).toLowerCase());
        }
        if (worked.has(k)) { cls.push("worked"); notes.push("worked"); }
        if (k === s.today) { cls.push("today"); notes.push("today"); }
      }
      if (k === sel) note = notes.join(", ") || "nothing marked";
      cells += out ? '<div class="vd-day out"></div>' : '<button type="button" class="' + cls.join(" ") + '" data-vd-sday="' + k + '" aria-pressed="' + (k === sel) + '">' + dt.getUTCDate() + "</button>";
    }

    return '<div class="vd-cal-head">' +
      '<button type="button" class="vd-icon-btn" data-vd-smonth="-1" aria-label="Previous month">' + ico("left") + "</button>" +
      "<h3>" + esc(title) + "</h3>" +
      '<button type="button" class="vd-icon-btn" data-vd-smonth="1" aria-label="Next month">' + ico("right") + "</button>" +
    "</div>" +
    '<div class="vd-cal-grid">' + cells + "</div>" +
    (sel ? '<p class="c-sub vd-daynote"><b>' + esc(fmtKey(sel, { weekday: "short", day: "numeric", month: "short" })) + ":</b> " + esc(note.charAt(0).toUpperCase() + note.slice(1)) + "</p>" : "") +
    '<div class="vd-legend"><span><i class="l-ss"></i>Season</span><span><i class="l-paid"></i>Paid</span><span><i class="l-unpaid"></i>Unpaid</span><span><i class="l-hol"></i>Holiday</span><span><i class="o"></i>Overtime</span><span><i class="l-next"></i>Next</span><span><i class="l-w"></i>Worked</span></div>';
  }

  /* One tick for each work night of the season, with leave marked, or for each day of the break after it.
     Nothing when there are too many to tell apart on a phone. */
  function seasonTicks(l, s) {
    var cfg = s.cfg, gap = s.phase === "complete" && s.gap, html = "", n = 0;
    for (var k = gap ? shiftKey(cfg.end, 1) : cfg.start; gap ? k < cfg.next : k <= cfg.end; k = shiftKey(k, 1)) {
      var e = l.days[k];
      if (gap || isWorking(k, l)) html += '<i class="' + (k < s.today ? "d" : k === s.today ? "t" : "") + '"></i>';
      else if (e && weekday(k) % 6 !== 0) html += '<i class="l"></i>';
      else continue;
      n++;
    }
    return n && n <= 90 ? '<div class="ticks" aria-hidden="true">' + html + "</div>" : "";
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
    var perNight = {};
    inSeason.forEach(function (r) { var k = workday(r.start); perNight[k] = (perNight[k] || 0) + (r.audioSec || 0); });
    var workedCount = Object.keys(perNight).length;
    var best = Object.keys(perNight).sort(function (x, y) { return perNight[y] - perNight[x]; })[0];

    /* With the oldest sets left out, the totals start at the first night that was sent, or there are none for this season. */
    var from = s.valid && isCut(cfg.start) ? cutDay() : "", gone = from > cfg.end;
    var got = function (v) { return gone ? "—" : v; };

    var dl = function (k, y) { return fmtKey(k, { weekday: "short", day: "numeric", month: "short", year: y ? "numeric" : undefined }); };
    var short = function (k) { return fmtKey(k, { day: "numeric", month: "short" }); };
    var title, detail, pct = s.pct, a = cfg.start, z = cfg.end;
    if (s.phase === "unset") {
      title = "No season set";
      detail = "Add the dates below. Weekends, leave and holidays aren’t counted.";
    } else if (s.phase === "upcoming") {
      title = plural(s.until, "day") + " to go";
      detail = plural(s.total, "work night") + " from " + dl(cfg.start) + " to " + dl(cfg.end, true);
    } else if (s.phase === "active") {
      title = plural(s.left, "work night") + " left";
      detail = "Counting tonight. " + s.done + " of " + s.total + " done";
    } else if (s.phase === "stale") {
      title = "Season started";
      detail = "It began " + dl(cfg.next) + ". Update the dates below to follow it.";
    } else if (isKey(cfg.next)) {
      title = plural(s.untilNext, "day") + " off-season";
      detail = "Next season starts " + dl(cfg.next, true);
      if (s.gap) { pct = s.breakPct; a = cfg.end; z = cfg.next; }
    } else {
      title = "Season done";
      detail = "It ended " + dl(cfg.end, true) + ". Add the next one below.";
    }

    var sDraft = S.drafts.season || cfg;
    var shDraft = S.drafts.shift || l.shift;
    var paired = isAdminPaired();
    var seasonOpen = S.openEditors.season != null ? S.openEditors.season : !s.valid;
    var shiftOpen = Boolean(S.openEditors.shift);

    pct = Math.min(100, Math.max(0, pct));
    return '<div class="c-page">' + head(esc(title), esc(detail)) + (s.valid ? cutNote(cfg.start) : "") +
      (s.valid ? (seasonTicks(l, s) || '<div class="c-progress"><i style="width:' + pct.toFixed(1) + '%"></i></div>') + '<div class="c-ends"><span>' + esc(short(a)) + "</span><span>" + Math.round(pct) + "% " + (s.phase === "complete" && s.gap ? "of the break" : "done") + "</span><span>" + esc(short(z)) + "</span></div>" : "") +
      (s.valid ? h2(s.phase === "active" ? "This season" : s.phase === "upcoming" ? "Next season" : "Last season", esc(short(cfg.start) + " to " + short(cfg.end) + (from > cfg.start && !gone ? ", counted from " + short(from) : ""))) + View.tiles(!workedCount && !cs.length ? [["Work nights", s.total, "acc"]] : [ // a season with nothing worked has only its length to show
        ["Work nights", s.total, "acc"], ["Worked", got(workedCount), "green"], ["Calls", got(cs.length), "blue"], ["Sets", got(ss.sets), "pink"],
        ["Audio", got(esc(hrs(ss.audio))), "violet"], ["Biggest night", best ? esc(short(best)) + "<small> " + Math.round(perNight[best] / 60) + "m</small>" : "—", "orange"],
        ["Average pace", esc(xx(ss.tat)), ptone(ss.tat), true]
      ]) : "") +
      '<section class="c-season">' + renderSeasonCalendar(l, s, worked) + "</section>" +
      '<section>' +
        '<details class="vd-fold" data-vd-details="season"' + (seasonOpen ? " open" : "") + ">" +
          '<summary><div><h2>Season dates</h2><div class="vd-meta">' + (s.valid ? esc(dl(cfg.start) + " – " + dl(cfg.end, true)) : "Not set") + '</div></div><span class="vd-chev"></span></summary>' +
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

      '<section>' +
        '<details class="vd-fold" data-vd-details="shift"' + (shiftOpen ? " open" : "") + ">" +
          '<summary><div><h2>Shift hours</h2><div class="vd-meta">' + esc(shiftLabel(l)) + '</div></div><span class="vd-chev"></span></summary>' +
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
      return '<section><h2>This cycle</h2><div class="vd-empty">Set your contract start date below to track monthly accrual.</div></section>';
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

    return '<section>' +
      '<h2>This cycle <span>one day credited a month</span></h2>' +
      '<div class="vd-cycle-grid">' + cells + "</div>" +
      selInfo +
      '<div class="vd-legend"><span><i class="l-dp"></i>Paid</span><span><i class="l-du"></i>Unpaid</span><span><i class="l-hol"></i>Holiday</span><span><i class="o"></i>Overtime</span></div>' +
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
        var tCls = d.type === "paid_leave" ? "paid" : d.type === "personal_leave" ? "unpaid" : d.type === "overtime" ? "hol o" : "hol";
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
        var tCls = item.type === "paid_leave" ? "paid" : item.type === "personal_leave" ? "unpaid" : item.type === "overtime" ? "hol o" : "hol";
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

    var pips = "", ready = Math.max(0, Math.floor(b.balance)), used = Math.min(b.used, b.annual);
    for (var i = 0; i < Math.min(b.annual, 60); i++) pips += '<i class="' + (i < used ? "used" : i < used + ready ? "ready" : "later") + '"></i>';
    var later = Math.max(0, b.annual - used - ready);
    return '<div class="c-page">' +
      (b.cycleStart
        ? head(plural(+fmtN(b.balance), "day") + " left", "Paid leave, " + esc(fmtKey(b.cycleStart, { day: "numeric", month: "long", year: "numeric" }) + " to " + fmtKey(b.cycleEnd, { day: "numeric", month: "long", year: "numeric" }))) +
          '<div class="c-pips" aria-hidden="true">' + pips + '</div><div class="c-key"><span><b>' + used + "</b> used</span><span><b>" + ready + "</b> ready</span>" + (later ? "<span><b>" + later + "</b> still to be credited</span>" : "") + "</div>"
        : head("Leave", "Add your contract start date below to track paid leave")) +
      renderCycleStrip(l, b, today) +
      View.tiles([["Paid", paidAll + (b.cycleStart && b.used !== paidAll ? "<small>, " + b.used + " this cycle</small>" : ""), "green"], ["Unpaid", unpaidAll, "orange"], ["Holidays", holAll, "violet"], ["Overtime", otAll, "blue"],
        ["Coming up", entries.length - taken.length, "pink"]].concat(b.cycleStart ? [["Credited", fmtN(b.accrued) + "<small> of " + esc(b.annual) + "</small>", "acc"]] : [])) +
      '<section>' + h2("Add leave") + addLeaveBody + "</section>" +
      '<section>' + h2("Taken and coming up", entries.length + " recorded") + entriesHtml + "</section>" +
      '<section>' +
        '<details class="vd-fold" data-vd-details="contract"' + (contractOpen ? " open" : "") + ">" +
          '<summary><div><h2>Contract &amp; Backup</h2><div class="vd-meta">' + (l.profile.contractStart ? "Since " + esc(fmtKey(l.profile.contractStart, { day: "numeric", month: "short", year: "numeric" })) + " · " + (l.profile.annualPaidLeave || 12) + "/yr" : "Configure contract or export JSON") + '</div></div><span class="vd-chev"></span></summary>' +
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
              '<span class="vd-meta">Your sets, season and leave as a file.' + (cutText() ? " " + esc(cutText()) : "") + "</span>" +
              '<button type="button" class="vd-btn" data-vd-export>' + ico("down") + "Export JSON</button>" +
            "</div>" +
          "</div>" +
        "</details>" +
      "</section>" +
      '<section>' +
        '<details class="vd-fold" data-vd-details="delhistory"' + (delHistoryOpen ? " open" : "") + ">" +
          '<summary><div><h2>Deletion history</h2><div class="vd-meta">' + delHistory.length + " moved · out of sight</div></div><span class=\"vd-chev\"></span></summary>" +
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

    var agoEl = S.container.querySelector("[data-vd-ago]");
    if (agoEl) agoEl.textContent = ago(+agoEl.dataset.vdAgo);

    var onCallEl = S.container.querySelector("[data-vd-on-call]");
    if (onCallEl) onCallEl.textContent = View.clock(now - onCallEl.dataset.vdOnCall);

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
      S.drafts.leave._edited = true;
      saveDraftsToStorage();
      return;
    }
    var l = ledger();
    if (grp === "season") {
      if (!S.drafts.season) S.drafts.season = Object.assign({}, l.seasonConfig);
      S.drafts.season[fld] = value;
      saveDraftsToStorage();
    } else if (grp === "shift") {
      if (!S.drafts.shift) S.drafts.shift = Object.assign({}, l.shift);
      S.drafts.shift[fld] = value;
      saveDraftsToStorage();
    } else if (grp === "contract") {
      if (!S.drafts.contract) S.drafts.contract = Object.assign({}, l.profile);
      S.drafts.contract[fld] = value;
      saveDraftsToStorage();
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

      if (btn.hasAttribute("data-vd-refresh")) {
        vdHaptic("light");
        triggerSync();
        return;
      }
      if (btn.hasAttribute("data-vd-day")) {
        vdHaptic("light");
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
        vdHaptic("light");
        S.selectedDay = null;
        S.focusCallKey = null;
        S.tipIdx = null;
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-call")) {
        vdHaptic("light");
        var cid = btn.getAttribute("data-vd-call");
        S.focusCallKey = cid && S.focusCallKey !== cid ? cid : null;
        S.tipIdx = null;
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-set-bar")) {
        vdHaptic("light");
        var idx = +btn.getAttribute("data-vd-set-bar");
        S.tipIdx = S.tipIdx === idx ? null : idx;
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-range")) {
        vdHaptic("light");
        S.callsRange = +btn.getAttribute("data-vd-range");
        S.selNight = null;
        S.weekOffset = 0;
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-night")) {
        vdHaptic("light");
        var nk = btn.getAttribute("data-vd-night");
        S.selNight = nk;
        S.weekOffset = Math.max(0, Math.round((utcOf(weekOf(workday(Date.now()))) - utcOf(weekOf(nk))) / 6048e5));
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-cweek")) {
        vdHaptic("light");
        S.weekOffset = Math.max(0, (S.weekOffset || 0) + (+btn.getAttribute("data-vd-cweek")));
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-clear-search")) {
        vdHaptic("light");
        S.callFilter = "";
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-open-call")) {
        vdHaptic("light");
        var ocid = btn.getAttribute("data-vd-open-call");
        S.expandedCalls[ocid] = !S.expandedCalls[ocid];
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-mon")) {
        vdHaptic("light");
        var dmo = +btn.getAttribute("data-vd-mon");
        var baseMon = S.monthDate || workday(Date.now()).slice(0, 7);
        var md = new Date(Date.UTC(+baseMon.slice(0, 4), +baseMon.slice(5, 7) - 1 + dmo, 1));
        S.monthDate = md.getUTCFullYear() + "-" + pad2(md.getUTCMonth() + 1);
        S.monSel = null;
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-mnight")) {
        vdHaptic("light");
        S.monSel = btn.getAttribute("data-vd-mnight");
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-open-night")) {
        vdHaptic("light");
        var targetNight = btn.getAttribute("data-vd-open-night");
        S.selectedDay = targetNight === workday(Date.now()) ? null : targetNight;
        S.focusCallKey = null;
        S.tipIdx = null;
        changeTab("overview");
        return;
      }
      if (btn.hasAttribute("data-vd-smonth")) {
        vdHaptic("light");
        var dm = +btn.getAttribute("data-vd-smonth");
        var sMon = S.seasonCalMonth || dateIn(Date.now(), IST).slice(0, 7);
        var sd = new Date(Date.UTC(+sMon.slice(0, 4), +sMon.slice(5, 7) - 1 + dm, 1));
        S.seasonCalMonth = sd.getUTCFullYear() + "-" + pad2(sd.getUTCMonth() + 1);
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-sday")) {
        vdHaptic("light");
        S.seasonDay = btn.getAttribute("data-vd-sday");
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-cycle-mon")) {
        vdHaptic("light");
        var cm = btn.getAttribute("data-vd-cycle-mon");
        S.cycleSelMonth = S.cycleSelMonth === cm ? null : cm;
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-leave-type")) {
        vdHaptic("light");
        S.drafts.leave.type = btn.getAttribute("data-vd-leave-type");
        S.drafts.leave._edited = true;
        saveDraftsToStorage();
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-del-ask")) {
        vdHaptic("light");
        S.pendingDelete = btn.getAttribute("data-vd-del-ask");
        renderCurrent();
        return;
      }
      if (btn.hasAttribute("data-vd-del-cancel")) {
        vdHaptic("light");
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
        vdHaptic("light");
        if (S.undoTimer) clearTimeout(S.undoTimer);
        S.undoDelete = {
          day: delKey,
          label: fmtKey(delKey, { day: "numeric", month: "short" }),
          expiresAt: Date.now() + 6500
        };
        S.undoTimer = setTimeout(function () {
          S.undoDelete = null;
          S.undoTimer = null;
          renderCurrent();
        }, 6500);
        sendCommand({ action: "delete_leave", day: delKey });
        return;
      }
      if (btn.hasAttribute("data-vd-undo-del")) {
        var u = S.undoDelete;
        if (!u) return;
        S.undoDelete = null;
        if (S.undoTimer) {
          clearTimeout(S.undoTimer);
          S.undoTimer = null;
        }
        vdHaptic("confirm");
        sendCommand({ action: "restore_leave", day: u.day });
        return;
      }
      if (btn.hasAttribute("data-vd-undo-dismiss")) {
        vdHaptic("light");
        S.undoDelete = null;
        if (S.undoTimer) {
          clearTimeout(S.undoTimer);
          S.undoTimer = null;
        }
        renderCurrent();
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
        vdHaptic("light");
        sendCommand({ action: "restore_leave", day: rDay, historyId: rId });
        return;
      }
      if (btn.hasAttribute("data-vd-export")) {
        vdHaptic("light");
        var l = ledger(), dash = dashRoot() || {}, d = S.data || {};
        /* The ledger's own keys stay at the top as well: that is what the Mac's import reads. */
        var backup = Object.assign({}, l, { updatedAt: d.published || d.seen || Date.now(), history: Array.isArray(dash.history) ? dash.history : [], live: dash.live || null, ledger: l });
        /* A file with fewer sets than historyTotal starts at historyFrom: the older ones are on the Mac. */
        if (View.num(dash.historyTotal) != null) backup.historyTotal = dash.historyTotal;
        if (cutText()) backup.note = cutText();
        if (View.num(dash.historyFrom)) backup.historyFrom = dash.historyFrom;
        var fname = "cadence-backup-" + dateIn(Date.now(), IST) + ".json";
        exportBackup(JSON.stringify(backup, null, 2), fname);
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
        S.drafts.season = null;
        saveDraftsToStorage();
        form.querySelectorAll("[data-vd-dirty]").forEach(function (el) { delete el.dataset.vdDirty; });
        vdHaptic("light");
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
        S.drafts.shift = null;
        saveDraftsToStorage();
        form.querySelectorAll("[data-vd-dirty]").forEach(function (el) { delete el.dataset.vdDirty; });
        vdHaptic("light");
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
        S.drafts.leave = { date: null, type: "paid_leave", label: "", _edited: false };
        saveDraftsToStorage();
        form.querySelectorAll("[data-vd-dirty]").forEach(function (el) { delete el.dataset.vdDirty; });
        vdHaptic("light");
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
        S.drafts.contract = null;
        saveDraftsToStorage();
        form.querySelectorAll("[data-vd-dirty]").forEach(function (el) { delete el.dataset.vdDirty; });
        vdHaptic("light");
        sendCommand({ action: "save_contract", profile: { contractStart: cs, annualPaidLeave: Math.round(an) } });
      }
    };

    containerEl.addEventListener("click", onClick);
    containerEl.addEventListener("input", onInput);
    containerEl.addEventListener("change", onChange);
    containerEl.addEventListener("toggle", onToggle, true);
    containerEl.addEventListener("submit", onSubmit);

    S.boundContainer = containerEl;
    S.listeners = {
      onClick: onClick,
      onInput: onInput,
      onChange: onChange,
      onToggle: onToggle,
      onSubmit: onSubmit
    };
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
    syncDraftsWithLedger(ledger());
    if (S.undoDelete && Date.now() >= S.undoDelete.expiresAt) {
      S.undoDelete = null;
      if (S.undoTimer) {
        clearTimeout(S.undoTimer);
        S.undoTimer = null;
      }
    }
    var tab = TABS.indexOf(S.tab) >= 0 ? S.tab : "overview";
    var bodyHtml = "";
    if (tab === "overview") bodyHtml = renderOverview();
    else if (tab === "calls") bodyHtml = renderCalls();
    else if (tab === "month") bodyHtml = renderMonth();
    else if (tab === "season") bodyHtml = renderSeason();
    else bodyHtml = renderLeave();

    var undoBannerHtml = "";
    if (S.undoDelete) {
      undoBannerHtml =
        '<div class="vd-undo-toast" role="status" aria-live="polite">' +
          '<span class="vd-undo-msg">Moved ' + esc(S.undoDelete.label) + " to history</span>" +
          '<div class="vd-undo-actions">' +
            '<button type="button" class="vd-btn sm primary vd-undo-btn" data-vd-undo-del="1">Undo</button>' +
            '<button type="button" class="vd-undo-close" data-vd-undo-dismiss="1" aria-label="Dismiss">&times;</button>' +
          "</div>" +
        "</div>";
    }

    var html = '<div class="vadu-dash" data-vd-tab="' + tab + '">' + bodyHtml + undoBannerHtml + "</div>";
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
    if (S.undoTimer) {
      clearTimeout(S.undoTimer);
      S.undoTimer = null;
    }
    if (S.syncTimer) {
      clearTimeout(S.syncTimer);
      S.syncTimer = null;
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
