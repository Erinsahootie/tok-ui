// Clipboard OCR / text-extraction queue model
// (tok-ui 0.99.76): pure JS, ES5, require()s
// nothing. Host seam only: no clipboard access,
// no image decoding, no OCR engine. The host
// hands over image references (clipboard image,
// screenshot, file, PDF page -- refs and
// metadata, never bytes here) and runs OCR; this
// model owns the queue (priority, dedupe by
// host content hash, concurrency cap, cancel/
// retry with deterministic backoff, timeout on
// the caller clock), the preprocessing plan
// (upscale/grayscale/deskew bounds the host may
// apply, named as a plan), result validation
// (blocks/lines/words, bounding boxes,
// confidences), deterministic text cleanup,
// entity extraction (URLs, emails, phones,
// amounts, dates), redaction before export, and
// text/markdown/JSON export. Sensitive jobs are
// refused; extracted text snapshots only when
// the job opted in with keepText, otherwise a
// restored job is metadata that needs
// re-extraction, named as such.
var ClipboardOcrQueue = (function () {
  var MAX_JOBS = 128, MAX_TEXT = 262144;
  var MAX_BLOCKS = 1024, MAX_WORDS = 8192;
  var MAX_BYTES = 67108864, MAX_DIM = 32768;
  var SOURCES = ["clipboard-image", "screenshot",
    "file", "pdf-page", "camera"];
  var MIMES = ["image/png", "image/jpeg",
    "image/webp", "image/tiff", "image/bmp",
    "application/pdf"];
  var LANG_RE = /^[a-z]{2,3}(-[a-z]{2})?$/;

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
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,
      " ").slice(0, cap);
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
  // cleanupText: returns the cleanup text.
  function cleanupText(text, opts) {
    var out = text.replace(/\r\n/g, "\n")
      .replace(/[ \t]+/g, " ")
      .replace(/ +\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n");
    if (opts.joinHyphenated)
      out = out.replace(/([a-z])-\n([a-z])/g, "$1$2");
    if (opts.joinLines)
      out = out.split("\n\n").map(function (para) {
        return para.replace(/\n/g, " ");
      }).join("\n\n");
    return out.replace(/^\s+|\s+$/g, "");
  }
  // extractEntities: returns the extract entities.
  function extractEntities(text) {
    // collect: returns the collect.
    function collect(re, cap) {
      var out = [], seen = Object.create(null), m;
      while ((m = re.exec(text)) !== null) {
        var v = m[0].replace(/[.,;:]+$/, "");
        if (!seen[v]) { seen[v] = true; out.push(v); }
        if (out.length >= cap) break;
      }
      return out;
    }
    return {
      urls: collect(/https?:\/\/[^\s<>"']+/g, 64),
      emails: collect(
        /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
        64),
      phones: collect(
        /\+?[0-9][0-9\s().-]{6,}[0-9]/g, 64)
        .filter(function (p) {
          var digits = p.replace(/\D/g, "");
          return digits.length >= 7 &&
            digits.length <= 15;
        }),
      amounts: collect(
        /[$€£¥]\s?[0-9]+(?:[.,][0-9]{2})?/g, 64),
      dates: collect(
        /[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}\/[0-9]{1,2}\/[0-9]{2,4}/g,
        64) };
  }
  // redactText: returns the redact text.
  function redactText(text, kinds) {
    var out = text;
    if (kinds.indexOf("email") >= 0)
      out = out.replace(
        /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
        "[email]");
    if (kinds.indexOf("phone") >= 0)
      out = out.replace(
        /\+?[0-9][0-9\s().-]{6,}[0-9]/g,
        function (m) {
          var digits = m.replace(/\D/g, "");
          return digits.length >= 7 &&
            digits.length <= 15 ? "[phone]" : m;
        });
    if (kinds.indexOf("card") >= 0)
      out = out.replace(
        /\b(?:[0-9]{4}[ -]?){3}[0-9]{4}\b/g, "[card]");
    if (kinds.indexOf("url") >= 0)
      out = out.replace(/https?:\/\/[^\s<>"']+/g,
        "[url]");
    return out;
  }
  // checkBlocks: checks the blocks.
  function checkBlocks(rawBlocks, job) {
    if (rawBlocks === undefined)
      return { blocks: [] };
    if (!Array.isArray(rawBlocks) ||
        rawBlocks.length > MAX_BLOCKS)
      return { error: "bad-blocks" };
    var blocks = [], words = 0;
    for (var i = 0; i < rawBlocks.length; i++) {
      var b = rawBlocks[i];
      if (!isObj(b) || typeof b.text !== "string")
        return { error: "bad-block:" + i };
      var conf = num(b.confidence);
      if (conf !== null && (conf < 0 || conf > 1))
        return { error: "bad-confidence:" + i };
      var bbox = null;
      if (isObj(b.bbox)) {
        bbox = { x: Math.floor(num(b.bbox.x) || 0),
          y: Math.floor(num(b.bbox.y) || 0),
          w: Math.floor(num(b.bbox.w) || 0),
          h: Math.floor(num(b.bbox.h) || 0) };
        if (bbox.x < 0 || bbox.y < 0 || bbox.w <= 0 ||
            bbox.h <= 0 ||
            (job.width && bbox.x + bbox.w >
              job.width * 2) ||
            (job.height && bbox.y + bbox.h >
              job.height * 2))
          return { error: "bad-bbox:" + i };
      }
      var wordCount = b.text.split(/\s+/)
        .filter(Boolean).length;
      words += wordCount;
      if (words > MAX_WORDS)
        return { error: "too-many-words" };
      blocks.push({ text: cleanText(b.text, 8192),
        confidence: conf, bbox: bbox,
        kind: ["text", "heading", "table", "caption"]
          .indexOf(b.kind) >= 0 ? b.kind : "text" });
    }
    return { blocks: blocks, words: words };
  }

  // createClipboardOcrQueue: creates the clipboard ocr queue model with
  // validated state and intents.
  function createClipboardOcrQueue(opts) {
    opts = isObj(opts) ? opts : {};
    var settings = {
      maxConcurrent: clamp(Math.floor(
        num(opts.maxConcurrent) || 2), 1, 8),
      timeoutMs: clamp(Math.floor(
        num(opts.timeoutMs) || 120000), 1000, 1800000),
      defaultLang: LANG_RE.test(opts.defaultLang || "")
        ? opts.defaultLang : "en" };
    var jobs = [], seq = 0;
    var stats = { enqueued: 0, dispatched: 0,
      completed: 0, queueOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "ocr-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // find: finds an entry by id.
    function find(id) {
      var found = null;
      jobs.forEach(function (j) {
        if (j.id === id) found = j;
      });
      return found;
    }
    // running: returns the running.
    function running() {
      return jobs.filter(function (j) {
        return j.state === "running";
      }).length;
    }
    // publicJob: returns the public job.
    function publicJob(j, withText) {
      var out = { id: j.id, source: j.source,
        ref: j.ref, mime: j.mime,
        width: j.width, height: j.height,
        sizeBytes: j.sizeBytes, page: j.page,
        lang: j.lang, priority: j.priority,
        state: j.state, attempts: j.attempts,
        progressPermille: j.progressPermille,
        keepText: j.keepText,
        needsReextract: j.state === "done" &&
          !j.text,
        error: j.error, enqueuedAtMs: j.enqueuedAtMs,
        deadlineMs: j.deadlineMs,
        notBeforeMs: j.notBeforeMs,
        confidence: j.confidence,
        words: j.words };
      if (withText && j.text) out.text = j.text;
      if (withText && j.blocks) out.blocks = j.blocks;
      return out;
    }
    // enqueue: returns the enqueue.
    function enqueue(raw) {
      raw = isObj(raw) ? raw : {};
      if (raw.sensitive)
        return invalid("sensitive-refused", null,
          raw.nowMs);
      var source = SOURCES.indexOf(raw.source) >= 0
        ? raw.source : null;
      if (!source)
        return invalid("bad-source", raw.source,
          raw.nowMs);
      var ref = oneLine(raw.ref, 512);
      if (!ref)
        return invalid("bad-ref", null, raw.nowMs);
      var mime = raw.mime === undefined
        ? (source === "pdf-page"
            ? "application/pdf" : "image/png")
        : raw.mime;
      if (MIMES.indexOf(mime) < 0)
        return invalid("bad-mime", mime, raw.nowMs);
      var width = Math.floor(num(raw.width) || 0);
      var height = Math.floor(num(raw.height) || 0);
      if ((width && (width < 1 || width > MAX_DIM)) ||
          (height && (height < 1 || height > MAX_DIM)))
        return invalid("bad-dimensions", ref,
          raw.nowMs);
      var sizeBytes = Math.floor(num(raw.sizeBytes) || 0);
      if (sizeBytes < 0 || sizeBytes > MAX_BYTES)
        return invalid("too-large", ref, raw.nowMs);
      var hash = oneLine(raw.contentHash, 128);
      if (hash && !/^[a-fA-F0-9]{16,128}$/.test(hash))
        return invalid("bad-content-hash", ref,
          raw.nowMs);
      var lang = raw.lang === undefined
        ? settings.defaultLang : raw.lang;
      if (!LANG_RE.test(lang || ""))
        return invalid("bad-lang", lang, raw.nowMs);
      if (jobs.filter(function (j) {
            return j.state === "queued" ||
              j.state === "running";
          }).length >= MAX_JOBS)
        return invalid("queue-full", ref, raw.nowMs);
      if (hash) {
        var dup = jobs.filter(function (j) {
          return j.contentHash === hash &&
            j.state !== "cancelled" &&
            j.state !== "failed";
        })[0];
        if (dup && !raw.force) {
          stats.enqueued++;
          return { ok: true, jobId: dup.id,
            duplicate: true, state: dup.state,
            intents: [{ type: "ocr-enqueue",
              jobId: dup.id, source: source,
              state: dup.state, duplicate: true,
              atMs: num(raw.nowMs) }] };
        }
      }
      seq++;
      var job = { id: "ocr-" + seq, source: source,
        ref: ref, mime: mime, width: width || null,
        height: height || null, sizeBytes: sizeBytes,
        page: source === "pdf-page"
          ? clamp(Math.floor(num(raw.page) || 1),
              1, 100000) : null,
        contentHash: hash || null, lang: lang,
        priority: clamp(Math.floor(
          num(raw.priority) || 0), -10, 10),
        state: "queued", attempts: 0,
        progressPermille: 0,
        keepText: !!raw.keepText,
        text: null, blocks: null, confidence: null,
        words: 0, error: null,
        enqueuedAtMs: num(raw.nowMs),
        deadlineMs: null, notBeforeMs: null };
      jobs.push(job);
      stats.enqueued++;
      return { ok: true, jobId: job.id,
        duplicate: false, state: "queued",
        queued: jobs.filter(function (j) {
          return j.state === "queued";
        }).length,
        intents: [{ type: "ocr-enqueue",
          jobId: job.id, source: source,
          state: "queued", duplicate: false,
          atMs: num(raw.nowMs) }] };
    }
    // planFor: plans the for.
    function planFor(job) {
      // A plan for the host, named as such: this
      // model never touches pixels.
      var scale = 1;
      if (job.width && job.width < 1000)
        scale = Math.min(4,
          Math.ceil(1000 / Math.max(1, job.width)));
      return { upscale: scale, grayscale: true,
        deskewMaxDegrees: 15,
        threshold: "adaptive",
        lang: job.lang,
        preserveLayout: true };
    }
    // dispatch: dispatches.
    // UI: clipboard ocr queue element events.
    function dispatch(raw) {
      raw = isObj(raw) ? raw : {};
      var now = num(raw.nowMs);
      var slots = settings.maxConcurrent - running();
      var ready = jobs.filter(function (j) {
        return j.state === "queued" &&
          (j.notBeforeMs === null || now === null ||
           now >= j.notBeforeMs);
      }).sort(function (a, b) {
        return b.priority - a.priority ||
          (a.enqueuedAtMs || 0) -
            (b.enqueuedAtMs || 0) ||
          (a.id < b.id ? -1 : 1);
      });
      var started = ready.slice(0, Math.max(0, slots));
      started.forEach(function (j) {
        j.state = "running";
        j.attempts++;
        j.progressPermille = 0;
        j.deadlineMs = now !== null
          ? now + settings.timeoutMs : null;
        j.notBeforeMs = null;
      });
      stats.dispatched += started.length;
      return { ok: true,
        started: started.map(function (j) {
          return { jobId: j.id, ref: j.ref,
            source: j.source, lang: j.lang,
            attempt: j.attempts, plan: planFor(j) };
        }),
        running: running(),
        queued: jobs.filter(function (j) {
          return j.state === "queued";
        }).length,
        intents: started.map(function (j) {
          return { type: "ocr-dispatch",
            jobId: j.id, source: j.source,
            lang: j.lang, attempt: j.attempts,
            atMs: now };
        }) };
    }
    // report: reports.
    function report(raw) {
      raw = isObj(raw) ? raw : {};
      var job = find(raw.jobId);
      if (!job)
        return invalid("unknown-job", raw.jobId,
          raw.nowMs);
      if (raw.action === "progress") {
        if (job.state !== "running")
          return invalid("not-running", job.id,
            raw.nowMs);
        var permille = clamp(Math.floor(
          num(raw.progressPermille) || 0), 0, 1000);
        if (permille < job.progressPermille)
          return invalid("progress-regressed", job.id,
            raw.nowMs);
        job.progressPermille = permille;
        stats.completed++;
        return { ok: true, jobId: job.id,
          state: "running",
          progressPermille: permille,
          intents: [{ type: "ocr-complete",
            jobId: job.id, state: "running",
            words: 0, warnings: 0,
            atMs: num(raw.nowMs) }] };
      }
      if (raw.action === "fail") {
        if (job.state !== "running" &&
            job.state !== "queued")
          return invalid("not-active", job.id,
            raw.nowMs);
        var willRetry = !!raw.retry &&
          job.attempts < 3;
        job.error = oneLine(raw.error, 256) ||
          "host-failed";
        job.deadlineMs = null;
        if (willRetry) {
          job.state = "queued";
          job.progressPermille = 0;
          // Deterministic backoff: 5s, 20s.
          var backoff = job.attempts === 1
            ? 5000 : 20000;
          job.notBeforeMs = num(raw.nowMs) !== null
            ? raw.nowMs + backoff : null;
        } else {
          job.state = "failed";
        }
        stats.completed++;
        return { ok: true, jobId: job.id,
          state: job.state, error: job.error,
          notBeforeMs: job.notBeforeMs,
          intents: [{ type: "ocr-complete",
            jobId: job.id, state: job.state,
            words: 0, warnings: 0,
            atMs: num(raw.nowMs) }] };
      }
      if (job.state !== "running")
        return invalid("not-running", job.id,
          raw.nowMs);
      var text = cleanText(raw.text, MAX_TEXT + 1);
      if (text.length > MAX_TEXT)
        return invalid("text-too-long", job.id,
          raw.nowMs);
      var checked = checkBlocks(raw.blocks, job);
      if (checked.error)
        return invalid(checked.error, job.id,
          raw.nowMs);
      if (!text && checked.blocks.length)
        text = checked.blocks.map(function (b) {
          return b.text;
        }).join("\n\n");
      var confidence = num(raw.confidence);
      if (confidence !== null &&
          (confidence < 0 || confidence > 1))
        return invalid("bad-confidence", job.id,
          raw.nowMs);
      var warnings = [];
      if (!text.replace(/\s/g, ""))
        warnings.push("no-text-found");
      if (confidence !== null && confidence < 0.6)
        warnings.push("low-confidence");
      var lowBlocks = checked.blocks.filter(
        function (b) {
          return b.confidence !== null &&
            b.confidence < 0.6;
        }).length;
      if (lowBlocks)
        warnings.push("low-confidence-blocks:" +
          lowBlocks);
      job.state = "done";
      job.progressPermille = 1000;
      job.deadlineMs = null;
      job.text = text;
      job.blocks = checked.blocks;
      job.confidence = confidence;
      job.words = text.split(/\s+/)
        .filter(Boolean).length;
      job.error = null;
      stats.completed++;
      return { ok: true, jobId: job.id,
        state: "done", text: text,
        blocks: clone(checked.blocks),
        confidence: confidence, words: job.words,
        entities: extractEntities(text),
        warnings: warnings,
        intents: [{ type: "ocr-complete",
          jobId: job.id, state: "done",
          words: job.words,
          warnings: warnings.length,
          atMs: num(raw.nowMs) }] };
    }
    // queueOp: queues the op.
    function queueOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      var affected = 0;
      if (action === "cancel" || action === "retry" ||
          action === "remove" ||
          action === "prioritize") {
        var job = find(raw.jobId);
        if (!job)
          return invalid("unknown-job", raw.jobId,
            raw.nowMs);
        if (action === "cancel") {
          if (job.state !== "queued" &&
              job.state !== "running")
            return invalid("not-active", job.id,
              raw.nowMs);
          job.state = "cancelled";
          job.deadlineMs = null;
        } else if (action === "retry") {
          if (job.state !== "failed" &&
              job.state !== "cancelled" &&
              !(job.state === "done" && !job.text))
            return invalid("not-retryable", job.id,
              raw.nowMs);
          job.state = "queued";
          job.attempts = 0;
          job.error = null;
          job.progressPermille = 0;
          job.notBeforeMs = null;
        } else if (action === "remove") {
          jobs.splice(jobs.indexOf(job), 1);
        } else {
          job.priority = clamp(Math.floor(
            num(raw.priority) || 0), -10, 10);
        }
        affected = 1;
      } else if (action === "clear-finished") {
        var before = jobs.length;
        jobs = jobs.filter(function (j) {
          return j.state === "queued" ||
            j.state === "running";
        });
        affected = before - jobs.length;
      } else if (action === "tick") {
        var now = num(raw.nowMs);
        if (now === null)
          return invalid("bad-clock", null, raw.nowMs);
        jobs.forEach(function (j) {
          if (j.state === "running" &&
              j.deadlineMs !== null &&
              now >= j.deadlineMs) {
            j.state = "failed";
            j.error = "timeout";
            j.deadlineMs = null;
            affected++;
          }
        });
      } else if (action === "settings") {
        if (num(raw.maxConcurrent) !== null)
          settings.maxConcurrent = clamp(Math.floor(
            raw.maxConcurrent), 1, 8);
        if (num(raw.timeoutMs) !== null)
          settings.timeoutMs = clamp(Math.floor(
            raw.timeoutMs), 1000, 1800000);
        if (LANG_RE.test(raw.defaultLang || ""))
          settings.defaultLang = raw.defaultLang;
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.queueOps++;
      return { ok: true, action: action,
        affected: affected,
        jobs: jobs.map(function (j) {
          return publicJob(j, false);
        }),
        counts: { queued: jobs.filter(function (j) {
            return j.state === "queued";
          }).length,
          running: running(),
          done: jobs.filter(function (j) {
            return j.state === "done";
          }).length,
          failed: jobs.filter(function (j) {
            return j.state === "failed";
          }).length },
        settings: clone(settings),
        intents: [{ type: "ocr-queue",
          action: action, affected: affected,
          queued: jobs.filter(function (j) {
            return j.state === "queued";
          }).length,
          running: running(),
          atMs: num(raw.nowMs) }] };
    }
    // exportText: exports the text.
    function exportText(raw) {
      raw = isObj(raw) ? raw : {};
      var job = find(raw.jobId);
      if (!job)
        return invalid("unknown-job", raw.jobId,
          raw.nowMs);
      if (job.state !== "done" || !job.text)
        return invalid("no-text", job.id, raw.nowMs);
      var format = raw.format || "text";
      var redact = Array.isArray(raw.redact)
        ? raw.redact.filter(function (k) {
            return ["email", "phone", "card", "url"]
              .indexOf(k) >= 0;
          }) : [];
      var cleaned = cleanupText(job.text, {
        joinHyphenated: raw.joinHyphenated !== false,
        joinLines: !!raw.joinLines });
      if (redact.length)
        cleaned = redactText(cleaned, redact);
      var text;
      if (format === "text") {
        text = cleaned + "\n";
      } else if (format === "markdown") {
        text = "# Extracted text\n\n" + cleaned +
          "\n\n<!-- " + job.source + " " + job.ref +
          ", lang " + job.lang + ", words " +
          job.words + " -->\n";
      } else if (format === "json") {
        text = JSON.stringify({ job: publicJob(job,
            false), text: cleaned,
          entities: extractEntities(cleaned),
          redacted: redact }, null, 2) + "\n";
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      if (text.length > MAX_TEXT + 65536)
        return invalid("export-too-large", format,
          raw.nowMs);
      stats.exports++;
      return { ok: true, format: format, text: text,
        jobId: job.id, redacted: redact,
        entities: extractEntities(cleaned),
        intents: [{ type: "ocr-export",
          jobId: job.id, format: format,
          length: text.length,
          redacted: redact.length,
          atMs: num(raw.nowMs) }] };
    }
    return {
      enqueue: enqueue,
      dispatch: dispatch,
      report: report,
      queueOp: queueOp,
      exportText: exportText,
      // view: builds the read-only view of the current state.
      // UI: clipboard ocr queue surface descriptor/view.
      view: function () {
        return { jobs: jobs.map(function (j) {
            return publicJob(j, false);
          }),
          settings: clone(settings),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: clipboard ocr queue surface descriptor/view.
      descriptor: function () {
        return { kind: "panel",
          id: "clipboard-ocr-queue",
          children: [{ kind: "col", children: [
            { kind: "label", label: jobs.length +
              " OCR jobs, " + running() +
              " running" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          jobs: jobs.map(function (j) {
            var out = publicJob(j, false);
            out.contentHash = j.contentHash;
            // Text only on explicit keepText opt-in.
            if (j.keepText && j.text) {
              out.text = j.text;
              out.blocks = clone(j.blocks || []);
            }
            return out;
          }),
          settings: clone(settings), seq: seq,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || !Array.isArray(snap.jobs) ||
            snap.jobs.length > MAX_JOBS * 2)
          return { ok: false, error: "bad-snapshot" };
        var next = [];
        for (var i = 0; i < snap.jobs.length; i++) {
          var j = snap.jobs[i];
          if (!isObj(j) ||
              SOURCES.indexOf(j.source) < 0 ||
              !oneLine(j.ref, 512))
            return { ok: false,
              error: "bad-snapshot" };
          var state = ["queued", "running", "done",
            "failed", "cancelled"].indexOf(j.state) >= 0
            ? j.state : "queued";
          // Running never survives a restore.
          if (state === "running") state = "queued";
          next.push({ id: oneLine(j.id, 32) ||
              "ocr-" + (i + 1),
            source: j.source, ref: oneLine(j.ref, 512),
            mime: MIMES.indexOf(j.mime) >= 0
              ? j.mime : "image/png",
            width: num(j.width), height: num(j.height),
            sizeBytes: Math.floor(
              num(j.sizeBytes) || 0),
            page: num(j.page),
            contentHash: oneLine(j.contentHash, 128) ||
              null,
            lang: LANG_RE.test(j.lang || "")
              ? j.lang : "en",
            priority: clamp(Math.floor(
              num(j.priority) || 0), -10, 10),
            state: state,
            attempts: Math.floor(num(j.attempts) || 0),
            progressPermille: state === "done"
              ? 1000 : 0,
            keepText: !!j.keepText,
            text: j.keepText &&
              typeof j.text === "string"
              ? cleanText(j.text, MAX_TEXT) : null,
            blocks: j.keepText &&
              Array.isArray(j.blocks) ? j.blocks : null,
            confidence: num(j.confidence),
            words: Math.floor(num(j.words) || 0),
            error: oneLine(j.error, 256) || null,
            enqueuedAtMs: num(j.enqueuedAtMs),
            deadlineMs: null, notBeforeMs: null });
        }
        jobs = next;
        if (isObj(snap.settings)) {
          settings.maxConcurrent = clamp(Math.floor(
            num(snap.settings.maxConcurrent) || 2),
            1, 8);
          settings.timeoutMs = clamp(Math.floor(
            num(snap.settings.timeoutMs) || 120000),
            1000, 1800000);
          settings.defaultLang =
            LANG_RE.test(snap.settings.defaultLang || "")
              ? snap.settings.defaultLang : "en";
        }
        seq = Math.max(0, Math.floor(num(snap.seq) || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, jobs: jobs.length,
          needsReextract: jobs.filter(function (j) {
            return j.state === "done" && !j.text;
          }).length };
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
  return { createClipboardOcrQueue:
    createClipboardOcrQueue };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ClipboardOcrQueue;
if (typeof globalThis !== "undefined")
  globalThis.ClipboardOcrQueue = ClipboardOcrQueue;
