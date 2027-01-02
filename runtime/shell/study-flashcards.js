// Study / flashcards model (tok-ui 0.99.87):
// pure JS, ES5, require()s nothing. No network
// and no generated content: the caller supplies
// decks and cards, the model owns capped decks,
// card import/dedupe, a deterministic bounded
// spaced-repetition schedule (ease permille,
// interval days, lapses) on caller-stated
// dates, a review queue with daily caps,
// reveal/grade/undo, retention and forecast
// stats, a caller-clock focus session, and
// TSV/JSON/markdown export. A live review or
// focus session snapshots paused; a revealed
// answer never restores revealed.
var StudyFlashcards = (function () {
  var MAX_DECKS = 32, MAX_CARDS = 2000;
  var MAX_HISTORY = 1024, MAX_QUEUE = 500;
  var GRADES = ["again", "hard", "good", "easy"];

  // isObj: reports whether a value is a plain object (not null, not an
  // array).
  function isObj(v) {
    return !!v && typeof v === "object" &&
      !Array.isArray(v);
  }
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v) {
    return typeof v === "number" && isFinite(v)
      ? v : null;
  }
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }
  // intIn: returns an integer in an inclusive range, or null.
  function intIn(v, lo, hi, fallback) {
    var n = num(v);
    return n === null ? fallback
      : clamp(Math.floor(n), lo, hi);
  }
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(
      /[\u0000-\u0008\u000b-\u001f\u007f]/g, " ")
      .slice(0, cap);
  }
  // oneLine: collapses text to a single trimmed line.
  function oneLine(v, cap) {
    return cleanText(v, cap).replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "");
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // tagList: tags the list.
  function tagList(raw, cap) {
    var out = [], seen = Object.create(null);
    if (!Array.isArray(raw)) return out;
    raw.slice(0, 32).forEach(function (t) {
      var tag = oneLine(t, 40).toLowerCase();
      if (tag && !seen[tag] && out.length < cap) {
        seen[tag] = true;
        out.push(tag);
      }
    });
    return out;
  }
  // daysFromCivil: returns the days from civil.
  function daysFromCivil(y, m, d) {
    y -= m <= 2 ? 1 : 0;
    var era = Math.floor((y >= 0 ? y : y - 399) /
      400);
    var yoe = y - era * 400;
    var mp = (m + 9) % 12;
    var doy = Math.floor((153 * mp + 2) / 5) + d - 1;
    var doe = yoe * 365 + Math.floor(yoe / 4) -
      Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }
  // civilFromDays: converts a day count to a civil date.
  function civilFromDays(z) {
    z += 719468;
    var era = Math.floor((z >= 0 ? z : z - 146096) /
      146097);
    var doe = z - era * 146097;
    var yoe = Math.floor((doe -
      Math.floor(doe / 1460) +
      Math.floor(doe / 36524) -
      Math.floor(doe / 146096)) / 365);
    var y = yoe + era * 400;
    var doy = doe - (365 * yoe +
      Math.floor(yoe / 4) - Math.floor(yoe / 100));
    var mp = Math.floor((5 * doy + 2) / 153);
    var d = doy - Math.floor((153 * mp + 2) / 5) + 1;
    var m = mp + (mp < 10 ? 3 : -9);
    return { y: y + (m <= 2 ? 1 : 0), m: m, d: d };
  }
  // pad: zero-pads a number to two digits.
  function pad(n, w) {
    var s = String(n);
    while (s.length < w) s = "0" + s;
    return s;
  }
  // parseDate: parses the date.
  function parseDate(v) {
    if (typeof v !== "string") return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31)
      return null;
    var days = daysFromCivil(y, mo, d);
    var back = civilFromDays(days);
    if (back.y !== y || back.m !== mo || back.d !== d)
      return null;
    return days;
  }
  // formatDate: formats the date.
  function formatDate(days) {
    var c = civilFromDays(days);
    return pad(c.y, 4) + "-" + pad(c.m, 2) + "-" +
      pad(c.d, 2);
  }

  // createStudyFlashcards: creates the study flashcards model with
  // validated state and intents.
  function createStudyFlashcards(opts) {
    opts = isObj(opts) ? opts : {};
    var settings = {
      newPerDay: intIn(opts.newPerDay, 0, 500, 20),
      reviewsPerDay: intIn(opts.reviewsPerDay, 0,
        2000, 200),
      focusMinutes: intIn(opts.focusMinutes, 1, 180,
        25),
      breakMinutes: intIn(opts.breakMinutes, 0, 60,
        5) };
    var decks = [], cards = [], history = [];
    var review = null, focus = null, seq = 0;
    var stats = { deckOps: 0, cardOps: 0,
      reviewOps: 0, sessionOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "study-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findDeck: finds the deck.
    function findDeck(id) {
      var found = null;
      decks.forEach(function (d) {
        if (d.id === id) found = d;
      });
      return found;
    }
    // findCard: finds the card.
    function findCard(id) {
      var found = null;
      cards.forEach(function (c) {
        if (c.id === id) found = c;
      });
      return found;
    }
    // deckOp: returns the deck op.
    function deckOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (action === "create" || action === "update") {
        var name = oneLine(raw.name, 100);
        if (!name)
          return invalid("bad-deck", null, raw.nowMs);
        var deck;
        if (action === "create") {
          if (decks.length >= MAX_DECKS)
            return invalid("too-many-decks", null,
              raw.nowMs);
          seq++;
          deck = { id: "deck-" + seq, name: name,
            description: oneLine(raw.description, 500),
            newPerDay: raw.newPerDay === undefined
              ? null : intIn(raw.newPerDay, 0, 500, 20),
            reviewsPerDay: raw.reviewsPerDay ===
              undefined ? null
              : intIn(raw.reviewsPerDay, 0, 2000, 200) };
          decks.push(deck);
        } else {
          deck = findDeck(raw.deckId);
          if (!deck)
            return invalid("unknown-deck", raw.deckId,
              raw.nowMs);
          deck.name = name;
          if (raw.description !== undefined)
            deck.description = oneLine(
              raw.description, 500);
          if (raw.newPerDay !== undefined)
            deck.newPerDay = intIn(raw.newPerDay, 0,
              500, 20);
          if (raw.reviewsPerDay !== undefined)
            deck.reviewsPerDay = intIn(
              raw.reviewsPerDay, 0, 2000, 200);
        }
        stats.deckOps++;
        return { ok: true, action: action,
          deck: clone(deck),
          intents: [{ type: "study-deck",
            action: action, deckId: deck.id,
            decks: decks.length, cards: cards.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "delete") {
        var target = findDeck(raw.deckId);
        if (!target)
          return invalid("unknown-deck", raw.deckId,
            raw.nowMs);
        var owned = cards.filter(function (c) {
          return c.deckId === target.id;
        }).length;
        if (owned && raw.confirm !== true)
          return invalid("confirm-required", target.id,
            raw.nowMs);
        decks = decks.filter(function (d) {
          return d.id !== target.id;
        });
        cards = cards.filter(function (c) {
          return c.deckId !== target.id;
        });
        stats.deckOps++;
        return { ok: true, action: action,
          deckId: target.id, removedCards: owned,
          intents: [{ type: "study-deck",
            action: action, deckId: target.id,
            decks: decks.length, cards: cards.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "list")
        return invalid("bad-action", action, raw.nowMs);
      stats.deckOps++;
      return { ok: true, action: action,
        decks: decks.map(function (d) {
          var copy = clone(d);
          copy.cards = cards.filter(function (c) {
            return c.deckId === d.id;
          }).length;
          return copy;
        }),
        intents: [{ type: "study-deck",
          action: action, deckId: null,
          decks: decks.length, cards: cards.length,
          atMs: num(raw.nowMs) }] };
    }

    // cleanCard: returns the clean card.
    function cleanCard(raw, deckId, date) {
      raw = isObj(raw) ? raw : {};
      var front = cleanText(raw.front, 2000)
        .replace(/^\s+|\s+$/g, "");
      var back = cleanText(raw.back, 4000)
        .replace(/^\s+|\s+$/g, "");
      if (!front || !back)
        return { error: "bad-card" };
      return { card: {
        deckId: deckId, front: front, back: back,
        hint: oneLine(raw.hint, 500),
        tags: tagList(raw.tags, 16),
        state: "new", suspended: !!raw.suspended,
        easePermille: 2500, intervalDays: 0,
        reps: 0, lapses: 0,
        dueDate: date, lastGrade: null } };
    }
    // frontKey: returns the front key.
    function frontKey(card) {
      return card.deckId + "|" +
        card.front.toLowerCase().replace(/\s+/g, " ");
    }
    // addCard: adds the card.
    function addCard(rawCard, deckId, date) {
      var cleaned = cleanCard(rawCard, deckId, date);
      if (cleaned.error) return cleaned;
      var key = frontKey(cleaned.card);
      var dup = cards.some(function (c) {
        return frontKey(c) === key;
      });
      if (dup) return { error: "duplicate-card" };
      if (cards.length >= MAX_CARDS)
        return { error: "too-many-cards" };
      seq++;
      cleaned.card.id = "card-" + seq;
      cards.push(cleaned.card);
      return { card: cleaned.card };
    }
    // cardOp: returns the card op.
    function cardOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (action === "add" || action === "import") {
        var deck = findDeck(raw.deckId);
        if (!deck)
          return invalid("unknown-deck", raw.deckId,
            raw.nowMs);
        var date = raw.date || "1970-01-01";
        if (parseDate(date) === null)
          return invalid("bad-date", raw.date,
            raw.nowMs);
        if (action === "add") {
          var added = addCard(raw.card, deck.id, date);
          if (added.error)
            return invalid(added.error, null, raw.nowMs);
          stats.cardOps++;
          return { ok: true, action: action,
            card: clone(added.card),
            intents: [{ type: "study-card",
              action: action, deckId: deck.id,
              cardId: added.card.id,
              cards: cards.length, shown: 1,
              atMs: num(raw.nowMs) }] };
        }
        // Import: one card per line, front<TAB>back
        // (or front | back), # comments skipped.
        var text = cleanText(raw.text, 262144);
        var lines = text.split("\n").slice(0, 2000);
        var imported = 0, skipped = 0;
        lines.forEach(function (line) {
          var trimmed = line.replace(/^\s+|\s+$/g, "");
          if (!trimmed || trimmed.charAt(0) === "#")
            return;
          var parts = trimmed.split("\t");
          if (parts.length < 2)
            parts = trimmed.split(" | ");
          if (parts.length < 2) {
            skipped++;
            return;
          }
          var result = addCard({ front: parts[0],
            back: parts.slice(1).join(" "),
            tags: raw.tags }, deck.id, date);
          if (result.error) skipped++;
          else imported++;
        });
        stats.cardOps++;
        return { ok: true, action: action,
          imported: imported, skipped: skipped,
          intents: [{ type: "study-card",
            action: action, deckId: deck.id,
            cardId: null, cards: cards.length,
            shown: imported, atMs: num(raw.nowMs) }] };
      }
      if (action === "suspend" || action === "delete" ||
          action === "update") {
        var card = findCard(raw.cardId);
        if (!card)
          return invalid("unknown-card", raw.cardId,
            raw.nowMs);
        if (action === "delete") {
          cards = cards.filter(function (c) {
            return c.id !== card.id;
          });
        } else if (action === "suspend") {
          card.suspended = raw.suspended !== false;
        } else {
          var cleaned = cleanCard(
            isObj(raw.card) ? raw.card : card,
            card.deckId, card.dueDate);
          if (cleaned.error)
            return invalid(cleaned.error, null,
              raw.nowMs);
          card.front = cleaned.card.front;
          card.back = cleaned.card.back;
          card.hint = cleaned.card.hint;
          card.tags = cleaned.card.tags;
        }
        stats.cardOps++;
        return { ok: true, action: action,
          cardId: card.id,
          card: action === "delete" ? null
            : clone(card),
          intents: [{ type: "study-card",
            action: action, deckId: card.deckId,
            cardId: card.id, cards: cards.length,
            shown: 0, atMs: num(raw.nowMs) }] };
      }
      if (action !== "list" && action !== "search")
        return invalid("bad-action", action, raw.nowMs);
      var query = oneLine(raw.query, 100).toLowerCase();
      var shown = cards.filter(function (c) {
        if (raw.deckId && c.deckId !== raw.deckId)
          return false;
        if (raw.tag && c.tags.indexOf(
            oneLine(raw.tag, 40).toLowerCase()) < 0)
          return false;
        if (raw.state && c.state !== raw.state)
          return false;
        if (query && (c.front + " " + c.back + " " +
            c.tags.join(" ")).toLowerCase()
            .indexOf(query) < 0)
          return false;
        return true;
      }).slice(0, 256);
      stats.cardOps++;
      return { ok: true, action: action,
        cards: clone(shown),
        intents: [{ type: "study-card",
          action: action,
          deckId: raw.deckId || null, cardId: null,
          cards: cards.length, shown: shown.length,
          atMs: num(raw.nowMs) }] };
    }

    // dueQueue: queues the due.
    function dueQueue(date, deckId) {
      var days = parseDate(date);
      var deck = deckId ? findDeck(deckId) : null;
      var newCap = deck && deck.newPerDay !== null
        ? deck.newPerDay : settings.newPerDay;
      var reviewCap = deck &&
        deck.reviewsPerDay !== null
        ? deck.reviewsPerDay : settings.reviewsPerDay;
      var due = [], fresh = [];
      cards.forEach(function (c) {
        if (c.suspended) return;
        if (deckId && c.deckId !== deckId) return;
        var dueDays = parseDate(c.dueDate);
        if (dueDays === null || dueDays > days) return;
        if (c.state === "new") fresh.push(c);
        else due.push(c);
      });
      due.sort(function (a, b) {
        if (a.dueDate !== b.dueDate)
          return a.dueDate < b.dueDate ? -1 : 1;
        if (a.lapses !== b.lapses)
          return b.lapses - a.lapses;
        return a.id < b.id ? -1 : 1;
      });
      fresh.sort(function (a, b) {
        return a.id < b.id ? -1 : 1;
      });
      return {
        queue: due.slice(0, reviewCap)
          .concat(fresh.slice(0, newCap))
          .slice(0, MAX_QUEUE),
        dueReviews: due.length,
        dueNew: fresh.length };
    }
    // applyGrade: applies the grade.
    function applyGrade(card, grade, date) {
      var days = parseDate(date);
      var prevInterval = card.intervalDays;
      if (grade === "again") {
        card.lapses++;
        card.reps = 0;
        card.easePermille = clamp(
          card.easePermille - 200, 1300, 2800);
        card.intervalDays = 0;
        card.state = "learning";
        card.dueDate = date;
      } else if (grade === "hard") {
        card.easePermille = clamp(
          card.easePermille - 150, 1300, 2800);
        card.intervalDays = prevInterval <= 1 ? 1
          : Math.max(prevInterval + 1,
              Math.round(prevInterval * 1.2));
        card.reps++;
        card.state = "review";
        card.dueDate = formatDate(days +
          card.intervalDays);
      } else if (grade === "good") {
        card.intervalDays = card.reps === 0 ? 1
          : card.reps === 1 ? 6
          : Math.max(prevInterval + 1, Math.round(
              prevInterval * card.easePermille / 1000));
        card.reps++;
        card.state = "review";
        card.dueDate = formatDate(days +
          card.intervalDays);
      } else { // easy
        card.easePermille = clamp(
          card.easePermille + 150, 1300, 2800);
        card.intervalDays = card.reps === 0 ? 4
          : Math.max(prevInterval + 1, Math.round(
              prevInterval * card.easePermille / 1000 *
              1.3));
        card.reps++;
        card.state = "review";
        card.dueDate = formatDate(days +
          card.intervalDays);
      }
      card.intervalDays = clamp(card.intervalDays, 0,
        3650);
      card.lastGrade = grade;
    }
    // reviewView: reviews the view.
    function reviewView() {
      if (!review) return null;
      var card = review.queue.length
        ? findCard(review.queue[0]) : null;
      return { state: review.state,
        date: review.date, deckId: review.deckId,
        remaining: review.queue.length,
        graded: review.graded,
        revealed: review.revealed,
        current: card ? {
          id: card.id, front: card.front,
          hint: card.hint,
          back: review.revealed ? card.back : null,
          state: card.state } : null };
    }
    // reviewOp: reviews the op.
    function reviewOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "queue";
      if (action === "queue" || action === "stats") {
        var date = raw.date;
        if (parseDate(date) === null)
          return invalid("bad-date", date, raw.nowMs);
        var q = dueQueue(date, raw.deckId || null);
        var forecast = [];
        for (var i = 0; i < 7; i++) {
          var day = formatDate(parseDate(date) + i);
          forecast.push({ date: day,
            due: cards.filter(function (c) {
              return !c.suspended &&
                c.state !== "new" &&
                c.dueDate === day &&
                (!raw.deckId ||
                  c.deckId === raw.deckId);
            }).length });
        }
        var graded = history.filter(function (h) {
          return !raw.deckId ||
            h.deckId === raw.deckId;
        });
        var passed = graded.filter(function (h) {
          return h.grade !== "again";
        }).length;
        stats.reviewOps++;
        return { ok: true, action: action,
          queue: q.queue.map(function (c) {
            return c.id;
          }),
          dueReviews: q.dueReviews, dueNew: q.dueNew,
          forecast: forecast,
          retentionPermille: graded.length
            ? Math.round(passed * 1000 / graded.length)
            : null,
          gradedTotal: graded.length,
          intents: [{ type: "study-review",
            action: action,
            deckId: raw.deckId || null, cardId: null,
            remaining: q.queue.length, graded: 0,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "start") {
        if (parseDate(raw.date) === null)
          return invalid("bad-date", raw.date,
            raw.nowMs);
        if (raw.deckId && !findDeck(raw.deckId))
          return invalid("unknown-deck", raw.deckId,
            raw.nowMs);
        var built = dueQueue(raw.date,
          raw.deckId || null);
        review = { state: built.queue.length
            ? "active" : "done",
          date: raw.date, deckId: raw.deckId || null,
          queue: built.queue.map(function (c) {
            return c.id;
          }),
          graded: 0, revealed: false, undo: null };
        stats.reviewOps++;
        return { ok: true, action: action,
          review: reviewView(),
          intents: [{ type: "study-review",
            action: action, deckId: review.deckId,
            cardId: review.queue[0] || null,
            remaining: review.queue.length,
            graded: 0, atMs: num(raw.nowMs) }] };
      }
      if (!review || (review.state !== "active" &&
          !(action === "undo" && review.undo)))
        return invalid("no-active-review", null,
          raw.nowMs);
      if (action === "reveal") {
        review.revealed = true;
        stats.reviewOps++;
        return { ok: true, action: action,
          review: reviewView(),
          intents: [{ type: "study-review",
            action: action, deckId: review.deckId,
            cardId: review.queue[0] || null,
            remaining: review.queue.length,
            graded: review.graded,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "grade") {
        if (GRADES.indexOf(raw.grade) < 0)
          return invalid("bad-grade", raw.grade,
            raw.nowMs);
        if (!review.revealed)
          return invalid("not-revealed", null,
            raw.nowMs);
        var card = findCard(review.queue[0]);
        if (!card)
          return invalid("unknown-card",
            review.queue[0], raw.nowMs);
        review.undo = { card: clone(card),
          queue: review.queue.slice(0),
          graded: review.graded };
        applyGrade(card, raw.grade, review.date);
        history.push({ cardId: card.id,
          deckId: card.deckId, date: review.date,
          grade: raw.grade,
          intervalDays: card.intervalDays });
        while (history.length > MAX_HISTORY)
          history.shift();
        review.queue.shift();
        // An "again" card returns at the end of
        // this session's queue, once per grade.
        if (raw.grade === "again" &&
            review.queue.length < MAX_QUEUE)
          review.queue.push(card.id);
        review.graded++;
        review.revealed = false;
        if (!review.queue.length)
          review.state = "done";
        stats.reviewOps++;
        return { ok: true, action: action,
          card: clone(card), review: reviewView(),
          intents: [{ type: "study-review",
            action: action, deckId: review.deckId,
            cardId: card.id,
            remaining: review.queue.length,
            graded: review.graded,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "undo") {
        if (!review.undo)
          return invalid("nothing-to-undo", null,
            raw.nowMs);
        var prior = review.undo.card;
        var current = findCard(prior.id);
        if (current)
          Object.keys(prior).forEach(function (k) {
            current[k] = clone(prior[k]);
          });
        review.queue = review.undo.queue;
        review.graded = review.undo.graded;
        review.undo = null;
        review.revealed = false;
        review.state = "active";
        if (history.length) history.pop();
        stats.reviewOps++;
        return { ok: true, action: action,
          review: reviewView(),
          intents: [{ type: "study-review",
            action: action, deckId: review.deckId,
            cardId: review.queue[0] || null,
            remaining: review.queue.length,
            graded: review.graded,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "finish") {
        review.state = "done";
        stats.reviewOps++;
        return { ok: true, action: action,
          review: reviewView(),
          intents: [{ type: "study-review",
            action: action, deckId: review.deckId,
            cardId: null,
            remaining: review.queue.length,
            graded: review.graded,
            atMs: num(raw.nowMs) }] };
      }
      return invalid("bad-action", action, raw.nowMs);
    }

    // focusElapsed: focuses the elapsed.
    function focusElapsed(nowMs) {
      if (!focus) return 0;
      var elapsed = focus.elapsedMs;
      if (focus.state === "active" &&
          focus.startedAtMs !== null &&
          num(nowMs) !== null)
        elapsed += Math.max(0, Math.floor(nowMs) -
          focus.startedAtMs);
      return elapsed;
    }
    // sessionOp: returns the session op.
    function sessionOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "view";
      if (action === "start") {
        if (focus && focus.state !== "done")
          return invalid("session-active", null,
            raw.nowMs);
        focus = { state: "active", phase: "focus",
          cycle: 1,
          focusMinutes: intIn(raw.focusMinutes, 1,
            180, settings.focusMinutes),
          breakMinutes: intIn(raw.breakMinutes, 0,
            60, settings.breakMinutes),
          cycles: intIn(raw.cycles, 1, 16, 4),
          startedAtMs: num(raw.nowMs) === null ? 0
            : Math.floor(raw.nowMs),
          elapsedMs: 0, completedCycles: 0 };
        stats.sessionOps++;
        return { ok: true, action: action,
          session: clone(focus),
          intents: [{ type: "study-session",
            action: action, state: focus.state,
            phase: focus.phase, cycle: focus.cycle,
            atMs: num(raw.nowMs) }] };
      }
      if (!focus)
        return invalid("no-session", null, raw.nowMs);
      if (action === "pause" || action === "resume" ||
          action === "tick" || action === "view" ||
          action === "finish") {
        if (action === "pause" &&
            focus.state === "active") {
          focus.elapsedMs = focusElapsed(raw.nowMs);
          focus.state = "paused";
          focus.startedAtMs = null;
        } else if (action === "resume" &&
            focus.state === "paused") {
          focus.state = "active";
          focus.startedAtMs = num(raw.nowMs) === null
            ? 0 : Math.floor(raw.nowMs);
        } else if (action === "finish") {
          focus.elapsedMs = focusElapsed(raw.nowMs);
          focus.state = "done";
          focus.startedAtMs = null;
        } else if (action === "tick" &&
            focus.state === "active") {
          // phaseMs: returns the phase ms.
          var phaseMs = (focus.phase === "focus"
            ? focus.focusMinutes
            : focus.breakMinutes) * 60000;
          if (phaseMs > 0 &&
              focusElapsed(raw.nowMs) >= phaseMs) {
            focus.elapsedMs = 0;
            focus.startedAtMs = num(raw.nowMs) === null
              ? 0 : Math.floor(raw.nowMs);
            if (focus.phase === "focus") {
              focus.completedCycles++;
              if (focus.cycle >= focus.cycles) {
                focus.state = "done";
                focus.startedAtMs = null;
              } else {
                focus.phase = "break";
              }
            } else {
              focus.phase = "focus";
              focus.cycle++;
            }
          }
        }
        var view = clone(focus);
        view.elapsedMs = focusElapsed(raw.nowMs);
        delete view.startedAtMs;
        stats.sessionOps++;
        return { ok: true, action: action,
          session: view,
          intents: [{ type: "study-session",
            action: action, state: focus.state,
            phase: focus.phase, cycle: focus.cycle,
            atMs: num(raw.nowMs) }] };
      }
      return invalid("bad-action", action, raw.nowMs);
    }

    // exportStudy: exports the study.
    function exportStudy(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "tsv";
      var selected = cards.filter(function (c) {
        return !raw.deckId || c.deckId === raw.deckId;
      });
      var text;
      if (format === "tsv") {
        text = selected.map(function (c) {
          return c.front.replace(/\t|\n/g, " ") +
            "\t" + c.back.replace(/\t|\n/g, " ") +
            (c.tags.length ? "\t" +
              c.tags.join(" ") : "");
        }).join("\n") + (selected.length ? "\n" : "");
      } else if (format === "markdown") {
        text = decks.filter(function (d) {
          return !raw.deckId || d.id === raw.deckId;
        }).map(function (d) {
          return "# " + d.name + "\n" + cards.filter(
            function (c) { return c.deckId === d.id; })
            .map(function (c) {
              return "- **" + c.front + "** — " +
                c.back;
            }).join("\n");
        }).join("\n\n") + "\n";
      } else if (format === "json") {
        text = JSON.stringify({ decks: decks,
          cards: selected }, null, 2) + "\n";
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      stats.exports++;
      return { ok: true, format: format, text: text,
        intents: [{ type: "study-export",
          format: format,
          deckId: raw.deckId || null,
          cards: selected.length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }

    return {
      deckOp: deckOp, cardOp: cardOp,
      reviewOp: reviewOp, sessionOp: sessionOp,
      exportStudy: exportStudy,
      // view: builds the read-only view of the current state.
      // UI: study flashcards surface descriptor/view.
      view: function () {
        return { decks: clone(decks),
          cards: cards.length,
          history: history.length,
          review: reviewView(),
          settings: clone(settings),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: study flashcards surface descriptor/view.
      descriptor: function () {
        return { kind: "panel", id: "study-flashcards",
          children: [{ kind: "col", children: [
            { kind: "label", label: decks.length +
              " decks, " + cards.length + " cards" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var snapReview = null;
        if (review && review.state === "active") {
          snapReview = clone(review);
          snapReview.revealed = false;
          snapReview.undo = null;
        }
        var snapFocus = null;
        if (focus && focus.state !== "done") {
          snapFocus = clone(focus);
          snapFocus.state = "paused";
          snapFocus.startedAtMs = null;
        }
        return { version: 1, decks: clone(decks),
          cards: clone(cards),
          history: clone(history),
          review: snapReview, focus: snapFocus,
          settings: clone(settings), seq: seq,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.decks) ||
            snap.decks.length > MAX_DECKS ||
            !Array.isArray(snap.cards) ||
            snap.cards.length > MAX_CARDS ||
            !Array.isArray(snap.history) ||
            snap.history.length > MAX_HISTORY)
          return { ok: false, error: "bad-snapshot" };
        decks = snap.decks.filter(isObj).map(
          function (d) {
            return { id: oneLine(d.id, 64),
              name: oneLine(d.name, 100),
              description: oneLine(d.description, 500),
              newPerDay: d.newPerDay === null ||
                d.newPerDay === undefined ? null
                : intIn(d.newPerDay, 0, 500, 20),
              reviewsPerDay: d.reviewsPerDay === null ||
                d.reviewsPerDay === undefined ? null
                : intIn(d.reviewsPerDay, 0, 2000, 200) };
          }).filter(function (d) {
            return d.id && d.name;
          });
        cards = snap.cards.filter(isObj).map(
          function (raw) {
            var cleaned = cleanCard(raw, raw.deckId,
              parseDate(raw.dueDate) === null
                ? "1970-01-01" : raw.dueDate);
            if (cleaned.error || !oneLine(raw.id, 64) ||
                !findDeck(raw.deckId))
              return null;
            var card = cleaned.card;
            card.id = oneLine(raw.id, 64);
            card.state = ["new", "learning", "review"]
              .indexOf(raw.state) >= 0 ? raw.state
              : "new";
            card.suspended = !!raw.suspended;
            card.easePermille = intIn(raw.easePermille,
              1300, 2800, 2500);
            card.intervalDays = intIn(
              raw.intervalDays, 0, 3650, 0);
            card.reps = intIn(raw.reps, 0, 10000, 0);
            card.lapses = intIn(raw.lapses, 0, 10000,
              0);
            card.lastGrade = GRADES.indexOf(
              raw.lastGrade) >= 0 ? raw.lastGrade : null;
            return card;
          }).filter(function (c) { return !!c; });
        history = snap.history.filter(isObj)
          .slice(-MAX_HISTORY).map(function (h) {
            return { cardId: oneLine(h.cardId, 64),
              deckId: oneLine(h.deckId, 64),
              date: parseDate(h.date) === null ? null
                : h.date,
              grade: GRADES.indexOf(h.grade) >= 0
                ? h.grade : "good",
              intervalDays: intIn(h.intervalDays, 0,
                3650, 0) };
          });
        review = null;
        var reviewPaused = false;
        if (isObj(snap.review) &&
            Array.isArray(snap.review.queue) &&
            snap.review.queue.length <= MAX_QUEUE &&
            parseDate(snap.review.date) !== null) {
          review = { state: "active",
            date: snap.review.date,
            deckId: snap.review.deckId || null,
            queue: snap.review.queue.filter(
              function (id) {
                return !!findCard(id);
              }),
            graded: intIn(snap.review.graded, 0,
              MAX_QUEUE, 0),
            revealed: false, undo: null };
          if (!review.queue.length) review.state =
            "done";
          reviewPaused = review.state === "active";
        }
        focus = null;
        var focusPaused = false;
        if (isObj(snap.focus)) {
          focus = clone(snap.focus);
          focus.state = "paused";
          focus.startedAtMs = null;
          focus.elapsedMs = intIn(snap.focus.elapsedMs,
            0, 86400000, 0);
          focusPaused = true;
        }
        if (isObj(snap.settings))
          Object.keys(settings).forEach(function (k) {
            settings[k] = intIn(snap.settings[k], 0,
              2000, settings[k]);
          });
        seq = Math.max(0, Math.floor(num(snap.seq) ||
          0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, decks: decks.length,
          cards: cards.length,
          reviewPaused: reviewPaused,
          focusPaused: focusPaused };
      },
      // subscribe: subscribes a listener to state changes.
      subscribe: function (fn) {
        if (typeof fn !== "function")
          return function () {};
        listeners.push(fn);
        return function () {
          var at = listeners.indexOf(fn);
          if (at >= 0) listeners.splice(at, 1);
        };
      }
    };
  }
  return { createStudyFlashcards:
    createStudyFlashcards };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = StudyFlashcards;
if (typeof globalThis !== "undefined")
  globalThis.StudyFlashcards = StudyFlashcards;
