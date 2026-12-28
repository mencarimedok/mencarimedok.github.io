/* Reusable image-based flipbook. No third-party viewer or server dependency. */
(() => {
  "use strict";
  const root = document.querySelector("[data-flipbook]");
  if (!root) return;
  const find = (selector) => root.querySelector(selector);
  const book = find("[data-book]");
  const viewport = find(".reader-viewport");
  const pageInput = find("[data-page-input]");
  const pageTotal = find("[data-page-total]");
  const status = find("[data-status]");
  const toast = find("[data-toast]");
  const contents = find("[data-contents-dialog]");
  const transcript = find("[data-transcript-dialog]");
  const privacy = find("[data-privacy-dialog]");
  const consentBanner = find("[data-consent-banner]");
  const consentStatus = find("[data-consent-status]");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const desktop = matchMedia("(min-width: 851px)");
  const zoomSteps = [1, 1.25, 1.5, 2];
  const manifestURL = new URL(root.dataset.manifest, location.href);
  let publication, focusPage = 1, zoomIndex = 0, busy = false, lastVisible = [];
  let metrics = { spread: false, width: 0, height: 0 };
  let pointerStart = null, suppressClick = 0, resizeTimer, toastTimer;
  const cachedImages = new Map();
  let gaEnabled = false, gaInitialized = false, gaOpeningSent = false;
  const measurementId = root.dataset.gaId || "";
  const hasAnalytics = /^G-[A-Z0-9]+$/.test(measurementId);
  const consentKey = "mencarimedok.analytics-consent.v1";
  const consentDuration = 180 * 24 * 60 * 60 * 1000;
  let consentChoice = null;
  const deniedConsent = { analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" };
  let entryPage = 1, entrySectionId = "", entryType = "cover", entryLinkId = "", entryViewMode = "single";
  const initialParams = new URLSearchParams(location.search);
  // Tracking codes are short, non-personal slugs chosen by the publisher.
  const safeToken = (value) => /^[a-zA-Z0-9._~-]{1,80}$/.test(value || "") ? value : "";
  const attribution = {};
  for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_id"]) {
    const value = safeToken(initialParams.get(key));
    if (value) attribution[key] = value;
  }
  const channel = attribution.utm_source || safeToken(initialParams.get("source")) || "untagged";
  const debugAnalytics = initialParams.get("ga_debug") === "1";
  const action = (name) => find('[data-action="' + name + '"]');
  const clamp = (page) => Math.min(publication.count, Math.max(1, Math.trunc(Number(page) || 1)));
  const chapterAt = (page) => publication.sections.reduce((current, s) => s.page <= page ? s : current, publication.sections[0]);
  const pageAsset = (n) => new URL(publication.pages[n - 1].image, manifestURL).href;
  const pageName = (n) => {
    const section = chapterAt(n);
    return "Halaman " + n + (section ? " — " + section.title : "");
  };
  // Report the physical sheet number, even when two sheets share one spread.
  // Keep the entry's campaign attribution but never send unrelated query values.
  const analyticsURL = (page) => {
    const url = new URL(location.href);
    url.search = "";
    url.hash = "";
    url.searchParams.set("page", page);
    for (const [key, value] of Object.entries(attribution)) url.searchParams.set(key, value);
    if (!attribution.utm_source && channel !== "untagged") url.searchParams.set("source", channel);
    return url.href;
  };
  const entryDetail = () => ({
    publication_id: publication.id,
    entry_page: entryPage,
    entry_section_id: entrySectionId,
    entry_type: entryType,
    entry_link_id: entryLinkId,
    entry_source: channel
  });
  const sendGA = (name, detail) => {
    if (gaEnabled && consentChoice === "allowed" && typeof window.gtag === "function") {
      window.gtag("event", name, {
        ...detail,
        send_to: measurementId,
        ...(debugAnalytics ? { debug_mode: true } : {})
      });
    }
  };
  const analytics = (name, payload = {}) => {
    // Local event bus remains available for QA; GA receives events only after consent.
    const detail = { ...entryDetail(), ...payload, page_location: analyticsURL(payload.page_number || focusPage) };
    root.dispatchEvent(new CustomEvent("zine:analytics", { detail: { event: name, ...detail }, bubbles: true }));
    sendGA(name, detail);
  };
  const readConsent = () => {
    try {
      const record = JSON.parse(window.localStorage.getItem(consentKey) || "null");
      if (record && ["allowed", "denied"].includes(record.choice) && Number.isFinite(record.timestamp) &&
          record.timestamp <= Date.now() && Date.now() - record.timestamp < consentDuration) return record.choice;
    } catch (_) {}
    return null;
  };
  const writeConsent = (choice) => {
    try { window.localStorage.setItem(consentKey, JSON.stringify({ choice, timestamp: Date.now() })); } catch (_) {}
  };
  const syncPrivacy = () => {
    if (!hasAnalytics) return;
    action("privacy").hidden = false;
    consentBanner.hidden = consentChoice !== null;
    consentStatus.textContent = consentChoice === "allowed" ? "Analitik diizinkan." :
      consentChoice === "denied" ? "Analitik dinonaktifkan." : "Analitik belum diizinkan.";
    action("privacy-allow").setAttribute("aria-pressed", String(consentChoice === "allowed"));
    action("privacy-deny").setAttribute("aria-pressed", String(consentChoice === "denied"));
  };
  const deleteAnalyticsCookies = () => {
    // This stream owns only the first-party GA client and stream cookies.
    // Remove host-only and domain-scoped cookies on the root path.
    try {
      const names = ["_ga", "_ga_" + measurementId.slice(2)];
      for (const name of names) {
        const expiry = name + "=; Max-Age=0; path=/";
        document.cookie = expiry;
        document.cookie = expiry + "; domain=" + location.hostname;
      }
    } catch (_) {}
  };
  const sendCurrentAnalytics = (reason) => {
    const pages = activePages(), mode = pages.length === 2 ? "spread" : "single";
    if (!gaOpeningSent) {
      // Record the exact entry, not pages browsed before consent.
      sendGA("page_view", { ...entryDetail(), page_title: publication.title, page_location: analyticsURL(entryPage) });
      sendGA("zine_open", { ...entryDetail(), page_number: entryPage, section_id: entrySectionId,
        view_mode: entryViewMode, page_location: analyticsURL(entryPage) });
      gaOpeningSent = true;
    }
    const seenSections = new Set();
    for (const n of pages) {
      const id = chapterAt(n)?.id || "";
      const payload = { ...entryDetail(), page_number: n, section_id: id, view_mode: mode,
        navigation: reason, page_location: analyticsURL(n) };
      sendGA("zine_page_view", payload);
      if (id && !seenSections.has(id)) {
        seenSections.add(id);
        sendGA("zine_section_view", payload);
      }
    }
  };
  const startAnalytics = (reason) => {
    if (!hasAnalytics || consentChoice !== "allowed" || gaEnabled) return;
    window["ga-disable-" + measurementId] = false;
    if (!gaInitialized) {
      window.dataLayer = window.dataLayer || [];
      window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
      // Basic consent mode: no Google tag is downloaded before opt-in.
      window.gtag("consent", "default", deniedConsent);
      window.gtag("consent", "update", { ...deniedConsent, analytics_storage: "granted" });
      window.gtag("js", new Date());
      window.gtag("config", measurementId, {
        send_page_view: false,
        page_location: analyticsURL(entryPage),
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
        cookie_expires: Math.floor(consentDuration / 1000),
        cookie_update: false
      });
      const script = document.createElement("script");
      script.async = true;
      script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(measurementId);
      document.head.append(script);
      gaInitialized = true;
    } else {
      window.gtag("consent", "update", { ...deniedConsent, analytics_storage: "granted" });
    }
    gaEnabled = true;
    sendCurrentAnalytics(reason);
  };
  const stopAnalytics = () => {
    gaEnabled = false;
    if (!hasAnalytics) return;
    window["ga-disable-" + measurementId] = true;
    if (gaInitialized && typeof window.gtag === "function") window.gtag("consent", "update", deniedConsent);
    deleteAnalyticsCookies();
  };
  const setConsent = (choice, persist = true, reason = "consent") => {
    if (!hasAnalytics || ![null, "allowed", "denied"].includes(choice)) return;
    const previous = consentChoice;
    consentChoice = choice;
    if (persist && choice !== null) writeConsent(choice);
    syncPrivacy();
    if (choice === "allowed") startAnalytics(reason);
    else stopAnalytics();
    if (persist && previous !== choice) notify(choice === "allowed" ? "Analitik diizinkan." : "Analitik dinonaktifkan.");
  };
  const bindPrivacy = () => {
    if (!hasAnalytics) return;
    action("privacy").addEventListener("click", () => { syncPrivacy(); privacy.showModal(); });
    privacy.querySelector("[data-close]").addEventListener("click", () => privacy.close());
    privacy.addEventListener("click", (e) => { if (e.target === privacy) privacy.close(); });
    for (const [name, choice] of [["consent-allow", "allowed"], ["consent-deny", "denied"],
      ["privacy-allow", "allowed"], ["privacy-deny", "denied"]]) {
      action(name).addEventListener("click", () => {
        setConsent(choice);
        if (privacy.open) privacy.close();
      });
    }
    window.addEventListener("storage", (e) => { if (e.key === consentKey || e.key === null) setConsent(readConsent(), false); });
    setConsent(readConsent(), false, "entry");
  };
  const visibleFor = (page, mode = desktop.matches) => {
    if (!mode || page === 1 || (publication.count % 2 === 0 && page === publication.count)) return [page];
    const first = page % 2 === 0 ? page : page - 1;
    return [first, first + 1].filter((n) => n <= publication.count);
  };
  const activePages = () => visibleFor(focusPage);
  const firstVisible = () => activePages()[0];
  const lastPageVisible = () => activePages().at(-1);
  const loadImage = (n, priority = "auto") => {
    if (n < 1 || n > publication.count) return Promise.resolve();
    if (!cachedImages.has(n)) {
      const promise = new Promise((resolve) => {
        const img = new Image();
        let timer;
        const done = () => { clearTimeout(timer); resolve(img); };
        img.onload = () => {
          // Decode while the old page is still visible to prevent a flash of blank paper.
          if (typeof img.decode === "function") img.decode().catch(() => {}).then(done);
          else done();
        };
        img.onerror = () => { cachedImages.delete(n); done(); };
        img.fetchPriority = priority;
        img.src = pageAsset(n);
        timer = setTimeout(done, 6000);
      });
      cachedImages.set(n, promise);
    }
    return cachedImages.get(n);
  };
  const preloadNeighbors = () => {
    if (navigator.connection && navigator.connection.saveData) return;
    const a = firstVisible(), b = lastPageVisible();
    const nearby = desktop.matches ? [a - 2, a - 1, b + 1, b + 2] : [a - 1, b + 1];
    nearby.forEach((n) => loadImage(n, "low"));
    // Keep the decoded working set small on mobile instead of retaining every
    // visited image as a full decoded bitmap.
    if (cachedImages.size > 10) {
      const keys = [...cachedImages.keys()].sort((x,y) => Math.abs(y-focusPage)-Math.abs(x-focusPage));
      for (const n of keys.slice(0, cachedImages.size-10)) cachedImages.delete(n);
    }
  };
  const image = (n) => {
    const img = document.createElement("img");
    img.src = pageAsset(n);
    img.alt = pageName(n);
    img.draggable = false;
    img.decoding = "sync";
    img.width = publication.width;
    img.height = publication.height;
    return img;
  };
  const sheet = (n, side = "") => {
    const el = document.createElement("div");
    el.className = "page-sheet" + (side ? " is-" + side : "");
    el.dataset.page = n;
    el.append(image(n));
    return el;
  };
  const paint = (pages) => {
    book.classList.toggle("is-spread", pages.length === 2);
    book.replaceChildren(...pages.map((n, i) => sheet(n, pages.length === 2 ? i === 0 ? "left" : "right" : "")));
  };
  const fitMetrics = (pages = activePages()) => {
    const padding = parseFloat(getComputedStyle(viewport).paddingLeft) * 2;
    const vertPadding = parseFloat(getComputedStyle(viewport).paddingTop) * 2;
    const aspect = publication.width / publication.height;
    const availableWidth = Math.max(100, viewport.clientWidth - padding - 2);
    const availableHeight = Math.max(160, viewport.clientHeight - vertPadding);
    const fitWidth = Math.min(availableWidth / pages.length, availableHeight * aspect, 720);
    const w = Math.floor(fitWidth * zoomSteps[zoomIndex]);
    const h = Math.round(w / aspect);
    return { spread: pages.length === 2, width: w, height: h };
  };
  const measure = (pages = activePages(), recenter = true) => {
    metrics = fitMetrics(pages);
    const w = metrics.width, h = metrics.height;
    book.style.setProperty("--page-width", w + "px");
    book.style.setProperty("--page-height", h + "px");
    book.style.setProperty("--book-width", w * pages.length + "px");
    book.classList.toggle("is-zoomed", zoomIndex > 0);
    if (recenter) {
      viewport.scrollLeft = pages.length === 1 && zoomIndex > 0 ? 0 : (viewport.scrollWidth - viewport.clientWidth) / 2;
      viewport.scrollTop = 0;
    }
  };
  const permalink = (page = focusPage) => {
    const url = new URL(location.href);
    url.search = "";
    url.hash = "";
    url.searchParams.set("page", page);
    return url.href;
  };
  const updateLocation = () => {
    const url = new URL(location.href);
    url.searchParams.delete("section");
    url.searchParams.set("page", focusPage);
    try { history.replaceState(history.state, "", url); } catch (_) {}
  };
  const updateControls = () => {
    const pages = activePages();
    pageInput.value = focusPage;
    pageTotal.textContent = "/ " + publication.count;
    action("previous").disabled = pages[0] <= 1 || busy;
    action("next").disabled = pages.at(-1) >= publication.count || busy;
    action("zoom-out").disabled = zoomIndex === 0;
    action("zoom-in").disabled = zoomIndex === zoomSteps.length - 1;
    action("zoom-reset").disabled = zoomIndex === 0;
    find("[data-zoom-label]").textContent = Math.round(zoomSteps[zoomIndex] * 100) + "%";
    status.textContent = "Halaman " + pages.join("–") + " dari " + publication.count;
    for (const el of root.querySelectorAll("[data-jump]")) {
      if (Number(el.dataset.jump) === focusPage) el.setAttribute("aria-current", "page");
      else el.removeAttribute("aria-current");
    }
  };
  const expose = (pages, reason) => {
    const newPages = pages.filter((p) => !lastVisible.includes(p));
    // Count a page only when it actually becomes visible, not when preloaded.
    newPages.forEach((n) => analytics("zine_page_view", { page_number: n, section_id: chapterAt(n)?.id || "", view_mode: pages.length === 2 ? "spread" : "single", navigation: reason }));
    const oldSections = new Set(lastVisible.map((n) => chapterAt(n)?.id));
    for (const id of new Set(newPages.map((n) => chapterAt(n)?.id))) {
      if (id && !oldSections.has(id)) analytics("zine_section_view", { section_id: id, page_number: newPages.find((n) => chapterAt(n)?.id === id), navigation: reason });
    }
    lastVisible = pages.slice();
  };
  // A textured, flexible sheet. Each strip follows the bend of the adjacent
  // strip, rather than rotating the whole image as a rigid rectangle.
  const unit = (v) => Math.max(0, Math.min(1, v));
  const smooth = (v) => v * v * (3 - 2 * v);
  const mix = (a, b, t) => a + (b - a) * t;
  const paperScene = async (before, after, forward) => {
    const canvas = document.createElement("canvas");
    if (!canvas.getContext) return null;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return null;
    const numbers = [...new Set([...before, ...after])];
    const sources = new Map();
    await Promise.all(numbers.map(async n => sources.set(n, await loadImage(n, "high"))));
    if (numbers.some(n => !sources.get(n)?.naturalWidth)) return null;
    const vw = viewport.clientWidth, vh = viewport.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    canvas.className = "paper-turn-canvas";
    canvas.setAttribute("aria-hidden", "true");
    const beforeSize = metrics, afterSize = fitMetrics(after);
    const sign = forward ? 1 : -1;
    const single = !desktop.matches;
    const desk = getComputedStyle(root).getPropertyValue("--reader-desk").trim() || "#eee8d8";
    const paper = "#fffdf5";
    const frontNumber = forward ? before.at(-1) : before[0];
    const backNumber = single ? null : forward ? after[0] : after.at(-1);
    const front = sources.get(frontNumber), back = backNumber ? sources.get(backNumber) : null;
    const leftNumber = single ? null : forward
      ? (before.length === 2 ? before[0] : null)
      : (after.length === 2 ? after[0] : null);
    const rightNumber = single ? null : forward
      ? (after.length === 2 ? after[1] : null)
      : (before.length === 2 ? before[1] : null);
    const strips = 28;
    const fillPolygon = (points) => {
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
      ctx.closePath();
    };
    const flat = (n, x, y, w, h, shadow = true) => {
      if (!n) return;
      ctx.save();
      if (shadow) {
        ctx.shadowColor = "rgba(28,22,12,.17)";
        ctx.shadowBlur = 23;
        ctx.shadowOffsetY = 7;
      }
      ctx.fillStyle = paper;
      ctx.fillRect(x, y, w, h);
      ctx.restore();
      ctx.drawImage(sources.get(n), x, y, w, h);
    };
    const triangle = (img, s, p, expand = .95) => {
      const [s0, s1, s2] = s, [p0, p1, p2] = p;
      const ux = s1.x - s0.x, uy = s1.y - s0.y;
      const vx = s2.x - s0.x, vy = s2.y - s0.y;
      const det = ux * vy - uy * vx;
      if (Math.abs(det) < .001) return;
      const px = p1.x - p0.x, py = p1.y - p0.y;
      const qx = p2.x - p0.x, qy = p2.y - p0.y;
      const a = (px * vy - qx * uy) / det;
      const b = (py * vy - qy * uy) / det;
      const c = (qx * ux - px * vx) / det;
      const d = (qy * ux - py * vx) / det;
      if (Math.abs(a * d - b * c) < .000001) return;
      const e = p0.x - a * s0.x - c * s0.y, f = p0.y - b * s0.x - d * s0.y;
      // Offset both edges of every triangle by a screen pixel. Expanding
      // radially from its centre barely widens a tall, narrow strip and
      // leaves visible white seams; use outward edge normals instead.
      const orientation = ((p1.x-p0.x)*(p2.y-p0.y)-(p1.y-p0.y)*(p2.x-p0.x)) >= 0 ? 1 : -1;
      const clip = p.map((pt,i) => {
        const prev = p[(i+2)%3], next = p[(i+1)%3];
        const ax=pt.x-prev.x, ay=pt.y-prev.y, bx=next.x-pt.x, by=next.y-pt.y;
        const al=Math.hypot(ax,ay)||1, bl=Math.hypot(bx,by)||1;
        const n1={x:orientation*ay/al,y:-orientation*ax/al};
        const n2={x:orientation*by/bl,y:-orientation*bx/bl};
        const nx=n1.x+n2.x, ny=n1.y+n2.y;
        const denom=Math.max(.16, nx*n1.x+ny*n1.y);
        return {x:pt.x+expand*nx/denom,y:pt.y+expand*ny/denom};
      });
      ctx.save();
      fillPolygon(clip);
      ctx.clip();
      ctx.transform(a, b, c, d, e, f);
      // Do not crop to the narrow source strip: the neighbouring pixels
      // are required for the overlap to cover antialiasing at the edge.
      ctx.drawImage(img, 0, 0);
      ctx.restore();
    };
    const texturedStrip = (strip) => {
      const { a, b, c, d, theta, u0, u1 } = strip;
      const polygon = [a, b, c, d];
      const isFront = theta < Math.PI / 2;
      const img = isFront ? front : back;
      if (img) {
        const uv = isFront ? sign === 1 : sign === -1;
        const x0 = (uv ? u0 : 1 - u0) * img.naturalWidth;
        const x1 = (uv ? u1 : 1 - u1) * img.naturalWidth;
        const h = img.naturalHeight;
        const s0 = {x:x0,y:0}, s1={x:x1,y:0}, s2={x:x1,y:h}, s3={x:x0,y:h};
        triangle(img, [s0,s1,s2], [a,b,c]);
        triangle(img, [s0,s2,s3], [a,c,d]);
      } else {
        ctx.fillStyle = paper;
        ctx.strokeStyle = paper;
        ctx.lineWidth = 1.1;
        fillPolygon(polygon);
        ctx.fill();
        ctx.stroke();
      }
    };
    const sheetMask = (mesh) => {
      // Make one continuous, non-zero-winding silhouette for the full leaf.
      // This also keeps the slightly overlapping textures inside its edges.
      ctx.beginPath();
      for (const strip of mesh) {
        let pts = [strip.a,strip.b,strip.c,strip.d];
        const area = pts.reduce((sum,p,i) => {
          const q=pts[(i+1)%pts.length]; return sum+p.x*q.y-q.x*p.y;
        },0);
        if (area<0) pts=pts.slice().reverse();
        ctx.moveTo(pts[0].x,pts[0].y);
        for(let i=1;i<pts.length;i++) ctx.lineTo(pts[i].x,pts[i].y);
        ctx.closePath();
      }
    };
    const draw = (rawProgress) => {
      const t = unit(rawProgress);
      const travel = smooth(t);
      const w = mix(beforeSize.width, afterSize.width, travel);
      const h = mix(beforeSize.height, afterSize.height, travel);
      const cx = vw / 2, cy = vh / 2, y = cy - h / 2;
      const initialSpine = before.length === 2 ? cx : cx - sign * w / 2;
      const finalSpine = after.length === 2 ? cx : cx + sign * w / 2;
      const spine = single ? cx - sign * w / 2 : mix(initialSpine, finalSpine, travel);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = desk;
      ctx.fillRect(0, 0, vw, vh);
      if (single) {
        flat(after[0], cx - w / 2, y, w, h);
      } else {
        flat(leftNumber, spine - w, y, w, h);
        flat(rightNumber, spine, y, w, h);
        if (leftNumber && rightNumber) {
          const seam = ctx.createLinearGradient(spine - 7, 0, spine + 7, 0);
          seam.addColorStop(0, "rgba(0,0,0,0)");
          seam.addColorStop(.5, "rgba(0,0,0,.13)");
          seam.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = seam;
          ctx.fillRect(spine - 7, y, 14, h);
        }
      }
      // At both ends use exact, flat artwork; no warped resting pages.
      if (t <= .0001) {
        if (single) flat(before[0], cx - w/2, y, w, h);
        else flat(frontNumber, sign === 1 ? spine : spine - w, y, w, h);
        return;
      }
      if (t >= .9999) {
        if (!single) flat(backNumber, sign === 1 ? spine - w : spine, y, w, h);
        return;
      }
      const swell = Math.sin(Math.PI * t);
      // The outside of the leaf leads the fold. The top and bottom follow
      // slightly different paths, as when turning a real lower corner.
      const row = (v) => {
        let x = 0, z = 0;
        const points = [{ x: spine, y: y + v*h, z:0 }];
        const angles = [];
        for (let i = 1; i <= strips; i++) {
          const u = (i - .5) / strips;
          const flex = .68 * (u - .5) * swell;
          const twist = .16 * (v - .5) * (.25 + .75 * u) * swell;
          const angle = Math.PI * smooth(unit(t + flex + twist));
          x += w / strips * Math.cos(angle);
          z += w / strips * Math.sin(angle);
          const perspective = 1 + .12 * z / w;
          points.push({ x: spine + sign*x*perspective, y: cy + (v-.5)*h*perspective, z });
          angles.push(angle);
        }
        return {points, angles};
      };
      const top = row(0), bottom = row(1), mesh = [];
      for (let i = 0; i < strips; i++) {
        const a = top.points[i], b = top.points[i+1], c = bottom.points[i+1], d = bottom.points[i];
        mesh.push({a,b,c,d,u0:i/strips,u1:(i+1)/strips,theta:(top.angles[i]+bottom.angles[i])/2,z:(a.z+b.z+c.z+d.z)/4});
      }
      ctx.save();
      if (single) {
        ctx.beginPath();
        ctx.rect(cx-w/2, y, w, h);
        ctx.clip();
      }
      // Cast one soft shadow, not a separate shadow for every strip.
      ctx.save();
      ctx.shadowColor = "rgba(24,18,10," + (.23 * swell).toFixed(3) + ")";
      ctx.shadowBlur = 14 + 12 * swell;
      ctx.shadowOffsetX = sign * 8 * swell;
      ctx.shadowOffsetY = 7 * swell;
      ctx.fillStyle = "rgba(24,18,10," + (.065 * swell).toFixed(3) + ")";
      fillPolygon([...top.points, ...bottom.points.slice().reverse()]);
      ctx.fill();
      ctx.restore();
      // Clip the texture overlaps to a single leaf outline. Shade the
      // entire curved surface once, eliminating banding between strips.
      ctx.save();
      sheetMask(mesh);
      ctx.clip();
      mesh.sort((a,b) => a.z-b.z);
      mesh.forEach(texturedStrip);
      const allX = [...top.points,...bottom.points].map(p=>p.x);
      const minX=Math.min(...allX), maxX=Math.max(...allX);
      if (maxX-minX>1) {
        const shade = ctx.createLinearGradient(minX,0,maxX,0);
        const strength = .19*swell;
        shade.addColorStop(0,"rgba(40,30,20,"+(.10*strength).toFixed(3)+")");
        shade.addColorStop(.35,"rgba(40,30,20,"+(.2*strength).toFixed(3)+")");
        shade.addColorStop(.72,"rgba(40,30,20,"+strength.toFixed(3)+")");
        shade.addColorStop(1,"rgba(40,30,20,"+(.4*strength).toFixed(3)+")");
        ctx.fillStyle=shade;
        ctx.fillRect(minX,y-h*.15,maxX-minX,h*1.3);
      }
      ctx.restore();
      ctx.restore();
    };
    // Draw before mounting so an unavailable canvas cannot obscure the reader.
    draw(0);
    viewport.append(canvas);
    return { draw, remove: () => canvas.remove() };
  };
  const animatePaper = (scene, start, end, duration) => new Promise(resolve => {
    if (!scene || reducedMotion.matches) { resolve(); return; }
    let began;
    const frame = (now) => {
      if (began === undefined) began = now;
      const t = unit((now-began) / Math.max(1,duration));
      // Ease out for the final little settling motion.
      const easing = t < .4 ? .5 * Math.pow(t/.4, 1.6) : .5 + .5*(1-Math.pow(1-(t-.4)/.6, 2));
      try { scene.draw(mix(start,end,easing)); }
      catch (_) { scene.remove(); resolve(); return; }
      if (t < 1) requestAnimationFrame(frame); else resolve();
    };
    requestAnimationFrame(frame);
  });
  const finishPage = (target, reason, changed = true) => {
    focusPage = target;
    if (changed) {
      paint(activePages());
      measure();
    }
    updateLocation();
    expose(activePages(), reason);
    preloadNeighbors();
  };
  const setBusy = (value) => {
    busy = value;
    if (value) book.setAttribute("aria-busy", "true");
    else book.removeAttribute("aria-busy");
    updateControls();
  };
  const turnTo = async (requested, reason = "jump", animate = false) => {
    if (!publication || busy) return;
    const target = clamp(requested);
    if (target === focusPage) { updateControls(); return; }
    const before = activePages(), after = visibleFor(target);
    const changed = before.join() !== after.join();
    let scene;
    setBusy(true);
    try {
      await Promise.all(after.map((n) => loadImage(n, "high")));
      if (changed && animate && zoomIndex === 0 && !reducedMotion.matches) {
        scene = await paperScene(before, after, target > focusPage).catch(() => null);
        await animatePaper(scene, 0, 1, 650);
      }
      finishPage(target, reason, changed);
    } finally {
      scene?.remove();
      setBusy(false);
    }
  };
  // Real-time drag: a half-turned leaf follows the finger (or mouse), then
  // settles forward or folds back if the gesture is released too early.
  const scheduleGestureDraw = (g) => {
    if (!g.scene || g.ended || g.frame) return;
    g.frame = requestAnimationFrame(() => {
      g.frame = 0;
      if (!g.ended && g.scene) {
        try { g.scene.draw(g.progress); }
        catch (_) { g.scene.remove(); g.scene = null; }
      }
    });
  };
  const beginGesture = (pointer, forward) => {
    const target = clamp(forward ? lastPageVisible() + 1 : firstVisible() - 1);
    if (target === focusPage || busy || reducedMotion.matches) return null;
    const g = { target, forward, progress:0, scene:null, ended:false, frame:0 };
    setBusy(true);
    book.classList.add("is-turning");
    try { book.setPointerCapture(pointer.id); } catch (_) {}
    g.ready = paperScene(activePages(), visibleFor(target), forward).then(scene => {
      g.scene = scene;
      if (!g.ended) scheduleGestureDraw(g);
      return scene;
    }).catch(() => null);
    return g;
  };
  const endGesture = async (g, commit, start) => {
    g.ended = true;
    if (g.frame) cancelAnimationFrame(g.frame);
    suppressClick = Date.now() + 600;
    try {
      await g.ready;
      const scene = g.scene;
      if (scene) {
        // If a quick swipe completed before drawing began, play the complete
        // turn rather than jumping to a half-folded sheet.
        const from = Math.max(0, Math.min(.94, start));
        if (commit || from > 0) await animatePaper(scene, from, commit ? 1 : 0, Math.max(210, 550 * (commit ? 1-from : from)));
      }
      if (commit) finishPage(g.target, "swipe");
    } finally {
      g.scene?.remove();
      book.classList.remove("is-turning");
      setBusy(false);
    }
  };
  const next = (reason) => turnTo(lastPageVisible() + 1, reason, true);
  const previous = (reason) => turnTo(firstVisible() - 1, reason, true);
  const notify = (message) => {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2600);
  };
  const showContents = () => { updateControls(); contents.showModal(); };
  const showTranscript = () => {
    const el = find("[data-transcript]");
    el.replaceChildren();
    for (const n of activePages()) {
      const h = document.createElement("h3");
      h.textContent = pageName(n);
      const p = document.createElement("p");
      p.className = "reader-text";
      p.textContent = publication.pages[n - 1].text || "Halaman ini berisi visual.";
      el.append(h, p);
    }
    transcript.showModal();
  };
  const buildContents = () => {
    const chapters = find("[data-chapters]");
    const grid = find("[data-page-grid]");
    for (const section of publication.sections) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "reader-chapter";
      button.dataset.jump = section.page;
      const title = document.createElement("span"), number = document.createElement("span");
      title.textContent = section.title;
      number.textContent = section.page;
      button.append(title, number);
      chapters.append(button);
    }
    for (let n = 1; n <= publication.count; n++) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "reader-control";
      button.dataset.jump = n;
      button.textContent = n;
      button.setAttribute("aria-label", pageName(n));
      grid.append(button);
    }
    contents.addEventListener("click", (e) => {
      const button = e.target.closest("[data-jump]");
      if (!button) return;
      contents.close();
      turnTo(button.dataset.jump, "contents");
    });
    for (const d of [contents, transcript]) {
      d.querySelector("[data-close]").addEventListener("click", () => d.close());
      d.addEventListener("click", (event) => { if (event.target === d) d.close(); });
    }
  };
  const setZoom = (index) => {
    if (busy) return;
    zoomIndex = Math.max(0, Math.min(zoomSteps.length - 1, index));
    measure();
    updateControls();
  };
  const toggleFullscreen = async () => {
    if (busy) return;
    if (document.fullscreenElement === root) { await document.exitFullscreen(); return; }
    if (root.classList.contains("is-overlay")) { root.classList.remove("is-overlay"); action("fullscreen").setAttribute("aria-label", "Layar penuh"); measure(); return; }
    if (root.requestFullscreen) {
      try { await root.requestFullscreen(); return; } catch (_) {}
    }
    root.classList.add("is-overlay");
    action("fullscreen").setAttribute("aria-label", "Keluar dari layar penuh");
    measure();
  };
  const copyLink = async () => {
    const link = permalink();
    try { await navigator.clipboard.writeText(link); }
    catch (_) {
      const temp = document.createElement("textarea");
      temp.value = link;
      temp.style.position = "fixed";
      temp.style.opacity = 0;
      root.append(temp);
      temp.select();
      const ok = document.execCommand("copy");
      temp.remove();
      if (!ok) { window.prompt("Salin tautan halaman ini", link); return; }
    }
    notify("Tautan halaman " + focusPage + " disalin.");
    analytics("zine_share", { page_number: focusPage, section_id: chapterAt(focusPage)?.id || "" });
  };
  const bindEvents = () => {
    action("next").addEventListener("click", () => next("button"));
    action("previous").addEventListener("click", () => previous("button"));
    action("contents").addEventListener("click", showContents);
    action("transcript").addEventListener("click", showTranscript);
    action("zoom-in").addEventListener("click", () => setZoom(zoomIndex + 1));
    action("zoom-out").addEventListener("click", () => setZoom(zoomIndex - 1));
    action("zoom-reset").addEventListener("click", () => setZoom(0));
    action("share").addEventListener("click", copyLink);
    action("fullscreen").addEventListener("click", toggleFullscreen);
    document.addEventListener("fullscreenchange", () => {
      action("fullscreen").setAttribute("aria-label", document.fullscreenElement === root ? "Keluar dari layar penuh" : "Layar penuh");
      setTimeout(() => measure(), 80);
    });
    find("[data-page-form]").addEventListener("submit", (event) => {
      event.preventDefault();
      turnTo(pageInput.value, "page_input");
      pageInput.blur();
    });
    pageInput.addEventListener("change", () => turnTo(pageInput.value, "page_input"));
    book.addEventListener("pointerdown", (e) => {
      if (zoomIndex > 0 || busy || (e.pointerType === "mouse" && e.button !== 0)) return;
      pointerStart = { x: e.clientX, y: e.clientY, id: e.pointerId, gesture:null };
    });
    book.addEventListener("pointermove", (e) => {
      const pointer = pointerStart;
      if (!pointer || pointer.id !== e.pointerId || zoomIndex > 0) return;
      const dx = e.clientX-pointer.x, dy = e.clientY-pointer.y;
      if (!pointer.gesture && Math.abs(dx) > 13 && Math.abs(dx) > Math.abs(dy) * 1.45) {
        pointer.gesture = beginGesture(pointer, dx < 0);
      }
      const g = pointer.gesture;
      if (!g) return;
      const distance = g.forward ? -dx : dx;
      g.progress = Math.min(.94, Math.max(0, distance / Math.max(130, metrics.width*.95)));
      scheduleGestureDraw(g);
    });
    book.addEventListener("pointercancel", () => {
      const pointer = pointerStart;
      pointerStart = null;
      if (pointer?.gesture) endGesture(pointer.gesture, false, pointer.gesture.progress);
    });
    book.addEventListener("pointerup", (e) => {
      const pointer = pointerStart;
      if (!pointer || pointer.id !== e.pointerId || zoomIndex > 0) return;
      const dx = e.clientX-pointer.x, dy = e.clientY-pointer.y;
      pointerStart = null;
      const g = pointer.gesture;
      if (g) {
        const commit = (g.forward ? -dx : dx) >= 45 && Math.abs(dx) > Math.abs(dy) * 1.15;
        endGesture(g, commit, g.scene ? g.progress : 0);
      } else if (Math.abs(dx) >= 42 && Math.abs(dx) > Math.abs(dy) * 1.35) {
        suppressClick = Date.now() + 500;
        dx < 0 ? next("swipe") : previous("swipe");
      }
    });
    book.addEventListener("click", (e) => {
      if (Date.now() < suppressClick || busy || zoomIndex > 0) return;
      const rect = book.getBoundingClientRect();
      // Only outer edges turn pages, avoiding accidental clicks on body text.
      const position = (e.clientX - rect.left) / rect.width;
      if (position > .75) next("page_edge");
      else if (position < .25) previous("page_edge");
    });
    document.addEventListener("keydown", (event) => {
      if (contents.open || transcript.open || privacy.open || ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
      if (event.key === "ArrowRight") { event.preventDefault(); next("keyboard"); }
      else if (event.key === "ArrowLeft") { event.preventDefault(); previous("keyboard"); }
      else if (event.key === "Home") { event.preventDefault(); turnTo(1, "keyboard"); }
      else if (event.key === "End") { event.preventDefault(); turnTo(publication.count, "keyboard"); }
      else if (event.key === "Escape" && root.classList.contains("is-overlay")) { root.classList.remove("is-overlay"); action("fullscreen").setAttribute("aria-label", "Layar penuh"); measure(); }
    });
    const resized = () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (busy) { resized(); return; }
        const pages = activePages();
        paint(pages); measure(pages); updateControls(); expose(pages, "resize"); preloadNeighbors();
      }, 120);
    };
    new ResizeObserver(resized).observe(viewport);
    desktop.addEventListener("change", resized);
    window.addEventListener("popstate", () => {
      const params = new URLSearchParams(location.search);
      turnTo(params.get("page") || 1, "history");
    });
  };
  const initialize = async () => {
    const response = await fetch(manifestURL);
    if (!response.ok) throw new Error("Manifest tidak tersedia");
    publication = await response.json();
    if (!Array.isArray(publication.pages) || publication.pages.length !== publication.count || !publication.count || !publication.width || !publication.height) throw new Error("Manifest tidak valid");
    const targetSection = publication.sections.find((s) => s.id === initialParams.get("section"));
    focusPage = clamp(initialParams.get("page") || targetSection?.page || 1);
    entryPage = focusPage;
    entrySectionId = chapterAt(entryPage)?.id || "";
    entryType = initialParams.has("page") ? "page" : targetSection ? "section" : "cover";
    entryLinkId = attribution.utm_content || (entryType === "section" ? entrySectionId : "page-" + entryPage);
    pageInput.max = publication.count;
    const pages = activePages();
    entryViewMode = pages.length === 2 ? "spread" : "single";
    buildContents();
    await Promise.all(pages.map((n) => loadImage(n, "high")));
    paint(pages);
    measure(pages);
    updateControls();
    updateLocation();
    analytics("zine_open", { page_number: focusPage, section_id: chapterAt(focusPage)?.id || "", view_mode: entryViewMode });
    expose(pages, "entry");
    bindPrivacy();
    bindEvents();
    preloadNeighbors();
  };
  initialize().catch((err) => {
    console.error(err);
    book.replaceChildren();
    const message = document.createElement("p");
    message.className = "reader-loading";
    message.textContent = "Publikasi belum dapat dimuat. Coba muat ulang halaman.";
    book.append(message);
    root.querySelectorAll(".reader-toolbar button, .reader-toolbar input").forEach((el) => { el.disabled = true; });
  });
})();
