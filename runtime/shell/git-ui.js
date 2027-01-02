// Git UI model, host seam (tok-ui 0.99.61):
// pure JS, ES5, require()s nothing. NO GIT: a
// host runs git and feeds status/log/branches/
// diff in; this is the UI state layer -- capped
// repos, deterministic change/branch/commit
// views, a commit draft, and stage/commit/
// branch/sync/stash intents for the host to run.
// Destructive acts (discard, branch delete,
// force push) need an explicit confirm flag;
// force is only ever force-with-lease. Remote
// URLs carrying credentials are refused, never
// stored. Repo definitions and drafts snapshot;
// host-reported state never does.
var GitUi = (function () {
  var MAX_REPOS = 8, MAX_CHANGES = 2000;
  var MAX_BRANCHES = 200, MAX_COMMITS = 500;
  var MAX_REMOTES = 16, MAX_STASHES = 100;
  var MAX_DIFF_LINES = 5000, MAX_MESSAGE = 4096;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var SHA_RE = /^[0-9a-f]{7,40}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var STATUSES = { modified: 1, added: 1,
    deleted: 1, renamed: 1, untracked: 1,
    conflicted: 1, copied: 1, typechange: 1 };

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
  // Repo-relative path: no absolute, no "..", no
  // backslash, no leading dash (option injection
  // when the host builds argv).
  function cleanPath(v) {
    if (typeof v !== "string" || !v ||
        v.length > 512 || v.charAt(0) === "/" ||
        v.charAt(0) === "-" || v.indexOf("\\") >= 0 ||
        /[\u0000-\u001f\u007f]/.test(v))
      return null;
    var parts = v.split("/");
    for (var i = 0; i < parts.length; i++)
      if (!parts[i] || parts[i] === "." ||
          parts[i] === "..")
        return null;
    return v;
  }
  // Branch/ref names, git check-ref-format lite.
  function cleanBranch(v) {
    if (typeof v !== "string" || !v ||
        v.length > 128 || v.charAt(0) === "-" ||
        v.charAt(0) === "/" || v.charAt(0) === "." ||
        /[\s~^:?*\[\\\u0000-\u001f\u007f]/.test(v) ||
        v.indexOf("..") >= 0 ||
        v.indexOf("//") >= 0 ||
        v.indexOf("@{") >= 0 ||
        v.slice(-1) === "/" ||
        v.slice(-5) === ".lock" || v === "HEAD")
      return null;
    return v;
  }
  // Remote URL: https/ssh/git/file or scp-like.
  // Embedded credentials (user:pass@) refused.
  function cleanRemoteUrl(v) {
    if (typeof v !== "string" || !v ||
        v.length > 512 ||
        /[\s\u0000-\u001f\u007f]/.test(v))
      return null;
    var m = /^(https?|ssh|git|file):\/\/([^\/@]+@)?(.+)$/
      .exec(v);
    if (m) {
      if (m[2] && m[2].indexOf(":") >= 0)
        return null;
      return v;
    }
    if (/^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:.+$/
        .test(v))
      return v;
    return null;
  }

  // createGitUi: creates the git ui model with validated state and
  // intents.
  function createGitUi(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var repos = [];
    var byId = Object.create(null);
    var stats = { statusFeeds: 0, logFeeds: 0,
      stages: 0, commits: 0, syncs: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "git-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // repoOf: returns the repo of.
    function repoOf(raw) {
      return byId[isObj(raw) ? raw.repoId : null];
    }
    // cleanChanges: returns the clean changes.
    function cleanChanges(raw) {
      if (!Array.isArray(raw) ||
          raw.length > MAX_CHANGES)
        return null;
      var seen = Object.create(null);
      var out = [];
      for (var i = 0; i < raw.length; i++) {
        var c = isObj(raw[i]) ? raw[i] : {};
        var path = cleanPath(c.path);
        if (!path || !STATUSES[c.status] ||
            seen[path])
          return null;
        seen[path] = 1;
        var from = c.fromPath === undefined
          ? null : cleanPath(c.fromPath);
        if (c.fromPath !== undefined && !from)
          return null;
        out.push({ path: path, fromPath: from,
          status: c.status,
          staged: !!c.staged,
          unstaged: c.unstaged === undefined
            ? !c.staged : !!c.unstaged,
          additions: clamp(Math.floor(
            num(c.additions) || 0), 0, 1000000),
          deletions: clamp(Math.floor(
            num(c.deletions) || 0), 0, 1000000) });
      }
      out.sort(function (a, b) {
        return a.path < b.path ? -1 : 1;
      });
      return out;
    }
    // cleanBranches: returns the clean branches.
    function cleanBranches(raw) {
      if (!Array.isArray(raw) ||
          raw.length > MAX_BRANCHES)
        return null;
      var seen = Object.create(null);
      var out = [];
      for (var i = 0; i < raw.length; i++) {
        var b = isObj(raw[i]) ? raw[i] : {};
        var name = cleanBranch(b.name);
        if (!name || seen[name]) return null;
        seen[name] = 1;
        out.push({ name: name,
          current: !!b.current,
          upstream: b.upstream
            ? cleanText(b.upstream, 160) : null,
          ahead: clamp(Math.floor(num(b.ahead) || 0),
            0, 100000),
          behind: clamp(Math.floor(
            num(b.behind) || 0), 0, 100000),
          sha: SHA_RE.test(b.sha || "")
            ? b.sha : null });
      }
      out.sort(function (a, b) {
        return (b.current - a.current) ||
          (a.name < b.name ? -1 : 1);
      });
      return out;
    }
    // cleanCommits: returns the clean commits.
    function cleanCommits(raw) {
      if (!Array.isArray(raw) ||
          raw.length > MAX_COMMITS)
        return null;
      var out = [];
      for (var i = 0; i < raw.length; i++) {
        var c = isObj(raw[i]) ? raw[i] : {};
        if (!SHA_RE.test(c.sha || ""))
          return null;
        out.push({ sha: c.sha,
          short: c.sha.slice(0, 7),
          subject: cleanText(c.subject, 200),
          author: cleanText(c.author, 80),
          atMs: num(c.atMs),
          parents: (Array.isArray(c.parents)
            ? c.parents : []).filter(function (p) {
              return SHA_RE.test(p || "");
            }).slice(0, 8),
          refs: (Array.isArray(c.refs) ? c.refs : [])
            .map(function (r) {
              return cleanText(r, 128);
            }).filter(Boolean).slice(0, 16) });
      }
      out.sort(function (a, b) {
        return (b.atMs || 0) - (a.atMs || 0) ||
          (a.sha < b.sha ? -1 : 1);
      });
      return out;
    }
    // cleanRemotes: returns the clean remotes.
    function cleanRemotes(raw) {
      if (raw === undefined) return [];
      if (!Array.isArray(raw) ||
          raw.length > MAX_REMOTES)
        return null;
      var seen = Object.create(null);
      var out = [];
      for (var i = 0; i < raw.length; i++) {
        var r = isObj(raw[i]) ? raw[i] : {};
        var name = cleanBranch(r.name);
        var url = cleanRemoteUrl(r.url);
        if (!name || !url || seen[name])
          return null;
        seen[name] = 1;
        out.push({ name: name, url: url });
      }
      out.sort(function (a, b) {
        return a.name < b.name ? -1 : 1;
      });
      return out;
    }

    // defineRepo: returns the define repo.
    function defineRepo(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0) ||
          typeof raw.path !== "string" ||
          !raw.path || raw.path.length > 512 ||
          /[\u0000-\u001f\u007f]/.test(raw.path))
        return invalid("bad-repo", raw.id,
          raw.nowMs);
      var remotes = cleanRemotes(raw.remotes);
      if (!remotes)
        return invalid("bad-remote", raw.id,
          raw.nowMs);
      if (!byId[raw.id] && repos.length >= MAX_REPOS)
        return invalid("repos-full", raw.id,
          raw.nowMs);
      var old = byId[raw.id];
      var repo = { id: raw.id,
        label: cleanText(raw.label, 64) || raw.id,
        path: raw.path, remotes: remotes,
        branch: old ? old.branch : null,
        detached: old ? old.detached : false,
        ahead: old ? old.ahead : 0,
        behind: old ? old.behind : 0,
        changes: old ? old.changes : [],
        branches: old ? old.branches : [],
        commits: old ? old.commits : [],
        stashes: old ? old.stashes : [],
        diff: old ? old.diff : null,
        filter: old ? old.filter : "all",
        query: old ? old.query : "",
        selected: old ? old.selected : [],
        draft: old ? old.draft
          : { message: "", amend: false,
              signoff: false },
        operation: old ? old.operation : null };
      if (old)
        repos[repos.indexOf(old)] = repo;
      else repos.push(repo);
      byId[repo.id] = repo;
      return { ok: true, repoId: repo.id,
        intents: [] };
    }
    // Host feeds porcelain status. Refused whole
    // (named) past caps or on a bad path/status --
    // a partial status would lie about the tree.
    function applyStatus(raw) {
      raw = isObj(raw) ? raw : {};
      var repo = repoOf(raw);
      if (!repo || hasSecret(raw, 0))
        return invalid("bad-repo", raw.repoId,
          raw.nowMs);
      var changes = cleanChanges(raw.changes || []);
      var branches = raw.branches === undefined
        ? repo.branches : cleanBranches(raw.branches);
      var remotes = raw.remotes === undefined
        ? repo.remotes : cleanRemotes(raw.remotes);
      if (!changes || !branches || !remotes)
        return invalid("bad-status", repo.id,
          raw.nowMs);
      var branch = raw.branch === undefined
        ? repo.branch : cleanBranch(raw.branch);
      if (raw.branch !== undefined &&
          raw.branch !== null && !branch)
        return invalid("bad-branch", raw.branch,
          raw.nowMs);
      repo.changes = changes;
      repo.branches = branches;
      repo.remotes = remotes;
      repo.branch = branch;
      repo.detached = !!raw.detached;
      repo.ahead = clamp(Math.floor(
        num(raw.ahead) || 0), 0, 100000);
      repo.behind = clamp(Math.floor(
        num(raw.behind) || 0), 0, 100000);
      repo.operation = ["merge", "rebase",
        "cherry-pick", "revert", "bisect"]
        .indexOf(raw.operation) >= 0
        ? raw.operation : null;
      var live = Object.create(null);
      changes.forEach(function (c) {
        live[c.path] = 1;
      });
      repo.selected = repo.selected.filter(
        function (p) { return live[p]; });
      stats.statusFeeds++;
      var counts = countChanges(repo);
      return { ok: true, repoId: repo.id,
        branch: repo.branch, counts: counts,
        intents: [] };
    }
    // applyLog: applies the log.
    function applyLog(raw) {
      raw = isObj(raw) ? raw : {};
      var repo = repoOf(raw);
      if (!repo || hasSecret(raw, 0))
        return invalid("bad-repo", raw.repoId,
          raw.nowMs);
      var commits = cleanCommits(raw.commits || []);
      if (!commits)
        return invalid("bad-log", repo.id,
          raw.nowMs);
      if (raw.stashes !== undefined) {
        if (!Array.isArray(raw.stashes) ||
            raw.stashes.length > MAX_STASHES)
          return invalid("bad-log", repo.id,
            raw.nowMs);
        repo.stashes = raw.stashes.map(
          function (s, i) {
            s = isObj(s) ? s : {};
            return { index: i,
              message: cleanText(s.message, 200),
              branch: cleanBranch(s.branch),
              atMs: num(s.atMs) };
          });
      }
      repo.commits = commits;
      stats.logFeeds++;
      return { ok: true, repoId: repo.id,
        commits: commits.length,
        stashes: repo.stashes.length,
        intents: [] };
    }
    // countChanges: counts the changes.
    function countChanges(repo) {
      var counts = { total: repo.changes.length,
        staged: 0, unstaged: 0, untracked: 0,
        conflicted: 0, additions: 0, deletions: 0 };
      repo.changes.forEach(function (c) {
        if (c.staged) counts.staged++;
        if (c.unstaged) counts.unstaged++;
        if (c.status === "untracked")
          counts.untracked++;
        if (c.status === "conflicted")
          counts.conflicted++;
        counts.additions += c.additions;
        counts.deletions += c.deletions;
      });
      return counts;
    }
    // visibleChanges: reports whether it is visible the changes.
    function visibleChanges(repo) {
      var q = repo.query.toLowerCase();
      return repo.changes.filter(function (c) {
        if (repo.filter === "staged" && !c.staged)
          return false;
        if (repo.filter === "unstaged" &&
            !c.unstaged)
          return false;
        if (repo.filter === "untracked" &&
            c.status !== "untracked")
          return false;
        if (repo.filter === "conflicted" &&
            c.status !== "conflicted")
          return false;
        return !q ||
          c.path.toLowerCase().indexOf(q) >= 0;
      });
    }
    // setView: sets the view.
    function setView(raw) {
      raw = isObj(raw) ? raw : {};
      var repo = repoOf(raw);
      if (!repo)
        return invalid("bad-repo", raw.repoId,
          raw.nowMs);
      if (raw.filter !== undefined) {
        if (["all", "staged", "unstaged",
            "untracked", "conflicted"]
            .indexOf(raw.filter) < 0)
          return invalid("bad-filter", raw.filter,
            raw.nowMs);
        repo.filter = raw.filter;
      }
      if (raw.query !== undefined)
        repo.query = cleanText(raw.query, 128);
      if (raw.selected !== undefined) {
        if (!Array.isArray(raw.selected) ||
            raw.selected.length > MAX_CHANGES)
          return invalid("bad-selection", repo.id,
            raw.nowMs);
        var live = Object.create(null);
        repo.changes.forEach(function (c) {
          live[c.path] = 1;
        });
        repo.selected = raw.selected
          .map(cleanPath)
          .filter(function (p) {
            return p && live[p];
          });
      }
      return { ok: true, repoId: repo.id,
        visible: visibleChanges(repo).length,
        selected: repo.selected.slice(),
        intents: [] };
    }
    // Stage/unstage/discard intents. Discard is
    // destructive: confirm flag required, and
    // conflicted paths cannot be discarded here
    // (resolve first, host-side).
    function stageAction(raw) {
      raw = isObj(raw) ? raw : {};
      var repo = repoOf(raw);
      if (!repo)
        return invalid("bad-repo", raw.repoId,
          raw.nowMs);
      var action = raw.action;
      if (["stage", "unstage", "discard",
          "stage-all", "unstage-all"]
          .indexOf(action) < 0)
        return invalid("bad-action", action,
          raw.nowMs);
      var paths;
      if (action === "stage-all")
        paths = repo.changes.filter(function (c) {
          return c.unstaged &&
            c.status !== "conflicted";
        }).map(function (c) { return c.path; });
      else if (action === "unstage-all")
        paths = repo.changes.filter(function (c) {
          return c.staged;
        }).map(function (c) { return c.path; });
      else {
        var wanted = Array.isArray(raw.paths)
          ? raw.paths : repo.selected;
        if (!wanted.length ||
            wanted.length > MAX_CHANGES)
          return invalid("no-paths", repo.id,
            raw.nowMs);
        var byPath = Object.create(null);
        repo.changes.forEach(function (c) {
          byPath[c.path] = c;
        });
        paths = [];
        for (var i = 0; i < wanted.length; i++) {
          var p = cleanPath(wanted[i]);
          if (!p || !byPath[p])
            return invalid("bad-path", wanted[i],
              raw.nowMs);
          if (action === "discard" &&
              byPath[p].status === "conflicted")
            return invalid("conflicted", p,
              raw.nowMs);
          if (paths.indexOf(p) < 0) paths.push(p);
        }
        paths.sort();
      }
      if (!paths.length)
        return invalid("no-paths", repo.id,
          raw.nowMs);
      if (action === "discard" && !raw.confirm)
        return invalid("needs-confirm", repo.id,
          raw.nowMs);
      stats.stages++;
      return { ok: true, repoId: repo.id,
        action: action, paths: paths,
        intents: [{ type: "git-stage",
          repoId: repo.id, action: action,
          paths: paths,
          confirm: !!raw.confirm,
          atMs: num(raw.nowMs) }] };
    }
    // setDraft: sets the draft.
    function setDraft(raw) {
      raw = isObj(raw) ? raw : {};
      var repo = repoOf(raw);
      if (!repo || hasSecret(raw, 0))
        return invalid("bad-repo", raw.repoId,
          raw.nowMs);
      if (typeof raw.message === "string")
        repo.draft.message = raw.message
          .replace(/\r\n?/g, "\n")
          .slice(0, MAX_MESSAGE);
      if (raw.amend !== undefined)
        repo.draft.amend = !!raw.amend;
      if (raw.signoff !== undefined)
        repo.draft.signoff = !!raw.signoff;
      return { ok: true, repoId: repo.id,
        draft: clone(repo.draft), intents: [] };
    }
    // commitAction: commits the action.
    function commitAction(raw) {
      raw = isObj(raw) ? raw : {};
      var repo = repoOf(raw);
      if (!repo)
        return invalid("bad-repo", raw.repoId,
          raw.nowMs);
      if (raw.message !== undefined)
        setDraft(raw);
      var message = repo.draft.message
        .replace(/^\s+|\s+$/g, "");
      if (!message)
        return invalid("empty-message", repo.id,
          raw.nowMs);
      var counts = countChanges(repo);
      if (counts.conflicted)
        return invalid("conflicted", repo.id,
          raw.nowMs);
      if (!counts.staged && !repo.draft.amend)
        return invalid("nothing-staged", repo.id,
          raw.nowMs);
      if (repo.detached && !raw.confirm)
        return invalid("detached-head", repo.id,
          raw.nowMs);
      var subject = message.split("\n")[0];
      stats.commits++;
      return { ok: true, repoId: repo.id,
        subject: subject,
        staged: counts.staged,
        intents: [{ type: "git-commit",
          repoId: repo.id, message: message,
          subject: subject,
          amend: repo.draft.amend,
          signoff: repo.draft.signoff,
          staged: counts.staged,
          atMs: num(raw.nowMs) }] };
    }
    // branchAction: returns the branch action.
    function branchAction(raw) {
      raw = isObj(raw) ? raw : {};
      var repo = repoOf(raw);
      if (!repo)
        return invalid("bad-repo", raw.repoId,
          raw.nowMs);
      var action = raw.action;
      var name = cleanBranch(raw.name);
      if (!name)
        return invalid("bad-branch", raw.name,
          raw.nowMs);
      var exists = repo.branches.some(
        function (b) { return b.name === name; });
      if (action === "checkout") {
        if (repo.branches.length && !exists &&
            !SHA_RE.test(name))
          return invalid("unknown-branch", name,
            raw.nowMs);
        var counts = countChanges(repo);
        if ((counts.staged || counts.unstaged) &&
            !raw.confirm)
          return invalid("dirty-tree", name,
            raw.nowMs);
      } else if (action === "create") {
        if (exists)
          return invalid("branch-exists", name,
            raw.nowMs);
      } else if (action === "delete") {
        if (!exists)
          return invalid("unknown-branch", name,
            raw.nowMs);
        if (name === repo.branch)
          return invalid("current-branch", name,
            raw.nowMs);
        if (!raw.confirm)
          return invalid("needs-confirm", name,
            raw.nowMs);
      } else if (action !== "merge" &&
          action !== "rebase")
        return invalid("bad-action", action,
          raw.nowMs);
      return { ok: true, repoId: repo.id,
        action: action, name: name,
        intents: [{ type: "git-branch",
          repoId: repo.id, action: action,
          name: name,
          from: cleanBranch(raw.from) || repo.branch,
          checkout: !!raw.checkout,
          confirm: !!raw.confirm,
          atMs: num(raw.nowMs) }] };
    }
    // syncAction: returns the sync action.
    function syncAction(raw) {
      raw = isObj(raw) ? raw : {};
      var repo = repoOf(raw);
      if (!repo)
        return invalid("bad-repo", raw.repoId,
          raw.nowMs);
      var action = raw.action;
      if (["fetch", "pull", "push"]
          .indexOf(action) < 0)
        return invalid("bad-action", action,
          raw.nowMs);
      var remote = cleanBranch(raw.remote ||
        (repo.remotes[0] && repo.remotes[0].name) ||
        "origin");
      if (!remote)
        return invalid("bad-remote", raw.remote,
          raw.nowMs);
      if (repo.remotes.length &&
          !repo.remotes.some(function (r) {
            return r.name === remote;
          }))
        return invalid("unknown-remote", remote,
          raw.nowMs);
      var force = raw.force === true;
      if (force && action !== "push")
        return invalid("bad-force", action,
          raw.nowMs);
      if (force && !raw.confirm)
        return invalid("needs-confirm", repo.id,
          raw.nowMs);
      if (action === "push" && !repo.branch)
        return invalid("detached-head", repo.id,
          raw.nowMs);
      stats.syncs++;
      return { ok: true, repoId: repo.id,
        action: action, remote: remote,
        intents: [{ type: "git-sync",
          repoId: repo.id, action: action,
          remote: remote, branch: repo.branch,
          // Never bare --force: lease or nothing.
          forceWithLease: force,
          setUpstream: !!raw.setUpstream,
          ahead: repo.ahead, behind: repo.behind,
          atMs: num(raw.nowMs) }] };
    }
    // stashAction: returns the stash action.
    function stashAction(raw) {
      raw = isObj(raw) ? raw : {};
      var repo = repoOf(raw);
      if (!repo)
        return invalid("bad-repo", raw.repoId,
          raw.nowMs);
      var action = raw.action;
      if (["push", "pop", "apply", "drop"]
          .indexOf(action) < 0)
        return invalid("bad-action", action,
          raw.nowMs);
      var index = num(raw.index) === null
        ? 0 : Math.floor(raw.index);
      if (action !== "push" &&
          (index < 0 || index >= repo.stashes.length))
        return invalid("bad-stash", repo.id,
          raw.nowMs);
      if (action === "drop" && !raw.confirm)
        return invalid("needs-confirm", repo.id,
          raw.nowMs);
      if (action === "push" &&
          !countChanges(repo).total)
        return invalid("clean-tree", repo.id,
          raw.nowMs);
      return { ok: true, repoId: repo.id,
        action: action, index: index,
        intents: [{ type: "git-stash",
          repoId: repo.id, action: action,
          index: index,
          message: cleanText(raw.message, 200),
          includeUntracked:
            !!raw.includeUntracked,
          confirm: !!raw.confirm,
          atMs: num(raw.nowMs) }] };
    }
    // Host-fed unified diff for one path: parsed
    // into hunks with +/- counts; capped by name.
    function applyDiff(raw) {
      raw = isObj(raw) ? raw : {};
      var repo = repoOf(raw);
      var path = cleanPath(raw.path);
      if (!repo || !path ||
          typeof raw.text !== "string")
        return invalid("bad-diff", raw.path,
          raw.nowMs);
      var lines = raw.text.split("\n");
      if (lines.length > MAX_DIFF_LINES)
        return invalid("diff-too-large", path,
          raw.nowMs);
      var hunks = [];
      var cur = null;
      var adds = 0, dels = 0;
      lines.forEach(function (line) {
        var m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
        if (m) {
          cur = { oldStart: +m[1],
            oldCount: m[2] === undefined ? 1 : +m[2],
            newStart: +m[3],
            newCount: m[4] === undefined ? 1 : +m[4],
            header: cleanText(line.slice(
              line.indexOf("@@", 2) + 2), 120),
            lines: [] };
          hunks.push(cur);
          return;
        }
        if (!cur) return;
        var kind = line.charAt(0) === "+"
          ? "add" : line.charAt(0) === "-"
          ? "del" : "ctx";
        if (kind === "add") adds++;
        if (kind === "del") dels++;
        cur.lines.push({ kind: kind,
          text: line.slice(1, 2000) });
      });
      repo.diff = { path: path, hunks: hunks,
        additions: adds, deletions: dels,
        binary: raw.text.indexOf(
          "Binary files") >= 0 };
      return { ok: true, repoId: repo.id,
        path: path, hunks: hunks.length,
        additions: adds, deletions: dels,
        intents: [] };
    }
    // repoView: returns the repo view.
    function repoView(repo) {
      return { id: repo.id, label: repo.label,
        path: repo.path, branch: repo.branch,
        detached: repo.detached,
        ahead: repo.ahead, behind: repo.behind,
        operation: repo.operation,
        remotes: clone(repo.remotes),
        counts: countChanges(repo),
        filter: repo.filter, query: repo.query,
        changes: visibleChanges(repo).map(clone),
        selected: repo.selected.slice(),
        branches: clone(repo.branches),
        commits: clone(repo.commits),
        stashes: clone(repo.stashes),
        diff: clone(repo.diff),
        draft: clone(repo.draft) };
    }
    (Array.isArray(opts.repos) ? opts.repos : [])
      .forEach(defineRepo);
    return {
      defineRepo: defineRepo,
      applyStatus: applyStatus,
      applyLog: applyLog, setView: setView,
      stageAction: stageAction,
      setDraft: setDraft,
      commitAction: commitAction,
      branchAction: branchAction,
      syncAction: syncAction,
      stashAction: stashAction,
      applyDiff: applyDiff,
      // view: builds the read-only view of the current state.
      // UI: git ui surface descriptor/view.
      view: function () {
        return { repos: repos.map(repoView),
          stats: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: git ui surface descriptor/view.
      descriptor: function () {
        var kids = [];
        repos.forEach(function (repo) {
          var counts = countChanges(repo);
          kids.push({ kind: "label",
            label: repo.label + " (" +
              (repo.branch || "detached") + ") " +
              counts.total + " changes" });
          visibleChanges(repo).slice(0, 12)
            .forEach(function (c) {
              kids.push({ kind: "button",
                id: "git:" + repo.id + ":" + c.path,
                label: c.status + " " + c.path,
                icon: "git-branch", ghost: true });
            });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No repositories" });
        return { kind: "panel", id: "git-ui",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          repos: repos.map(function (repo) {
            return { id: repo.id,
              label: repo.label, path: repo.path,
              remotes: clone(repo.remotes),
              filter: repo.filter,
              draft: clone(repo.draft) };
          }), stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.repos))
          return { ok: false, error: "bad-snapshot" };
        repos = [];
        byId = Object.create(null);
        snap.repos.slice(0, MAX_REPOS)
          .forEach(function (r) {
            if (!isObj(r)) return;
            var made = defineRepo(r);
            if (made.ok && byId[r.id]) {
              if (["all", "staged", "unstaged",
                  "untracked", "conflicted"]
                  .indexOf(r.filter) >= 0)
                byId[r.id].filter = r.filter;
              if (isObj(r.draft))
                setDraft({ repoId: r.id,
                  message: r.draft.message,
                  amend: r.draft.amend,
                  signoff: r.draft.signoff });
            }
          });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, repos: repos.length };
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
  return { createGitUi: createGitUi };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = GitUi;
if (typeof globalThis !== "undefined")
  globalThis.GitUi = GitUi;
