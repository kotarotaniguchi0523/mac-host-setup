// node tools/ci/hoshuhoo/pi-gemini.test.cjs <gh-aw-actions/setup/js/pi_provider.cjs>
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "pi-gemini-"));
const file = path.join(dir, "pi_provider.cjs");
let original, patched;
try {
  fs.copyFileSync(process.argv[2], file);
  original = fs.readFileSync(file, "utf8");
  execFileSync("python3", ["-I", path.join(__dirname, "pi-gemini.py"), file]);
  patched = fs.readFileSync(file, "utf8");
} finally {
  fs.rmSync(dir, { recursive: true });
}

// Run the actual gh-aw event handlers without credentials, network or safe outputs.
async function settle(source, reason, status, api = "google-generative-ai") {
  const proc = { env: {}, stderr: { write() {} }, exitCode: 0 };
  const mod = { exports: {} };
  const hooks = {};
  const model = { api, provider: "aw-gateway", id: "gemini-4-neon" };
  vm.runInNewContext(source, {
    module: mod, process: proc, URL,
    require: () => ({ getProviderErrorDetails: () => ({ message: "test error" }) }),
  });
  mod.exports({ on: (name, handler) => { hooks[name] = handler; } });
  for (const stopReason of ["toolUse", reason]) {
    hooks.before_provider_request({ payload: {} }, { model });
    if (status) hooks.after_provider_response({ status, headers: {} }, { model });
    hooks.message_end({ message: { ...model, role: "assistant", stopReason,
      errorMessage: stopReason === "error" ? "test error" : undefined } });
  }
  await hooks.agent_settled();
  return proc.exitCode;
}

test("#93: Gemini completes without HTTP callbacks", async () => {
  assert.equal(await settle(original, "stop"), 1);
  assert.equal(await settle(patched, "stop"), 0);
});
test("incomplete and failed requests stay failures", async () => {
  for (const reason of ["error", "aborted", "length", "toolUse"]) {
    assert.equal(await settle(patched, reason), 1);
  }
  assert.equal(await settle(patched, "stop", 403), 1);
  assert.equal(await settle(patched, "stop", null, "openai-responses"), 1);
  assert.equal(await settle(patched, "stop", 200), 0);
});
