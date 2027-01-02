// Mail inbox/compose model (rustos UI R26): pure JS,
// ES5. Folders, threads, search, drafts, reply/forward
// prefill and a send-state queue. No service claim:
// nothing is fetched, sent or synced here; the host
// hands messages in (receive) and applies
// {type:"mail-send"} intents, reporting the outcome.
// Queued/sending mail restores as failed/retryable,
// never auto-sends. Caller time, validation never
// throws, caps explicit.
var MailModel = (function () {
  var MAX_MESSAGES = 2000, MAX_FOLDERS = 32;
  var MAX_RECIPIENTS = 50, MAX_ATTACHMENTS = 10;
  var MAX_ATTACH_BYTES = 26214400; // 25 MiB metadata cap
  var MAX_ID = 64, MAX_SUBJECT = 300, MAX_BODY = 100000;
  var MAX_NAME = 120, MAX_LABELS = 16, MAX_ATTEMPTS = 3;
  var SYSTEM = ["inbox", "sent", "drafts", "archive",
    "spam", "trash"];
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(s, cap) {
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
  // validEmail: reports whether it is valid the email.
  function validEmail(s) {
    return typeof s === "string" && s.length <= 254 &&
      EMAIL.test(s);
  }
  // "Name <a@b.c>" or bare address -> {name,email} | null.
  function parseAddress(raw) {
    if (raw && typeof raw === "object") {
      var e = clean(raw.email, 254);
      if (!e || !validEmail(e.toLowerCase())) return null;
      return { name: clean(raw.name, MAX_NAME),
        email: e.toLowerCase() };
    }
    var s = clean(raw, 400);
    if (!s) return null;
    var m = /^(.*)<([^<>]+)>$/.exec(s);
    if (m) {
      var addr = m[2].replace(/^\s+|\s+$/g, "")
        .toLowerCase();
      if (!validEmail(addr)) return null;
      return { name: clean(m[1].replace(/^"|"$/g, ""),
        MAX_NAME), email: addr };
    }
    s = s.toLowerCase();
    return validEmail(s) ? { name: null, email: s } : null;
  }
  // formatAddress: formats the address.
  function formatAddress(a) {
    return a.name ? a.name + " <" + a.email + ">" :
      a.email;
  }
  // Thread key: subject minus Re:/Fwd: chains, folded.
  function threadKey(subject) {
    var s = (subject || "").toLowerCase();
    var prev;
    do {
      prev = s;
      s = s.replace(/^\s*(re|fwd?|aw|sv)(\[\d+\])?\s*:\s*/,
        "");
    } while (s !== prev);
    s = s.replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
    return s || "(no subject)";
  }
  // cleanList: returns a cleaned, capped text list.
  function cleanList(raw, cap, itemCap) {
    var out = [], seen = {};
    if (!(raw instanceof Array)) return out;
    for (var i = 0; i < raw.length && out.length < cap;
        i++) {
      var t = clean(raw[i], itemCap);
      if (t && !seen[t.toLowerCase()]) {
        seen[t.toLowerCase()] = 1; out.push(t);
      }
    }
    return out;
  }

  // createMail: creates the mail model with validated state and intents.
  function createMail(opts) {
    opts = opts || {};
    var me = parseAddress(opts.me) ||
      { name: null, email: "me@example.invalid" };
    var folders = {}, folderOrder = [];
    var messages = {}, messageOrder = [];
    var selected = {};      // id -> true (batch ops)
    var seq = 0;
    var listeners = [];
    SYSTEM.forEach(function (id) {
      folders[id] = { id: id, title: id.charAt(0)
        .toUpperCase() + id.slice(1), system: true };
      folderOrder.push(id);
    });

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++)
        listeners[i]({ kind: kind, id: id || null });
    }
    // parseList: parses the list.
    function parseList(raw) {
      var out = [], seen = {}, bad = [];
      var list = raw instanceof Array ? raw :
        (raw === undefined || raw === null ? [] : [raw]);
      for (var i = 0; i < list.length; i++) {
        var a = parseAddress(list[i]);
        if (!a) { bad.push(String(list[i]).slice(0, 80));
          continue; }
        if (seen[a.email]) continue;
        seen[a.email] = 1;
        if (out.length < MAX_RECIPIENTS) out.push(a);
        else bad.push("too-many-recipients");
      }
      return { list: out, bad: bad };
    }
    // cleanAttachments: returns the clean attachments.
    function cleanAttachments(raw) {
      var out = [], dropped = 0, total = 0;
      var list = raw instanceof Array ? raw : [];
      for (var i = 0; i < list.length; i++) {
        var a = list[i] || {};
        var name = clean(a.name, MAX_NAME);
        var size = num(a.sizeBytes);
        if (!name || size === null || size < 0 ||
            out.length >= MAX_ATTACHMENTS ||
            total + size > MAX_ATTACH_BYTES) {
          dropped++; continue;
        }
        total += Math.round(size);
        out.push({ name: name,
          sizeBytes: Math.round(size),
          mime: clean(a.mime, 80) ||
            "application/octet-stream" });
      }
      return { list: out, dropped: dropped,
        totalBytes: total };
    }
    // view: builds the read-only view of the current state.
    // UI: mail surface descriptor/view.
    function view(m, full) {
      var v = { id: m.id, folderId: m.folderId,
        from: m.from, to: m.to.slice(0),
        cc: m.cc.slice(0),
        subject: m.subject,
        preview: (m.body || "").replace(/\s+/g, " ")
          .slice(0, 120),
        atMs: m.atMs, read: m.read, starred: m.starred,
        labels: m.labels.slice(0),
        attachments: m.attachments.slice(0),
        attachmentBytes: m.attachmentBytes,
        threadKey: m.threadKey, state: m.state,
        attempts: m.attempts, inReplyTo: m.inReplyTo,
        selected: !!selected[m.id] };
      if (full) {
        v.body = m.body; v.bcc = m.bcc.slice(0);
      }
      return v;
    }
    // sorted: returns the sorted.
    function sorted(list) {
      return list.sort(function (a, b) {
        return b.atMs - a.atMs ||
          (a.id < b.id ? -1 : 1); });
    }
    // inFolder: returns the in folder.
    function inFolder(folderId) {
      return sorted(messageOrder.filter(function (id) {
        return messages[id].folderId === folderId;
      }).map(function (id) { return messages[id]; }));
    }
    // store: returns the store.
    function store(m) {
      messages[m.id] = m; messageOrder.push(m.id);
    }
    // newId: returns the new id.
    function newId(prefix, rawId) {
      var id = clean(rawId, MAX_ID) || prefix + (++seq);
      return messages[id] ? null : id;
    }
    // sendIntent: sends the intent.
    function sendIntent(m) {
      return { type: "mail-send", messageId: m.id,
        from: me, to: m.to.slice(0), cc: m.cc.slice(0),
        bcc: m.bcc.slice(0), subject: m.subject,
        body: m.body, attachments: m.attachments.slice(0),
        inReplyTo: m.inReplyTo, attempt: m.attempts };
    }

    var model = {
      // me: returns the me.
      me: function () { return me; },
      // ---- folders ----
      folders: function () {
        return folderOrder.map(function (id) {
          var list = inFolder(id);
          return { id: id, title: folders[id].title,
            system: !!folders[id].system,
            count: list.length,
            unread: list.filter(function (m) {
              return !m.read; }).length }; });
      },
      // addFolder: adds the folder.
      addFolder: function (id, title) {
        var fid = clean(id, MAX_ID);
        var t = clean(title, MAX_NAME);
        if (!fid) return { ok: false, error: "bad-id" };
        if (!t) return { ok: false, error: "bad-title" };
        if (folders[fid])
          return { ok: false, error: "duplicate-id" };
        if (folderOrder.length >=
            SYSTEM.length + MAX_FOLDERS)
          return { ok: false, error: "folders-full" };
        folders[fid] = { id: fid, title: t,
          system: false };
        folderOrder.push(fid); emit("folder", fid);
        return { ok: true, folder: { id: fid, title: t,
          system: false, count: 0, unread: 0 } };
      },
      // deleteFolder: deletes the folder.
      deleteFolder: function (id) {
        if (!folders[id])
          return { ok: false, error: "unknown-id" };
        if (folders[id].system)
          return { ok: false, error: "system-folder" };
        var moved = 0;
        messageOrder.forEach(function (mid) {
          if (messages[mid].folderId === id) {
            messages[mid].folderId = "inbox"; moved++;
          }
        });
        delete folders[id];
        folderOrder.splice(folderOrder.indexOf(id), 1);
        emit("folder", id);
        return { ok: true, moved: moved };
      },
      // badgeCount: counts the badge.
      badgeCount: function () {
        return inFolder("inbox").filter(function (m) {
          return !m.read; }).length;
      },
      // ---- receive (host seam) ----
      receive: function (raw, nowMs) {
        raw = raw || {};
        var from = parseAddress(raw.from);
        if (!from) return { ok: false, error: "bad-from" };
        var folderId = raw.folderId || "inbox";
        if (!folders[folderId] || folderId === "drafts" ||
            folderId === "sent")
          return { ok: false, error: "bad-folder" };
        if (messageOrder.length >= MAX_MESSAGES)
          return { ok: false, error: "mailbox-full" };
        var id = newId("msg", raw.id);
        if (!id) return { ok: false, error: "duplicate-id" };
        var to = parseList(raw.to);
        var cc = parseList(raw.cc);
        var att = cleanAttachments(raw.attachments);
        var subject = clean(raw.subject, MAX_SUBJECT) || "";
        var m = { id: id, folderId: folderId, from: from,
          to: to.list.length ? to.list : [me],
          cc: cc.list, bcc: [],
          subject: subject,
          body: clean(raw.body, MAX_BODY) || "",
          atMs: Math.round(num(raw.atMs) ||
            num(nowMs) || 0),
          read: !!raw.read, starred: !!raw.starred,
          labels: cleanList(raw.labels, MAX_LABELS, 32),
          attachments: att.list,
          attachmentBytes: att.totalBytes,
          threadKey: threadKey(subject),
          state: "received", attempts: 0,
          inReplyTo: clean(raw.inReplyTo, MAX_ID) };
        store(m); emit("message", id);
        return { ok: true, message: view(m),
          droppedAttachments: att.dropped };
      },
      // message: returns the message.
      message: function (id) {
        return messages[id] ? view(messages[id], true) :
          null;
      },
      // list: builds a descriptor list node.
      list: function (folderId, limit) {
        if (!folders[folderId])
          return { ok: false, error: "unknown-folder" };
        var n = clamp(Math.round(num(limit) || 100), 1,
          500);
        return { ok: true, messages: inFolder(folderId)
          .slice(0, n).map(function (m) {
            return view(m); }) };
      },
      // Threads in a folder, newest activity first.
      threads: function (folderId) {
        if (!folders[folderId])
          return { ok: false, error: "unknown-folder" };
        var byKey = {}, order = [];
        inFolder(folderId).forEach(function (m) {
          var t = byKey[m.threadKey];
          if (!t) {
            t = byKey[m.threadKey] = {
              threadKey: m.threadKey,
              subject: m.subject, count: 0, unread: 0,
              starred: false, latestMs: m.atMs,
              latestId: m.id, participants: {} };
            order.push(t);
          }
          t.count++;
          if (!m.read) t.unread++;
          if (m.starred) t.starred = true;
          t.participants[m.from.email] = m.from;
        });
        order.forEach(function (t) {
          var ps = [];
          for (var k in t.participants)
            ps.push(t.participants[k]);
          t.participants = ps;
        });
        return { ok: true, threads: order };
      },
      // thread: returns the thread.
      thread: function (key) {
        var list = sorted(messageOrder.filter(
          function (id) {
            return messages[id].threadKey === key &&
              messages[id].folderId !== "trash";
          }).map(function (id) { return messages[id]; }))
          .reverse(); // oldest first for reading
        return list.map(function (m) { return view(m); });
      },
      // search: searches entries by query text.
      search: function (query, limit) {
        var q = clean(query, MAX_SUBJECT);
        var n = clamp(Math.round(num(limit) || 50), 1,
          200);
        if (!q) return [];
        q = q.toLowerCase();
        var scored = [];
        messageOrder.forEach(function (id) {
          var m = messages[id], score = -1;
          if (m.subject.toLowerCase().indexOf(q) >= 0)
            score = 3;
          else if ((m.from.name || "").toLowerCase()
                .indexOf(q) >= 0 ||
              m.from.email.indexOf(q) >= 0) score = 2;
          else if (m.body.toLowerCase().indexOf(q) >= 0 ||
              m.labels.join(" ").toLowerCase()
                .indexOf(q) >= 0) score = 1;
          if (score >= 0)
            scored.push({ m: m, score: score });
        });
        scored.sort(function (a, b) {
          return b.score - a.score ||
            b.m.atMs - a.m.atMs; });
        return scored.slice(0, n).map(function (s) {
          return view(s.m); });
      },
      // ---- message actions ----
      setRead: function (id, read) {
        var m = messages[id];
        if (!m) return { ok: false, error: "unknown-id" };
        m.read = read !== false; emit("message", id);
        return { ok: true, message: view(m),
          badge: model.badgeCount() };
      },
      // setStarred: sets the starred.
      setStarred: function (id, starred) {
        var m = messages[id];
        if (!m) return { ok: false, error: "unknown-id" };
        m.starred = starred !== false;
        emit("message", id);
        return { ok: true, message: view(m) };
      },
      // setLabels: sets the labels.
      setLabels: function (id, labels) {
        var m = messages[id];
        if (!m) return { ok: false, error: "unknown-id" };
        m.labels = cleanList(labels, MAX_LABELS, 32);
        emit("message", id);
        return { ok: true, message: view(m) };
      },
      // move: moves.
      move: function (id, folderId) {
        var m = messages[id];
        if (!m) return { ok: false, error: "unknown-id" };
        if (!folders[folderId])
          return { ok: false, error: "unknown-folder" };
        if (m.state === "draft" && folderId !== "drafts" &&
            folderId !== "trash")
          return { ok: false, error: "is-draft" };
        m.folderId = folderId; emit("message", id);
        return { ok: true, message: view(m),
          badge: model.badgeCount() };
      },
      // archive: archives.
      archive: function (id) { return model.move(id,
        "archive"); },
      // trash: returns the trash.
      trash: function (id) { return model.move(id,
        "trash"); },
      // markSpam: returns the mark spam.
      markSpam: function (id) { return model.move(id,
        "spam"); },
      // Permanent delete only from trash.
      deleteForever: function (id) {
        var m = messages[id];
        if (!m) return { ok: false, error: "unknown-id" };
        if (m.folderId !== "trash")
          return { ok: false, error: "not-in-trash" };
        delete messages[id];
        messageOrder.splice(messageOrder.indexOf(id), 1);
        delete selected[id];
        emit("message", id);
        return { ok: true };
      },
      // emptyTrash: returns the empty trash.
      emptyTrash: function () {
        var ids = inFolder("trash").map(function (m) {
          return m.id; });
        ids.forEach(function (id) {
          model.deleteForever(id); });
        return { ok: true, removed: ids.length,
          intent: { type: "mail-empty-trash",
            messageIds: ids } };
      },
      // select: selects an entry by id.
      select: function (id, on) {
        if (!messages[id])
          return { ok: false, error: "unknown-id" };
        if (on === false) delete selected[id];
        else selected[id] = true;
        return { ok: true,
          selected: model.selectedIds() };
      },
      // selectedIds: returns the selected ids.
      selectedIds: function () {
        return messageOrder.filter(function (id) {
          return !!selected[id]; });
      },
      // clearSelection: clears the selection.
      clearSelection: function () {
        selected = {};
        return { ok: true, selected: [] };
      },
      // batch: returns the batch.
      batch: function (action, folderId) {
        var ids = model.selectedIds(), done = 0, i, r;
        for (i = 0; i < ids.length; i++) {
          if (action === "read")
            r = model.setRead(ids[i], true);
          else if (action === "unread")
            r = model.setRead(ids[i], false);
          else if (action === "star")
            r = model.setStarred(ids[i], true);
          else if (action === "move" ||
              action === "archive" || action === "trash" ||
              action === "spam")
            r = model.move(ids[i], action === "move" ?
              folderId : action);
          else return { ok: false, error: "bad-action" };
          if (r.ok) done++;
        }
        if (action === "trash" || action === "archive" ||
            action === "move" || action === "spam")
          selected = {};
        return { ok: true, done: done,
          badge: model.badgeCount() };
      },
      // ---- compose ----
      compose: function (raw, nowMs) {
        raw = raw || {};
        if (messageOrder.length >= MAX_MESSAGES)
          return { ok: false, error: "mailbox-full" };
        var id = newId("draft", raw.id);
        if (!id) return { ok: false, error: "duplicate-id" };
        var to = parseList(raw.to);
        var cc = parseList(raw.cc);
        var bcc = parseList(raw.bcc);
        var att = cleanAttachments(raw.attachments);
        var subject = clean(raw.subject, MAX_SUBJECT) || "";
        var m = { id: id, folderId: "drafts", from: me,
          to: to.list, cc: cc.list, bcc: bcc.list,
          subject: subject,
          body: clean(raw.body, MAX_BODY) || "",
          atMs: Math.round(num(nowMs) || 0),
          read: true, starred: false,
          labels: cleanList(raw.labels, MAX_LABELS, 32),
          attachments: att.list,
          attachmentBytes: att.totalBytes,
          threadKey: threadKey(subject),
          state: "draft", attempts: 0,
          inReplyTo: clean(raw.inReplyTo, MAX_ID) };
        store(m); emit("draft", id);
        return { ok: true, draft: view(m, true),
          badRecipients: to.bad.concat(cc.bad, bcc.bad),
          droppedAttachments: att.dropped };
      },
      // updateDraft: updates the draft.
      updateDraft: function (id, patch, nowMs) {
        var m = messages[id];
        if (!m) return { ok: false, error: "unknown-id" };
        if (m.state !== "draft")
          return { ok: false, error: "not-a-draft" };
        patch = patch || {};
        var bad = [];
        ["to", "cc", "bcc"].forEach(function (field) {
          if (patch[field] !== undefined) {
            var parsed = parseList(patch[field]);
            m[field] = parsed.list;
            bad = bad.concat(parsed.bad);
          }
        });
        if (patch.subject !== undefined) {
          m.subject = clean(patch.subject, MAX_SUBJECT) ||
            "";
          m.threadKey = threadKey(m.subject);
        }
        if (patch.body !== undefined)
          m.body = clean(patch.body, MAX_BODY) || "";
        if (patch.attachments !== undefined) {
          var att = cleanAttachments(patch.attachments);
          m.attachments = att.list;
          m.attachmentBytes = att.totalBytes;
        }
        m.atMs = Math.round(num(nowMs) || m.atMs);
        emit("draft", id);
        return { ok: true, draft: view(m, true),
          badRecipients: bad };
      },
      // discardDraft: returns the discard draft.
      discardDraft: function (id) {
        var m = messages[id];
        if (!m) return { ok: false, error: "unknown-id" };
        if (m.state !== "draft")
          return { ok: false, error: "not-a-draft" };
        delete messages[id];
        messageOrder.splice(messageOrder.indexOf(id), 1);
        delete selected[id];
        emit("draft", id);
        return { ok: true };
      },
      // quote: returns the quote.
      quote: function (m) {
        // lines: returns the lines.
        var lines = (m.body || "").split("\n")
          .slice(0, 200).map(function (line) {
            return "> " + line; });
        return "On " + new Date(m.atMs).toISOString() +
          ", " + formatAddress(m.from) + " wrote:\n" +
          lines.join("\n");
      },
      // reply: returns the reply.
      reply: function (id, all, nowMs) {
        var m = messages[id];
        if (!m) return { ok: false, error: "unknown-id" };
        var to = [m.from];
        var cc = [];
        if (all) {
          var seen = {};
          seen[me.email] = 1; seen[m.from.email] = 1;
          m.to.concat(m.cc).forEach(function (a) {
            if (!seen[a.email]) {
              seen[a.email] = 1; cc.push(a);
            }
          });
        }
        var subject = /^re\s*:/i.test(m.subject) ?
          m.subject : "Re: " + (m.subject || "(no subject)");
        return model.compose({ to: to, cc: cc,
          subject: subject,
          body: "\n\n" + model.quote(m),
          inReplyTo: m.id }, nowMs);
      },
      // forward: returns the forward.
      forward: function (id, nowMs) {
        var m = messages[id];
        if (!m) return { ok: false, error: "unknown-id" };
        var subject = /^fwd?\s*:/i.test(m.subject) ?
          m.subject :
          "Fwd: " + (m.subject || "(no subject)");
        var body = "\n\n---------- Forwarded message " +
          "----------\nFrom: " + formatAddress(m.from) +
          "\nSubject: " + m.subject + "\n\n" + m.body;
        return model.compose({ to: [], subject: subject,
          body: body.slice(0, MAX_BODY),
          attachments: m.attachments }, nowMs);
      },
      // ---- send queue (host seam) ----
      send: function (id, nowMs) {
        var m = messages[id];
        if (!m) return { ok: false, error: "unknown-id" };
        if (m.state !== "draft" && m.state !== "failed")
          return { ok: false, error: "not-sendable" };
        if (!m.to.length && !m.cc.length && !m.bcc.length)
          return { ok: false, error: "no-recipients" };
        if (m.attempts >= MAX_ATTEMPTS)
          return { ok: false, error: "attempts-exhausted" };
        m.attempts++;
        m.state = "queued";
        m.atMs = Math.round(num(nowMs) || m.atMs);
        emit("draft", id);
        return { ok: true, message: view(m, true),
          intent: sendIntent(m) };
      },
      // reportSend: reports the send.
      reportSend: function (id, outcome, nowMs) {
        var m = messages[id];
        if (!m) return { ok: false, error: "unknown-id" };
        if (m.state !== "queued" && m.state !== "sending")
          return { ok: false, error: "not-queued" };
        if (outcome === "sending") {
          m.state = "sending";
        } else if (outcome === "sent") {
          m.state = "sent"; m.folderId = "sent";
          m.atMs = Math.round(num(nowMs) || m.atMs);
        } else if (outcome === "failed") {
          m.state = "failed"; m.folderId = "drafts";
        } else return { ok: false, error: "bad-outcome" };
        emit("draft", id);
        return { ok: true, message: view(m, true),
          retryable: m.state === "failed" &&
            m.attempts < MAX_ATTEMPTS };
      },
      // outbox: returns the outbox.
      outbox: function () {
        return messageOrder.filter(function (id) {
          var s = messages[id].state;
          return s === "queued" || s === "sending" ||
            s === "failed";
        }).map(function (id) {
          return view(messages[id]); });
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { seq: seq, me: me,
          folders: folderOrder.filter(function (id) {
            return !folders[id].system;
          }).map(function (id) {
            return { id: id, title: folders[id].title }; }),
          messages: messageOrder.map(function (id) {
            var m = messages[id];
            return { id: m.id, folderId: m.folderId,
              from: m.from, to: m.to, cc: m.cc,
              bcc: m.bcc, subject: m.subject,
              body: m.body, atMs: m.atMs, read: m.read,
              starred: m.starred, labels: m.labels,
              attachments: m.attachments,
              state: m.state, attempts: m.attempts,
              inReplyTo: m.inReplyTo }; }) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [], i;
        messages = {}; messageOrder = []; selected = {};
        folderOrder = SYSTEM.slice(0);
        folders = {};
        SYSTEM.forEach(function (id) {
          folders[id] = { id: id,
            title: id.charAt(0).toUpperCase() +
              id.slice(1), system: true };
        });
        seq = Math.round(num(snap.seq) || 0);
        var parsedMe = parseAddress(snap.me);
        if (parsedMe) me = parsedMe;
        var fl = snap.folders || [];
        for (i = 0; i < fl.length; i++) {
          var fr = model.addFolder(fl[i] && fl[i].id,
            fl[i] && fl[i].title);
          if (!fr.ok)
            errors.push(fr.error + ":folder:" + i);
        }
        var ml = snap.messages || [];
        for (i = 0; i < ml.length; i++) {
          var raw = ml[i] || {};
          var r;
          if (raw.state === "draft" ||
              raw.state === "queued" ||
              raw.state === "sending" ||
              raw.state === "failed" ||
              raw.state === "sent") {
            r = model.compose(raw, raw.atMs);
            if (r.ok) {
              var m = messages[r.draft.id];
              m.attempts = clamp(Math.round(
                num(raw.attempts) || 0), 0, MAX_ATTEMPTS);
              m.starred = !!raw.starred;
              if (raw.state === "sent") {
                m.state = "sent"; m.folderId = "sent";
              } else if (raw.state === "draft") {
                m.state = "draft";
              } else {
                // Never auto-send after a restart.
                m.state = "failed"; m.folderId = "drafts";
              }
            }
          } else {
            r = model.receive(raw, raw.atMs);
            if (r.ok && raw.folderId === "trash")
              messages[r.message.id].folderId = "trash";
          }
          if (!r.ok)
            errors.push(r.error + ":message:" + i);
        }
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

  return { createMail: createMail,
    parseAddress: parseAddress,
    formatAddress: formatAddress,
    threadKey: threadKey, SYSTEM_FOLDERS: SYSTEM.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = MailModel;
if (typeof globalThis !== "undefined")
  globalThis.MailModel = MailModel;
