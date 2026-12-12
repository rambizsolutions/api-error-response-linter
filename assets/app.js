(function () {
  "use strict";

  var Logic = window.ErrorContractLogic;
  var rules = Logic.defaultRules();

  var el = {
    samples: document.getElementById("samples"),
    rules: document.getElementById("rules"),
    run: document.getElementById("run"),
    loadExample: document.getElementById("loadExample"),
    clear: document.getElementById("clear"),
    resetRules: document.getElementById("resetRules"),
    summary: document.getElementById("summary"),
    results: document.getElementById("results"),
    suggested: document.getElementById("suggested"),
    report: document.getElementById("report"),
    copyReport: document.getElementById("copyReport"),
    copyStatus: document.getElementById("copyStatus")
  };

  var EXAMPLE = [
    '{\n  "error": {\n    "code": "rate_limited",\n    "message": "Too many requests",\n    "status": 429\n  }\n}',
    '{\n  "error": {\n    "code": "not_found",\n    "message": "Resource missing",\n    "status": 404\n  }\n}',
    '{\n  "error": {\n    "code": "internal",\n    "message": "Boom at /home/app/src/handler.js:42:7",\n    "status": 500,\n    "stack": "Error: boom\\n    at handler (/home/app/src/handler.js:42:7)"\n  }\n}',
    '{\n  "error": {\n    "code": "bad_request",\n    "message": "Missing field",\n    "status": 200\n  },\n  "request_id": "abc"\n}'
  ].join("\n---\n");

  function renderRules() {
    el.rules.innerHTML = "";
    var order = ["consistentKeys", "codeField", "messageField", "statusField", "noLeaks", "stableNaming"];
    for (var i = 0; i < order.length; i++) {
      (function (key) {
        var rule = rules[key];
        var wrap = document.createElement("div");
        wrap.className = "rule";

        var name = document.createElement("span");
        name.className = "name";
        name.textContent = rule.label;

        var toggle = document.createElement("input");
        toggle.type = "checkbox";
        toggle.checked = rule.enabled;
        toggle.setAttribute("aria-label", "Enable " + rule.label);
        toggle.addEventListener("change", function () {
          rule.enabled = toggle.checked;
          if (pathInput) pathInput.disabled = !toggle.checked;
          run();
        });

        wrap.appendChild(name);
        wrap.appendChild(toggle);

        var pathInput = null;
        if (rule.path !== undefined) {
          pathInput = document.createElement("input");
          pathInput.type = "text";
          pathInput.value = rule.path;
          pathInput.disabled = !rule.enabled;
          pathInput.setAttribute("aria-label", rule.label + " path");
          pathInput.addEventListener("input", function () {
            rule.path = pathInput.value;
            run();
          });
          wrap.appendChild(pathInput);
        }

        var desc = document.createElement("div");
        desc.className = "desc";
        desc.textContent = describe(key);
        wrap.appendChild(desc);

        el.rules.appendChild(wrap);
      })(order[i]);
    }
  }

  function describe(key) {
    switch (key) {
      case "consistentKeys": return "Every sample must expose the same set of top-level keys.";
      case "codeField": return "Dotted path to a non-empty machine-readable code string.";
      case "messageField": return "Dotted path to a non-empty human-readable message string.";
      case "statusField": return "Dotted path to an integer HTTP status in 400-599.";
      case "noLeaks": return "Rejects stack traces, absolute paths, internal hosts, source locations.";
      case "stableNaming": return "All object keys must be camelCase.";
      default: return "";
    }
  }

  function renderResults(result) {
    el.summary.innerHTML = "";
    var pillOk = document.createElement("span");
    pillOk.className = "pill ok";
    pillOk.textContent = result.passed + " passed";
    var pillBad = document.createElement("span");
    pillBad.className = "pill bad";
    pillBad.textContent = result.failed + " failed";
    el.summary.appendChild(pillOk);
    el.summary.appendChild(pillBad);
    var total = document.createElement("span");
    total.className = "hint";
    total.textContent = "of " + result.total + " sample(s)";
    el.summary.appendChild(total);

    el.results.innerHTML = "";
    for (var i = 0; i < result.reports.length; i++) {
      var rep = result.reports[i];
      var box = document.createElement("div");
      box.className = "sample " + (rep.pass ? "pass" : "fail");

      var head = document.createElement("div");
      head.className = "head";
      var title = document.createElement("span");
      title.textContent = "Sample " + (rep.index + 1);
      var verdict = document.createElement("span");
      verdict.textContent = rep.pass ? "PASS" : "FAIL";
      verdict.style.color = rep.pass ? "var(--ok)" : "var(--bad)";
      verdict.style.fontWeight = "700";
      head.appendChild(title);
      head.appendChild(verdict);
      box.appendChild(head);

      var body = document.createElement("div");
      body.className = "body";
      for (var c = 0; c < rep.checks.length; c++) {
        var chk = rep.checks[c];
        var row = document.createElement("div");
        row.className = "check " + (chk.pass ? "pass" : "fail");
        var mark = document.createElement("span");
        mark.className = "mark";
        mark.textContent = chk.pass ? "\u2713" : "\u2717";
        var text = document.createElement("span");
        var nameSpan = document.createElement("strong");
        nameSpan.textContent = chk.name;
        text.appendChild(nameSpan);
        if (chk.path) {
          var pathSpan = document.createElement("span");
          pathSpan.className = "path";
          pathSpan.textContent = " " + chk.path;
          text.appendChild(pathSpan);
        }
        var msgSpan = document.createElement("span");
        msgSpan.className = "msg";
        msgSpan.textContent = " \u2014 " + chk.message;
        text.appendChild(msgSpan);
        row.appendChild(mark);
        row.appendChild(text);
        body.appendChild(row);
      }
      box.appendChild(body);
      el.results.appendChild(box);
    }
  }

  function run() {
    var blocks = Logic.splitSamples(el.samples.value);
    var parsed = Logic.parseSamples(blocks);
    var result = Logic.runChecks(parsed.samples, rules);
    renderResults(result);
    el.suggested.textContent = JSON.stringify(Logic.suggestShape(rules), null, 2);
    el.report.value = Logic.buildMarkdownReport(result, rules);
  }

  el.run.addEventListener("click", run);
  el.loadExample.addEventListener("click", function () {
    el.samples.value = EXAMPLE;
    run();
  });
  el.clear.addEventListener("click", function () {
    el.samples.value = "";
    run();
  });
  el.resetRules.addEventListener("click", function () {
    rules = Logic.defaultRules();
    renderRules();
    run();
  });
  el.copyReport.addEventListener("click", function () {
    var text = el.report.value;
    function done(ok) {
      el.copyStatus.textContent = ok ? "Copied." : "Copy failed; select the text manually.";
      setTimeout(function () { el.copyStatus.textContent = ""; }, 2500);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(false); });
    } else {
      el.report.select();
      try { done(document.execCommand("copy")); } catch (e) { done(false); }
    }
  });

  renderRules();
  el.samples.value = EXAMPLE;
  run();
})();
