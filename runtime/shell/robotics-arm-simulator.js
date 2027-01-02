// Robotics / arm simulator model (tok-ui 0.99.99,
// ceiling patch, shared -- no version bump): pure
// JS, ES5, require()s nothing. Planar serial-arm
// kinematics only: forward kinematics, analytic
// two-link and deterministic CCD inverse
// kinematics, Jacobian/manipulability, static
// gravity torque, joint-space trajectories,
// waypoint programs and workspace/obstacle checks.
// NOT robot control and NOT safety-rated: no real
// hardware, dynamics, contact, collision volumes
// or certification claim. Deterministic; caps
// reported; secrets refused; a running program
// snapshots paused.
var RoboticsArmSimulator = (function () {
  var MAX_JOINTS = 8, MAX_POSES = 64;
  var MAX_WAYPOINTS = 128, MAX_OBSTACLES = 64;
  var MAX_SAMPLES = 512, MAX_CCD = 200;
  var DEG = Math.PI / 180;
  // id|name|link lengths m|joint limits deg pairs|
  // link masses kg|rated payload kg
  var PRESETS = [
    "tabletop|Tabletop 2-link|0.40,0.35|" +
      "-170:170,-150:150|1.2,0.8|2",
    "bench|Bench 3-link|0.35,0.30,0.18|" +
      "-170:170,-140:140,-140:140|1.5,1.0,0.5|3",
    "longreach|Long-reach 2-link|1.10,0.90|" +
      "-160:160,-145:145|6,4|8",
    "mini|Mini 4-link|0.16,0.14,0.10,0.06|" +
      "-170:170,-150:150,-150:150,-170:170|" +
      "0.3,0.25,0.15,0.08|0.5"
  ];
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
      .slice(0, cap).replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "");
  }
  // slug: builds a slug id from display text.
  function slug(v) {
    return cleanText(v, 80).toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "").slice(0, 64);
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // round: rounds a number to the model precision.
  function round(v, places) {
    var f = Math.pow(10, places);
    return Math.round(v * f) / f;
  }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(raw) {
    if (!isObj(raw)) return null;
    var keys = ["apiKey", "token", "password",
      "secret", "authorization", "cookie"];
    for (var i = 0; i < keys.length; i++)
      if (raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null && raw[keys[i]] !== "")
        return keys[i];
    return null;
  }
  // normDeg: returns the norm deg.
  function normDeg(a) {
    var r = a % 360;
    if (r > 180) r -= 360;
    if (r <= -180) r += 360;
    return r;
  }
  // parsePreset: parses the preset.
  function parsePreset(row) {
    var p = row.split("|");
    var lengths = p[2].split(",").map(parseFloat);
    var limits = p[3].split(",").map(function (s) {
      var q = s.split(":");
      return { minDeg: parseFloat(q[0]),
        maxDeg: parseFloat(q[1]) };
    });
    var masses = p[4].split(",").map(parseFloat);
    return { id: p[0], name: p[1],
      joints: lengths.map(function (len, i) {
        return { lengthM: len, massKg: masses[i],
          minDeg: limits[i].minDeg,
          maxDeg: limits[i].maxDeg };
      }),
      ratedPayloadKg: parseFloat(p[5]),
      snapshotData: true };
  }
  var PRESET_LIST = PRESETS.map(parsePreset);

  // createRoboticsArmSimulator: creates the robotics arm simulator model
  // with validated state and intents.
  function createRoboticsArmSimulator(opts) {
    opts = isObj(opts) ? opts : {};
    var arm = clone(PRESET_LIST[1]);
    var angles = arm.joints.map(function () {
      return 0;
    });
    var poses = [], waypoints = [], obstacles = [];
    var program = { state: "idle", index: 0,
      loop: false, cycles: 0 };
    var seq = 0;
    var stats = { armOps: 0, kinematicsOps: 0,
      programOps: 0, safetyOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];
    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "robot-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // totalReach: returns the total reach.
    function totalReach() {
      var s = 0;
      arm.joints.forEach(function (j) {
        s += j.lengthM;
      });
      return s;
    }
    // cleanAngles: returns the clean angles.
    function cleanAngles(rawAngles, strict) {
      if (!Array.isArray(rawAngles) ||
          rawAngles.length !== arm.joints.length)
        return null;
      var out = [];
      for (var i = 0; i < rawAngles.length; i++) {
        var a = num(rawAngles[i]);
        if (a === null) return null;
        a = normDeg(a);
        if (strict && (a < arm.joints[i].minDeg ||
            a > arm.joints[i].maxDeg)) return null;
        out.push(clamp(a, arm.joints[i].minDeg,
          arm.joints[i].maxDeg));
      }
      return out;
    }
    // fk: returns the fk.
    function fk(rawAngles) {
      var points = [{ x: 0, y: 0 }];
      var x = 0, y = 0, heading = 0;
      var headings = [];
      for (var i = 0; i < arm.joints.length; i++) {
        heading += rawAngles[i];
        headings.push(round(normDeg(heading), 4));
        x += arm.joints[i].lengthM *
          Math.cos(heading * DEG);
        y += arm.joints[i].lengthM *
          Math.sin(heading * DEG);
        points.push({ x: round(x, 6),
          y: round(y, 6) });
      }
      return { points: points, headingsDeg: headings,
        endEffector: { x: round(x, 6),
          y: round(y, 6),
          reachM: round(Math.sqrt(x * x + y * y), 6),
          toolAngleDeg: round(normDeg(heading), 4) } };
    }
    // armView: returns the arm view.
    function armView() {
      var pose = fk(angles);
      return { id: arm.id, name: arm.name,
        joints: clone(arm.joints),
        jointCount: arm.joints.length,
        anglesDeg: angles.map(function (a) {
          return round(a, 4);
        }),
        totalReachM: round(totalReach(), 6),
        ratedPayloadKg: arm.ratedPayloadKg,
        points: pose.points,
        headingsDeg: pose.headingsDeg,
        endEffector: pose.endEffector,
        poses: poses.length,
        waypoints: waypoints.length,
        obstacles: obstacles.length,
        program: clone(program),
        caps: { joints: MAX_JOINTS, poses: MAX_POSES,
          waypoints: MAX_WAYPOINTS,
          obstacles: MAX_OBSTACLES,
          samples: MAX_SAMPLES, ccdIterations: MAX_CCD } };
    }
    // findPreset: finds the preset.
    function findPreset(key) {
      var text = cleanText(key, 64).toLowerCase();
      var found = null;
      PRESET_LIST.forEach(function (p) {
        if (p.id === text ||
            p.name.toLowerCase() === text) found = p;
      });
      return found;
    }
    // cleanJoint: returns the clean joint.
    function cleanJoint(rawJoint) {
      if (!isObj(rawJoint)) return null;
      var len = num(rawJoint.lengthM);
      var mass = num(rawJoint.massKg);
      var lo = num(rawJoint.minDeg);
      var hi = num(rawJoint.maxDeg);
      if (len === null || len <= 0 || len > 10 ||
          mass === null || mass < 0 || mass > 1000 ||
          lo === null || hi === null ||
          lo < -360 || hi > 360 || lo >= hi)
        return null;
      return { lengthM: len, massKg: mass,
        minDeg: lo, maxDeg: hi };
    }
    // armOp: returns the arm op.
    function armOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "view";
      stats.armOps++;
      if (action === "presets" || action === "list") {
        return { ok: true, action: action,
          presets: PRESET_LIST.map(function (p) {
            return { id: p.id, name: p.name,
              jointCount: p.joints.length,
              totalReachM: round(p.joints.reduce(
                function (s, j) {
                  return s + j.lengthM;
                }, 0), 6),
              ratedPayloadKg: p.ratedPayloadKg };
          }),
          arm: armView(),
          intents: [{ type: "robot-arm",
            action: action, armId: arm.id,
            joints: arm.joints.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "preset" || action === "load") {
        var preset = findPreset(raw.presetId ||
          raw.id || "bench");
        if (!preset)
          return invalid("unknown-preset",
            raw.presetId, raw.nowMs);
        arm = clone(preset);
        angles = arm.joints.map(function () {
          return 0;
        });
        waypoints = [];
        program = { state: "idle", index: 0,
          loop: false, cycles: 0 };
      } else if (action === "custom") {
        if (!Array.isArray(raw.joints) ||
            !raw.joints.length ||
            raw.joints.length > MAX_JOINTS)
          return invalid("joint-cap", action,
            raw.nowMs);
        var joints = [];
        for (var i = 0; i < raw.joints.length; i++) {
          var joint = cleanJoint(raw.joints[i]);
          if (!joint)
            return invalid("bad-joint", action,
              raw.nowMs);
          joints.push(joint);
        }
        var payload = num(raw.ratedPayloadKg);
        if (payload === null || payload < 0 ||
            payload > 10000)
          return invalid("bad-payload", action,
            raw.nowMs);
        arm = { id: slug(raw.id) || "custom",
          name: cleanText(raw.name, 80) ||
            "Custom arm",
          joints: joints,
          ratedPayloadKg: payload,
          snapshotData: false };
        angles = joints.map(function () { return 0; });
        waypoints = [];
        program = { state: "idle", index: 0,
          loop: false, cycles: 0 };
      } else if (action === "set-angles" ||
          action === "jog") {
        var next = null;
        if (action === "jog") {
          var idx = intIn(raw.jointIndex, -1,
            MAX_JOINTS, -1);
          var delta = num(raw.deltaDeg);
          if (idx < 0 || idx >= arm.joints.length ||
              delta === null || Math.abs(delta) > 360)
            return invalid("bad-jog", action,
              raw.nowMs);
          next = angles.slice();
          next[idx] = normDeg(next[idx] + delta);
          next = cleanAngles(next, false);
        } else {
          next = cleanAngles(raw.anglesDeg, true);
          if (!next)
            return invalid("bad-angles", action,
              raw.nowMs);
        }
        angles = next;
      } else if (action === "save-pose" ||
          action === "apply-pose" ||
          action === "delete-pose") {
        var poseName = cleanText(raw.name, 64);
        var foundPose = null, foundAt = -1;
        poses.forEach(function (p, i) {
          if (p.name.toLowerCase() ===
              poseName.toLowerCase()) {
            foundPose = p; foundAt = i;
          }
        });
        if (action === "save-pose") {
          if (!poseName)
            return invalid("bad-name", action,
              raw.nowMs);
          if (!foundPose && poses.length >= MAX_POSES)
            return invalid("pose-cap", action,
              raw.nowMs);
          var saved = { id: slug(poseName) ||
              "pose-" + (++seq),
            name: poseName, armId: arm.id,
            anglesDeg: angles.slice() };
          if (foundPose) poses[foundAt] = saved;
          else poses.push(saved);
        } else {
          if (!foundPose)
            return invalid("unknown-pose", raw.name,
              raw.nowMs);
          if (action === "apply-pose") {
            var applied = cleanAngles(
              foundPose.anglesDeg, true);
            if (!applied)
              return invalid("pose-arm-mismatch",
                raw.name, raw.nowMs);
            angles = applied;
          } else poses.splice(foundAt, 1);
        }
      } else if (action !== "view") {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      return { ok: true, action: action,
        arm: armView(),
        poses: clone(poses),
        intents: [{ type: "robot-arm",
          action: action, armId: arm.id,
          joints: arm.joints.length,
          atMs: num(raw.nowMs) }] };
    }
    // ikTwoLink: links the ik two.
    function ikTwoLink(x, y, elbow) {
      if (arm.joints.length !== 2) return null;
      var l1 = arm.joints[0].lengthM;
      var l2 = arm.joints[1].lengthM;
      var d2 = x * x + y * y;
      var d = Math.sqrt(d2);
      if (d > l1 + l2 || d < Math.abs(l1 - l2) ||
          d === 0) return null;
      var cosElbow = clamp((d2 - l1 * l1 -
        l2 * l2) / (2 * l1 * l2), -1, 1);
      var sign = elbow === "up" ? -1 : 1;
      var a2 = sign * Math.acos(cosElbow);
      var a1 = Math.atan2(y, x) - Math.atan2(
        l2 * Math.sin(a2), l1 + l2 * Math.cos(a2));
      return cleanAngles([a1 / DEG, a2 / DEG], true);
    }
    // ikCcd: returns the ik ccd.
    function ikCcd(x, y, seedAngles) {
      var work = seedAngles.slice();
      var tolerance = 1e-6;
      var iterations = 0;
      for (var iter = 0; iter < MAX_CCD; iter++) {
        iterations = iter + 1;
        var end = fk(work).endEffector;
        if (Math.sqrt((end.x - x) * (end.x - x) +
            (end.y - y) * (end.y - y)) <=
            tolerance) break;
        for (var j = arm.joints.length - 1;
            j >= 0; j--) {
          var pose = fk(work);
          var base = pose.points[j];
          var tip = pose.endEffector;
          var toTip = Math.atan2(tip.y - base.y,
            tip.x - base.x);
          var toGoal = Math.atan2(y - base.y,
            x - base.x);
          var delta = normDeg((toGoal - toTip) / DEG);
          work[j] = clamp(normDeg(work[j] + delta),
            arm.joints[j].minDeg,
            arm.joints[j].maxDeg);
        }
      }
      var finalEnd = fk(work).endEffector;
      var error = Math.sqrt(
        (finalEnd.x - x) * (finalEnd.x - x) +
        (finalEnd.y - y) * (finalEnd.y - y));
      return { anglesDeg: work, iterations: iterations,
        errorM: error, reached: error <= 1e-4 };
    }
    // jacobian: returns the jacobian.
    function jacobian(rawAngles) {
      // Analytic planar Jacobian (metres per radian).
      var pose = fk(rawAngles);
      var end = pose.endEffector;
      var rows = [[], []];
      for (var i = 0; i < arm.joints.length; i++) {
        var base = pose.points[i];
        rows[0].push(round(-(end.y - base.y), 6));
        rows[1].push(round(end.x - base.x, 6));
      }
      var jjt00 = 0, jjt01 = 0, jjt11 = 0;
      for (var k = 0; k < arm.joints.length; k++) {
        jjt00 += rows[0][k] * rows[0][k];
        jjt01 += rows[0][k] * rows[1][k];
        jjt11 += rows[1][k] * rows[1][k];
      }
      var det = Math.max(0, jjt00 * jjt11 -
        jjt01 * jjt01);
      return { matrix: rows,
        manipulability: round(Math.sqrt(det), 6),
        singular: Math.sqrt(det) < 1e-6 };
    }
    // gravityTorques: returns the gravity torques.
    function gravityTorques(rawAngles, payloadKg) {
      var pose = fk(rawAngles);
      var torques = [];
      for (var i = 0; i < arm.joints.length; i++) {
        var torque = 0;
        for (var j = i; j < arm.joints.length; j++) {
          // Link centre of mass at its midpoint.
          var comX = (pose.points[j].x +
            pose.points[j + 1].x) / 2;
          torque += arm.joints[j].massKg * 9.80665 *
            (comX - pose.points[i].x);
        }
        torque += payloadKg * 9.80665 *
          (pose.endEffector.x - pose.points[i].x);
        torques.push(round(torque, 4));
      }
      return torques;
    }
    // kinematicsOp: returns the kinematics op.
    function kinematicsOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "forward";
      stats.kinematicsOps++;
      var result = { ok: true, action: action,
        educational: true };
      if (action === "forward") {
        var useAngles = raw.anglesDeg === undefined
          ? angles.slice()
          : cleanAngles(raw.anglesDeg, true);
        if (!useAngles)
          return invalid("bad-angles", action,
            raw.nowMs);
        result.anglesDeg = useAngles;
        result.pose = fk(useAngles);
        if (raw.apply) angles = useAngles;
      } else if (action === "inverse") {
        var x = num(raw.x), y = num(raw.y);
        if (x === null || y === null ||
            Math.abs(x) > 100 || Math.abs(y) > 100)
          return invalid("bad-target", action,
            raw.nowMs);
        result.target = { x: x, y: y };
        result.distanceM = round(
          Math.sqrt(x * x + y * y), 6);
        result.reachableByReach =
          result.distanceM <= totalReach();
        var solved = null, method = "ccd";
        var iterations = null, errorM = null;
        if (arm.joints.length === 2 &&
            raw.method !== "ccd") {
          method = "analytic-two-link";
          solved = ikTwoLink(x, y,
            cleanText(raw.elbow, 16) || "down");
          if (solved) errorM = 0;
        }
        if (!solved && raw.method !== "analytic") {
          var seed = raw.seedAnglesDeg === undefined
            ? angles.slice()
            : cleanAngles(raw.seedAnglesDeg, false);
          if (!seed)
            return invalid("bad-angles", action,
              raw.nowMs);
          var ccd = ikCcd(x, y, seed);
          method = "ccd";
          iterations = ccd.iterations;
          errorM = round(ccd.errorM, 6);
          if (ccd.reached) solved = ccd.anglesDeg;
          result.bestAnglesDeg = ccd.anglesDeg;
        }
        result.method = method;
        result.iterations = iterations;
        result.errorM = errorM;
        result.reached = !!solved;
        result.anglesDeg = solved;
        result.pose = solved ? fk(solved) : null;
        if (solved && raw.apply) angles = solved;
      } else if (action === "jacobian") {
        var jAngles = raw.anglesDeg === undefined
          ? angles.slice()
          : cleanAngles(raw.anglesDeg, true);
        if (!jAngles)
          return invalid("bad-angles", action,
            raw.nowMs);
        result.anglesDeg = jAngles;
        result.jacobian = jacobian(jAngles);
        result.note = "metres per radian";
      } else if (action === "torque") {
        var tAngles = raw.anglesDeg === undefined
          ? angles.slice()
          : cleanAngles(raw.anglesDeg, true);
        var payload = num(raw.payloadKg);
        if (!tAngles || payload === null ||
            payload < 0 || payload > 10000)
          return invalid(!tAngles ? "bad-angles"
            : "bad-payload", action, raw.nowMs);
        result.anglesDeg = tAngles;
        result.payloadKg = payload;
        result.gravityTorquesNm =
          gravityTorques(tAngles, payload);
        result.note = "static gravity only; no " +
          "inertia, friction or motor model";
      } else if (action === "workspace") {
        var samples = intIn(raw.samples, 8,
          MAX_SAMPLES, 72);
        var ring = [];
        for (var s = 0; s < samples; s++) {
          var theta = 360 * s / samples;
          ring.push({ angleDeg: round(theta, 3),
            x: round(totalReach() *
              Math.cos(theta * DEG), 6),
            y: round(totalReach() *
              Math.sin(theta * DEG), 6) });
        }
        var minReach = 0;
        if (arm.joints.length === 2)
          minReach = Math.abs(arm.joints[0].lengthM -
            arm.joints[1].lengthM);
        result.maxReachM = round(totalReach(), 6);
        result.minReachM = round(minReach, 6);
        result.outerRing = ring;
        result.note = "reach annulus only; joint " +
          "limits and obstacles narrow it further";
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      result.intents = [{ type: "robot-kinematics",
        action: action,
        reached: result.reached === undefined
          ? null : result.reached,
        joints: arm.joints.length,
        atMs: num(raw.nowMs) }];
      return result;
    }
    // cleanWaypoint: returns the clean waypoint.
    function cleanWaypoint(rawWaypoint) {
      if (!isObj(rawWaypoint)) return null;
      var name = cleanText(rawWaypoint.name, 64) ||
        "waypoint";
      var dwell = num(rawWaypoint.dwellSeconds);
      if (dwell !== null && (dwell < 0 || dwell > 3600))
        return null;
      var wpAngles = null;
      if (rawWaypoint.anglesDeg !== undefined)
        wpAngles = cleanAngles(
          rawWaypoint.anglesDeg, true);
      else if (num(rawWaypoint.x) !== null &&
          num(rawWaypoint.y) !== null) {
        if (arm.joints.length === 2)
          wpAngles = ikTwoLink(rawWaypoint.x,
            rawWaypoint.y,
            cleanText(rawWaypoint.elbow, 16) || "down");
        if (!wpAngles) {
          var ccd = ikCcd(rawWaypoint.x,
            rawWaypoint.y, angles);
          if (ccd.reached) wpAngles = ccd.anglesDeg;
        }
      }
      if (!wpAngles) return null;
      return { id: slug(rawWaypoint.id) ||
          "wp-" + (++seq),
        name: name, anglesDeg: wpAngles,
        dwellSeconds: dwell === null ? 0 : dwell,
        endEffector: fk(wpAngles).endEffector };
    }
    // trajectory: returns the trajectory.
    function trajectory(fromAngles, toAngles, raw) {
      var maxSpeed = num(raw.maxJointSpeedDegS);
      if (maxSpeed === null || maxSpeed <= 0 ||
          maxSpeed > 720) return null;
      var easing = cleanText(raw.easing, 24) ||
        "smoothstep";
      if (["linear", "smoothstep"].indexOf(easing) < 0)
        return null;
      var deltas = toAngles.map(function (a, i) {
        return normDeg(a - fromAngles[i]);
      });
      var maxDelta = 0;
      deltas.forEach(function (d) {
        maxDelta = Math.max(maxDelta, Math.abs(d));
      });
      // Smoothstep peak slope is 1.5x the mean.
      var duration = maxDelta === 0 ? 0
        : maxDelta / maxSpeed *
          (easing === "smoothstep" ? 1.5 : 1);
      var wanted = intIn(raw.samples, 2,
        MAX_SAMPLES, 17);
      var samples = [];
      for (var s = 0; s < wanted; s++) {
        var t = wanted === 1 ? 1 : s / (wanted - 1);
        var eased = easing === "linear" ? t
          : t * t * (3 - 2 * t);
        var sampleAngles = fromAngles.map(
          function (a, i) {
            return round(normDeg(a +
              deltas[i] * eased), 4);
          });
        samples.push({ t: round(t, 4),
          timeSeconds: round(duration * t, 4),
          anglesDeg: sampleAngles,
          endEffector: fk(sampleAngles).endEffector });
      }
      return { easing: easing,
        maxJointDeltaDeg: round(maxDelta, 4),
        durationSeconds: round(duration, 4),
        peakJointSpeedDegS: duration === 0 ? 0
          : round(maxDelta / duration *
              (easing === "smoothstep" ? 1.5 : 1), 4),
        samples: samples };
    }
    // programOp: returns the program op.
    function programOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "list";
      stats.programOps++;
      var extra = {};
      if (action === "add-waypoint") {
        if (waypoints.length >= MAX_WAYPOINTS)
          return invalid("waypoint-cap", action,
            raw.nowMs);
        var wp = cleanWaypoint(raw.waypoint || raw);
        if (!wp)
          return invalid("bad-waypoint", action,
            raw.nowMs);
        waypoints.push(wp);
        extra.waypoint = clone(wp);
      } else if (action === "remove-waypoint") {
        var at = intIn(raw.index, -1,
          MAX_WAYPOINTS, -1);
        if (at < 0 || at >= waypoints.length)
          return invalid("unknown-waypoint", action,
            raw.nowMs);
        waypoints.splice(at, 1);
        if (program.index > at) program.index--;
      } else if (action === "clear") {
        waypoints = [];
        program = { state: "idle", index: 0,
          loop: false, cycles: 0 };
      } else if (action === "trajectory") {
        var from = raw.fromAnglesDeg === undefined
          ? angles.slice()
          : cleanAngles(raw.fromAnglesDeg, true);
        var to = cleanAngles(raw.toAnglesDeg, true);
        if (!from || !to)
          return invalid("bad-angles", action,
            raw.nowMs);
        var traj = trajectory(from, to, raw);
        if (!traj)
          return invalid("bad-trajectory", action,
            raw.nowMs);
        extra.trajectory = traj;
      } else if (action === "estimate") {
        var speed = num(raw.maxJointSpeedDegS);
        if (speed === null || speed <= 0 ||
            speed > 720)
          return invalid("bad-speed", action,
            raw.nowMs);
        var cursor = angles.slice();
        var totalSeconds = 0, legs = [];
        for (var i = 0; i < waypoints.length; i++) {
          var leg = trajectory(cursor,
            waypoints[i].anglesDeg,
            { maxJointSpeedDegS: speed,
              easing: raw.easing, samples: 2 });
          if (!leg)
            return invalid("bad-trajectory", action,
              raw.nowMs);
          totalSeconds += leg.durationSeconds +
            waypoints[i].dwellSeconds;
          legs.push({ waypointId: waypoints[i].id,
            durationSeconds: leg.durationSeconds,
            dwellSeconds: waypoints[i].dwellSeconds });
          cursor = waypoints[i].anglesDeg;
        }
        extra.legs = legs;
        extra.totalSeconds = round(totalSeconds, 4);
      } else if (action === "start" ||
          action === "resume") {
        if (!waypoints.length)
          return invalid("empty-program", action,
            raw.nowMs);
        if (action === "start" &&
            program.state !== "paused") {
          program.index = 0;
          program.cycles = 0;
        }
        program.loop = !!raw.loop;
        program.state = "running";
      } else if (action === "pause") {
        if (program.state === "running")
          program.state = "paused";
      } else if (action === "step" ||
          action === "advance") {
        if (program.state !== "running" &&
            program.state !== "paused")
          return invalid("not-running", action,
            raw.nowMs);
        if (program.index >= waypoints.length)
          return invalid("program-complete", action,
            raw.nowMs);
        angles = waypoints[program.index]
          .anglesDeg.slice();
        extra.reachedWaypoint =
          clone(waypoints[program.index]);
        program.index++;
        if (program.index >= waypoints.length) {
          if (program.loop) {
            program.index = 0;
            program.cycles++;
          } else program.state = "complete";
        }
      } else if (action === "stop") {
        program.state = "idle";
        program.index = 0;
      } else if (action !== "list") {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      var result = { ok: true, action: action,
        program: clone(program),
        waypoints: clone(waypoints),
        arm: armView(),
        caps: { waypoints: MAX_WAYPOINTS,
          samples: MAX_SAMPLES },
        intents: [{ type: "robot-program",
          action: action, state: program.state,
          waypoints: waypoints.length,
          atMs: num(raw.nowMs) }] };
      Object.keys(extra).forEach(function (k) {
        result[k] = extra[k];
      });
      return result;
    }
    // segmentDistance: returns the segment distance.
    function segmentDistance(px, py, ax, ay, bx, by) {
      var dx = bx - ax, dy = by - ay;
      var len2 = dx * dx + dy * dy;
      var t = len2 === 0 ? 0 : clamp(
        ((px - ax) * dx + (py - ay) * dy) / len2,
        0, 1);
      var ex = px - (ax + t * dx);
      var ey = py - (ay + t * dy);
      return Math.sqrt(ex * ex + ey * ey);
    }
    // safetyOp: returns the safety op.
    function safetyOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "check";
      stats.safetyOps++;
      var extra = {};
      if (action === "add-obstacle") {
        if (obstacles.length >= MAX_OBSTACLES)
          return invalid("obstacle-cap", action,
            raw.nowMs);
        var ox = num(raw.x), oy = num(raw.y);
        var radius = num(raw.radiusM);
        if (ox === null || oy === null ||
            radius === null || radius <= 0 ||
            radius > 10 || Math.abs(ox) > 100 ||
            Math.abs(oy) > 100)
          return invalid("bad-obstacle", action,
            raw.nowMs);
        var obstacle = { id: slug(raw.id) ||
            "obstacle-" + (++seq),
          name: cleanText(raw.name, 64) || "obstacle",
          x: ox, y: oy, radiusM: radius };
        obstacles.push(obstacle);
        extra.obstacle = clone(obstacle);
      } else if (action === "clear-obstacles") {
        obstacles = [];
      } else if (action === "check") {
        var checkAngles = raw.anglesDeg === undefined
          ? angles.slice()
          : cleanAngles(raw.anglesDeg, false);
        if (!checkAngles)
          return invalid("bad-angles", action,
            raw.nowMs);
        var payloadKg = num(raw.payloadKg);
        if (payloadKg === null) payloadKg = 0;
        if (payloadKg < 0 || payloadKg > 10000)
          return invalid("bad-payload", action,
            raw.nowMs);
        var pose = fk(checkAngles);
        var warnings = [];
        checkAngles.forEach(function (a, i) {
          var margin = Math.min(
            a - arm.joints[i].minDeg,
            arm.joints[i].maxDeg - a);
          if (margin < 5)
            warnings.push("joint-" + i +
              "-near-limit");
        });
        var collisions = [];
        obstacles.forEach(function (ob) {
          for (var i = 0; i + 1 < pose.points.length;
              i++) {
            var dist = segmentDistance(ob.x, ob.y,
              pose.points[i].x, pose.points[i].y,
              pose.points[i + 1].x,
              pose.points[i + 1].y);
            if (dist < ob.radiusM)
              collisions.push({ obstacleId: ob.id,
                linkIndex: i,
                clearanceM: round(dist -
                  ob.radiusM, 6) });
          }
        });
        if (collisions.length)
          warnings.push("obstacle-intersection");
        // Illustrative derate: rated at half reach,
        // linearly less toward full reach.
        var reachFraction = totalReach() === 0 ? 0
          : pose.endEffector.reachM / totalReach();
        var allowedPayload = arm.ratedPayloadKg *
          clamp(1.5 - reachFraction, 0.25, 1);
        if (payloadKg > allowedPayload)
          warnings.push("payload-over-derated-limit");
        if (jacobian(checkAngles).singular)
          warnings.push("singular-pose");
        extra.check = { anglesDeg: checkAngles,
          endEffector: pose.endEffector,
          reachFraction: round(reachFraction, 4),
          payloadKg: payloadKg,
          allowedPayloadKg: round(allowedPayload, 4),
          collisions: collisions,
          warnings: warnings,
          clear: warnings.length === 0,
          note: "geometric checks only; not a " +
            "safety function" };
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      var result = { ok: true, action: action,
        obstacles: clone(obstacles),
        warnings: extra.check
          ? extra.check.warnings : [],
        intents: [{ type: "robot-safety",
          action: action,
          warnings: extra.check
            ? extra.check.warnings.length : 0,
          obstacles: obstacles.length,
          atMs: num(raw.nowMs) }] };
      Object.keys(extra).forEach(function (k) {
        result[k] = extra[k];
      });
      return result;
    }
    // exportArm: exports the arm.
    function exportArm(raw) {
      raw = isObj(raw) ? raw : {};
      var format = cleanText(raw.format, 16) ||
        "summary";
      if (["summary", "csv", "json"]
          .indexOf(format) < 0)
        return invalid("unknown-format", format,
          raw.nowMs);
      stats.exports++;
      var text;
      if (format === "csv") {
        text = "waypoint,name,anglesDeg,dwellSeconds\n" +
          waypoints.map(function (wp) {
            return [wp.id, '"' +
              wp.name.replace(/"/g, '""') + '"',
              '"' + wp.anglesDeg.join(" ") + '"',
              wp.dwellSeconds].join(",");
          }).join("\n");
      } else if (format === "json") {
        text = JSON.stringify({ arm: armView(),
          poses: poses, waypoints: waypoints,
          obstacles: obstacles });
      } else {
        text = "robotics arm simulator: " + arm.name +
          ", " + arm.joints.length + " joints, reach " +
          round(totalReach(), 3) + "m, " +
          waypoints.length + " waypoints" +
          " (planar model, not robot control)";
      }
      return { ok: true, format: format, text: text,
        intents: [{ type: "robot-export",
          format: format,
          waypoints: waypoints.length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    // view: builds the read-only view of the current state.
    // UI: robotics arm simulator surface descriptor/view.
    function view() {
      return { armId: arm.id, name: arm.name,
        joints: arm.joints.length,
        anglesDeg: angles.slice(),
        endEffector: fk(angles).endEffector,
        poses: poses.length,
        waypoints: waypoints.length,
        obstacles: obstacles.length,
        program: clone(program),
        caps: armView().caps };
    }
    return {
      armOp: armOp, kinematicsOp: kinematicsOp,
      programOp: programOp, safetyOp: safetyOp,
      exportArm: exportArm, view: view,
      // stats: returns counts summarising the model state.
      stats: function () { return clone(stats); },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var savedProgram = clone(program);
        if (savedProgram.state === "running") {
          savedProgram.state = "paused";
          savedProgram.wasRunning = true;
        }
        return { version: 1, seq: seq,
          arm: clone(arm), anglesDeg: angles.slice(),
          poses: clone(poses),
          waypoints: clone(waypoints),
          obstacles: clone(obstacles),
          program: savedProgram,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || !isObj(snap.arm) ||
            !Array.isArray(snap.arm.joints) ||
            !snap.arm.joints.length ||
            snap.arm.joints.length > MAX_JOINTS)
          return { ok: false, error: "bad-snapshot" };
        var joints = [];
        for (var i = 0; i < snap.arm.joints.length;
            i++) {
          var joint = cleanJoint(snap.arm.joints[i]);
          if (!joint)
            return { ok: false,
              error: "bad-snapshot" };
          joints.push(joint);
        }
        arm = { id: slug(snap.arm.id) || "custom",
          name: cleanText(snap.arm.name, 80) ||
            "Restored arm",
          joints: joints,
          ratedPayloadKg: clamp(
            num(snap.arm.ratedPayloadKg) || 0,
            0, 10000),
          snapshotData: !!snap.arm.snapshotData };
        angles = cleanAngles(snap.anglesDeg, false) ||
          joints.map(function () { return 0; });
        poses = Array.isArray(snap.poses)
          ? snap.poses.slice(0, MAX_POSES)
              .filter(function (p) {
                return isObj(p) &&
                  cleanText(p.name, 64) &&
                  Array.isArray(p.anglesDeg);
              }).map(function (p) {
                return { id: slug(p.id) ||
                    slug(p.name),
                  name: cleanText(p.name, 64),
                  armId: cleanText(p.armId, 64),
                  anglesDeg: p.anglesDeg.slice(0,
                    MAX_JOINTS) };
              }) : [];
        waypoints = [];
        if (Array.isArray(snap.waypoints))
          snap.waypoints.slice(0, MAX_WAYPOINTS)
            .forEach(function (rawWp) {
              var wp = cleanWaypoint(rawWp);
              if (wp) waypoints.push(wp);
            });
        obstacles = Array.isArray(snap.obstacles)
          ? snap.obstacles.slice(0, MAX_OBSTACLES)
              .filter(function (ob) {
                return isObj(ob) &&
                  num(ob.x) !== null &&
                  num(ob.y) !== null &&
                  num(ob.radiusM) !== null &&
                  ob.radiusM > 0;
              }).map(function (ob) {
                return { id: slug(ob.id) || "obstacle",
                  name: cleanText(ob.name, 64) ||
                    "obstacle",
                  x: ob.x, y: ob.y,
                  radiusM: clamp(ob.radiusM, 0.001, 10) };
              }) : [];
        var state = isObj(snap.program)
          ? snap.program.state : "idle";
        program = {
          state: state === "running" ||
              state === "paused" ? "paused"
            : state === "complete" ? "complete"
            : "idle",
          index: intIn(isObj(snap.program)
            ? snap.program.index : 0, 0,
            waypoints.length, 0),
          loop: !!(isObj(snap.program) &&
            snap.program.loop),
          cycles: Math.max(0, Math.floor(
            num(isObj(snap.program)
              ? snap.program.cycles : 0) || 0)) };
        seq = Math.max(0,
          Math.floor(num(snap.seq) || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, armId: arm.id,
          waypoints: waypoints.length,
          programPaused: program.state === "paused",
          program: clone(program) };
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
  return { createRoboticsArmSimulator:
    createRoboticsArmSimulator };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = RoboticsArmSimulator;
if (typeof globalThis !== "undefined")
  globalThis.RoboticsArmSimulator =
    RoboticsArmSimulator;
