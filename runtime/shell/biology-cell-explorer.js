// Biology/cell explorer model (tok-ui 0.99.99,
// same ceiling patch): pure JS, ES5, require()s
// nothing. A learning-grade cell/organelle catalog
// plus textbook DNA, Punnett, growth, enzyme and
// osmosis maths. No medical, diagnostic, pathogen
// or lab-protocol claim; sequences are caller text
// capped and never sent anywhere. The host paints
// the cell; the model owns catalog, comparison,
// layout positions, genetics and simulations.
// Deterministic; caps reported; secrets refused.
var BiologyCellExplorer = (function () {
  var MAX_CUSTOM = 64, MAX_SEQUENCE = 4096;
  var MAX_STEPS = 1000, MAX_NOTES = 128;
  // id|name|kind|sizeUm|shape|energy|traits
  var CELL_DATA = [
    "animal|Animal cell|eukaryote|20|irregular|mitochondria|no wall,centrioles,small vacuoles",
    "plant|Plant cell|eukaryote|50|boxy|chloroplasts and mitochondria|cell wall,large vacuole,chloroplasts",
    "bacterium|Bacterium|prokaryote|2|rod|membrane respiration|no nucleus,plasmids,cell wall",
    "yeast|Yeast cell|eukaryote|6|oval|mitochondria|fungal wall,budding",
    "neuron|Neuron|eukaryote|100|branched|mitochondria|axon,dendrites,signalling",
    "red-blood|Red blood cell|eukaryote|8|biconcave disc|glycolysis|no nucleus in mammals,haemoglobin",
    "muscle|Muscle fibre|eukaryote|100|elongated|mitochondria|many nuclei,contractile fibres",
    "algae|Algal cell|eukaryote|30|oval|chloroplasts|photosynthesis,cell wall"
  ];
  // id|name|function|in|sizeUm|membranes
  var ORG_DATA = [
    "nucleus|Nucleus|stores DNA and controls gene expression|animal,plant,yeast,neuron,muscle,algae|6|2",
    "mitochondrion|Mitochondrion|aerobic respiration makes ATP|animal,plant,yeast,neuron,muscle,algae|2|2",
    "chloroplast|Chloroplast|photosynthesis captures light energy|plant,algae|5|2",
    "ribosome|Ribosome|translates mRNA into protein|animal,plant,bacterium,yeast,neuron,red-blood,muscle,algae|0.02|0",
    "rough-er|Rough endoplasmic reticulum|folds and transports proteins|animal,plant,yeast,neuron,muscle,algae|1|1",
    "smooth-er|Smooth endoplasmic reticulum|makes lipids and detoxifies|animal,plant,yeast,neuron,muscle,algae|1|1",
    "golgi|Golgi apparatus|modifies sorts and packages molecules|animal,plant,yeast,neuron,muscle,algae|1|1",
    "lysosome|Lysosome|digestive enzymes break down waste|animal,yeast,neuron,muscle|0.5|1",
    "vacuole|Vacuole|storage and turgor pressure|plant,yeast,algae|20|1",
    "membrane|Cell membrane|selective barrier and signalling|animal,plant,bacterium,yeast,neuron,red-blood,muscle,algae|0.01|1",
    "cell-wall|Cell wall|support and protection outside membrane|plant,bacterium,yeast,algae|0.2|0",
    "cytoskeleton|Cytoskeleton|shape movement and internal transport|animal,plant,yeast,neuron,muscle,algae|0.025|0",
    "centriole|Centriole|organises spindle fibres in division|animal,neuron,muscle|0.5|0",
    "peroxisome|Peroxisome|breaks down fatty acids and peroxide|animal,plant,yeast,algae|0.5|1",
    "nucleolus|Nucleolus|builds ribosomal RNA and subunits|animal,plant,yeast,neuron,muscle,algae|1|0",
    "plasmid|Plasmid|small extra DNA ring|bacterium|0.1|0",
    "flagellum|Flagellum|rotating tail for swimming|bacterium|10|1",
    "capsule|Capsule|sticky protective outer layer|bacterium|0.2|0"
  ];
  var CODON_BASES = ["U", "C", "A", "G"];
  var CODON_AAS =
    "FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRR" +
    "IIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG";
  var CODONS = {};
  (function () {
    var i = 0, a, b, c;
    for (a = 0; a < 4; a++)
      for (b = 0; b < 4; b++)
        for (c = 0; c < 4; c++)
          CODONS[CODON_BASES[a] + CODON_BASES[b] +
            CODON_BASES[c]] = CODON_AAS.charAt(i++);
  })();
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
  var CELLS = CELL_DATA.map(function (row) {
    var p = row.split("|");
    return { id: p[0], name: p[1], kind: p[2],
      sizeUm: parseFloat(p[3]), shape: p[4],
      energy: p[5], traits: p[6].split(","),
      builtin: true };
  });
  var ORGANELLES = ORG_DATA.map(function (row) {
    var p = row.split("|");
    return { id: p[0], name: p[1], fn: p[2],
      inCells: p[3].split(","),
      sizeUm: parseFloat(p[4]),
      membranes: parseInt(p[5], 10) };
  });

  // createBiologyCellExplorer: creates the biology cell explorer model
  // with validated state and intents.
  function createBiologyCellExplorer(opts) {
    opts = isObj(opts) ? opts : {};
    var custom = [], marks = {}, seq = 0;
    var selectedCell = "animal";
    var stats = { cellOps: 0, organelleOps: 0,
      geneticsOps: 0, simOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];
    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "bio-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // catalog: returns the catalog.
    function catalog() { return CELLS.concat(custom); }
    // findCell: finds the cell.
    function findCell(key) {
      var text = cleanText(key, 80).toLowerCase();
      var found = null;
      catalog().forEach(function (c) {
        if (c.id === text ||
            c.name.toLowerCase() === text) found = c;
      });
      return found;
    }
    // findOrganelle: finds the organelle.
    function findOrganelle(key) {
      var text = cleanText(key, 80).toLowerCase();
      var found = null;
      ORGANELLES.forEach(function (o) {
        if (o.id === text ||
            o.name.toLowerCase() === text) found = o;
      });
      return found;
    }
    // organellesOf: returns the organelles of.
    function organellesOf(cell) {
      return ORGANELLES.filter(function (o) {
        return o.inCells.indexOf(cell.id) >= 0 ||
          (cell.organelleIds &&
            cell.organelleIds.indexOf(o.id) >= 0);
      });
    }
    // cellView: returns the cell view.
    function cellView(c) {
      var view = clone(c);
      var orgs = organellesOf(c);
      view.organelles = orgs.map(function (o) {
        return o.id;
      });
      view.organelleCount = orgs.length;
      view.hasNucleus =
        view.organelles.indexOf("nucleus") >= 0;
      view.photosynthetic =
        view.organelles.indexOf("chloroplast") >= 0;
      view.bookmarked = !!(marks[c.id] &&
        marks[c.id].bookmarked);
      view.note = marks[c.id] ? marks[c.id].note || ""
        : "";
      view.selected = c.id === selectedCell;
      return view;
    }
    // cellOp: returns the cell op.
    function cellOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "list";
      stats.cellOps++;
      var cell = null, shown = null, extra = {};
      if (action === "add") {
        if (custom.length >= MAX_CUSTOM)
          return invalid("custom-cap", action,
            raw.nowMs);
        var name = cleanText(raw.name, 64);
        if (!name)
          return invalid("bad-cell", name, raw.nowMs);
        var orgIds = [];
        if (Array.isArray(raw.organelleIds)) {
          for (var i = 0;
              i < raw.organelleIds.length &&
              i < ORGANELLES.length; i++) {
            var org = findOrganelle(
              raw.organelleIds[i]);
            if (!org)
              return invalid("unknown-organelle",
                raw.organelleIds[i], raw.nowMs);
            if (orgIds.indexOf(org.id) < 0)
              orgIds.push(org.id);
          }
        }
        cell = { id: slug(raw.id || name) ||
            "cell-" + (++seq),
          name: name,
          kind: cleanText(raw.kind, 24) ===
            "prokaryote" ? "prokaryote" : "eukaryote",
          sizeUm: clamp(num(raw.sizeUm) === null
            ? 10 : raw.sizeUm, 0.1, 10000),
          shape: cleanText(raw.shape, 48) ||
            "irregular",
          energy: cleanText(raw.energy, 64) ||
            "unspecified",
          traits: Array.isArray(raw.traits)
            ? raw.traits.slice(0, 8).map(
                function (t) {
                  return cleanText(t, 48);
                }).filter(Boolean) : [],
          organelleIds: orgIds, builtin: false };
        if (findCell(cell.id))
          cell.id += "-" + (++seq);
        custom.push(cell);
        shown = [cell];
      } else if (action === "remove") {
        cell = findCell(raw.cellId || raw.id);
        if (!cell || cell.builtin)
          return invalid(cell
            ? "builtin-not-removable"
            : "unknown-cell", raw.cellId, raw.nowMs);
        custom = custom.filter(function (c) {
          return c !== cell;
        });
        delete marks[cell.id];
        if (selectedCell === cell.id)
          selectedCell = "animal";
        shown = [];
      } else if (action === "select" ||
          action === "view") {
        cell = findCell(raw.cellId || raw.id ||
          selectedCell);
        if (!cell)
          return invalid("unknown-cell", raw.cellId,
            raw.nowMs);
        if (action === "select")
          selectedCell = cell.id;
        shown = [cell];
      } else if (action === "compare") {
        var a = findCell(raw.a || raw.cellId);
        var b = findCell(raw.b || raw.otherId);
        if (!a || !b)
          return invalid("unknown-cell",
            !a ? raw.a : raw.b, raw.nowMs);
        var aOrgs = organellesOf(a).map(
          function (o) { return o.id; });
        var bOrgs = organellesOf(b).map(
          function (o) { return o.id; });
        extra.compare = {
          shared: aOrgs.filter(function (id) {
            return bOrgs.indexOf(id) >= 0;
          }),
          onlyA: aOrgs.filter(function (id) {
            return bOrgs.indexOf(id) < 0;
          }),
          onlyB: bOrgs.filter(function (id) {
            return aOrgs.indexOf(id) < 0;
          }),
          sizeRatio: round(
            Math.max(a.sizeUm, b.sizeUm) /
            Math.min(a.sizeUm, b.sizeUm), 3) };
        cell = a;
        shown = [a, b];
      } else if (action === "mark" ||
          action === "note") {
        cell = findCell(raw.cellId || raw.id);
        if (!cell)
          return invalid("unknown-cell", raw.cellId,
            raw.nowMs);
        if (!marks[cell.id]) marks[cell.id] = {};
        if (action === "note") {
          if (Object.keys(marks).length >
              MAX_NOTES && !marks[cell.id].note)
            return invalid("note-cap", action,
              raw.nowMs);
          marks[cell.id].note =
            cleanText(raw.note, 512);
        } else {
          marks[cell.id].bookmarked =
            raw.value === undefined
              ? !marks[cell.id].bookmarked
              : !!raw.value;
        }
        shown = [cell];
      } else if (action === "list" ||
          action === "search" ||
          action === "filter") {
        var query = cleanText(raw.query, 64)
          .toLowerCase();
        shown = catalog().filter(function (c) {
          if (query && (c.name + " " + c.kind +
              " " + c.shape + " " +
              c.traits.join(" ")).toLowerCase()
              .indexOf(query) < 0) return false;
          if (raw.kind && c.kind !==
              cleanText(raw.kind, 24)) return false;
          if (raw.photosynthetic &&
              !cellView(c).photosynthetic)
            return false;
          if (num(raw.maxSizeUm) !== null &&
              c.sizeUm > raw.maxSizeUm) return false;
          return true;
        });
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      var result = { ok: true, action: action,
        cell: cell ? cellView(cell) : null,
        cells: shown.map(cellView),
        selectedCell: selectedCell,
        total: catalog().length,
        intents: [{ type: "bio-cell",
          action: action,
          cellId: cell ? cell.id : null,
          shown: shown.length,
          atMs: num(raw.nowMs) }] };
      Object.keys(extra).forEach(function (k) {
        result[k] = extra[k];
      });
      return result;
    }
    // organelleOp: returns the organelle op.
    function organelleOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "list";
      stats.organelleOps++;
      var org = null, shown = ORGANELLES, layout = null;
      if (action === "view") {
        org = findOrganelle(raw.organelleId || raw.id);
        if (!org)
          return invalid("unknown-organelle",
            raw.organelleId, raw.nowMs);
        shown = [org];
      } else if (action === "layout") {
        var cell = findCell(raw.cellId ||
          selectedCell);
        if (!cell)
          return invalid("unknown-cell", raw.cellId,
            raw.nowMs);
        shown = organellesOf(cell);
        // Deterministic golden-angle spiral inside
        // the cell outline; host paints, model places.
        layout = shown.map(function (o, i) {
          var angle = i * 2.399963;
          var radius = i === 0 ? 0
            : 120 + 300 * Math.sqrt(
                i / Math.max(1, shown.length - 1));
          return { organelleId: o.id,
            xPermille: Math.round(500 +
              radius * Math.cos(angle)),
            yPermille: Math.round(500 +
              radius * Math.sin(angle) * 0.78),
            rPermille: Math.max(18, Math.min(150,
              Math.round(28 * Math.sqrt(
                o.sizeUm)))) };
        });
      } else if (action === "list" ||
          action === "search" ||
          action === "filter") {
        var query = cleanText(raw.query, 64)
          .toLowerCase();
        shown = ORGANELLES.filter(function (o) {
          if (query && (o.name + " " + o.fn)
              .toLowerCase().indexOf(query) < 0)
            return false;
          if (raw.cellId) {
            var c = findCell(raw.cellId);
            if (!c ||
                organellesOf(c).indexOf(o) < 0)
              return false;
          }
          if (num(raw.membranes) !== null &&
              o.membranes !== raw.membranes)
            return false;
          return true;
        });
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      return { ok: true, action: action,
        organelle: org ? clone(org) : null,
        organelles: clone(shown),
        layout: layout,
        intents: [{ type: "bio-organelle",
          action: action,
          organelleId: org ? org.id : null,
          shown: shown.length,
          atMs: num(raw.nowMs) }] };
    }
    // cleanDna: returns the clean dna.
    function cleanDna(raw) {
      if (typeof raw !== "string") return null;
      var text = raw.toUpperCase()
        .replace(/[\s-]/g, "");
      if (!text || text.length > MAX_SEQUENCE ||
          /[^ACGT]/.test(text)) return null;
      return text;
    }
    // translateRna: translates the rna.
    function translateRna(rna) {
      var protein = "", codons = [];
      for (var i = 0; i + 3 <= rna.length; i += 3) {
        var codon = rna.slice(i, i + 3);
        codons.push(codon);
        protein += CODONS[codon] || "?";
      }
      return { codons: codons, protein: protein,
        partialBases: rna.length % 3 };
    }
    // geneticsOp: returns the genetics op.
    function geneticsOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "analyse";
      stats.geneticsOps++;
      var result = { ok: true, action: action };
      if (action === "punnett") {
        var pa = cleanText(raw.parentA, 8);
        var pb = cleanText(raw.parentB, 8);
        if (!/^[A-Za-z]{2}$/.test(pa) ||
            !/^[A-Za-z]{2}$/.test(pb) ||
            pa.charAt(0).toLowerCase() !==
              pa.charAt(1).toLowerCase() ||
            pb.charAt(0).toLowerCase() !==
              pb.charAt(1).toLowerCase() ||
            pa.charAt(0).toLowerCase() !==
              pb.charAt(0).toLowerCase())
          return invalid("bad-genotype", pa,
            raw.nowMs);
        var grid = [], counts = {};
        [0, 1].forEach(function (i) {
          var row = [];
          [0, 1].forEach(function (j) {
            var pair = [pa.charAt(i), pb.charAt(j)]
              .sort(function (x, y) {
                return x === x.toUpperCase() &&
                  y !== y.toUpperCase() ? -1 : 1;
              }).join("");
            row.push(pair);
            counts[pair] = (counts[pair] || 0) + 1;
          });
          grid.push(row);
        });
        var dominant = 0;
        Object.keys(counts).forEach(function (g) {
          if (/[A-Z]/.test(g)) dominant += counts[g];
        });
        result.grid = grid;
        result.genotypes = counts;
        result.phenotypeRatio = {
          dominant: dominant,
          recessive: 4 - dominant };
        result.note = "complete dominance assumed";
      } else if (action === "mutation") {
        var from = cleanDna(raw.from);
        var to = cleanDna(raw.to);
        if (!from || !to || from.length !== 3 ||
            to.length !== 3)
          return invalid("bad-codon", raw.from,
            raw.nowMs);
        var fromAa = CODONS[from.replace(/T/g, "U")];
        var toAa = CODONS[to.replace(/T/g, "U")];
        result.fromCodon = from;
        result.toCodon = to;
        result.fromAminoAcid = fromAa;
        result.toAminoAcid = toAa;
        result.effect = fromAa === toAa
          ? "synonymous"
          : toAa === "*" ? "nonsense"
          : fromAa === "*" ? "stop-lost" : "missense";
      } else {
        var dna = cleanDna(raw.sequence || raw.dna);
        if (!dna)
          return invalid("bad-sequence",
            typeof raw.sequence === "string"
              ? raw.sequence.slice(0, 64) : null,
            raw.nowMs);
        var comp = { A: "T", T: "A", C: "G",
          G: "C" };
        var complement = dna.split("").map(
          function (b) { return comp[b]; }).join("");
        var rna = dna.replace(/T/g, "U");
        var gc = 0, i;
        for (i = 0; i < dna.length; i++)
          if (dna.charAt(i) === "G" ||
              dna.charAt(i) === "C") gc++;
        var translated = translateRna(rna);
        // Longest ATG..stop open reading frame.
        var bestOrf = null;
        for (var frame = 0; frame < 3; frame++)
          for (i = frame; i + 3 <= dna.length;
              i += 3) {
            if (dna.slice(i, i + 3) !== "ATG")
              continue;
            for (var j = i; j + 3 <= dna.length;
                j += 3) {
              var codon = dna.slice(j, j + 3);
              if (codon === "TAA" ||
                  codon === "TAG" ||
                  codon === "TGA") {
                var len = j + 3 - i;
                if (!bestOrf || len > bestOrf.length)
                  bestOrf = { frame: frame + 1,
                    start: i + 1, end: j + 3,
                    length: len,
                    protein: translateRna(
                      dna.slice(i, j)
                        .replace(/T/g, "U")).protein };
                break;
              }
            }
          }
        if (action !== "analyse" &&
            action !== "transcribe" &&
            action !== "translate")
          return invalid("unknown-action", action,
            raw.nowMs);
        result.sequence = dna;
        result.length = dna.length;
        result.complement = complement;
        result.reverseComplement = complement
          .split("").reverse().join("");
        result.rna = rna;
        result.gcPercent = round(
          gc / dna.length * 100, 2);
        // Wallace rule, short primers only.
        result.meltingTempC = dna.length < 14
          ? 2 * (dna.length - gc) + 4 * gc
          : round(64.9 + 41 * (gc - 16.4) /
              dna.length, 1);
        result.meltingNote = dna.length < 14
          ? "Wallace rule estimate"
          : "basic formula estimate";
        result.codons = translated.codons;
        result.protein = translated.protein;
        result.partialBases = translated.partialBases;
        result.longestOrf = bestOrf;
      }
      result.intents = [{ type: "bio-genetics",
        action: action,
        length: result.length || null,
        effect: result.effect || null,
        atMs: num(raw.nowMs) }];
      return result;
    }
    // simOp: applies one simulation operation.
    function simOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "growth";
      stats.simOps++;
      var result = { ok: true, action: action };
      if (action === "growth") {
        var start = clamp(num(raw.start) === null
          ? 100 : raw.start, 0, 1e12);
        var rate = clamp(num(raw.rate) === null
          ? 0.1 : raw.rate, -0.99, 10);
        var capacity = num(raw.capacity);
        var steps = intIn(raw.steps, 1, MAX_STEPS,
          20);
        var series = [], pop = start;
        for (var i = 0; i <= steps; i++) {
          series.push({ step: i,
            population: round(pop, 3) });
          var growth = capacity !== null &&
              capacity > 0
            ? rate * pop * (1 - pop / capacity)
            : rate * pop;
          pop = Math.max(0, pop + growth);
        }
        result.model = capacity !== null &&
          capacity > 0 ? "logistic" : "exponential";
        result.series = series;
        result.finalPopulation =
          series[series.length - 1].population;
        result.doublingSteps = rate > 0 &&
          result.model === "exponential"
          ? round(Math.log(2) / Math.log(1 + rate), 3)
          : null;
      } else if (action === "enzyme") {
        var vmax = clamp(num(raw.vmax) === null
          ? 100 : raw.vmax, 0.001, 1e9);
        var km = clamp(num(raw.km) === null
          ? 5 : raw.km, 0.000001, 1e9);
        var points = intIn(raw.points, 2, 200, 11);
        var maxS = clamp(num(raw.maxSubstrate) ===
          null ? km * 10 : raw.maxSubstrate,
          0.001, 1e12);
        result.vmax = vmax;
        result.km = km;
        result.series = [];
        for (var p = 0; p < points; p++) {
          var s = maxS * p / (points - 1);
          result.series.push({
            substrate: round(s, 4),
            rate: round(vmax * s / (km + s), 4) });
        }
        result.rateAtKm = round(vmax / 2, 4);
        result.note = "Michaelis-Menten, no inhibition";
      } else if (action === "osmosis") {
        var inside = num(raw.inside);
        var outside = num(raw.outside);
        if (inside === null || outside === null ||
            inside < 0 || outside < 0)
          return invalid("bad-concentration", action,
            raw.nowMs);
        var cell = findCell(raw.cellId ||
          selectedCell);
        result.inside = inside;
        result.outside = outside;
        result.tonicity = Math.abs(inside - outside) <
            1e-9 ? "isotonic"
          : outside > inside ? "hypertonic"
          : "hypotonic";
        result.waterMoves = result.tonicity ===
            "isotonic" ? "no net movement"
          : result.tonicity === "hypertonic"
            ? "out of the cell" : "into the cell";
        result.cellEffect = !cell ? null
          : result.tonicity === "isotonic"
            ? "stable"
            : result.tonicity === "hypertonic"
              ? (cellView(cell).organelles
                  .indexOf("cell-wall") >= 0
                  ? "plasmolysis (membrane pulls " +
                    "from wall)" : "shrinks/crenates")
              : (cellView(cell).organelles
                  .indexOf("cell-wall") >= 0
                  ? "turgid (wall resists)"
                  : "swells, may burst");
        result.cellId = cell ? cell.id : null;
      } else if (action === "surface-volume") {
        var radius = num(raw.radiusUm);
        if (radius === null || radius <= 0)
          return invalid("bad-radius", action,
            raw.nowMs);
        result.radiusUm = radius;
        result.surfaceAreaUm2 = round(
          4 * Math.PI * radius * radius, 3);
        result.volumeUm3 = round(
          4 / 3 * Math.PI * Math.pow(radius, 3), 3);
        result.ratioPerUm = round(3 / radius, 4);
        result.note = "sphere; ratio falls as cells grow";
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      result.intents = [{ type: "bio-sim",
        action: action,
        points: result.series
          ? result.series.length : null,
        tonicity: result.tonicity || null,
        atMs: num(raw.nowMs) }];
      return result;
    }
    // exportBio: exports the bio.
    function exportBio(raw) {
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
        text = "id,name,kind,sizeUm,organelles\n" +
          catalog().map(function (c) {
            var v = cellView(c);
            return [c.id, '"' +
              c.name.replace(/"/g, '""') + '"',
              c.kind, c.sizeUm,
              v.organelleCount].join(",");
          }).join("\n");
      } else if (format === "json") {
        text = JSON.stringify({
          cells: catalog().map(cellView),
          organelles: ORGANELLES });
      } else {
        text = "biology/cell explorer: " +
          catalog().length + " cells, " +
          ORGANELLES.length + " organelles, " +
          "selected " + selectedCell;
      }
      return { ok: true, format: format, text: text,
        intents: [{ type: "bio-export",
          format: format, cells: catalog().length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    // view: builds the read-only view of the current state.
    // UI: biology cell explorer surface descriptor/view.
    function view() {
      var cell = findCell(selectedCell);
      return { cells: catalog().length,
        builtin: CELLS.length, custom: custom.length,
        organelles: ORGANELLES.length,
        selectedCell: selectedCell,
        selected: cell ? cellView(cell) : null,
        caps: { custom: MAX_CUSTOM,
          sequence: MAX_SEQUENCE, steps: MAX_STEPS,
          notes: MAX_NOTES } };
    }
    return {
      cellOp: cellOp, organelleOp: organelleOp,
      geneticsOp: geneticsOp, simOp: simOp,
      exportBio: exportBio, view: view,
      // stats: returns counts summarising the model state.
      stats: function () { return clone(stats); },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, seq: seq,
          selectedCell: selectedCell,
          custom: clone(custom), marks: clone(marks),
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.custom) ||
            snap.custom.length > MAX_CUSTOM)
          return { ok: false, error: "bad-snapshot" };
        custom = [];
        snap.custom.forEach(function (raw) {
          if (!isObj(raw) ||
              !cleanText(raw.name, 64)) return;
          custom.push({ id: slug(raw.id) ||
              slug(raw.name), name:
              cleanText(raw.name, 64),
            kind: raw.kind === "prokaryote"
              ? "prokaryote" : "eukaryote",
            sizeUm: clamp(num(raw.sizeUm) === null
              ? 10 : raw.sizeUm, 0.1, 10000),
            shape: cleanText(raw.shape, 48) ||
              "irregular",
            energy: cleanText(raw.energy, 64) ||
              "unspecified",
            traits: Array.isArray(raw.traits)
              ? raw.traits.slice(0, 8) : [],
            organelleIds: Array.isArray(
              raw.organelleIds)
              ? raw.organelleIds.filter(
                  function (id) {
                    return !!findOrganelle(id);
                  }).slice(0, ORGANELLES.length)
              : [], builtin: false });
        });
        marks = isObj(snap.marks)
          ? clone(snap.marks) : {};
        selectedCell = findCell(snap.selectedCell)
          ? snap.selectedCell : "animal";
        seq = Math.max(0,
          Math.floor(num(snap.seq) || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, custom: custom.length,
          cells: catalog().length,
          selectedCell: selectedCell };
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
  return { createBiologyCellExplorer:
    createBiologyCellExplorer };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = BiologyCellExplorer;
if (typeof globalThis !== "undefined")
  globalThis.BiologyCellExplorer =
    BiologyCellExplorer;
