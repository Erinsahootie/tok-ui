// Game quest/inventory model (tok-ui 0.99.91):
// pure JS, ES5, require()s nothing. Single-
// player game state only: no engine, rendering,
// networking, payments or anti-cheat claim --
// the host game reports world events (defeated,
// visited, talked) and paints; the model owns
// the item catalog, stacked inventory with
// weight/slot caps and equipment, quests with
// prerequisites/objectives/rewards granted
// exactly once, character level/XP/currency and
// derived equipment stats, a host-fed shop with
// buy/sell against in-game currency, and
// export. Collect objectives count real
// inventory, so selling the quest item un-readies
// the quest -- no phantom progress.
var GameQuestInventory = (function () {
  var MAX_ITEMS = 512, MAX_QUESTS = 256;
  var MAX_OBJECTIVES = 16, MAX_SLOTS = 128;
  var MAX_HISTORY = 256;
  var KINDS = ["weapon", "armor", "consumable",
    "material", "quest", "key", "misc"];
  var RARITIES = ["common", "uncommon", "rare",
    "epic", "legendary"];
  var SLOTS = ["weapon", "shield", "head", "body",
    "hands", "feet", "ring", "amulet"];
  var OBJECTIVE_KINDS = ["collect", "defeat",
    "visit", "talk", "use"];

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
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(raw) {
    var keys = ["apiKey", "token", "password",
      "secret", "authorization", "cookie",
      "cardNumber", "cvv"];
    for (var i = 0; i < keys.length; i++)
      if (raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null && raw[keys[i]] !== "")
        return keys[i];
    return null;
  }
  // slug: builds a slug id from display text.
  function slug(v) {
    var s = oneLine(v, 64).toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return s;
  }
  // xpForLevel: returns the xp for level.
  function xpForLevel(level) {
    // Total XP to reach `level` (level 1 = 0).
    return 50 * (level - 1) * level;
  }

  // createGameQuestInventory: creates the game quest inventory model
  // with validated state and intents.
  function createGameQuestInventory(opts) {
    opts = isObj(opts) ? opts : {};
    var catalog = [], quests = [], offers = [];
    var inventory = [], equipped = {}, history = [];
    var character = { name: oneLine(opts.name, 40) ||
        "Hero",
      level: 1, xp: 0,
      currency: intIn(opts.currency, 0, 100000000,
        0),
      health: 100, maxHealth: 100,
      mana: 50, maxMana: 50,
      baseStats: { attack: 5, defense: 2,
        speed: 5 },
      capacityGrams: intIn(opts.capacityGrams, 1000,
        10000000, 50000),
      maxSlots: intIn(opts.maxSlots, 1, MAX_SLOTS,
        40) };
    var seq = 0;
    var stats = { questOps: 0, inventoryOps: 0,
      characterOps: 0, shopOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "rpg-invalid", code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findItem: finds the item.
    function findItem(id) {
      var found = null;
      catalog.forEach(function (item) {
        if (item.id === id) found = item;
      });
      return found;
    }
    // findQuest: finds the quest.
    function findQuest(id) {
      var found = null;
      quests.forEach(function (q) {
        if (q.id === id) found = q;
      });
      return found;
    }
    // countOf: counts the of.
    function countOf(itemId) {
      return inventory.reduce(function (n, stack) {
        return n + (stack.itemId === itemId
          ? stack.count : 0);
      }, 0);
    }
    // weightGrams: returns the weight grams.
    function weightGrams() {
      return inventory.reduce(function (n, stack) {
        var item = findItem(stack.itemId);
        return n + (item ? item.weightGrams *
          stack.count : 0);
      }, 0);
    }
    // logHistory: logs the history.
    function logHistory(entry) {
      history.push(entry);
      while (history.length > MAX_HISTORY)
        history.shift();
    }
    // Returns error code or null; all-or-nothing.
    function canAdd(item, count) {
      var room = 0;
      inventory.forEach(function (stack) {
        if (stack.itemId === item.id && item.stackable)
          room += Math.max(0, item.maxStack -
            stack.count);
      });
      var newStacks = 0;
      var left = count - room;
      if (left > 0)
        newStacks = item.stackable
          ? Math.ceil(left / item.maxStack) : left;
      if (inventory.length + newStacks >
          character.maxSlots)
        return "inventory-full";
      if (weightGrams() + item.weightGrams * count >
          character.capacityGrams)
        return "overweight";
      return null;
    }
    // addItems: adds the items.
    function addItems(item, count) {
      var left = count;
      if (item.stackable)
        inventory.forEach(function (stack) {
          if (left <= 0 || stack.itemId !== item.id)
            return;
          var take = Math.min(left,
            item.maxStack - stack.count);
          stack.count += take;
          left -= take;
        });
      while (left > 0) {
        var take2 = item.stackable
          ? Math.min(left, item.maxStack) : 1;
        seq++;
        inventory.push({ stackId: "stack-" + seq,
          itemId: item.id, count: take2,
          durability: item.durability });
        left -= take2;
      }
    }
    // removeItems: removes the items.
    function removeItems(itemId, count) {
      var left = count;
      for (var i = inventory.length - 1; i >= 0 &&
          left > 0; i--) {
        if (inventory[i].itemId !== itemId) continue;
        var take = Math.min(left, inventory[i].count);
        inventory[i].count -= take;
        left -= take;
        if (inventory[i].count <= 0)
          inventory.splice(i, 1);
      }
      return count - left;
    }
    // objectiveProgress: returns the objective progress.
    function objectiveProgress(quest) {
      return quest.objectives.map(function (o) {
        var have = o.kind === "collect"
          ? countOf(o.targetId) : o.count;
        return { kind: o.kind, targetId: o.targetId,
          label: o.label, have: Math.min(have,
            o.required),
          required: o.required,
          done: have >= o.required };
      });
    }
    // questState: returns the quest state.
    function questState(quest) {
      if (quest.state === "completed" ||
          quest.state === "failed")
        return quest.state;
      var locked = quest.prerequisites.some(
        function (id) {
          var pre = findQuest(id);
          return !pre || pre.state !== "completed";
        });
      if (quest.state !== "active")
        return locked ? "locked" : "available";
      var ready = objectiveProgress(quest).every(
        function (o) { return o.done; });
      return ready ? "ready" : "active";
    }
    // questView: returns the quest view.
    function questView(quest) {
      var copy = clone(quest);
      copy.state = questState(quest);
      copy.progress = objectiveProgress(quest);
      return copy;
    }
    // grantXp: grants the xp.
    function grantXp(amount) {
      character.xp += amount;
      var before = character.level;
      while (character.level < 99 &&
          character.xp >= xpForLevel(
            character.level + 1))
        character.level++;
      return character.level - before;
    }

    // questOp: returns the quest op.
    function questOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "define") {
        var title = oneLine(raw.title, 120);
        if (!title || !Array.isArray(raw.objectives) ||
            !raw.objectives.length ||
            raw.objectives.length > MAX_OBJECTIVES)
          return invalid("bad-quest", title, raw.nowMs);
        if (quests.length >= MAX_QUESTS)
          return invalid("too-many-quests", null,
            raw.nowMs);
        var objectives = [];
        for (var i = 0; i < raw.objectives.length;
            i++) {
          var o = isObj(raw.objectives[i])
            ? raw.objectives[i] : {};
          if (OBJECTIVE_KINDS.indexOf(o.kind) < 0 ||
              !slug(o.targetId))
            return invalid("bad-objective:" + i, null,
              raw.nowMs);
          objectives.push({ kind: o.kind,
            targetId: slug(o.targetId),
            label: oneLine(o.label, 120),
            required: intIn(o.required, 1, 10000, 1),
            count: 0 });
        }
        var rewards = isObj(raw.rewards) ? raw.rewards
          : {};
        var rewardItems = Array.isArray(rewards.items)
          ? rewards.items.slice(0, 16).filter(isObj)
              .map(function (r) {
                return { itemId: slug(r.itemId),
                  count: intIn(r.count, 1, 999, 1) };
              }).filter(function (r) {
                return findItem(r.itemId);
              }) : [];
        seq++;
        var quest = { id: slug(raw.id) ||
            ("quest-" + seq),
          title: title,
          giver: oneLine(raw.giver, 80),
          description: oneLine(raw.description, 500),
          prerequisites: Array.isArray(
              raw.prerequisites)
            ? raw.prerequisites.slice(0, 16)
                .map(slug).filter(function (id) {
                  return !!findQuest(id);
                }) : [],
          objectives: objectives,
          rewards: { xp: intIn(rewards.xp, 0,
              1000000, 0),
            currency: intIn(rewards.currency, 0,
              100000000, 0),
            items: rewardItems },
          repeatable: !!raw.repeatable,
          state: "available", completions: 0 };
        if (findQuest(quest.id))
          return invalid("duplicate-quest", quest.id,
            raw.nowMs);
        quests.push(quest);
        stats.questOps++;
        return { ok: true, action: action,
          quest: questView(quest),
          intents: [{ type: "rpg-quest",
            action: action, questId: quest.id,
            state: questState(quest),
            quests: quests.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "accept" || action === "abandon" ||
          action === "event" || action === "turn-in" ||
          action === "fail") {
        var target = findQuest(slug(raw.questId));
        if (!target)
          return invalid("unknown-quest", raw.questId,
            raw.nowMs);
        var state = questState(target);
        var levelsGained = 0;
        if (action === "accept") {
          if (state !== "available")
            return invalid("quest-not-available:" +
              state, target.id, raw.nowMs);
          target.state = "active";
        } else if (action === "abandon") {
          if (state !== "active" && state !== "ready")
            return invalid("quest-not-active", target.id,
              raw.nowMs);
          target.state = "available";
          target.objectives.forEach(function (o) {
            o.count = 0;
          });
        } else if (action === "fail") {
          if (state !== "active" && state !== "ready")
            return invalid("quest-not-active", target.id,
              raw.nowMs);
          target.state = "failed";
        } else if (action === "event") {
          // Host reports the world; collect is
          // inventory-derived and takes no events.
          if (state !== "active" && state !== "ready")
            return invalid("quest-not-active", target.id,
              raw.nowMs);
          if (OBJECTIVE_KINDS.indexOf(raw.kind) < 0 ||
              raw.kind === "collect")
            return invalid("bad-event-kind", raw.kind,
              raw.nowMs);
          var matched = 0;
          target.objectives.forEach(function (o) {
            if (o.kind === raw.kind &&
                o.targetId === slug(raw.targetId)) {
              o.count = Math.min(o.required,
                o.count + intIn(raw.amount, 1, 10000,
                  1));
              matched++;
            }
          });
          if (!matched)
            return invalid("no-matching-objective",
              raw.targetId, raw.nowMs);
        } else { // turn-in
          if (state !== "ready")
            return invalid("quest-not-ready:" + state,
              target.id, raw.nowMs);
          // Check reward room before consuming
          // collect items or granting anything.
          var roomError = null;
          target.rewards.items.forEach(function (r) {
            var item = findItem(r.itemId);
            if (item && !roomError)
              roomError = canAdd(item, r.count);
          });
          if (roomError)
            return invalid(roomError, target.id,
              raw.nowMs);
          target.objectives.forEach(function (o) {
            if (o.kind === "collect" &&
                raw.keepItems !== true)
              removeItems(o.targetId, o.required);
          });
          levelsGained = grantXp(target.rewards.xp);
          character.currency += target.rewards.currency;
          target.rewards.items.forEach(function (r) {
            addItems(findItem(r.itemId), r.count);
          });
          target.completions++;
          logHistory({ kind: "quest-completed",
            questId: target.id, atMs: num(raw.nowMs) });
          if (target.repeatable) {
            target.state = "available";
            target.objectives.forEach(function (o) {
              o.count = 0;
            });
          } else {
            target.state = "completed";
          }
        }
        stats.questOps++;
        return { ok: true, action: action,
          quest: questView(target),
          levelsGained: levelsGained,
          character: characterView(),
          intents: [{ type: "rpg-quest",
            action: action, questId: target.id,
            state: questState(target),
            quests: quests.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "list")
        return invalid("bad-action", action, raw.nowMs);
      var shown = quests.filter(function (q) {
        return !raw.state || questState(q) === raw.state;
      }).map(questView);
      stats.questOps++;
      return { ok: true, action: action,
        quests: shown,
        intents: [{ type: "rpg-quest", action: action,
          questId: null,
          state: raw.state || "all",
          quests: shown.length, atMs: num(raw.nowMs) }] };
    }

    // inventoryView: returns the inventory view.
    function inventoryView() {
      return { stacks: inventory.map(function (s) {
          var item = findItem(s.itemId);
          return { stackId: s.stackId, itemId: s.itemId,
            name: item ? item.name : s.itemId,
            count: s.count, durability: s.durability,
            weightGrams: item ? item.weightGrams *
              s.count : 0 };
        }),
        slotsUsed: inventory.length,
        maxSlots: character.maxSlots,
        weightGrams: weightGrams(),
        capacityGrams: character.capacityGrams,
        equipped: clone(equipped) };
    }
    // inventoryOp: returns the inventory op.
    function inventoryOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "define-item") {
        var name = oneLine(raw.name, 80);
        var id = slug(raw.id || raw.name);
        if (!name || !id)
          return invalid("bad-item", name, raw.nowMs);
        if (findItem(id))
          return invalid("duplicate-item", id,
            raw.nowMs);
        if (catalog.length >= MAX_ITEMS)
          return invalid("too-many-items", null,
            raw.nowMs);
        var kind = KINDS.indexOf(raw.kind) >= 0
          ? raw.kind : "misc";
        var item = { id: id, name: name, kind: kind,
          rarity: RARITIES.indexOf(raw.rarity) >= 0
            ? raw.rarity : "common",
          stackable: raw.stackable !== undefined
            ? !!raw.stackable
            : kind !== "weapon" && kind !== "armor",
          maxStack: intIn(raw.maxStack, 1, 999, 99),
          weightGrams: intIn(raw.weightGrams, 0,
            1000000, 100),
          value: intIn(raw.value, 0, 100000000, 0),
          equipSlot: SLOTS.indexOf(raw.equipSlot) >= 0
            ? raw.equipSlot : null,
          durability: raw.durability === undefined ||
              raw.durability === null ? null
            : intIn(raw.durability, 1, 100000, 100),
          heal: intIn(raw.heal, 0, 100000, 0),
          manaRestore: intIn(raw.manaRestore, 0,
            100000, 0),
          stats: { attack: intIn(isObj(raw.stats)
                ? raw.stats.attack : 0, -1000, 1000, 0),
            defense: intIn(isObj(raw.stats)
                ? raw.stats.defense : 0, -1000, 1000, 0),
            speed: intIn(isObj(raw.stats)
                ? raw.stats.speed : 0, -1000, 1000, 0) },
          questItem: kind === "quest" ||
            !!raw.questItem };
        catalog.push(item);
        stats.inventoryOps++;
        return { ok: true, action: action,
          item: clone(item), inventory: inventoryView(),
          intents: [{ type: "rpg-inventory",
            action: action, itemId: item.id,
            count: countOf(item.id),
            slotsUsed: inventory.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "add" || action === "remove" ||
          action === "use" || action === "equip" ||
          action === "unequip" || action === "sort") {
        if (action === "sort") {
          inventory.sort(function (a, b) {
            var ia = findItem(a.itemId);
            var ib = findItem(b.itemId);
            var ra = ia ? RARITIES.indexOf(ia.rarity)
              : 0;
            var rb = ib ? RARITIES.indexOf(ib.rarity)
              : 0;
            if (rb !== ra) return rb - ra;
            return a.itemId < b.itemId ? -1 : 1;
          });
          stats.inventoryOps++;
          return { ok: true, action: action,
            inventory: inventoryView(),
            intents: [{ type: "rpg-inventory",
              action: action, itemId: null, count: 0,
              slotsUsed: inventory.length,
              atMs: num(raw.nowMs) }] };
        }
        var targetItem = findItem(slug(raw.itemId));
        if (!targetItem)
          return invalid("unknown-item", raw.itemId,
            raw.nowMs);
        var count = intIn(raw.count, 1, 9999, 1);
        if (action === "add") {
          var err = canAdd(targetItem, count);
          if (err) return invalid(err, targetItem.id,
            raw.nowMs);
          addItems(targetItem, count);
        } else if (action === "remove") {
          if (targetItem.questItem &&
              raw.force !== true)
            return invalid("quest-item-protected",
              targetItem.id, raw.nowMs);
          if (countOf(targetItem.id) < count)
            return invalid("not-enough-items",
              targetItem.id, raw.nowMs);
          removeItems(targetItem.id, count);
        } else if (action === "use") {
          if (targetItem.kind !== "consumable")
            return invalid("not-consumable",
              targetItem.id, raw.nowMs);
          if (countOf(targetItem.id) < 1)
            return invalid("not-enough-items",
              targetItem.id, raw.nowMs);
          removeItems(targetItem.id, 1);
          character.health = clamp(character.health +
            targetItem.heal, 0, character.maxHealth);
          character.mana = clamp(character.mana +
            targetItem.manaRestore, 0,
            character.maxMana);
          quests.forEach(function (q) {
            if (questState(q) === "active")
              q.objectives.forEach(function (o) {
                if (o.kind === "use" &&
                    o.targetId === targetItem.id)
                  o.count = Math.min(o.required,
                    o.count + 1);
              });
          });
        } else if (action === "equip") {
          if (!targetItem.equipSlot)
            return invalid("not-equippable",
              targetItem.id, raw.nowMs);
          if (countOf(targetItem.id) < 1)
            return invalid("not-enough-items",
              targetItem.id, raw.nowMs);
          equipped[targetItem.equipSlot] =
            targetItem.id;
        } else { // unequip
          var slot = SLOTS.indexOf(raw.slot) >= 0
            ? raw.slot : targetItem.equipSlot;
          if (!slot || equipped[slot] !== targetItem.id)
            return invalid("not-equipped",
              targetItem.id, raw.nowMs);
          delete equipped[slot];
        }
        stats.inventoryOps++;
        return { ok: true, action: action,
          item: clone(targetItem),
          inventory: inventoryView(),
          character: characterView(),
          intents: [{ type: "rpg-inventory",
            action: action, itemId: targetItem.id,
            count: countOf(targetItem.id),
            slotsUsed: inventory.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "catalog") {
        stats.inventoryOps++;
        return { ok: true, action: action,
          catalog: clone(catalog),
          intents: [{ type: "rpg-inventory",
            action: action, itemId: null,
            count: catalog.length,
            slotsUsed: inventory.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "list")
        return invalid("bad-action", action, raw.nowMs);
      stats.inventoryOps++;
      return { ok: true, action: action,
        inventory: inventoryView(),
        intents: [{ type: "rpg-inventory",
          action: action, itemId: null,
          count: inventory.reduce(function (n, s) {
            return n + s.count;
          }, 0),
          slotsUsed: inventory.length,
          atMs: num(raw.nowMs) }] };
    }

    // derivedStats: returns the derived stats.
    function derivedStats() {
      var out = clone(character.baseStats);
      Object.keys(equipped).forEach(function (slot) {
        var item = findItem(equipped[slot]);
        if (!item) return;
        out.attack += item.stats.attack;
        out.defense += item.stats.defense;
        out.speed += item.stats.speed;
      });
      return out;
    }
    // characterView: returns the character view.
    function characterView() {
      return { name: character.name,
        level: character.level, xp: character.xp,
        xpForNextLevel: character.level >= 99 ? null
          : xpForLevel(character.level + 1),
        currency: character.currency,
        health: character.health,
        maxHealth: character.maxHealth,
        mana: character.mana, maxMana: character.maxMana,
        stats: derivedStats(),
        questsCompleted: quests.filter(function (q) {
          return q.state === "completed";
        }).length,
        questsActive: quests.filter(function (q) {
          var s = questState(q);
          return s === "active" || s === "ready";
        }).length };
    }
    // characterOp: returns the character op.
    function characterOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "view";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var levelsGained = 0;
      if (action === "rename") {
        var name = oneLine(raw.name, 40);
        if (!name) return invalid("bad-name", null,
          raw.nowMs);
        character.name = name;
      } else if (action === "grant-xp") {
        // Host award (combat etc.); amount stated.
        var amount = intIn(raw.amount, 0, 1000000,
          -1);
        if (amount < 0)
          return invalid("bad-amount", null, raw.nowMs);
        levelsGained = grantXp(amount);
      } else if (action === "damage" ||
          action === "heal" || action === "spend-mana" ||
          action === "restore") {
        var n = intIn(raw.amount, 0, 100000, -1);
        if (n < 0) return invalid("bad-amount", null,
          raw.nowMs);
        if (action === "damage")
          character.health = clamp(character.health -
            n, 0, character.maxHealth);
        else if (action === "heal")
          character.health = clamp(character.health +
            n, 0, character.maxHealth);
        else if (action === "spend-mana") {
          if (character.mana < n)
            return invalid("not-enough-mana", null,
              raw.nowMs);
          character.mana -= n;
        } else {
          character.health = character.maxHealth;
          character.mana = character.maxMana;
        }
      } else if (action === "set-capacity") {
        character.capacityGrams = intIn(
          raw.capacityGrams, 1000, 10000000,
          character.capacityGrams);
        character.maxSlots = intIn(raw.maxSlots, 1,
          MAX_SLOTS, character.maxSlots);
      } else if (action !== "view") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.characterOps++;
      return { ok: true, action: action,
        character: characterView(),
        levelsGained: levelsGained,
        intents: [{ type: "rpg-character",
          action: action, level: character.level,
          xp: character.xp,
          currency: character.currency,
          atMs: num(raw.nowMs) }] };
    }

    // shopOp: returns the shop op.
    function shopOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "set-offers") {
        if (!Array.isArray(raw.offers) ||
            raw.offers.length > 128)
          return invalid("bad-offers", null, raw.nowMs);
        offers = raw.offers.filter(isObj).map(
          function (o) {
            var item = findItem(slug(o.itemId));
            if (!item) return null;
            return { itemId: item.id,
              price: intIn(o.price, 0, 100000000,
                item.value),
              stock: o.stock === null ||
                  o.stock === undefined ? null
                : intIn(o.stock, 0, 9999, 0) };
          }).filter(function (o) { return !!o; });
      } else if (action === "buy" ||
          action === "sell") {
        var item2 = findItem(slug(raw.itemId));
        if (!item2)
          return invalid("unknown-item", raw.itemId,
            raw.nowMs);
        var count = intIn(raw.count, 1, 999, 1);
        if (action === "buy") {
          var offer = null;
          offers.forEach(function (o) {
            if (o.itemId === item2.id) offer = o;
          });
          if (!offer)
            return invalid("not-for-sale", item2.id,
              raw.nowMs);
          if (offer.stock !== null &&
              offer.stock < count)
            return invalid("out-of-stock", item2.id,
              raw.nowMs);
          var cost = offer.price * count;
          if (character.currency < cost)
            return invalid("not-enough-currency",
              item2.id, raw.nowMs);
          var err = canAdd(item2, count);
          if (err) return invalid(err, item2.id,
            raw.nowMs);
          character.currency -= cost;
          if (offer.stock !== null)
            offer.stock -= count;
          addItems(item2, count);
          logHistory({ kind: "buy", itemId: item2.id,
            count: count, cost: cost,
            atMs: num(raw.nowMs) });
        } else {
          if (item2.questItem)
            return invalid("quest-item-protected",
              item2.id, raw.nowMs);
          if (countOf(item2.id) < count)
            return invalid("not-enough-items",
              item2.id, raw.nowMs);
          // Sell at half value, stated plainly.
          var proceeds = Math.floor(item2.value / 2) *
            count;
          removeItems(item2.id, count);
          character.currency += proceeds;
          logHistory({ kind: "sell", itemId: item2.id,
            count: count, proceeds: proceeds,
            atMs: num(raw.nowMs) });
        }
        stats.shopOps++;
        return { ok: true, action: action,
          offers: clone(offers),
          inventory: inventoryView(),
          character: characterView(),
          intents: [{ type: "rpg-shop", action: action,
            itemId: item2.id, count: count,
            currency: character.currency,
            atMs: num(raw.nowMs) }] };
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.shopOps++;
      return { ok: true, action: action,
        offers: offers.map(function (o) {
          var item = findItem(o.itemId);
          return { itemId: o.itemId,
            name: item ? item.name : o.itemId,
            price: o.price, stock: o.stock,
            affordable: character.currency >= o.price };
        }),
        currency: character.currency,
        intents: [{ type: "rpg-shop", action: action,
          itemId: null, count: offers.length,
          currency: character.currency,
          atMs: num(raw.nowMs) }] };
    }

    // exportGame: exports the game.
    function exportGame(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "summary";
      var text;
      if (format === "summary") {
        var c = characterView();
        text = c.name + " level " + c.level + " (" +
          c.xp + " xp), " + c.currency +
          " currency, " + c.questsCompleted +
          " quests completed, " + c.questsActive +
          " active, " + inventory.length +
          " stacks (" + weightGrams() + "g)\n";
      } else if (format === "csv") {
        text = "item,count,weight_grams\n" +
          inventory.map(function (s) {
            var item = findItem(s.itemId);
            return [s.itemId, s.count,
              item ? item.weightGrams * s.count : 0]
              .join(",");
          }).join("\n") + (inventory.length ? "\n" : "");
      } else if (format === "json") {
        text = JSON.stringify({ character:
            characterView(),
          catalog: catalog, quests: quests.map(
            questView),
          inventory: inventoryView(), offers: offers },
          null, 2) + "\n";
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      stats.exports++;
      return { ok: true, format: format, text: text,
        intents: [{ type: "rpg-export", format: format,
          quests: quests.length,
          stacks: inventory.length,
          length: text.length, atMs: num(raw.nowMs) }] };
    }

    return {
      questOp: questOp, inventoryOp: inventoryOp,
      characterOp: characterOp, shopOp: shopOp,
      exportGame: exportGame,
      // view: builds the read-only view of the current state.
      // UI: game quest inventory surface descriptor/view.
      view: function () {
        return { character: characterView(),
          catalog: catalog.length, quests: quests.length,
          inventory: inventoryView(),
          offers: offers.length,
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: game quest inventory surface descriptor/view.
      descriptor: function () {
        var c = characterView();
        return { kind: "panel",
          id: "game-quest-inventory",
          children: [{ kind: "col", children: [
            { kind: "label", label: c.name +
              " Lv" + c.level + ", " + c.questsActive +
              " quests active, " + inventory.length +
              " stacks" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, catalog: clone(catalog),
          quests: clone(quests),
          inventory: clone(inventory),
          equipped: clone(equipped),
          offers: clone(offers), history: clone(history),
          character: clone(character), seq: seq,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || !Array.isArray(snap.catalog) ||
            snap.catalog.length > MAX_ITEMS ||
            !Array.isArray(snap.quests) ||
            snap.quests.length > MAX_QUESTS ||
            !Array.isArray(snap.inventory) ||
            snap.inventory.length > MAX_SLOTS)
          return { ok: false, error: "bad-snapshot" };
        catalog = clone(snap.catalog.filter(isObj));
        quests = clone(snap.quests.filter(isObj));
        inventory = snap.inventory.filter(isObj).map(
          function (s) {
            return { stackId: oneLine(s.stackId, 64),
              itemId: slug(s.itemId),
              count: intIn(s.count, 1, 9999, 1),
              durability: s.durability === null ||
                  s.durability === undefined ? null
                : intIn(s.durability, 0, 100000, 0) };
          }).filter(function (s) {
            return s.stackId && findItem(s.itemId);
          });
        equipped = {};
        if (isObj(snap.equipped))
          SLOTS.forEach(function (slot) {
            var id = slug(snap.equipped[slot]);
            if (id && findItem(id)) equipped[slot] = id;
          });
        offers = Array.isArray(snap.offers)
          ? clone(snap.offers.slice(0, 128)) : [];
        history = Array.isArray(snap.history)
          ? clone(snap.history.slice(-MAX_HISTORY))
          : [];
        if (isObj(snap.character)) {
          character.name = oneLine(snap.character.name,
            40) || "Hero";
          character.level = intIn(snap.character.level,
            1, 99, 1);
          character.xp = intIn(snap.character.xp, 0,
            100000000, 0);
          character.currency = intIn(
            snap.character.currency, 0, 100000000, 0);
          character.maxHealth = intIn(
            snap.character.maxHealth, 1, 100000, 100);
          character.health = clamp(intIn(
            snap.character.health, 0, 100000, 100), 0,
            character.maxHealth);
          character.maxMana = intIn(
            snap.character.maxMana, 0, 100000, 50);
          character.mana = clamp(intIn(
            snap.character.mana, 0, 100000, 50), 0,
            character.maxMana);
          if (isObj(snap.character.baseStats))
            character.baseStats = {
              attack: intIn(
                snap.character.baseStats.attack, -1000,
                1000, 5),
              defense: intIn(
                snap.character.baseStats.defense, -1000,
                1000, 2),
              speed: intIn(
                snap.character.baseStats.speed, -1000,
                1000, 5) };
          character.capacityGrams = intIn(
            snap.character.capacityGrams, 1000,
            10000000, 50000);
          character.maxSlots = intIn(
            snap.character.maxSlots, 1, MAX_SLOTS, 40);
        }
        seq = Math.max(0, Math.floor(num(snap.seq) ||
          0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, catalog: catalog.length,
          quests: quests.length,
          stacks: inventory.length,
          level: character.level };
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
  return { createGameQuestInventory:
      createGameQuestInventory,
    xpForLevel: xpForLevel };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = GameQuestInventory;
if (typeof globalThis !== "undefined")
  globalThis.GameQuestInventory =
    GameQuestInventory;
