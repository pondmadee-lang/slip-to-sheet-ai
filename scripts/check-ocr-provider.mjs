// Offline contract check: runs the actual OCR module with SDK boundaries mocked.
// Run: node --experimental-vm-modules scripts/check-ocr-provider.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { SourceTextModule, SyntheticModule, createContext } from "node:vm";

const source = stripTypeScriptTypes(readFileSync(new URL("../src/lib/ai.server.ts", import.meta.url), "utf8"));
const image = "data:image/png;base64,aW1hZ2U=";
const slip = { is_slip: true, amount: 1234.5, from_bank: "KTB", from_account: "0012345678", reference: "TEST-REF" };

async function reader(responses, key = "offline-test-key") {
  const calls = [];
  const context = createContext({ URL, Headers, process: { env: { LOVABLE_API_KEY: key } } });
  const openai = new SyntheticModule(["createOpenAI"], function () {
    this.setExport("createOpenAI", (options) => {
      assert.equal(options.baseURL, "https://ai.gateway.lovable.dev/v1");
      assert.equal(options.apiKey, key);
      return { chat: (model) => model };
    });
  }, { context });
  const ai = new SyntheticModule(["streamText"], function () {
    this.setExport("streamText", (input) => {
      calls.push(input.model);
      assert.equal(input.messages[0].content[1].image.href, image);
      assert.match(input.system, /Copy account numbers exactly/);
      const response = responses.shift();
      assert.ok(response, "Unexpected extra OCR call");
      if (response.error) input.onError({ error: response.error });
      return { text: Promise.resolve(response.text ?? "") };
    });
  }, { context });
  const module = new SourceTextModule(source, { context });
  await module.link((name) => {
    if (name === "@ai-sdk/openai") return openai;
    if (name === "ai") return ai;
    throw new Error(`Unexpected dependency: ${name}`);
  });
  await module.evaluate();
  return { read: () => module.namespace.readSlip(image), calls };
}

let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log(`PASS ${name}`);
}

await check("readable slip uses OpenAI Mini once and preserves account digits", async () => {
  const r = await reader([{ text: JSON.stringify(slip) }]);
  assert.deepEqual(JSON.parse(JSON.stringify(await r.read())), slip);
  assert.deepEqual(r.calls, ["openai/gpt-5.4-mini"]);
});
await check("negative classification is confirmed with stronger OpenAI", async () => {
  const r = await reader([{ text: '{"is_slip":false,"amount":null}' }, { text: JSON.stringify(slip) }]);
  assert.equal((await r.read()).reference, "TEST-REF");
  assert.deepEqual(r.calls, ["openai/gpt-5.4-mini", "openai/gpt-5.4"]);
});
await check("missing amount also uses stronger confirmation", async () => {
  const r = await reader([{ text: '{"is_slip":true,"amount":null}' }, { text: JSON.stringify(slip) }]);
  assert.equal((await r.read()).amount, 1234.5);
  assert.equal(r.calls.length, 2);
});
await check("confirmed non-slip remains non-slip", async () => {
  const r = await reader([{ text: '{"is_slip":false}' }, { text: '{"is_slip":false}' }]);
  assert.equal((await r.read()).is_slip, false);
});
for (const [status, message] of [[402, /เครดิต AI หมด/], [429, /ระบบ AI ไม่ว่าง/]]) {
  await check(`HTTP ${status} retains actionable error without an extra paid attempt`, async () => {
    const r = await reader([{ error: { statusCode: status } }]);
    await assert.rejects(r.read, message);
    assert.equal(r.calls.length, 1);
  });
}
await check("missing key fails before calling a model", async () => {
  const r = await reader([], "");
  await assert.rejects(r.read, /AI ยังไม่พร้อมใช้งาน/);
  assert.equal(r.calls.length, 0);
});
await check("invalid OCR output cannot become a slip", async () => {
  const r = await reader([{ text: "unreadable" }]);
  await assert.rejects(r.read, /AI ไม่สามารถอ่านสลิปนี้ได้/);
});
console.log(`${passed}/8 offline OCR contract checks passed; no network or sheet writes.`);

