// Contacts/messages threads model (rustos UI R19):
// pure JS, ES5. Address book + conversation threads,
// drafts, unread/badge counts, send-state tracking.
// NO service claim: nothing is sent, received, synced
// or encrypted here -- the host owns any transport and
// applies {type:"message-send"} intents, reporting
// sent/delivered/failed back; receive() is the host
// handing in a message it already got. Caller time,
// validation never throws, caps explicit. Queued
// messages restore as failed/retryable (never auto-send).
var ContactsMessagesModel = (function () {
  var MAX_CONTACTS = 512, MAX_THREADS = 256;
  var MAX_MSGS = 1000, MAX_HANDLES = 8, MAX_BODY = 4000;
  var MAX_NAME = 80, MAX_ID = 64, MAX_ATTEMPTS = 3;
  var HANDLE_KINDS = ["email", "phone", "handle"];

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x1f\x7f]/g, "").replace(/^\s+|\s+$/g, "");
    return s ? s.slice(0, cap) : null;
  }
  // body: returns the body.
  function body(s) { // keep newlines, strip other controls
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")
      .replace(/^\s+|\s+$/g, "");
    return s ? s.slice(0, MAX_BODY) : null;
  }
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v) {
    return (typeof v === "number" && isFinite(v)) ? v : null;
  }

  // createContactsMessages: creates the contacts messages model with
  // validated state and intents.
  function createContactsMessages() {
    var contacts = {};   // id -> contact
    var contactOrder = [];
    var threads = {};    // id -> thread
    var threadOrder = [];
    var seq = 0;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++)
        listeners[i]({ kind: kind, id: id || null });
    }
    // handleOk: handles the ok.
    // UI: contacts messages element events.
    function handleOk(kind, value) {
      if (kind === "email")
        return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value);
      if (kind === "phone") {
        var digits = value.replace(/[^0-9]/g, "");
        return /^[+0-9][0-9\s\-()]*$/.test(value) &&
          digits.length >= 5 && digits.length <= 15;
      }
      return value.length >= 1;
    }
    // validateHandles: validates the handles.
    function validateHandles(list, selfId) {
      if (!(list instanceof Array)) list = [];
      var out = [], seen = {}, i;
      for (i = 0; i < list.length; i++) {
        var h = list[i] || {};
        var kind = HANDLE_KINDS.indexOf(h.kind) >= 0 ?
          h.kind : "handle";
        var value = clean(h.value, 120);
        if (!value || !handleOk(kind, value))
          return { error: "bad-handle" };
        var key = kind + ":" + value.toLowerCase();
        if (seen[key]) continue;
        seen[key] = 1;
        // A handle belongs to one contact only.
        for (var j = 0; j < contactOrder.length; j++) {
          var other = contacts[contactOrder[j]];
          if (other.id === selfId) continue;
          for (var k = 0; k < other.handles.length; k++)
            if (other.handles[k].kind === kind &&
                other.handles[k].value.toLowerCase() ===
                  value.toLowerCase())
              return { error: "handle-in-use",
                contactId: other.id };
        }
        out.push({ kind: kind, value: value });
        if (out.length > MAX_HANDLES)
          return { error: "too-many-handles" };
      }
      return { handles: out };
    }
    // contactView: returns the contact view.
    function contactView(c) {
      return { id: c.id, name: c.name,
        favourite: c.favourite,
        handles: c.handles.map(function (h) {
          return { kind: h.kind, value: h.value }; }),
        notes: c.notes };
    }
    // threadView: returns the thread view.
    function threadView(t) {
      var last = t.messages.length ?
        t.messages[t.messages.length - 1] : null;
      return { id: t.id, title: t.title ||
          t.contactIds.map(function (id) {
            return contacts[id] ? contacts[id].name : id;
          }).join(", "),
        contactIds: t.contactIds.slice(0),
        pinned: t.pinned, muted: t.muted,
        unread: t.unread, draft: t.draft,
        messageCount: t.messages.length,
        lastAtMs: t.lastAtMs,
        lastBody: last ? last.body.slice(0, 80) : "",
        lastFrom: last ? last.from : null };
    }
    // findMsg: finds the msg.
    function findMsg(t, msgId) {
      for (var i = 0; i < t.messages.length; i++)
        if (t.messages[i].id === msgId) return t.messages[i];
      return null;
    }

    var model = {
      // addContact: adds the contact.
      addContact: function (raw) {
        if (!raw || typeof raw !== "object")
          return { ok: false, error: "not-an-object" };
        if (contactOrder.length >= MAX_CONTACTS)
          return { ok: false, error: "contacts-full" };
        var id = clean(raw.id, MAX_ID);
        var name = clean(raw.name, MAX_NAME);
        if (!id) return { ok: false, error: "bad-id" };
        if (contacts[id])
          return { ok: false, error: "duplicate-id" };
        if (!name) return { ok: false, error: "bad-name" };
        var hv = validateHandles(raw.handles, id);
        if (hv.error) return { ok: false, error: hv.error,
          contactId: hv.contactId || null };
        contacts[id] = { id: id, name: name,
          favourite: !!raw.favourite, handles: hv.handles,
          notes: clean(raw.notes, 500) || "" };
        contactOrder.push(id); emit("contact", id);
        return { ok: true, id: id };
      },
      // updateContact: updates the contact.
      updateContact: function (id, patch) {
        var cur = contacts[id];
        if (!cur) return { ok: false, error: "unknown-id" };
        if (!patch || typeof patch !== "object")
          return { ok: false, error: "not-an-object" };
        var name = patch.name === undefined ? cur.name :
          clean(patch.name, MAX_NAME);
        if (!name) return { ok: false, error: "bad-name" };
        var handles = cur.handles;
        if (patch.handles !== undefined) {
          var hv = validateHandles(patch.handles, id);
          if (hv.error) return { ok: false, error: hv.error,
            contactId: hv.contactId || null };
          handles = hv.handles;
        }
        cur.name = name; cur.handles = handles;
        if (patch.favourite !== undefined)
          cur.favourite = !!patch.favourite;
        if (patch.notes !== undefined)
          cur.notes = clean(patch.notes, 500) || "";
        emit("contact", id);
        return { ok: true, id: id };
      },
      // removeContact: removes the contact.
      removeContact: function (id) {
        if (!contacts[id])
          return { ok: false, error: "unknown-id" };
        delete contacts[id];
        contactOrder.splice(contactOrder.indexOf(id), 1);
        // Threads keep history; participant just leaves.
        for (var i = 0; i < threadOrder.length; i++) {
          var t = threads[threadOrder[i]];
          var at = t.contactIds.indexOf(id);
          if (at >= 0) t.contactIds.splice(at, 1);
        }
        emit("contact", id);
        return { ok: true };
      },
      // mergeContacts: returns the merge contacts.
      mergeContacts: function (keepId, dropId) {
        var keep = contacts[keepId], drop = contacts[dropId];
        if (!keep || !drop || keepId === dropId)
          return { ok: false, error: "unknown-id" };
        var i, k;
        for (i = 0; i < drop.handles.length &&
             keep.handles.length < MAX_HANDLES; i++) {
          var dup = false;
          for (k = 0; k < keep.handles.length; k++)
            if (keep.handles[k].kind === drop.handles[i].kind &&
                keep.handles[k].value.toLowerCase() ===
                  drop.handles[i].value.toLowerCase()) dup = true;
          if (!dup) keep.handles.push(drop.handles[i]);
        }
        keep.favourite = keep.favourite || drop.favourite;
        for (i = 0; i < threadOrder.length; i++) {
          var t = threads[threadOrder[i]];
          var at = t.contactIds.indexOf(dropId);
          if (at >= 0) {
            if (t.contactIds.indexOf(keepId) >= 0)
              t.contactIds.splice(at, 1);
            else t.contactIds[at] = keepId;
          }
          for (k = 0; k < t.messages.length; k++)
            if (t.messages[k].from === dropId)
              t.messages[k].from = keepId;
        }
        delete contacts[dropId];
        contactOrder.splice(contactOrder.indexOf(dropId), 1);
        emit("contact", keepId);
        return { ok: true, id: keepId };
      },
      // contact: returns the contact.
      contact: function (id) {
        return contacts[id] ? contactView(contacts[id]) : null;
      },
      // contacts: returns the contacts.
      contacts: function () {
        return contactOrder.map(function (id) {
          return contactView(contacts[id]); })
          .sort(function (a, b) {
            return (b.favourite - a.favourite) ||
              (a.name.toLowerCase() < b.name.toLowerCase() ?
                -1 : 1); });
      },
      // searchContacts: searches the contacts.
      searchContacts: function (query) {
        var q = clean(query, MAX_NAME);
        if (!q) return model.contacts();
        q = q.toLowerCase();
        var scored = [], i, k;
        for (i = 0; i < contactOrder.length; i++) {
          var c = contacts[contactOrder[i]], score = -1;
          var n = c.name.toLowerCase();
          if (n.indexOf(q) === 0) score = 3;
          else if (n.indexOf(q) >= 0) score = 2;
          else for (k = 0; k < c.handles.length; k++)
            if (c.handles[k].value.toLowerCase()
                .indexOf(q) >= 0) score = 1;
          if (score >= 0) scored.push({ c: c, score: score });
        }
        scored.sort(function (a, b) {
          return b.score - a.score ||
            (a.c.name < b.c.name ? -1 : 1); });
        return scored.slice(0, 50).map(function (s) {
          return contactView(s.c); });
      },
      // createThread: creates the thread model with validated state and
      // intents.
      createThread: function (id, contactIds, title) {
        var tid = clean(id, MAX_ID);
        if (!tid) return { ok: false, error: "bad-id" };
        if (threads[tid])
          return { ok: false, error: "duplicate-id" };
        if (threadOrder.length >= MAX_THREADS)
          return { ok: false, error: "threads-full" };
        if (!(contactIds instanceof Array) || !contactIds.length)
          return { ok: false, error: "no-participants" };
        var seen = {}, parts = [], i;
        for (i = 0; i < contactIds.length; i++) {
          if (!contacts[contactIds[i]])
            return { ok: false, error: "unknown-contact",
              contactId: contactIds[i] };
          if (!seen[contactIds[i]]) {
            seen[contactIds[i]] = 1;
            parts.push(contactIds[i]);
          }
        }
        threads[tid] = { id: tid, contactIds: parts,
          title: clean(title, MAX_NAME) || "",
          pinned: false, muted: false, unread: 0,
          draft: "", messages: [], lastAtMs: 0 };
        threadOrder.push(tid); emit("thread", tid);
        return { ok: true, id: tid };
      },
      // setThreadFlags: sets the thread flags.
      setThreadFlags: function (id, flags) {
        var t = threads[id];
        if (!t) return { ok: false, error: "unknown-id" };
        flags = flags || {};
        if (flags.pinned !== undefined) t.pinned = !!flags.pinned;
        if (flags.muted !== undefined) t.muted = !!flags.muted;
        if (flags.title !== undefined)
          t.title = clean(flags.title, MAX_NAME) || "";
        emit("thread", id);
        return { ok: true, thread: threadView(t) };
      },
      // setDraft: sets the draft.
      setDraft: function (id, text) {
        var t = threads[id];
        if (!t) return { ok: false, error: "unknown-id" };
        t.draft = typeof text === "string" ?
          text.slice(0, MAX_BODY) : "";
        emit("draft", id);
        return { ok: true, draft: t.draft };
      },
      // send: sends.
      send: function (threadId, text, nowMs) {
        var t = threads[threadId];
        if (!t) return { ok: false, error: "unknown-id" };
        var b = body(text === undefined ? t.draft : text);
        if (!b) return { ok: false, error: "empty-body" };
        if (num(nowMs) === null)
          return { ok: false, error: "bad-time" };
        if (t.messages.length >= MAX_MSGS)
          return { ok: false, error: "thread-full" };
        var msg = { id: "m" + (++seq), from: "me", body: b,
          atMs: Math.round(nowMs), state: "queued",
          attempts: 1, read: true };
        t.messages.push(msg); t.lastAtMs = msg.atMs;
        t.draft = ""; emit("message", threadId);
        return { ok: true, message: msg,
          intent: { type: "message-send", threadId: threadId,
            messageId: msg.id,
            to: t.contactIds.slice(0), body: b } };
      },
      // markSent: returns the mark sent.
      markSent: function (threadId, msgId, state) {
        var t = threads[threadId];
        var msg = t && findMsg(t, msgId);
        if (!msg) return { ok: false, error: "unknown-message" };
        if (["sent", "delivered", "read", "failed"]
            .indexOf(state) < 0)
          return { ok: false, error: "bad-state" };
        msg.state = state; emit("message", threadId);
        return { ok: true, state: state };
      },
      // retry: returns the retry.
      retry: function (threadId, msgId) {
        var t = threads[threadId];
        var msg = t && findMsg(t, msgId);
        if (!msg) return { ok: false, error: "unknown-message" };
        if (msg.state !== "failed")
          return { ok: false, error: "not-failed" };
        if (msg.attempts >= MAX_ATTEMPTS)
          return { ok: false, error: "attempts-exhausted" };
        msg.attempts++; msg.state = "queued";
        emit("message", threadId);
        return { ok: true, attempts: msg.attempts,
          intent: { type: "message-send", threadId: threadId,
            messageId: msg.id, to: t.contactIds.slice(0),
            body: msg.body } };
      },
      // receive: returns the receive.
      receive: function (threadId, fromId, text, nowMs) {
        var t = threads[threadId];
        if (!t) return { ok: false, error: "unknown-id" };
        if (t.contactIds.indexOf(fromId) < 0)
          return { ok: false, error: "not-a-participant" };
        var b = body(text);
        if (!b) return { ok: false, error: "empty-body" };
        if (num(nowMs) === null)
          return { ok: false, error: "bad-time" };
        if (t.messages.length >= MAX_MSGS)
          return { ok: false, error: "thread-full" };
        var msg = { id: "m" + (++seq), from: fromId, body: b,
          atMs: Math.round(nowMs), state: "received",
          attempts: 0, read: false };
        t.messages.push(msg); t.lastAtMs = msg.atMs;
        t.unread++; emit("message", threadId);
        return { ok: true, message: msg, unread: t.unread,
          badge: model.badgeCount() };
      },
      // markRead: reads the mark.
      markRead: function (threadId, upToMs) {
        var t = threads[threadId];
        if (!t) return { ok: false, error: "unknown-id" };
        var n = 0, i;
        for (i = 0; i < t.messages.length; i++) {
          var m = t.messages[i];
          if (!m.read && (num(upToMs) === null ||
              m.atMs <= upToMs)) {
            m.read = true; n++;
          }
        }
        t.unread = Math.max(0, t.unread - n);
        emit("thread", threadId);
        return { ok: true, marked: n, unread: t.unread };
      },
      // badgeCount: counts the badge.
      badgeCount: function () { // muted threads excluded
        var n = 0, i;
        for (i = 0; i < threadOrder.length; i++) {
          var t = threads[threadOrder[i]];
          if (!t.muted) n += t.unread;
        }
        return n;
      },
      // threads: returns the threads.
      threads: function () {
        return threadOrder.map(function (id) {
          return threadView(threads[id]); })
          .sort(function (a, b) {
            return (b.pinned - a.pinned) ||
              b.lastAtMs - a.lastAtMs; });
      },
      // messages: returns the messages.
      messages: function (threadId, limit) {
        var t = threads[threadId];
        if (!t) return null;
        var n = Math.min(t.messages.length,
          Math.max(1, Math.round(num(limit) || 100)));
        return t.messages.slice(-n).map(function (m) {
          return { id: m.id, from: m.from, body: m.body,
            atMs: m.atMs, state: m.state,
            attempts: m.attempts, read: m.read }; });
      },
      // searchMessages: searches the messages.
      searchMessages: function (query) {
        var q = clean(query, MAX_NAME);
        if (!q) return [];
        q = q.toLowerCase();
        var out = [], i, k;
        for (i = 0; i < threadOrder.length; i++) {
          var t = threads[threadOrder[i]];
          for (k = 0; k < t.messages.length; k++)
            if (t.messages[k].body.toLowerCase()
                .indexOf(q) >= 0)
              out.push({ threadId: t.id,
                messageId: t.messages[k].id,
                from: t.messages[k].from,
                atMs: t.messages[k].atMs,
                body: t.messages[k].body.slice(0, 120) });
        }
        out.sort(function (a, b) { return b.atMs - a.atMs; });
        return out.slice(0, 50);
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { seq: seq,
          contacts: contactOrder.map(function (id) {
            return contactView(contacts[id]); }),
          threads: threadOrder.map(function (id) {
            var t = threads[id];
            return { id: t.id, contactIds: t.contactIds.slice(0),
              title: t.title, pinned: t.pinned,
              muted: t.muted, draft: t.draft,
              messages: t.messages.map(function (m) {
                return { id: m.id, from: m.from, body: m.body,
                  atMs: m.atMs, state: m.state,
                  attempts: m.attempts, read: m.read }; }) };
          }) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [], i, k;
        contacts = {}; contactOrder = [];
        threads = {}; threadOrder = [];
        seq = Math.round(num(snap.seq) || 0);
        var cl = snap.contacts || [];
        for (i = 0; i < cl.length; i++) {
          var r = model.addContact(cl[i]);
          if (!r.ok) errors.push(r.error + ":contact:" + i);
        }
        var tl = snap.threads || [];
        for (i = 0; i < tl.length; i++) {
          var raw = tl[i] || {};
          // parts: returns the parts.
          var parts = (raw.contactIds || []).filter(
            function (id) { return !!contacts[id]; });
          if (!parts.length) {
            errors.push("no-participants:thread:" + i);
            continue;
          }
          var cr = model.createThread(raw.id, parts, raw.title);
          if (!cr.ok) {
            errors.push(cr.error + ":thread:" + i); continue;
          }
          var t = threads[raw.id];
          t.pinned = !!raw.pinned; t.muted = !!raw.muted;
          t.draft = typeof raw.draft === "string" ?
            raw.draft.slice(0, MAX_BODY) : "";
          var ml = raw.messages || [];
          for (k = 0; k < ml.length && k < MAX_MSGS; k++) {
            var m = ml[k] || {}, b = body(m.body);
            if (!b || (m.from !== "me" &&
                t.contactIds.indexOf(m.from) < 0)) {
              errors.push("bad-message:" + i + ":" + k);
              continue;
            }
            var state = m.state;
            // Queued never auto-sends after a restart: it
            // comes back as a failed, retryable message.
            if (state === "queued") state = "failed";
            if (["sent", "delivered", "read", "failed",
                 "received"].indexOf(state) < 0)
              state = m.from === "me" ? "failed" : "received";
            t.messages.push({ id: clean(m.id, MAX_ID) ||
                "m" + (++seq), from: m.from, body: b,
              atMs: Math.round(num(m.atMs) || 0),
              state: state,
              attempts: Math.round(num(m.attempts) || 0),
              read: m.from === "me" ? true : !!m.read });
            if (!t.messages[t.messages.length - 1].read)
              t.unread++;
            t.lastAtMs = Math.max(t.lastAtMs,
              t.messages[t.messages.length - 1].atMs);
          }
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

  return { createContactsMessages: createContactsMessages,
    MAX_CONTACTS: MAX_CONTACTS, MAX_THREADS: MAX_THREADS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ContactsMessagesModel;
if (typeof globalThis !== "undefined")
  globalThis.ContactsMessagesModel = ContactsMessagesModel;
