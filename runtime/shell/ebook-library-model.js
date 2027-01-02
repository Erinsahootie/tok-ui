// Ebook/library reader model (rustos UI R31): pure JS,
// ES5. Library, collections, reading progress,
// bookmarks/highlights, typography settings and a
// download seam. No book-file or store claim: the host
// owns files/rendering and answers {type:"ebook-..."}
// intents; progress is a page/location the host
// reports. Caller time, validation never throws, caps
// explicit. Snapshot keeps library + progress +
// settings; a live reading session never restores.
var EbookLibraryModel = (function () {
  var MAX_BOOKS = 2000, MAX_COLLECTIONS = 64;
  var MAX_BOOKMARKS_PER_BOOK = 200, MAX_HIGHLIGHTS = 2000;
  var MAX_TAGS = 16, MAX_ID = 64, MAX_TITLE = 200;
  var MAX_AUTHOR = 120, MAX_QUOTE = 2000, MAX_NOTE = 2000;
  var MAX_PAGES = 100000;
  var FORMATS = ["epub", "pdf", "txt", "mobi", "cbz",
    "audiobook"];
  var STATUSES = ["unread", "reading", "finished",
    "want"];
  var DOWNLOAD_STATES = ["local", "remote",
    "downloading", "failed"];
  var THEMES = ["light", "dark", "sepia"];
  var FONTS = ["serif", "sans", "mono", "dyslexic"];
  var HIGHLIGHT_COLOURS = ["yellow", "green", "blue",
    "pink", "violet"];
  var DAY = 86400000;

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x1f\x7f]/g, "")
      .replace(/^\s+|\s+$/g, "");
    return s ? s.slice(0, cap) : null;
  }
  // cleanBody: returns control-character-free body text capped in
  // length, or null.
  function cleanBody(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
      .replace(/^\s+|\s+$/g, "");
    return s ? s.slice(0, cap) : null;
  }
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v) {
    return (typeof v === "number" && isFinite(v)) ? v : null;
  }
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }
  // inList: reports whether a value is in an allowed list.
  function inList(list, v) { return list.indexOf(v) >= 0; }
  // cleanTags: returns a cleaned, capped tag list.
  function cleanTags(raw) {
    var out = [], seen = {};
    if (!(raw instanceof Array)) return out;
    for (var i = 0; i < raw.length && out.length < MAX_TAGS;
        i++) {
      var t = clean(raw[i], 40);
      if (t && !seen[t.toLowerCase()]) {
        seen[t.toLowerCase()] = 1; out.push(t);
      }
    }
    return out;
  }
  // ISBN-10 / ISBN-13 checksum; hyphens/spaces ignored.
  // Returns normalised digits (X kept) or null.
  function cleanIsbn(v) {
    if (typeof v !== "string") return null;
    var s = v.replace(/[-\s]/g, "").toUpperCase();
    var i, sum = 0;
    if (/^\d{9}[\dX]$/.test(s)) {
      for (i = 0; i < 10; i++)
        sum += (10 - i) * (s.charAt(i) === "X" ? 10 :
          +s.charAt(i));
      return sum % 11 === 0 ? s : null;
    }
    if (/^\d{13}$/.test(s)) {
      for (i = 0; i < 13; i++)
        sum += (+s.charAt(i)) * (i % 2 ? 3 : 1);
      return sum % 10 === 0 ? s : null;
    }
    return null;
  }
  // dayKey: returns the day key.
  function dayKey(ms, offsetMin) {
    var d = new Date(ms + offsetMin * 60000);
    // pad: zero-pads a number to two digits.
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    return d.getUTCFullYear() + "-" +
      pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
  }

  // createEbookLibrary: creates the ebook library model with validated
  // state and intents.
  function createEbookLibrary(opts) {
    opts = opts || {};
    var offsetMin = clamp(Math.round(
      num(opts.tzOffsetMinutes) || 0), -720, 840);
    var settings = {
      fontSize: clamp(Math.round(num(opts.fontSize) || 18),
        10, 40),
      lineHeight: clamp(Math.round(
        (num(opts.lineHeight) || 1.5) * 10) / 10, 1, 2.5),
      margin: clamp(Math.round(num(opts.margin) || 24),
        0, 96),
      theme: inList(THEMES, opts.theme) ? opts.theme : "dark",
      font: inList(FONTS, opts.font) ? opts.font : "serif",
      columns: opts.columns === 2 ? 2 : 1,
      dailyGoalMinutes: clamp(Math.round(
        num(opts.dailyGoalMinutes) || 20), 1, 600)
    };
    var books = {}, order = [];
    var collections = {}, collectionOrder = [];
    var bookmarks = [];   // {id, bookId, page, note, atMs}
    var highlights = [];  // {id, bookId, page, quote, colour, note, atMs}
    var openBookId = null;
    var session = null;   // {bookId, startedMs, startPage}
    var readingDays = {}; // dayKey -> minutes
    var totalPagesRead = 0, totalMinutes = 0;
    var seq = 0;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++)
        listeners[i]({ kind: kind, id: id || null,
          openBookId: openBookId });
    }
    // validateBook: validates the book.
    function validateBook(raw, nowMs) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var title = clean(raw.title, MAX_TITLE);
      if (!title) return { error: "bad-title" };
      var pages = num(raw.totalPages);
      if (pages !== null && (pages < 1 || pages > MAX_PAGES))
        return { error: "bad-pages" };
      var isbn = null;
      if (raw.isbn !== undefined && raw.isbn !== null &&
          raw.isbn !== "") {
        isbn = cleanIsbn(raw.isbn);
        if (!isbn) return { error: "bad-isbn" };
      }
      var rating = num(raw.rating);
      if (rating !== null && (rating < 0 || rating > 5))
        return { error: "bad-rating" };
      var year = num(raw.year);
      if (year !== null && (year < 0 || year > 2100))
        return { error: "bad-year" };
      var total = pages === null ? 0 : Math.round(pages);
      var page = clamp(Math.round(num(raw.page) || 0), 0,
        total || MAX_PAGES);
      var status = inList(STATUSES, raw.status) ?
        raw.status : (page > 0 ? "reading" : "unread");
      if (total > 0 && page >= total) status = "finished";
      return { book: {
        id: clean(raw.id, MAX_ID) || "book" + (++seq),
        title: title,
        author: clean(raw.author, MAX_AUTHOR) || "",
        series: clean(raw.series, MAX_TITLE) || "",
        seriesIndex: num(raw.seriesIndex) === null ? null :
          clamp(Math.round(raw.seriesIndex * 10) / 10, 0, 999),
        format: inList(FORMATS, raw.format) ?
          raw.format : "epub",
        isbn: isbn,
        language: clean(raw.language, 16) || "",
        year: year === null ? null : Math.round(year),
        tags: cleanTags(raw.tags),
        rating: rating === null ? 0 :
          Math.round(rating * 2) / 2,
        favourite: !!raw.favourite,
        totalPages: total, page: page, status: status,
        addedMs: Math.round(num(raw.addedMs) === null ?
          (num(nowMs) || 0) : raw.addedMs),
        lastReadMs: num(raw.lastReadMs) === null ? null :
          Math.round(raw.lastReadMs),
        finishedMs: num(raw.finishedMs) === null ? null :
          Math.round(raw.finishedMs),
        downloadState: inList(DOWNLOAD_STATES,
          raw.downloadState) ? raw.downloadState : "local",
        downloadPct: clamp(Math.round(
          num(raw.downloadPct) || 0), 0, 100),
        sizeBytes: clamp(Math.round(num(raw.sizeBytes) || 0),
          0, 2147483647),
        externalId: clean(raw.externalId, MAX_ID) || null,
        collectionIds: [] } };
    }
    // pctOf: returns the pct of.
    function pctOf(b) {
      if (!b.totalPages) return b.status === "finished" ?
        100 : 0;
      return clamp(Math.round(b.page / b.totalPages * 100),
        0, 100);
    }
    // bookView: returns the book view.
    function bookView(b) {
      return { id: b.id, title: b.title, author: b.author,
        series: b.series, seriesIndex: b.seriesIndex,
        format: b.format, isbn: b.isbn,
        language: b.language, year: b.year,
        tags: b.tags.slice(0), rating: b.rating,
        favourite: b.favourite, totalPages: b.totalPages,
        page: b.page, pct: pctOf(b), status: b.status,
        addedMs: b.addedMs, lastReadMs: b.lastReadMs,
        finishedMs: b.finishedMs,
        downloadState: b.downloadState,
        downloadPct: b.downloadPct, sizeBytes: b.sizeBytes,
        collectionIds: b.collectionIds.slice(0),
        bookmarkCount: bookmarks.filter(function (m) {
          return m.bookId === b.id; }).length,
        highlightCount: highlights.filter(function (h) {
          return h.bookId === b.id; }).length };
    }
    // pacePagesPerMinute: returns the pace pages per minute.
    function pacePagesPerMinute() {
      return totalMinutes > 0 ?
        totalPagesRead / totalMinutes : null;
    }

    var model = {
      // settings: returns the current settings.
      settings: function () {
        return { fontSize: settings.fontSize,
          lineHeight: settings.lineHeight,
          margin: settings.margin, theme: settings.theme,
          font: settings.font, columns: settings.columns,
          dailyGoalMinutes: settings.dailyGoalMinutes };
      },
      // updateSettings: updates the settings.
      updateSettings: function (patch) {
        patch = patch || {};
        var errors = [];
        if (patch.fontSize !== undefined) {
          if (num(patch.fontSize) !== null)
            settings.fontSize = clamp(Math.round(
              patch.fontSize), 10, 40);
          else errors.push("bad-font-size");
        }
        if (patch.lineHeight !== undefined) {
          if (num(patch.lineHeight) !== null)
            settings.lineHeight = clamp(Math.round(
              patch.lineHeight * 10) / 10, 1, 2.5);
          else errors.push("bad-line-height");
        }
        if (patch.margin !== undefined) {
          if (num(patch.margin) !== null)
            settings.margin = clamp(Math.round(patch.margin),
              0, 96);
          else errors.push("bad-margin");
        }
        if (patch.theme !== undefined) {
          if (inList(THEMES, patch.theme))
            settings.theme = patch.theme;
          else errors.push("bad-theme");
        }
        if (patch.font !== undefined) {
          if (inList(FONTS, patch.font))
            settings.font = patch.font;
          else errors.push("bad-font");
        }
        if (patch.columns !== undefined) {
          if (patch.columns === 1 || patch.columns === 2)
            settings.columns = patch.columns;
          else errors.push("bad-columns");
        }
        if (patch.dailyGoalMinutes !== undefined) {
          if (num(patch.dailyGoalMinutes) !== null)
            settings.dailyGoalMinutes = clamp(Math.round(
              patch.dailyGoalMinutes), 1, 600);
          else errors.push("bad-goal");
        }
        emit("settings", null);
        return { ok: errors.length === 0, errors: errors,
          settings: model.settings(),
          intent: { type: "ebook-typography",
            settings: model.settings() } };
      },

      // ---- library ----
      addBook: function (raw, nowMs) {
        var v = validateBook(raw, nowMs);
        if (v.error) return { ok: false, error: v.error };
        if (books[v.book.id])
          return { ok: false, error: "duplicate-id" };
        if (order.length >= MAX_BOOKS)
          return { ok: false, error: "library-full" };
        books[v.book.id] = v.book;
        order.push(v.book.id);
        emit("library", v.book.id);
        return { ok: true, book: bookView(v.book) };
      },
      // Host import: dedupe by externalId, then ISBN.
      importBooks: function (list, nowMs) {
        if (!(list instanceof Array))
          return { ok: false, error: "bad-list" };
        var added = 0, duplicates = 0, errors = [];
        for (var i = 0; i < list.length; i++) {
          var raw = list[i] || {};
          var ext = clean(raw.externalId, MAX_ID);
          var isbn = raw.isbn ? cleanIsbn(raw.isbn) : null;
          var dup = false;
          order.forEach(function (id) {
            var b = books[id];
            if ((ext && b.externalId === ext) ||
                (isbn && b.isbn === isbn)) dup = true;
          });
          if (dup) { duplicates++; continue; }
          var r = model.addBook(raw, nowMs);
          if (r.ok) added++;
          else errors.push(r.error + ":" + i);
        }
        return { ok: errors.length === 0, added: added,
          duplicates: duplicates, errors: errors };
      },
      // book: returns the book.
      book: function (id) {
        return books[id] ? bookView(books[id]) : null;
      },
      // removeBook: removes the book.
      removeBook: function (id) {
        var b = books[id];
        if (!b) return { ok: false, error: "unknown-id" };
        delete books[id];
        order.splice(order.indexOf(id), 1);
        bookmarks = bookmarks.filter(function (m) {
          return m.bookId !== id; });
        highlights = highlights.filter(function (h) {
          return h.bookId !== id; });
        if (openBookId === id) {
          openBookId = null; session = null;
        }
        emit("library", id);
        return { ok: true, removed: id,
          intent: { type: "ebook-delete", id: id,
            isbn: b.isbn } };
      },
      // updateBook: updates the book.
      updateBook: function (id, patch) {
        var b = books[id];
        if (!b) return { ok: false, error: "unknown-id" };
        patch = patch || {};
        var errors = [];
        if (patch.title !== undefined) {
          var t = clean(patch.title, MAX_TITLE);
          if (t) b.title = t; else errors.push("bad-title");
        }
        if (patch.author !== undefined)
          b.author = clean(patch.author, MAX_AUTHOR) || "";
        if (patch.tags !== undefined)
          b.tags = cleanTags(patch.tags);
        if (patch.rating !== undefined) {
          if (num(patch.rating) !== null &&
              patch.rating >= 0 && patch.rating <= 5)
            b.rating = Math.round(patch.rating * 2) / 2;
          else errors.push("bad-rating");
        }
        if (patch.favourite !== undefined)
          b.favourite = !!patch.favourite;
        if (patch.status !== undefined) {
          if (inList(STATUSES, patch.status)) {
            b.status = patch.status;
            if (patch.status === "unread") b.page = 0;
            if (patch.status === "finished" && b.totalPages)
              b.page = b.totalPages;
          } else errors.push("bad-status");
        }
        if (patch.totalPages !== undefined) {
          if (num(patch.totalPages) !== null &&
              patch.totalPages >= 0 &&
              patch.totalPages <= MAX_PAGES) {
            b.totalPages = Math.round(patch.totalPages);
            b.page = clamp(b.page, 0,
              b.totalPages || MAX_PAGES);
          } else errors.push("bad-pages");
        }
        emit("library", id);
        return { ok: errors.length === 0, errors: errors,
          book: bookView(b) };
      },
      // list: builds a descriptor list node.
      list: function (opts) {
        opts = opts || {};
        var out = order.map(function (id) {
          return books[id]; }).filter(function (b) {
          if (opts.status && b.status !== opts.status)
            return false;
          if (opts.format && b.format !== opts.format)
            return false;
          if (opts.favourite && !b.favourite) return false;
          if (opts.collectionId &&
              !inList(b.collectionIds, opts.collectionId))
            return false;
          if (opts.tag && !inList(b.tags.map(function (t) {
              return t.toLowerCase(); }),
              String(opts.tag).toLowerCase())) return false;
          if (opts.author && b.author.toLowerCase() !==
              String(opts.author).toLowerCase()) return false;
          return true;
        });
        var sort = opts.sort || "recent";
        out.sort(function (a, b) {
          if (sort === "title")
            return a.title.toLowerCase() <
              b.title.toLowerCase() ? -1 : 1;
          if (sort === "author")
            return (a.author + a.title).toLowerCase() <
              (b.author + b.title).toLowerCase() ? -1 : 1;
          if (sort === "progress") return pctOf(b) - pctOf(a);
          if (sort === "rating")
            return b.rating - a.rating ||
              (a.title < b.title ? -1 : 1);
          if (sort === "series")
            return (a.series + "|" +
              (a.seriesIndex || 0)).toLowerCase() <
              (b.series + "|" +
              (b.seriesIndex || 0)).toLowerCase() ? -1 : 1;
          return (b.lastReadMs || b.addedMs) -
            (a.lastReadMs || a.addedMs) ||
            (a.id < b.id ? -1 : 1);
        });
        var limit = clamp(Math.round(num(opts.limit) ||
          out.length), 0, MAX_BOOKS);
        return out.slice(0, limit).map(bookView);
      },
      // search: searches entries by query text.
      search: function (query) {
        var q = clean(query, MAX_TITLE);
        if (!q) return [];
        var tokens = q.toLowerCase().split(/\s+/);
        var scored = [];
        order.forEach(function (id) {
          var b = books[id];
          var hay = (b.title + " " + b.author + " " +
            b.series + " " + b.tags.join(" ")).toLowerCase();
          var score = 0, all = true;
          tokens.forEach(function (tok) {
            if (b.title.toLowerCase().indexOf(tok) === 0)
              score += 4;
            else if (hay.indexOf(tok) >= 0) score += 2;
            else all = false;
          });
          if (all && score) scored.push({ b: b, score: score });
        });
        scored.sort(function (a, b) {
          return b.score - a.score ||
            (a.b.title < b.b.title ? -1 : 1); });
        return scored.map(function (s) {
          var v = bookView(s.b); v.score = s.score; return v; });
      },
      // continueReading: returns the continue reading.
      continueReading: function (limit) {
        return model.list({ status: "reading",
          sort: "recent",
          limit: num(limit) === null ? 10 : limit });
      },

      // ---- collections ----
      createCollection: function (id, name) {
        var cid = clean(id, MAX_ID);
        var cname = clean(name, MAX_TITLE);
        if (!cid) return { ok: false, error: "bad-id" };
        if (!cname) return { ok: false, error: "bad-name" };
        if (collections[cid])
          return { ok: false, error: "duplicate-id" };
        if (collectionOrder.length >= MAX_COLLECTIONS)
          return { ok: false, error: "collections-full" };
        collections[cid] = { id: cid, name: cname };
        collectionOrder.push(cid);
        emit("collections", cid);
        return { ok: true,
          collection: model.collection(cid) };
      },
      // collection: returns the collection.
      collection: function (id) {
        var c = collections[id];
        if (!c) return null;
        var members = order.filter(function (bid) {
          return inList(books[bid].collectionIds, id); });
        return { id: c.id, name: c.name,
          count: members.length, bookIds: members };
      },
      // collections: returns the collections.
      collections: function () {
        return collectionOrder.map(function (id) {
          return model.collection(id); });
      },
      // deleteCollection: deletes the collection.
      deleteCollection: function (id) {
        if (!collections[id])
          return { ok: false, error: "unknown-id" };
        delete collections[id];
        collectionOrder.splice(collectionOrder.indexOf(id), 1);
        order.forEach(function (bid) {
          var at = books[bid].collectionIds.indexOf(id);
          if (at >= 0) books[bid].collectionIds.splice(at, 1);
        });
        emit("collections", id);
        return { ok: true, deleted: id };
      },
      // addToCollection: adds the to collection.
      addToCollection: function (collectionId, bookId) {
        if (!collections[collectionId])
          return { ok: false, error: "unknown-collection" };
        var b = books[bookId];
        if (!b) return { ok: false, error: "unknown-id" };
        if (!inList(b.collectionIds, collectionId))
          b.collectionIds.push(collectionId);
        emit("collections", collectionId);
        return { ok: true, book: bookView(b) };
      },
      // removeFromCollection: removes the from collection.
      removeFromCollection: function (collectionId, bookId) {
        var b = books[bookId];
        if (!b) return { ok: false, error: "unknown-id" };
        var at = b.collectionIds.indexOf(collectionId);
        if (at >= 0) b.collectionIds.splice(at, 1);
        emit("collections", collectionId);
        return { ok: true, book: bookView(b) };
      },

      // ---- download seam ----
      requestDownload: function (id) {
        var b = books[id];
        if (!b) return { ok: false, error: "unknown-id" };
        if (b.downloadState === "local")
          return { ok: false, error: "already-local" };
        if (b.downloadState === "downloading")
          return { ok: false, error: "already-downloading" };
        b.downloadState = "downloading"; b.downloadPct = 0;
        emit("download", id);
        return { ok: true, book: bookView(b),
          intent: { type: "ebook-download", id: id,
            isbn: b.isbn, format: b.format } };
      },
      // reportDownload: reports the download.
      reportDownload: function (id, raw) {
        raw = raw || {};
        var b = books[id];
        if (!b) return { ok: false, error: "unknown-id" };
        if (raw.state === "failed") {
          b.downloadState = "failed"; b.downloadPct = 0;
        } else if (raw.state === "local" ||
            raw.pct >= 100) {
          b.downloadState = "local"; b.downloadPct = 100;
          if (num(raw.sizeBytes) !== null)
            b.sizeBytes = clamp(Math.round(raw.sizeBytes),
              0, 2147483647);
          if (num(raw.totalPages) !== null &&
              raw.totalPages > 0 &&
              raw.totalPages <= MAX_PAGES)
            b.totalPages = Math.round(raw.totalPages);
        } else if (num(raw.pct) !== null) {
          b.downloadState = "downloading";
          b.downloadPct = clamp(Math.round(raw.pct), 0, 99);
        } else return { ok: false, error: "bad-report" };
        emit("download", id);
        return { ok: true, book: bookView(b) };
      },

      // ---- reader ----
      openBook: function (id, nowMs) {
        var b = books[id];
        if (!b) return { ok: false, error: "unknown-id" };
        if (b.downloadState !== "local")
          return { ok: false, error: "not-downloaded",
            downloadState: b.downloadState };
        var now = Math.round(num(nowMs) || 0);
        openBookId = id;
        session = { bookId: id, startedMs: now,
          startPage: b.page };
        if (b.status === "unread" || b.status === "want")
          b.status = "reading";
        b.lastReadMs = now;
        emit("reader", id);
        return { ok: true, book: bookView(b),
          settings: model.settings(),
          intent: { type: "ebook-open", id: id,
            page: b.page, format: b.format,
            settings: model.settings() } };
      },
      // closeBook: closes the book.
      closeBook: function (nowMs) {
        if (!openBookId)
          return { ok: false, error: "nothing-open" };
        var id = openBookId;
        var stats = model.endSession(nowMs);
        openBookId = null;
        emit("reader", id);
        return { ok: true, closed: id, session: stats,
          intent: { type: "ebook-close", id: id } };
      },
      // Host reports the visible page/location. Going
      // backwards is allowed; reaching the end finishes.
      setProgress: function (id, page, nowMs) {
        var b = books[id];
        if (!b) return { ok: false, error: "unknown-id" };
        if (num(page) === null)
          return { ok: false, error: "bad-page" };
        var now = Math.round(num(nowMs) || 0);
        var wasFinished = b.status === "finished";
        b.page = clamp(Math.round(page), 0,
          b.totalPages || MAX_PAGES);
        b.lastReadMs = now;
        if (b.totalPages && b.page >= b.totalPages) {
          b.status = "finished";
          if (!wasFinished) b.finishedMs = now;
        } else if (b.page > 0) {
          b.status = "reading";
          if (wasFinished) b.finishedMs = null;
        }
        emit("reader", id);
        var pace = pacePagesPerMinute();
        return { ok: true, book: bookView(b),
          pagesLeft: b.totalPages ?
            Math.max(0, b.totalPages - b.page) : null,
          minutesLeft: (pace && b.totalPages) ?
            Math.ceil(Math.max(0, b.totalPages - b.page) /
              pace) : null,
          justFinished: !wasFinished &&
            b.status === "finished" };
      },
      // Explicit session accounting (host timer or
      // closeBook). Minutes/pages feed pace + goal.
      endSession: function (nowMs) {
        if (!session) return null;
        var now = Math.round(num(nowMs) || 0);
        var b = books[session.bookId];
        var minutes = clamp(Math.round(
          (now - session.startedMs) / 60000), 0, 1440);
        var pages = b ? Math.max(0, b.page -
          session.startPage) : 0;
        if (minutes > 0) {
          var key = dayKey(now, offsetMin);
          readingDays[key] = (readingDays[key] || 0) + minutes;
          totalMinutes += minutes;
          totalPagesRead += pages;
        }
        var out = { bookId: session.bookId,
          minutes: minutes, pages: pages };
        session = openBookId ?
          { bookId: openBookId, startedMs: now,
            startPage: b ? b.page : 0 } : null;
        return out;
      },
      // reportReading: reports the reading.
      reportReading: function (minutes, pages, nowMs) {
        if (num(minutes) === null || minutes < 0 ||
            minutes > 1440)
          return { ok: false, error: "bad-minutes" };
        var now = Math.round(num(nowMs) || 0);
        var mins = Math.round(minutes);
        var key = dayKey(now, offsetMin);
        readingDays[key] = (readingDays[key] || 0) + mins;
        totalMinutes += mins;
        totalPagesRead += clamp(Math.round(num(pages) || 0),
          0, MAX_PAGES);
        emit("reader", null);
        return { ok: true, todayMinutes: readingDays[key],
          goalMinutes: settings.dailyGoalMinutes,
          goalMet: readingDays[key] >=
            settings.dailyGoalMinutes };
      },
      // readingStats: returns the reading stats.
      readingStats: function (nowMs) {
        var now = Math.round(num(nowMs) || 0);
        var today = readingDays[dayKey(now, offsetMin)] || 0;
        var streak = 0;
        var cursor = now;
        if (today < settings.dailyGoalMinutes)
          cursor -= DAY; // unmet today keeps yesterday's run
        while ((readingDays[dayKey(cursor, offsetMin)] || 0) >=
            settings.dailyGoalMinutes) {
          streak++; cursor -= DAY;
          if (streak > 3650) break;
        }
        var counts = { unread: 0, reading: 0, finished: 0,
          want: 0 };
        order.forEach(function (id) {
          counts[books[id].status]++; });
        var pace = pacePagesPerMinute();
        return { books: order.length, counts: counts,
          todayMinutes: today,
          goalMinutes: settings.dailyGoalMinutes,
          goalPct: clamp(Math.round(today /
            settings.dailyGoalMinutes * 100), 0, 999),
          streakDays: streak, totalMinutes: totalMinutes,
          totalPagesRead: totalPagesRead,
          pagesPerMinute: pace ?
            Math.round(pace * 100) / 100 : null,
          highlights: highlights.length,
          bookmarks: bookmarks.length };
      },

      // ---- bookmarks / highlights ----
      addBookmark: function (bookId, page, note, nowMs) {
        var b = books[bookId];
        if (!b) return { ok: false, error: "unknown-id" };
        if (num(page) === null || page < 0 ||
            (b.totalPages && page > b.totalPages))
          return { ok: false, error: "bad-page" };
        var mine = bookmarks.filter(function (m) {
          return m.bookId === bookId; });
        if (mine.length >= MAX_BOOKMARKS_PER_BOOK)
          return { ok: false, error: "bookmarks-full" };
        var mark = { id: "bm" + (++seq), bookId: bookId,
          page: Math.round(page),
          note: cleanBody(note, MAX_NOTE) || "",
          atMs: Math.round(num(nowMs) || 0) };
        bookmarks.push(mark); emit("marks", bookId);
        return { ok: true, bookmark: mark };
      },
      // bookmarks: returns the bookmarks.
      bookmarks: function (bookId) {
        return bookmarks.filter(function (m) {
          return !bookId || m.bookId === bookId;
        }).sort(function (a, b) {
          return a.page - b.page || a.atMs - b.atMs;
        }).map(function (m) {
          return { id: m.id, bookId: m.bookId,
            page: m.page, note: m.note, atMs: m.atMs }; });
      },
      // removeBookmark: removes the bookmark.
      removeBookmark: function (id) {
        for (var i = 0; i < bookmarks.length; i++)
          if (bookmarks[i].id === id) {
            bookmarks.splice(i, 1); emit("marks", null);
            return { ok: true, removed: id };
          }
        return { ok: false, error: "unknown-id" };
      },
      // addHighlight: adds the highlight.
      addHighlight: function (bookId, raw, nowMs) {
        raw = raw || {};
        var b = books[bookId];
        if (!b) return { ok: false, error: "unknown-id" };
        var quote = cleanBody(raw.quote, MAX_QUOTE);
        if (!quote) return { ok: false, error: "bad-quote" };
        if (num(raw.page) === null || raw.page < 0 ||
            (b.totalPages && raw.page > b.totalPages))
          return { ok: false, error: "bad-page" };
        if (highlights.length >= MAX_HIGHLIGHTS)
          return { ok: false, error: "highlights-full" };
        var h = { id: "hl" + (++seq), bookId: bookId,
          page: Math.round(raw.page), quote: quote,
          colour: inList(HIGHLIGHT_COLOURS, raw.colour) ?
            raw.colour : "yellow",
          note: cleanBody(raw.note, MAX_NOTE) || "",
          atMs: Math.round(num(nowMs) || 0) };
        highlights.push(h); emit("marks", bookId);
        return { ok: true, highlight: h };
      },
      // highlights: returns the highlights.
      highlights: function (bookId) {
        return highlights.filter(function (h) {
          return !bookId || h.bookId === bookId;
        }).sort(function (a, b) {
          return a.page - b.page || a.atMs - b.atMs;
        }).map(function (h) {
          return { id: h.id, bookId: h.bookId,
            page: h.page, quote: h.quote,
            colour: h.colour, note: h.note,
            atMs: h.atMs }; });
      },
      // searchHighlights: searches the highlights.
      searchHighlights: function (query) {
        var q = clean(query, MAX_TITLE);
        if (!q) return [];
        var needle = q.toLowerCase();
        return model.highlights(null).filter(function (h) {
          return h.quote.toLowerCase().indexOf(needle) >= 0 ||
            h.note.toLowerCase().indexOf(needle) >= 0;
        }).map(function (h) {
          h.bookTitle = books[h.bookId] ?
            books[h.bookId].title : "";
          return h;
        });
      },
      // removeHighlight: removes the highlight.
      removeHighlight: function (id) {
        for (var i = 0; i < highlights.length; i++)
          if (highlights[i].id === id) {
            highlights.splice(i, 1); emit("marks", null);
            return { ok: true, removed: id };
          }
        return { ok: false, error: "unknown-id" };
      },
      // view: builds the read-only view of the current state.
      // UI: ebook library surface descriptor/view.
      view: function (nowMs) {
        return { openBookId: openBookId,
          openBook: openBookId ? bookView(books[openBookId]) :
            null,
          settings: model.settings(),
          continueReading: model.continueReading(5),
          stats: model.readingStats(nowMs) };
      },

      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { seq: seq, tzOffsetMinutes: offsetMin,
          settings: model.settings(),
          books: order.map(function (id) {
            var b = books[id];
            return { id: b.id, title: b.title,
              author: b.author, series: b.series,
              seriesIndex: b.seriesIndex, format: b.format,
              isbn: b.isbn, language: b.language,
              year: b.year, tags: b.tags, rating: b.rating,
              favourite: b.favourite,
              totalPages: b.totalPages, page: b.page,
              status: b.status, addedMs: b.addedMs,
              lastReadMs: b.lastReadMs,
              finishedMs: b.finishedMs,
              downloadState: b.downloadState ===
                "downloading" ? "failed" : b.downloadState,
              downloadPct: b.downloadState === "local" ?
                100 : 0,
              sizeBytes: b.sizeBytes,
              externalId: b.externalId,
              collectionIds: b.collectionIds }; }),
          collections: collectionOrder.map(function (id) {
            return { id: id, name: collections[id].name }; }),
          bookmarks: model.bookmarks(null),
          highlights: model.highlights(null),
          readingDays: readingDays,
          totalPagesRead: totalPagesRead,
          totalMinutes: totalMinutes };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [], i;
        books = {}; order = []; collections = {};
        collectionOrder = []; bookmarks = []; highlights = [];
        openBookId = null; session = null;
        readingDays = {}; totalPagesRead = 0;
        totalMinutes = 0;
        seq = Math.round(num(snap.seq) || 0);
        if (num(snap.tzOffsetMinutes) !== null)
          offsetMin = clamp(Math.round(snap.tzOffsetMinutes),
            -720, 840);
        if (snap.settings) model.updateSettings(snap.settings);
        var cl = snap.collections instanceof Array ?
          snap.collections : [];
        for (i = 0; i < cl.length; i++) {
          var cr = model.createCollection(cl[i] && cl[i].id,
            cl[i] && cl[i].name);
          if (!cr.ok)
            errors.push(cr.error + ":collection:" + i);
        }
        var bl = snap.books instanceof Array ? snap.books : [];
        for (i = 0; i < bl.length; i++) {
          var br = model.addBook(bl[i]);
          if (!br.ok) {
            errors.push(br.error + ":book:" + i); continue;
          }
          var ids = bl[i].collectionIds instanceof Array ?
            bl[i].collectionIds : [];
          ids.forEach(function (cid) {
            if (collections[cid])
              books[br.book.id].collectionIds.push(cid);
          });
        }
        var ml = snap.bookmarks instanceof Array ?
          snap.bookmarks : [];
        for (i = 0; i < ml.length; i++) {
          var m = ml[i] || {};
          if (!books[m.bookId] || num(m.page) === null) {
            errors.push("bad-bookmark:" + i); continue;
          }
          bookmarks.push({ id: clean(m.id, MAX_ID) ||
              "bm" + (++seq),
            bookId: m.bookId,
            page: clamp(Math.round(m.page), 0, MAX_PAGES),
            note: cleanBody(m.note, MAX_NOTE) || "",
            atMs: Math.round(num(m.atMs) || 0) });
        }
        var hl = snap.highlights instanceof Array ?
          snap.highlights : [];
        for (i = 0; i < hl.length &&
            highlights.length < MAX_HIGHLIGHTS; i++) {
          var h = hl[i] || {};
          var quote = cleanBody(h.quote, MAX_QUOTE);
          if (!books[h.bookId] || !quote) {
            errors.push("bad-highlight:" + i); continue;
          }
          highlights.push({ id: clean(h.id, MAX_ID) ||
              "hl" + (++seq),
            bookId: h.bookId,
            page: clamp(Math.round(num(h.page) || 0), 0,
              MAX_PAGES),
            quote: quote,
            colour: inList(HIGHLIGHT_COLOURS, h.colour) ?
              h.colour : "yellow",
            note: cleanBody(h.note, MAX_NOTE) || "",
            atMs: Math.round(num(h.atMs) || 0) });
        }
        if (snap.readingDays &&
            typeof snap.readingDays === "object") {
          for (var key in snap.readingDays) {
            if (/^\d{4}-\d{2}-\d{2}$/.test(key) &&
                num(snap.readingDays[key]) !== null)
              readingDays[key] = clamp(Math.round(
                snap.readingDays[key]), 0, 1440);
          }
        }
        totalPagesRead = clamp(Math.round(
          num(snap.totalPagesRead) || 0), 0, 100000000);
        totalMinutes = clamp(Math.round(
          num(snap.totalMinutes) || 0), 0, 100000000);
        emit("restore", null);
        return { ok: errors.length === 0, errors: errors };
      },
      // subscribe: subscribes a listener to state changes.
      subscribe: function (fn) {
        listeners.push(fn);
        return function () {
          var at = listeners.indexOf(fn);
          if (at >= 0) listeners.splice(at, 1);
        };
      }
    };
    return model;
  }

  return { createEbookLibrary: createEbookLibrary,
    cleanIsbn: cleanIsbn, FORMATS: FORMATS.slice(0),
    STATUSES: STATUSES.slice(0), THEMES: THEMES.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = EbookLibraryModel;
if (typeof globalThis !== "undefined")
  globalThis.EbookLibraryModel = EbookLibraryModel;
