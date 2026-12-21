/* The pieces both phones share: the hero panel, the night strip and the number tiles. */
(function (global) {
  "use strict";
  var Status = global.CadenceStatus;
  var DAY = 86400000, IST = 19800000, CHAR = 3.3;
  /* "r,g,b" strings: the CSS and the widgets read the same colours. The free colour follows the Appearance setting. */
  var FREE = { spectrum: "110,168,255", aurora: "201,139,255", ember: "255,138,128", lagoon: "45,212,191", rainbow: "255,160,150", dreams: "155,200,255", lavender: "244,143,197", cucumber: "160,214,110" };
  var GLOW = { call: "255,150,64", fin: "245,211,63", off: "180,156,255", rest: "180,156,255", lost: "140,150,168" };
  var TONES = ["acc", "blue", "violet", "green", "orange", "pink"];
  var GEAR = '<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/></svg>';

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function clock(ms) {
    var s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, "0");
    return h ? h + ":" + String(m).padStart(2, "0") + ":" + x : m + ":" + x;
  }
  function length(ms) {
    var m = Math.max(0, Math.floor(ms / 60000));
    return m < 60 ? m + "m" : Math.floor(m / 60) + "h " + m % 60 + "m";
  }
  function hour(ms) { return Status.time(ms).replace(":00", ""); }
  function dayKey(ms) { return new Date(Math.floor((ms + 1800000) / DAY) * DAY).toISOString().slice(0, 10); } // turns over at 5 AM IST

  /* The live fields: tonight's last known ones when the Mac has gone quiet. */
  function fields(d) { return d.online === false && d.last ? d.last : d; }

  function entry(d, key) {
    var ledger = d.dashboard && d.dashboard.ledger, e = ledger && ledger.days && ledger.days[key];
    if (e) return e;
    return ((d.leave && d.leave.entries) || []).filter(function (x) { return x && x.day === key; })[0] || null;
  }
  function offName(d, key) {
    var e = entry(d, key), type = e && e.type;
    if (type === "overtime") return "";
    if (type === "public_holiday") return e.label || "Holiday";
    if (type === "paid_leave" || type === "personal_leave") return "On leave";
    return new Date(key + "T00:00:00Z").getUTCDay() % 6 === 0 ? "Weekend" : "";
  }
  function minutes(v, other) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) v = other;
    return +v.slice(0, 2) * 60 + +v.slice(3);
  }
  /* The shift of the workday that `at` belongs to. */
  function schedule(d, at) {
    var a = minutes(d.shiftStart, "18:30"), b = minutes(d.shiftEnd, "04:00"), key = dayKey(at);
    function begins(k) { return Date.parse(k + "T00:00:00Z") - IST + a * 60000; }
    var from = begins(key), to = from + ((b - a + 1440) % 1440 || 1440) * 60000, off = offName(d, key), next = from;
    if (off || at >= from) {
      for (var i = 1, k = key; i < 90; i++) {
        k = new Date(Date.parse(key + "T00:00:00Z") + i * DAY).toISOString().slice(0, 10);
        if (!offName(d, k)) { next = begins(k); break; }
      }
    }
    return { key: key, start: String(Math.floor(a / 60)).padStart(2, "0") + ":" + String(a % 60).padStart(2, "0"), from: from, to: to, off: off, inShift: !off && at >= from && at < to, next: next };
  }

  function glance(d, o) {
    var f = fields(d), s = schedule(d, o.now);
    var g = Status.glance({
      mode: o.mode, now: o.now, seen: Number(d.seen) || 0, start: Number(f.start) || 0, idle: Number(f.idle) || 0, next: Number(f.next) || 0,
      ended: Boolean(f.ended), low: Number(f.low) || 0, high: Number(f.high) || 0, left: num(f.left) == null ? -1 : f.left,
      inShift: s.inShift, off: s.off, nextShift: s.next, shiftStart: s.start
    });
    if (o.paired === false || (o.paused && g.key !== "off" && g.key !== "rest")) {
      g = { key: "lost", label: "Cadence", up: 0, down: 0, unit: "", word: o.paired === false ? "Not paired" : "Paused",
        when: o.paired === false ? "Enter your pairing code to connect" : "Live updates are off on this phone", stopped: true };
    }
    return g;
  }

  function files(n) { return n + (n === 1 ? " file left" : " files left"); }
  /* A count or length from the Mac, or null when it is missing or not a number. */
  function num(v) { return typeof v === "number" && isFinite(v) && v >= 0 ? v : null; }
  /* Vadu's share of the files left. It can be above the call's own count: a file that is unsaved again still counts as done for the call. */
  function yours(f) {
    var left = num(f.left), mine = num(f.mine);
    return !left || mine == null || mine > left ? "" : mine === left ? ", all yours" : ", " + (mine || "none") + " yours";
  }
  function range(a, b) {
    var x = Status.time(a), y = Status.time(b);
    return x === y ? x : (x.slice(-2) === y.slice(-2) ? x.slice(0, -3) : x) + " – " + y;
  }
  /* The call the Mac has on screen, without its ticker. */
  function callName(f) {
    var name = String(f.callName || "").split(" · ").filter(Boolean);
    return (name.length > 2 ? name.slice(1) : name).join(", ");
  }
  /* Since when the set on screen has been waiting for its audio, or 0. */
  function waiting(f) { return f.wait && f.wait.k === "wait" && num(f.wait.t) || 0; }
  function detail(d, o, g) {
    var f = fields(d), J = o.mode === "jaanu";
    if (g.stopped) return "";
    if (g.key === "off") return "Alerts are paused until then";
    if (g.key === "lost") return J ? "Still trying to reach Vadu’s Mac" : "Your Mac may be asleep, still trying";
    if (J) {
      var idle = Number(f.idle) || 0;
      if (g.key === "next") return "That’s the next call" + (idle && o.now - idle >= 60000 ? ". Free for " + length(o.now - idle) + " so far" : "");
      if (g.key === "call") return [f.mine == null ? "" : f.mine + " assigned", f.ended === false ? "The stream is still going" : ""].filter(Boolean).join(". ");
      if (g.key === "fin") return "Stream ended" + (f.left == null ? "" : ", " + files(f.left)) + (Number(f.start) ? ". On this call for " + length(o.now - Number(f.start)) : "");
      return g.key === "idle" ? "No next call shown yet" : "";
    }
    var name = callName(f), wait = waiting(f);
    if (g.key === "fin") return [f.left == null ? "" : files(f.left) + yours(f), name].filter(Boolean).join(". ");
    if (g.key === "call") return [name, num(f.low) != null && num(f.high) ? "Done around " + range(d.seen + f.low * 1000, d.seen + f.high * 1000) : f.mine === 0 ? "Nothing left for you on this call" : ""].filter(Boolean).join(". ");
    if (g.key === "idle" && wait) {
      var waited = (d.online === false ? d.seen : o.now) - wait, m = Math.floor(waited / 60000);
      return "Waiting for your audio" + (m < 1 ? "" : ", " + (m < 60 ? m + " min" : length(waited)));
    }
    return name || (g.key === "idle" ? "No next call shown yet" : "");
  }
  /* Vadu's way to the chat, beside the gear. phone.js counts the unread messages; without a count there is no button. */
  function chat(d, o) {
    var n = o.mode === "vadu" ? num(d.chatUnread) : null;
    if (n == null) return "";
    var label = n > 99 ? "99+" : String(n);
    return '<button type="button" class="c-chat" aria-label="Chat' + (n ? ", " + label + " unread" : "") + '" onclick="select(\'chat\')"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4 20l1.8-4.6A7.5 7.5 0 1 1 20 11.5Z"/></svg>' + (n ? '<i class="c-dot">' + label + "</i>" : "") + "</button>";
  }

  function hero(d, o) {
    d = d || {};
    var g = glance(d, o), ms = g.up ? o.now - g.up : g.down - o.now, big;
    if (g.up || g.down) big = '<div class="c-num' + (ms >= 3600000 ? " long" : "") + '"' + (ms >= 36000000 ? ' style="font-size:min(68px,17.5vw)"' : "") + ">" + clock(ms) + "</div>";
    else {
      var size = g.unit ? 88 : Math.max(40, Math.min(78, Math.floor(610 / g.word.length)));
      big = '<div class="c-num word" style="--size:' + size + '">' + esc(g.word) + (g.unit ? "<small>" + g.unit + "</small>" : "") + "</div>";
    }
    var what = detail(d, o, g), button = "", f = fields(d);
    if (g.key === "lost" && o.paired !== false) button = '<button type="button" class="c-btn" onclick="reconnect()">Reconnect</button>';
    else if (o.paired === false && o.mode === "vadu") button = '<button type="button" class="c-btn" onclick="openChecklist()">Enter pairing code</button>';
    var date = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long" }).format(new Date(o.now)).replace(",", "");
    /* Free time runs from the shift's start to now, or to the last update when the Mac is quiet. */
    var w = schedule(d, o.now), items = gaps(o.items || [], Math.min(w.to, g.key === "lost" ? Number(d.seen) || 0 : o.now), w.from);
    var night = g.stopped || g.key === "off" || g.key === "rest" ? "" : strip(items, w, { now: o.now, next: Number(f.next) || 0 });
    return { key: g.key, glance: g,
      html: '<div class="c-bar"><b>' + date + "</b>" + chat(d, o) + '<button type="button" class="c-gear" aria-label="Settings" onclick="select(\'settings\')">' + GEAR + "</button></div>" +
        '<div class="c-hero" data-key="' + g.key + '"><h1 class="c-lab">' + esc(g.label) + "</h1>" + big +
        '<div class="c-when">' + esc(g.when + (g.key === "call" && o.mode === "vadu" ? yours(f) : "")) + "</div>" + (what ? '<div class="c-what">' + esc(what) + "</div>" : "") + night + button + "</div>" };
  }

  /* items: [start, end, class]. The window grows when a call ran outside the shift. */
  function strip(items, w, o) {
    var from = w.from, to = w.to;
    items.forEach(function (x) { from = Math.min(from, x[0]); to = Math.max(to, x[1]); });
    function pc(ms) { return (ms - from) / (to - from) * 100; }
    var html = items.map(function (x) {
      return '<i class="' + x[2] + '" style="left:' + pc(x[0]).toFixed(2) + "%;width:" + Math.max(x[2] === "free" ? 0 : .9, pc(x[1]) - pc(x[0])).toFixed(2) + '%"></i>';
    }).join("");
    if (o.next > o.now && o.next < to) html += '<i class="next" style="left:' + pc(o.next).toFixed(2) + "%;width:" + Math.min(100 - pc(o.next), 3600000 / (to - from) * 100).toFixed(2) + '%"></i>';
    if (o.now > from && o.now < to) html += '<i class="now" style="left:' + pc(o.now).toFixed(2) + '%"></i>';
    /* An hour is left out when its label would come near the one before it or the last one. `CHAR` is the width of a
       character, as a share of the narrowest strip at the largest text the app allows (Main.java). */
    function wide(ms) { return hour(ms).length * CHAR; }
    var hours = [[0, from]], end = wide(from) + 2, last = 98 - wide(to);
    for (var t = Math.ceil((from + IST) / 10800000) * 10800000 - IST; t < to; t += 10800000) {
      var half = wide(t) / 2;
      if (pc(t) - half < end || pc(t) + half > last) continue;
      hours.push([pc(t), t]);
      end = pc(t) + half + 2;
    }
    hours.push([100, to]);
    return '<div class="c-strip" aria-hidden="true">' + html + '</div><div class="c-hours" aria-hidden="true">' + hours.map(function (h) {
      return '<span style="left:' + h[0].toFixed(2) + "%;transform:translateX(-" + (h[0] === 0 ? 0 : h[0] === 100 ? 100 : 50) + '%)">' + hour(h[1]) + "</span>";
    }).join("") + "</div>";
  }

  /* Adds the free stretches between calls to a list of [start, end, class]: also up to `now` when it is not 0, and
     from `from` when it is given. */
  function gaps(items, now, from) {
    var by = items.slice().sort(function (a, b) { return a[0] - b[0]; }), out = items.slice(), end = from || 0;
    by.forEach(function (x) {
      if (end && x[0] > end) out.push([end, x[0], "free"]);
      end = Math.max(end, x[1]);
    });
    if (end && now > end) out.push([end, now, "free"]);
    return out;
  }

  /* rows: [label, value as HTML, tone, lit] */
  function tiles(rows) {
    if (!rows.length) return "";
    return '<div class="c-tiles">' + rows.map(function (r) {
      return '<div class="c-tile' + (r[3] ? " lit" : "") + '" data-tone="' + (TONES.indexOf(r[2]) < 0 ? "acc" : r[2]) + '"><span class="c-k">' + esc(r[0]) + '</span><b class="c-v">' + r[1] + "</b></div>";
    }).join("") + "</div>";
  }

  global.CadenceView = { FREE: FREE, GLOW: GLOW, esc: esc, clock: clock, length: length, hour: hour, range: range, num: num, callName: callName, waiting: waiting, dayKey: dayKey, fields: fields, schedule: schedule, glance: glance, hero: hero, strip: strip, gaps: gaps, tiles: tiles };
})(typeof window !== "undefined" ? window : globalThis);
