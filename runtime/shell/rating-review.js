// Rating / review model (tok-ui 0.99.46): pure
// JS, ES5, require()s nothing. Star-style ratings
// as data (whole or half steps, hover preview
// apart from the committed value, clear-to-zero,
// keyboard steps, read-only), plus capped reviews
// per target with a validated draft, one helpful
// vote per voter, flagging that hides a review
// from summaries, deterministic sort/filter, and
// a summary (count, average, per-star
// distribution, recommend percent) derived from
// the visible reviews only. The host stores and
// moderates; this model only decides values.
// Hover never snapshots.
var RatingReview = (function () {
  var MAX_EACH = 16, MAX_REVIEWS = 256;
  var MAX_VOTERS = 512;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var ICONS = { star: 1, heart: 1, thumb: 1 };
  var SORTS = { helpful: 1, newest: 1, oldest: 1,
    highest: 1, lowest: 1 };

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
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(v, depth) {
    if (!isObj(v) && !Array.isArray(v)) return false;
    if (depth > 8) return true;
    var keys = Object.keys(v);
    for (var i = 0; i < keys.length; i++) {
      if (SECRET_KEY.test(keys[i])) return true;
      if (hasSecret(v[keys[i]], depth + 1))
        return true;
    }
    return false;
  }
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "").slice(0, cap);
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // Snap to the step grid; 0 means unrated and is
  // always allowed. Deterministic one-decimal.
  function snapValue(v, max, step) {
    if (num(v) === null) return null;
    var s = Math.round(v / step) * step;
    s = clamp(s, 0, max);
    return Math.round(s * 10) / 10;
  }

  // createRatingReview: creates the rating review model with validated
  // state and intents.
  function createRatingReview(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var ratings = [], reviews = [];
    var ratingById = Object.create(null);
    var reviewById = Object.create(null);
    var seq = 0;
    var stats = { ratingChanges: 0, submitted: 0,
      helpfulVotes: 0, flagged: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "rating-review-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // upsert: inserts or updates an entry after validation.
    function upsert(list, byId, row) {
      if (byId[row.id]) {
        for (var i = 0; i < list.length; i++)
          if (list[i].id === row.id) list[i] = row;
      } else list.push(row);
      byId[row.id] = row;
    }

    // ---- ratings ----
    function defineRating(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0))
        return invalid("bad-rating", raw.id,
          raw.nowMs);
      if (!ratingById[raw.id] &&
          ratings.length >= MAX_EACH)
        return invalid("ratings-full", raw.id,
          raw.nowMs);
      var max = clamp(Math.floor(num(raw.max) === null
        ? 5 : raw.max), 3, 10);
      var step = raw.step === 0.5 ? 0.5 : 1;
      var row = { id: raw.id,
        label: cleanText(raw.label, 64),
        max: max, step: step,
        icon: ICONS[raw.icon] ? raw.icon : "star",
        value: snapValue(num(raw.value) === null
          ? 0 : raw.value, max, step),
        hover: null,
        allowClear: raw.allowClear !== false,
        readOnly: !!raw.readOnly,
        disabled: !!raw.disabled };
      upsert(ratings, ratingById, row);
      return { ok: true, id: row.id,
        value: row.value, intents: [] };
    }
    // ratingView: returns the rating view.
    function ratingView(r) {
      var shown = r.hover !== null ? r.hover
        : r.value;
      var cells = [];
      for (var i = 1; i <= r.max; i++)
        cells.push({ index: i,
          fill: shown >= i ? "full"
            : shown >= i - 0.5 ? "half" : "empty" });
      return { id: r.id, label: r.label, max: r.max,
        step: r.step, icon: r.icon, value: r.value,
        hover: r.hover, shown: shown, cells: cells,
        valueText: r.value === 0 ? "Not rated"
          : r.value.toFixed(r.step === 0.5 ? 1 : 0) +
            " of " + r.max,
        allowClear: r.allowClear,
        readOnly: r.readOnly, disabled: r.disabled };
    }
    // setRating: sets the rating.
    function setRating(raw, via) {
      raw = isObj(raw) ? raw : {};
      var row = ratingById[raw.id];
      if (!row || row.disabled || row.readOnly)
        return invalid("bad-rating", raw.id,
          raw.nowMs);
      var want = snapValue(raw.value, row.max,
        row.step);
      if (want === null)
        return invalid("bad-value", raw.id, raw.nowMs);
      // Clicking the current value clears it when
      // clearing is allowed (toggle-off).
      if (raw.toggle && want === row.value &&
          row.allowClear)
        want = 0;
      if (want === 0 && !row.allowClear &&
          row.value !== 0)
        return { ok: true, id: row.id,
          value: row.value, blocked: true,
          reason: "clear-not-allowed", intents: [] };
      var from = row.value;
      row.value = want;
      row.hover = null;
      stats.ratingChanges++;
      return { ok: true, id: row.id, value: want,
        from: from,
        intents: [{ type: "rating-change",
          id: row.id, value: want, from: from,
          max: row.max, via: via || "program",
          atMs: num(raw.nowMs) }] };
    }
    // hoverRating: handles hover over the rating.
    function hoverRating(raw) {
      raw = isObj(raw) ? raw : {};
      var row = ratingById[raw.id];
      if (!row || row.disabled || row.readOnly)
        return invalid("bad-rating", raw.id,
          raw.nowMs);
      row.hover = raw.value === null ||
          raw.value === undefined ? null
        : snapValue(raw.value, row.max, row.step);
      if (raw.value !== null &&
          raw.value !== undefined &&
          row.hover === null)
        return invalid("bad-value", raw.id, raw.nowMs);
      return { ok: true, id: row.id,
        hover: row.hover, value: row.value,
        intents: [{ type: "rating-hover",
          id: row.id, hover: row.hover,
          value: row.value, max: row.max,
          atMs: num(raw.nowMs) }] };
    }
    // keyRating: returns the key rating.
    function keyRating(raw) {
      raw = isObj(raw) ? raw : {};
      var row = ratingById[raw.id];
      if (!row)
        return invalid("bad-rating", raw.id,
          raw.nowMs);
      var base = row.hover !== null ? row.hover
        : row.value;
      var want = null;
      if (raw.key === "right" || raw.key === "up")
        want = base + row.step;
      else if (raw.key === "left" ||
          raw.key === "down")
        want = base - row.step;
      else if (raw.key === "home") want = row.step;
      else if (raw.key === "end") want = row.max;
      else if (raw.key === "0" ||
          raw.key === "delete") want = 0;
      else if (/^[1-9]$/.test(raw.key || ""))
        want = Number(raw.key);
      if (want === null)
        return invalid("bad-key", raw.key, raw.nowMs);
      return setRating({ id: raw.id, value: want,
        nowMs: raw.nowMs }, "keyboard");
    }

    // ---- reviews ----
    function cleanReview(raw) {
      if (!isObj(raw) || hasSecret(raw, 0) ||
          !ID_RE.test(raw.id || "") ||
          !ID_RE.test(raw.targetId || ""))
        return null;
      var author = cleanText(raw.author, 64);
      var body = cleanText(raw.body, 1000);
      var rating = snapValue(raw.rating, 5, 0.5);
      if (!author || !body || rating === null ||
          rating < 1)
        return null;
      return { id: raw.id, targetId: raw.targetId,
        author: author, rating: rating,
        title: cleanText(raw.title, 120), body: body,
        verified: !!raw.verified,
        atMs: num(raw.atMs), seq: 0,
        helpful: 0, voters: [], flagged: false,
        flagReason: "" };
    }
    // addReview: adds the review.
    function addReview(raw) {
      var row = cleanReview(raw);
      if (!row)
        return invalid("bad-review",
          isObj(raw) ? raw.id : null,
          isObj(raw) ? raw.nowMs : null);
      if (reviewById[row.id])
        return invalid("bad-review", row.id,
          raw.nowMs);
      if (reviews.length >= MAX_REVIEWS)
        return invalid("reviews-full", row.id,
          raw.nowMs);
      seq++;
      row.seq = seq;
      if (row.atMs === null) row.atMs = num(raw.nowMs);
      reviews.push(row);
      reviewById[row.id] = row;
      stats.submitted++;
      return { ok: true, id: row.id,
        targetId: row.targetId, rating: row.rating,
        intents: [{ type: "review-submit",
          id: row.id, targetId: row.targetId,
          author: row.author, rating: row.rating,
          title: row.title, verified: row.verified,
          atMs: num(raw.nowMs) }] };
    }
    // Draft validation names every problem at once
    // so the form can mark all fields in one pass.
    function validateDraft(raw) {
      raw = isObj(raw) ? raw : {};
      var errors = [];
      if (!cleanText(raw.author, 64))
        errors.push("author-required");
      var rating = snapValue(raw.rating, 5, 0.5);
      if (rating === null || rating < 1)
        errors.push("rating-required");
      var body = cleanText(raw.body, 1000);
      if (!body) errors.push("body-required");
      else if (body.length < 10)
        errors.push("body-too-short");
      if (typeof raw.body === "string" &&
          raw.body.length > 1000)
        errors.push("body-too-long");
      if (hasSecret(raw, 0)) errors.push("secret");
      return { ok: errors.length === 0,
        errors: errors, rating: rating,
        bodyLength: body.length };
    }
    // submitDraft: returns the submit draft.
    function submitDraft(raw) {
      raw = isObj(raw) ? raw : {};
      var v = validateDraft(raw);
      if (!v.ok) {
        var bad = invalid("bad-review", raw.id,
          raw.nowMs);
        bad.errors = v.errors;
        return bad;
      }
      return addReview(raw);
    }
    // voteHelpful: returns the vote helpful.
    function voteHelpful(raw) {
      raw = isObj(raw) ? raw : {};
      var row = reviewById[raw.id];
      var voter = cleanText(raw.voterId, 64);
      if (!row || !voter)
        return invalid("bad-review", raw.id,
          raw.nowMs);
      if (row.voters.indexOf(voter) >= 0)
        return { ok: true, id: row.id,
          helpful: row.helpful, duplicate: true,
          intents: [] };
      if (row.voters.length >= MAX_VOTERS)
        return invalid("voters-full", raw.id,
          raw.nowMs);
      row.voters.push(voter);
      row.helpful++;
      stats.helpfulVotes++;
      return { ok: true, id: row.id,
        helpful: row.helpful,
        intents: [{ type: "review-helpful",
          id: row.id, targetId: row.targetId,
          helpful: row.helpful,
          atMs: num(raw.nowMs) }] };
    }
    // flagReview: reviews the flag.
    function flagReview(raw) {
      raw = isObj(raw) ? raw : {};
      var row = reviewById[raw.id];
      if (!row)
        return invalid("bad-review", raw.id,
          raw.nowMs);
      row.flagged = raw.flagged !== false;
      row.flagReason = row.flagged
        ? cleanText(raw.reason, 64) || "flagged" : "";
      if (row.flagged) stats.flagged++;
      return { ok: true, id: row.id,
        flagged: row.flagged,
        intents: [{ type: "review-flag",
          id: row.id, targetId: row.targetId,
          flagged: row.flagged,
          reason: row.flagReason || null,
          atMs: num(raw.nowMs) }] };
    }
    // visibleReviews: reports whether it is visible the reviews.
    function visibleReviews(targetId) {
      return reviews.filter(function (r) {
        return r.targetId === targetId &&
          !r.flagged;
      });
    }
    // summary: returns a summary of the current state.
    function summary(targetId) {
      var list = visibleReviews(targetId);
      var dist = [0, 0, 0, 0, 0];
      var sum = 0, recommend = 0, verified = 0;
      list.forEach(function (r) {
        sum += r.rating;
        dist[clamp(Math.round(r.rating), 1, 5) - 1]++;
        if (r.rating >= 4) recommend++;
        if (r.verified) verified++;
      });
      var n = list.length;
      return { targetId: targetId, count: n,
        average: n ? Math.round(sum / n * 10) / 10
          : 0,
        distribution: dist,
        recommendPct: n
          ? Math.round(recommend / n * 100) : 0,
        verifiedCount: verified,
        flaggedCount: reviews.filter(function (r) {
          return r.targetId === targetId && r.flagged;
        }).length };
    }
    // listReviews: returns the list reviews.
    function listReviews(raw) {
      raw = isObj(raw) ? raw : {};
      var sort = SORTS[raw.sort] ? raw.sort
        : "helpful";
      var minRating = num(raw.minRating) || 0;
      var list = visibleReviews(raw.targetId)
        .filter(function (r) {
          return r.rating >= minRating &&
            (!raw.verifiedOnly || r.verified);
        });
      list.sort(function (a, b) {
        if (sort === "newest")
          return (b.atMs || 0) - (a.atMs || 0) ||
            b.seq - a.seq;
        if (sort === "oldest")
          return (a.atMs || 0) - (b.atMs || 0) ||
            a.seq - b.seq;
        if (sort === "highest")
          return b.rating - a.rating ||
            b.helpful - a.helpful || a.seq - b.seq;
        if (sort === "lowest")
          return a.rating - b.rating ||
            b.helpful - a.helpful || a.seq - b.seq;
        return b.helpful - a.helpful ||
          b.rating - a.rating || a.seq - b.seq;
      });
      var cap = clamp(Math.floor(num(raw.limit) ===
        null ? 50 : raw.limit), 1, MAX_REVIEWS);
      return { targetId: raw.targetId, sort: sort,
        total: list.length,
        reviews: list.slice(0, cap).map(
          function (r) {
            return { id: r.id, author: r.author,
              rating: r.rating, title: r.title,
              body: r.body, verified: r.verified,
              atMs: r.atMs, helpful: r.helpful };
          }),
        summary: summary(raw.targetId) };
    }

    (Array.isArray(opts.ratings) ? opts.ratings : [])
      .forEach(defineRating);
    (Array.isArray(opts.reviews) ? opts.reviews : [])
      .forEach(addReview);

    // view: builds the read-only view of the current state.
    // UI: rating review surface descriptor/view.
    function view() {
      var targets = {};
      reviews.forEach(function (r) {
        targets[r.targetId] = true;
      });
      return { ratings: ratings.map(ratingView),
        summaries: Object.keys(targets).sort().map(
          summary),
        reviewCount: reviews.length,
        stats: clone(stats) };
    }
    return {
      defineRating: defineRating,
      setRating: setRating, hoverRating: hoverRating,
      keyRating: keyRating, addReview: addReview,
      validateDraft: validateDraft,
      submitDraft: submitDraft,
      voteHelpful: voteHelpful,
      flagReview: flagReview,
      listReviews: listReviews, summary: summary,
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: rating review surface descriptor/view.
      descriptor: function () {
        var v = view(), kids = [];
        v.ratings.forEach(function (r) {
          kids.push({ kind: "label",
            label: (r.label || r.id) + ": " +
              r.valueText });
          r.cells.forEach(function (c) {
            kids.push({ kind: "button",
              id: "rating:" + r.id + ":" + c.index,
              label: String(c.index), icon: "star",
              ghost: c.fill === "empty",
              disabled: r.disabled || r.readOnly });
          });
        });
        v.summaries.forEach(function (s) {
          kids.push({ kind: "label",
            label: s.targetId + ": " + s.average +
              " from " + s.count + " reviews" });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No ratings" });
        return { kind: "panel", id: "rating-review",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          ratings: ratings.map(function (r) {
            return { id: r.id, label: r.label,
              max: r.max, step: r.step, icon: r.icon,
              value: r.value,
              allowClear: r.allowClear,
              readOnly: r.readOnly,
              disabled: r.disabled };
          }),
          reviews: reviews.map(function (r) {
            return clone(r);
          }),
          seq: seq, stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.ratings) ||
            !Array.isArray(snap.reviews))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createRatingReview({
          ratings: snap.ratings });
        snap.reviews.forEach(function (r) {
          if (!isObj(r)) return;
          var res = fresh.addReview(r);
          if (!res.ok) return;
          if (Array.isArray(r.voters))
            r.voters.slice(0, MAX_VOTERS).forEach(
              function (voter) {
                fresh.voteHelpful({ id: r.id,
                  voterId: voter });
              });
          if (r.flagged)
            fresh.flagReview({ id: r.id,
              reason: r.flagReason });
        });
        var fs = fresh.snapshot();
        ratings = []; reviews = [];
        ratingById = Object.create(null);
        reviewById = Object.create(null);
        seq = 0;
        fs.ratings.forEach(defineRating);
        fs.reviews.forEach(function (r) {
          addReview(r);
          var row = reviewById[r.id];
          if (row) {
            row.voters = clone(r.voters || []);
            row.helpful = row.voters.length;
            row.flagged = !!r.flagged;
            row.flagReason = r.flagReason || "";
            row.atMs = r.atMs;
          }
        });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, ratings: ratings.length,
          reviews: reviews.length };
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
  return { createRatingReview: createRatingReview };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = RatingReview;
if (typeof globalThis !== "undefined")
  globalThis.RatingReview = RatingReview;
