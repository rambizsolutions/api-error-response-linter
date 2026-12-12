(function (root) {
  "use strict";

  // ---------- helpers ----------

  function isPlainObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }

  function typeOf(v) {
    if (v === null) return "null";
    if (Array.isArray(v)) return "array";
    return typeof v;
  }

  // Join a base path with a key, producing a dotted path like "error.code".
  function joinPath(base, key) {
    if (base === "") return String(key);
    return base + "." + key;
  }

  // Walk every leaf and record its path + value type.
  function collectPaths(value, base, out) {
    out = out || [];
    base = base || "";
    if (isPlainObject(value)) {
      var keys = Object.keys(value);
      if (keys.length === 0) {
        out.push({ path: base === "" ? "$" : base, type: "empty-object" });
      }
      for (var i = 0; i < keys.length; i++) {
        collectPaths(value[keys[i]], joinPath(base, keys[i]), out);
      }
    } else if (Array.isArray(value)) {
      if (value.length === 0) {
        out.push({ path: base === "" ? "$" : base, type: "empty-array" });
      }
      for (var j = 0; j < value.length; j++) {
        collectPaths(value[j], base + "[" + j + "]", out);
      }
    } else {
      out.push({ path: base === "" ? "$" : base, type: typeOf(value) });
    }
    return out;
  }

  // Resolve a dotted path (supports [n] indices) against a value.
  function getByPath(value, path) {
    if (!path) return { found: false };
    var parts = String(path).replace(/\[(\d+)\]/g, ".$1").split(".").filter(function (p) { return p !== ""; });
    var cur = value;
    for (var i = 0; i < parts.length; i++) {
      if (cur === null || typeof cur !== "object") return { found: false };
      if (!Object.prototype.hasOwnProperty.call(cur, parts[i])) return { found: false };
      cur = cur[parts[i]];
    }
    return { found: true, value: cur };
  }

  // ---------- default rules ----------

  function defaultRules() {
    return {
      consistentKeys: { enabled: true, label: "Consistent top-level keys" },
      codeField: { enabled: true, label: "Machine-readable code", path: "error.code" },
      messageField: { enabled: true, label: "Human message", path: "error.message" },
      statusField: { enabled: true, label: "HTTP status hint", path: "error.status" },
      noLeaks: { enabled: true, label: "No stack traces / internal paths" },
      stableNaming: { enabled: true, label: "Stable field naming (camelCase)" }
    };
  }

  // ---------- individual checks ----------

  // Presence of a non-empty string at a configured path.
  function checkPresenceString(sample, path) {
    var r = getByPath(sample, path);
    if (!r.found) {
      return { pass: false, path: path, message: "missing required field" };
    }
    if (typeof r.value !== "string" || r.value.trim() === "") {
      return { pass: false, path: path, message: "expected a non-empty string, got " + typeOf(r.value) };
    }
    return { pass: true, path: path, message: "present" };
  }

  // HTTP status hint: integer 400-599.
  function checkStatusHint(sample, path) {
    var r = getByPath(sample, path);
    if (!r.found) {
      return { pass: false, path: path, message: "missing status hint" };
    }
    var v = r.value;
    if (typeof v !== "number" || !isFinite(v) || Math.floor(v) !== v) {
      return { pass: false, path: path, message: "expected an integer status, got " + typeOf(v) };
    }
    if (v < 400 || v > 599) {
      return { pass: false, path: path, message: "status " + v + " is outside 400-599" };
    }
    return { pass: true, path: path, message: "status " + v };
  }

  // Leak detection: stack traces, absolute paths, internal hostnames.
  var LEAK_PATTERNS = [
    { re: /\bat\s+[\w$.<>]+\s*\(/, label: "stack trace frame" },
    { re: /\b(?:Error|Exception)\s*:\s*\S/, label: "exception text" },
    { re: /(?:^|[\s"'(])(?:\/(?:home|usr|var|opt|srv|etc|root|Users)\/)/, label: "absolute filesystem path" },
    { re: /[A-Za-z]:\\[^\s"']+/, label: "windows filesystem path" },
    { re: /\b(?:localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)(?::\d+)?\b/, label: "internal host" },
    { re: /\.(?:js|ts|py|rb|go|java):\d+:\d+/, label: "source location" }
  ];

  function checkNoLeaks(sample) {
    var leaves = collectPaths(sample, "", []);
    var hits = [];
    for (var i = 0; i < leaves.length; i++) {
      var leaf = leaves[i];
      if (leaf.type !== "string") continue;
      var r = getByPath(sample, leaf.path);
      if (!r.found || typeof r.value !== "string") continue;
      for (var p = 0; p < LEAK_PATTERNS.length; p++) {
        if (LEAK_PATTERNS[p].re.test(r.value)) {
          hits.push({ path: leaf.path, label: LEAK_PATTERNS[p].label });
          break;
        }
      }
    }
    if (hits.length === 0) {
      return { pass: true, path: "", message: "no leaks detected" };
    }
    return {
      pass: false,
      path: hits[0].path,
      message: "possible leak (" + hits[0].label + ")" + (hits.length > 1 ? " and " + (hits.length - 1) + " more" : ""),
      hits: hits
    };
  }

  // Stable naming: object keys should be camelCase (allow leading underscore).
  var CAMEL_RE = /^_?[a-z][a-zA-Z0-9]*$/;

  function checkStableNaming(sample) {
    var offenders = [];
    function walk(value, base) {
      if (isPlainObject(value)) {
        var keys = Object.keys(value);
        for (var i = 0; i < keys.length; i++) {
          var k = keys[i];
          if (!CAMEL_RE.test(k)) {
            offenders.push({ path: joinPath(base, k), key: k });
          }
          walk(value[k], joinPath(base, k));
        }
      } else if (Array.isArray(value)) {
        for (var j = 0; j < value.length; j++) {
          walk(value[j], base + "[" + j + "]");
        }
      }
    }
    walk(sample, "");
    if (offenders.length === 0) {
      return { pass: true, path: "", message: "all keys camelCase" };
    }
    return {
      pass: false,
      path: offenders[0].path,
      message: "non-camelCase key \"" + offenders[0].key + "\"" + (offenders.length > 1 ? " and " + (offenders.length - 1) + " more" : ""),
      offenders: offenders
    };
  }

  // Consistent top-level keys across all samples.
  function checkConsistentKeys(samples) {
    var perSample = [];
    var union = {};
    for (var i = 0; i < samples.length; i++) {
      var s = samples[i];
      var keys = isPlainObject(s) ? Object.keys(s).sort() : [];
      perSample.push(keys);
      for (var k = 0; k < keys.length; k++) union[keys[k]] = true;
    }
    var unionKeys = Object.keys(union).sort();
    var results = [];
    for (var j = 0; j < samples.length; j++) {
      var missing = [];
      for (var u = 0; u < unionKeys.length; u++) {
        if (perSample[j].indexOf(unionKeys[u]) === -1) missing.push(unionKeys[u]);
      }
      if (!isPlainObject(samples[j])) {
        results.push({ pass: false, path: "$", message: "sample is not a JSON object" });
      } else if (missing.length > 0) {
        results.push({ pass: false, path: missing[0], message: "missing top-level key \"" + missing[0] + "\" (present in other samples)" });
      } else {
        results.push({ pass: true, path: "", message: "top-level keys match" });
      }
    }
    return { unionKeys: unionKeys, results: results };
  }

  // ---------- orchestration ----------

  // Split raw text into sample blocks on lines containing only "---".
  function splitSamples(text) {
    if (typeof text !== "string") return [];
    var lines = text.split(/\r?\n/);
    var blocks = [];
    var cur = [];
    for (var i = 0; i < lines.length; i++) {
      if (/^\s*---\s*$/.test(lines[i])) {
        blocks.push(cur.join("\n"));
        cur = [];
      } else {
        cur.push(lines[i]);
      }
    }
    blocks.push(cur.join("\n"));
    var out = [];
    for (var b = 0; b < blocks.length; b++) {
      if (blocks[b].trim() !== "") out.push(blocks[b]);
    }
    return out;
  }

  // Parse each block; return {samples, parseErrors}.
  function parseSamples(blocks) {
    var samples = [];
    var parseErrors = [];
    for (var i = 0; i < blocks.length; i++) {
      try {
        samples.push({ ok: true, value: JSON.parse(blocks[i]) });
      } catch (e) {
        samples.push({ ok: false, error: e.message });
        parseErrors.push({ index: i, message: e.message });
      }
    }
    return { samples: samples, parseErrors: parseErrors };
  }

  // Run all enabled rules over parsed samples.
  function runChecks(parsedSamples, rules) {
    rules = rules || defaultRules();
    var values = [];
    for (var i = 0; i < parsedSamples.length; i++) {
      if (parsedSamples[i].ok) values.push(parsedSamples[i].value);
    }

    var consistent = rules.consistentKeys.enabled ? checkConsistentKeys(values) : null;

    var reports = [];
    var valueIndex = 0;
    for (var s = 0; s < parsedSamples.length; s++) {
      var ps = parsedSamples[s];
      if (!ps.ok) {
        reports.push({
          index: s,
          parseError: ps.error,
          pass: false,
          checks: [{ name: "parse", pass: false, path: "$", message: "invalid JSON: " + ps.error }]
        });
        continue;
      }
      var sample = ps.value;
      var checks = [];

      if (rules.consistentKeys.enabled && consistent) {
        var ck = consistent.results[valueIndex];
        checks.push({ name: "consistentKeys", pass: ck.pass, path: ck.path, message: ck.message });
      }
      if (rules.codeField.enabled) {
        var cr = checkPresenceString(sample, rules.codeField.path);
        checks.push({ name: "codeField", pass: cr.pass, path: cr.path, message: cr.message });
      }
      if (rules.messageField.enabled) {
        var mr = checkPresenceString(sample, rules.messageField.path);
        checks.push({ name: "messageField", pass: mr.pass, path: mr.path, message: mr.message });
      }
      if (rules.statusField.enabled) {
        var sr = checkStatusHint(sample, rules.statusField.path);
        checks.push({ name: "statusField", pass: sr.pass, path: sr.path, message: sr.message });
      }
      if (rules.noLeaks.enabled) {
        var lr = checkNoLeaks(sample);
        checks.push({ name: "noLeaks", pass: lr.pass, path: lr.path, message: lr.message });
      }
      if (rules.stableNaming.enabled) {
        var nr = checkStableNaming(sample);
        checks.push({ name: "stableNaming", pass: nr.pass, path: nr.path, message: nr.message });
      }

      var allPass = true;
      for (var c = 0; c < checks.length; c++) if (!checks[c].pass) allPass = false;
      reports.push({ index: s, pass: allPass, checks: checks });
      valueIndex++;
    }

    var passed = 0;
    for (var r = 0; r < reports.length; r++) if (reports[r].pass) passed++;

    return {
      reports: reports,
      total: reports.length,
      passed: passed,
      failed: reports.length - passed
    };
  }

  // Build a suggested normalized shape from the configured rule paths.
  function suggestShape(rules) {
    rules = rules || defaultRules();
    var shape = {};
    function setPath(obj, path, placeholder) {
      var parts = String(path).split(".").filter(function (p) { return p !== ""; });
      var cur = obj;
      for (var i = 0; i < parts.length; i++) {
        var key = parts[i];
        if (i === parts.length - 1) {
          if (!(key in cur)) cur[key] = placeholder;
        } else {
          if (!isPlainObject(cur[key])) cur[key] = {};
          cur = cur[key];
        }
      }
    }
    if (rules.codeField.enabled) setPath(shape, rules.codeField.path, "<machine_code>");
    if (rules.messageField.enabled) setPath(shape, rules.messageField.path, "<human readable message>");
    if (rules.statusField.enabled) setPath(shape, rules.statusField.path, 400);
    return shape;
  }

  // Build a markdown report from a run result.
  function buildMarkdownReport(result, rules) {
    rules = rules || defaultRules();
    var lines = [];
    lines.push("# Error Response Contract Report");
    lines.push("");
    lines.push("**Samples:** " + result.total + "  |  **Passed:** " + result.passed + "  |  **Failed:** " + result.failed);
    lines.push("");
    lines.push("## Rules");
    lines.push("");
    var ruleKeys = Object.keys(rules);
    for (var i = 0; i < ruleKeys.length; i++) {
      var rk = ruleKeys[i];
      var rule = rules[rk];
      var detail = rule.path ? " (`" + rule.path + "`)" : "";
      lines.push("- [" + (rule.enabled ? "x" : " ") + "] " + rule.label + detail);
    }
    lines.push("");
    lines.push("## Per-sample results");
    lines.push("");
    for (var s = 0; s < result.reports.length; s++) {
      var rep = result.reports[s];
      lines.push("### Sample " + (rep.index + 1) + " — " + (rep.pass ? "PASS" : "FAIL"));
      lines.push("");
      for (var c = 0; c < rep.checks.length; c++) {
        var chk = rep.checks[c];
        var mark = chk.pass ? "PASS" : "FAIL";
        var pathPart = chk.path ? " at `" + chk.path + "`" : "";
        lines.push("- **" + mark + "** " + chk.name + pathPart + " — " + chk.message);
      }
      lines.push("");
    }
    lines.push("## Suggested normalized shape");
    lines.push("");
    lines.push("```json");
    lines.push(JSON.stringify(suggestShape(rules), null, 2));
    lines.push("```");
    lines.push("");
    return lines.join("\n");
  }

  var api = {
    defaultRules: defaultRules,
    splitSamples: splitSamples,
    parseSamples: parseSamples,
    runChecks: runChecks,
    checkPresenceString: checkPresenceString,
    checkStatusHint: checkStatusHint,
    checkNoLeaks: checkNoLeaks,
    checkStableNaming: checkStableNaming,
    checkConsistentKeys: checkConsistentKeys,
    suggestShape: suggestShape,
    buildMarkdownReport: buildMarkdownReport,
    getByPath: getByPath,
    collectPaths: collectPaths
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.ErrorContractLogic = api;
  }
})(typeof window !== "undefined" ? window : null);
