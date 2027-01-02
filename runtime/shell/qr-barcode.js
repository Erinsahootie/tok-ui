// QR / barcode model (tok-ui 0.99.75): pure
// JS, ES5, require()s nothing. No camera, no
// QR matrix encoder: the host scans and renders
// QR matrices; this model owns payload building
// and parsing (URL, Wi-Fi, vCard-lite, mailto,
// sms, tel, geo, text), symbology validation
// with real check digits (EAN-13/8, UPC-A,
// ISBN-10/13, Code 39 mod-43), QR capacity
// planning (mode detection, UTF-8 byte count,
// smallest version 1-10 per error-correction
// level, module count, quiet zone, contrast-
// checked render plan), deterministic EAN/UPC
// bar patterns and SVG export, host-fed decode
// validation, and redacted history. Secrets
// (Wi-Fi passwords, otpauth) never enter
// intents, history or snapshots; otpauth secret
// values are refused outright (vault ref only,
// the host substitutes at render time).
var QrBarcode = (function () {
  var MAX_PAYLOAD = 4096, MAX_HISTORY = 200;
  var SYMBOLOGIES = ["qr", "ean13", "ean8",
    "upca", "isbn13", "isbn10", "code39",
    "code128"];
  // QR byte-mode capacities, versions 1-10.
  var QR_BYTE = {
    L: [17, 32, 53, 78, 106, 134, 154, 192, 230, 271],
    M: [14, 26, 42, 62, 84, 106, 122, 152, 180, 213],
    Q: [11, 20, 32, 46, 60, 74, 86, 108, 130, 151],
    H: [7, 14, 24, 34, 44, 58, 64, 84, 98, 119] };
  var QR_NUMERIC = {
    L: [41, 77, 127, 187, 255, 322, 370, 461, 552, 652],
    M: [34, 63, 101, 149, 202, 255, 293, 365, 432, 513],
    Q: [27, 48, 77, 111, 144, 178, 207, 259, 312, 364],
    H: [17, 34, 58, 82, 106, 139, 154, 202, 235, 288] };
  var QR_ALNUM = {
    L: [25, 47, 77, 114, 154, 195, 224, 279, 335, 395],
    M: [20, 38, 61, 90, 122, 154, 178, 221, 262, 311],
    Q: [16, 29, 47, 67, 87, 108, 125, 157, 189, 221],
    H: [10, 20, 35, 50, 64, 84, 93, 122, 143, 174] };
  var EAN_L = ["0001101", "0011001", "0010011",
    "0111101", "0100011", "0110001", "0101111",
    "0111011", "0110111", "0001011"];
  var EAN_G = ["0100111", "0110011", "0011011",
    "0100001", "0011101", "0111001", "0000101",
    "0010001", "0001001", "0010111"];
  var EAN_PARITY = ["LLLLLL", "LLGLGG", "LLGGLG",
    "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL",
    "LGLGLG", "LGLGGL", "LGGLGL"];
  var CODE39 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%";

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
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,
      " ").slice(0, cap);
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
  // utf8Length: returns the utf8 length.
  function utf8Length(text) {
    var n = 0;
    for (var i = 0; i < text.length; i++) {
      var cp = text.charCodeAt(i);
      if (cp < 128) n += 1;
      else if (cp < 2048) n += 2;
      else if (cp >= 55296 && cp <= 56319 &&
          i + 1 < text.length) { n += 4; i++; }
      else n += 3;
    }
    return n;
  }
  // qrMode: returns the qr mode.
  function qrMode(text) {
    if (/^[0-9]+$/.test(text)) return "numeric";
    if (/^[0-9A-Z $%*+\-./:]+$/.test(text))
      return "alphanumeric";
    return "byte";
  }
  // eanCheck: checks the ean.
  function eanCheck(digits) {
    // digits without check digit; weights 3,1 from
    // the right for EAN-13/UPC-A/EAN-8 alike.
    var sum = 0;
    for (var i = 0; i < digits.length; i++) {
      var fromRight = digits.length - i;
      sum += Number(digits.charAt(i)) *
        (fromRight % 2 === 1 ? 3 : 1);
    }
    return String((10 - sum % 10) % 10);
  }
  // isbn10Check: checks the isbn10.
  function isbn10Check(digits9) {
    var sum = 0;
    for (var i = 0; i < 9; i++)
      sum += Number(digits9.charAt(i)) * (10 - i);
    // check: checks.
    var check = (11 - sum % 11) % 11;
    return check === 10 ? "X" : String(check);
  }
  // code39Check: checks the code39.
  function code39Check(text) {
    var sum = 0;
    for (var i = 0; i < text.length; i++)
      sum += CODE39.indexOf(text.charAt(i));
    return CODE39.charAt(sum % 43);
  }
  // invert: returns the invert.
  function invert(bits) {
    return bits.split("").map(function (b) {
      return b === "1" ? "0" : "1";
    }).join("");
  }
  // barsFor: returns the bars for.
  function barsFor(symbology, code) {
    var i, out = "101";
    if (symbology === "ean13" ||
        symbology === "isbn13") {
      var parity = EAN_PARITY[Number(code.charAt(0))];
      for (i = 1; i <= 6; i++)
        out += parity.charAt(i - 1) === "L"
          ? EAN_L[Number(code.charAt(i))]
          : EAN_G[Number(code.charAt(i))];
      out += "01010";
      for (i = 7; i <= 12; i++)
        out += invert(EAN_L[Number(code.charAt(i))]);
      return out + "101";
    }
    if (symbology === "upca") {
      for (i = 0; i <= 5; i++)
        out += EAN_L[Number(code.charAt(i))];
      out += "01010";
      for (i = 6; i <= 11; i++)
        out += invert(EAN_L[Number(code.charAt(i))]);
      return out + "101";
    }
    if (symbology === "ean8") {
      for (i = 0; i <= 3; i++)
        out += EAN_L[Number(code.charAt(i))];
      out += "01010";
      for (i = 4; i <= 7; i++)
        out += invert(EAN_L[Number(code.charAt(i))]);
      return out + "101";
    }
    return null;
  }
  // validateCode: validates the code.
  function validateCode(symbology, rawCode) {
    var code = oneLine(rawCode, 128)
      .replace(/[\s-]/g, "");
    var out = { symbology: symbology, code: code,
      valid: false, checkDigit: null,
      normalized: null, problems: [] };
    if (symbology === "ean13" ||
        symbology === "isbn13" ||
        symbology === "upca" ||
        symbology === "ean8") {
      var want = symbology === "ean8" ? 8
        : symbology === "upca" ? 12 : 13;
      if (!/^[0-9]+$/.test(code) ||
          code.length !== want) {
        out.problems.push("length-or-digits");
        return out;
      }
      out.checkDigit = eanCheck(code.slice(0, -1));
      out.valid = out.checkDigit ===
        code.charAt(code.length - 1);
      if (!out.valid) out.problems.push("check-digit");
      if (symbology === "isbn13" &&
          code.slice(0, 3) !== "978" &&
          code.slice(0, 3) !== "979") {
        out.valid = false;
        out.problems.push("isbn-prefix");
      }
      out.normalized = symbology === "upca"
        ? "0" + code : code;
      return out;
    }
    if (symbology === "isbn10") {
      code = code.toUpperCase();
      out.code = code;
      if (!/^[0-9]{9}[0-9X]$/.test(code)) {
        out.problems.push("length-or-digits");
        return out;
      }
      out.checkDigit = isbn10Check(code.slice(0, 9));
      out.valid = out.checkDigit === code.charAt(9);
      if (!out.valid) out.problems.push("check-digit");
      var core = "978" + code.slice(0, 9);
      out.normalized = core + eanCheck(core);
      return out;
    }
    if (symbology === "code39") {
      code = code.toUpperCase().replace(/^\*|\*$/g, "");
      out.code = code;
      if (!code || code.length > 64 ||
          code.split("").some(function (ch) {
            return CODE39.indexOf(ch) < 0;
          })) {
        out.problems.push("charset-or-length");
        return out;
      }
      out.checkDigit = code39Check(code);
      out.valid = true;
      out.normalized = "*" + code + "*";
      return out;
    }
    if (symbology === "code128") {
      if (!code || code.length > 128 ||
          /[^\x20-\x7e]/.test(code)) {
        out.problems.push("charset-or-length");
        return out;
      }
      out.valid = true;
      out.normalized = code;
      out.note = "checksum depends on host code-set " +
        "sequence; not computed here";
      return out;
    }
    out.problems.push("unknown-symbology");
    return out;
  }
  // escapeWifi: escapes the wifi.
  function escapeWifi(v) {
    return v.replace(/([\\;,:"])/g, "\\$1");
  }
  // redact: returns the redact.
  function redact(payload, kind) {
    if (kind === "wifi")
      return payload.replace(/P:[^;]*/, "P:***");
    if (kind === "otpauth")
      return payload.replace(/secret=[^&]*/i,
        "secret=***");
    return payload;
  }
  // parsePayload: parses the payload.
  function parsePayload(payload) {
    var lower = payload.toLowerCase();
    if (lower.indexOf("wifi:") === 0) {
      var fields = {};
      payload.slice(5).split(";").forEach(
        function (part) {
          var at = part.indexOf(":");
          if (at > 0)
            fields[part.slice(0, at)] =
              part.slice(at + 1);
        });
      return { kind: "wifi", ssid: fields.S || null,
        security: fields.T || "nopass",
        hidden: fields.H === "true",
        hasPassword: !!fields.P, sensitive: !!fields.P };
    }
    if (lower.indexOf("otpauth://") === 0)
      return { kind: "otpauth", sensitive: true,
        label: oneLine(payload.slice(10)
          .split("?")[0], 128) };
    if (/^https?:\/\//i.test(payload))
      return { kind: "url", url: payload,
        secure: /^https:/i.test(payload) };
    if (lower.indexOf("mailto:") === 0)
      return { kind: "email",
        address: payload.slice(7).split("?")[0] };
    if (lower.indexOf("tel:") === 0)
      return { kind: "phone",
        number: payload.slice(4) };
    if (lower.indexOf("smsto:") === 0 ||
        lower.indexOf("sms:") === 0)
      return { kind: "sms",
        number: payload.split(":")[1].split("?")[0] };
    if (lower.indexOf("geo:") === 0) {
      var coords = payload.slice(4).split(",");
      return { kind: "geo",
        lat: num(parseFloat(coords[0])),
        lon: num(parseFloat(coords[1])) };
    }
    if (lower.indexOf("begin:vcard") === 0)
      return { kind: "vcard",
        name: (payload.match(/^FN:(.*)$/m) || [])[1] ||
          null };
    return { kind: "text" };
  }

  // createQrBarcode: creates the qr barcode model with validated state
  // and intents.
  function createQrBarcode(opts) {
    opts = isObj(opts) ? opts : {};
    var history = [], seq = 0, last = null;
    var stats = { encoded: 0, decoded: 0,
      validated: 0, historyOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "code-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // remember: remembers.
    function remember(kind, symbology, payload,
        nowMs, extra) {
      seq++;
      var entry = { id: "code-" + seq, kind: kind,
        symbology: symbology,
        payload: redact(payload, kind),
        sensitive: redact(payload, kind) !== payload,
        favorite: false, atMs: num(nowMs) };
      if (extra) Object.keys(extra).forEach(
        function (k) { entry[k] = extra[k]; });
      history.unshift(entry);
      if (history.length > MAX_HISTORY)
        history.splice(MAX_HISTORY);
      return entry;
    }
    // buildPayload: builds the payload.
    function buildPayload(raw) {
      var kind = raw.kind || "text";
      if (kind === "text") {
        var text = cleanText(raw.text, MAX_PAYLOAD);
        return text ? { payload: text, kind: kind }
          : { error: "empty-payload" };
      }
      if (kind === "url") {
        var url = oneLine(raw.url, 2048);
        if (!/^https?:\/\/[^\s]+$/i.test(url))
          return { error: "bad-url" };
        return { payload: url, kind: kind,
          warnings: /^https:/i.test(url) ? []
            : ["insecure-http"] };
      }
      if (kind === "wifi") {
        var ssid = oneLine(raw.ssid, 32);
        if (!ssid) return { error: "bad-ssid" };
        var security = ["WPA", "WEP", "nopass"]
          .indexOf(raw.security) >= 0
          ? raw.security : "WPA";
        var password = typeof raw.password ===
          "string" ? raw.password.slice(0, 63) : "";
        if (security !== "nopass" && !password)
          return { error: "password-required" };
        if (security === "WPA" && password.length < 8)
          return { error: "password-too-short" };
        return { kind: kind, payload: "WIFI:T:" +
          security + ";S:" + escapeWifi(ssid) + ";" +
          (password ? "P:" + escapeWifi(password) +
            ";" : "") +
          (raw.hidden ? "H:true;" : "") + ";" };
      }
      if (kind === "email") {
        var address = oneLine(raw.address, 254);
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address))
          return { error: "bad-address" };
        var q = [];
        if (raw.subject)
          q.push("subject=" + encodeURIComponent(
            oneLine(raw.subject, 256)));
        if (raw.body)
          q.push("body=" + encodeURIComponent(
            cleanText(raw.body, 1024)));
        return { kind: kind, payload: "mailto:" +
          address + (q.length ? "?" + q.join("&")
            : "") };
      }
      if (kind === "phone" || kind === "sms") {
        var number = oneLine(raw.number, 32)
          .replace(/[\s()-]/g, "");
        if (!/^\+?[0-9]{3,15}$/.test(number))
          return { error: "bad-number" };
        return { kind: kind, payload: kind === "phone"
          ? "tel:" + number
          : "sms:" + number + (raw.body
              ? "?&body=" + encodeURIComponent(
                  cleanText(raw.body, 512)) : "") };
      }
      if (kind === "geo") {
        var lat = num(raw.lat), lon = num(raw.lon);
        if (lat === null || lon === null ||
            lat < -90 || lat > 90 ||
            lon < -180 || lon > 180)
          return { error: "bad-coordinates" };
        return { kind: kind, payload: "geo:" + lat +
          "," + lon + (raw.label
            ? "?q=" + encodeURIComponent(
                oneLine(raw.label, 128)) : "") };
      }
      if (kind === "vcard") {
        var name = oneLine(raw.name, 128);
        if (!name) return { error: "bad-name" };
        var lines = ["BEGIN:VCARD", "VERSION:3.0",
          "FN:" + name.replace(/([,;\\])/g, "\\$1")];
        if (raw.phone)
          lines.push("TEL:" + oneLine(raw.phone, 32));
        if (raw.email)
          lines.push("EMAIL:" + oneLine(raw.email, 254));
        if (raw.org)
          lines.push("ORG:" + oneLine(raw.org, 128));
        lines.push("END:VCARD");
        return { kind: kind,
          payload: lines.join("\n") };
      }
      if (kind === "otpauth") {
        // Secret values refused: host substitutes the
        // vault reference at render time.
        if (raw.secret)
          return { error: "secret-refused-vault-ref" };
        var label = oneLine(raw.label, 128);
        var vaultRef = oneLine(raw.vaultRef, 128);
        if (!label || !vaultRef)
          return { error: "vault-ref-required" };
        return { kind: kind, payload:
          "otpauth://totp/" +
          encodeURIComponent(label) +
          "?secret={{vault:" + vaultRef + "}}" +
          (raw.issuer ? "&issuer=" +
            encodeURIComponent(oneLine(raw.issuer, 64))
            : "") };
      }
      return { error: "bad-kind:" + kind };
    }
    // encode: encodes.
    function encode(raw) {
      raw = isObj(raw) ? raw : {};
      var symbology = raw.symbology || "qr";
      if (SYMBOLOGIES.indexOf(symbology) < 0)
        return invalid("bad-symbology", symbology,
          raw.nowMs);
      if (symbology !== "qr") {
        var check = validateCode(symbology, raw.code);
        if (!check.valid)
          return invalid("invalid-code:" +
            check.problems.join(","), raw.code,
            raw.nowMs);
        var bars = barsFor(symbology, check.code);
        var entry = remember("barcode", symbology,
          check.code, raw.nowMs,
          { normalized: check.normalized });
        last = { symbology: symbology,
          payload: check.code, bars: bars };
        stats.encoded++;
        return { ok: true, symbology: symbology,
          code: check.code,
          normalized: check.normalized,
          checkDigit: check.checkDigit, bars: bars,
          historyId: entry.id,
          intents: [{ type: "code-encode",
            symbology: symbology, kind: "barcode",
            chars: check.code.length, version: null,
            atMs: num(raw.nowMs) }] };
      }
      var built = buildPayload(raw);
      if (built.error)
        return invalid(built.error, raw.kind,
          raw.nowMs);
      var payload = built.payload;
      if (payload.length > MAX_PAYLOAD)
        return invalid("payload-too-long", built.kind,
          raw.nowMs);
      var level = ["L", "M", "Q", "H"]
        .indexOf(raw.errorCorrection) >= 0
        ? raw.errorCorrection : "M";
      var mode = qrMode(payload);
      var size = mode === "byte"
        ? utf8Length(payload) : payload.length;
      var table = mode === "numeric" ? QR_NUMERIC
        : mode === "alphanumeric" ? QR_ALNUM
        : QR_BYTE;
      var version = null;
      for (var v = 0; v < 10; v++) {
        if (size <= table[level][v]) {
          version = v + 1;
          break;
        }
      }
      if (version === null)
        return invalid("payload-exceeds-qr-v10-" +
          level, built.kind, raw.nowMs);
      var modules = 21 + 4 * (version - 1);
      var quiet = clamp(Math.floor(
        num(raw.quietZone) || 4), 0, 16);
      // warnings: returns the warnings.
      var warnings = (built.warnings || []).slice();
      if (quiet < 4) warnings.push("quiet-zone-small");
      var fg = /^#[0-9a-fA-F]{6}$/.test(raw.foreground || "")
        ? raw.foreground : "#000000";
      var bg = /^#[0-9a-fA-F]{6}$/.test(raw.background || "")
        ? raw.background : "#ffffff";
      // luminance: returns the luminance.
      function luminance(hex) {
        var rgb = [1, 3, 5].map(function (i) {
          var c = parseInt(hex.slice(i, i + 2), 16) /
            255;
          return c <= 0.03928 ? c / 12.92
            : Math.pow((c + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * rgb[0] + 0.7152 * rgb[1] +
          0.0722 * rgb[2];
      }
      var l1 = luminance(fg), l2 = luminance(bg);
      // contrast: returns the contrast.
      var contrast = (Math.max(l1, l2) + 0.05) /
        (Math.min(l1, l2) + 0.05);
      if (contrast < 4.5) warnings.push("low-contrast");
      if (l1 > l2) warnings.push("inverted-colors");
      var px = clamp(Math.floor(num(raw.sizePx) || 256),
        64, 4096);
      var totalModules = modules + quiet * 2;
      var scale = Math.max(1,
        Math.floor(px / totalModules));
      var entry2 = remember(built.kind, "qr", payload,
        raw.nowMs, { version: version });
      last = { symbology: "qr", payload: payload,
        kind: built.kind };
      stats.encoded++;
      return { ok: true, symbology: "qr",
        kind: built.kind, payload: payload,
        mode: mode, bytes: utf8Length(payload),
        errorCorrection: level, version: version,
        capacity: table[level][version - 1],
        modules: modules,
        renderPlan: { sizePx: scale * totalModules,
          scale: scale, quietZone: quiet,
          foreground: fg, background: bg,
          contrastPermille: Math.round(
            contrast * 1000) },
        warnings: warnings, historyId: entry2.id,
        intents: [{ type: "code-encode",
          symbology: "qr", kind: built.kind,
          chars: payload.length, version: version,
          atMs: num(raw.nowMs) }] };
    }
    // decode: decodes.
    function decode(raw) {
      raw = isObj(raw) ? raw : {};
      var symbology = raw.symbology || "qr";
      if (SYMBOLOGIES.indexOf(symbology) < 0)
        return invalid("bad-symbology", symbology,
          raw.nowMs);
      var payload = cleanText(raw.payload,
        MAX_PAYLOAD + 1);
      if (!payload)
        return invalid("empty-payload", null,
          raw.nowMs);
      if (payload.length > MAX_PAYLOAD)
        return invalid("payload-too-long", symbology,
          raw.nowMs);
      var confidence = num(raw.confidence);
      if (confidence !== null &&
          (confidence < 0 || confidence > 1))
        return invalid("bad-confidence", symbology,
          raw.nowMs);
      var warnings = [], parsed = null, check = null;
      if (symbology === "qr") {
        parsed = parsePayload(payload);
        if (parsed.kind === "url" && !parsed.secure)
          warnings.push("insecure-http");
        if (parsed.kind === "wifi" &&
            parsed.security === "nopass")
          warnings.push("open-wifi");
        if (parsed.sensitive)
          warnings.push("sensitive-payload");
      } else {
        check = validateCode(symbology, payload);
        if (!check.valid)
          warnings.push("check-digit-or-format");
        parsed = { kind: "barcode",
          normalized: check.normalized };
      }
      if (confidence !== null && confidence < 0.5)
        warnings.push("low-confidence");
      var bounds = null;
      if (isObj(raw.bounds)) {
        bounds = { x: clamp(Math.floor(
            num(raw.bounds.x) || 0), 0, 100000),
          y: clamp(Math.floor(num(raw.bounds.y) || 0),
            0, 100000),
          w: clamp(Math.floor(num(raw.bounds.w) || 0),
            0, 100000),
          h: clamp(Math.floor(num(raw.bounds.h) || 0),
            0, 100000) };
        if (!bounds.w || !bounds.h)
          warnings.push("degenerate-bounds");
      }
      var entry = remember(parsed.kind, symbology,
        payload, raw.nowMs, { decoded: true });
      stats.decoded++;
      return { ok: true, symbology: symbology,
        parsed: parsed, check: check,
        confidence: confidence, bounds: bounds,
        warnings: warnings, historyId: entry.id,
        payload: redact(payload, parsed.kind),
        intents: [{ type: "code-decode",
          symbology: symbology, kind: parsed.kind,
          chars: payload.length,
          warnings: warnings.length,
          atMs: num(raw.nowMs) }] };
    }
    // validate: validates.
    function validate(raw) {
      raw = isObj(raw) ? raw : {};
      var symbology = raw.symbology || "ean13";
      if (SYMBOLOGIES.indexOf(symbology) < 0 ||
          symbology === "qr")
        return invalid("bad-symbology", symbology,
          raw.nowMs);
      var check = validateCode(symbology, raw.code);
      // Incomplete code: report the check digit that
      // would complete it, without calling it valid.
      var code = oneLine(raw.code, 128)
        .replace(/[\s-]/g, "");
      var completeWith = null;
      if ((symbology === "ean13" ||
            symbology === "isbn13") &&
          /^[0-9]{12}$/.test(code))
        completeWith = code + eanCheck(code);
      else if (symbology === "upca" &&
          /^[0-9]{11}$/.test(code))
        completeWith = code + eanCheck(code);
      else if (symbology === "ean8" &&
          /^[0-9]{7}$/.test(code))
        completeWith = code + eanCheck(code);
      else if (symbology === "isbn10" &&
          /^[0-9]{9}$/.test(code))
        completeWith = code + isbn10Check(code);
      stats.validated++;
      return { ok: true, check: check,
        completeWith: completeWith,
        bars: check.valid
          ? barsFor(symbology, check.code) : null,
        intents: [{ type: "code-validate",
          symbology: symbology, valid: check.valid,
          problems: check.problems.length,
          atMs: num(raw.nowMs) }] };
    }
    // historyOp: returns the history op.
    function historyOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (action === "clear") {
        if (!raw.confirm)
          return invalid("confirm-required", action,
            raw.nowMs);
        history = history.filter(function (h) {
          return h.favorite && !raw.includeFavorites;
        });
      } else if (action === "favorite" ||
          action === "remove") {
        var at = -1;
        history.forEach(function (h, i) {
          if (h.id === raw.id) at = i;
        });
        if (at < 0)
          return invalid("unknown-entry", raw.id,
            raw.nowMs);
        if (action === "favorite")
          history[at].favorite =
            !history[at].favorite;
        else history.splice(at, 1);
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.historyOps++;
      return { ok: true, action: action,
        entries: clone(history),
        intents: [{ type: "code-history",
          action: action, entries: history.length,
          atMs: num(raw.nowMs) }] };
    }
    // exportCode: exports the code.
    function exportCode(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "manifest";
      var text;
      if (format === "svg-bars") {
        if (!last || !last.bars)
          return invalid("no-barcode-encoded", format,
            raw.nowMs);
        var moduleW = clamp(Math.floor(
          num(raw.moduleWidth) || 2), 1, 16);
        var height = clamp(Math.floor(
          num(raw.height) || 64), 16, 512);
        var rects = [];
        for (var i = 0; i < last.bars.length; i++) {
          if (last.bars.charAt(i) === "1")
            rects.push("<rect x=\"" +
              (i + 10) * moduleW + "\" y=\"0\" width=\"" +
              moduleW + "\" height=\"" + height +
              "\"/>");
        }
        text = "<svg xmlns=\"http://www.w3.org/2000/svg\"" +
          " width=\"" + (last.bars.length + 20) *
            moduleW + "\" height=\"" + height +
          "\"><rect width=\"100%\" height=\"100%\" " +
          "fill=\"#ffffff\"/><g fill=\"#000000\">" +
          rects.join("") + "</g></svg>\n";
      } else if (format === "manifest") {
        text = JSON.stringify({ entries: history },
          null, 2) + "\n";
      } else if (format === "text") {
        if (!last)
          return invalid("nothing-encoded", format,
            raw.nowMs);
        var parsed = parsePayload(last.payload);
        if (parsed.sensitive && !raw.confirm)
          return invalid("confirm-required", format,
            raw.nowMs);
        text = last.payload + "\n";
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      if (text.length > 262144)
        return invalid("export-too-large", format,
          raw.nowMs);
      stats.exports++;
      return { ok: true, format: format, text: text,
        entries: history.length,
        intents: [{ type: "code-export",
          format: format, entries: history.length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    return {
      encode: encode,
      decode: decode,
      validate: validate,
      historyOp: historyOp,
      exportCode: exportCode,
      // view: builds the read-only view of the current state.
      // UI: qr barcode surface descriptor/view.
      view: function () {
        return { history: clone(history),
          lastSymbology: last ? last.symbology : null,
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: qr barcode surface descriptor/view.
      descriptor: function () {
        return { kind: "panel", id: "qr-barcode",
          children: [{ kind: "col", children: [
            { kind: "label", label: history.length +
              " codes, last " + (last
                ? last.symbology : "none") }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        // History is already redacted; the live
        // payload (possibly a Wi-Fi password) is not.
        return { version: 1, history: clone(history),
          seq: seq, counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.history) ||
            snap.history.length > MAX_HISTORY)
          return { ok: false, error: "bad-snapshot" };
        var next = [];
        for (var i = 0; i < snap.history.length; i++) {
          var h = snap.history[i];
          if (!isObj(h) ||
              typeof h.payload !== "string" ||
              SYMBOLOGIES.indexOf(h.symbology) < 0)
            return { ok: false,
              error: "bad-snapshot" };
          next.push({ id: oneLine(h.id, 32) ||
              "code-" + (i + 1),
            kind: oneLine(h.kind, 32) || "text",
            symbology: h.symbology,
            payload: redact(cleanText(h.payload,
              MAX_PAYLOAD), oneLine(h.kind, 32)),
            sensitive: !!h.sensitive,
            favorite: !!h.favorite,
            decoded: !!h.decoded,
            version: num(h.version),
            normalized: oneLine(h.normalized, 128) ||
              null,
            atMs: num(h.atMs) });
        }
        history = next;
        last = null;
        seq = Math.max(0, Math.floor(num(snap.seq) || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, entries: history.length };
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
  return { createQrBarcode: createQrBarcode };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = QrBarcode;
if (typeof globalThis !== "undefined")
  globalThis.QrBarcode = QrBarcode;
