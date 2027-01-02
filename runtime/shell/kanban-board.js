// Kanban board model (tok-ui 0.99.49): pure JS,
// ES5, require()s nothing. Boards as data: capped
// columns with WIP limits, cards with priority,
// labels, assignees, due time and points, drag
// preview apart from the committed move, keyboard
// moves, archive, and a transient filter. The host
// paints and persists; this model only decides
// where a card may land. Drag and filter state
// never snapshot.
var KanbanBoard = (function () {
  var MAX_BOARDS = 8, MAX_COLUMNS = 12;
  var MAX_CARDS = 500, MAX_LABELS = 8;
  var MAX_ASSIGNEES = 8;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var PRIORITIES = { low: 1, normal: 1, high: 1,
    urgent: 1 };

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
  // cleanList: returns a cleaned, capped text list.
  function cleanList(raw, cap, slug) {
    if (raw === undefined) return [];
    if (!Array.isArray(raw) || raw.length > cap * 4)
      return null;
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var v = cleanText(raw[i], 48);
      if (slug) v = v.toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      if (v && out.indexOf(v) < 0) out.push(v);
      if (out.length > cap) return null;
    }
    return out;
  }

  // createKanbanBoard: creates the kanban board model with validated
  // state and intents.
  function createKanbanBoard(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var boards = [];
    var boardById = Object.create(null);
    var stats = { added: 0, moves: 0, blocked: 0,
      updates: 0, removed: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "kanban-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // columnOf: returns the column of.
    function columnOf(board, columnId) {
      var found = null;
      board.columns.forEach(function (c) {
        if (c.id === columnId) found = c;
      });
      return found;
    }
    // cardOf: returns the card of.
    function cardOf(board, cardId) {
      var found = null;
      board.cards.forEach(function (c) {
        if (c.id === cardId) found = c;
      });
      return found;
    }
    // liveCards: returns the live cards.
    function liveCards(board, columnId) {
      return board.cards.filter(function (c) {
        return !c.archived &&
          c.columnId === columnId;
      });
    }
    // cleanColumns: returns the clean columns.
    function cleanColumns(raw) {
      if (!Array.isArray(raw) || !raw.length ||
          raw.length > MAX_COLUMNS) return null;
      var out = [], seen = Object.create(null);
      for (var i = 0; i < raw.length; i++) {
        var c = raw[i];
        if (!isObj(c) || !ID_RE.test(c.id || "") ||
            seen[c.id]) return null;
        seen[c.id] = true;
        var wip = c.wipLimit === null ||
            c.wipLimit === undefined ? null
          : num(c.wipLimit);
        if (wip !== null &&
            (wip < 1 || wip > MAX_CARDS ||
             Math.floor(wip) !== wip)) return null;
        out.push({ id: c.id,
          label: cleanText(c.label, 64) || c.id,
          wipLimit: wip,
          collapsed: !!c.collapsed });
      }
      return out;
    }
    // cleanCard: returns the clean card.
    function cleanCard(board, raw, existing) {
      raw = isObj(raw) ? raw : {};
      var base = existing || {};
      var id = raw.id !== undefined ? raw.id : base.id;
      var columnId = raw.columnId !== undefined
        ? raw.columnId : base.columnId;
      var title = raw.title !== undefined
        ? cleanText(raw.title, 160) : base.title;
      var priority = raw.priority !== undefined
        ? raw.priority : base.priority || "normal";
      var labels = raw.labels !== undefined
        ? cleanList(raw.labels, MAX_LABELS, true)
        : base.labels || [];
      var assignees = raw.assignees !== undefined
        ? cleanList(raw.assignees, MAX_ASSIGNEES,
            false)
        : base.assignees || [];
      var dueMs = raw.dueMs !== undefined
        ? raw.dueMs : base.dueMs;
      var points = raw.points !== undefined
        ? raw.points : base.points;
      if (!ID_RE.test(id || "") || !title ||
          !columnOf(board, columnId) ||
          !PRIORITIES[priority] || !labels ||
          !assignees ||
          (dueMs !== null && dueMs !== undefined &&
           num(dueMs) === null) ||
          (points !== null && points !== undefined &&
           (num(points) === null || points < 0 ||
            points > 100)))
        return null;
      return { id: id, columnId: columnId,
        title: title, priority: priority,
        labels: labels, assignees: assignees,
        dueMs: dueMs === undefined ? null : dueMs,
        points: points === undefined ? null : points,
        archived: existing ? !!existing.archived
          : !!raw.archived };
    }
    // defineBoard: returns the define board.
    function defineBoard(raw) {
      raw = isObj(raw) ? raw : {};
      var columns = cleanColumns(raw.columns);
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0) || !columns)
        return invalid("bad-board", raw.id, raw.nowMs);
      if (!boardById[raw.id] &&
          boards.length >= MAX_BOARDS)
        return invalid("boards-full", raw.id,
          raw.nowMs);
      var board = { id: raw.id,
        label: cleanText(raw.label, 64) || raw.id,
        columns: columns, cards: [],
        drag: null, filter: null };
      var cards = Array.isArray(raw.cards)
        ? raw.cards : [];
      if (cards.length > MAX_CARDS)
        return invalid("bad-board", raw.id, raw.nowMs);
      for (var i = 0; i < cards.length; i++) {
        var card = cleanCard(board, cards[i], null);
        if (!card || cardOf(board, card.id))
          return invalid("bad-card",
            isObj(cards[i]) ? cards[i].id : null,
            raw.nowMs);
        board.cards.push(card);
      }
      if (boardById[board.id]) {
        for (var j = 0; j < boards.length; j++)
          if (boards[j].id === board.id)
            boards[j] = board;
      } else boards.push(board);
      boardById[board.id] = board;
      return { ok: true, id: board.id,
        cards: board.cards.length, intents: [] };
    }
    // wipFull: returns the wip full.
    function wipFull(board, column, movingId) {
      if (column.wipLimit === null) return false;
      var count = liveCards(board, column.id)
        .filter(function (c) {
          return c.id !== movingId;
        }).length;
      return count >= column.wipLimit;
    }
    // addCard: adds the card.
    function addCard(raw) {
      raw = isObj(raw) ? raw : {};
      var board = boardById[raw.boardId];
      if (!board || hasSecret(raw, 0))
        return invalid("bad-board", raw.boardId,
          raw.nowMs);
      var card = cleanCard(board, raw, null);
      if (!card || cardOf(board, card.id))
        return invalid("bad-card", raw.id, raw.nowMs);
      if (board.cards.length >= MAX_CARDS)
        return invalid("cards-full", raw.id,
          raw.nowMs);
      var column = columnOf(board, card.columnId);
      if (!card.archived &&
          wipFull(board, column, null)) {
        stats.blocked++;
        return { ok: false, blocked: true,
          error: "wip-limit", id: card.id,
          columnId: column.id,
          intents: [{ type: "kanban-card-add",
            boardId: board.id, cardId: card.id,
            columnId: column.id, blocked: true,
            reason: "wip-limit",
            count: liveCards(board, column.id).length,
            wipLimit: column.wipLimit,
            atMs: num(raw.nowMs) }] };
      }
      var at = num(raw.index) === null
        ? board.cards.length
        : clamp(Math.floor(raw.index), 0,
            board.cards.length);
      board.cards.splice(at, 0, card);
      stats.added++;
      return { ok: true, boardId: board.id,
        cardId: card.id, columnId: card.columnId,
        intents: [{ type: "kanban-card-add",
          boardId: board.id, cardId: card.id,
          columnId: card.columnId, blocked: false,
          reason: null,
          count: liveCards(board, column.id).length,
          wipLimit: column.wipLimit,
          atMs: num(raw.nowMs) }] };
    }
    // Reorder is by position in the board card list;
    // a column view is that list filtered, so index
    // means index within the target column.
    function moveCard(raw) {
      raw = isObj(raw) ? raw : {};
      var board = boardById[raw.boardId];
      var card = board ? cardOf(board, raw.cardId)
        : null;
      var to = board
        ? columnOf(board, raw.toColumnId) : null;
      if (!board || !card || card.archived || !to)
        return invalid("bad-move", raw.cardId,
          raw.nowMs);
      var from = card.columnId;
      if (from !== to.id &&
          wipFull(board, to, card.id)) {
        stats.blocked++;
        return { ok: false, blocked: true,
          error: "wip-limit", cardId: card.id,
          fromColumnId: from, toColumnId: to.id,
          intents: [{ type: "kanban-card-move",
            boardId: board.id, cardId: card.id,
            fromColumnId: from, toColumnId: to.id,
            index: liveCards(board, from)
              .indexOf(card),
            blocked: true, reason: "wip-limit",
            via: raw.via || "program",
            atMs: num(raw.nowMs) }] };
      }
      board.cards.splice(board.cards.indexOf(card), 1);
      card.columnId = to.id;
      var siblings = liveCards(board, to.id);
      var index = num(raw.toIndex) === null
        ? siblings.length
        : clamp(Math.floor(raw.toIndex), 0,
            siblings.length);
      var anchor = siblings[index];
      if (anchor)
        board.cards.splice(
          board.cards.indexOf(anchor), 0, card);
      else board.cards.push(card);
      stats.moves++;
      return { ok: true, boardId: board.id,
        cardId: card.id, fromColumnId: from,
        toColumnId: to.id, index: index,
        intents: [{ type: "kanban-card-move",
          boardId: board.id, cardId: card.id,
          fromColumnId: from, toColumnId: to.id,
          index: index, blocked: false, reason: null,
          via: raw.via || "program",
          atMs: num(raw.nowMs) }] };
    }
    // keyCard: returns the key card.
    function keyCard(raw) {
      raw = isObj(raw) ? raw : {};
      var board = boardById[raw.boardId];
      var card = board ? cardOf(board, raw.cardId)
        : null;
      if (!board || !card || card.archived)
        return invalid("bad-move", raw.cardId,
          raw.nowMs);
      var colAt = -1;
      board.columns.forEach(function (c, i) {
        if (c.id === card.columnId) colAt = i;
      });
      var index = liveCards(board, card.columnId)
        .indexOf(card);
      if (raw.key === "left" || raw.key === "right") {
        var next = board.columns[colAt +
          (raw.key === "left" ? -1 : 1)];
        if (!next) return { ok: true, moved: false,
          cardId: card.id, intents: [] };
        return moveCard({ boardId: board.id,
          cardId: card.id, toColumnId: next.id,
          toIndex: index, via: "keyboard",
          nowMs: raw.nowMs });
      }
      if (raw.key === "up" || raw.key === "down") {
        var toIndex = index +
          (raw.key === "up" ? -1 : 1);
        var count = liveCards(board,
          card.columnId).length;
        if (toIndex < 0 || toIndex >= count)
          return { ok: true, moved: false,
            cardId: card.id, intents: [] };
        return moveCard({ boardId: board.id,
          cardId: card.id,
          toColumnId: card.columnId,
          toIndex: toIndex, via: "keyboard",
          nowMs: raw.nowMs });
      }
      return invalid("bad-key", raw.key, raw.nowMs);
    }
    // beginDrag: begins the drag.
    function beginDrag(raw) {
      raw = isObj(raw) ? raw : {};
      var board = boardById[raw.boardId];
      var card = board ? cardOf(board, raw.cardId)
        : null;
      if (!board || !card || card.archived)
        return invalid("bad-move", raw.cardId,
          raw.nowMs);
      board.drag = { cardId: card.id,
        fromColumnId: card.columnId,
        toColumnId: card.columnId,
        toIndex: liveCards(board, card.columnId)
          .indexOf(card) };
      return { ok: true, boardId: board.id,
        drag: clone(board.drag), intents: [] };
    }
    // updateDrag: updates the drag.
    function updateDrag(raw) {
      raw = isObj(raw) ? raw : {};
      var board = boardById[raw.boardId];
      if (!board || !board.drag ||
          !columnOf(board, raw.toColumnId))
        return invalid("bad-move", raw.toColumnId,
          raw.nowMs);
      board.drag.toColumnId = raw.toColumnId;
      if (num(raw.toIndex) !== null)
        board.drag.toIndex = Math.max(0,
          Math.floor(raw.toIndex));
      var to = columnOf(board, raw.toColumnId);
      return { ok: true, boardId: board.id,
        drag: clone(board.drag),
        wouldBlock: board.drag.fromColumnId !==
            to.id &&
          wipFull(board, to, board.drag.cardId),
        intents: [] };
    }
    // dropCard: handles dropping the card.
    function dropCard(raw) {
      raw = isObj(raw) ? raw : {};
      var board = boardById[raw.boardId];
      if (!board || !board.drag)
        return invalid("bad-move", raw.boardId,
          raw.nowMs);
      var drag = board.drag;
      board.drag = null;
      return moveCard({ boardId: board.id,
        cardId: drag.cardId,
        toColumnId: raw.toColumnId ||
          drag.toColumnId,
        toIndex: num(raw.toIndex) === null
          ? drag.toIndex : raw.toIndex,
        via: "drag", nowMs: raw.nowMs });
    }
    // cancelDrag: cancels the drag.
    function cancelDrag(raw) {
      raw = isObj(raw) ? raw : {};
      var board = boardById[raw.boardId];
      if (!board)
        return invalid("bad-board", raw.boardId,
          raw.nowMs);
      var had = !!board.drag;
      board.drag = null;
      return { ok: true, boardId: board.id,
        cancelled: had, intents: [] };
    }
    // updateCard: updates the card.
    function updateCard(raw) {
      raw = isObj(raw) ? raw : {};
      var board = boardById[raw.boardId];
      var card = board ? cardOf(board, raw.cardId)
        : null;
      if (!board || !card || hasSecret(raw, 0))
        return invalid("bad-card", raw.cardId,
          raw.nowMs);
      var patch = clone(raw);
      patch.id = card.id;
      patch.columnId = card.columnId;
      var next = cleanCard(board, patch, card);
      if (!next)
        return invalid("bad-card", raw.cardId,
          raw.nowMs);
      board.cards[board.cards.indexOf(card)] = next;
      stats.updates++;
      return { ok: true, boardId: board.id,
        cardId: next.id,
        intents: [{ type: "kanban-card-update",
          boardId: board.id, cardId: next.id,
          columnId: next.columnId,
          title: next.title,
          priority: next.priority,
          atMs: num(raw.nowMs) }] };
    }
    // removeCard: removes the card.
    function removeCard(raw) {
      raw = isObj(raw) ? raw : {};
      var board = boardById[raw.boardId];
      var card = board ? cardOf(board, raw.cardId)
        : null;
      var action = raw.action === "archive" ||
          raw.action === "restore" ? raw.action
        : "remove";
      if (!board || !card)
        return invalid("bad-card", raw.cardId,
          raw.nowMs);
      if (action === "remove")
        board.cards.splice(
          board.cards.indexOf(card), 1);
      else card.archived = action === "archive";
      stats.removed++;
      return { ok: true, boardId: board.id,
        cardId: card.id, action: action,
        intents: [{ type: "kanban-card-remove",
          boardId: board.id, cardId: card.id,
          columnId: card.columnId, action: action,
          atMs: num(raw.nowMs) }] };
    }
    // updateColumn: updates the column.
    function updateColumn(raw) {
      raw = isObj(raw) ? raw : {};
      var board = boardById[raw.boardId];
      if (!board)
        return invalid("bad-board", raw.boardId,
          raw.nowMs);
      var action = raw.action || "collapse";
      var column = columnOf(board, raw.columnId);
      if (action === "add") {
        var cols = cleanColumns([raw.column || raw]);
        if (!cols || columnOf(board, cols[0].id) ||
            board.columns.length >= MAX_COLUMNS)
          return invalid("bad-column", raw.columnId,
            raw.nowMs);
        column = cols[0];
        board.columns.push(column);
      } else if (!column) {
        return invalid("bad-column", raw.columnId,
          raw.nowMs);
      } else if (action === "collapse" ||
          action === "expand") {
        column.collapsed = action === "collapse";
      } else if (action === "rename") {
        var label = cleanText(raw.label, 64);
        if (!label)
          return invalid("bad-column", raw.columnId,
            raw.nowMs);
        column.label = label;
      } else if (action === "set-wip") {
        var wip = raw.wipLimit === null ? null
          : num(raw.wipLimit);
        if (wip !== null && (wip < 1 ||
            Math.floor(wip) !== wip))
          return invalid("bad-column", raw.columnId,
            raw.nowMs);
        column.wipLimit = wip;
      } else if (action === "remove") {
        if (board.columns.length <= 1 ||
            liveCards(board, column.id).length)
          return invalid("bad-column", raw.columnId,
            raw.nowMs);
        board.columns.splice(
          board.columns.indexOf(column), 1);
      } else {
        return invalid("bad-column", raw.action,
          raw.nowMs);
      }
      return { ok: true, boardId: board.id,
        columnId: column.id, action: action,
        intents: [{ type: "kanban-column",
          boardId: board.id, columnId: column.id,
          action: action, label: column.label,
          wipLimit: column.wipLimit,
          collapsed: column.collapsed,
          count: liveCards(board, column.id).length,
          atMs: num(raw.nowMs) }] };
    }
    // setFilter: sets the active filter.
    function setFilter(raw) {
      raw = isObj(raw) ? raw : {};
      var board = boardById[raw.boardId];
      if (!board)
        return invalid("bad-board", raw.boardId,
          raw.nowMs);
      board.filter = raw.clear ? null : {
        query: cleanText(raw.query, 128)
          .toLowerCase(),
        label: cleanText(raw.label, 48)
          .toLowerCase(),
        assignee: cleanText(raw.assignee, 48) };
      return { ok: true, boardId: board.id,
        filter: clone(board.filter), intents: [] };
    }
    // matches: reports whether an entry matches a query.
    function matches(board, card) {
      var f = board.filter;
      if (!f) return true;
      if (f.query && card.title.toLowerCase()
          .indexOf(f.query) < 0) return false;
      if (f.label && card.labels.indexOf(f.label) < 0)
        return false;
      if (f.assignee &&
          card.assignees.indexOf(f.assignee) < 0)
        return false;
      return true;
    }
    // cardView: returns the card view.
    function cardView(card, nowMs) {
      return { id: card.id, columnId: card.columnId,
        title: card.title, priority: card.priority,
        labels: card.labels.slice(),
        assignees: card.assignees.slice(),
        dueMs: card.dueMs, points: card.points,
        archived: card.archived,
        overdue: card.dueMs !== null &&
          num(nowMs) !== null && card.dueMs < nowMs };
    }
    // boardView: returns the board view.
    function boardView(board, nowMs) {
      var columns = board.columns.map(function (c) {
        var all = liveCards(board, c.id);
        var shown = all.filter(function (card) {
          return matches(board, card);
        });
        return { id: c.id, label: c.label,
          wipLimit: c.wipLimit,
          collapsed: c.collapsed,
          count: all.length,
          shownCount: shown.length,
          overWip: c.wipLimit !== null &&
            all.length > c.wipLimit,
          full: c.wipLimit !== null &&
            all.length >= c.wipLimit,
          cards: c.collapsed ? [] : shown.map(
            function (card) {
              return cardView(card, nowMs);
            }) };
      });
      return { id: board.id, label: board.label,
        columns: columns,
        totalCards: board.cards.filter(
          function (c) { return !c.archived; })
          .length,
        archivedCount: board.cards.filter(
          function (c) { return c.archived; })
          .length,
        filter: clone(board.filter),
        drag: clone(board.drag) };
    }

    (Array.isArray(opts.boards) ? opts.boards : [])
      .forEach(defineBoard);

    // view: builds the read-only view of the current state.
    // UI: kanban board surface descriptor/view.
    function view(nowMs) {
      return { boards: boards.map(function (b) {
          return boardView(b, nowMs);
        }), stats: clone(stats) };
    }
    return {
      defineBoard: defineBoard, addCard: addCard,
      moveCard: moveCard, keyCard: keyCard,
      beginDrag: beginDrag, updateDrag: updateDrag,
      dropCard: dropCard, cancelDrag: cancelDrag,
      updateCard: updateCard,
      removeCard: removeCard,
      updateColumn: updateColumn,
      setFilter: setFilter, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: kanban board surface descriptor/view.
      descriptor: function () {
        var kids = [];
        view().boards.forEach(function (b) {
          kids.push({ kind: "label",
            label: b.label + ": " + b.totalCards +
              " cards" });
          b.columns.slice(0, 12).forEach(
            function (c) {
              kids.push({ kind: "button",
                id: "column:" + b.id + ":" + c.id,
                label: c.label + " (" + c.count +
                  (c.wipLimit === null ? ""
                    : "/" + c.wipLimit) + ")",
                icon: "star", ghost: true });
            });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No kanban boards" });
        return { kind: "panel", id: "kanban-board",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          boards: boards.map(function (b) {
            return { id: b.id, label: b.label,
              columns: clone(b.columns),
              cards: clone(b.cards) };
          }), stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.boards))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createKanbanBoard();
        snap.boards.slice(0, MAX_BOARDS)
          .forEach(function (b) {
            if (isObj(b)) fresh.defineBoard(b);
          });
        var fs = fresh.snapshot();
        boards = [];
        boardById = Object.create(null);
        fs.boards.forEach(function (b) {
          defineBoard(b);
        });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, boards: boards.length };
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
  return { createKanbanBoard: createKanbanBoard };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = KanbanBoard;
if (typeof globalThis !== "undefined")
  globalThis.KanbanBoard = KanbanBoard;
