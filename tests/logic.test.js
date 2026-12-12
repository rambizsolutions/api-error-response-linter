"use strict";

var assert = require("assert");
var Logic = require("../assets/logic.js");

var checks = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  checks++;
}
function eq(a, b, msg) {
  assert.strictEqual(a, b, msg);
  checks++;
}

// --- splitSamples ---
var blocks = Logic.splitSamples('{"a":1}\n---\n{"b":2}\n---\n\n');
eq(blocks.length, 2, "splitSamples yields two blocks");
eq(blocks[0].trim(), '{"a":1}', "first block preserved");

// --- parseSamples ---
var parsed = Logic.parseSamples(['{"x":1}', 'not json']);
eq(parsed.samples.length, 2, "two parsed entries");
ok(parsed.samples[0].ok === true, "first parses");
ok(parsed.samples[1].ok === false, "second fails to parse");
eq(parsed.parseErrors.length, 1, "one parse error recorded");

// --- getByPath ---
var sample = { error: { code: "x", message: "m", status: 400 } };
eq(Logic.getByPath(sample, "error.code").value, "x", "getByPath resolves nested key");
ok(Logic.getByPath(sample, "error.missing").found === false, "getByPath reports missing");

// --- checkPresenceString ---
ok(Logic.checkPresenceString(sample, "error.code").pass === true, "code present passes");
ok(Logic.checkPresenceString(sample, "error.nope").pass === false, "missing field fails");
ok(Logic.checkPresenceString({ error: { code: "" } }, "error.code").pass === false, "empty string fails");
ok(Logic.checkPresenceString({ error: { code: 5 } }, "error.code").pass === false, "non-string fails");

// --- checkStatusHint ---
ok(Logic.checkStatusHint(sample, "error.status").pass === true, "400 status passes");
ok(Logic.checkStatusHint({ error: { status: 200 } }, "error.status").pass === false, "200 fails");
ok(Logic.checkStatusHint({ error: { status: "400" } }, "error.status").pass === false, "string status fails");
ok(Logic.checkStatusHint({ error: { status: 400.5 } }, "error.status").pass === false, "non-integer fails");
ok(Logic.checkStatusHint({ error: {} }, "error.status").pass === false, "missing status fails");

// --- checkNoLeaks ---
ok(Logic.checkNoLeaks(sample).pass === true, "clean sample has no leaks");
var leaky = { error: { message: "failed at /home/app/src/x.js:10:2" } };
var leakRes = Logic.checkNoLeaks(leaky);
ok(leakRes.pass === false, "absolute path detected as leak");
eq(leakRes.path, "error.message", "leak path reported");
ok(Logic.checkNoLeaks({ error: { message: "Error: boom" } }).pass === false, "exception text detected");
ok(Logic.checkNoLeaks({ error: { message: "see localhost:8080" } }).pass === false, "internal host detected");

// --- checkStableNaming ---
ok(Logic.checkStableNaming(sample).pass === true, "camelCase keys pass");
var badNaming = { error: { error_code: "x" } };
var namingRes = Logic.checkStableNaming(badNaming);
ok(namingRes.pass === false, "snake_case key fails");
eq(namingRes.path, "error.error_code", "naming offender path reported");

// --- checkConsistentKeys ---
var consistent = Logic.checkConsistentKeys([{ a: 1, b: 2 }, { a: 3 }]);
eq(consistent.unionKeys.length, 2, "union has two keys");
ok(consistent.results[0].pass === true, "first sample has all keys");
ok(consistent.results[1].pass === false, "second sample missing key fails");
eq(consistent.results[1].path, "b", "missing key path reported");

// --- runChecks end to end ---
var rules = Logic.defaultRules();
var good = { error: { code: "c", message: "m", status: 400 } };
var bad = { error: { code: "c", message: "m", status: 200 } };
var run = Logic.runChecks([{ ok: true, value: good }, { ok: true, value: bad }], rules);
eq(run.total, 2, "runChecks total");
eq(run.passed, 1, "runChecks passed count");
eq(run.failed, 1, "runChecks failed count");
ok(run.reports[0].pass === true, "good sample passes");
ok(run.reports[1].pass === false, "bad sample fails");

// parse error surfaces as failing report
var run2 = Logic.runChecks([{ ok: false, error: "bad" }], rules);
eq(run2.failed, 1, "parse error counts as failure");
eq(run2.reports[0].checks[0].name, "parse", "parse check recorded");

// disabled rule is skipped
var rules2 = Logic.defaultRules();
rules2.statusField.enabled = false;
var run3 = Logic.runChecks([{ ok: true, value: bad }], rules2);
ok(run3.reports[0].pass === true, "disabling status rule lets bad status pass");

// --- suggestShape ---
var shape = Logic.suggestShape(Logic.defaultRules());
eq(shape.error.code, "<machine_code>", "suggested code placeholder");
eq(shape.error.status, 400, "suggested status placeholder");

// --- buildMarkdownReport ---
var md = Logic.buildMarkdownReport(run, rules);
ok(md.indexOf("# Error Response Contract Report") === 0, "report starts with heading");
ok(md.indexOf("Sample 1") !== -1, "report lists sample 1");
ok(md.indexOf("```json") !== -1, "report includes json block");

console.log("ok - " + checks + " checks passed");
