// Finance/budget model (rustos UI R28): pure JS,
// ES5. Accounts, transactions (integer cents only --
// money never floats), category budgets, recurring
// bills, savings goals and a host import/sync seam.
// No bank or service claim: the host imports rows
// (importTransactions, deduped by externalId) and
// answers {type:"finance-sync"} intents. Fixed UTC
// offset months, no DST. Caller time, validation
// never throws, caps explicit.
var FinanceBudgetModel = (function () {
  var MAX_ACCOUNTS = 64, MAX_TXNS = 5000;
  var MAX_BUDGETS = 64, MAX_RECURRING = 128;
  var MAX_GOALS = 64, MAX_SPLITS = 8, MAX_TAGS = 16;
  var MAX_ID = 64, MAX_NAME = 120, MAX_TEXT = 300;
  var MAX_CENTS = 100000000000; // 1e9 major units
  var DAY = 86400000;
  var ACCOUNT_KINDS = ["checking", "savings", "cash",
    "credit", "investment", "other"];
  var CATEGORIES = ["housing", "food", "transport",
    "utilities", "health", "entertainment", "shopping",
    "income", "transfer", "fees", "other"];

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x1f\x7f]/g, "")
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
  // pad: zero-pads a number to two digits.
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  // monthKey: returns the month key.
  function monthKey(epochMs, offsetMin) {
    var d = new Date(epochMs + offsetMin * 60000);
    return d.getUTCFullYear() + "-" +
      pad(d.getUTCMonth() + 1);
  }
  // monthStartMs: returns the month start ms.
  function monthStartMs(key, offsetMin) {
    var m = /^(\d{4})-(\d{2})$/.exec(key || "");
    if (!m || +m[2] < 1 || +m[2] > 12) return null;
    return Date.UTC(+m[1], +m[2] - 1, 1) -
      offsetMin * 60000;
  }
  // shiftMonth: returns the shift month.
  function shiftMonth(key, delta) {
    var m = /^(\d{4})-(\d{2})$/.exec(key || "");
    if (!m) return null;
    // total: returns the total.
    var total = (+m[1]) * 12 + (+m[2] - 1) + delta;
    var year = Math.floor(total / 12);
    return year + "-" + pad(total - year * 12 + 1);
  }
  // daysInMonth: returns the days in month.
  function daysInMonth(key) {
    var m = /^(\d{4})-(\d{2})$/.exec(key || "");
    if (!m) return 30;
    return new Date(Date.UTC(+m[1], +m[2], 0))
      .getUTCDate();
  }
  // Integer cents -> "USD 1,234.56" / "-USD 12.00".
  function formatMoney(cents, currency) {
    var c = Math.round(num(cents) || 0);
    var sign = c < 0 ? "-" : "";
    var abs = Math.abs(c);
    var major = String(Math.floor(abs / 100));
    var grouped = "";
    while (major.length > 3) {
      grouped = "," + major.slice(-3) + grouped;
      major = major.slice(0, -3);
    }
    return sign + (currency || "USD") + " " + major +
      grouped + "." + pad(abs % 100);
  }
  // "12.34" / "-7" / "1,234.5" -> cents, or null.
  // String math only; a third decimal is refused, not
  // silently rounded.
  function parseMoney(text) {
    var s = clean(text, 32);
    if (!s) return null;
    s = s.replace(/,/g, "").replace(/^\$/, "");
    var m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(s);
    if (!m) return null;
    // cents: returns the cents.
    var cents = (+m[2]) * 100 +
      (m[3] ? +((m[3] + "0").slice(0, 2)) : 0);
    if (cents > MAX_CENTS) return null;
    return m[1] === "-" ? -cents : cents;
  }
  // cleanTags: returns a cleaned, capped tag list.
  function cleanTags(raw) {
    var out = [], seen = {};
    if (!(raw instanceof Array)) return out;
    for (var i = 0; i < raw.length && out.length < MAX_TAGS;
        i++) {
      var t = clean(raw[i], 32);
      if (t && !seen[t.toLowerCase()]) {
        seen[t.toLowerCase()] = 1; out.push(t);
      }
    }
    return out;
  }

  // createFinanceBudget: creates the finance budget model with validated
  // state and intents.
  function createFinanceBudget(opts) {
    opts = opts || {};
    var offsetMin = clamp(Math.round(
      num(opts.tzOffsetMinutes) || 0), -720, 840);
    var currency = /^[A-Za-z]{3}$/.test(opts.currency ||
      "") ? opts.currency.toUpperCase() : "USD";
    var accounts = {}, accountOrder = [];
    var txns = {}, txnOrder = [];
    var externalIds = {};   // host import dedupe
    var budgets = {};       // category -> monthly cents
    var recurring = {}, recurringOrder = [];
    var goals = {}, goalOrder = [];
    var firedKeys = {};     // recurring due fired once
    var seq = 0;
    var lastSyncAskMs = null;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++)
        listeners[i]({ kind: kind, id: id || null });
    }
    // validCents: reports whether it is valid the cents.
    function validCents(v, allowZero) {
      return num(v) !== null &&
        Math.round(v) === v &&
        Math.abs(v) <= MAX_CENTS &&
        (allowZero ? v >= 0 : v > 0);
    }
    // accountView: returns the account view.
    function accountView(a) {
      var bal = balanceOf(a.id);
      return { id: a.id, name: a.name, kind: a.kind,
        currency: a.currency, archived: a.archived,
        openingCents: a.openingCents,
        balanceCents: bal,
        balance: formatMoney(bal, a.currency) };
    }
    // Signed effect of a txn on one account.
    function effect(t, accountId) {
      if (t.kind === "income")
        return t.accountId === accountId ?
          t.amountCents : 0;
      if (t.kind === "expense")
        return t.accountId === accountId ?
          -t.amountCents : 0;
      var v = 0; // transfer
      if (t.accountId === accountId) v -= t.amountCents;
      if (t.toAccountId === accountId) v += t.amountCents;
      return v;
    }
    // balanceOf: returns the balance of.
    function balanceOf(accountId) {
      var a = accounts[accountId];
      if (!a) return 0;
      var bal = a.openingCents;
      txnOrder.forEach(function (id) {
        bal += effect(txns[id], accountId);
      });
      return bal;
    }
    // txnView: returns the txn view.
    function txnView(t) {
      return { id: t.id, kind: t.kind,
        accountId: t.accountId, toAccountId: t.toAccountId,
        amountCents: t.amountCents,
        amount: formatMoney(t.amountCents, currency),
        category: t.category, payee: t.payee,
        note: t.note, tags: t.tags.slice(0),
        atMs: t.atMs, month: monthKey(t.atMs, offsetMin),
        cleared: t.cleared,
        splits: t.splits ? t.splits.slice(0) : null,
        externalId: t.externalId };
    }
    // cleanSplits: returns the clean splits.
    function cleanSplits(raw, amountCents) {
      if (raw === undefined || raw === null)
        return { splits: null };
      if (!(raw instanceof Array) || raw.length < 2 ||
          raw.length > MAX_SPLITS)
        return { error: "bad-splits" };
      var out = [], sum = 0;
      for (var i = 0; i < raw.length; i++) {
        var s = raw[i] || {};
        if (CATEGORIES.indexOf(s.category) < 0 ||
            !validCents(s.amountCents, false))
          return { error: "bad-splits" };
        sum += s.amountCents;
        out.push({ category: s.category,
          amountCents: s.amountCents });
      }
      if (sum !== amountCents) return { error: "bad-splits" };
      return { splits: out };
    }
    // Category spend for a month; splits fan out.
    function categorySpend(month) {
      var spend = {};
      txnOrder.forEach(function (id) {
        var t = txns[id];
        if (t.kind !== "expense" ||
            monthKey(t.atMs, offsetMin) !== month) return;
        if (t.splits) {
          t.splits.forEach(function (s) {
            spend[s.category] = (spend[s.category] || 0) +
              s.amountCents;
          });
        } else {
          spend[t.category] = (spend[t.category] || 0) +
            t.amountCents;
        }
      });
      return spend;
    }

    var model = {
      // currency: returns the currency.
      currency: function () { return currency; },
      // ---- accounts ----
      addAccount: function (raw) {
        raw = raw || {};
        var name = clean(raw.name, MAX_NAME);
        if (!name) return { ok: false, error: "bad-name" };
        if (ACCOUNT_KINDS.indexOf(raw.kind) < 0)
          return { ok: false, error: "bad-kind" };
        var opening = raw.openingCents === undefined ? 0 :
          raw.openingCents;
        if (num(opening) === null ||
            Math.round(opening) !== opening ||
            Math.abs(opening) > MAX_CENTS)
          return { ok: false, error: "bad-amount" };
        if (accountOrder.length >= MAX_ACCOUNTS)
          return { ok: false, error: "accounts-full" };
        var id = clean(raw.id, MAX_ID) ||
          "acct" + (++seq);
        if (accounts[id])
          return { ok: false, error: "duplicate-id" };
        accounts[id] = { id: id, name: name,
          kind: raw.kind,
          currency: /^[A-Za-z]{3}$/.test(raw.currency ||
            "") ? raw.currency.toUpperCase() : currency,
          openingCents: opening,
          archived: !!raw.archived };
        accountOrder.push(id); emit("account", id);
        return { ok: true,
          account: accountView(accounts[id]) };
      },
      // archiveAccount: archives the account.
      archiveAccount: function (id, archived) {
        var a = accounts[id];
        if (!a) return { ok: false, error: "unknown-id" };
        a.archived = archived !== false;
        emit("account", id);
        return { ok: true, account: accountView(a) };
      },
      // accounts: returns the accounts.
      accounts: function (includeArchived) {
        return accountOrder.filter(function (id) {
          return includeArchived || !accounts[id].archived;
        }).map(function (id) {
          return accountView(accounts[id]); });
      },
      // Credit balances are owed (negative contribution
      // is the caller's sign convention via opening/
      // expenses); net worth sums as stored.
      netWorth: function () {
        var total = 0;
        accountOrder.forEach(function (id) {
          if (!accounts[id].archived)
            total += balanceOf(id);
        });
        return { cents: total,
          formatted: formatMoney(total, currency) };
      },
      // ---- transactions ----
      addTransaction: function (raw, nowMs) {
        raw = raw || {};
        if (["income", "expense", "transfer"]
            .indexOf(raw.kind) < 0)
          return { ok: false, error: "bad-kind" };
        if (!accounts[raw.accountId])
          return { ok: false, error: "unknown-account" };
        if (raw.kind === "transfer") {
          if (!accounts[raw.toAccountId])
            return { ok: false, error: "unknown-account" };
          if (raw.toAccountId === raw.accountId)
            return { ok: false, error: "same-account" };
        }
        var amount = raw.amountCents;
        if (amount === undefined &&
            raw.amount !== undefined)
          amount = parseMoney(raw.amount);
        if (!validCents(amount, false))
          return { ok: false, error: "bad-amount" };
        var category = raw.kind === "transfer" ?
          "transfer" :
          (CATEGORIES.indexOf(raw.category) >= 0 ?
            raw.category : "other");
        var splitCheck = cleanSplits(raw.splits, amount);
        if (splitCheck.error)
          return { ok: false, error: splitCheck.error };
        if (raw.externalId &&
            externalIds[clean(raw.externalId, MAX_ID)])
          return { ok: false, error: "duplicate-external" };
        if (txnOrder.length >= MAX_TXNS)
          return { ok: false, error: "transactions-full" };
        var id = clean(raw.id, MAX_ID) || "txn" + (++seq);
        if (txns[id])
          return { ok: false, error: "duplicate-id" };
        var t = { id: id, kind: raw.kind,
          accountId: raw.accountId,
          toAccountId: raw.kind === "transfer" ?
            raw.toAccountId : null,
          amountCents: amount, category: category,
          payee: clean(raw.payee, MAX_NAME),
          note: clean(raw.note, MAX_TEXT),
          tags: cleanTags(raw.tags),
          atMs: Math.round(num(raw.atMs) ||
            num(nowMs) || 0),
          cleared: raw.cleared !== false,
          splits: splitCheck.splits,
          externalId: clean(raw.externalId, MAX_ID) };
        txns[id] = t; txnOrder.push(id);
        if (t.externalId) externalIds[t.externalId] = id;
        emit("transaction", id);
        return { ok: true, transaction: txnView(t),
          balanceCents: balanceOf(t.accountId) };
      },
      // removeTransaction: removes the transaction.
      removeTransaction: function (id) {
        var t = txns[id];
        if (!t) return { ok: false, error: "unknown-id" };
        if (t.externalId) delete externalIds[t.externalId];
        delete txns[id];
        txnOrder.splice(txnOrder.indexOf(id), 1);
        emit("transaction", id);
        return { ok: true };
      },
      // setCleared: sets the cleared.
      setCleared: function (id, cleared) {
        var t = txns[id];
        if (!t) return { ok: false, error: "unknown-id" };
        t.cleared = cleared !== false;
        emit("transaction", id);
        return { ok: true, transaction: txnView(t) };
      },
      // transactions: returns the transactions.
      transactions: function (filter) {
        filter = filter || {};
        var n = clamp(Math.round(num(filter.limit) ||
          100), 1, 1000);
        var q = clean(filter.query, MAX_NAME);
        q = q ? q.toLowerCase() : null;
        return txnOrder.map(function (id) {
          return txns[id];
        }).filter(function (t) {
          if (filter.accountId &&
              t.accountId !== filter.accountId &&
              t.toAccountId !== filter.accountId)
            return false;
          if (filter.kind && t.kind !== filter.kind)
            return false;
          if (filter.category &&
              t.category !== filter.category &&
              !(t.splits && t.splits.some(function (s) {
                return s.category === filter.category;
              }))) return false;
          if (filter.month &&
              monthKey(t.atMs, offsetMin) !== filter.month)
            return false;
          if (filter.cleared !== undefined &&
              t.cleared !== !!filter.cleared) return false;
          if (q && (t.payee || "").toLowerCase()
                .indexOf(q) < 0 &&
              (t.note || "").toLowerCase().indexOf(q) < 0 &&
              t.tags.join(" ").toLowerCase().indexOf(q) < 0)
            return false;
          return true;
        }).sort(function (a, b) {
          return b.atMs - a.atMs ||
            (a.id < b.id ? -1 : 1);
        }).slice(0, n).map(txnView);
      },
      // Host import seam: rows dedupe by externalId,
      // bad rows reported, good rows land.
      importTransactions: function (rows, nowMs) {
        var list = rows instanceof Array ? rows : [];
        var added = 0, duplicates = 0, errors = [];
        for (var i = 0; i < list.length; i++) {
          var r = model.addTransaction(list[i], nowMs);
          if (r.ok) added++;
          else if (r.error === "duplicate-external" ||
              r.error === "duplicate-id") duplicates++;
          else errors.push(r.error + ":row:" + i);
        }
        return { ok: errors.length === 0, added: added,
          duplicates: duplicates, errors: errors };
      },
      // requestSync: requests the sync.
      requestSync: function (nowMs, force) {
        var now = Math.round(num(nowMs) || 0);
        if (!force && lastSyncAskMs !== null &&
            now - lastSyncAskMs < 900000)
          return { ok: true, throttled: true,
            intent: null };
        lastSyncAskMs = now;
        return { ok: true, throttled: false,
          intent: { type: "finance-sync", atMs: now,
            accountIds: accountOrder.filter(function (id) {
              return !accounts[id].archived; }) } };
      },
      // ---- monthly summary + budgets ----
      monthSummary: function (month, nowMs) {
        var key = month || monthKey(
          Math.round(num(nowMs) || 0), offsetMin);
        if (monthStartMs(key, offsetMin) === null)
          return { ok: false, error: "bad-month" };
        var income = 0, expense = 0, count = 0;
        txnOrder.forEach(function (id) {
          var t = txns[id];
          if (monthKey(t.atMs, offsetMin) !== key) return;
          count++;
          if (t.kind === "income") income += t.amountCents;
          else if (t.kind === "expense")
            expense += t.amountCents;
        });
        var spend = categorySpend(key);
        var cats = [];
        for (var c in spend)
          cats.push({ category: c, spentCents: spend[c],
            spent: formatMoney(spend[c], currency) });
        cats.sort(function (a, b) {
          return b.spentCents - a.spentCents; });
        return { ok: true, month: key, count: count,
          incomeCents: income, expenseCents: expense,
          netCents: income - expense,
          income: formatMoney(income, currency),
          expense: formatMoney(expense, currency),
          net: formatMoney(income - expense, currency),
          byCategory: cats };
      },
      // setBudget: sets the budget.
      setBudget: function (category, monthlyCents) {
        if (CATEGORIES.indexOf(category) < 0 ||
            category === "income" ||
            category === "transfer")
          return { ok: false, error: "bad-category" };
        if (monthlyCents === null) {
          delete budgets[category];
          emit("budget", category);
          return { ok: true, category: category,
            budgetCents: null };
        }
        if (!validCents(monthlyCents, true))
          return { ok: false, error: "bad-amount" };
        var count = 0;
        for (var k in budgets) count++;
        if (!budgets[category] && count >= MAX_BUDGETS)
          return { ok: false, error: "budgets-full" };
        budgets[category] = monthlyCents;
        emit("budget", category);
        return { ok: true, category: category,
          budgetCents: monthlyCents };
      },
      // budgetStatus: budgets the status.
      budgetStatus: function (month, nowMs) {
        var key = month || monthKey(
          Math.round(num(nowMs) || 0), offsetMin);
        if (monthStartMs(key, offsetMin) === null)
          return { ok: false, error: "bad-month" };
        var spend = categorySpend(key);
        var rows = [], over = 0;
        for (var cat in budgets) {
          var spent = spend[cat] || 0;
          var budget = budgets[cat];
          var pct = budget > 0 ? Math.round(
            spent / budget * 100) : (spent > 0 ? 999 : 0);
          if (spent > budget) over++;
          rows.push({ category: cat,
            budgetCents: budget, spentCents: spent,
            remainingCents: budget - spent, pct: pct,
            state: spent > budget ? "over" :
              pct >= 80 ? "near" : "ok",
            spent: formatMoney(spent, currency),
            remaining: formatMoney(budget - spent,
              currency) });
        }
        rows.sort(function (a, b) {
          return b.pct - a.pct; });
        return { ok: true, month: key, budgets: rows,
          overCount: over };
      },
      // Deterministic projection: spend so far scaled
      // by days elapsed in the month.
      forecast: function (nowMs) {
        var now = Math.round(num(nowMs) || 0);
        var key = monthKey(now, offsetMin);
        var summary = model.monthSummary(key, now);
        var start = monthStartMs(key, offsetMin);
        var elapsedDays = clamp(Math.floor(
          (now - start) / DAY) + 1, 1, daysInMonth(key));
        var totalDays = daysInMonth(key);
        var projected = Math.round(
          summary.expenseCents / elapsedDays * totalDays);
        return { month: key, elapsedDays: elapsedDays,
          totalDays: totalDays,
          expenseCents: summary.expenseCents,
          projectedExpenseCents: projected,
          projectedNetCents: summary.incomeCents -
            projected,
          projectedExpense: formatMoney(projected,
            currency) };
      },
      // ---- recurring bills/income ----
      addRecurring: function (raw) {
        raw = raw || {};
        var name = clean(raw.name, MAX_NAME);
        if (!name) return { ok: false, error: "bad-name" };
        if (raw.kind !== "income" && raw.kind !== "expense")
          return { ok: false, error: "bad-kind" };
        if (!accounts[raw.accountId])
          return { ok: false, error: "unknown-account" };
        if (!validCents(raw.amountCents, false))
          return { ok: false, error: "bad-amount" };
        var day = Math.round(num(raw.dayOfMonth) || 0);
        if (day < 1 || day > 31)
          return { ok: false, error: "bad-day" };
        if (recurringOrder.length >= MAX_RECURRING)
          return { ok: false, error: "recurring-full" };
        var id = clean(raw.id, MAX_ID) || "rec" + (++seq);
        if (recurring[id])
          return { ok: false, error: "duplicate-id" };
        recurring[id] = { id: id, name: name,
          kind: raw.kind, accountId: raw.accountId,
          amountCents: raw.amountCents,
          category: CATEGORIES.indexOf(raw.category) >= 0 ?
            raw.category : "other",
          dayOfMonth: day, active: raw.active !== false };
        recurringOrder.push(id); emit("recurring", id);
        return { ok: true,
          recurring: recurringView(recurring[id]) };
      },
      // removeRecurring: removes the recurring.
      removeRecurring: function (id) {
        if (!recurring[id])
          return { ok: false, error: "unknown-id" };
        delete recurring[id];
        recurringOrder.splice(recurringOrder.indexOf(id),
          1);
        emit("recurring", id);
        return { ok: true };
      },
      // recurring: returns the recurring.
      recurring: function () {
        return recurringOrder.map(function (id) {
          return recurringView(recurring[id]); });
      },
      // Next due instant at/after fromMs (day clamped to
      // short months: the 31st lands on Feb 28/29).
      nextDue: function (id, fromMs) {
        var r = recurring[id];
        if (!r) return null;
        var from = Math.round(num(fromMs) || 0);
        var key = monthKey(from, offsetMin);
        for (var i = 0; i < 3; i++) {
          var mk = shiftMonth(key, i);
          var day = Math.min(r.dayOfMonth,
            daysInMonth(mk));
          var m = /^(\d{4})-(\d{2})$/.exec(mk);
          var due = Date.UTC(+m[1], +m[2] - 1, day) -
            offsetMin * 60000;
          if (due >= from) return due;
        }
        return null;
      },
      // upcoming: returns the upcoming.
      upcoming: function (nowMs, days) {
        var now = Math.round(num(nowMs) || 0);
        var horizon = now + clamp(Math.round(
          num(days) || 30), 1, 366) * DAY;
        return recurringOrder.filter(function (id) {
          return recurring[id].active;
        }).map(function (id) {
          var r = recurring[id];
          return { id: r.id, name: r.name, kind: r.kind,
            amountCents: r.amountCents,
            amount: formatMoney(r.amountCents, currency),
            dueMs: model.nextDue(id, now) };
        }).filter(function (u) {
          return u.dueMs !== null && u.dueMs <= horizon;
        }).sort(function (a, b) {
          return a.dueMs - b.dueMs; });
      },
      // Fire each due occurrence once as an intent; the
      // host/user confirms by posting the transaction
      // (payRecurring does both).
      tick: function (nowMs) {
        var now = Math.round(num(nowMs) || 0);
        var intents = [];
        recurringOrder.forEach(function (id) {
          var r = recurring[id];
          if (!r.active) return;
          var due = model.nextDue(id, now - 31 * DAY);
          // Walk occurrences up to now, fire unfired.
          var guard = 0;
          while (due !== null && due <= now &&
              guard++ < 14) {
            var fireKey = id + "@" + due;
            if (!firedKeys[fireKey]) {
              firedKeys[fireKey] = 1;
              intents.push({ type: "finance-due",
                recurringId: id, name: r.name,
                kind: r.kind,
                amountCents: r.amountCents, dueMs: due,
                lateMs: now - due });
            }
            due = model.nextDue(id, due + DAY);
          }
        });
        return { ok: true, intents: intents };
      },
      // payRecurring: pays the recurring.
      payRecurring: function (id, nowMs) {
        var r = recurring[id];
        if (!r) return { ok: false, error: "unknown-id" };
        return model.addTransaction({ kind: r.kind,
          accountId: r.accountId,
          amountCents: r.amountCents,
          category: r.category, payee: r.name,
          atMs: Math.round(num(nowMs) || 0) }, nowMs);
      },
      // ---- savings goals ----
      addGoal: function (raw) {
        raw = raw || {};
        var name = clean(raw.name, MAX_NAME);
        if (!name) return { ok: false, error: "bad-name" };
        if (!validCents(raw.targetCents, false))
          return { ok: false, error: "bad-amount" };
        var current = raw.currentCents === undefined ? 0 :
          raw.currentCents;
        if (!validCents(current, true))
          return { ok: false, error: "bad-amount" };
        if (goalOrder.length >= MAX_GOALS)
          return { ok: false, error: "goals-full" };
        var id = clean(raw.id, MAX_ID) || "goal" + (++seq);
        if (goals[id])
          return { ok: false, error: "duplicate-id" };
        goals[id] = { id: id, name: name,
          targetCents: raw.targetCents,
          currentCents: current,
          deadlineMs: num(raw.deadlineMs) === null ? null :
            Math.round(raw.deadlineMs) };
        goalOrder.push(id); emit("goal", id);
        return { ok: true, goal: goalView(goals[id]) };
      },
      // contribute: returns the contribute.
      contribute: function (id, amountCents, nowMs) {
        var g = goals[id];
        if (!g) return { ok: false, error: "unknown-id" };
        if (num(amountCents) === null ||
            Math.round(amountCents) !== amountCents ||
            amountCents === 0 ||
            Math.abs(amountCents) > MAX_CENTS)
          return { ok: false, error: "bad-amount" };
        var before = g.currentCents;
        g.currentCents = clamp(g.currentCents +
          amountCents, 0, MAX_CENTS);
        emit("goal", id);
        return { ok: true, goal: goalView(g, nowMs),
          reached: before < g.targetCents &&
            g.currentCents >= g.targetCents };
      },
      // goals: returns the goals.
      goals: function (nowMs) {
        return goalOrder.map(function (id) {
          return goalView(goals[id], nowMs); });
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { seq: seq, currency: currency,
          tzOffsetMinutes: offsetMin,
          accounts: accountOrder.map(function (id) {
            var a = accounts[id];
            return { id: a.id, name: a.name, kind: a.kind,
              currency: a.currency,
              openingCents: a.openingCents,
              archived: a.archived }; }),
          transactions: txnOrder.map(function (id) {
            var t = txns[id];
            return { id: t.id, kind: t.kind,
              accountId: t.accountId,
              toAccountId: t.toAccountId,
              amountCents: t.amountCents,
              category: t.category, payee: t.payee,
              note: t.note, tags: t.tags,
              atMs: t.atMs, cleared: t.cleared,
              splits: t.splits, externalId: t.externalId };
          }),
          budgets: budgets,
          recurring: recurringOrder.map(function (id) {
            return recurringView(recurring[id]); }),
          goals: goalOrder.map(function (id) {
            var g = goals[id];
            return { id: g.id, name: g.name,
              targetCents: g.targetCents,
              currentCents: g.currentCents,
              deadlineMs: g.deadlineMs }; }),
          firedKeys: Object.keys(firedKeys) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [], i;
        accounts = {}; accountOrder = [];
        txns = {}; txnOrder = []; externalIds = {};
        budgets = {}; recurring = {}; recurringOrder = [];
        goals = {}; goalOrder = []; firedKeys = {};
        seq = Math.round(num(snap.seq) || 0);
        if (/^[A-Za-z]{3}$/.test(snap.currency || ""))
          currency = snap.currency.toUpperCase();
        if (num(snap.tzOffsetMinutes) !== null)
          offsetMin = clamp(Math.round(
            snap.tzOffsetMinutes), -720, 840);
        var al = snap.accounts || [];
        for (i = 0; i < al.length; i++) {
          var ar = model.addAccount(al[i]);
          if (!ar.ok)
            errors.push(ar.error + ":account:" + i);
        }
        var tl = snap.transactions || [];
        for (i = 0; i < tl.length; i++) {
          var tr = model.addTransaction(tl[i],
            tl[i] && tl[i].atMs);
          if (!tr.ok)
            errors.push(tr.error + ":transaction:" + i);
        }
        if (snap.budgets &&
            typeof snap.budgets === "object") {
          for (var cat in snap.budgets) {
            var br = model.setBudget(cat,
              snap.budgets[cat]);
            if (!br.ok)
              errors.push(br.error + ":budget:" + cat);
          }
        }
        var rl = snap.recurring || [];
        for (i = 0; i < rl.length; i++) {
          var rr = model.addRecurring(rl[i]);
          if (!rr.ok)
            errors.push(rr.error + ":recurring:" + i);
        }
        var gl = snap.goals || [];
        for (i = 0; i < gl.length; i++) {
          var gr = model.addGoal(gl[i]);
          if (!gr.ok)
            errors.push(gr.error + ":goal:" + i);
        }
        (snap.firedKeys || []).forEach(function (k) {
          if (typeof k === "string") firedKeys[k] = 1;
        });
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
    // recurringView: returns the recurring view.
    function recurringView(r) {
      return { id: r.id, name: r.name, kind: r.kind,
        accountId: r.accountId,
        amountCents: r.amountCents,
        amount: formatMoney(r.amountCents, currency),
        category: r.category, dayOfMonth: r.dayOfMonth,
        active: r.active };
    }
    // goalView: returns the goal view.
    function goalView(g, nowMs) {
      var pct = g.targetCents > 0 ? clamp(Math.round(
        g.currentCents / g.targetCents * 100), 0, 999) : 0;
      var v = { id: g.id, name: g.name,
        targetCents: g.targetCents,
        currentCents: g.currentCents,
        remainingCents: Math.max(0,
          g.targetCents - g.currentCents),
        pct: pct, reached: g.currentCents >=
          g.targetCents,
        deadlineMs: g.deadlineMs,
        current: formatMoney(g.currentCents, currency),
        target: formatMoney(g.targetCents, currency) };
      if (g.deadlineMs !== null && num(nowMs) !== null &&
          !v.reached) {
        var monthsLeft = Math.max(1, Math.ceil(
          (g.deadlineMs - nowMs) / (30 * DAY)));
        v.monthlyNeededCents = Math.ceil(
          v.remainingCents / monthsLeft);
      }
      return v;
    }
    return model;
  }

  return { createFinanceBudget: createFinanceBudget,
    formatMoney: formatMoney, parseMoney: parseMoney,
    monthKey: monthKey, CATEGORIES: CATEGORIES.slice(0),
    ACCOUNT_KINDS: ACCOUNT_KINDS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = FinanceBudgetModel;
if (typeof globalThis !== "undefined")
  globalThis.FinanceBudgetModel = FinanceBudgetModel;
