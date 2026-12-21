/* Jaanu's pages: whether Vadu is free, his nights so far and his leave. Company or call names, tickers, pace,
   sets and audio never come through here. Every page takes (data, {now, live, paired, paused, selected, pairForm}). */
(function (global) {
  "use strict";
  var View = global.CadenceView, Status = global.CadenceStatus, esc = View.esc;
  var HOUR = 3600000, DAY = 86400000;
  var LEAVE = { paid_leave: "Paid leave", personal_leave: "Unpaid leave" };
  var ESTIMATE = { "<1 hour": [0, 1], "1–2 hours": [1, 2], "2–3 hours": [2, 3], "3–4 hours": [3, 4], "4+ hours": [4, 0] };
  var POSES = ["booth_heart", "booth_soft", "booth_surprised", "booth_thought", "booth_worried", "booth_question"];
  var GREETING = { "baby mashooka": "Baby mashooka 🥰", "my dalring": "My dalring 💗", "Babdie": "Babdie 🫶", "Babloo baal": "Babloo baal 🥹", "Shonu darling": "Shonu darling 💕" };
  var KEY = /^\d{4}-\d{2}-\d{2}$/;

  function head(title, sub) { return '<header class="c-head"><div><h1>' + title + "</h1><p>" + sub + "</p></div></header>"; }
  function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }
  function fmt(key, o) {
    return new Intl.DateTimeFormat("en-GB", Object.assign({ timeZone: "UTC" }, o)).format(new Date(key + "T12:00:00Z")).replace(",", "");
  }
  function longDate(key) { return KEY.test(key) ? fmt(key, { day: "numeric", month: "long", year: "numeric" }) : String(key); }
  function span(a, b) {
    var x = Status.time(a), y = b == null ? "now" : Status.time(b);
    return x.slice(-2) === y.slice(-2) ? x.slice(0, -3) + " – " + y : x + " – " + y;
  }
  function precise(ms) {
    return new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true }).format(new Date(ms)).replace(/\u202f/g, " ");
  }

  /* Every call as {a, b, live}, oldest first. The call that is running stretches to now, or to `seen`, the last
     update, when the connection was lost during it. */
  function callRows(d, running, now, seen) {
    var rows = (Array.isArray(d.calls) ? d.calls : []).filter(function (r) { return Array.isArray(r) && r[0] > 0; })
      .map(function (r) { return { a: r[0], b: r[1] || seen || now, live: false }; });
    if (running) {
      var row = rows.filter(function (r) { return r.a <= running + 1000 && r.b >= running; })[0];
      if (!row) rows.push(row = { a: running, b: running });
      row.b = seen ? Math.max(row.b, seen) : now;
      row.live = !seen;
      row.tonight = true;
    }
    rows.forEach(function (r) { r.k = View.dayKey(r.tonight ? now : r.a); }); // a call still running belongs to tonight, even if it began before 5 AM
    return rows.sort(function (x, y) { return x.a - y.a; });
  }
  function onNight(rows, key) { return rows.filter(function (r) { return r.k === key; }); }

  /* The night's calls with the free time between them. Tapping one shows its exact times. */
  function list(rows, selected, now, tail) {
    var html = "", end = 0;
    function add(a, b, gap, live) {
      var id = (gap ? "gap" : "call") + a, on = id === selected, length = View.length(b - a), range = span(a, live ? null : b);
      html += '<button type="button" class="c-row ' + (gap ? "c-gap" : "c-call") + '" data-interval="' + id + '" aria-pressed="' + on + '" aria-label="' + (gap ? "Free" : "Call") + ", " + range + " IST, " + length + '">' +
        (gap ? "<span>Free<small>" + range + "</small></span>" : "<span>" + range + "</span>") + "<b>" + length + "</b></button>" +
        (on ? '<div class="c-detail"><b>' + (gap ? "Free" : "On a call") + " · " + length + "</b><span>" + precise(a) + " – " + precise(b) + " IST</span></div>" : "");
    }
    rows.forEach(function (r) {
      if (end && r.a - end > 60000) add(end, r.a, true, false);
      add(r.a, r.b, false, r.live);
      end = Math.max(end, r.b);
    });
    if (tail && end && now - end > 60000) add(end, now, true, false);
    return html;
  }
  function night(title, rows, o, tail) {
    return '<section class="c-card"><h2>' + title + "</h2><small>" + (rows.length ? plural(rows.length, "call") : "No calls recorded") + "</small>" + list(rows, o.selected, o.now, tail) + "</section>";
  }

  /* Vadu's own notes, only while they still apply. */
  function notes(d, o, start, next) {
    var now = o.now, html = "";
    if (!o.live) return html;
    if (!start && d.lastFreeTitle && Number(d.lastFreeAt) > 0 && now - Number(d.lastFreeAt) < 12 * HOUR) {
      var pose = POSES.indexOf(d.lastFreeAvatar) < 0 ? "booth_heart" : d.lastFreeAvatar;
      html += '<section class="c-note"><img src="avatars/vadu_' + pose + '.png" alt=""><div><h2>Vadu is free</h2><p>' + esc(d.lastFreeTitle) + " · " + Status.time(Number(d.lastFreeAt)) + " IST</p></div></section>";
    }
    if (d.longEvent && (start || next)) html += '<section class="c-note"><div><h2>Long event</h2><p>Vadu may need 2 to 3 hours or longer before Vadu is free. This is an estimate.</p></div></section>';
    var eta = d.eta;
    if (eta && eta.label && now - eta.at < 12 * HOUR && (start || !d.finished || d.finished < eta.at)) {
      var h = ESTIMATE[eta.label], soon = eta.label === "<1 hour" || eta.label === "1–2 hours", from = h && eta.at + h[0] * HOUR, to = h && eta.at + h[1] * HOUR;
      var estimate = !h ? "" : (h[0] === 0 ? "By " + Status.time(to) : h[1] ? Status.time(from) + " to " + Status.time(to) : "After " + Status.time(from)) + " IST";
      var more = eta.message || (soon ? "I’ll be there soon 🫶" : "Sorry bacchu, it might take a bit of time 🥺");
      html += '<section class="c-note"><img src="avatars/vadu_booth_' + (soon ? "heart" : "worried") + '.png" alt=""><div><h2>' + esc(GREETING[eta.name] || eta.name || "Baby mashooka 🥰") + "</h2><p>" +
        esc(more) + " · " + esc(eta.label) + (estimate ? " · " + estimate : "") + "</p></div></section>";
    }
    return html;
  }

  /* Vadu's newest message tonight; a tap opens the chat. */
  function latest(d, o) {
    var all = Array.isArray(d.macReplies) ? d.macReplies : [], m = null;
    all.forEach(function (x) {
      if (x && typeof x.text === "string" && x.text.trim() && Number(x.at) > 0 && Number(x.at) <= o.now + 5 * 60000 && View.dayKey(Number(x.at)) === View.dayKey(o.now) && (!m || x.at > m.at)) m = x;
    });
    if (!m || !o.live) return "";
    var pose = POSES.indexOf(m.avatar) < 0 ? "booth_soft" : m.avatar, text = m.text.trim();
    return '<button type="button" class="c-note c-msg" onclick="select(\'chat\')"><img src="avatars/vadu_' + pose + '.png" alt=""><div><h2>From Vadu<span>' + Status.time(Number(m.at)) + "</span></h2><p>" + esc(text.length > 140 ? text.slice(0, 139) + "…" : text) + "</p></div></button>";
  }

  function now(d, o) {
    d = d || {};
    var T = o.now, f = View.fields(d), opt = { mode: "jaanu", now: T, paired: o.paired, paused: o.paused };
    var g = View.glance(d, opt), key = g.key, cut = key === "lost" && g.label === "On a call at", onCall = key === "call" || key === "fin", free = key === "next" || key === "idle", away = key === "off" || key === "rest";
    var start = onCall ? Number(f.start) || 0 : 0, rows = callRows(d, cut ? Number(f.start) : start, T, cut ? Number(d.seen) : 0), tonight = onNight(rows, View.dayKey(T));
    var hero = View.hero(d, Object.assign({ items: tonight.map(function (r) { return [r.a, r.b, "call"]; }) }, opt));
    if (o.paired === false) return hero.html + (o.pairForm || "");

    var html = "";
    html += notes(d, o, o.live && Number(d.start) || 0, o.live && d.next > T ? d.next : 0) + latest(d, o);
    if (away) {
      var past = rows.filter(function (r) { return r.k <= View.dayKey(T); }), k = past.length ? past[past.length - 1].k : "";
      html += k ? night("Last night Vadu worked", onNight(rows, k), o, false) : '<section class="c-card"><h2>Last night Vadu worked</h2><small>No calls recorded</small></section>';
    } else {
      /* The panel above already says when the next call is while Vadu is free. */
      var later = onCall && o.live && d.next > T ? '<div class="c-next"><span>Next call</span><b>' + (View.dayKey(d.next) === View.dayKey(T) ? "" : new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", weekday: "long" }).format(new Date(d.next)) + ", ") + View.hour(d.next) + "</b></div>" : "";
      html += '<section class="c-card"><h2>Tonight</h2><small>' + (tonight.length ? plural(tonight.length, "call") : "No calls yet") + "</small>" + list(tonight, o.selected, T, free) + later + "</section>";
    }
    return hero.html + '<div class="c-body">' + html + "</div>";
  }

  function history(d, o) {
    d = d || {};
    var rows = callRows(d, 0, o.now), today = View.dayKey(o.now), days = {}, over = !View.schedule(d, o.now).inShift; // after the shift, tonight's calls are history too
    days[View.dayKey(o.now - DAY)] = 1;
    rows.forEach(function (r) { if (r.k < today || over) days[r.k] = 1; });
    return '<div class="c-page">' + head("History", "Calls by night · All times IST") + Object.keys(days).sort().reverse().map(function (k) {
      return night(esc(fmt(k, { weekday: "long", day: "numeric", month: "long" })), onNight(rows, k), o, false);
    }).join("") + "</div>";
  }

  function leaves(d, o) {
    var l = d && d.leave, n = function (x) { return +Number(x).toFixed(2); }, html = head("Leaves", "Paid leave · Current cycle");
    if (!l) return '<div class="c-page">' + html + '<section class="c-card"><p>Leave balance isn’t available yet.</p></section></div>';
    var left = n(l.accrued - l.used), annual = Number(l.annual) || 12, used = Math.min(Math.round(l.used), annual), ready = Math.max(0, Math.floor(l.accrued - l.used)), pips = "";
    for (var i = 0; i < Math.min(annual, 60); i++) pips += '<i class="' + (i < used ? "used" : i < used + ready ? "ready" : "later") + '"></i>';
    html += '<section class="c-card"><div class="c-bal"><b>' + plural(left, "day") + " left</b><span>Cycle started " + esc(longDate(l.cycle)) + '</span></div><div class="c-pips" aria-hidden="true">' + pips + "</div>" +
      '<div class="c-key"><span><b>' + used + "</b> used</span><span><b>" + ready + "</b> ready</span>" + (annual - used - ready > 0 ? "<span><b>" + (annual - used - ready) + "</b> still to be credited</span>" : "") + "</div></section>" +
      View.tiles([["Accrued", n(l.accrued) + "<small> of " + annual + "</small>", "blue"], ["Monthly credit", n(annual / 12), "violet"]]);
    if (!KEY.test(l.today) || !KEY.test(l.cycle)) return '<div class="c-page">' + html + "</div>";

    var records = (Array.isArray(l.entries) ? l.entries : []).filter(function (x) { return x && KEY.test(x.day) && LEAVE[x.type]; });
    var cycle = new Date(l.cycle + "T00:00:00Z"), end = new Date(cycle), chips = "";
    end.setUTCFullYear(end.getUTCFullYear() + 1);
    end.setUTCDate(end.getUTCDate() - 1);
    for (var m = 0; m < 12; m++) {
      var first = new Date(Date.UTC(cycle.getUTCFullYear(), cycle.getUTCMonth() + m, 1)), mk = first.toISOString().slice(0, 7);
      var inMonth = records.filter(function (x) { return x.day.slice(0, 7) === mk && x.day >= l.cycle && x.day <= end.toISOString().slice(0, 10); });
      var paid = inMonth.filter(function (x) { return x.type === "paid_leave"; }).length, unpaid = inMonth.length - paid, dots = "";
      for (var p = 0; p < Math.min(4, paid); p++) dots += '<i class="p"></i>';
      for (var u = 0; u < Math.min(4, unpaid); u++) dots += '<i class="u"></i>';
      var label = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(first);
      chips += '<span class="c-mon' + (mk === l.today.slice(0, 7) ? " now" : mk > l.today.slice(0, 7) ? " fut" : "") + '" aria-label="' + label + ": " +
        (inMonth.length ? [paid ? paid + " paid" : "", unpaid ? unpaid + " unpaid" : ""].filter(Boolean).join(", ") : "no leave") + '">' + new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(first) + dots + "</span>";
    }
    function rowsOf(items) {
      return items.length ? items.map(function (x) {
        return '<div class="c-row"><span>' + esc(fmt(x.day, { weekday: "short", day: "numeric", month: "short", year: "numeric" })) + "<small>" + esc(x.note || "") + "</small></span><b>" + LEAVE[x.type] + "</b></div>";
      }).join("") : "<small>No leave recorded</small>";
    }
    var byDay = function (x, y) { return x.day.localeCompare(y.day); };
    return '<div class="c-page">' + html + '<section class="c-card"><h2>This cycle</h2><small>' + longDate(l.cycle) + " to " + longDate(end.toISOString().slice(0, 10)) + '</small><div class="c-months">' + chips + "</div>" +
      '<div class="c-key"><span><i class="p"></i> Paid</span><span><i class="u"></i> Unpaid</span></div></section>' +
      '<section class="c-card"><h2>Upcoming leave</h2>' + rowsOf(records.filter(function (x) { return x.day > l.today; }).sort(byDay)) + "</section>" +
      '<section class="c-card"><h2>Leave taken</h2><small>' + records.filter(function (x) { return x.day <= l.today; }).length + " recorded</small>" + rowsOf(records.filter(function (x) { return x.day <= l.today; }).sort(byDay).reverse()) + "</section></div>";
  }

  global.CadenceJaanu = { now: now, history: history, leaves: leaves };
})(typeof window !== "undefined" ? window : globalThis);
