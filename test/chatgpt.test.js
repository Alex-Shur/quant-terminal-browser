import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign, webcrypto } from "node:crypto";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ChatGPT } from "../scripts/chatgpt.js";
import { preview } from "../scripts/preview.js";
import { runAgent, request, modelRoute, contextCapacity } from "../public/js/ai/agent.js";
import { chatGPTProfile, allowedReasoning, imageSupport } from "../public/js/ai/chatgpt-model.js";
import { contextStats, shouldCompact } from "../public/js/ai/compact.js";
import { portableAI } from "../public/js/terminal-backup.js";
import { readResponses } from "../public/js/ai/responses.js";

globalThis.crypto ??= webcrypto;
const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
const client = "oaiapp_fixture";
const scope = "openid chatgpt.tokens.use.direct offline_access";

test("OAuth model capabilities, exact context budgets and backup round trip", () => {
  const config = { provider: "chatgpt", model: "fixture", contextK: 32, maxTokens: 4096 };
  const info = { slug: "fixture", context_window: 500000, max_context_window: 872000,
    default_reasoning_level: "low", supported_reasoning_levels: [{ effort: "low" }, { effort: "persistent" }],
    input_modalities: ["text"], base_instructions: "not for storage" };
  const profile = (mode, custom) => chatGPTProfile({ ...config, chatgpt: { info, mode, custom } });
  assert.equal(contextCapacity({ provider: "local", contextK: 32 }), 32768);
  assert.equal(contextCapacity({ ...config, chatgpt: chatGPTProfile(config) }), 272000);
  assert.equal(contextCapacity({ ...config, chatgpt: chatGPTProfile({ contextK: 128 }) }), 131072);
  for (const [mode, tokens] of [["default", 272000], ["auto", 500000], ["maximum", 872000], ["custom", 244445]]) {
    config.chatgpt = profile(mode, 244445);
    assert.equal(contextCapacity(config), tokens);
    const state = { history: Array.from({ length: 12 }, () => ({ content: "ok" })), usage: tokens * 0.8 };
    assert.equal(contextStats(state, config).percent, 80);
    assert.equal(shouldCompact(state, config), true);
    assert.equal(shouldCompact({ ...state, usage: state.usage - 1 }, config), false);
    const saved = portableAI({ ...config, profiles: { chatgpt: config } });
    assert.equal(contextCapacity(saved), tokens);
    assert.deepEqual(saved.profiles.chatgpt.chatgpt, config.chatgpt);
    assert.equal(JSON.stringify(saved).includes("not for storage"), false);
    assert.deepEqual(allowedReasoning(saved), ["low", "persistent"]);
    assert.equal(imageSupport(saved.chatgpt), false);
  }
  assert.equal(chatGPTProfile({ ...config, model: "different" }).info.context_window, null);
  assert.equal(profile("custom", 999999).custom, 872000);
});

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), "qt-chatgpt-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const calls = [];
  const claims = {
    sub: "user",
    email: "tester@example.org",
    aud: client,
    exp: Math.floor(Date.now() / 1000) + 600,
    iss: "https://auth.openai.com",
  };
  const tokens = {
    scope,
    token_type: "Bearer",
    access_token: "access-1",
    refresh_token: "refresh-1",
    expires_in: 30,
  };
  const remote = async (path, params) => {
    calls.push({ path, params });
    if (path === "/.well-known/jwks.json")
      return { keys: [{ kid: "test", ...publicKey.export({ format: "jwk" }) }] };
    if (path.endsWith("revoke")) return {};
    if (params.grant_type === "refresh_token")
      return { ...tokens, expires_in: 3600, access_token: "access-2", refresh_token: "refresh-2" };
    const value = b64({ alg: "RS256", kid: "test" }) + "." + b64(claims);
    const id_token = value + "." + sign("RSA-SHA256", Buffer.from(value), privateKey).toString("base64url");
    return { id_token, ...tokens };
  };
  return { auth: new ChatGPT(dir, remote), calls, claims, tokens, dir, remote };
}

test("ChatGPT proxy enforces origin, PKCE, one-use state, protected storage, rotation and logout", async (t) => {
  const { auth, calls, claims, dir, remote } = await setup(t);
  const { server, url } = await preview({ chatgpt: auth });
  t.after(() => server.close());
  const headers = { "x-qt": "1" };
  const start = () => fetch(url + "__chatgpt/start", { headers, method: "POST" }).then((r) => r.json());
  const status = () => fetch(url + "__chatgpt/status", { headers }).then((r) => r.json());
  assert.equal((await fetch(url + "__chatgpt/status")).status, 403);
  assert.equal(
    (
      await fetch(url + "__chatgpt/start", {
        method: "POST",
        headers: { ...headers, origin: "https://other.invalid" },
      })
    ).status,
    403,
  );
  assert.equal((await fetch(url + "__llm/chatgpt/models", { headers })).status, 401);
  assert.equal(
    (
      await fetch(url + "__llm/chatgpt/responses", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: "{}",
      })
    ).status,
    400,
  );
  const params = new URL((await start()).url).searchParams;
  assert.equal(params.get("redirect_uri"), url + "auth/callback");
  assert.equal(params.get("client_id"), "dynamic_agent_client");
  assert.match(params.get("ext_agent_host_id"), /^urn:uuid:/);
  const callback = (state) =>
    fetch(url + "auth/callback?" + new URLSearchParams({ state, code: "one-time", client_id: client })).then(
      (r) => r.text(),
    );
  assert.match(await callback("invalid"), /failed/);
  assert.equal(calls.length, 0);
  claims.nonce = params.get("nonce");
  assert.match(await callback(params.get("state")), /Signed in/);
  assert.match(await callback(params.get("state")), /failed/);
  assert.equal(calls[0].params.client_id, client);
  assert.equal(
    createHash("sha256").update(calls[0].params.code_verifier).digest("base64url"),
    params.get("code_challenge"),
  );
  if (process.platform !== "win32") assert.equal((await stat(auth.file)).mode & 0o777, 0o600);
  const info = await status();
  assert.equal(info.email, claims.email);
  assert.doesNotMatch(JSON.stringify(info), /access-1|refresh-1|oaiapp_|one-time/);
  const other = new ChatGPT(dir, remote);
  assert.deepEqual(await Promise.all([auth.access(), other.access()]), ["access-2", "access-2"]);
  assert.equal(calls.filter((c) => c.params?.grant_type === "refresh_token").length, 1);
  assert.ok((await (await fetch(url + "__chatgpt/logout", { headers, method: "POST" })).json()).revoked);
  assert.equal(calls.at(-1).params.token, "refresh-2");
  assert.equal((await status()).connected, false);
  const next = new URL((await start()).url).searchParams;
  assert.equal(next.get("client_id"), client);
  assert.equal(next.get("ext_agent_host_id"), params.get("ext_agent_host_id"));
  assert.ok(!next.has("agent_name_hint"));
});

test("ChatGPT switches registrations without mixing credentials or identities", async (t) => {
  const { auth, claims } = await setup(t);
  const uri = "http://127.0.0.1:4173/auth/callback";
  async function connect(id, sub, index) {
    const params = new URL((await auth.start(uri, index == null, index)).url).searchParams;
    claims.nonce = params.get("nonce");
    claims.aud = id;
    claims.sub = sub;
    if (index != null) assert.equal(params.get("client_id"), id);
    await auth.callback(new URLSearchParams({ state: params.get("state"), client_id: id, code: "test" }));
  }
  await connect("one", "first");
  await auth.logout();
  await connect("two", "second");
  assert.deepEqual((await auth.status()).accounts, ["tester@example.org · #1", "tester@example.org · #2"]);
  await auth.logout();
  await assert.rejects(connect("one", "second", "0"));
  assert.equal((await auth.status()).connected, false);
  await connect("one", "first", "0");
  assert.equal((await auth.status()).active, 0);
});

test("ChatGPT refuses tokens without plan permission or matching verified identity", async (t) => {
  const { auth, claims, tokens } = await setup(t);
  for (const invalid of ["nonce", "iss", "aud", "exp", "scope", "signature"]) {
    const params = new URL((await auth.start("http://127.0.0.1:4173/auth/callback")).url).searchParams;
    claims.nonce = params.get("nonce");
    const object = invalid === "scope" || invalid === "signature" ? tokens : claims;
    const field = invalid === "signature" ? "id_token" : invalid;
    const good = object[field];
    object[field] = invalid === "exp" ? 1 : "wrong";
    await assert.rejects(
      auth.callback(new URLSearchParams({ state: params.get("state"), client_id: client, code: "test" })),
    );
    assert.equal((await auth.status()).connected, false);
    if (good === undefined) delete object[field];
    else object[field] = good;
  }
});

const stream = (events) =>
  new Response(events.map((event) => "data: " + JSON.stringify(event) + "\n\n").join(""), {
    headers: { "Content-Type": "text/event-stream" },
  });

test("OAuth decodes split SSE with a JSON header and waits for completed tool arguments", async (t) => {
  const saved = { fetch: globalThis.fetch, document: globalThis.document, location: globalThis.location };
  t.after(() => Object.assign(globalThis, saved));
  globalThis.document = { querySelector: () => ({ content: "__llm/" }), documentElement: { lang: "en" } };
  globalThis.location = new URL("http://127.0.0.1:4175/");
  const config = { provider: "chatgpt", model: "fixture" };
  const body = { model: config.model, messages: [{ role: "user", content: "Chart?" }] };
  const item = { type: "function_call", namespace: "quant_terminal", name: "get_chart_context",
    call_id: "c1", status: "in_progress", arguments: "" };
  const frames = [
    { type: "response.created", response: { status: "in_progress" } },
    { type: "response.in_progress", response: { status: "in_progress" } },
    { type: "response.output_item.added", item },
    { type: "response.function_call_arguments.delta", delta: "{" },
    { type: "response.function_call_arguments.delta", delta: "}" },
  ];
  const sse = () => frames.map(event =>
    "event: " + event.type + "\r\ndata: " + JSON.stringify(event) + "\r\n\r\n").join("");
  globalThis.fetch = async () => {
    const bytes = new TextEncoder().encode(sse());
    return new Response(new ReadableStream({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    }), { headers: { "Content-Type": "application/json" } });
  };
  await assert.rejects(request(config, body), /Incomplete ChatGPT stream · response.function_call_arguments.delta/);
  const complete = { ...item, arguments: "{}", status: "completed" };
  frames.push(
    { type: "response.function_call_arguments.done", arguments: "{}" },
    { type: "response.output_item.done", item: complete },
    { type: "response.completed", response: { status: "completed", output: [complete] } },
  );
  const call = (await request(config, body)).choices[0].message.tool_calls[0];
  assert.deepEqual(call.function, { name: "get_chart_context", arguments: "{}" });

  const response = { status: "completed", output: [{ type: "message", content: [
    { type: "output_text", text: "Привет" },
  ] }] };
  frames.splice(0, frames.length, { type: "response.output_text.delta", delta: "Привет" },
    { type: "response.completed", response });
  const chunks = [];
  const answer = await request(config, body, undefined, text => chunks.push(text));
  assert.deepEqual(chunks, ["Привет"]);
  assert.equal(answer.choices[0].message.content, "Привет");
  for (const text of [JSON.stringify(response), JSON.stringify(response, null, 2), frames.map(f => JSON.stringify(f)).join("\n")]) {
    globalThis.fetch = async () => new Response(text, { headers: { "Content-Type": "application/json" } });
    assert.equal((await request(config, body)).choices[0].message.content, "Привет");
  }
  globalThis.fetch = async () => Response.json({ error: { message: "Invalid tools" } }, { status: 400 });
  await assert.rejects(request(config, body), /Model HTTP 400 · Invalid tools/);
  globalThis.fetch = async () => Response.json({ data: [{ id: "fixture" }] });
  assert.equal((await request(config, null)).data[0].id, "fixture");
});

test("ChatGPT requires local proxy and maps streamed Responses, tools, images and stateless history", async (t) => {
  const saved = { fetch: globalThis.fetch, document: globalThis.document, location: globalThis.location };
  t.after(() => Object.assign(globalThis, saved));
  const config = {
    provider: "chatgpt",
    model: "slug",
    mode: "agent",
    key: "ignore",
    supportsImages: true,
    modelRetries: 0,
  };
  assert.throws(() => modelRoute(config, true));
  globalThis.document = { querySelector: () => ({ content: "__llm/" }), documentElement: { lang: "en" } };
  globalThis.location = new URL("http://127.0.0.1:4173/");
  assert.throws(() => modelRoute({ ...config, connection: "direct" }, true));
  const posts = [];
  const call = {
    type: "function_call",
    namespace: "quant_terminal",
    call_id: "c1",
    name: "capture_chart",
    arguments: "{}",
  };
  const script = {
    ...call, call_id: "c2", name: "run_javascript", arguments: JSON.stringify({ code: "return 42" }),
  };
  const reasoning = { type: "reasoning", encrypted_content: "opaque", summary: [] };
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "./__llm/chatgpt/responses");
    assert.ok(!options.headers.Authorization);
    const data = JSON.parse(options.body);
    posts.push(data);
    assert.ok(data.stream && data.store === false && data.instructions);
    assert.ok(!data.max_tokens && !data.messages && !data.temperature);
    assert.equal(data.tools[0].type, "namespace");
    assert.equal(data.tools[0].name, "quant_terminal");
    assert.deepEqual(data.tools[0].tools.map(tool => tool.name), ["capture_chart", "run_javascript"]);
    const output =
      posts.length === 1
        ? [reasoning, call, script]
        : [{ type: "message", content: [{ type: "output_text", text: "Done!" }] }];
    return stream([
      { type: "response.output_text.delta", delta: "Done!" },
      { type: "response.completed", response: { status: "completed", output, usage: { total_tokens: 50 } } },
    ]);
  };
  const tools = {
    list: () => ["capture_chart", "run_javascript"].map(name => ({ name, inputSchema: { type: "object" } })),
    execute: async (name, args) => name === "run_javascript" && args.code === "return 42"
      ? { result: 42 }
      : { image: "data:image/png;base64,xxx", tf: "5m", symbol: "SBER" },
  };
  const signal = new AbortController().signal;
  assert.equal(
    await runAgent({ config, tools, signal, history: [{ role: "user", content: "Chart?" }] }),
    "Done!",
  );
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[1].input.slice(1, 4), [reasoning, call, script]);
  assert.equal(posts[1].input[4].call_id, "c1");
  assert.equal(posts[1].input[5].call_id, "c2");
  assert.match(posts[1].input[5].output, /42/);
  assert.equal(posts[1].input[6].content[1].type, "input_image");
  await assert.rejects(
    readResponses(stream([{ type: "response.completed", response: {
      status: "completed", output: [{ ...script, namespace: "terminal" }],
    } }]).body),
    /Invalid ChatGPT tool call/,
  );
  await assert.rejects(
    readResponses(stream([{ type: "response.output_item.done", item: call }]).body),
    /Incomplete/,
  );
  await assert.rejects(
    readResponses(stream([{ type: "response.failed", response: { error: { message: "limit" } } }]).body),
    /limit/,
  );
  globalThis.fetch = async () =>
    stream([
      {
        type: "response.completed",
        response: {
          status: "completed",
          output: [{ type: "message", content: [{ type: "output_text", text: "summary" }] }],
        },
      },
    ]);
  assert.equal(
    (
      await request(
        config,
        { model: "slug", stream: false, messages: [{ role: "user", content: "sum" }] },
        signal,
      )
    ).choices[0].message.content,
    "summary",
  );
});
