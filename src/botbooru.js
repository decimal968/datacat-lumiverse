// The BotBooru tab. Self-contained: it owns its markup, state and events, and
// borrows only the Lumiverse import helpers from the host.
import { renderRichText } from "./richtext.js";

const ORIGIN = "https://botbooru.com";
const NSFW_KEY = "datacat_client_v1:botbooru_nsfw";
const SORT_KEY = "datacat_client_v1:botbooru_sort";
const DENSITY_KEY = "datacat_client_v1:botbooru_density";
const SORTS = [
  ["latest", "Latest"],
  ["downloads", "Top downloads"],
  ["favorites", "Favorites"],
  ["views", "Views"],
  ["curated", "Curated"],
  ["random", "Random"],
];

const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const plain = (value) => String(value ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const count = (value) =>
  new Intl.NumberFormat("en", { notation: "compact" }).format(Number(value) || 0);
const tagNames = (post) =>
  (Array.isArray(post?.tags) ? post.tags : []).map((tag) => String(tag?.name ?? tag ?? "")).filter(Boolean);
// Housekeeping tags say little about the character, so cards show the others first.
const QUIET_TAG = /^(nsfw|sfw|ai|english|multiple_greetings|original_prose|origin_.+)$/i;
const cardTagNames = (post) => {
  const all = tagNames(post);
  return [...all.filter((name) => !QUIET_TAG.test(name)), ...all.filter((name) => QUIET_TAG.test(name) && !/^(nsfw|sfw)$/i.test(name))]
    .slice(0, 2)
    .map((name) => name.replace(/_/g, " "));
};
const thumb = (post) =>
  post.filename
    ? `${ORIGIN}/images/preview/480/${encodeURIComponent(post.filename)}?v=${Number(post.card_image_revision) || 1}`
    : "";

export const BOTBOORU_STYLE = `
  .dcv1-root[data-botbooru="true"] > :is(.dcv1-search-row, .dcv1-filter-chips, .dcv1-scroll, .dcv1-account-footer),
  .dcv1-root[data-botbooru="true"] :is([data-tags-toggle], [data-refresh]) { display: none !important; }
  .dcv1-root[data-botbooru="true"] [data-close-drawer] { margin-left: auto; }
  .bbx { position: relative; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
  .bbx[hidden], .bbx [hidden] { display: none !important; }
  .bbx-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px; border-bottom: 1px solid var(--dc-border); }
  .bbx-bar .dcv1-search { flex: 1 1 100%; padding-right: 12px; }
  .bbx-chips { flex: 1 1 100%; display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
  .bbx-chips::-webkit-scrollbar { display: none; }
  .bbx-chip { flex: none; min-height: 28px; padding: 0 11px; border: 1px solid var(--dc-border); border-radius: 999px; background: var(--dc-panel-2); color: var(--dc-muted); font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; }
  .bbx-chip[data-active="true"] { border-color: var(--dc-accent); color: var(--dc-accent); background: color-mix(in srgb, var(--dc-accent) 16%, transparent); }
  .bbx-bar [data-bb-account] { margin-left: auto; }
  .bbx-login { display: grid; gap: 6px; padding: 8px; border-bottom: 1px solid var(--dc-border); font-size: 12px; color: var(--dc-muted); }
  .bbx-login .dcv1-search { padding-right: 12px; }
  .bbx-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
  .bbx-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(158px, 1fr)); gap: 13px 9px; padding: 9px; }
  .bbx-grid[data-density="compact"] { grid-template-columns: repeat(auto-fill, minmax(108px, 1fr)); gap: 9px 6px; }
  .bbx-grid[data-density="compact"] :is(.bbx-tagline, .bbx-card-tags, .bbx-token) { display: none; }
  .bbx-card { min-width: 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .bbx-thumb { position: relative; display: block; }
  .bbx-card img, .bbx-card .bbx-noimg { display: block; width: 100%; aspect-ratio: 3 / 4; object-fit: cover; border-radius: 11px; background: var(--dc-panel-2); }
  .bbx-badge { position: absolute; top: 6px; left: 6px; padding: 1px 6px; border-radius: 6px; background: rgba(0, 0, 0, .7); color: #ff9da8; font-size: 10px; font-weight: 700; letter-spacing: .03em; }
  .bbx-card strong { display: block; margin-top: 5px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 13px; }
  .bbx-tagline { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; margin-top: 2px; color: var(--dc-muted); font-size: 11px; line-height: 1.35; overflow-wrap: anywhere; }
  .bbx-token { position: absolute; right: 6px; bottom: 6px; padding: 1px 6px; border-radius: 6px; background: rgba(0, 0, 0, .7); color: #fff; font-size: 10px; font-weight: 600; }
  .bbx-card-tags { display: flex; gap: 4px; margin-top: 5px; min-width: 0; overflow: hidden; }
  .bbx-card-tags em:first-child { flex-shrink: 0; max-width: 70%; }
  .bbx-card-tags em { flex: 0 1 auto; min-width: 0; max-width: 100%; padding: 1px 7px; overflow: hidden; border: 1px solid rgba(255, 255, 255, .12); border-radius: 999px; background: rgba(255, 255, 255, .05); color: rgba(236, 229, 241, .78); font-size: 10px; font-style: normal; font-weight: 600; white-space: nowrap; text-overflow: ellipsis; }
  .bbx-card small { display: block; margin-top: 4px; color: var(--dc-muted); font-size: 11px; }
  .bbx-card[data-added="true"] img { box-shadow: 0 0 0 2px rgba(93, 214, 153, .7); }
  .bbx-more { display: block; margin: 4px auto 14px; }
  .bbx-sentinel { height: 1px; }
  .bbx-lightbox { position: absolute; inset: 0; z-index: 10; display: flex; align-items: center; justify-content: center; padding: 12px; background: rgba(0, 0, 0, .9); cursor: zoom-out; }
  .bbx-lightbox img { max-width: 100%; max-height: 100%; object-fit: contain; border-radius: 10px; }
  .bbx-sheet { position: absolute; inset: 0; z-index: 5; display: flex; flex-direction: column; background: var(--dc-bg); }
  .bbx-sheet-head, .bbx-sheet-foot { display: flex; align-items: center; gap: 8px; padding: 8px; }
  .bbx-sheet-head { border-bottom: 1px solid var(--dc-border); }
  .bbx-sheet-head a { display: inline-flex; align-items: center; text-decoration: none; }
  .bbx-sheet-head strong { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .bbx-sheet-foot { border-top: 1px solid var(--dc-border); flex-wrap: wrap; font-size: 12px; }
  .bbx-sheet-body { flex: 1; min-height: 0; overflow-y: auto; padding: 10px; font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
  .bbx-sheet-body > img { display: block; max-width: min(100%, 260px); margin: 0 auto 10px; border-radius: 11px; cursor: zoom-in; }
  .bbx-sheet-body h4 { margin: 14px 0 4px; font-size: 13px; }
  .bbx-sheet-body p { margin: 0; white-space: pre-wrap; }
  .bbx-sheet-body summary { cursor: pointer; margin-top: 14px; font-weight: 600; }
  .bbx-sheet-body .dcv1-rich { max-width: none; font-size: 14px; }
  .bbx-sheet-body .dcv1-rich h2, .bbx-sheet-body .dcv1-rich h3, .bbx-sheet-body .dcv1-rich h4 { margin: 1em 0 .4em; }
  .bbx-sheet-body .dcv1-rich p { margin: 0 0 1em; white-space: normal; }
  .bbx-tags { display: flex; flex-wrap: wrap; gap: 5px; }
`;

export function createBotbooruPanel({ root, request, ensureTransport, importer }) {
  const panel = document.createElement("div");
  panel.className = "bbx";
  panel.hidden = true;
  panel.innerHTML = `
    <div class="bbx-bar">
      <input class="dcv1-search" type="search" data-bb-search placeholder="Search names or tags, -tag to exclude" aria-label="Search BotBooru" autocomplete="off">
      <div class="bbx-chips" role="group" aria-label="Sort BotBooru">
        ${SORTS.map(([value, label]) => `<button class="bbx-chip" type="button" data-bb-sort="${value}" aria-pressed="false">${label}</button>`).join("")}
      </div>
      <button class="bbx-chip" type="button" data-bb-nsfw aria-pressed="false" hidden>NSFW</button>
      <button class="bbx-chip" type="button" data-bb-density aria-pressed="false">Compact</button>
      <button class="dcv1-button" type="button" data-bb-account>Log in</button>
    </div>
    <div class="bbx-login" data-bb-login hidden>
      <span>Log in to see NSFW cards. Your BotBooru account also needs NSFW turned on. Your password is not saved.</span>
      <input class="dcv1-search" data-bb-user placeholder="Username" autocomplete="username" aria-label="BotBooru username">
      <input class="dcv1-search" data-bb-pass type="password" placeholder="Password" autocomplete="current-password" aria-label="BotBooru password">
      <button class="dcv1-button" data-primary type="button" data-bb-submit>Log in to BotBooru</button>
      <span data-bb-login-error role="alert"></span>
    </div>
    <div class="bbx-scroll">
      <div class="bbx-grid" data-bb-grid></div>
      <div class="dcv1-empty" data-bb-status role="status" hidden></div>
      <button class="dcv1-button bbx-more" type="button" data-bb-more hidden>Try again</button>
      <div class="bbx-sentinel" data-bb-sentinel aria-hidden="true"></div>
    </div>
    <div class="bbx-sheet" data-bb-sheet hidden></div>
    <div class="bbx-lightbox" data-bb-lightbox hidden><img alt="" referrerpolicy="no-referrer"></div>
  `;
  root.querySelector("[data-catalog-scroll]").before(panel);

  const $ = (selector) => panel.querySelector(selector);
  const grid = $("[data-bb-grid]");
  const status = $("[data-bb-status]");
  const more = $("[data-bb-more]");
  const sheet = $("[data-bb-sheet]");
  const loginBox = $("[data-bb-login]");

  const scroller = $(".bbx-scroll");
  const sentinel = $("[data-bb-sentinel]");
  const lightbox = $("[data-bb-lightbox]");

  let posts = [];
  let offset = 0;
  let serial = 0;
  let started = false;
  let loading = false;
  let hasMore = false;
  let failed = false;
  let loggedIn = false;
  let nsfw = false;
  let sort = "latest";
  let compact = false;
  let selected = null;
  let card = null;
  let message = "";
  let busy = false;
  let timer = 0;
  let notesOpen = true; // creator notes fold, kept across re-renders of the sheet
  let textOpen = null; // card text fold; null means "open only if there are no notes"
  const added = new Map(); // post id -> Lumiverse character id
  const noImage = new Set(); // imported, but the avatar upload failed
  try {
    nsfw = localStorage.getItem(NSFW_KEY) === "1";
    const savedSort = localStorage.getItem(SORT_KEY);
    if (SORTS.some(([value]) => value === savedSort)) sort = savedSort;
    compact = localStorage.getItem(DENSITY_KEY) === "compact";
  } catch (_) {}
  const remember = (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch (_) {}
  };

  function syncControls() {
    $("[data-bb-account]").textContent = loggedIn ? "Log out" : "Log in";
    const nsfwChip = $("[data-bb-nsfw]");
    nsfwChip.hidden = !loggedIn;
    nsfwChip.dataset.active = String(loggedIn && nsfw);
    nsfwChip.setAttribute("aria-pressed", String(loggedIn && nsfw));
    const densityChip = $("[data-bb-density]");
    densityChip.dataset.active = String(compact);
    densityChip.setAttribute("aria-pressed", String(compact));
    grid.dataset.density = compact ? "compact" : "comfy";
    for (const chip of panel.querySelectorAll("[data-bb-sort]")) {
      const active = chip.dataset.bbSort === sort;
      chip.dataset.active = String(active);
      chip.setAttribute("aria-pressed", String(active));
    }
  }
  const syncAccount = syncControls;

  function cardHtml(post) {
    const image = thumb(post);
    const id = String(post.id);
    const nsfwCard = tagNames(post).some((name) => name.toLowerCase() === "nsfw");
    const tags = cardTagNames(post);
    const tagline = plain(post.tagline);
    return `<button class="bbx-card" type="button" data-bb-open="${esc(id)}" data-added="${added.has(id)}">
      <span class="bbx-thumb">
        ${image ? `<img src="${esc(image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="bbx-noimg"></span>`}
        ${nsfwCard ? `<span class="bbx-badge">NSFW</span>` : ""}
        ${Number(post.token_count) ? `<span class="bbx-token">${count(post.token_count)} tokens</span>` : ""}
      </span>
      <strong>${esc(post.character_name || `Card ${id}`)}</strong>
      ${tagline ? `<span class="bbx-tagline">${esc(tagline)}</span>` : ""}
      ${tags.length ? `<span class="bbx-card-tags">${tags.map((name) => `<em title="${esc(name)}">${esc(name)}</em>`).join("")}</span>` : ""}
      <small>${count(post.downloads)} downloads${added.has(id) ? " · added" : ""}</small>
    </button>`;
  }

  function renderGrid() {
    grid.innerHTML = posts.map(cardHtml).join("");
  }

  // Appending leaves the existing cards (and their loaded images) untouched.
  function appendGrid(fresh) {
    grid.insertAdjacentHTML("beforeend", fresh.map(cardHtml).join(""));
  }

  async function load(reset) {
    if (loading && !reset) return;
    const current = ++serial;
    loading = true;
    failed = false;
    if (reset) {
      posts = [];
      offset = 0;
      hasMore = false;
      renderGrid();
      scroller.scrollTop = 0;
    }
    more.hidden = true;
    status.hidden = false;
    status.textContent = "Loading BotBooru…";
    try {
      const result = await request("search", {
        q: $("[data-bb-search]").value,
        sort,
        nsfw: loggedIn && nsfw,
        offset,
      });
      if (current !== serial) return;
      offset += result.posts.length;
      const seen = new Set(posts.map((post) => post.id));
      const fresh = result.posts.filter((post) => !seen.has(post.id));
      posts.push(...fresh);
      appendGrid(fresh);
      status.hidden = posts.length > 0;
      status.textContent = "No cards found. Try another name or tag.";
      hasMore = result.posts.length > 0 && offset < result.total;
    } catch (error) {
      if (current !== serial) return;
      failed = true;
      status.textContent = error.message;
      more.hidden = false;
      // A 401 logs out on the backend, so re-read the state.
      loggedIn = Boolean((await request("state").catch(() => null))?.loggedIn);
      syncControls();
    } finally {
      if (current === serial) {
        loading = false;
        // The observer only reports changes, so a sentinel that is still in view
        // after a page lands (a tall screen, a short page) needs a fresh look.
        if (hasMore && !failed) {
          scrollObserver.unobserve(sentinel);
          scrollObserver.observe(sentinel);
        }
      }
    }
  }

  const scrollObserver = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      if (started && hasMore && !loading && !failed) void load(false);
    },
    { root: scroller, rootMargin: "700px 0px" },
  );
  scrollObserver.observe(sentinel);
  syncControls();

  function renderSheet() {
    if (!selected) {
      sheet.hidden = true;
      return;
    }
    const id = String(selected.id);
    const data = card?.data;
    const section = (title, text) => (text ? `<h4>${title}</h4><p>${esc(text)}</p>` : "");
    const notes = data ? renderRichText(data.creator_notes, { origin: ORIGIN }).html : "";
    const scrollTop = sheet.querySelector(".bbx-sheet-body")?.scrollTop || 0;
    const bookSize = card ? importer.bookSize(card) : 0;
    const action = noImage.has(id)
      ? `<button class="dcv1-button" data-primary type="button" data-bb-retry>Upload image</button>`
      : added.has(id)
        ? `<button class="dcv1-button" data-primary type="button" data-bb-view>View in Lumiverse</button>`
        : `<button class="dcv1-button" data-primary type="button" data-bb-import>${busy ? "Importing…" : "Import to Lumiverse"}</button>`;
    sheet.hidden = false;
    sheet.innerHTML = `
      <div class="bbx-sheet-head">
        <button class="dcv1-button" type="button" data-bb-back>Back</button>
        <strong>${esc(selected.character_name || data?.name || `Card ${id}`)}</strong>
        <a class="dcv1-button" href="${ORIGIN}/post/${encodeURIComponent(id)}" target="_blank" rel="noopener noreferrer">BotBooru</a>
      </div>
      <div class="bbx-sheet-body">
        ${thumb(selected) ? `<img src="${esc(thumb(selected))}" data-lightbox-src="${esc(thumb(selected))}" alt="" referrerpolicy="no-referrer">` : ""}
        <p>${esc(plain(selected.tagline))}</p>
        <div class="bbx-tags">${(selected.tags || [])
          .map((tag) => tag?.name || tag)
          .map((name) => `<button class="dcv1-button" type="button" data-bb-tag="${esc(name)}">${esc(name)}</button>`)
          .join("")}</div>
        ${
          data
            ? [
                // Creator notes are what the BotBooru page leads with, and they carry
                // the images and formatting, so render them through the same
                // sanitising renderer the Datacat view uses. The raw card fields
                // follow in a fold, open by default only when there are no notes.
                notes
                  ? `<details data-bb-notes${notesOpen ? " open" : ""}><summary>Creator notes</summary><div class="dcv1-rich">${notes}</div></details>`
                  : "",
                `<details data-bb-text${textOpen ?? !notes ? " open" : ""}><summary>Card text</summary>`,
                section("Description", data.description),
                section("Personality", data.personality),
                section("Scenario", data.scenario),
                section("First message", data.first_mes),
                data.alternate_greetings?.length ? `<h4>Alternate greetings</h4><p>${data.alternate_greetings.length} included</p>` : "",
                bookSize ? `<h4>Lorebook</h4><p>${bookSize} entries</p>` : "",
                `</details>`,
              ].join("")
            : `<p>${card === false ? "Could not load the card text." : "Loading card…"}</p>`
        }
      </div>
      <div class="bbx-sheet-foot">${action}<span role="status">${esc(message)}</span></div>
    `;
    // Every state change re-renders the sheet; keep the reader where they were.
    const body = sheet.querySelector(".bbx-sheet-body");
    if (sheet.dataset.id === id) body.scrollTop = scrollTop;
    sheet.dataset.id = id;
    sheet.querySelector("[data-bb-import], [data-bb-retry]")?.toggleAttribute("disabled", busy);
  }

  async function open(id) {
    selected = posts.find((post) => String(post.id) === id) || null;
    if (!selected) return;
    const opened = selected;
    card = null;
    message = "";
    notesOpen = true;
    textOpen = null;
    renderSheet();
    try {
      const result = await request("card", { id });
      if (selected !== opened) return;
      card = result.card;
    } catch (error) {
      if (selected !== opened) return;
      card = false;
      message = error.message;
    }
    renderSheet();
  }

  async function imageFile(id, name) {
    const { body } = await request("image", { id });
    const bytes =
      body instanceof Uint8Array
        ? body
        : Uint8Array.from(atob(String(body || "")), (c) => c.charCodeAt(0));
    if (!bytes.length) throw new Error("BotBooru sent an empty image.");
    const safe = String(name).replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 80) || "character";
    return new File([bytes], `${safe}.png`, { type: "image/png" });
  }

  async function runImport(retry) {
    if (busy || !selected) return;
    const post = selected;
    const id = String(post.id);
    const name = post.character_name || `Card ${id}`;
    busy = true;
    message = "";
    renderSheet();
    let note = "";
    try {
      if (retry) {
        await importer.uploadAvatar(added.get(id), await imageFile(id, name));
      } else {
        // Re-check the library so a second device or tab can't cause duplicates.
        const { links } = await request("links");
        if (links[id]) {
          added.set(id, links[id]);
          note = "Already in Lumiverse.";
          return;
        }
        const fresh = structuredClone(card || (await request("card", { id })).card);
        const characterId = await importer.create(fresh, post);
        added.set(id, characterId);
        noImage.add(id);
        const lorebook = await importer.linkBook(characterId, fresh);
        await importer.uploadAvatar(characterId, await imageFile(id, name));
        note = lorebook;
      }
      noImage.delete(id);
      note = note || "Imported.";
    } catch (error) {
      note = noImage.has(id)
        ? `Added without its image. ${error.message}`
        : `Import failed. ${error.message}`;
    } finally {
      busy = false;
      renderGrid();
      if (selected === post) message = note;
      renderSheet();
    }
  }

  async function login() {
    const password = $("[data-bb-pass]");
    const error = $("[data-bb-login-error]");
    error.textContent = "Logging in…";
    try {
      await request("login", { username: $("[data-bb-user]").value.trim(), password: password.value });
      password.value = "";
      error.textContent = "";
      loginBox.hidden = true;
      loggedIn = true;
      syncAccount();
      void load(true);
    } catch (failure) {
      error.textContent = failure.message;
    }
  }

  function showImage(url) {
    lightbox.querySelector("img").src = url;
    lightbox.hidden = false;
  }
  function hideImage() {
    lightbox.hidden = true;
    lightbox.querySelector("img").removeAttribute("src");
  }

  panel.addEventListener("click", async (event) => {
    if (!lightbox.hidden) return hideImage();
    const zoom = event.target.closest("img[data-lightbox-src]");
    if (zoom && sheet.contains(zoom)) return showImage(zoom.dataset.lightboxSrc);
    const target = event.target.closest("button");
    if (!target) return;
    if (target.matches("[data-bb-open]")) void open(target.dataset.bbOpen);
    else if (target.matches("button[data-bb-sort]")) {
      if (sort === target.dataset.bbSort) return;
      sort = target.dataset.bbSort;
      remember(SORT_KEY, sort);
      syncControls();
      void load(true);
    } else if (target.matches("[data-bb-nsfw]")) {
      nsfw = !nsfw;
      remember(NSFW_KEY, nsfw ? "1" : "0");
      syncControls();
      void load(true);
    } else if (target.matches("[data-bb-density]")) {
      compact = !compact;
      remember(DENSITY_KEY, compact ? "compact" : "comfy");
      syncControls();
    }
    else if (target.matches("[data-bb-back]")) {
      selected = null;
      renderSheet();
    } else if (target.matches("[data-bb-import]")) void runImport(false);
    else if (target.matches("[data-bb-retry]")) void runImport(true);
    else if (target.matches("[data-bb-view]")) importer.view(added.get(String(selected.id)));
    else if (target.matches("[data-bb-more]")) void load(false);
    else if (target.matches("[data-bb-submit]")) void login();
    else if (target.matches("[data-bb-tag]")) {
      $("[data-bb-search]").value = target.dataset.bbTag;
      selected = null;
      renderSheet();
      void load(true);
    } else if (target.matches("[data-bb-account]")) {
      if (!loggedIn) loginBox.hidden = !loginBox.hidden;
      else {
        await request("logout").catch(() => {});
        loggedIn = false;
        syncAccount();
        void load(true);
      }
    }
  });
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.matches("[data-bb-pass]")) void login();
    if (event.key === "Escape" && !lightbox.hidden) {
      event.stopPropagation();
      hideImage();
    } else if (event.key === "Escape" && selected) {
      event.stopPropagation();
      selected = null;
      renderSheet();
    }
  });
  // "toggle" does not bubble, so listen in the capture phase.
  panel.addEventListener(
    "toggle",
    (event) => {
      if (event.target.matches("[data-bb-notes]")) notesOpen = event.target.open;
      else if (event.target.matches("[data-bb-text]")) textOpen = event.target.open;
    },
    true,
  );
  panel.addEventListener("input", (event) => {
    if (!event.target.matches("[data-bb-search]")) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void load(true), 400);
  });
  async function refreshLinks() {
    try {
      const { links } = await request("links");
      for (const id of added.keys()) {
        if (links[id]) continue;
        added.delete(id);
        noImage.delete(id);
      }
      for (const [id, characterId] of Object.entries(links)) added.set(id, characterId);
      renderGrid();
      renderSheet();
    } catch (_) {}
  }

  async function start() {
    started = true;
    try {
      if (!(await ensureTransport())) throw new Error("Allow network access for this extension to use BotBooru.");
      loggedIn = Boolean((await request("state")).loggedIn);
      syncAccount();
      void refreshLinks();
      await load(true);
    } catch (error) {
      started = false;
      status.hidden = false;
      status.textContent = error.message;
    }
  }

  return {
    setActive(active) {
      root.dataset.botbooru = String(active);
      if (panel.hidden === !active) return;
      panel.hidden = !active;
      if (!active) return;
      if (!started) void start();
      else void refreshLinks();
    },
    destroy() {
      scrollObserver.disconnect();
      window.clearTimeout(timer);
      serial += 1;
      panel.remove();
    },
  };
}
