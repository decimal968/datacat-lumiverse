// @bun
// src/uuidv7.js
var lastTimestamp = -1;
var sequence = 0;
function fillRandomBytes(bytes) {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.getRandomValues === "function") {
    try {
      cryptoApi.getRandomValues(bytes);
      return;
    } catch (_) {}
  }
  for (let index = 0;index < bytes.length; index += 1) {
    bytes[index] = Math.floor(Math.random() * 256);
  }
}
function uuidv7() {
  let timestamp = Math.max(0, Math.floor(Date.now()));
  if (timestamp > lastTimestamp) {
    lastTimestamp = timestamp;
    sequence = 0;
  } else {
    timestamp = lastTimestamp;
    sequence += 1;
    if (sequence > 4095) {
      lastTimestamp += 1;
      timestamp = lastTimestamp;
      sequence = 0;
    }
  }
  const bytes = new Uint8Array(16);
  fillRandomBytes(bytes);
  bytes[0] = Math.floor(timestamp / 1099511627776) & 255;
  bytes[1] = Math.floor(timestamp / 4294967296) & 255;
  bytes[2] = Math.floor(timestamp / 16777216) & 255;
  bytes[3] = Math.floor(timestamp / 65536) & 255;
  bytes[4] = Math.floor(timestamp / 256) & 255;
  bytes[5] = timestamp & 255;
  bytes[6] = 112 | sequence >> 8 & 15;
  bytes[7] = sequence & 255;
  bytes[8] = bytes[8] & 63 | 128;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
}

// src/botbooru-backend.js
var ORIGIN = "https://botbooru.com";
var TOKEN_KEY = "botbooru.access_token";
var PAGE = 40;
var SORTS = ["latest", "downloads", "favorites", "views", "curated", "random"];
function parseBody(body) {
  if (body && typeof body === "object")
    return body;
  try {
    return JSON.parse(String(body || "null"));
  } catch (_) {
    return null;
  }
}
function postId(value) {
  const id = String(value ?? "");
  if (!/^\d{1,12}$/.test(id))
    throw new Error("Invalid BotBooru post id.");
  return id;
}
async function call(api, userId, path, options = {}) {
  const token = options.anonymous ? "" : String(await api.enclave.get(TOKEN_KEY, userId) || "");
  const response = await api.cors(`${ORIGIN}${path}`, {
    method: options.method || "GET",
    headers: {
      Accept: options.binary ? "image/png,image/webp,image/jpeg" : "application/json",
      ...token ? { Authorization: `Bearer ${token}` } : {},
      ...options.contentType ? { "Content-Type": options.contentType } : {}
    },
    ...options.body ? { body: options.body } : {},
    ...options.binary ? { responseType: "arraybuffer", mediaType: "image" } : {}
  });
  const status = Number(response?.status || 500);
  if (status === 401 && token) {
    await api.enclave.delete(TOKEN_KEY, userId);
    throw new Error("Your BotBooru login expired. Log in again.");
  }
  if (status < 200 || status >= 300) {
    throw new Error(status === 429 ? "BotBooru is rate limiting requests. Wait a moment and try again." : `BotBooru request failed (${status}).`);
  }
  return response;
}
async function json(api, userId, path, options) {
  const data = parseBody((await call(api, userId, path, options)).body);
  if (!data)
    throw new Error("BotBooru sent an unreadable response.");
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
      if (id != null && character.id)
        found[String(id)] = String(character.id);
    }
    offset += rows.length;
    if (!rows.length)
      break;
  } while (offset < total);
  return found;
}
async function runBotbooruOperation(api, op, args = {}, userId) {
  if (op === "state") {
    return { loggedIn: await api.enclave.has(TOKEN_KEY, userId) };
  }
  if (op === "links")
    return { links: await links(api, userId) };
  if (op === "search") {
    const params = new URLSearchParams({
      sort: SORTS.includes(args.sort) ? args.sort : "latest",
      limit: String(PAGE),
      offset: String(Math.max(0, Math.floor(Number(args.offset) || 0)))
    });
    const q = String(args.q || "").trim().slice(0, 300);
    if (q)
      params.set("q", q);
    if (args.nsfw !== true)
      params.set("sfw_only", "true");
    const data = await json(api, userId, `/posts/?${params}`);
    if (!Array.isArray(data.posts))
      throw new Error("BotBooru returned no results list.");
    return { posts: data.posts, total: Number(data.total) || 0 };
  }
  if (op === "card") {
    const card = await json(api, userId, `/download/json/${postId(args.id)}`);
    if (!card?.data?.name)
      throw new Error("BotBooru returned an invalid card.");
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
        body: new URLSearchParams({ username, password }).toString()
      });
    } catch (_) {
      throw new Error("BotBooru did not accept that login.");
    }
    if (!data.access_token)
      throw new Error("BotBooru did not return a login token.");
    await api.enclave.put(TOKEN_KEY, String(data.access_token), userId);
    return { loggedIn: true };
  }
  if (op === "logout") {
    await api.enclave.delete(TOKEN_KEY, userId);
    return { loggedIn: false };
  }
  throw new Error("Unsupported BotBooru operation.");
}

// src/backend.js
var PAGE_SIZE = 200;
var CACHE_TTL_MS = 60000;
var DATACAT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var DEFAULT_DATACAT_ORIGIN = "https://datacat.run";
var DATACAT_API_PREFIX = "/api/client/v1";
var DATACAT_CLIENT_ID = "datacat_lumiverse";
var DATACAT_CLIENT_VERSION = "0.5.48";
var INSTALLATION_KEY = "datacat.installation_id";
var ACCESS_TOKEN_KEY = "datacat.access_token";
var VERIFICATION_LEASE_KEY = "datacat.verification_lease";
var api = globalThis.spindle;
if (!api) {
  throw new Error("The Lumiverse Spindle backend API is unavailable.");
}
var cacheByUser = new Map;
var scanByUser = new Map;
var installationIdInFlight = new Map;
function randomInstallationId() {
  return `lumiverse-${uuidv7()}`;
}
async function getInstallationId(userId) {
  let value = String(await api.enclave.get(INSTALLATION_KEY, userId) || "");
  if (/^[A-Za-z0-9._:-]{16,160}$/.test(value))
    return value;
  const pending = installationIdInFlight.get(userId);
  if (pending)
    return pending;
  const promise = (async () => {
    const created = randomInstallationId();
    try {
      await api.enclave.put(INSTALLATION_KEY, created, userId);
    } finally {
      installationIdInFlight.delete(userId);
    }
    return created;
  })();
  installationIdInFlight.set(userId, promise);
  return promise;
}
function parseJson(value) {
  try {
    const parsed = JSON.parse(String(value || "{}"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return {};
  }
}
function isAllowedDatacatPath(path, method) {
  const safePath = String(path || "");
  const verb = String(method || "GET").toUpperCase();
  if (!safePath.startsWith("/") || safePath.includes("\\"))
    return false;
  if (verb === "GET") {
    return [
      /^\/capabilities$/,
      /^\/characters(?:\?.*)?$/,
      /^\/fresh(?:\?.*)?$/,
      /^\/tags(?:\?.*)?$/,
      /^\/creators\/[A-Za-z0-9:%_-]+\/(?:bootstrap|characters)(?:\?.*)?$/,
      /^\/characters\/[0-9a-f-]{36}(?:\?.*)?$/i,
      /^\/characters\/[0-9a-f-]{36}\/(?:card|avatar)(?:\?.*)?$/i,
      /^\/characters\/[0-9a-f-]{36}\/community(?:\?.*)?$/i,
      /^\/account(?:\/status)?$/,
      /^\/verifications\/[0-9a-f-]{36}$/i
    ].some((pattern) => pattern.test(safePath));
  }
  if (verb === "POST") {
    return [
      /^\/account-links$/,
      /^\/account-links\/[0-9a-f-]{36}\/token$/i,
      /^\/verifications$/,
      /^\/verifications\/[0-9a-f-]{36}\/token$/i,
      /^\/characters\/[0-9a-f-]{36}\/community\/(?:kudos|comments)$/i
    ].some((pattern) => pattern.test(safePath));
  }
  return verb === "DELETE" && safePath === "/account";
}
function transientKey(kind, id) {
  const safeId = String(id || "").trim().toLowerCase();
  if (!/^[0-9a-f-]{36}$/.test(safeId))
    return null;
  return `datacat.${kind}.${safeId}`;
}
async function readVerificationLease(userId) {
  const record = parseJson(await api.enclave.get(VERIFICATION_LEASE_KEY, userId));
  const token = String(record.token || "");
  const expiresAt = Date.parse(String(record.expiresAt || ""));
  if (!token.startsWith("dcv1v_") || !Number.isFinite(expiresAt) || expiresAt <= Date.now() + 5000) {
    await api.enclave.delete(VERIFICATION_LEASE_KEY, userId);
    return null;
  }
  return { token, expiresAt: new Date(expiresAt).toISOString() };
}
async function datacatSecureState(userId) {
  const lease = await readVerificationLease(userId);
  return {
    hasAccessToken: await api.enclave.has(ACCESS_TOKEN_KEY, userId),
    verificationExpiresAt: lease?.expiresAt || null
  };
}
function safeErrorCode(value) {
  const code = String(value || "");
  return /^[A-Z][A-Z0-9_]{2,59}$/.test(code) ? code : "";
}
function transportFailureReason(error) {
  const message = String(error?.message || error || "");
  if (/timed?[\s_-]*out|abort/i.test(message))
    return "timed out";
  if (/exceed|too large/i.test(message))
    return "response too large";
  if (/permission/i.test(message))
    return "proxy permission missing";
  return "proxy request failed";
}
async function runDatacatRequest(payload, userId) {
  const path = String(payload?.path || "").trim();
  const method = String(payload?.method || "GET").trim().toUpperCase();
  if (!isAllowedDatacatPath(path, method)) {
    throw new Error("This Datacat request is not available to the extension.");
  }
  const installationId = await getInstallationId(userId);
  const accessToken = String(await api.enclave.get(ACCESS_TOKEN_KEY, userId) || "").trim();
  const headers = {
    Accept: payload?.responseType === "arraybuffer" ? "image/avif,image/webp,image/png,image/jpeg,image/gif" : "application/json",
    "X-Datacat-Client": `Lumiverse/${DATACAT_CLIENT_VERSION}`,
    "X-Datacat-Client-Id": DATACAT_CLIENT_ID,
    "X-Datacat-Installation-Id": installationId
  };
  if (accessToken)
    headers.Authorization = `Bearer ${accessToken}`;
  let body = parseJson(payload?.body);
  const accountExchange = path.match(/^\/account-links\/([0-9a-f-]{36})\/token$/i);
  const verificationExchange = path.match(/^\/verifications\/([0-9a-f-]{36})\/token$/i);
  if (path === "/account-links" || path === "/verifications") {
    body = {
      ...body,
      installationId,
      clientId: DATACAT_CLIENT_ID,
      clientName: "Lumiverse",
      clientVersion: DATACAT_CLIENT_VERSION
    };
  }
  if (accountExchange) {
    const key = transientKey("account_link", accountExchange[1]);
    const deviceCode = key ? await api.enclave.get(key, userId) : null;
    if (!deviceCode)
      throw new Error("The Datacat account-link request expired.");
    body = { ...body, deviceCode, installationId, clientId: DATACAT_CLIENT_ID };
  }
  if (verificationExchange) {
    const key = transientKey("verification", verificationExchange[1]);
    const deviceCode = key ? await api.enclave.get(key, userId) : null;
    if (!deviceCode)
      throw new Error("The Datacat security-check request expired.");
    body = { ...body, deviceCode, installationId, clientId: DATACAT_CLIENT_ID };
  }
  if (method !== "GET" && method !== "DELETE") {
    headers["Content-Type"] = "application/json";
  }
  if (/^\/characters\/[0-9a-f-]{36}\/(?:card|avatar)(?:\?.*)?$/i.test(path)) {
    const lease = await readVerificationLease(userId);
    if (lease)
      headers["X-Datacat-Verification-Lease"] = lease.token;
  }
  const response = await api.cors(`${DEFAULT_DATACAT_ORIGIN}${DATACAT_API_PREFIX}${path}`, {
    method,
    headers,
    ...method === "GET" || method === "DELETE" ? {} : { body: JSON.stringify(body) },
    ...payload?.responseType === "arraybuffer" ? { responseType: "arraybuffer", mediaType: "image" } : {}
  });
  const result = {
    status: Number(response?.status || 500),
    statusText: String(response?.statusText || ""),
    headers: response?.headers || {},
    body: response?.body ?? "",
    encoding: response?.encoding || null
  };
  if (payload?.responseType !== "arraybuffer") {
    const responseBody = parseJson(result.body);
    if (result.status >= 200 && result.status < 300) {
      if (path === "/account-links" && responseBody.linkId && responseBody.deviceCode) {
        const key = transientKey("account_link", responseBody.linkId);
        if (key)
          await api.enclave.put(key, String(responseBody.deviceCode), userId);
        delete responseBody.deviceCode;
      }
      if (path === "/verifications" && responseBody.verificationId && responseBody.deviceCode) {
        const key = transientKey("verification", responseBody.verificationId);
        if (key)
          await api.enclave.put(key, String(responseBody.deviceCode), userId);
        delete responseBody.deviceCode;
      }
      if (accountExchange && responseBody.accessToken) {
        await api.enclave.put(ACCESS_TOKEN_KEY, String(responseBody.accessToken), userId);
        const key = transientKey("account_link", accountExchange[1]);
        if (key)
          await api.enclave.delete(key, userId);
        delete responseBody.accessToken;
        responseBody.accessTokenSaved = true;
        await api.enclave.delete(VERIFICATION_LEASE_KEY, userId);
      }
      if (verificationExchange && responseBody.leaseToken && responseBody.expiresAt) {
        await api.enclave.put(VERIFICATION_LEASE_KEY, JSON.stringify({
          token: String(responseBody.leaseToken),
          expiresAt: String(responseBody.expiresAt)
        }), userId);
        const key = transientKey("verification", verificationExchange[1]);
        if (key)
          await api.enclave.delete(key, userId);
        delete responseBody.leaseToken;
        responseBody.leaseAvailable = true;
      }
      if (method === "DELETE" && path === "/account") {
        await api.enclave.delete(ACCESS_TOKEN_KEY, userId);
        await api.enclave.delete(VERIFICATION_LEASE_KEY, userId);
      }
    } else if (result.status === 401 && accessToken) {
      await api.enclave.delete(ACCESS_TOKEN_KEY, userId);
      await api.enclave.delete(VERIFICATION_LEASE_KEY, userId);
    }
    result.body = JSON.stringify(result.status >= 200 && result.status < 300 ? responseBody : {
      success: false,
      error: [
        "CLIENT_VERIFICATION_REQUIRED",
        "VERIFICATION_PENDING",
        "LINK_PENDING",
        "CLIENT_API_SCHEMA_REQUIRED"
      ].includes(String(responseBody?.error || "")) ? String(responseBody.error) : "DATACAT_REQUEST_FAILED",
      verificationRequired: responseBody?.verificationRequired === true || responseBody?.securityCheckRequired === true,
      securityCheckRequired: responseBody?.securityCheckRequired === true,
      reason: safeErrorCode(responseBody?.error)
    });
  }
  return result;
}
function normalizeId(value) {
  return String(value || "").trim().toLowerCase();
}
function normalizeImportTimestamp(value) {
  const raw = String(value || "").trim();
  if (!raw)
    return "";
  const numeric = Number(raw);
  const milliseconds = Number.isFinite(numeric) ? Math.abs(numeric) < 10000000000 ? numeric * 1000 : numeric : Date.parse(raw);
  const date = new Date(milliseconds);
  return Number.isFinite(date.getTime()) ? date.toISOString() : "";
}
function datacatLink(character) {
  const datacat = character?.extensions?.datacat && typeof character.extensions.datacat === "object" ? character.extensions.datacat : null;
  if (!datacat)
    return null;
  const datacatCharacterId = normalizeId(datacat.datacatCharacterId ?? datacat.datacat_character_id ?? datacat.characterId ?? datacat.character_id);
  const lumiverseCharacterId = normalizeId(character?.id);
  if (!DATACAT_ID_PATTERN.test(datacatCharacterId) || !lumiverseCharacterId) {
    return null;
  }
  const name = String(character?.name || "").trim().slice(0, 240) || "Imported Datacat character";
  const importedAt = [
    datacat.importedAt,
    datacat.imported_at,
    character?.createdAt,
    character?.created_at,
    character?.updatedAt,
    character?.updated_at
  ].map(normalizeImportTimestamp).find(Boolean);
  return {
    datacatCharacterId,
    lumiverseCharacterId,
    name,
    ...importedAt ? { importedAt } : {}
  };
}
function importTimestamp(link) {
  const timestamp = Date.parse(String(link?.importedAt || ""));
  return Number.isFinite(timestamp) ? timestamp : 0;
}
async function scanLinks(userId) {
  const links = new Map;
  let offset = 0;
  let total = 0;
  do {
    const page = await api.characters.list({
      limit: PAGE_SIZE,
      offset,
      userId
    });
    const rows = Array.isArray(page?.data) ? page.data : [];
    total = Math.max(0, Number(page?.total) || 0);
    for (const character of rows) {
      const link = datacatLink(character);
      const existing = link ? links.get(link.datacatCharacterId) : null;
      if (link && (!existing || importTimestamp(link) > importTimestamp(existing))) {
        links.set(link.datacatCharacterId, link);
      }
    }
    offset += rows.length;
    if (rows.length === 0)
      break;
  } while (offset < total);
  const dirty = (cacheGenerationByUser.get(userId) ?? 0) !== (scanGenerations.get(userId) ?? 0);
  const result = {
    links: [...links.values()].sort((left, right) => importTimestamp(right) - importTimestamp(left)),
    total: links.size,
    scanned: offset,
    loadedAt: Date.now(),
    dirty
  };
  cacheByUser.set(userId, result);
  return result;
}
async function getLinks(userId, force = false) {
  const cached = cacheByUser.get(userId);
  if (!force && cached && !cached.dirty && Date.now() - cached.loadedAt < CACHE_TTL_MS) {
    return cached;
  }
  if (scanByUser.has(userId))
    return scanByUser.get(userId);
  scanGenerations.set(userId, cacheGenerationByUser.get(userId) ?? 0);
  const scan = scanLinks(userId).finally(() => {
    scanByUser.delete(userId);
    scanGenerations.delete(userId);
  });
  scanByUser.set(userId, scan);
  return scan;
}
var cacheGenerationByUser = new Map;
var scanGenerations = new Map;
var dirtyTargetsByUser = new Map;
function markLibraryDirty(userId, targetId) {
  const next = (cacheGenerationByUser.get(userId) ?? 0) + 1;
  cacheGenerationByUser.set(userId, next);
  const cached = cacheByUser.get(userId);
  if (cached)
    cached.dirty = true;
  if (targetId) {
    const targets = dirtyTargetsByUser.get(userId) ?? new Set;
    targets.add(targetId);
    dirtyTargetsByUser.set(userId, targets);
  }
}
for (const event of [
  "CHARACTER_CREATED",
  "CHARACTER_EDITED",
  "CHARACTER_DELETED",
  "CHARACTER_DUPLICATED"
]) {
  api.on(event, (character) => {
    const targetId = normalizeId(character?.id);
    for (const userId of cacheByUser.keys()) {
      markLibraryDirty(userId, targetId);
    }
  });
}
api.onFrontendMessage(async (payload, userId) => {
  if (payload?.type === "botbooru_request") {
    const requestId = String(payload.requestId || "");
    try {
      const result = await runBotbooruOperation(api, payload.op, payload.args, userId);
      api.sendToFrontend({ type: "botbooru_result", requestId, result }, userId);
    } catch (error) {
      api.sendToFrontend({
        type: "botbooru_error",
        requestId,
        error: String(error?.message || "BotBooru could not complete that request.")
      }, userId);
    }
    return;
  }
  if (payload?.type === "datacat_secure_state_request") {
    const requestId = String(payload.requestId || "");
    try {
      api.sendToFrontend({
        type: "datacat_secure_state_result",
        requestId,
        state: await datacatSecureState(userId)
      }, userId);
    } catch (error) {
      api.sendToFrontend({
        type: "datacat_secure_state_error",
        requestId,
        error: "Could not read Datacat connection state."
      }, userId);
    }
    return;
  }
  if (payload?.type === "datacat_clear_verification_request") {
    const requestId = String(payload.requestId || "");
    try {
      await api.enclave.delete(VERIFICATION_LEASE_KEY, userId);
      api.sendToFrontend({ type: "datacat_clear_verification_result", requestId }, userId);
    } catch (error) {
      api.sendToFrontend({
        type: "datacat_clear_verification_error",
        requestId,
        error: "Could not clear the Datacat security check."
      }, userId);
    }
    return;
  }
  if (payload?.type === "datacat_api_request") {
    const requestId = String(payload.requestId || "");
    try {
      api.sendToFrontend({
        type: "datacat_api_result",
        requestId,
        response: await runDatacatRequest(payload.request, userId)
      }, userId);
    } catch (error) {
      api.sendToFrontend({
        type: "datacat_api_error",
        requestId,
        error: "Datacat could not complete that request.",
        reason: transportFailureReason(error)
      }, userId);
    }
    return;
  }
  if (payload?.type === "datacat_toast") {
    const tone = ["success", "error", "info", "warning"].includes(payload.tone) ? payload.tone : "info";
    const message = String(payload.message || "").trim().slice(0, 500);
    const title = String(payload.title || "Datacat").trim().slice(0, 80);
    if (message && typeof api.toast?.[tone] === "function") {
      api.toast[tone](message, {
        title: title || "Datacat",
        duration: tone === "error" ? 8000 : 5000,
        userId
      });
    }
    return;
  }
  if (payload?.type === "datacat_character_link_request") {
    const requestId = String(payload.requestId || "");
    const lumiverseCharacterId = normalizeId(payload.lumiverseCharacterId);
    try {
      const character = lumiverseCharacterId ? await api.characters.get(lumiverseCharacterId, userId) : null;
      api.sendToFrontend({
        type: "datacat_character_link_result",
        requestId,
        link: datacatLink(character)
      }, userId);
    } catch (error) {
      api.sendToFrontend({
        type: "datacat_character_link_error",
        requestId,
        error: "Could not inspect the active Lumiverse character."
      }, userId);
    }
    return;
  }
  if (payload?.type !== "datacat_link_index_request")
    return;
  const requestId = String(payload.requestId || "");
  try {
    const result = await getLinks(userId, payload.force === true);
    api.sendToFrontend({
      type: "datacat_link_index_result",
      requestId,
      links: result.links,
      total: result.total,
      scanned: result.scanned
    }, userId);
  } catch (error) {
    api.sendToFrontend({
      type: "datacat_link_index_error",
      requestId,
      error: "Could not inspect the Lumiverse character library."
    }, userId);
  }
});
export {
  datacatLink,
  getLinks,
  scanLinks
};
