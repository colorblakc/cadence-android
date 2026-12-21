/* What is happening right now, in one glance. src/Glance.java follows the same rules for the widgets,
   and status-cases.tsv checks both. */
(function (global) {
  "use strict";
  var STALE = 180000; // one missed update is normal, three quiet minutes are not
  var IST = "Asia/Kolkata";

  function time(ms) {
    return new Intl.DateTimeFormat("en-US", { timeZone: IST, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(ms)).replace(/\u202f/g, " ");
  }
  function weekday(ms) { return new Intl.DateTimeFormat("en-US", { timeZone: IST, weekday: "long" }).format(new Date(ms)); }
  function istDay(ms) { return Math.floor((ms + 19800000) / 86400000); }
  function shiftDay(ms) { return Math.floor((ms + 1800000) / 86400000); } // the workday turns over at 5 AM IST
  function ago(ms) {
    var m = Math.max(1, Math.floor(ms / 60000));
    return m < 60 ? m + " min ago" : Math.floor(m / 60) + "h " + m % 60 + "m ago";
  }
  function shiftClock(hhmm) {
    var p = String(hhmm || "18:30").split(":"), h = +p[0];
    return (h % 12 || 12) + ":" + p[1] + (h < 12 ? " AM" : " PM");
  }

  function glance(i) {
    var J = i.mode === "jaanu", age = i.now - i.seen, fresh = i.seen > 0 && age < STALE;
    function out(key, label, extra) {
      return Object.assign({ key: key, label: label, up: 0, down: 0, word: "", unit: "", when: "" }, extra);
    }
    if (fresh && i.start > 0) {
      if (i.ended && i.low > 0 && i.high > 0) { // half an estimate is none
        var lo = Math.ceil(i.low / 60), hi = Math.ceil(i.high / 60);
        var from = time(i.seen + i.low * 1000), to = time(i.seen + i.high * 1000);
        var half = from.slice(-3) === to.slice(-3) ? from.slice(0, -3) : from;
        return out("fin", J ? "Vadu is done in" : "Stream ended, finishing in", {
          word: lo === hi ? String(hi) : lo + "–" + hi, unit: "min",
          when: !J ? "Done by " + to + " IST" : lo === hi ? "By " + time(i.seen + hi * 60000) + " IST" : half + " to " + to + " IST"
        });
      }
      return out("call", J ? "Vadu is on a call" : "On a call", {
        up: i.start, when: i.left < 0 ? "Checking files" : i.left + (i.left === 1 ? " file left" : " files left")
      });
    }
    if (i.off) return out("off", J ? "Vadu is off" : "Day off", { word: i.off, when: "Back " + weekday(i.nextShift) + ", " + time(i.nextShift) });
    if (!i.inShift && !(fresh && i.next > i.now)) {
      var today = istDay(i.nextShift) === istDay(i.now);
      return out("rest", J ? "Vadu starts at" : "Next shift", {
        word: time(i.nextShift), when: today ? (J ? "Today" : "Today, until then you’re off") : weekday(i.nextShift)
      });
    }
    if (!fresh) {
      if (!i.seen || shiftDay(i.seen) !== shiftDay(i.now))
        return out("lost", J ? "Vadu’s shift began" : "Shift began", { word: shiftClock(i.shiftStart), when: J ? "Waiting for Vadu’s Mac" : "Waiting for your Mac" });
      if (i.start > 0) return out("lost", "On a call at", { word: time(i.seen), when: "Last update " + ago(age) });
      if (i.next > i.now) return out("lost", J ? "Vadu is free for" : "Next call in", { down: i.next, when: "Last update " + ago(age) });
      return out("lost", "Last update", { word: time(i.seen), when: ago(age) });
    }
    if (i.next > i.now) return out("next", J ? "Vadu is free for" : "Next call in", { down: i.next, when: (J ? "Until " : "") + time(i.next) + " IST" });
    return out("idle", J ? "Vadu has been free for" : "Idle for", { up: i.idle || i.seen, when: "Since " + time(i.idle || i.seen) + " IST" });
  }

  global.CadenceStatus = { glance: glance, STALE: STALE, time: time };
})(typeof window !== "undefined" ? window : globalThis);
