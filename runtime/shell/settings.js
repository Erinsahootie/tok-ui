// Settings -> Agents (AGENTIC A2): principals, live grants,
// audit, budget. Data comes from rust-services identity.list
// / grant.list / audit.list on the session connection; the
// session principal needs agent:approve (human) or every
// panel shows the denial visibly -- never a silent blank.
// Revoke buttons are human-only: the runtime refuses agent
// dispatch to revoke/approve actions even with
// shell:act:settings. Components share session scope until
// A3 manifests, so this panel's authority is the session's.
var state = {
  principals: null, grants: null, audit: null,
  pending: null, errors: {}, status: "loading", pendingCalls: 0
};
// errText: returns display text for an error.
// UI: links to settings-agent.
function errText(e) {
  return (e && e.message) ? e.message : String(e);
}
// expiryText: returns display text for an expiry time.
// UI: links to settings-agent, revoke-.
function expiryText(v) {
  if (!v) return "session";
  var left = v - Math.floor(Date.now() / 1000);
  if (left <= 0) return "expired";
  if (left < 120) return "exp " + left + "s";
  if (left < 7200) return "exp " + Math.floor(left / 60) + "m";
  return "exp " + Math.floor(left / 3600) + "h";
}
// grantLine: builds one grant row for display.
// UI: links to settings-agent, revoke-.
function grantLine(g) {
  var s = g.grant || g.name || "?";
  s += " [" + (g.source || "config") + "]";
  if (g.uses_left !== null && g.uses_left !== undefined)
    s += " uses " + g.uses_left;
  else s += " " + expiryText(g.expires_at);
  return s;
}
// render: renders the interface source for the current state.
// UI: links to settings-agent, revoke-.
function render() {
  var st = {};
  try { st = shell.state() || {}; } catch (e) { st = {}; }
  var ag = st.agent || {};
  var out = 'window "Settings" {\n  col gap=2 pad=2 grow=1 {\n';
  out += '    label "Agents" bold\n';
  out += '    label "agent ' +
    ui.esc(ag.principal || "(none)") + '  acts ' +
    (ag.acts_used || 0) + "/" + (ag.budget || 0) +
    "  rate " + (ag.rate_per_sec || 0) + "/s" +
    (ag.pending_approval ? "  APPROVAL PENDING" : "") +
    '" dim wrap id=settings-agent\n';
  if (ag.badge)
    out += '    label "badge: ' + ui.esc(ag.badge) +
      '" dim wrap\n';
  // principals
  out += '    panel shrink=0 gap=1 { label "Principals" bold\n';
  if (state.errors.identity) {
    out += '      label "' + ui.esc(state.errors.identity) +
      '" wrap\n';
  } else if (!state.principals) {
    out += '      label "loading..." dim wrap\n';
  } else if (!state.principals.length) {
    out += '      label "no principals reported" dim wrap\n';
  } else {
    for (var i = 0; i < state.principals.length && i < 5; i++) {
      var p = state.principals[i];
      out += '      row gap=2 align=center shrink=0 h=28 { label "' +
        ui.esc(p.principal + " " + (p.kind || "") +
          (p.revoked ? " REVOKED" : "") +
          (p.expired ? " EXPIRED" : "")) +
        '" wrap grow=1' +
        ' button "Revoke" danger shrink=0 h=28 id=revoke-' + i +
        ' }\n';
      var caps = p.capabilities || p.grants || [];
      out += '      label "' +
        ui.esc(caps.join(" ") || "(no grants)") +
        '" dim nowrap shrink=1 h=18\n';
    }
  }
  out += '    }\n';
  // live grants
  out += '    panel shrink=0 gap=1 { label "Live grants" bold\n';
  if (state.errors.grants) {
    out += '      label "' + ui.esc(state.errors.grants) +
      '" wrap\n';
  } else if (!state.grants) {
    out += '      label "loading..." dim wrap\n';
  } else if (!state.grants.length) {
    out += '      label "no live grants" dim wrap\n';
  } else {
    for (var j = 0; j < state.grants.length && j < 3; j++) {
      var g = state.grants[j];
      out += '      row gap=2 align=center shrink=0 h=20 { label "' +
        ui.esc((g.principal || "") + " " + grantLine(g)) +
        '" nowrap shrink=1 grow=1';
      if (g.source === "approved")
        out += ' button "Revoke grant" danger shrink=0 h=28' +
          ' id=grevoke-' + j;
      out += ' }\n';
    }
  }
  if (state.pending && state.pending.length &&
      ag.pending_approval) {
    out += '      label "pending approvals: ' +
      state.pending.length + '" bold wrap\n';
  }
  out += '    }\n';
  // audit
  out += '    panel grow=1 gap=1 { label "Audit (latest)" bold\n';
  if (state.errors.audit) {
    out += '      label "' + ui.esc(state.errors.audit) +
      '" wrap\n';
  } else if (!state.audit) {
    out += '      label "loading..." dim wrap\n';
  } else if (!state.audit.length) {
    out += '      label "no audit entries" dim wrap\n';
  } else {
    var from = Math.max(0, state.audit.length - 3);
    for (var k = from; k < state.audit.length; k++) {
      var e = state.audit[k];
      out += '      label "' + ui.esc(
        "#" + (e.seq || "?") + " " + (e.principal || "") +
        " " + (e.act || e.method || "") + " " +
        (e.result || "") +
        (e.code ? " " + e.code : "")) + '" dim nowrap shrink=1 h=18\n';
    }
  }
  out += '    }\n';
  out += '    row gap=2 align=center {' +
    ' button "Refresh" icon=gear primary shrink=0' +
    ' id=settings-refresh' +
    ' label "' + ui.esc(state.status) +
    '" dim wrap grow=1 id=settings-status }\n';
  out += '  }\n}\n';
  return out;
}
ui.action("settings-refresh",
          { label: "Refresh agents", kind: "button" });
for (var ai = 0; ai < 5; ai++) {
  ui.action("revoke-" + ai,
            { label: "Revoke principal (human only)",
              kind: "button" });
  ui.action("grevoke-" + ai,
            { label: "Revoke grant (human only)",
              kind: "button" });
}
ui.template(render);
// settled: reports whether pending work has settled.
function settled() {
  state.pendingCalls--;
  if (state.pendingCalls <= 0) {
    state.pendingCalls = 0;
    var errs = [];
    for (var k in state.errors)
      if (state.errors[k]) errs.push(k);
    state.status = errs.length
      ? "loaded with errors: " + errs.join(", ")
      : "loaded " + shell.clock();
  }
  ui.update();
}
// load: loads state from the host or a snapshot.
function load() {
  state.status = "loading...";
  state.pendingCalls = 4;
  ui.update();
  services.call("identity.list", {}).then(function (r) {
    state.principals = (r && (r.principals || r)) || [];
    state.errors.identity = "";
    settled();
  }).catch(function (e) {
    state.principals = null;
    state.errors.identity = "identity.list: " + errText(e);
    settled();
  });
  // grant.list defaults to own grants; Settings wants
  // everyone's, so fan out per principal (agent:approve).
  var grantWait = setInterval(function () {
    if (!state.principals && !state.errors.identity) return;
    clearInterval(grantWait);
    // names: returns the names.
    var names = (state.principals || []).map(function (p) {
      return p.principal;
    });
    if (!names.length) {
      state.grants = [];
      state.errors.grants = state.errors.identity || "";
      settled();
      return;
    }
    var all = [], left = names.length, firstErr = "";
    names.forEach(function (name) {
      services.call("grant.list", { principal: name })
        .then(function (r) {
          ((r && r.grants) || []).forEach(function (g) {
            g.principal = name;
            all.push(g);
          });
        }).catch(function (e) {
          if (!firstErr) firstErr = errText(e);
        }).then(function () {
          left--;
          if (left <= 0) {
            state.grants = all;
            state.errors.grants = firstErr
              ? "grant.list: " + firstErr : "";
            settled();
          }
        });
    });
  }, 100);
  services.call("grant.pending", {}).then(function (r) {
    state.pending = (r && (r.pending || r.requests || r)) || [];
    settled();
  }).catch(function (e) {
    state.pending = null;
    settled();
  });
  services.call("audit.list", { limit: 20 }).then(function (r) {
    state.audit = (r && (r.entries || r)) || [];
    state.errors.audit = "";
    settled();
  }).catch(function (e) {
    state.audit = null;
    state.errors.audit = "audit.list: " + errText(e);
    settled();
  });
}
// revokePrincipal: revokes all grants for a principal.
function revokePrincipal(i) {
  return function () {
    var p = state.principals && state.principals[i];
    if (!p) { state.status = "nothing to revoke"; ui.update(); return; }
    state.status = "revoking " + p.principal + "...";
    ui.update();
    services.call("identity.revoke",
                  { principal: p.principal }).then(function () {
      state.status = "revoked " + p.principal;
      load();
    }).catch(function (e) {
      state.status = "revoke failed: " + errText(e);
      ui.update();
    });
  };
}
// revokeGrant: revokes one grant.
function revokeGrant(j) {
  return function () {
    var g = state.grants && state.grants[j];
    if (!g) { state.status = "nothing to revoke"; ui.update(); return; }
    state.status = "revoking grant " + g.grant + "...";
    ui.update();
    services.call("grant.revoke",
                  { principal: g.principal,
                    grant: g.grant }).then(function () {
      state.status = "grant revoked: " + g.grant;
      load();
    }).catch(function (e) {
      state.status = "grant revoke failed: " + errText(e);
      ui.update();
    });
  };
}
for (var ri = 0; ri < 5; ri++) {
  ui.on("revoke-" + ri, "click", revokePrincipal(ri));
  ui.on("grevoke-" + ri, "click", revokeGrant(ri));
}
ui.on("settings-refresh", "click", load);
shell.onState(function () { ui.update(); });
services.on("grant.requested", function () { load(); });
services.on("grant.decided", function () { load(); });
load();
