import { test } from "node:test";
import assert from "node:assert/strict";
import { runBotbooruOperation } from "../src/botbooru-backend.js";

function fakeApi(body, status = 200) {
  const store = new Map();
  const calls = [];
  return {
    calls,
    store,
    enclave: {
      get: async (key) => store.get(key) ?? null,
      put: async (key, value) => store.set(key, value),
      has: async (key) => store.has(key),
      delete: async (key) => store.delete(key),
    },
    characters: {
      list: async () => ({ data: [{ id: "lv1", extensions: { botbooru: { id: 7 } } }], total: 1 }),
    },
    cors: async (url, options) => {
      calls.push({ url, options });
      return { status, body: JSON.stringify(body) };
    },
  };
}

test("search is SFW unless NSFW is asked for", async () => {
  const api = fakeApi({ total: 1, posts: [{ id: 1 }] });
  await runBotbooruOperation(api, "search", { q: "elf -male", sort: "nope" }, "u");
  await runBotbooruOperation(api, "search", { nsfw: true }, "u");
  const [first, second] = api.calls.map((call) => new URL(call.url).searchParams);
  assert.equal(first.get("sfw_only"), "true");
  assert.equal(first.get("sort"), "latest");
  assert.equal(first.get("q"), "elf -male");
  assert.equal(second.has("sfw_only"), false);
});

test("card and image ids cannot escape their endpoints", async () => {
  const api = fakeApi({});
  await assert.rejects(runBotbooruOperation(api, "card", { id: "../auth/me" }, "u"), /Invalid/);
  assert.equal(api.calls.length, 0);
});

test("login keeps the token and never returns it", async () => {
  const api = fakeApi({ access_token: "secret" });
  const result = await runBotbooruOperation(api, "login", { username: "a", password: "b" }, "u");
  assert.deepEqual(result, { loggedIn: true });
  assert.equal(api.store.get("botbooru.access_token"), "secret");
});

test("an expired token is dropped", async () => {
  const api = fakeApi({}, 401);
  api.store.set("botbooru.access_token", "old");
  await assert.rejects(runBotbooruOperation(api, "search", {}, "u"), /expired/);
  assert.equal(api.store.size, 0);
});

test("links map BotBooru ids to Lumiverse characters", async () => {
  const result = await runBotbooruOperation(fakeApi({}), "links", {}, "u");
  assert.deepEqual(result.links, { 7: "lv1" });
});
