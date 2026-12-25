(() => {
  const DATA_URL = "./data/listings.json";
  const SUPABASE_URL = "https://mnlnfzryteiywlybdadn.supabase.co";
  const SUPABASE_KEY = "sb_publishable_OMwstZOO44DVyQz7-L-bAA_QySGX8YT";
  const SITE_SLUG = "jess-dave";
  const FEEDBACK_URL = `${SUPABASE_URL}/rest/v1/listing_feedback`;
  const WEEKLY_URL = `${SUPABASE_URL}/rest/v1/weekly_search_notes`;
  const FALLBACK_SRC =
    "data:image/svg+xml," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480">
        <rect width="640" height="480" fill="#e7dccb"/>
        <rect x="210" y="150" width="220" height="160" rx="12" fill="#d3c3ad"/>
        <path d="M250 250l50-50 40 40 30-24 70 70H250z" fill="#b9a58c"/>
        <circle cx="280" cy="200" r="16" fill="#b9a58c"/>
        <text x="320" y="360" text-anchor="middle" font-family="sans-serif" font-size="22" fill="#6d6256">Photo unavailable</text>
      </svg>`
    );

  const HIDE_REASONS = [
    "School / ABA concern",
    "No basement",
    "No 1st-floor en-suite",
    "Backyard too small",
    "Not brick or stone",
    "Over budget / too pricey",
    "Location / too far",
    "Needs too much work",
    "Layout / other",
  ];

  const WATCH_WORDS = ["septic", "french drain", "flood", "pond", "pool"];

  const state = {
    data: null,
    listings: [],
    tab: "matches",
    sort: "best",
    hideTarget: null,
    hideReasons: new Set(),
    lightbox: null,
    weeklyNote: "",
    weeklyUpdatedAt: "",
    weeklyDirty: false,
    remoteReady: false,
  };

  const els = {
    listings: document.getElementById("listings"),
    generated: document.getElementById("generated-line"),
    locations: document.getElementById("locations-line"),
    criteria: document.getElementById("criteria-line"),
    schoolToggle: document.getElementById("school-toggle"),
    schoolBody: document.getElementById("school-body"),
    comingSoon: document.getElementById("coming-soon"),
    inventory: document.getElementById("inventory-note"),
    sort: document.getElementById("sort-select"),
    alsoBody: document.getElementById("also-considered-body"),
    method: document.getElementById("method-note"),
    loadError: document.getElementById("load-error"),
    syncStatus: document.getElementById("sync-status"),
    weeklyToggle: document.getElementById("weekly-toggle"),
    weeklyBody: document.getElementById("weekly-body"),
    weeklyNote: document.getElementById("weekly-note"),
    weeklySave: document.getElementById("weekly-save"),
    weeklySaved: document.getElementById("weekly-saved"),
    toast: document.getElementById("toast"),
    lightbox: document.getElementById("lightbox"),
    lightboxTitle: document.getElementById("lightbox-title"),
    lightboxKicker: document.getElementById("lightbox-kicker"),
    lightboxImage: document.getElementById("lightbox-image"),
    lightboxIndex: document.getElementById("lightbox-index"),
    lightboxFilm: document.getElementById("lightbox-filmstrip"),
    lightboxListing: document.getElementById("lightbox-listing"),
    lightboxClose: document.getElementById("lightbox-close"),
    lightboxPrev: document.getElementById("lightbox-prev"),
    lightboxNext: document.getElementById("lightbox-next"),
    lightboxStage: document.getElementById("lightbox-stage"),
    hideSheet: document.getElementById("hide-sheet"),
    hideBackdrop: document.getElementById("hide-backdrop"),
    hideAddress: document.getElementById("hide-address"),
    hideNote: document.getElementById("hide-note"),
    reasonChips: document.getElementById("reason-chips"),
    hideCancel: document.getElementById("hide-cancel"),
    hideSave: document.getElementById("hide-save"),
  };

  function money(n) {
    return Number(n).toLocaleString("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0,
    });
  }

  function hoaLabel(listing) {
    if (!listing.hoa_monthly) return "No HOA";
    return `$${listing.hoa_monthly}/mo`;
  }

  function parseLotAcres(lot) {
    const match = String(lot || "").match(/([\d.]+)\s*acre/i);
    return match ? Number(match[1]) : 0;
  }

  function startsYes(value) {
    return /^(YES|LIKELY YES)/i.test(String(value || "").trim());
  }

  function basementYes(listing) {
    return /^YES/i.test(String(listing.basement || "").trim());
  }

  function backyardNice(listing) {
    const acres = parseLotAcres(listing.lot_size);
    return acres >= 0.4 || /acre|yard|wooded|fenced|pond/i.test(listing.backyard_notes || "");
  }

  function fitScore(listing) {
    let score = 0;
    if (listing.group === "matches") score += 40;
    if (basementYes(listing)) score += 25;
    if (startsYes(listing.first_floor_ensuite)) score += 25;
    else if (/PARTIAL|UNCONFIRMED/i.test(listing.first_floor_ensuite || "")) score += 8;
    if (listing.has_brick_stone) score += 10;
    if (backyardNice(listing)) score += 8;
    if (listing.price >= 625000 && listing.price <= 850000) score += 6;
    score += Math.min(parseLotAcres(listing.lot_size), 3);
    return score;
  }

  function emptyPref() {
    return { favorite: false, hidden: false, reasons: [], note: "", updated_at: "" };
  }

  function loadPref(id) {
    try {
      const raw = localStorage.getItem(id);
      if (!raw) return emptyPref();
      const parsed = JSON.parse(raw);
      return {
        favorite: Boolean(parsed.favorite),
        hidden: Boolean(parsed.hidden),
        reasons: Array.isArray(parsed.reasons) ? parsed.reasons : [],
        note: typeof parsed.note === "string" ? parsed.note : "",
        updated_at: typeof parsed.updated_at === "string" ? parsed.updated_at : "",
      };
    } catch (err) {
      console.warn("Could not read saved preference for", id, err);
      return emptyPref();
    }
  }

  function savePref(id, pref) {
    localStorage.setItem(
      id,
      JSON.stringify({
        favorite: Boolean(pref.favorite),
        hidden: Boolean(pref.hidden),
        reasons: Array.isArray(pref.reasons) ? pref.reasons : [],
        note: typeof pref.note === "string" ? pref.note : "",
        updated_at: pref.updated_at || new Date().toISOString(),
      })
    );
  }

  function prefFor(listing) {
    return loadPref(listing.id);
  }

  function hasLocalEntry(id) {
    return localStorage.getItem(id) != null;
  }

  function hasMeaningfulPref(pref) {
    return Boolean(
      pref.favorite ||
        pref.hidden ||
        (Array.isArray(pref.reasons) && pref.reasons.length) ||
        (pref.note && pref.note.trim())
    );
  }

  function prefFromRow(row) {
    const status = row && row.status;
    return {
      favorite: status === "favorite",
      hidden: status === "not_interested",
      reasons: Array.isArray(row && row.reasons) ? row.reasons : [],
      note: row && typeof row.note === "string" ? row.note : "",
      updated_at: row && typeof row.updated_at === "string" ? row.updated_at : "",
    };
  }

  function rowFromPref(id, pref) {
    let status = "none";
    if (pref.hidden) status = "not_interested";
    else if (pref.favorite) status = "favorite";
    return {
      site_slug: SITE_SLUG,
      listing_id: id,
      status,
      reasons: Array.isArray(pref.reasons) ? pref.reasons : [],
      note: typeof pref.note === "string" ? pref.note : "",
      updated_at: new Date().toISOString(),
    };
  }

  function supabaseHeaders(extra) {
    return {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      "Content-Type": "application/json",
      ...(extra || {}),
    };
  }

  function setSyncStatus(message, kind) {
    if (!els.syncStatus) return;
    els.syncStatus.textContent = message;
    els.syncStatus.classList.toggle("is-offline", kind === "offline");
    els.syncStatus.classList.toggle("is-error", kind === "error");
  }

  function isOfflineError(err) {
    return !navigator.onLine || (err && (err.name === "TypeError" || /Failed to fetch|NetworkError|offline/i.test(String(err.message || err))));
  }

  async function supabaseRequest(url, options) {
    const response = await fetch(url, options);
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Supabase ${response.status}${detail ? `: ${detail}` : ""}`);
    }
    if (response.status === 204) return null;
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  async function fetchListingFeedback() {
    return (
      (await supabaseRequest(
        `${FEEDBACK_URL}?site_slug=eq.${encodeURIComponent(SITE_SLUG)}&select=*`,
        { headers: supabaseHeaders() }
      )) || []
    );
  }

  async function upsertListingFeedback(id, pref) {
    const row = rowFromPref(id, pref);
    const saved = await supabaseRequest(`${FEEDBACK_URL}?on_conflict=site_slug,listing_id`, {
      method: "POST",
      headers: supabaseHeaders({
        Prefer: "resolution=merge-duplicates,return=representation",
      }),
      body: JSON.stringify(row),
    });
    const record = Array.isArray(saved) ? saved[0] : saved;
    if (record && record.updated_at) {
      savePref(id, { ...pref, updated_at: record.updated_at });
    } else {
      savePref(id, { ...pref, updated_at: row.updated_at });
    }
    return record;
  }

  async function fetchWeeklyNotes() {
    const rows =
      (await supabaseRequest(
        `${WEEKLY_URL}?site_slug=eq.${encodeURIComponent(SITE_SLUG)}&select=*`,
        { headers: supabaseHeaders() }
      )) || [];
    return rows[0] || { site_slug: SITE_SLUG, note: "", updated_at: "" };
  }

  async function upsertWeeklyNotes(note) {
    const payload = {
      site_slug: SITE_SLUG,
      note,
      updated_at: new Date().toISOString(),
    };
    const saved = await supabaseRequest(`${WEEKLY_URL}?on_conflict=site_slug`, {
      method: "POST",
      headers: supabaseHeaders({
        Prefer: "resolution=merge-duplicates,return=representation",
      }),
      body: JSON.stringify(payload),
    });
    return Array.isArray(saved) ? saved[0] : saved;
  }

  function formatUpdatedAt(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  function renderWeeklyNotes(row, { preserveDraft } = {}) {
    const note = row && typeof row.note === "string" ? row.note : "";
    const updatedAt = row && row.updated_at ? row.updated_at : "";
    state.weeklyNote = note;
    state.weeklyUpdatedAt = updatedAt;
    if (!preserveDraft || !state.weeklyDirty) {
      els.weeklyNote.value = note;
      state.weeklyDirty = false;
    }
    if (updatedAt) {
      els.weeklySaved.hidden = false;
      els.weeklySaved.textContent = note
        ? `Saved for weekly checks · last updated ${formatUpdatedAt(updatedAt)}`
        : `Ready for weekly checks · last updated ${formatUpdatedAt(updatedAt)}`;
    } else {
      els.weeklySaved.hidden = true;
      els.weeklySaved.textContent = "";
    }
  }

  async function persistPref(id, pref, successMessage) {
    const stamped = { ...pref, updated_at: new Date().toISOString() };
    savePref(id, stamped);
    render();
    try {
      await upsertListingFeedback(id, stamped);
      setSyncStatus("Saved");
      showToast(successMessage || "Saved");
    } catch (err) {
      console.warn("Could not sync listing feedback", err);
      if (isOfflineError(err)) {
        setSyncStatus("Saved on this phone", "offline");
        showToast("Saved on this phone — will sync when you're back online");
      } else {
        setSyncStatus("Could not sync", "error");
        showToast("Saved on this phone — sync failed, will retry");
      }
    }
  }

  async function reconcileRemoteFeedback() {
    const rows = await fetchListingFeedback();
    const remoteById = new Map(rows.map((row) => [row.listing_id, row]));
    const uploads = [];

    state.listings.forEach((listing) => {
      const id = listing.id;
      const local = loadPref(id);
      const remote = remoteById.get(id);
      if (!remote) {
        if (hasLocalEntry(id) && hasMeaningfulPref(local)) uploads.push({ id, pref: local });
        return;
      }
      const localTime = Date.parse(local.updated_at || "") || 0;
      const remoteTime = Date.parse(remote.updated_at || "") || 0;
      if (hasLocalEntry(id) && local.updated_at && localTime > remoteTime + 500) {
        uploads.push({ id, pref: local });
        return;
      }
      savePref(id, prefFromRow(remote));
    });

    for (const item of uploads) {
      await upsertListingFeedback(item.id, item.pref);
    }

    state.remoteReady = true;
    render();
    setSyncStatus(uploads.length ? "Saved" : "Synced");
  }

  async function refreshFromSupabase({ preserveWeeklyDraft } = {}) {
    try {
      await reconcileRemoteFeedback();
      const weekly = await fetchWeeklyNotes();
      renderWeeklyNotes(weekly, { preserveDraft: preserveWeeklyDraft });
    } catch (err) {
      console.warn("Could not refresh from Supabase", err);
      if (isOfflineError(err)) {
        setSyncStatus("Saved on this phone", "offline");
      } else {
        setSyncStatus("Could not sync", "error");
      }
    }
  }

  function localPhotoSrc(listing, index) {
    return `./photos/${listing.id}/${String(index + 1).padStart(2, "0")}.jpg`;
  }

  function listedLocalPhotoSrc(listing, index) {
    const local = listing.local_photos || [];
    return local[index] ? `./${String(local[index]).replace(/^\.\//, "")}` : "";
  }

  function photoSrc(listing, index) {
    return localPhotoSrc(listing, index);
  }

  function photoImgAttrs(listing, index) {
    const remote = (listing.photo_urls || [])[index] || "";
    const local = localPhotoSrc(listing, index);
    const listed = listedLocalPhotoSrc(listing, index);
    return `src="${escapeHtml(photoSrc(listing, index))}" data-remote-src="${escapeHtml(remote)}" data-local-src="${escapeHtml(local)}" data-listed-local-src="${escapeHtml(listed)}" loading="lazy"`;
  }

  function srcMatches(img, candidate) {
    if (!candidate) return false;
    try {
      return img.src === new URL(candidate, window.location.href).href;
    } catch (err) {
      return img.getAttribute("src") === candidate;
    }
  }

  function applyImageFallback(img) {
    img.addEventListener("error", () => {
      const listed = img.dataset.listedLocalSrc;
      if (listed && img.dataset.triedListedLocal !== "1" && !srcMatches(img, listed)) {
        img.dataset.triedListedLocal = "1";
        img.src = listed;
        return;
      }
      const remote = img.dataset.remoteSrc;
      if (remote && img.dataset.triedRemote !== "1" && !srcMatches(img, remote)) {
        img.dataset.triedRemote = "1";
        img.src = remote;
        return;
      }
      if (img.dataset.fallbackApplied) return;
      img.dataset.fallbackApplied = "1";
      img.src = FALLBACK_SRC;
      img.classList.add("is-fallback");
    });
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function linkify(text) {
    return escapeHtml(text).replace(
      /(https?:\/\/[^\s)]+)/g,
      '<a href="$1" target="_blank" rel="noopener">$1</a>'
    );
  }

  function sourceLinks(urls) {
    if (!urls || !urls.length) return "";
    return `<ul class="source-list">${urls
      .map(
        (url) =>
          `<li><a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(url)}</a></li>`
      )
      .join("")}</ul>`;
  }

  function renderSchoolGuide(report) {
    const nc = report.north_carolina || {};
    const cms = report.cms || {};
    const ucps = report.ucps || {};
    const other = report.other_districts || {};
    const ranking = report.town_ranking_for_aba || [];
    const question =
      "Would this school allow our child’s private ABA therapist to work in the classroom under the IEP, and what credentialing, background check, and written agreement would be required?";

    els.schoolBody.innerHTML = `
      <div class="guide-callout guide-priority">
        <h3>#1 Priority</h3>
        <p>${escapeHtml(report.priority || "A school allowing a parent-paid private ABA therapist (RBT) in class without pull-outs or reduced hours.")}</p>
      </div>
      <div class="guide-callout guide-reality">
        <h3>Public/Charter Reality</h3>
        <p>${escapeHtml(report.public_schools_and_charters || "CMS, Mooresville Graded, Iredell-Statesville, and most charters generally refuse ongoing in-class private ABA (at most ~1 hr/semester BCBA observation).")}</p>
      </div>
      <div class="guide-callout guide-path">
        <h3>Realistic Path — Private Schools + NC ESA+ Grant</h3>
        <p>${escapeHtml(report.private_school_path || "Decided school-by-school; NC's ESA+ grant can fund a 1:1 classroom aide at an approving private school (2027–28 applications open the first Monday of February 2027).")}</p>
      </div>
      <div class="guide-callout guide-rank">
        <h3>Town Ranking</h3>
        <ul class="rank-list">${ranking.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
      </div>
      <div class="guide-callout guide-county">
        <h3>County Line Note</h3>
        <p>${escapeHtml(report.county_line_note || "")}</p>
      </div>
      <p>${escapeHtml(report.summary)}</p>
      ${report.source_note ? `<p><em>${escapeHtml(report.source_note)}</em></p>` : ""}
      <h3>North Carolina</h3>
      <p>${escapeHtml(nc.finding)}</p>
      ${sourceLinks(nc.sources)}
      <h3>Charlotte-Mecklenburg Schools (CMS)</h3>
      <p><strong>Covers:</strong> ${escapeHtml(cms.covers)}</p>
      <p><strong>ABA in classroom:</strong> ${escapeHtml(cms.aba_in_classroom)}</p>
      <p><strong>Parent experience note:</strong> ${linkify(cms.parent_experience)}</p>
      <p><strong>Autism IEP program:</strong> ${escapeHtml(cms.iep_autism_program)}</p>
      <p><strong>Cautions:</strong></p>
      <ul>${(cms.cautions || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
      <p><strong>Feeders in this shortlist:</strong> ${escapeHtml(cms.feeders_in_shortlist)}</p>
      ${sourceLinks(cms.sources)}
      <h3>Union County Public Schools (UCPS)</h3>
      <p><strong>Covers:</strong> ${escapeHtml(ucps.covers)}</p>
      <p><strong>ABA in classroom:</strong> ${escapeHtml(ucps.aba_in_classroom)}</p>
      <p><strong>IEP / autism program:</strong> ${escapeHtml(ucps.iep_autism_program)}</p>
      <ul>${(ucps.cautions || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
      ${sourceLinks(ucps.sources)}
      <h3>Cabarrus, Rowan-Salisbury, and Iredell-Statesville</h3>
      <p>${escapeHtml(other.cabarrus_county_schools)}</p>
      <p>${escapeHtml(other.rowan_salisbury_schools)}</p>
      <p>${escapeHtml(other.iredell_statesville)}</p>
      <h3>Nearby ABA providers</h3>
      <p>${linkify(report.aba_providers_nearby)}</p>
      <h3>Written-confirmation checklist</h3>
      <p>Ask each assigned public school, charter, and candidate private school in writing:</p>
      <p>${escapeHtml(question)}</p>
      <ul>
        <li>CMS Exceptional Children: (980) 343-6960, <a href="mailto:ec@cms.k12.nc.us">ec@cms.k12.nc.us</a></li>
        <li>Ask The Halton School, SouthLake Christian Academy, Lake Norman Christian School, and Davidson Day School whether a parent-paid RBT may sit in class without pull-outs or reduced hours.</li>
        <li>Ask whether NC ESA+ can fund a 1:1 classroom aide at an approving private school; 2027–28 applications open the first Monday of February 2027.</li>
      </ul>
    `;
  }

  function renderComingSoon(notes) {
    const coming = (notes || []).filter((note) => /coming soon/i.test(note));
    const extra = coming.length
      ? coming.map((note) => `<p>${escapeHtml(note)}</p>`).join("")
      : `
      <p><strong>6344 Saint John Ln</strong> — coming Jan 8, 2027. Full brick + basement + main-level bedroom.</p>
      <p>Also watching: 13433 Pierre Reverdy Dr, coming Dec 28, 2026.</p>
      <p>Huntersville: 15823 Burlingame Dr ($797,900, full brick, main-level guest suite, no basement) is Coming Soon, not active.</p>
    `;
    els.comingSoon.innerHTML = `<h2>Coming Soon to Watch</h2>${extra}`;
  }

  function privateSchoolDrivesHtml(listing) {
    const drives = listing.private_school_drives;
    if (!drives || typeof drives !== "object" || !Object.keys(drives).length) return "";
    return `
      <div class="private-drives">
        <strong>Private-school drive times</strong>
        <ul class="drive-list">
          ${Object.entries(drives)
            .map(([school, drive]) => `<li><strong>${escapeHtml(school)}:</strong> ${escapeHtml(drive)}</li>`)
            .join("")}
        </ul>
      </div>
    `;
  }

  function renderHeader(data) {
    const criteria = data.criteria || {};
    if (els.locations) {
      els.locations.textContent =
        "Huntersville (#1 priority — where Jess & Dave live now) · Cornelius & Davidson (no farther north than Davidson) · Matthews · Mint Hill · South Charlotte";
    }
    if (els.criteria && criteria.budget) {
      els.criteria.textContent = `${criteria.budget.replace("$625,000-$850,000", "$625k–$850k")} · ${criteria.beds || "4+"} BR / ${criteria.baths || "3+"} BA · 1st-Floor En-Suite · Basement · Nice Backyard · Brick/Stone Ideal · Private school that allows in-class ABA`;
    }
  }

  function renderAlsoConsidered(items) {
    els.alsoBody.innerHTML = (items || [])
      .map(
        (item) => `
        <article class="also-item">
          <strong>${escapeHtml(item.address)}</strong> · ${escapeHtml(item.city)} · ${money(item.price)} · ${escapeHtml(item.hoa_display)}
          <p>${escapeHtml(item.why_not_top)}</p>
          <a href="${escapeHtml(item.listing_url)}" target="_blank" rel="noopener">Full Listing ↗</a>
        </article>`
      )
      .join("");
  }

  function visibleListings() {
    return state.listings.filter((listing) => {
      const pref = prefFor(listing);
      if (state.tab === "hidden") return pref.hidden;
      if (pref.hidden) return false;
      if (state.tab === "favorites") return pref.favorite;
      if (state.tab === "matches") return listing.group === "matches";
      if (state.tab === "near") return listing.group === "near";
      return true;
    });
  }

  function sortedListings(list) {
    const copy = [...list];
    copy.sort((a, b) => {
      if (state.sort === "price-asc") return a.price - b.price;
      if (state.sort === "price-desc") return b.price - a.price;
      if (state.sort === "sqft") return b.sqft - a.sqft;
      if (state.sort === "lot") return parseLotAcres(b.lot_size) - parseLotAcres(a.lot_size);
      return fitScore(b) - fitScore(a) || a.price - b.price;
    });
    return copy;
  }

  function updateCounts() {
    const prefs = state.listings.map((listing) => ({ listing, pref: prefFor(listing) }));
    const matches = prefs.filter(({ listing, pref }) => listing.group === "matches" && !pref.hidden).length;
    const near = prefs.filter(({ listing, pref }) => listing.group === "near" && !pref.hidden).length;
    const favorites = prefs.filter(({ pref }) => pref.favorite && !pref.hidden).length;
    const hidden = prefs.filter(({ pref }) => pref.hidden).length;
    document.getElementById("count-matches").textContent = String(matches);
    document.getElementById("count-near").textContent = String(near);
    document.getElementById("count-favorites").textContent = String(favorites);
    document.getElementById("count-hidden").textContent = String(hidden);
  }

  function pill(label, ok) {
    return `<span class="pill ${ok ? "good" : "warn"}">${escapeHtml(label)}</span>`;
  }

  function criteriaPills(listing) {
    const ensuiteOk = startsYes(listing.first_floor_ensuite);
    const ensuiteLabel = ensuiteOk
      ? "1st-Floor En-Suite"
      : /PARTIAL/i.test(listing.first_floor_ensuite)
        ? "1st-Floor En-Suite: Partial"
        : /UNCONFIRMED/i.test(listing.first_floor_ensuite)
          ? "1st-Floor En-Suite: Unconfirmed"
          : "1st-Floor En-Suite";
    return `
      <div class="pills">
        ${pill(basementYes(listing) ? "Basement" : "No Basement", basementYes(listing))}
        ${pill(ensuiteLabel, ensuiteOk)}
        ${pill(listing.has_brick_stone ? "Brick/Stone" : "Not Brick/Stone", listing.has_brick_stone)}
        ${pill("Backyard", backyardNice(listing))}
        <span class="pill school">${escapeHtml(listing.school_district)}</span>
        <span class="pill school">${escapeHtml(listing.schools)}</span>
      </div>
    `;
  }

  function watchouts(listing) {
    const flags = listing.red_flags || [];
    if (!flags.length) return "";
    const items = flags
      .map((flag) => {
        const hot = WATCH_WORDS.some((word) => flag.toLowerCase().includes(word));
        return `<li>${hot ? "<strong>Watch-out: </strong>" : ""}${escapeHtml(flag)}</li>`;
      })
      .join("");
    return `<div class="watchouts"><h3>Red flags / watch-outs</h3><ul>${items}</ul></div>`;
  }

  function cardHtml(listing) {
    const pref = prefFor(listing);
    const photos = listing.photo_urls || [];
    const count = photos.length;
    const thumbs = photos
      .map(
        (url, index) => `
        <button type="button" class="thumb${index === 0 ? " is-active" : ""}" data-thumb="${index}" aria-label="Photo ${index + 1}">
          <img ${photoImgAttrs(listing, index)} alt="">
        </button>`
      )
      .join("");

    const hiddenBlock =
      pref.hidden
        ? `<div class="hidden-reasons"><strong>Not Interested because:</strong> ${
            pref.reasons.length ? escapeHtml(pref.reasons.join(" · ")) : "No chip selected"
          }${pref.note ? `<br>Note: ${escapeHtml(pref.note)}` : ""}</div>`
        : "";

    return `
      <article class="card" data-id="${escapeHtml(listing.id)}">
        <div class="gallery" data-gallery="${escapeHtml(listing.id)}">
          <img class="hero" ${photos[0] ? photoImgAttrs(listing, 0) : `src="${FALLBACK_SRC}"`} alt="${escapeHtml(listing.address)} photo 1">
          <button type="button" class="gallery-nav prev" data-dir="-1" aria-label="Previous photo">‹</button>
          <button type="button" class="gallery-nav next" data-dir="1" aria-label="Next photo">›</button>
          <div class="photo-count">1 / ${count}</div>
        </div>
        <div class="thumbs">${thumbs}</div>
        <div class="card-body">
          <div class="price-row">
            <div class="price">${money(listing.price)}</div>
            <div class="hoa">${escapeHtml(hoaLabel(listing))}</div>
          </div>
          <h2 class="address">${escapeHtml(listing.address)}</h2>
          <p class="place">${escapeHtml(listing.city)} · ${escapeHtml(listing.subdivision)}</p>
          <p class="facts">
            <span>${listing.beds} bd</span>
            <span>${escapeHtml(listing.baths)} ba</span>
            <span>${Number(listing.sqft).toLocaleString()} sq ft</span>
            <span>${escapeHtml(listing.lot_size)}</span>
            <span>Built ${listing.year_built}</span>
            <span>${escapeHtml(listing.exterior)}</span>
          </p>
          ${criteriaPills(listing)}
          ${listing.near_miss_reason ? `<p class="near-miss"><strong>Near miss:</strong> ${escapeHtml(listing.near_miss_reason)}</p>` : ""}
          ${hiddenBlock}
          <p class="summary">${escapeHtml(listing.summary)}</p>
          <div class="hoa-block">
            <h3>HOA vetting</h3>
            <p>${escapeHtml(listing.hoa_display)} — ${escapeHtml(listing.hoa_vetting)}</p>
          </div>
          <div class="detail-block">
            <p><strong>1st-floor en-suite:</strong> ${escapeHtml(listing.first_floor_ensuite)}</p>
            <p><strong>Basement:</strong> ${escapeHtml(listing.basement)}</p>
            <p><strong>Backyard:</strong> ${escapeHtml(listing.backyard_notes)}</p>
          </div>
          ${watchouts(listing)}
          <button type="button" class="expand" data-expand>
            Nearby Conveniences
            <div class="expand-body" hidden>
              <p>${escapeHtml(listing.conveniences)}</p>
              ${privateSchoolDrivesHtml(listing)}
            </div>
          </button>
          ${
            listing.alt_urls && listing.alt_urls.length
              ? `<p class="alt-links">Also listed: ${listing.alt_urls
                  .map((url) => `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">alt listing ↗</a>`)
                  .join(" · ")}</p>`
              : ""
          }
          <div class="card-actions">
            ${
              pref.hidden
                ? `<button type="button" class="btn btn-fav" data-restore>Restore</button>`
                : `<button type="button" class="btn btn-fav${pref.favorite ? " is-on" : ""}" data-fav>${
                    pref.favorite ? "❤️ Favorited" : "❤️ Favorite"
                  }</button>
                   <button type="button" class="btn btn-hide" data-hide>Not Interested</button>`
            }
            <button type="button" class="btn btn-photos" data-all-photos>All ${count} Photos</button>
            <a class="btn btn-listing" href="${escapeHtml(listing.listing_url)}" target="_blank" rel="noopener">Full Listing ↗</a>
          </div>
        </div>
      </article>
    `;
  }

  function bindCard(card, listing) {
    const photos = listing.photo_urls || [];
    let index = 0;
    const hero = card.querySelector(".hero");
    const counter = card.querySelector(".photo-count");
    const thumbs = [...card.querySelectorAll(".thumb")];

    applyImageFallback(hero);
    thumbs.forEach((thumb) => applyImageFallback(thumb.querySelector("img")));

    function show(next) {
      if (!photos.length) return;
      index = (next + photos.length) % photos.length;
      hero.src = photoSrc(listing, index);
      hero.dataset.remoteSrc = photos[index];
      hero.dataset.localSrc = localPhotoSrc(listing, index);
      hero.dataset.listedLocalSrc = listedLocalPhotoSrc(listing, index);
      hero.alt = `${listing.address} photo ${index + 1}`;
      hero.classList.remove("is-fallback");
      delete hero.dataset.fallbackApplied;
      delete hero.dataset.triedLocal;
      delete hero.dataset.triedListedLocal;
      delete hero.dataset.triedRemote;
      counter.textContent = `${index + 1} / ${photos.length}`;
      thumbs.forEach((thumb, i) => thumb.classList.toggle("is-active", i === index));
      const active = thumbs[index];
      if (active) active.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
    }

    card.querySelectorAll(".gallery-nav").forEach((btn) => {
      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        show(index + Number(btn.dataset.dir));
      });
    });

    thumbs.forEach((thumb) => {
      thumb.addEventListener("click", () => show(Number(thumb.dataset.thumb)));
    });

    hero.addEventListener("click", () => openLightbox(listing, index));
    card.querySelector("[data-all-photos]").addEventListener("click", () => openLightbox(listing, index));

    const favBtn = card.querySelector("[data-fav]");
    if (favBtn) {
      favBtn.addEventListener("click", () => {
        const pref = prefFor(listing);
        pref.favorite = !pref.favorite;
        persistPref(listing.id, pref, pref.favorite ? "Saved" : "Saved");
      });
    }

    const hideBtn = card.querySelector("[data-hide]");
    if (hideBtn) hideBtn.addEventListener("click", () => openHideSheet(listing));

    const restoreBtn = card.querySelector("[data-restore]");
    if (restoreBtn) {
      restoreBtn.addEventListener("click", () => {
        const pref = prefFor(listing);
        pref.hidden = false;
        persistPref(listing.id, pref, "Saved");
      });
    }

    const expand = card.querySelector("[data-expand]");
    expand.addEventListener("click", () => {
      const body = expand.querySelector(".expand-body");
      body.hidden = !body.hidden;
    });

    bindSwipe(card.querySelector(".gallery"), (dir) => show(index + dir));
  }

  function bindSwipe(node, onSwipe) {
    let startX = 0;
    let startY = 0;
    node.addEventListener(
      "touchstart",
      (event) => {
        const touch = event.changedTouches[0];
        startX = touch.clientX;
        startY = touch.clientY;
      },
      { passive: true }
    );
    node.addEventListener(
      "touchend",
      (event) => {
        const touch = event.changedTouches[0];
        const dx = touch.clientX - startX;
        const dy = touch.clientY - startY;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) onSwipe(dx < 0 ? 1 : -1);
      },
      { passive: true }
    );
  }

  function render() {
    updateCounts();
    const list = sortedListings(visibleListings());
    if (!list.length) {
      const emptyCopy = {
        matches: "No match listings are currently visible.",
        near: "No near-miss listings are currently visible.",
        favorites: "No favorites yet. Tap ❤️ Favorite on a home you want to keep.",
        hidden: "No Not Interested homes yet. Tap Not Interested on a listing to save your reasons here.",
      };
      els.listings.innerHTML = `<div class="empty">${emptyCopy[state.tab]}</div>`;
      return;
    }
    els.listings.innerHTML = list.map(cardHtml).join("");
    list.forEach((listing) => {
      const card = els.listings.querySelector(`[data-id="${listing.id}"]`);
      bindCard(card, listing);
    });
  }

  function openLightbox(listing, startIndex) {
    const photos = listing.photo_urls || [];
    state.lightbox = { listing, photos, index: startIndex || 0 };
    els.lightbox.hidden = false;
    document.body.style.overflow = "hidden";
    els.lightboxTitle.textContent = listing.address;
    els.lightboxKicker.textContent = `${listing.city} · ${listing.subdivision}`;
    els.lightboxListing.href = listing.listing_url;
    els.lightboxFilm.innerHTML = photos
      .map(
        (url, index) => `
        <button type="button" class="thumb" data-jump="${index}" role="listitem" aria-label="Photo ${index + 1}">
          <img ${photoImgAttrs(listing, index)} alt="">
        </button>`
      )
      .join("");
    [...els.lightboxFilm.querySelectorAll("img")].forEach(applyImageFallback);
    els.lightboxFilm.querySelectorAll("[data-jump]").forEach((btn) => {
      btn.addEventListener("click", () => setLightboxIndex(Number(btn.dataset.jump)));
    });
    setLightboxIndex(state.lightbox.index);
    els.lightboxClose.focus();
  }

  function setLightboxIndex(next) {
    if (!state.lightbox) return;
    const { photos } = state.lightbox;
    const index = (next + photos.length) % photos.length;
    state.lightbox.index = index;
    els.lightboxImage.src = photoSrc(state.lightbox.listing, index);
    els.lightboxImage.dataset.remoteSrc = photos[index];
    els.lightboxImage.dataset.localSrc = localPhotoSrc(state.lightbox.listing, index);
    els.lightboxImage.dataset.listedLocalSrc = listedLocalPhotoSrc(state.lightbox.listing, index);
    els.lightboxImage.alt = `${state.lightbox.listing.address} photo ${index + 1}`;
    els.lightboxImage.classList.remove("is-fallback");
    delete els.lightboxImage.dataset.fallbackApplied;
    delete els.lightboxImage.dataset.triedLocal;
    delete els.lightboxImage.dataset.triedListedLocal;
    delete els.lightboxImage.dataset.triedRemote;
    els.lightboxIndex.textContent = `${index + 1} / ${photos.length}`;
    [...els.lightboxFilm.children].forEach((thumb, i) => thumb.classList.toggle("is-active", i === index));
    const active = els.lightboxFilm.children[index];
    if (active) active.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }

  function closeLightbox() {
    state.lightbox = null;
    els.lightbox.hidden = true;
    document.body.style.overflow = "";
  }

  function openHideSheet(listing) {
    state.hideTarget = listing;
    state.hideReasons = new Set();
    els.hideAddress.textContent = `${listing.address} · ${listing.city}`;
    els.hideNote.value = "";
    els.reasonChips.innerHTML = HIDE_REASONS.map(
      (reason) => `<button type="button" class="chip" data-reason="${escapeHtml(reason)}">${escapeHtml(reason)}</button>`
    ).join("");
    els.reasonChips.querySelectorAll(".chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        const reason = chip.dataset.reason;
        if (state.hideReasons.has(reason)) state.hideReasons.delete(reason);
        else state.hideReasons.add(reason);
        chip.classList.toggle("is-on");
      });
    });
    els.hideSheet.hidden = false;
    els.hideBackdrop.hidden = false;
  }

  function closeHideSheet() {
    state.hideTarget = null;
    els.hideSheet.hidden = true;
    els.hideBackdrop.hidden = true;
  }

  function saveHide() {
    if (!state.hideTarget) return;
    const pref = prefFor(state.hideTarget);
    pref.hidden = true;
    pref.favorite = false;
    pref.reasons = [...state.hideReasons];
    pref.note = els.hideNote.value.trim();
    const listingId = state.hideTarget.id;
    closeHideSheet();
    state.tab = "hidden";
    document.querySelectorAll(".tab").forEach((tab) => {
      const on = tab.dataset.tab === "hidden";
      tab.classList.toggle("is-active", on);
      tab.setAttribute("aria-selected", on ? "true" : "false");
    });
    persistPref(listingId, pref, "Saved");
  }

  function showToast(message) {
    els.toast.hidden = false;
    els.toast.textContent = message;
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => {
      els.toast.hidden = true;
    }, 2400);
  }

  async function saveWeeklyNotes() {
    const note = els.weeklyNote.value.trim();
    els.weeklySave.disabled = true;
    try {
      const saved = await upsertWeeklyNotes(note);
      renderWeeklyNotes(saved || { note, updated_at: new Date().toISOString() });
      setSyncStatus("Saved");
      showToast("Saved");
    } catch (err) {
      console.warn("Could not save weekly notes", err);
      if (isOfflineError(err)) {
        setSyncStatus("Saved on this phone", "offline");
        showToast("Could not save weekly notes — try again when you're back online");
      } else {
        setSyncStatus("Could not sync", "error");
        showToast("Could not save weekly notes — please try again");
      }
    } finally {
      els.weeklySave.disabled = false;
    }
  }

  function bindChrome() {
    els.schoolToggle.addEventListener("click", () => {
      const open = els.schoolToggle.getAttribute("aria-expanded") === "true";
      els.schoolToggle.setAttribute("aria-expanded", open ? "false" : "true");
      els.schoolBody.hidden = open;
    });

    document.querySelectorAll(".tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        state.tab = tab.dataset.tab;
        document.querySelectorAll(".tab").forEach((other) => {
          const on = other === tab;
          other.classList.toggle("is-active", on);
          other.setAttribute("aria-selected", on ? "true" : "false");
        });
        render();
      });
    });

    els.sort.addEventListener("change", () => {
      state.sort = els.sort.value;
      render();
    });

    els.weeklyToggle.addEventListener("click", () => {
      const open = els.weeklyToggle.getAttribute("aria-expanded") === "true";
      els.weeklyToggle.setAttribute("aria-expanded", open ? "false" : "true");
      els.weeklyBody.hidden = open;
    });
    els.weeklyNote.addEventListener("input", () => {
      state.weeklyDirty = els.weeklyNote.value !== state.weeklyNote;
    });
    els.weeklySave.addEventListener("click", saveWeeklyNotes);
    els.lightboxClose.addEventListener("click", closeLightbox);
    els.lightboxPrev.addEventListener("click", () => setLightboxIndex(state.lightbox.index - 1));
    els.lightboxNext.addEventListener("click", () => setLightboxIndex(state.lightbox.index + 1));
    applyImageFallback(els.lightboxImage);
    bindSwipe(els.lightboxStage, (dir) => {
      if (state.lightbox) setLightboxIndex(state.lightbox.index + dir);
    });

    els.hideCancel.addEventListener("click", closeHideSheet);
    els.hideBackdrop.addEventListener("click", closeHideSheet);
    els.hideSave.addEventListener("click", saveHide);

    document.addEventListener("keydown", (event) => {
      if (!els.lightbox.hidden) {
        if (event.key === "Escape") closeLightbox();
        if (event.key === "ArrowRight") setLightboxIndex(state.lightbox.index + 1);
        if (event.key === "ArrowLeft") setLightboxIndex(state.lightbox.index - 1);
      } else if (!els.hideSheet.hidden && event.key === "Escape") {
        closeHideSheet();
      }
    });
  }

  async function init() {
    bindChrome();
    try {
      const response = await fetch(DATA_URL);
      if (!response.ok) throw new Error(`Could not load listings (${response.status})`);
      const data = await response.json();
      state.data = data;
      state.listings = [
        ...(data.matches || []).map((item) => ({ ...item, group: "matches" })),
        ...(data.near_misses || []).map((item) => ({ ...item, group: "near" })),
      ];
      els.generated.textContent = `Verified ${data.generated} · ${state.listings.length} shortlisted homes · ${(data.matches || []).reduce((n, x) => n + (x.photo_urls || []).length, 0) + (data.near_misses || []).reduce((n, x) => n + (x.photo_urls || []).length, 0)} photos`;
      renderHeader(data);
      renderSchoolGuide(data.school_district_report || {});
      renderComingSoon(data.excluded_notes || []);
      if (data.inventory_note) {
        els.inventory.hidden = false;
        els.inventory.textContent = data.inventory_note;
      }
      renderAlsoConsidered(data.other_considered || []);
      els.method.textContent = data.method || "";
      render();
      await refreshFromSupabase();
    } catch (err) {
      console.error(err);
      els.loadError.hidden = false;
      els.loadError.textContent = "Could not load data/listings.json. Serve this folder over HTTP so the listings can load.";
      els.generated.textContent = "Listings failed to load";
    }
  }

  window.addEventListener("online", () => {
    refreshFromSupabase({ preserveWeeklyDraft: true });
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.listings.length) {
      refreshFromSupabase({ preserveWeeklyDraft: true });
    }
  });

  init();
})();
