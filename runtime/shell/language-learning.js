// Language learning model (tok-ui 0.99.88):
// pure JS, ES5, require()s nothing. Host seam
// only for speech: no translation, dictionary,
// TTS or ASR here -- the caller supplies
// courses, lessons and exercises, and a
// speaking exercise is scored only from a
// host-reported score, never faked. The model
// owns course/lesson structure with
// prerequisites, practice sessions with
// normalised answer checking, a mistakes queue,
// vocabulary with a bounded repetition
// schedule, XP with anti-farming decay and a
// daily goal, per-skill mastery from attempts,
// and export. API keys/tokens are refused.
// Progress names completed lessons and XP; it
// never claims a proficiency level. A live
// session snapshots paused, answers unrevealed.
var LanguageLearning = (function () {
  var MAX_COURSES = 16, MAX_LESSONS = 256;
  var MAX_EXERCISES = 2048, MAX_VOCAB = 2000;
  var MAX_HISTORY = 512, MAX_QUEUE = 200;
  var LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];
  var SKILLS = ["vocab", "grammar", "listening",
    "reading", "speaking", "writing"];
  var EXERCISE_KINDS = ["choice", "type",
    "listen-choice", "speak", "order"];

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
      "secret", "authorization", "cookie"];
    for (var i = 0; i < keys.length; i++)
      if (raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null && raw[keys[i]] !== "")
        return keys[i];
    return null;
  }
  // foldAccents: returns the fold accents.
  function foldAccents(s) {
    return s
      .replace(/[àáâãäåā]/g, "a")
      .replace(/[èéêëē]/g, "e")
      .replace(/[ìíîïī]/g, "i")
      .replace(/[òóôõöō]/g, "o")
      .replace(/[ùúûüū]/g, "u")
      .replace(/[ýÿ]/g, "y")
      .replace(/ñ/g, "n")
      .replace(/ç/g, "c")
      .replace(/ß/g, "ss")
      .replace(/æ/g, "ae")
      .replace(/œ/g, "oe");
  }
  // normalizeAnswer: normalizes the answer.
  function normalizeAnswer(v, strict) {
    var s = oneLine(v, 500).toLowerCase()
      .replace(/[.!?;:,\"\u00a1\u00bf]/g, "")
      .replace(/\s+/g, " ");
    return strict ? s : foldAccents(s);
  }
  // daysFromCivil: returns the days from civil.
  function daysFromCivil(y, m, d) {
    y -= m <= 2 ? 1 : 0;
    var era = Math.floor((y >= 0 ? y : y - 399) /
      400);
    var yoe = y - era * 400;
    var mp = (m + 9) % 12;
    var doy = Math.floor((153 * mp + 2) / 5) + d - 1;
    var doe = yoe * 365 + Math.floor(yoe / 4) -
      Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }
  // civilFromDays: converts a day count to a civil date.
  function civilFromDays(z) {
    z += 719468;
    var era = Math.floor((z >= 0 ? z : z - 146096) /
      146097);
    var doe = z - era * 146097;
    var yoe = Math.floor((doe -
      Math.floor(doe / 1460) +
      Math.floor(doe / 36524) -
      Math.floor(doe / 146096)) / 365);
    var y = yoe + era * 400;
    var doy = doe - (365 * yoe +
      Math.floor(yoe / 4) - Math.floor(yoe / 100));
    var mp = Math.floor((5 * doy + 2) / 153);
    var d = doy - Math.floor((153 * mp + 2) / 5) + 1;
    var m = mp + (mp < 10 ? 3 : -9);
    return { y: y + (m <= 2 ? 1 : 0), m: m, d: d };
  }
  // pad: zero-pads a number to two digits.
  function pad(n, w) {
    var s = String(n);
    while (s.length < w) s = "0" + s;
    return s;
  }
  // parseDate: parses the date.
  function parseDate(v) {
    if (typeof v !== "string") return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31)
      return null;
    var days = daysFromCivil(y, mo, d);
    var back = civilFromDays(days);
    if (back.y !== y || back.m !== mo || back.d !== d)
      return null;
    return days;
  }
  // formatDate: formats the date.
  function formatDate(days) {
    var c = civilFromDays(days);
    return pad(c.y, 4) + "-" + pad(c.m, 2) + "-" +
      pad(c.d, 2);
  }

  // createLanguageLearning: creates the language learning model with
  // validated state and intents.
  function createLanguageLearning(opts) {
    opts = isObj(opts) ? opts : {};
    var settings = {
      dailyGoalXp: intIn(opts.dailyGoalXp, 1, 1000,
        20),
      strictDiacritics: !!opts.strictDiacritics };
    var courses = [], lessons = [], vocab = [];
    var mistakes = [], xpByDay = {}, awarded = {};
    var mastery = {}, practiceDays = [];
    var session = null, seq = 0;
    var stats = { courseOps: 0, lessonOps: 0,
      practiceOps: 0, progressOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "language-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findCourse: finds the course.
    function findCourse(id) {
      var found = null;
      courses.forEach(function (c) {
        if (c.id === id) found = c;
      });
      return found;
    }
    // findLesson: finds the lesson.
    function findLesson(id) {
      var found = null;
      lessons.forEach(function (l) {
        if (l.id === id) found = l;
      });
      return found;
    }
    // totalExercises: returns the total exercises.
    function totalExercises() {
      var total = 0;
      lessons.forEach(function (l) {
        total += l.exercises.length;
      });
      return total;
    }
    // courseOp: returns the course op.
    function courseOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "create" || action === "update") {
        var target = oneLine(raw.targetLang, 16)
          .toLowerCase();
        var nativeLang = oneLine(raw.nativeLang, 16)
          .toLowerCase();
        if (!/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/
            .test(target) ||
            !/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/
              .test(nativeLang) ||
            target === nativeLang)
          return invalid("bad-language", target,
            raw.nowMs);
        var course;
        if (action === "create") {
          if (courses.length >= MAX_COURSES)
            return invalid("too-many-courses", null,
              raw.nowMs);
          seq++;
          course = { id: "course-" + seq,
            title: oneLine(raw.title, 100) ||
              (target + " for " + nativeLang +
                " speakers"),
            targetLang: target,
            nativeLang: nativeLang,
            level: LEVELS.indexOf(raw.level) >= 0
              ? raw.level : "A1",
            archived: false };
          courses.push(course);
        } else {
          course = findCourse(raw.courseId);
          if (!course)
            return invalid("unknown-course",
              raw.courseId, raw.nowMs);
          if (oneLine(raw.title, 100))
            course.title = oneLine(raw.title, 100);
          if (LEVELS.indexOf(raw.level) >= 0)
            course.level = raw.level;
        }
        stats.courseOps++;
        return { ok: true, action: action,
          course: clone(course),
          intents: [{ type: "language-course",
            action: action, courseId: course.id,
            courses: courses.length,
            lessons: lessons.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "set-goal") {
        settings.dailyGoalXp = intIn(raw.dailyGoalXp,
          1, 1000, settings.dailyGoalXp);
        if (raw.strictDiacritics !== undefined)
          settings.strictDiacritics =
            !!raw.strictDiacritics;
        stats.courseOps++;
        return { ok: true, action: action,
          settings: clone(settings),
          intents: [{ type: "language-course",
            action: action, courseId: null,
            courses: courses.length,
            lessons: lessons.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "archive") {
        var target2 = findCourse(raw.courseId);
        if (!target2)
          return invalid("unknown-course", raw.courseId,
            raw.nowMs);
        target2.archived = raw.archived !== false;
        stats.courseOps++;
        return { ok: true, action: action,
          course: clone(target2),
          intents: [{ type: "language-course",
            action: action, courseId: target2.id,
            courses: courses.length,
            lessons: lessons.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "list")
        return invalid("bad-action", action, raw.nowMs);
      stats.courseOps++;
      return { ok: true, action: action,
        courses: clone(courses),
        intents: [{ type: "language-course",
          action: action, courseId: null,
          courses: courses.length,
          lessons: lessons.length,
          atMs: num(raw.nowMs) }] };
    }

    // cleanExercise: returns the clean exercise.
    function cleanExercise(raw) {
      raw = isObj(raw) ? raw : {};
      var kind = EXERCISE_KINDS.indexOf(raw.kind) >= 0
        ? raw.kind : "choice";
      var prompt = oneLine(raw.prompt, 1000);
      if (!prompt) return { error: "bad-exercise" };
      var choices = Array.isArray(raw.choices)
        ? raw.choices.slice(0, 8).map(function (c) {
            return oneLine(c, 300);
          }).filter(function (c) { return !!c; })
        : [];
      var accepted = Array.isArray(raw.accepted)
        ? raw.accepted.slice(0, 16).map(function (a) {
            return oneLine(a, 300);
          }).filter(function (a) { return !!a; })
        : [];
      if ((kind === "choice" ||
          kind === "listen-choice") &&
          (choices.length < 2 ||
            intIn(raw.answerIndex, -1, 7, -1) < 0 ||
            intIn(raw.answerIndex, -1, 7, -1) >=
              choices.length))
        return { error: "bad-choice-exercise" };
      if ((kind === "type" || kind === "order") &&
          !accepted.length)
        return { error: "bad-type-exercise" };
      seq++;
      return { exercise: {
        id: "exercise-" + seq, kind: kind,
        skill: SKILLS.indexOf(raw.skill) >= 0
          ? raw.skill : "vocab",
        prompt: prompt, choices: choices,
        answerIndex: intIn(raw.answerIndex, -1, 7,
          -1),
        accepted: accepted,
        explanation: oneLine(raw.explanation, 1000),
        xp: intIn(raw.xp, 1, 50, 10) } };
    }
    // lessonUnlocked: returns the lesson unlocked.
    function lessonUnlocked(lesson) {
      return lesson.prerequisites.every(
        function (id) {
          var pre = findLesson(id);
          return pre && pre.completed;
        });
    }
    // lessonOp: returns the lesson op.
    function lessonOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "add") {
        var course = findCourse(raw.courseId);
        if (!course)
          return invalid("unknown-course", raw.courseId,
            raw.nowMs);
        var title = oneLine(raw.title, 100);
        if (!title || !Array.isArray(raw.exercises) ||
            !raw.exercises.length ||
            raw.exercises.length > 64)
          return invalid("bad-lesson", title, raw.nowMs);
        if (lessons.length >= MAX_LESSONS ||
            totalExercises() + raw.exercises.length >
              MAX_EXERCISES)
          return invalid("too-many-lessons", null,
            raw.nowMs);
        var exercises = [];
        for (var i = 0; i < raw.exercises.length; i++) {
          var cleaned = cleanExercise(raw.exercises[i]);
          if (cleaned.error)
            return invalid(cleaned.error + ":" + i,
              null, raw.nowMs);
          exercises.push(cleaned.exercise);
        }
        var prerequisites = Array.isArray(
          raw.prerequisites)
          ? raw.prerequisites.slice(0, 16)
              .filter(function (id) {
                var pre = findLesson(id);
                return pre &&
                  pre.courseId === course.id;
              }) : [];
        seq++;
        var lesson = { id: "lesson-" + seq,
          courseId: course.id, title: title,
          unit: oneLine(raw.unit, 100),
          skill: SKILLS.indexOf(raw.skill) >= 0
            ? raw.skill : "vocab",
          level: LEVELS.indexOf(raw.level) >= 0
            ? raw.level : course.level,
          prerequisites: prerequisites,
          exercises: exercises, completed: false,
          bestScorePermille: null, attempts: 0 };
        lessons.push(lesson);
        stats.lessonOps++;
        return { ok: true, action: action,
          lesson: clone(lesson),
          unlocked: lessonUnlocked(lesson),
          intents: [{ type: "language-lesson",
            action: action, courseId: course.id,
            lessonId: lesson.id,
            lessons: lessons.length,
            exercises: exercises.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "delete") {
        var target = findLesson(raw.lessonId);
        if (!target)
          return invalid("unknown-lesson", raw.lessonId,
            raw.nowMs);
        lessons = lessons.filter(function (l) {
          return l.id !== target.id;
        });
        stats.lessonOps++;
        return { ok: true, action: action,
          lessonId: target.id,
          intents: [{ type: "language-lesson",
            action: action, courseId: target.courseId,
            lessonId: target.id,
            lessons: lessons.length, exercises: 0,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "list")
        return invalid("bad-action", action, raw.nowMs);
      var shown = lessons.filter(function (l) {
        return !raw.courseId ||
          l.courseId === raw.courseId;
      }).map(function (l) {
        var copy = clone(l);
        copy.unlocked = lessonUnlocked(l);
        if (!raw.includeExercises)
          delete copy.exercises;
        return copy;
      });
      stats.lessonOps++;
      return { ok: true, action: action,
        lessons: shown,
        intents: [{ type: "language-lesson",
          action: action,
          courseId: raw.courseId || null,
          lessonId: null, lessons: shown.length,
          exercises: totalExercises(),
          atMs: num(raw.nowMs) }] };
    }

    // awardXp: returns the award xp.
    function awardXp(id, baseXp, date) {
      // Anti-farming: first correct answer of the
      // day pays full, second half, then nothing.
      var key = date + "|" + id;
      var count = awarded[key] || 0;
      awarded[key] = count + 1;
      var xp = count === 0 ? baseXp
        : count === 1 ? Math.floor(baseXp / 2) : 0;
      if (xp > 0)
        xpByDay[date] = (xpByDay[date] || 0) + xp;
      return xp;
    }
    // noteMastery: returns the note mastery.
    function noteMastery(skill, correct) {
      if (!mastery[skill])
        mastery[skill] = { attempts: 0, correct: 0 };
      mastery[skill].attempts++;
      if (correct) mastery[skill].correct++;
    }
    // notePracticeDay: returns the note practice day.
    function notePracticeDay(date) {
      if (practiceDays.indexOf(date) < 0) {
        practiceDays.push(date);
        practiceDays.sort();
        while (practiceDays.length > 730)
          practiceDays.shift();
      }
    }
    // sessionView: returns the session view.
    function sessionView() {
      if (!session) return null;
      var current = session.queue.length
        ? session.queue[0] : null;
      return { state: session.state,
        mode: session.mode, courseId: session.courseId,
        lessonId: session.lessonId, date: session.date,
        remaining: session.queue.length,
        answered: session.answered,
        correct: session.correct, xp: session.xp,
        current: current ? {
          id: current.id, kind: current.kind,
          skill: current.skill,
          prompt: current.prompt,
          choices: clone(current.choices || []),
          needsHostScore: current.kind === "speak"
        } : null };
    }
    // practiceOp: returns the practice op.
    function practiceOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "view";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "add-vocab" ||
          action === "list-vocab") {
        var course = findCourse(raw.courseId);
        if (!course)
          return invalid("unknown-course", raw.courseId,
            raw.nowMs);
        if (action === "list-vocab") {
          var date0 = raw.date || null;
          var words = vocab.filter(function (v) {
            return v.courseId === course.id &&
              (!date0 || v.dueDate <= date0);
          }).slice(0, 256);
          stats.practiceOps++;
          return { ok: true, action: action,
            vocab: clone(words),
            intents: [{ type: "language-practice",
              action: action, courseId: course.id,
              remaining: words.length, correct: 0,
              xp: 0, atMs: num(raw.nowMs) }] };
        }
        var term = oneLine(raw.term, 200);
        var meaning = oneLine(raw.meaning, 500);
        var date = raw.date || "1970-01-01";
        if (!term || !meaning ||
            parseDate(date) === null)
          return invalid("bad-vocab", term, raw.nowMs);
        var dup = vocab.some(function (v) {
          return v.courseId === course.id &&
            v.term.toLowerCase() === term.toLowerCase();
        });
        if (dup)
          return invalid("duplicate-vocab", term,
            raw.nowMs);
        if (vocab.length >= MAX_VOCAB)
          return invalid("too-many-vocab", null,
            raw.nowMs);
        seq++;
        var word = { id: "vocab-" + seq,
          courseId: course.id, term: term,
          meaning: meaning,
          example: oneLine(raw.example, 500),
          intervalDays: 0, reps: 0, lapses: 0,
          dueDate: date };
        vocab.push(word);
        stats.practiceOps++;
        return { ok: true, action: action,
          vocab: clone(word),
          intents: [{ type: "language-practice",
            action: action, courseId: course.id,
            remaining: vocab.length, correct: 0,
            xp: 0, atMs: num(raw.nowMs) }] };
      }
      if (action === "start") {
        if (session && session.state !== "done")
          return invalid("session-active", null,
            raw.nowMs);
        var course2 = findCourse(raw.courseId);
        if (!course2)
          return invalid("unknown-course", raw.courseId,
            raw.nowMs);
        if (parseDate(raw.date) === null)
          return invalid("bad-date", raw.date,
            raw.nowMs);
        var mode = ["lesson", "vocab", "mistakes"]
          .indexOf(raw.mode) >= 0 ? raw.mode : "lesson";
        var queue = [], lessonId = null;
        if (mode === "lesson") {
          var lesson = findLesson(raw.lessonId);
          if (!lesson || lesson.courseId !== course2.id)
            return invalid("unknown-lesson",
              raw.lessonId, raw.nowMs);
          if (!lessonUnlocked(lesson) &&
              raw.force !== true)
            return invalid("lesson-locked", lesson.id,
              raw.nowMs);
          lessonId = lesson.id;
          queue = clone(lesson.exercises);
        } else if (mode === "vocab") {
          queue = vocab.filter(function (v) {
            return v.courseId === course2.id &&
              v.dueDate <= raw.date;
          }).sort(function (a, b) {
            return a.dueDate < b.dueDate ? -1 :
              a.dueDate > b.dueDate ? 1 :
              a.id < b.id ? -1 : 1;
          }).slice(0, MAX_QUEUE).map(function (v) {
            return { id: v.id, kind: "type",
              skill: "vocab",
              prompt: "What does \"" + v.term +
                "\" mean?",
              choices: [], accepted: [v.meaning],
              explanation: v.example, xp: 5,
              vocabId: v.id };
          });
        } else {
          queue = mistakes.filter(function (m) {
            return m.courseId === course2.id;
          }).slice(0, MAX_QUEUE).map(function (m) {
            return clone(m.exercise);
          });
        }
        session = { state: queue.length ? "active"
            : "done",
          mode: mode, courseId: course2.id,
          lessonId: lessonId, date: raw.date,
          queue: queue, answered: 0, correct: 0,
          xp: 0, startedAtMs: num(raw.nowMs) === null
            ? 0 : Math.floor(raw.nowMs),
          elapsedMs: 0 };
        stats.practiceOps++;
        return { ok: true, action: action,
          session: sessionView(),
          intents: [{ type: "language-practice",
            action: action, courseId: course2.id,
            remaining: queue.length, correct: 0,
            xp: 0, atMs: num(raw.nowMs) }] };
      }
      if (!session)
        return invalid("no-session", null, raw.nowMs);
      if (action === "answer") {
        if (session.state !== "active" ||
            !session.queue.length)
          return invalid("session-not-active", null,
            raw.nowMs);
        var current = session.queue[0];
        if (raw.exerciseId &&
            raw.exerciseId !== current.id)
          return invalid("wrong-exercise",
            raw.exerciseId, raw.nowMs);
        var correct = null, expected = null;
        if (current.kind === "speak") {
          var score = num(raw.hostScorePermille);
          if (score === null)
            return invalid("host-score-required",
              current.id, raw.nowMs);
          correct = clamp(Math.floor(score), 0, 1000) >=
            700;
        } else if (current.kind === "choice" ||
            current.kind === "listen-choice") {
          var choice = intIn(raw.choiceIndex, -1, 7,
            -1);
          if (choice < 0)
            return invalid("bad-choice", null,
              raw.nowMs);
          correct = choice === current.answerIndex;
          expected = current.choices[
            current.answerIndex];
        } else {
          var given = normalizeAnswer(raw.answer,
            settings.strictDiacritics);
          if (!given)
            return invalid("bad-answer", null,
              raw.nowMs);
          correct = current.accepted.some(
            function (a) {
              return normalizeAnswer(a,
                settings.strictDiacritics) === given;
            });
          expected = current.accepted[0];
        }
        session.queue.shift();
        session.answered++;
        noteMastery(current.skill, correct);
        notePracticeDay(session.date);
        var xp = 0;
        if (correct) {
          session.correct++;
          xp = awardXp(current.id, current.xp,
            session.date);
          session.xp += xp;
          mistakes = mistakes.filter(function (m) {
            return m.exercise.id !== current.id;
          });
        } else {
          var known = mistakes.some(function (m) {
            return m.exercise.id === current.id;
          });
          if (!known && mistakes.length < MAX_QUEUE)
            mistakes.push({ courseId: session.courseId,
              exercise: clone(current),
              date: session.date });
          // One retry at the end of this session.
          if (session.queue.length < MAX_QUEUE &&
              !current.retried) {
            var retry = clone(current);
            retry.retried = true;
            session.queue.push(retry);
          }
        }
        if (current.vocabId) {
          vocab.forEach(function (v) {
            if (v.id !== current.vocabId) return;
            if (correct) {
              v.intervalDays = v.reps === 0 ? 1
                : v.reps === 1 ? 3
                : clamp(Math.round(
                    v.intervalDays * 2.2), 1, 365);
              v.reps++;
            } else {
              v.lapses++;
              v.reps = 0;
              v.intervalDays = 0;
            }
            v.dueDate = formatDate(
              parseDate(session.date) +
              v.intervalDays);
          });
        }
        if (!session.queue.length) {
          session.state = "done";
          if (session.mode === "lesson" &&
              session.lessonId) {
            var doneLesson = findLesson(
              session.lessonId);
            if (doneLesson) {
              var total = doneLesson.exercises.length;
              var scorePermille = total
                ? Math.round(Math.min(session.correct,
                    total) * 1000 / total) : 0;
              doneLesson.attempts++;
              if (doneLesson.bestScorePermille === null ||
                  scorePermille >
                    doneLesson.bestScorePermille)
                doneLesson.bestScorePermille =
                  scorePermille;
              if (scorePermille >= 700)
                doneLesson.completed = true;
            }
          }
        }
        stats.practiceOps++;
        return { ok: true, action: action,
          correct: correct, expected: expected,
          explanation: current.explanation || "",
          xp: xp, session: sessionView(),
          intents: [{ type: "language-practice",
            action: action, courseId: session.courseId,
            remaining: session.queue.length,
            correct: session.correct, xp: session.xp,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "pause" || action === "resume" ||
          action === "finish" || action === "view") {
        if (action === "pause" &&
            session.state === "active") {
          if (num(raw.nowMs) !== null)
            session.elapsedMs += Math.max(0,
              Math.floor(raw.nowMs) -
              session.startedAtMs);
          session.state = "paused";
        } else if (action === "resume" &&
            session.state === "paused") {
          session.state = "active";
          session.startedAtMs = num(raw.nowMs) === null
            ? 0 : Math.floor(raw.nowMs);
        } else if (action === "finish") {
          session.state = "done";
        }
        stats.practiceOps++;
        return { ok: true, action: action,
          session: sessionView(),
          intents: [{ type: "language-practice",
            action: action, courseId: session.courseId,
            remaining: session.queue.length,
            correct: session.correct, xp: session.xp,
            atMs: num(raw.nowMs) }] };
      }
      return invalid("bad-action", action, raw.nowMs);
    }

    // progressOp: returns the progress op.
    function progressOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "summary";
      if (action !== "summary")
        return invalid("bad-action", action, raw.nowMs);
      var course = raw.courseId
        ? findCourse(raw.courseId) : null;
      if (raw.courseId && !course)
        return invalid("unknown-course", raw.courseId,
          raw.nowMs);
      var asOf = raw.asOfDate
        ? parseDate(raw.asOfDate) : null;
      if (raw.asOfDate && asOf === null)
        return invalid("bad-date", raw.asOfDate,
          raw.nowMs);
      var courseLessons = lessons.filter(function (l) {
        return !course || l.courseId === course.id;
      });
      var completed = courseLessons.filter(
        function (l) { return l.completed; }).length;
      var totalXp = 0;
      Object.keys(xpByDay).forEach(function (date) {
        totalXp += xpByDay[date];
      });
      var streak = 0;
      if (asOf !== null) {
        var day = asOf;
        // Today pending does not break the streak.
        if (practiceDays.indexOf(formatDate(day)) < 0)
          day--;
        while (practiceDays.indexOf(
            formatDate(day)) >= 0) {
          streak++;
          day--;
        }
      }
      var skillMastery = {};
      SKILLS.forEach(function (skill) {
        var m = mastery[skill];
        skillMastery[skill] = m && m.attempts
          ? { attempts: m.attempts,
              correct: m.correct,
              masteryPermille: Math.round(
                m.correct * 1000 / m.attempts) }
          : { attempts: 0, correct: 0,
              masteryPermille: null };
      });
      stats.progressOps++;
      return { ok: true, action: action,
        summary: {
          courseId: course ? course.id : null,
          lessons: courseLessons.length,
          completedLessons: completed,
          completionPermille: courseLessons.length
            ? Math.round(completed * 1000 /
                courseLessons.length) : null,
          vocab: vocab.filter(function (v) {
            return !course || v.courseId === course.id;
          }).length,
          vocabDue: asOf === null ? null
            : vocab.filter(function (v) {
                return (!course ||
                  v.courseId === course.id) &&
                  parseDate(v.dueDate) <= asOf;
              }).length,
          mistakes: mistakes.length,
          totalXp: totalXp,
          xpToday: raw.asOfDate
            ? (xpByDay[raw.asOfDate] || 0) : null,
          dailyGoalXp: settings.dailyGoalXp,
          goalMet: raw.asOfDate
            ? (xpByDay[raw.asOfDate] || 0) >=
              settings.dailyGoalXp : null,
          streakDays: streak,
          skills: skillMastery,
          // Stated plainly: completion is not a
          // proficiency claim.
          proficiencyClaim: null },
        intents: [{ type: "language-progress",
          action: action,
          courseId: course ? course.id : null,
          completedLessons: completed,
          totalXp: totalXp, streakDays: streak,
          atMs: num(raw.nowMs) }] };
    }

    // exportLanguage: exports the language.
    function exportLanguage(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "summary";
      var text;
      if (format === "summary") {
        text = courses.map(function (c) {
          var own = lessons.filter(function (l) {
            return l.courseId === c.id;
          });
          return c.title + " (" + c.targetLang +
            ", " + c.level + "): " +
            own.filter(function (l) {
              return l.completed;
            }).length + "/" + own.length +
            " lessons complete";
        }).join("\n") + (courses.length ? "\n" : "");
      } else if (format === "vocab-tsv") {
        text = vocab.filter(function (v) {
          return !raw.courseId ||
            v.courseId === raw.courseId;
        }).map(function (v) {
          return v.term.replace(/\t|\n/g, " ") + "\t" +
            v.meaning.replace(/\t|\n/g, " ");
        }).join("\n") + (vocab.length ? "\n" : "");
      } else if (format === "json") {
        text = JSON.stringify({ courses: courses,
          lessons: lessons, vocab: vocab,
          xpByDay: xpByDay, mastery: mastery },
          null, 2) + "\n";
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      stats.exports++;
      return { ok: true, format: format, text: text,
        intents: [{ type: "language-export",
          format: format,
          courseId: raw.courseId || null,
          courses: courses.length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }

    return {
      courseOp: courseOp, lessonOp: lessonOp,
      practiceOp: practiceOp, progressOp: progressOp,
      exportLanguage: exportLanguage,
      // view: builds the read-only view of the current state.
      // UI: language learning surface descriptor/view.
      view: function () {
        return { courses: clone(courses),
          lessons: lessons.length,
          vocab: vocab.length,
          mistakes: mistakes.length,
          session: sessionView(),
          settings: clone(settings),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: language learning surface descriptor/view.
      descriptor: function () {
        return { kind: "panel",
          id: "language-learning",
          children: [{ kind: "col", children: [
            { kind: "label", label: courses.length +
              " courses, " + lessons.length +
              " lessons, " + vocab.length +
              " words" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var snapSession = null;
        if (session && session.state !== "done") {
          snapSession = clone(session);
          snapSession.state = "paused";
          snapSession.startedAtMs = null;
        }
        // Bound the XP/award ledgers in snapshots.
        var days = Object.keys(xpByDay).sort()
          .slice(-MAX_HISTORY);
        var xp = {}, awards = {};
        days.forEach(function (date) {
          xp[date] = xpByDay[date];
        });
        Object.keys(awarded).forEach(function (key) {
          if (days.indexOf(key.slice(0, 10)) >= 0)
            awards[key] = awarded[key];
        });
        return { version: 1, courses: clone(courses),
          lessons: clone(lessons),
          vocab: clone(vocab),
          mistakes: clone(mistakes),
          xpByDay: xp, awarded: awards,
          mastery: clone(mastery),
          practiceDays: practiceDays.slice(-730),
          session: snapSession,
          settings: clone(settings), seq: seq,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.courses) ||
            snap.courses.length > MAX_COURSES ||
            !Array.isArray(snap.lessons) ||
            snap.lessons.length > MAX_LESSONS ||
            !Array.isArray(snap.vocab) ||
            snap.vocab.length > MAX_VOCAB)
          return { ok: false, error: "bad-snapshot" };
        courses = snap.courses.filter(isObj).map(
          function (c) {
            return { id: oneLine(c.id, 64),
              title: oneLine(c.title, 100),
              targetLang: oneLine(c.targetLang, 16),
              nativeLang: oneLine(c.nativeLang, 16),
              level: LEVELS.indexOf(c.level) >= 0
                ? c.level : "A1",
              archived: !!c.archived };
          }).filter(function (c) {
            return c.id && c.targetLang &&
              c.nativeLang;
          });
        lessons = snap.lessons.filter(isObj).map(
          function (l) {
            if (!oneLine(l.id, 64) ||
                !findCourse(l.courseId) ||
                !Array.isArray(l.exercises))
              return null;
            return { id: oneLine(l.id, 64),
              courseId: l.courseId,
              title: oneLine(l.title, 100),
              unit: oneLine(l.unit, 100),
              skill: SKILLS.indexOf(l.skill) >= 0
                ? l.skill : "vocab",
              level: LEVELS.indexOf(l.level) >= 0
                ? l.level : "A1",
              prerequisites: Array.isArray(
                l.prerequisites)
                ? l.prerequisites.slice(0, 16)
                    .map(function (id) {
                      return oneLine(id, 64);
                    }) : [],
              exercises: clone(l.exercises.slice(0,
                64)),
              completed: !!l.completed,
              bestScorePermille: l.bestScorePermille ===
                null || l.bestScorePermille ===
                undefined ? null
                : intIn(l.bestScorePermille, 0, 1000,
                    0),
              attempts: intIn(l.attempts, 0, 10000,
                0) };
          }).filter(function (l) { return !!l; });
        vocab = snap.vocab.filter(isObj).map(
          function (v) {
            return { id: oneLine(v.id, 64),
              courseId: oneLine(v.courseId, 64),
              term: oneLine(v.term, 200),
              meaning: oneLine(v.meaning, 500),
              example: oneLine(v.example, 500),
              intervalDays: intIn(v.intervalDays, 0,
                365, 0),
              reps: intIn(v.reps, 0, 10000, 0),
              lapses: intIn(v.lapses, 0, 10000, 0),
              dueDate: parseDate(v.dueDate) === null
                ? "1970-01-01" : v.dueDate };
          }).filter(function (v) {
            return v.id && v.term && v.meaning &&
              findCourse(v.courseId);
          });
        mistakes = Array.isArray(snap.mistakes)
          ? clone(snap.mistakes.slice(0, MAX_QUEUE))
          : [];
        xpByDay = isObj(snap.xpByDay)
          ? clone(snap.xpByDay) : {};
        awarded = isObj(snap.awarded)
          ? clone(snap.awarded) : {};
        mastery = isObj(snap.mastery)
          ? clone(snap.mastery) : {};
        practiceDays = Array.isArray(snap.practiceDays)
          ? snap.practiceDays.filter(function (d) {
              return parseDate(d) !== null;
            }).slice(-730) : [];
        session = null;
        var sessionPaused = false;
        if (isObj(snap.session) &&
            Array.isArray(snap.session.queue) &&
            snap.session.queue.length <= MAX_QUEUE &&
            parseDate(snap.session.date) !== null) {
          session = clone(snap.session);
          session.state = "paused";
          session.startedAtMs = null;
          sessionPaused = true;
        }
        if (isObj(snap.settings)) {
          settings.dailyGoalXp = intIn(
            snap.settings.dailyGoalXp, 1, 1000,
            settings.dailyGoalXp);
          settings.strictDiacritics =
            !!snap.settings.strictDiacritics;
        }
        seq = Math.max(0, Math.floor(num(snap.seq) ||
          0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, courses: courses.length,
          lessons: lessons.length,
          vocab: vocab.length,
          sessionPaused: sessionPaused };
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
  return { createLanguageLearning:
    createLanguageLearning };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = LanguageLearning;
if (typeof globalThis !== "undefined")
  globalThis.LanguageLearning = LanguageLearning;
