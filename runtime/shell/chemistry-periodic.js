// Chemistry/periodic-table model (tok-ui
// 0.99.95): pure JS, ES5, require()s nothing.
// A deterministic reference + arithmetic model:
// no renderer, no lab hardware, no synthesis
// instructions and no safety-data substitute.
// The host paints table/compound descriptors;
// the model owns all 118 elements (symbol,
// name, standard atomic weight, group, period,
// category, Pauling electronegativity where
// commonly quoted), generated electron
// configuration, formula parsing (parentheses,
// hydrates, charge), molar mass/composition,
// empirical formula, equation balancing by
// exact rational nullspace, stoichiometry with
// limiting reagent, solution dilution/pH
// arithmetic, saved compounds and a lab
// inventory with caller hazard tags. Caps are
// reported; secrets are refused.
var ChemistryPeriodic = (function () {
  var MAX_SAVED = 128, MAX_LAB = 128;
  var MAX_FORMULA = 200, MAX_SPECIES = 12;
  // symbol,name,mass,group,period,category,EN
  // group 0 = f-block row. EN 0 = not quoted.
  var DATA = [
    "H,Hydrogen,1.008,1,1,nonmetal,2.20",
    "He,Helium,4.003,18,1,noble,0",
    "Li,Lithium,6.94,1,2,alkali,0.98",
    "Be,Beryllium,9.012,2,2,alkaline,1.57",
    "B,Boron,10.81,13,2,metalloid,2.04",
    "C,Carbon,12.011,14,2,nonmetal,2.55",
    "N,Nitrogen,14.007,15,2,nonmetal,3.04",
    "O,Oxygen,15.999,16,2,nonmetal,3.44",
    "F,Fluorine,18.998,17,2,halogen,3.98",
    "Ne,Neon,20.180,18,2,noble,0",
    "Na,Sodium,22.990,1,3,alkali,0.93",
    "Mg,Magnesium,24.305,2,3,alkaline,1.31",
    "Al,Aluminium,26.982,13,3,post-transition,1.61",
    "Si,Silicon,28.085,14,3,metalloid,1.90",
    "P,Phosphorus,30.974,15,3,nonmetal,2.19",
    "S,Sulfur,32.06,16,3,nonmetal,2.58",
    "Cl,Chlorine,35.45,17,3,halogen,3.16",
    "Ar,Argon,39.948,18,3,noble,0",
    "K,Potassium,39.098,1,4,alkali,0.82",
    "Ca,Calcium,40.078,2,4,alkaline,1.00",
    "Sc,Scandium,44.956,3,4,transition,1.36",
    "Ti,Titanium,47.867,4,4,transition,1.54",
    "V,Vanadium,50.942,5,4,transition,1.63",
    "Cr,Chromium,51.996,6,4,transition,1.66",
    "Mn,Manganese,54.938,7,4,transition,1.55",
    "Fe,Iron,55.845,8,4,transition,1.83",
    "Co,Cobalt,58.933,9,4,transition,1.88",
    "Ni,Nickel,58.693,10,4,transition,1.91",
    "Cu,Copper,63.546,11,4,transition,1.90",
    "Zn,Zinc,65.38,12,4,transition,1.65",
    "Ga,Gallium,69.723,13,4,post-transition,1.81",
    "Ge,Germanium,72.630,14,4,metalloid,2.01",
    "As,Arsenic,74.922,15,4,metalloid,2.18",
    "Se,Selenium,78.971,16,4,nonmetal,2.55",
    "Br,Bromine,79.904,17,4,halogen,2.96",
    "Kr,Krypton,83.798,18,4,noble,3.00",
    "Rb,Rubidium,85.468,1,5,alkali,0.82",
    "Sr,Strontium,87.62,2,5,alkaline,0.95",
    "Y,Yttrium,88.906,3,5,transition,1.22",
    "Zr,Zirconium,91.224,4,5,transition,1.33",
    "Nb,Niobium,92.906,5,5,transition,1.60",
    "Mo,Molybdenum,95.95,6,5,transition,2.16",
    "Tc,Technetium,98,7,5,transition,1.90",
    "Ru,Ruthenium,101.07,8,5,transition,2.20",
    "Rh,Rhodium,102.91,9,5,transition,2.28",
    "Pd,Palladium,106.42,10,5,transition,2.20",
    "Ag,Silver,107.87,11,5,transition,1.93",
    "Cd,Cadmium,112.41,12,5,transition,1.69",
    "In,Indium,114.82,13,5,post-transition,1.78",
    "Sn,Tin,118.71,14,5,post-transition,1.96",
    "Sb,Antimony,121.76,15,5,metalloid,2.05",
    "Te,Tellurium,127.60,16,5,metalloid,2.10",
    "I,Iodine,126.90,17,5,halogen,2.66",
    "Xe,Xenon,131.29,18,5,noble,2.60",
    "Cs,Caesium,132.91,1,6,alkali,0.79",
    "Ba,Barium,137.33,2,6,alkaline,0.89",
    "La,Lanthanum,138.91,0,6,lanthanide,1.10",
    "Ce,Cerium,140.12,0,6,lanthanide,1.12",
    "Pr,Praseodymium,140.91,0,6,lanthanide,1.13",
    "Nd,Neodymium,144.24,0,6,lanthanide,1.14",
    "Pm,Promethium,145,0,6,lanthanide,0",
    "Sm,Samarium,150.36,0,6,lanthanide,1.17",
    "Eu,Europium,151.96,0,6,lanthanide,0",
    "Gd,Gadolinium,157.25,0,6,lanthanide,1.20",
    "Tb,Terbium,158.93,0,6,lanthanide,0",
    "Dy,Dysprosium,162.50,0,6,lanthanide,1.22",
    "Ho,Holmium,164.93,0,6,lanthanide,1.23",
    "Er,Erbium,167.26,0,6,lanthanide,1.24",
    "Tm,Thulium,168.93,0,6,lanthanide,1.25",
    "Yb,Ytterbium,173.05,0,6,lanthanide,0",
    "Lu,Lutetium,174.97,0,6,lanthanide,1.27",
    "Hf,Hafnium,178.49,4,6,transition,1.30",
    "Ta,Tantalum,180.95,5,6,transition,1.50",
    "W,Tungsten,183.84,6,6,transition,2.36",
    "Re,Rhenium,186.21,7,6,transition,1.90",
    "Os,Osmium,190.23,8,6,transition,2.20",
    "Ir,Iridium,192.22,9,6,transition,2.20",
    "Pt,Platinum,195.08,10,6,transition,2.28",
    "Au,Gold,196.97,11,6,transition,2.54",
    "Hg,Mercury,200.59,12,6,transition,2.00",
    "Tl,Thallium,204.38,13,6,post-transition,1.62",
    "Pb,Lead,207.2,14,6,post-transition,2.33",
    "Bi,Bismuth,208.98,15,6,post-transition,2.02",
    "Po,Polonium,209,16,6,post-transition,2.00",
    "At,Astatine,210,17,6,halogen,2.20",
    "Rn,Radon,222,18,6,noble,0",
    "Fr,Francium,223,1,7,alkali,0.70",
    "Ra,Radium,226,2,7,alkaline,0.90",
    "Ac,Actinium,227,0,7,actinide,1.10",
    "Th,Thorium,232.04,0,7,actinide,1.30",
    "Pa,Protactinium,231.04,0,7,actinide,1.50",
    "U,Uranium,238.03,0,7,actinide,1.38",
    "Np,Neptunium,237,0,7,actinide,1.36",
    "Pu,Plutonium,244,0,7,actinide,1.28",
    "Am,Americium,243,0,7,actinide,1.30",
    "Cm,Curium,247,0,7,actinide,1.30",
    "Bk,Berkelium,247,0,7,actinide,1.30",
    "Cf,Californium,251,0,7,actinide,1.30",
    "Es,Einsteinium,252,0,7,actinide,1.30",
    "Fm,Fermium,257,0,7,actinide,1.30",
    "Md,Mendelevium,258,0,7,actinide,1.30",
    "No,Nobelium,259,0,7,actinide,1.30",
    "Lr,Lawrencium,266,0,7,actinide,0",
    "Rf,Rutherfordium,267,4,7,transition,0",
    "Db,Dubnium,268,5,7,transition,0",
    "Sg,Seaborgium,269,6,7,transition,0",
    "Bh,Bohrium,270,7,7,transition,0",
    "Hs,Hassium,277,8,7,transition,0",
    "Mt,Meitnerium,278,9,7,unknown,0",
    "Ds,Darmstadtium,281,10,7,unknown,0",
    "Rg,Roentgenium,282,11,7,unknown,0",
    "Cn,Copernicium,285,12,7,unknown,0",
    "Nh,Nihonium,286,13,7,unknown,0",
    "Fl,Flerovium,289,14,7,unknown,0",
    "Mc,Moscovium,290,15,7,unknown,0",
    "Lv,Livermorium,293,16,7,unknown,0",
    "Ts,Tennessine,294,17,7,unknown,0",
    "Og,Oganesson,294,18,7,unknown,0"
  ];
  var COMMON = { H2O: "water", CO2: "carbon dioxide",
    NaCl: "sodium chloride", CH4: "methane",
    NH3: "ammonia", HCl: "hydrogen chloride",
    H2SO4: "sulfuric acid", NaOH: "sodium hydroxide",
    C6H12O6: "glucose", CaCO3: "calcium carbonate",
    O2: "oxygen", N2: "nitrogen", H2: "hydrogen",
    CO: "carbon monoxide", Fe2O3: "iron(III) oxide",
    H2O2: "hydrogen peroxide",
    CH3COOH: "acetic acid", NaHCO3: "sodium " +
      "bicarbonate", KCl: "potassium chloride",
    SiO2: "silicon dioxide" };
  var AUFBAU = [["1s", 2], ["2s", 2], ["2p", 6],
    ["3s", 2], ["3p", 6], ["4s", 2], ["3d", 10],
    ["4p", 6], ["5s", 2], ["4d", 10], ["5p", 6],
    ["6s", 2], ["4f", 14], ["5d", 10], ["6p", 6],
    ["7s", 2], ["5f", 14], ["6d", 10], ["7p", 6]];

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
  // round: rounds a number to the model precision.
  function round(v, places) {
    var f = Math.pow(10, places);
    return Math.round(v * f) / f;
  }
  // gcd: returns the gcd.
  function gcd(a, b) {
    a = Math.abs(a); b = Math.abs(b);
    while (b) { var t = a % b; a = b; b = t; }
    return a || 1;
  }

  var ELEMENTS = DATA.map(function (row, i) {
    var p = row.split(",");
    var group = parseInt(p[3], 10);
    var category = p[5];
    var block = category === "lanthanide" ||
        category === "actinide" ? "f"
      : p[0] === "He" || group >= 13 ? "p"
      : group >= 3 ? "d" : "s";
    return { atomicNumber: i + 1, symbol: p[0],
      name: p[1], atomicMass: parseFloat(p[2]),
      group: group || null,
      period: parseInt(p[4], 10),
      category: category, block: block,
      electronegativity: parseFloat(p[6]) || null };
  });
  var BY_SYMBOL = {}, BY_NAME = {};
  ELEMENTS.forEach(function (e) {
    BY_SYMBOL[e.symbol] = e;
    BY_NAME[e.name.toLowerCase()] = e;
  });
  // Aluminium/aluminum and friends.
  BY_NAME.aluminum = BY_SYMBOL.Al;
  BY_NAME.cesium = BY_SYMBOL.Cs;
  BY_NAME.sulphur = BY_SYMBOL.S;

  // electronConfig: returns the electron config.
  function electronConfig(z) {
    var left = z, parts = [], shells = {};
    AUFBAU.forEach(function (orbital) {
      if (!left) return;
      var take = Math.min(left, orbital[1]);
      parts.push(orbital[0] + take);
      var shell = parseInt(orbital[0], 10);
      shells[shell] = (shells[shell] || 0) + take;
      left -= take;
    });
    var shellList = [];
    Object.keys(shells).sort().forEach(function (k) {
      shellList.push(shells[k]);
    });
    return { config: parts.join(" "),
      shells: shellList,
      valenceElectrons: shellList.length
        ? shellList[shellList.length - 1] : 0,
      aufbauApproximate: true };
  }
  // elementView: returns the element view.
  function elementView(e, favorite) {
    var view = clone(e);
    var cfg = electronConfig(e.atomicNumber);
    view.electronConfig = cfg.config;
    view.shells = cfg.shells;
    view.valenceElectrons = cfg.valenceElectrons;
    view.favorite = !!favorite;
    return view;
  }

  // Formula parser: elements, counts, nested
  // parentheses/brackets, hydrate dot parts with
  // leading multipliers, trailing charge like
  // 2+ / - . Returns counts or an error code.
  function parseFormula(input) {
    if (typeof input !== "string") return null;
    var text = input.replace(/\s+/g, "")
      .replace(/·/g, ".");
    if (!text || text.length > MAX_FORMULA)
      return null;
    var charge = 0;
    var chargeMatch = /(\d*)([+-])$/.exec(text);
    if (chargeMatch && text.length > 1) {
      charge = (chargeMatch[1]
        ? parseInt(chargeMatch[1], 10) : 1) *
        (chargeMatch[2] === "-" ? -1 : 1);
      text = text.slice(0, text.length -
        chargeMatch[0].length);
    }
    var pos = 0, failed = false;
    // parseCount: parses the count.
    function parseCount() {
      var start = pos;
      while (pos < text.length &&
          /[0-9]/.test(text.charAt(pos))) pos++;
      if (start === pos) return 1;
      var n = parseInt(text.slice(start, pos), 10);
      if (n <= 0 || n > 10000) failed = true;
      return n;
    }
    // parseGroup: parses the group.
    function parseGroup(closer) {
      var counts = {};
      while (pos < text.length) {
        var ch = text.charAt(pos);
        if (closer && ch === closer) {
          pos++;
          return counts;
        }
        if (ch === "(" || ch === "[") {
          pos++;
          var inner = parseGroup(ch === "("
            ? ")" : "]");
          var mult = parseCount();
          Object.keys(inner).forEach(function (s) {
            counts[s] = (counts[s] || 0) +
              inner[s] * mult;
          });
        } else if (/[A-Z]/.test(ch)) {
          var symbol = ch;
          pos++;
          if (pos < text.length &&
              /[a-z]/.test(text.charAt(pos))) {
            symbol += text.charAt(pos);
            pos++;
          }
          if (!BY_SYMBOL[symbol]) {
            failed = true;
            return counts;
          }
          counts[symbol] = (counts[symbol] || 0) +
            parseCount();
        } else {
          failed = true;
          return counts;
        }
      }
      if (closer) failed = true;
      return counts;
    }
    var total = {};
    var parts = text.split(".");
    for (var i = 0; i < parts.length; i++) {
      if (!parts[i]) return null;
      var savedText = text, savedPos = pos;
      text = parts[i]; pos = 0;
      var mult = 1;
      if (i > 0 && /^[0-9]/.test(text))
        mult = parseCount();
      var counts = parseGroup(null);
      if (failed || pos !== text.length) return null;
      Object.keys(counts).forEach(function (s) {
        total[s] = (total[s] || 0) + counts[s] * mult;
      });
      text = savedText; pos = savedPos;
    }
    var atoms = 0;
    Object.keys(total).forEach(function (s) {
      atoms += total[s];
    });
    if (!atoms || atoms > 100000) return null;
    return { counts: total, charge: charge,
      atoms: atoms };
  }
  // hillFormula: returns the hill formula.
  function hillFormula(counts) {
    var symbols = Object.keys(counts);
    symbols.sort(function (a, b) {
      // rank: ranks.
      var rank = function (s) {
        return counts.C ? (s === "C" ? 0
          : s === "H" ? 1 : 2) : 2;
      };
      return rank(a) - rank(b) ||
        (a < b ? -1 : a > b ? 1 : 0);
    });
    return symbols.map(function (s) {
      return s + (counts[s] > 1 ? counts[s] : "");
    }).join("");
  }
  // compoundView: returns the compound view.
  function compoundView(formula) {
    var parsed = parseFormula(formula);
    if (!parsed) return null;
    var mass = 0;
    Object.keys(parsed.counts).forEach(function (s) {
      mass += BY_SYMBOL[s].atomicMass *
        parsed.counts[s];
    });
    var composition = Object.keys(parsed.counts)
      .sort().map(function (s) {
        var part = BY_SYMBOL[s].atomicMass *
          parsed.counts[s];
        return { symbol: s,
          name: BY_SYMBOL[s].name,
          count: parsed.counts[s],
          massSharePermille: Math.round(1000 *
            part / mass) };
      });
    var divisor = 0;
    Object.keys(parsed.counts).forEach(function (s) {
      divisor = gcd(divisor, parsed.counts[s]);
    });
    var empirical = {};
    Object.keys(parsed.counts).forEach(function (s) {
      empirical[s] = parsed.counts[s] / divisor;
    });
    var clean = oneLine(formula, MAX_FORMULA)
      .replace(/\s+/g, "");
    return { formula: clean,
      hillFormula: hillFormula(parsed.counts),
      commonName: COMMON[clean] || null,
      counts: parsed.counts, atoms: parsed.atoms,
      charge: parsed.charge,
      molarMass: round(mass, 3),
      composition: composition,
      empiricalFormula: hillFormula(empirical) };
  }

  // createChemistryPeriodic: creates the chemistry periodic model with
  // validated state and intents.
  function createChemistryPeriodic(opts) {
    opts = isObj(opts) ? opts : {};
    var favorites = [], saved = [], lab = [];
    var seq = 0;
    var stats = { elementOps: 0, compoundOps: 0,
      reactionOps: 0, labOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "chem-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findElement: finds the element.
    function findElement(key) {
      if (typeof key === "number")
        return ELEMENTS[key - 1] || null;
      var text = oneLine(key, 40);
      if (!text) return null;
      if (BY_SYMBOL[text]) return BY_SYMBOL[text];
      var titled = text.charAt(0).toUpperCase() +
        text.slice(1).toLowerCase();
      if (BY_SYMBOL[titled]) return BY_SYMBOL[titled];
      return BY_NAME[text.toLowerCase()] || null;
    }

    // elementOp: returns the element op.
    function elementOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var shown = ELEMENTS, element = null;
      if (action === "search" || action === "filter") {
        var query = oneLine(raw.query, 40)
          .toLowerCase();
        shown = ELEMENTS.filter(function (e) {
          return (!query ||
              e.name.toLowerCase().indexOf(query) >= 0 ||
              e.symbol.toLowerCase() === query) &&
            (!raw.category ||
              e.category === raw.category) &&
            (!raw.block || e.block === raw.block) &&
            (num(raw.period) === null ||
              e.period === raw.period) &&
            (num(raw.group) === null ||
              e.group === raw.group);
        });
      } else if (action === "view") {
        element = findElement(raw.element);
        if (!element)
          return invalid("unknown-element",
            raw.element, raw.nowMs);
        shown = [element];
      } else if (action === "favorite" ||
          action === "unfavorite") {
        element = findElement(raw.element);
        if (!element)
          return invalid("unknown-element",
            raw.element, raw.nowMs);
        if (action === "favorite") {
          if (favorites.indexOf(element.symbol) < 0)
            favorites.push(element.symbol);
        } else {
          favorites = favorites.filter(function (s) {
            return s !== element.symbol;
          });
        }
        shown = [element];
      } else if (action === "compare") {
        var a = findElement(raw.element);
        var b = findElement(raw.other);
        if (!a || !b)
          return invalid("unknown-element", null,
            raw.nowMs);
        shown = [a, b];
        element = a;
        stats.elementOps++;
        return { ok: true, action: action,
          elements: shown.map(function (e) {
            return elementView(e,
              favorites.indexOf(e.symbol) >= 0);
          }),
          electronegativityDifference:
            a.electronegativity !== null &&
            b.electronegativity !== null
            ? round(Math.abs(a.electronegativity -
                b.electronegativity), 2) : null,
          bondHint: a.electronegativity === null ||
              b.electronegativity === null
            ? "unknown"
            : Math.abs(a.electronegativity -
                b.electronegativity) >= 1.7
              ? "mostly-ionic"
            : Math.abs(a.electronegativity -
                b.electronegativity) >= 0.4
              ? "polar-covalent" : "nonpolar-covalent",
          favorites: clone(favorites),
          intents: [{ type: "chem-element",
            action: action, symbol: a.symbol,
            shown: shown.length,
            favorites: favorites.length,
            atMs: num(raw.nowMs) }] };
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.elementOps++;
      return { ok: true, action: action,
        element: element ? elementView(element,
          favorites.indexOf(element.symbol) >= 0)
          : null,
        elements: shown.map(function (e) {
          return elementView(e,
            favorites.indexOf(e.symbol) >= 0);
        }),
        favorites: clone(favorites),
        intents: [{ type: "chem-element",
          action: action,
          symbol: element ? element.symbol : null,
          shown: shown.length,
          favorites: favorites.length,
          atMs: num(raw.nowMs) }] };
    }
    // compoundOp: returns the compound op.
    function compoundOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "analyze";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var compound = null;
      if (action === "analyze" || action === "save") {
        compound = compoundView(raw.formula);
        if (!compound)
          return invalid("bad-formula", raw.formula,
            raw.nowMs);
        if (num(raw.grams) !== null) {
          if (raw.grams < 0)
            return invalid("bad-grams", null,
              raw.nowMs);
          compound.grams = raw.grams;
          compound.moles = round(raw.grams /
            compound.molarMass, 6);
          compound.particles = raw.grams /
            compound.molarMass * 6.02214076e23;
        }
        if (num(raw.moles) !== null) {
          if (raw.moles < 0)
            return invalid("bad-moles", null,
              raw.nowMs);
          compound.moles = raw.moles;
          compound.grams = round(raw.moles *
            compound.molarMass, 6);
        }
        if (action === "save") {
          var exists = saved.filter(function (s) {
            return s.hillFormula ===
              compound.hillFormula &&
              s.charge === compound.charge;
          })[0];
          if (!exists) {
            if (saved.length >= MAX_SAVED)
              return invalid("too-many-compounds",
                null, raw.nowMs);
            seq++;
            saved.push({ id: "compound-" + seq,
              formula: compound.formula,
              hillFormula: compound.hillFormula,
              commonName: compound.commonName,
              charge: compound.charge,
              molarMass: compound.molarMass,
              note: oneLine(raw.note, 200) });
          }
        }
      } else if (action === "remove-saved") {
        var before = saved.length;
        saved = saved.filter(function (s) {
          return s.id !== raw.compoundId;
        });
        if (saved.length === before)
          return invalid("unknown-compound",
            raw.compoundId, raw.nowMs);
      } else if (action !== "list-saved") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.compoundOps++;
      return { ok: true, action: action,
        compound: compound, saved: clone(saved),
        intents: [{ type: "chem-compound",
          action: action,
          formula: compound ? compound.hillFormula
            : null,
          molarMass: compound ? compound.molarMass
            : null,
          saved: saved.length,
          atMs: num(raw.nowMs) }] };
    }
    // Exact rational balancer: fractions as
    // [numerator, denominator], RREF, free
    // variables set to clear denominators.
    function balance(reactants, products) {
      var species = reactants.concat(products);
      var symbols = {}, rows = [];
      species.forEach(function (sp) {
        Object.keys(sp.counts).forEach(function (s) {
          symbols[s] = true;
        });
      });
      Object.keys(symbols).sort().forEach(
        function (symbol) {
          rows.push(species.map(function (sp, i) {
            var sign = i < reactants.length ? 1 : -1;
            return [sign * (sp.counts[symbol] || 0),
              1];
          }));
        });
      if (species.some(function (sp) {
        return sp.charge !== 0;
      }))
        rows.push(species.map(function (sp, i) {
          var sign = i < reactants.length ? 1 : -1;
          return [sign * sp.charge, 1];
        }));
      // norm: returns the norm.
      function norm(fr) {
        if (fr[0] === 0) return [0, 1];
        var g = gcd(fr[0], fr[1]);
        var sign = fr[1] < 0 ? -1 : 1;
        return [sign * fr[0] / g, sign * fr[1] / g];
      }
      // sub: returns the sub.
      function sub(a, b) {
        return norm([a[0] * b[1] - b[0] * a[1],
          a[1] * b[1]]);
      }
      // mul: returns the mul.
      function mul(a, b) {
        return norm([a[0] * b[0], a[1] * b[1]]);
      }
      // div: returns the div.
      function div(a, b) {
        return norm([a[0] * b[1], a[1] * b[0]]);
      }
      var pivotCols = [], r = 0;
      for (var c = 0; c < species.length &&
          r < rows.length; c++) {
        var pivot = -1;
        for (var i = r; i < rows.length; i++)
          if (rows[i][c][0] !== 0) { pivot = i; break; }
        if (pivot < 0) continue;
        var tmp = rows[r]; rows[r] = rows[pivot];
        rows[pivot] = tmp;
        var pv = rows[r][c];
        for (var j = c; j < species.length; j++)
          rows[r][j] = div(rows[r][j], pv);
        for (var k = 0; k < rows.length; k++) {
          if (k === r || rows[k][c][0] === 0)
            continue;
          var factor = rows[k][c];
          for (var m = c; m < species.length; m++)
            rows[k][m] = sub(rows[k][m],
              mul(factor, rows[r][m]));
        }
        pivotCols.push(c);
        r++;
      }
      var free = [];
      for (var f = 0; f < species.length; f++)
        if (pivotCols.indexOf(f) < 0) free.push(f);
      if (free.length !== 1) return null;
      var solution = species.map(function () {
        return [0, 1];
      });
      solution[free[0]] = [1, 1];
      pivotCols.forEach(function (col, rowIndex) {
        solution[col] = mul([-1, 1],
          rows[rowIndex][free[0]]);
      });
      var lcm = 1;
      solution.forEach(function (fr) {
        lcm = lcm * fr[1] / gcd(lcm, fr[1]);
      });
      var coeffs = solution.map(function (fr) {
        return fr[0] * lcm / fr[1];
      });
      if (coeffs.some(function (n) { return n <= 0; }))
        return null;
      var divisor = 0;
      coeffs.forEach(function (n) {
        divisor = gcd(divisor, n);
      });
      return coeffs.map(function (n) {
        return n / divisor;
      });
    }
    // reactionOp: returns the reaction op.
    function reactionOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "balance";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action !== "balance" &&
          action !== "stoichiometry")
        return invalid("bad-action", action, raw.nowMs);
      var equation = oneLine(raw.equation, 500);
      var sides = equation.split(/->|=[>]|=/);
      if (sides.length !== 2)
        return invalid("bad-equation", equation,
          raw.nowMs);
      // parseSide: parses the side.
      function parseSide(text) {
        // terms: returns the terms.
        var terms = (/\s\+\s/.test(text)
          ? text.split(/\s+\+\s+/)
          : text.split("+")).map(
          function (t) { return t.replace(/\s+/g, ""); })
          .filter(Boolean);
        var out = [];
        for (var i = 0; i < terms.length; i++) {
          var match = /^(\d*)(.+)$/.exec(terms[i]);
          var view = compoundView(match[2]);
          if (!view) return null;
          view.givenCoefficient = match[1]
            ? parseInt(match[1], 10) : 1;
          out.push(view);
        }
        return out;
      }
      var reactants = parseSide(sides[0]);
      var products = parseSide(sides[1]);
      if (!reactants || !products ||
          !reactants.length || !products.length ||
          reactants.length + products.length >
            MAX_SPECIES)
        return invalid("bad-equation", equation,
          raw.nowMs);
      var coeffs = balance(reactants, products);
      if (!coeffs)
        return invalid("cannot-balance", equation,
          raw.nowMs);
      var species = reactants.concat(products);
      species.forEach(function (sp, i) {
        sp.coefficient = coeffs[i];
        sp.side = i < reactants.length
          ? "reactant" : "product";
      });
      // render: renders the interface source for the current state.
      // UI: chemistry periodic surface descriptor/view.
      function render(list) {
        return list.map(function (sp) {
          return (sp.coefficient > 1
            ? sp.coefficient : "") + sp.formula;
        }).join(" + ");
      }
      var result = { equation: render(reactants) +
          " -> " + render(products),
        species: species.map(function (sp) {
          return { formula: sp.formula,
            hillFormula: sp.hillFormula,
            side: sp.side,
            coefficient: sp.coefficient,
            molarMass: sp.molarMass,
            charge: sp.charge };
        }) };
      if (action === "stoichiometry") {
        // raw.amounts: {formula: grams} for
        // reactants; extent = min moles/coeff.
        var amounts = isObj(raw.amounts)
          ? raw.amounts : {};
        var extent = null, limiting = null;
        reactants.forEach(function (sp) {
          var grams = num(amounts[sp.formula]);
          if (grams === null || grams < 0) return;
          var possible = grams / sp.molarMass /
            sp.coefficient;
          if (extent === null || possible < extent) {
            extent = possible; limiting = sp.formula;
          }
        });
        if (extent === null)
          return invalid("no-amounts", null, raw.nowMs);
        result.limitingReagent = limiting;
        result.extentMoles = round(extent, 6);
        result.species.forEach(function (sp) {
          sp.moles = round(extent * sp.coefficient,
            6);
          sp.grams = round(extent * sp.coefficient *
            sp.molarMass, 6);
        });
        result.leftover = reactants.map(function (sp) {
          var grams = num(amounts[sp.formula]);
          return { formula: sp.formula,
            gramsLeft: grams === null ? null
              : round(grams - extent *
                  sp.coefficient * sp.molarMass, 6) };
        });
      }
      stats.reactionOps++;
      return { ok: true, action: action,
        reaction: result,
        intents: [{ type: "chem-reaction",
          action: action, equation: result.equation,
          species: species.length,
          limitingReagent: result.limitingReagent ||
            null,
          atMs: num(raw.nowMs) }] };
    }
    // labOp: returns the lab op.
    function labOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var entry = null, calc = null;
      if (action === "add") {
        if (lab.length >= MAX_LAB)
          return invalid("lab-full", null, raw.nowMs);
        var compound = compoundView(raw.formula);
        if (!compound)
          return invalid("bad-formula", raw.formula,
            raw.nowMs);
        var hazards = Array.isArray(raw.hazards)
          ? raw.hazards.slice(0, 8).map(
              function (h) { return oneLine(h, 40); })
              .filter(Boolean) : [];
        seq++;
        entry = { id: "lab-" + seq,
          formula: compound.formula,
          hillFormula: compound.hillFormula,
          name: oneLine(raw.name, 80) ||
            compound.commonName || compound.formula,
          grams: clamp(num(raw.grams) || 0, 0,
            1000000),
          location: oneLine(raw.location, 80),
          hazards: hazards,
          note: oneLine(raw.note, 200) };
        lab.push(entry);
      } else if (action === "remove" ||
          action === "adjust") {
        lab.forEach(function (item) {
          if (item.id === raw.entryId) entry = item;
        });
        if (!entry)
          return invalid("unknown-entry", raw.entryId,
            raw.nowMs);
        if (action === "remove") {
          lab = lab.filter(function (item) {
            return item.id !== entry.id;
          });
        } else {
          if (num(raw.grams) !== null)
            entry.grams = clamp(raw.grams, 0, 1000000);
          if (num(raw.deltaGrams) !== null)
            entry.grams = clamp(entry.grams +
              raw.deltaGrams, 0, 1000000);
        }
      } else if (action === "dilute") {
        // C1 V1 = C2 V2; solve for the missing one.
        var c1 = num(raw.c1), v1 = num(raw.v1);
        var c2 = num(raw.c2), v2 = num(raw.v2);
        var known = [c1, v1, c2, v2].filter(
          function (v) { return v !== null; }).length;
        if (known !== 3 ||
            [c1, v1, c2, v2].some(function (v) {
              return v !== null && v <= 0;
            }))
          return invalid("bad-dilution", null,
            raw.nowMs);
        if (c1 === null) c1 = c2 * v2 / v1;
        else if (v1 === null) v1 = c2 * v2 / c1;
        else if (c2 === null) c2 = c1 * v1 / v2;
        else v2 = c1 * v1 / c2;
        calc = { c1: round(c1, 6), v1: round(v1, 6),
          c2: round(c2, 6), v2: round(v2, 6) };
      } else if (action === "ph") {
        var conc = num(raw.molarity);
        if (conc === null || conc <= 0 || conc > 100)
          return invalid("bad-molarity", null,
            raw.nowMs);
        var kind = raw.kind === "base" ? "base"
          : "acid";
        var ph = kind === "acid"
          ? -Math.log(conc) / Math.LN10
          : 14 + Math.log(conc) / Math.LN10;
        calc = { kind: kind, molarity: conc,
          ph: round(clamp(ph, -2, 16), 3),
          strongElectrolyteAssumed: true };
      } else if (action === "molarity") {
        var view = compoundView(raw.formula);
        if (!view || num(raw.grams) === null ||
            raw.grams < 0 || num(raw.litres) === null ||
            raw.litres <= 0)
          return invalid("bad-solution", null,
            raw.nowMs);
        calc = { formula: view.hillFormula,
          moles: round(raw.grams / view.molarMass, 6),
          molarity: round(raw.grams /
            view.molarMass / raw.litres, 6) };
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.labOps++;
      var hazardCount = 0;
      lab.forEach(function (item) {
        if (item.hazards.length) hazardCount++;
      });
      return { ok: true, action: action,
        entry: entry ? clone(entry) : null,
        calc: calc, lab: clone(lab),
        hazardEntries: hazardCount,
        intents: [{ type: "chem-lab",
          action: action,
          entryId: entry ? entry.id : null,
          entries: lab.length,
          hazardEntries: hazardCount,
          atMs: num(raw.nowMs) }] };
    }
    // exportChem: exports the chem.
    function exportChem(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "summary";
      var text;
      if (format === "summary") {
        text = ELEMENTS.length + " elements, " +
          saved.length + " saved compounds, " +
          lab.length + " lab entries, " +
          favorites.length + " favourites\n";
      } else if (format === "csv") {
        text = "atomic_number,symbol,name,mass," +
          "group,period,category,block," +
          "electronegativity\n" + ELEMENTS.map(
          function (e) {
            return [e.atomicNumber, e.symbol, e.name,
              e.atomicMass, e.group || "", e.period,
              e.category, e.block,
              e.electronegativity === null ? ""
                : e.electronegativity].join(",");
          }).join("\n") + "\n";
      } else if (format === "json") {
        text = JSON.stringify({ favorites: favorites,
          saved: saved, lab: lab }, null, 2) + "\n";
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      stats.exports++;
      return { ok: true, format: format, text: text,
        intents: [{ type: "chem-export",
          format: format, elements: ELEMENTS.length,
          saved: saved.length, length: text.length,
          atMs: num(raw.nowMs) }] };
    }

    return {
      elementOp: elementOp, compoundOp: compoundOp,
      reactionOp: reactionOp, labOp: labOp,
      exportChem: exportChem,
      // view: builds the read-only view of the current state.
      // UI: chemistry periodic surface descriptor/view.
      view: function () {
        return { elements: ELEMENTS.length,
          favorites: clone(favorites),
          saved: saved.length, lab: lab.length,
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: chemistry periodic surface descriptor/view.
      descriptor: function () {
        return { kind: "panel",
          id: "chemistry-periodic",
          children: [{ kind: "col", children: [
            { kind: "label", label: ELEMENTS.length +
              " elements, " + saved.length +
              " saved compounds" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          favorites: clone(favorites),
          saved: clone(saved), lab: clone(lab),
          seq: seq, counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || !Array.isArray(snap.saved) ||
            snap.saved.length > MAX_SAVED ||
            !Array.isArray(snap.lab) ||
            snap.lab.length > MAX_LAB)
          return { ok: false, error: "bad-snapshot" };
        favorites = Array.isArray(snap.favorites)
          ? snap.favorites.filter(function (s) {
              return !!BY_SYMBOL[s];
            }).slice(0, 118) : [];
        saved = snap.saved.filter(isObj).map(
          function (s) {
            var view = compoundView(s.formula);
            if (!view) return null;
            return { id: oneLine(s.id, 64),
              formula: view.formula,
              hillFormula: view.hillFormula,
              commonName: view.commonName,
              charge: view.charge,
              molarMass: view.molarMass,
              note: oneLine(s.note, 200) };
          }).filter(function (s) {
            return s && s.id;
          });
        lab = snap.lab.filter(isObj).map(function (s) {
          var view = compoundView(s.formula);
          if (!view) return null;
          return { id: oneLine(s.id, 64),
            formula: view.formula,
            hillFormula: view.hillFormula,
            name: oneLine(s.name, 80) || view.formula,
            grams: clamp(num(s.grams) || 0, 0, 1000000),
            location: oneLine(s.location, 80),
            hazards: Array.isArray(s.hazards)
              ? s.hazards.slice(0, 8).map(
                  function (h) {
                    return oneLine(h, 40);
                  }).filter(Boolean) : [],
            note: oneLine(s.note, 200) };
        }).filter(function (s) { return s && s.id; });
        seq = Math.max(0, Math.floor(num(snap.seq) ||
          0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, favorites: favorites.length,
          saved: saved.length, lab: lab.length };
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
  return { createChemistryPeriodic:
    createChemistryPeriodic };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ChemistryPeriodic;
if (typeof globalThis !== "undefined")
  globalThis.ChemistryPeriodic = ChemistryPeriodic;
