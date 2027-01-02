// Chat / social feed model (rustos UI R43): pure JS,
// ES5. Channels (rooms) with members/roles, a social
// feed of posts with replies/threads, reactions,
// likes, bookmarks, pins, polls, hashtags/mentions,
// edit history count, soft-delete tombstones,
// moderation (report/hide/restore), mute/block
// filtering, unread counts, typing + presence with
// caller-time expiry, per-channel drafts and an
// outgoing send queue with capped retry. No service,
// account, network or delivery claim: the host owns
// transport (or none) and answers {type:"chat-..."}
// intents; posts the host delivers arrive through
// receivePost/receiveMessage. Deterministic: callers
// pass nowMs, nothing reads a clock, validation never
// throws, caps explicit. Snapshot keeps
// channels/posts/drafts; undo, typing, presence and
// in-flight sends never restore (queued sends come
// back failed, like mail R26).
var ChatFeedModel = (function () {
  var MAX_CHANNELS = 200, MAX_MEMBERS = 1000;
  var MAX_POSTS = 5000, MAX_TEXT = 2000;
  var MAX_ATTACHMENTS = 8, MAX_REACTIONS = 32;
  var MAX_POLL_OPTIONS = 8, MAX_REPORTS = 500;
  var MAX_HISTORY = 100, MAX_ID = 64, MAX_NAME = 80;
  var MAX_SEND_RETRIES = 3;
  var ROLES = ["owner", "mod", "member"];
  var PRESENCE = ["online", "away", "busy", "offline"];
  var ATTACHMENT_KINDS = ["image", "video", "audio",
    "file", "link"];
  var REACTION_ALLOW = ["like", "love", "laugh", "wow",
    "sad", "angry", "thanks", "celebrate"];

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
  // inList: reports whether a value is in an allowed list.
  function inList(list, v) { return list.indexOf(v) >= 0; }
  // clone: deep-clones a plain data value.
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  // handle: handles.
  // UI: chat feed element events.
  function handle(v) {
    if (typeof v !== "string") return null;
    v = v.replace(/^\s+@?|\s+$/g, "").toLowerCase();
    return /^[a-z0-9_][a-z0-9_.-]{0,31}$/.test(v) ? v : null;
  }
  // extract: returns the extract.
  function extract(text, mark) {
    var out = [], re = mark === "#" ?
      /#([a-z0-9_]{1,40})/gi : /@([a-z0-9_.-]{1,32})/gi;
    var m;
    while ((m = re.exec(text)) !== null) {
      var word = m[1].toLowerCase();
      if (out.indexOf(word) < 0) out.push(word);
      if (out.length >= 20) break;
    }
    return out;
  }

  // createChatFeed: creates the chat feed model with validated state and
  // intents.
  function createChatFeed(opts) {
    opts = opts || {};
    var selfHandle = handle(opts.self) || "me";
    var selfName = clean(opts.selfName, MAX_NAME) || selfHandle;
    var channels = [], posts = [], reports = [];
    var drafts = {}; // channelId (or "feed") -> text
    var mutedAuthors = [], blockedAuthors = [];
    var mutedChannels = [];
    var typing = {}; // channelId -> [{handle,untilMs}]
    var presence = {}; // handle -> {status,untilMs}
    var lastNowMs = 0;
    var seq = 0, dirty = false, savedMs = null;
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            dirty: dirty, posts: posts.length,
            unread: model.unreadTotal() });
        } catch (e) { /* host listener bug */ }
      }
    }
    // channelById: returns the channel by id.
    function channelById(id) {
      for (var i = 0; i < channels.length; i++)
        if (channels[i].id === id) return channels[i];
      return null;
    }
    // postById: returns the post by id.
    function postById(id) {
      for (var i = 0; i < posts.length; i++)
        if (posts[i].id === id) return posts[i];
      return null;
    }
    // memberOf: returns the member of.
    function memberOf(channel, who) {
      for (var i = 0; i < channel.members.length; i++)
        if (channel.members[i].handle === who)
          return channel.members[i];
      return null;
    }
    // state: returns the current state.
    function state() {
      return { selfHandle: selfHandle, selfName: selfName,
        channels: clone(channels), posts: clone(posts),
        reports: clone(reports), drafts: clone(drafts),
        mutedAuthors: mutedAuthors.slice(0),
        blockedAuthors: blockedAuthors.slice(0),
        mutedChannels: mutedChannels.slice(0), seq: seq };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      selfHandle = s.selfHandle; selfName = s.selfName;
      channels = clone(s.channels); posts = clone(s.posts);
      reports = clone(s.reports); drafts = clone(s.drafts);
      mutedAuthors = s.mutedAuthors.slice(0);
      blockedAuthors = s.blockedAuthors.slice(0);
      mutedChannels = s.mutedChannels.slice(0);
      seq = s.seq || seq;
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = []; dirty = true;
    }
    // validateAttachments: validates the attachments.
    function validateAttachments(raw) {
      if (raw === undefined || raw === null)
        return { attachments: [] };
      if (!(raw instanceof Array))
        return { error: "bad-attachments" };
      if (raw.length > MAX_ATTACHMENTS)
        return { error: "too-many-attachments" };
      var out = [];
      for (var i = 0; i < raw.length; i++) {
        var a = raw[i] || {};
        if (!inList(ATTACHMENT_KINDS, a.kind || "file"))
          return { error: "bad-attachment" };
        var name = clean(a.name, 200);
        if (!name) return { error: "bad-attachment" };
        out.push({ kind: a.kind || "file", name: name,
          sizeBytes: clamp(Math.round(num(a.sizeBytes) || 0),
            0, 2147483647),
          ref: clean(a.ref, 200) || null });
      }
      return { attachments: out };
    }
    // validatePoll: validates the poll.
    function validatePoll(raw) {
      if (raw === undefined || raw === null)
        return { poll: null };
      if (typeof raw !== "object" ||
          !(raw.options instanceof Array))
        return { error: "bad-poll" };
      if (raw.options.length < 2 ||
          raw.options.length > MAX_POLL_OPTIONS)
        return { error: "bad-poll" };
      var options = [];
      for (var i = 0; i < raw.options.length; i++) {
        var text = clean(raw.options[i], 120);
        if (!text) return { error: "bad-poll" };
        options.push({ text: text, votes: [] });
      }
      return { poll: { options: options,
        closesMs: num(raw.closesMs) === null ? null :
          Math.round(raw.closesMs),
        multiple: !!raw.multiple } };
    }
    // validatePost: validates the post.
    function validatePost(raw, authorFallback) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var author = handle(raw.author) || authorFallback;
      if (!author) return { error: "bad-author" };
      var text = typeof raw.text === "string" ?
        raw.text.replace(/\x00/g, "")
          .replace(/^\s+|\s+$/g, "") : "";
      if (text.length > MAX_TEXT)
        return { error: "text-too-long" };
      var att = validateAttachments(raw.attachments);
      if (att.error) return att;
      var poll = validatePoll(raw.poll);
      if (poll.error) return poll;
      if (!text && !att.attachments.length && !poll.poll)
        return { error: "empty-post" };
      var channelId = raw.channelId || null;
      if (channelId && !channelById(channelId))
        return { error: "unknown-channel" };
      var replyTo = raw.replyTo || null;
      if (replyTo && !postById(replyTo))
        return { error: "unknown-parent" };
      return { post: {
        id: clean(raw.id, MAX_ID) || "post" + (++seq),
        channelId: channelId, author: author,
        authorName: clean(raw.authorName, MAX_NAME) ||
          author,
        text: text, attachments: att.attachments,
        replyTo: replyTo,
        atMs: Math.round(num(raw.atMs) === null ?
          lastNowMs : raw.atMs),
        editedMs: null, edits: 0,
        deleted: false, hidden: false,
        pinned: false, bookmarked: false,
        likes: [], reactions: {}, // kind -> [handles]
        poll: poll.poll,
        sendState: raw.sendState || "sent",
        sendRetries: 0,
        read: author === selfHandle,
        hashtags: extract(text, "#"),
        mentions: extract(text, "@") } };
    }
    // visiblePost: reports whether it is visible the post.
    function visiblePost(p) {
      if (blockedAuthors.indexOf(p.author) >= 0)
        return false;
      if (mutedAuthors.indexOf(p.author) >= 0 &&
          p.author !== selfHandle)
        return false;
      return true;
    }
    // postView: returns the post view.
    function postView(p) {
      var view = clone(p);
      view.likeCount = p.likes.length;
      view.likedBySelf = p.likes.indexOf(selfHandle) >= 0;
      view.reactionCounts = {};
      Object.keys(p.reactions).forEach(function (kind) {
        view.reactionCounts[kind] = p.reactions[kind].length;
      });
      view.replies = posts.filter(function (x) {
        return x.replyTo === p.id && !x.deleted; }).length;
      if (p.deleted) {
        view.text = ""; view.attachments = [];
        view.poll = null;
      }
      return view;
    }
    // channelView: returns the channel view.
    function channelView(c) {
      return { id: c.id, name: c.name, topic: c.topic,
        kind: c.kind, members: c.members.length,
        joined: !!memberOf(c, selfHandle),
        role: memberOf(c, selfHandle) ?
          memberOf(c, selfHandle).role : null,
        muted: mutedChannels.indexOf(c.id) >= 0,
        unread: model.unread(c.id),
        posts: posts.filter(function (p) {
          return p.channelId === c.id && !p.deleted;
        }).length };
    }
    // pruneEphemeral: returns the prune ephemeral.
    function pruneEphemeral(nowMs) {
      lastNowMs = Math.max(lastNowMs,
        Math.round(num(nowMs) || 0));
      Object.keys(typing).forEach(function (cid) {
        typing[cid] = typing[cid].filter(function (t) {
          return t.untilMs > lastNowMs; });
        if (!typing[cid].length) delete typing[cid];
      });
      Object.keys(presence).forEach(function (who) {
        if (presence[who].untilMs !== null &&
            presence[who].untilMs <= lastNowMs)
          presence[who] = { status: "offline",
            untilMs: null };
      });
    }

    var model = {
      // self: returns the self.
      self: function () {
        return { handle: selfHandle, name: selfName };
      },
      // setSelf: sets the self.
      setSelf: function (patch) {
        patch = patch || {};
        if (patch.handle !== undefined &&
            !handle(patch.handle))
          return { ok: false, error: "bad-handle" };
        pushUndo();
        if (patch.handle !== undefined)
          selfHandle = handle(patch.handle);
        if (patch.name !== undefined &&
            clean(patch.name, MAX_NAME))
          selfName = clean(patch.name, MAX_NAME);
        emit("self", null);
        return { ok: true, self: model.self() };
      },

      // ---- channels / members ----
      channels: function () { return channels.map(channelView); },
      // channel: returns the channel.
      channel: function (id) {
        var c = channelById(id);
        if (!c) return null;
        var view = channelView(c);
        view.memberList = clone(c.members);
        return view;
      },
      // createChannel: creates the channel model with validated state and
      // intents.
      createChannel: function (raw) {
        raw = raw || {};
        var name = clean(raw.name, MAX_NAME);
        if (!name) return { ok: false, error: "bad-name" };
        if (raw.kind !== undefined &&
            !inList(["public", "private", "dm"], raw.kind))
          return { ok: false, error: "bad-kind" };
        if (channels.length >= MAX_CHANNELS)
          return { ok: false, error: "channels-full" };
        var channel = {
          id: clean(raw.id, MAX_ID) || "chan" + (++seq),
          name: name, topic: clean(raw.topic, 200) || "",
          kind: raw.kind || "public",
          members: [{ handle: selfHandle, name: selfName,
            role: "owner" }] };
        if (channelById(channel.id))
          return { ok: false, error: "duplicate-id" };
        pushUndo(); channels.push(channel);
        emit("channel", channel.id);
        return { ok: true, channel: channelView(channel),
          intent: { type: "chat-channel-create",
            channelId: channel.id, name: name,
            kind: channel.kind } };
      },
      // updateChannel: updates the channel.
      updateChannel: function (id, patch) {
        var c = channelById(id);
        if (!c) return { ok: false, error: "unknown-channel" };
        var me = memberOf(c, selfHandle);
        if (!me || me.role === "member")
          return { ok: false, error: "not-allowed" };
        patch = patch || {};
        if (patch.name !== undefined &&
            !clean(patch.name, MAX_NAME))
          return { ok: false, error: "bad-name" };
        pushUndo();
        if (patch.name !== undefined)
          c.name = clean(patch.name, MAX_NAME);
        if (patch.topic !== undefined)
          c.topic = clean(patch.topic, 200) || "";
        emit("channel", id);
        return { ok: true, channel: channelView(c) };
      },
      // addMember: adds the member.
      addMember: function (channelId, raw) {
        var c = channelById(channelId);
        if (!c) return { ok: false, error: "unknown-channel" };
        raw = raw || {};
        var who = handle(raw.handle);
        if (!who) return { ok: false, error: "bad-handle" };
        if (raw.role !== undefined &&
            !inList(ROLES, raw.role))
          return { ok: false, error: "bad-role" };
        if (memberOf(c, who))
          return { ok: false, error: "already-member" };
        if (c.members.length >= MAX_MEMBERS)
          return { ok: false, error: "members-full" };
        pushUndo();
        c.members.push({ handle: who,
          name: clean(raw.name, MAX_NAME) || who,
          role: raw.role || "member" });
        emit("channel", channelId);
        return { ok: true, channel: channelView(c) };
      },
      // setRole: sets the role.
      setRole: function (channelId, who, role) {
        var c = channelById(channelId);
        if (!c) return { ok: false, error: "unknown-channel" };
        var me = memberOf(c, selfHandle);
        if (!me || me.role !== "owner")
          return { ok: false, error: "not-allowed" };
        if (!inList(ROLES, role))
          return { ok: false, error: "bad-role" };
        var member = memberOf(c, handle(who) || "");
        if (!member) return { ok: false, error: "not-member" };
        if (member.handle === selfHandle && role !== "owner")
          return { ok: false, error: "last-owner" };
        pushUndo(); member.role = role;
        emit("channel", channelId);
        return { ok: true, channel: channelView(c) };
      },
      // removeMember: removes the member.
      removeMember: function (channelId, who, confirm) {
        var c = channelById(channelId);
        if (!c) return { ok: false, error: "unknown-channel" };
        var target = handle(who) || "";
        var me = memberOf(c, selfHandle);
        var leaving = target === selfHandle;
        if (!leaving && (!me || me.role === "member"))
          return { ok: false, error: "not-allowed" };
        if (!memberOf(c, target))
          return { ok: false, error: "not-member" };
        if (memberOf(c, target).role === "owner" &&
            c.members.filter(function (m) {
              return m.role === "owner"; }).length <= 1)
          return { ok: false, error: "last-owner" };
        if (!leaving && confirm !== true)
          return { ok: false, error: "needs-confirm" };
        pushUndo();
        c.members = c.members.filter(function (m) {
          return m.handle !== target; });
        emit("channel", channelId);
        return { ok: true, channel: channelView(c),
          intent: { type: leaving ? "chat-leave" :
            "chat-remove-member", channelId: channelId,
            handle: target } };
      },
      // joinChannel: joins the channel.
      joinChannel: function (raw) {
        // Host discovered a channel; record + intent.
        raw = raw || {};
        var existing = raw.id ? channelById(raw.id) : null;
        if (existing) {
          if (memberOf(existing, selfHandle))
            return { ok: false, error: "already-member" };
          pushUndo();
          existing.members.push({ handle: selfHandle,
            name: selfName, role: "member" });
          emit("channel", existing.id);
          return { ok: true, channel: channelView(existing),
            intent: { type: "chat-join",
              channelId: existing.id } };
        }
        var created = model.createChannel(raw);
        if (!created.ok) return created;
        // createChannel made self owner; a join is a
        // plain member until the host says otherwise.
        var c = channelById(created.channel.id);
        c.members[0].role = "member";
        created.intent = { type: "chat-join",
          channelId: c.id };
        created.channel = channelView(c);
        return created;
      },
      // setChannelMuted: sets the channel muted.
      setChannelMuted: function (id, muted) {
        if (!channelById(id))
          return { ok: false, error: "unknown-channel" };
        pushUndo();
        mutedChannels = mutedChannels.filter(function (x) {
          return x !== id; });
        if (muted) mutedChannels.push(id);
        emit("channel", id);
        return { ok: true, muted: !!muted };
      },

      // ---- posting / receiving ----
      // Local post: queued for the host transport.
      post: function (raw, nowMs) {
        pruneEphemeral(nowMs);
        raw = raw || {};
        if (raw.channelId) {
          var c = channelById(raw.channelId);
          if (!c)
            return { ok: false, error: "unknown-channel" };
          if (!memberOf(c, selfHandle))
            return { ok: false, error: "not-member" };
        }
        if (posts.length >= MAX_POSTS)
          return { ok: false, error: "posts-full" };
        var v = validatePost({
          id: raw.id, channelId: raw.channelId || null,
          author: selfHandle, authorName: selfName,
          text: raw.text, attachments: raw.attachments,
          replyTo: raw.replyTo, poll: raw.poll,
          atMs: num(nowMs) === null ? lastNowMs : nowMs,
          sendState: "queued" }, selfHandle);
        if (v.error) return { ok: false, error: v.error };
        if (postById(v.post.id))
          return { ok: false, error: "duplicate-id" };
        pushUndo(); posts.push(v.post);
        var key = v.post.channelId || "feed";
        if (drafts[key] !== undefined) delete drafts[key];
        emit("post", v.post.id);
        return { ok: true, post: postView(v.post),
          intent: { type: "chat-send", postId: v.post.id,
            channelId: v.post.channelId,
            text: v.post.text,
            attachments: clone(v.post.attachments),
            replyTo: v.post.replyTo } };
      },
      // Host-delivered post (someone else, or an echo
      // of our own from another device).
      receivePost: function (raw, nowMs) {
        pruneEphemeral(nowMs);
        if (posts.length >= MAX_POSTS)
          return { ok: false, error: "posts-full" };
        var v = validatePost(raw, null);
        if (v.error) return { ok: false, error: v.error };
        if (postById(v.post.id))
          return { ok: false, error: "duplicate-id" };
        v.post.sendState = "sent";
        pushUndo(); posts.push(v.post);
        emit("post", v.post.id);
        return { ok: true, post: postView(v.post),
          mention: v.post.mentions.indexOf(selfHandle) >= 0 };
      },
      // reportSendResult: reports the send result.
      reportSendResult: function (postId, ok) {
        var p = postById(postId);
        if (!p) return { ok: false, error: "unknown-post" };
        if (p.author !== selfHandle)
          return { ok: false, error: "not-own-post" };
        p.sendState = ok ? "sent" : "failed";
        if (!ok) p.sendRetries++;
        dirty = true; emit("post", postId);
        return { ok: true, post: postView(p) };
      },
      // retrySend: sends the retry.
      retrySend: function (postId) {
        var p = postById(postId);
        if (!p) return { ok: false, error: "unknown-post" };
        if (p.sendState !== "failed")
          return { ok: false, error: "not-failed" };
        if (p.sendRetries > MAX_SEND_RETRIES)
          return { ok: false, error: "retries-exhausted" };
        p.sendState = "queued";
        emit("post", postId);
        return { ok: true, intent: { type: "chat-send",
          postId: p.id, channelId: p.channelId,
          text: p.text, attachments: clone(p.attachments),
          replyTo: p.replyTo, retry: p.sendRetries } };
      },
      // editPost: returns the edit post.
      editPost: function (postId, text, nowMs) {
        var p = postById(postId);
        if (!p) return { ok: false, error: "unknown-post" };
        if (p.author !== selfHandle)
          return { ok: false, error: "not-own-post" };
        if (p.deleted)
          return { ok: false, error: "post-deleted" };
        var next = typeof text === "string" ?
          text.replace(/\x00/g, "")
            .replace(/^\s+|\s+$/g, "") : "";
        if (!next && !p.attachments.length && !p.poll)
          return { ok: false, error: "empty-post" };
        if (next.length > MAX_TEXT)
          return { ok: false, error: "text-too-long" };
        pushUndo();
        p.text = next;
        p.hashtags = extract(next, "#");
        p.mentions = extract(next, "@");
        p.edits++;
        p.editedMs = Math.round(num(nowMs) === null ?
          lastNowMs : nowMs);
        emit("post", postId);
        return { ok: true, post: postView(p),
          intent: { type: "chat-edit", postId: postId,
            text: next } };
      },
      // deletePost: deletes the post.
      deletePost: function (postId, confirm) {
        var p = postById(postId);
        if (!p) return { ok: false, error: "unknown-post" };
        if (p.deleted)
          return { ok: false, error: "post-deleted" };
        var mine = p.author === selfHandle;
        var c = p.channelId ? channelById(p.channelId) : null;
        var mod = c && memberOf(c, selfHandle) &&
          memberOf(c, selfHandle).role !== "member";
        if (!mine && !mod)
          return { ok: false, error: "not-allowed" };
        if (confirm !== true)
          return { ok: false, error: "needs-confirm" };
        pushUndo();
        p.deleted = true; p.text = "";
        p.attachments = []; p.poll = null;
        emit("post", postId);
        return { ok: true, post: postView(p),
          intent: { type: "chat-delete", postId: postId } };
      },
      // postById: returns the post by id.
      postById: function (id) {
        var p = postById(id);
        return p ? postView(p) : null;
      },

      // ---- feed / channel reading ----
      // opts: {channelId, author, hashtag, search,
      // sort:"new"|"old"|"ranked", offset, limit,
      // includeHidden, nowMs}
      feed: function (opts) {
        opts = opts || {};
        if (opts.nowMs !== undefined)
          pruneEphemeral(opts.nowMs);
        var list = posts.filter(function (p) {
          if (opts.channelId !== undefined &&
              p.channelId !== opts.channelId) return false;
          if (opts.author && p.author !== handle(opts.author))
            return false;
          if (opts.hashtag && p.hashtags.indexOf(
              String(opts.hashtag).replace(/^#/, "")
                .toLowerCase()) < 0) return false;
          if (opts.bookmarkedOnly && !p.bookmarked)
            return false;
          if (opts.pinnedOnly && !p.pinned) return false;
          if (p.hidden && !opts.includeHidden) return false;
          if (!visiblePost(p)) return false;
          if (opts.search) {
            var q = String(opts.search).toLowerCase();
            if (p.text.toLowerCase().indexOf(q) < 0 &&
                p.author.indexOf(q) < 0) return false;
          }
          return true;
        });
        var sort = opts.sort || "new";
        if (sort === "old") {
          list.sort(function (a, b) {
            return a.atMs - b.atMs ||
              (a.id < b.id ? -1 : 1); });
        } else if (sort === "ranked") {
          var now = lastNowMs;
          // score: returns the score.
          var score = function (p) {
            var ageHours = Math.max(0,
              (now - p.atMs) / 3600000);
            var replies = posts.filter(function (x) {
              return x.replyTo === p.id && !x.deleted;
            }).length;
            return (p.likes.length * 2 + replies * 3 +
              (p.pinned ? 10 : 0)) / (1 + ageHours);
          };
          list.sort(function (a, b) {
            return score(b) - score(a) ||
              b.atMs - a.atMs;
          });
        } else {
          list.sort(function (a, b) {
            return b.atMs - a.atMs ||
              (a.id < b.id ? -1 : 1); });
        }
        var total = list.length;
        var offset = clamp(Math.round(num(opts.offset) || 0),
          0, total);
        var limit = clamp(Math.round(num(opts.limit) || 50),
          1, 500);
        return { posts: list.slice(offset, offset + limit)
            .map(postView),
          total: total, offset: offset,
          hasMore: offset + limit < total };
      },
      // thread: returns the thread.
      thread: function (postId) {
        var root = postById(postId);
        if (!root) return null;
        var ids = [postId], i;
        for (i = 0; i < ids.length; i++)
          posts.forEach(function (p) {
            if (p.replyTo === ids[i] &&
                ids.indexOf(p.id) < 0) ids.push(p.id);
          });
        return posts.filter(function (p) {
          return ids.indexOf(p.id) >= 0 && visiblePost(p);
        }).sort(function (a, b) {
          return a.atMs - b.atMs;
        }).map(postView);
      },
      // unread: returns the unread.
      unread: function (channelId) {
        return posts.filter(function (p) {
          return p.channelId === channelId && !p.read &&
            !p.deleted && visiblePost(p);
        }).length;
      },
      // unreadTotal: returns the unread total.
      unreadTotal: function () {
        return posts.filter(function (p) {
          return !p.read && !p.deleted && visiblePost(p) &&
            mutedChannels.indexOf(p.channelId) < 0;
        }).length;
      },
      // markRead: reads the mark.
      markRead: function (channelId) {
        var n = 0;
        posts.forEach(function (p) {
          if ((channelId === undefined ||
              p.channelId === channelId) && !p.read) {
            p.read = true; n++;
          }
        });
        if (n) { dirty = true; emit("read", channelId); }
        return { ok: true, marked: n,
          unread: model.unreadTotal() };
      },
      // mentions: returns the mentions.
      mentions: function () {
        return posts.filter(function (p) {
          return !p.deleted && visiblePost(p) &&
            p.author !== selfHandle &&
            (p.mentions.indexOf(selfHandle) >= 0 ||
             (p.replyTo && postById(p.replyTo) &&
              postById(p.replyTo).author === selfHandle));
        }).sort(function (a, b) {
          return b.atMs - a.atMs; }).map(postView);
      },

      // ---- reactions / likes / pins / polls ----
      toggleLike: function (postId) {
        var p = postById(postId);
        if (!p) return { ok: false, error: "unknown-post" };
        if (p.deleted)
          return { ok: false, error: "post-deleted" };
        pushUndo();
        var at = p.likes.indexOf(selfHandle);
        if (at >= 0) p.likes.splice(at, 1);
        else p.likes.push(selfHandle);
        emit("post", postId);
        return { ok: true, liked: at < 0,
          likeCount: p.likes.length,
          intent: { type: "chat-like", postId: postId,
            liked: at < 0 } };
      },
      // react: returns the react.
      react: function (postId, kind) {
        var p = postById(postId);
        if (!p) return { ok: false, error: "unknown-post" };
        if (!inList(REACTION_ALLOW, kind))
          return { ok: false, error: "bad-reaction" };
        if (p.deleted)
          return { ok: false, error: "post-deleted" };
        if (!p.reactions[kind] &&
            Object.keys(p.reactions).length >= MAX_REACTIONS)
          return { ok: false, error: "reactions-full" };
        pushUndo();
        p.reactions[kind] = p.reactions[kind] || [];
        var at = p.reactions[kind].indexOf(selfHandle);
        if (at >= 0) p.reactions[kind].splice(at, 1);
        else p.reactions[kind].push(selfHandle);
        if (!p.reactions[kind].length)
          delete p.reactions[kind];
        emit("post", postId);
        return { ok: true, reacted: at < 0,
          reactionCounts: postView(p).reactionCounts,
          intent: { type: "chat-react", postId: postId,
            kind: kind, reacted: at < 0 } };
      },
      // toggleBookmark: toggles the bookmark.
      toggleBookmark: function (postId) {
        var p = postById(postId);
        if (!p) return { ok: false, error: "unknown-post" };
        pushUndo(); p.bookmarked = !p.bookmarked;
        emit("post", postId);
        return { ok: true, bookmarked: p.bookmarked };
      },
      // togglePin: toggles the pin.
      togglePin: function (postId) {
        var p = postById(postId);
        if (!p) return { ok: false, error: "unknown-post" };
        if (p.channelId) {
          var c = channelById(p.channelId);
          var me = c && memberOf(c, selfHandle);
          if (!me || me.role === "member")
            return { ok: false, error: "not-allowed" };
        } else if (p.author !== selfHandle) {
          return { ok: false, error: "not-allowed" };
        }
        pushUndo(); p.pinned = !p.pinned;
        emit("post", postId);
        return { ok: true, pinned: p.pinned };
      },
      // vote: returns the vote.
      vote: function (postId, optionIndex, nowMs) {
        var p = postById(postId);
        if (!p) return { ok: false, error: "unknown-post" };
        if (!p.poll) return { ok: false, error: "no-poll" };
        var at = Math.round(num(optionIndex) === null ? -1 :
          optionIndex);
        if (at < 0 || at >= p.poll.options.length)
          return { ok: false, error: "bad-option" };
        var now = num(nowMs) === null ? lastNowMs : nowMs;
        if (p.poll.closesMs !== null && now > p.poll.closesMs)
          return { ok: false, error: "poll-closed" };
        pushUndo();
        var already = p.poll.options[at].votes
          .indexOf(selfHandle) >= 0;
        if (!p.poll.multiple)
          p.poll.options.forEach(function (o) {
            o.votes = o.votes.filter(function (h) {
              return h !== selfHandle; });
          });
        if (already && p.poll.multiple)
          p.poll.options[at].votes =
            p.poll.options[at].votes.filter(function (h) {
              return h !== selfHandle; });
        else if (!already)
          p.poll.options[at].votes.push(selfHandle);
        emit("post", postId);
        return { ok: true, poll: model.pollResults(postId),
          intent: { type: "chat-vote", postId: postId,
            option: at } };
      },
      // pollResults: polls the results.
      pollResults: function (postId) {
        var p = postById(postId);
        if (!p || !p.poll) return null;
        var total = 0;
        p.poll.options.forEach(function (o) {
          total += o.votes.length; });
        return { totalVotes: total,
          closesMs: p.poll.closesMs,
          options: p.poll.options.map(function (o) {
            return { text: o.text, votes: o.votes.length,
              pct: total ? Math.round(o.votes.length /
                total * 100) : 0,
              votedBySelf: o.votes.indexOf(selfHandle) >= 0 };
          }) };
      },

      // ---- moderation / mute / block ----
      setMutedAuthor: function (who, muted) {
        var target = handle(who);
        if (!target) return { ok: false, error: "bad-handle" };
        if (target === selfHandle)
          return { ok: false, error: "cannot-mute-self" };
        pushUndo();
        mutedAuthors = mutedAuthors.filter(function (h) {
          return h !== target; });
        if (muted) mutedAuthors.push(target);
        emit("moderation", null);
        return { ok: true, muted: !!muted, handle: target };
      },
      // setBlockedAuthor: sets the blocked author.
      setBlockedAuthor: function (who, blocked) {
        var target = handle(who);
        if (!target) return { ok: false, error: "bad-handle" };
        if (target === selfHandle)
          return { ok: false, error: "cannot-block-self" };
        pushUndo();
        blockedAuthors = blockedAuthors.filter(function (h) {
          return h !== target; });
        if (blocked) blockedAuthors.push(target);
        emit("moderation", null);
        return { ok: true, blocked: !!blocked,
          handle: target,
          intent: { type: blocked ? "chat-block" :
            "chat-unblock", handle: target } };
      },
      // mutedAuthors: returns the muted authors.
      mutedAuthors: function () {
        return mutedAuthors.slice(0); },
      // blockedAuthors: returns the blocked authors.
      blockedAuthors: function () {
        return blockedAuthors.slice(0); },
      // reportPost: reports the post.
      reportPost: function (postId, reason, nowMs) {
        var p = postById(postId);
        if (!p) return { ok: false, error: "unknown-post" };
        var why = clean(reason, 200);
        if (!why) return { ok: false, error: "bad-reason" };
        if (reports.length >= MAX_REPORTS)
          return { ok: false, error: "reports-full" };
        pushUndo();
        var report = { id: "report" + (++seq),
          postId: postId, author: p.author, reason: why,
          atMs: Math.round(num(nowMs) === null ?
            lastNowMs : nowMs), state: "open" };
        reports.push(report);
        emit("moderation", postId);
        return { ok: true, report: clone(report),
          intent: { type: "chat-report", postId: postId,
            reason: why } };
      },
      // reports: returns the reports.
      reports: function () { return clone(reports); },
      // resolveReport: resolves the report.
      resolveReport: function (reportId, action) {
        var report = null;
        reports.forEach(function (r) {
          if (r.id === reportId) report = r; });
        if (!report)
          return { ok: false, error: "unknown-report" };
        if (!inList(["hide", "dismiss", "restore"], action))
          return { ok: false, error: "bad-action" };
        pushUndo();
        var p = postById(report.postId);
        if (p && action === "hide") p.hidden = true;
        if (p && action === "restore") p.hidden = false;
        report.state = action === "dismiss" ?
          "dismissed" : "resolved";
        emit("moderation", report.postId);
        return { ok: true, report: clone(report) };
      },
      // setHidden: sets the hidden.
      setHidden: function (postId, hidden) {
        var p = postById(postId);
        if (!p) return { ok: false, error: "unknown-post" };
        pushUndo(); p.hidden = !!hidden;
        emit("moderation", postId);
        return { ok: true, hidden: p.hidden };
      },

      // ---- drafts / typing / presence ----
      setDraft: function (channelId, text) {
        var key = channelId || "feed";
        if (channelId && !channelById(channelId))
          return { ok: false, error: "unknown-channel" };
        var value = typeof text === "string" ?
          text.replace(/\x00/g, "").slice(0, MAX_TEXT) : "";
        if (value) drafts[key] = value;
        else delete drafts[key];
        dirty = true; emit("draft", channelId);
        return { ok: true, draft: value,
          intent: value ? { type: "chat-typing",
            channelId: channelId } : null };
      },
      // draft: returns the draft.
      draft: function (channelId) {
        return drafts[channelId || "feed"] || "";
      },
      // reportTyping: reports the typing.
      reportTyping: function (channelId, who, nowMs, ttlMs) {
        if (!channelById(channelId))
          return { ok: false, error: "unknown-channel" };
        var target = handle(who);
        if (!target) return { ok: false, error: "bad-handle" };
        pruneEphemeral(nowMs);
        var until = lastNowMs + clamp(Math.round(
          num(ttlMs) || 5000), 100, 60000);
        typing[channelId] = (typing[channelId] || [])
          .filter(function (t) {
            return t.handle !== target; });
        typing[channelId].push({ handle: target,
          untilMs: until });
        emit("typing", channelId);
        return { ok: true,
          typing: model.typing(channelId, nowMs) };
      },
      // typing: returns the typing.
      typing: function (channelId, nowMs) {
        pruneEphemeral(nowMs);
        return (typing[channelId] || []).map(function (t) {
          return t.handle; });
      },
      // setPresence: sets the presence.
      setPresence: function (who, status, nowMs, ttlMs) {
        var target = handle(who);
        if (!target) return { ok: false, error: "bad-handle" };
        if (!inList(PRESENCE, status))
          return { ok: false, error: "bad-presence" };
        pruneEphemeral(nowMs);
        presence[target] = { status: status,
          untilMs: num(ttlMs) === null ? null :
            lastNowMs + clamp(Math.round(ttlMs), 100,
              86400000) };
        emit("presence", null);
        return { ok: true, handle: target, status: status,
          intent: target === selfHandle ?
            { type: "chat-presence", status: status } : null };
      },
      // presenceOf: returns the presence of.
      presenceOf: function (who, nowMs) {
        pruneEphemeral(nowMs);
        var entry = presence[handle(who) || ""];
        return entry ? entry.status : "offline";
      },
      // tick: advances time-based state to the caller-supplied time.
      tick: function (nowMs) {
        pruneEphemeral(nowMs);
        return { ok: true, nowMs: lastNowMs,
          typingChannels: Object.keys(typing).length,
          unread: model.unreadTotal() };
      },

      // ---- stats / undo / snapshot ----
      stats: function () {
        return { channels: channels.length,
          posts: posts.filter(function (p) {
            return !p.deleted; }).length,
          queued: posts.filter(function (p) {
            return p.sendState === "queued"; }).length,
          failed: posts.filter(function (p) {
            return p.sendState === "failed"; }).length,
          unread: model.unreadTotal(),
          mentions: model.mentions().length,
          reportsOpen: reports.filter(function (r) {
            return r.state === "open"; }).length,
          drafts: Object.keys(drafts).length,
          dirty: dirty, savedMs: savedMs };
      },
      // requestSave: asks the host to persist a snapshot via an intent.
      requestSave: function (nowMs) {
        return { ok: true, intent: { type: "chat-save",
          channels: channels.length, posts: posts.length,
          atMs: Math.round(num(nowMs) || 0) } };
      },
      // reportSaved: records that the host persisted a snapshot.
      reportSaved: function (nowMs) {
        dirty = false;
        savedMs = Math.round(num(nowMs) || 0);
        emit("saved", null);
        return { ok: true, savedMs: savedMs };
      },
      // canUndo: reports whether undo is available.
      canUndo: function () { return undoStack.length > 0; },
      // canRedo: reports whether redo is available.
      canRedo: function () { return redoStack.length > 0; },
      // undo: undoes the last change.
      undo: function () {
        if (!undoStack.length)
          return { ok: false, error: "nothing-to-undo" };
        redoStack.push(state());
        applyState(undoStack.pop());
        dirty = true; emit("undo", null);
        return { ok: true, posts: posts.length };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(state());
        applyState(redoStack.pop());
        dirty = true; emit("redo", null);
        return { ok: true, posts: posts.length };
      },
      // view: builds the read-only view of the current state.
      // UI: chat feed surface descriptor/view.
      view: function () {
        return { self: model.self(),
          channels: model.channels(),
          feed: model.feed({ limit: 50 }),
          mentions: model.mentions().length,
          stats: model.stats(),
          canUndo: model.canUndo(), canRedo: model.canRedo() };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var s = state(); s.savedMs = savedMs; return s;
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            !(snap.channels instanceof Array) ||
            !(snap.posts instanceof Array))
          return { ok: false, errors: ["not-an-object"] };
        var prior = state(), errors = [];
        selfHandle = handle(snap.selfHandle) || selfHandle;
        selfName = clean(snap.selfName, MAX_NAME) || selfName;
        channels = []; posts = []; reports = [];
        drafts = {}; typing = {}; presence = {};
        if (snap.channels.length > MAX_CHANNELS)
          errors.push("channels-full");
        snap.channels.slice(0, MAX_CHANNELS).forEach(
          function (raw, i) {
            var name = raw && clean(raw.name, MAX_NAME);
            if (!name) {
              errors.push("bad-name:channel:" + i); return;
            }
            var channel = {
              id: clean(raw.id, MAX_ID) || "chan" + (++seq),
              name: name,
              topic: clean(raw.topic, 200) || "",
              kind: inList(["public", "private", "dm"],
                raw.kind) ? raw.kind : "public",
              members: [] };
            if (channelById(channel.id)) {
              errors.push("duplicate-id:channel:" + i);
              return;
            }
            (raw.members instanceof Array ? raw.members : [])
              .slice(0, MAX_MEMBERS).forEach(function (m) {
                var who = m && handle(m.handle);
                if (who && !memberOf(channel, who))
                  channel.members.push({ handle: who,
                    name: clean(m.name, MAX_NAME) || who,
                    role: inList(ROLES, m.role) ? m.role :
                      "member" });
              });
            channels.push(channel);
          });
        if (snap.posts.length > MAX_POSTS)
          errors.push("posts-full");
        snap.posts.slice(0, MAX_POSTS).forEach(
          function (raw, i) {
            // replyTo may point at a later post in the
            // snapshot; validate shape first, link after.
            var probe = clone(raw || {});
            var replyTo = probe.replyTo || null;
            probe.replyTo = null;
            var v = validatePost(probe, null);
            if (v.error) {
              errors.push(v.error + ":post:" + i); return;
            }
            if (postById(v.post.id)) {
              errors.push("duplicate-id:post:" + i); return;
            }
            var p = v.post;
            p.replyTo = replyTo;
            p.editedMs = num(raw.editedMs) === null ? null :
              Math.round(raw.editedMs);
            p.edits = clamp(Math.round(num(raw.edits) || 0),
              0, 100000);
            p.deleted = !!raw.deleted;
            if (p.deleted) {
              p.text = ""; p.attachments = []; p.poll = null;
            }
            p.hidden = !!raw.hidden;
            p.pinned = !!raw.pinned;
            p.bookmarked = !!raw.bookmarked;
            p.likes = (raw.likes instanceof Array ?
              raw.likes : []).map(handle)
              .filter(function (h) { return !!h; });
            p.reactions = {};
            if (raw.reactions &&
                typeof raw.reactions === "object")
              Object.keys(raw.reactions).forEach(
                function (kind) {
                  if (!inList(REACTION_ALLOW, kind)) return;
                  // list: builds a descriptor list node.
                  var list = (raw.reactions[kind]
                    instanceof Array ? raw.reactions[kind] :
                    []).map(handle).filter(function (h) {
                      return !!h; });
                  if (list.length) p.reactions[kind] = list;
                });
            if (p.poll && raw.poll &&
                raw.poll.options instanceof Array)
              p.poll.options.forEach(function (o, oi) {
                var src = raw.poll.options[oi];
                if (src && src.votes instanceof Array)
                  o.votes = src.votes.map(handle)
                    .filter(function (h) { return !!h; });
              });
            // In-flight sends never restore as queued.
            p.sendState = raw.sendState === "queued" ?
              "failed" :
              (inList(["sent", "failed"], raw.sendState) ?
                raw.sendState : "sent");
            p.sendRetries = clamp(Math.round(
              num(raw.sendRetries) || 0), 0, 100);
            p.read = !!raw.read || p.author === selfHandle;
            posts.push(p);
          });
        posts.forEach(function (p, i) {
          if (p.replyTo && !postById(p.replyTo))
            errors.push("unknown-parent:post:" + i);
        });
        (snap.reports instanceof Array ? snap.reports : [])
          .slice(0, MAX_REPORTS).forEach(function (raw) {
            var why = raw && clean(raw.reason, 200);
            if (why && postById(raw.postId))
              reports.push({
                id: clean(raw.id, MAX_ID) ||
                  "report" + (++seq),
                postId: raw.postId,
                author: handle(raw.author) || "",
                reason: why,
                atMs: Math.round(num(raw.atMs) || 0),
                state: inList(["open", "resolved",
                  "dismissed"], raw.state) ? raw.state :
                  "open" });
          });
        if (snap.drafts && typeof snap.drafts === "object")
          Object.keys(snap.drafts).forEach(function (key) {
            if (typeof snap.drafts[key] === "string" &&
                snap.drafts[key])
              drafts[key] = snap.drafts[key]
                .slice(0, MAX_TEXT);
          });
        mutedAuthors = (snap.mutedAuthors instanceof Array ?
          snap.mutedAuthors : []).map(handle)
          .filter(function (h) { return !!h; });
        blockedAuthors = (snap.blockedAuthors instanceof Array ?
          snap.blockedAuthors : []).map(handle)
          .filter(function (h) { return !!h; });
        mutedChannels = (snap.mutedChannels instanceof Array ?
          snap.mutedChannels : []).filter(function (id) {
            return !!channelById(id); });
        if (errors.length) {
          applyState(prior);
          return { ok: false, errors: errors };
        }
        seq = Math.max(seq, Math.round(num(snap.seq) || 0));
        undoStack = []; redoStack = []; dirty = false;
        savedMs = num(snap.savedMs) === null ? null :
          Math.round(snap.savedMs);
        emit("restore", null);
        return { ok: true, errors: [] };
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

    if (opts.channels instanceof Array)
      opts.channels.slice(0, MAX_CHANNELS).forEach(
        function (raw) { model.createChannel(raw); });
    undoStack = []; redoStack = []; dirty = false;
    return model;
  }

  return { createChatFeed: createChatFeed,
    ROLES: ROLES.slice(0), PRESENCE: PRESENCE.slice(0),
    REACTIONS: REACTION_ALLOW.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ChatFeedModel;
if (typeof globalThis !== "undefined")
  globalThis.ChatFeedModel = ChatFeedModel;
