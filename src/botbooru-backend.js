// BotBooru bridge. The frontend names an operation, never a URL, so it can only
// reach the BotBooru endpoints listed here. BotBooru sends no CORS headers,
// which is why every call goes through Spindle's proxy.
const ORIGIN = "https://botbooru.com";
const TOKEN_KEY = "botbooru.access_token";
const PAGE = 40;
const SORTS = ["latest", "downloads", "favorites", "views", "curated", "random"];

function parseBody(body) {
  if (body && typeof body === "object") return body;
  try {
    return JSON.parse(String(body || "null"));
  } catch (_) {
    return null;
  }
}

function postId(value) {
  const id = String(value ?? "");
  if (!/^\d{1,12}$/.test(id)) throw new Error("Invalid BotBooru post id.");
  return id;
}

async function call(api, userId, path, options = {}) {
  const token = options.anonymous
    ? ""
    : String((await api.enclave.get(TOKEN_KEY, userId)) || "");
  const response = await api.cors(`${ORIGIN}${path}`, {
    method: options.method || "GET",
    headers: {
      Accept: options.binary ? "image/png,image/webp,image/jpeg" : "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.contentType ? { "Content-Type": options.contentType } : {}),
    },
    ...(options.body ? { body: options.body } : {}),
    ...(options.binary ? { responseType: "arraybuffer", mediaType: "image" } : {}),
  });
  const status = Number(response?.status || 500);
  if (status === 401 && token) {
    await api.enclave.delete(TOKEN_KEY, userId);
    throw new Error("Your BotBooru login expired. Log in again.");
  }
  if (status < 200 || status >= 300) {
    throw new Error(
      status === 429
        ? "BotBooru is rate limiting requests. Wait a moment and try again."
        : `BotBooru request failed (${status}).`,
    );
  }
  return response;
}

async function json(api, userId, path, options) {
  const data = parseBody((await call(api, userId, path, options)).body);
  if (!data) throw new Error("BotBooru sent an unreadable response.");
  return data;
}

async function links(api, userId) {
  const found = {};
  let offset = 0;
  let total = 0;
  do {
    const page = await api.characters.list({ limit: 200, offset, userId });
    const rows = Array.isArray(page?.data) ? page.data : [];
    total = Number(page?.total) || 0;
    for (const character of rows) {
      const id = character?.extensions?.botbooru?.id;
      if (id != null && character.id) found[String(id)] = String(character.id);
    }
    offset += rows.length;
    if (!rows.length) break;
  } while (offset < total);
  return found;
}

export async function runBotbooruOperation(api, op, args = {}, userId) {
  if (op === "state") {
    return { loggedIn: await api.enclave.has(TOKEN_KEY, userId) };
  }
  if (op === "links") return { links: await links(api, userId) };
  if (op === "search") {
    const params = new URLSearchParams({
      sort: SORTS.includes(args.sort) ? args.sort : "latest",
      limit: String(PAGE),
      offset: String(Math.max(0, Math.floor(Number(args.offset) || 0))),
    });
    const q = String(args.q || "").trim().slice(0, 300);
    if (q) params.set("q", q);
    if (args.nsfw !== true) params.set("sfw_only", "true");
    const data = await json(api, userId, `/posts/?${params}`);
    if (!Array.isArray(data.posts)) throw new Error("BotBooru returned no results list.");
    return { posts: data.posts, total: Number(data.total) || 0 };
  }
  if (op === "card") {
    const card = await json(api, userId, `/download/json/${postId(args.id)}`);
    if (!card?.data?.name) throw new Error("BotBooru returned an invalid card.");
    return { card };
  }
  if (op === "image") {
    const response = await call(api, userId, `/download/png/${postId(args.id)}`, { binary: true });
    return { body: response.body };
  }
  if (op === "login") {
    const username = String(args.username || "");
    const password = String(args.password || "");
    if (!username || !password || username.length > 256 || password.length > 256) {
      throw new Error("Enter your BotBooru username and password.");
    }
    let data;
    try {
      data = await json(api, userId, "/auth/token", {
        method: "POST",
        anonymous: true,
        contentType: "application/x-www-form-urlencoded",
        body: new URLSearchParams({ username, password }).toString(),
      });
    } catch (_) {
      throw new Error("BotBooru did not accept that login.");
    }
    if (!data.access_token) throw new Error("BotBooru did not return a login token.");
    // Only the token is kept, in the enclave. The password is never stored.
    await api.enclave.put(TOKEN_KEY, String(data.access_token), userId);
    return { loggedIn: true };
  }
  if (op === "logout") {
    await api.enclave.delete(TOKEN_KEY, userId);
    return { loggedIn: false };
  }
  throw new Error("Unsupported BotBooru operation.");
}
