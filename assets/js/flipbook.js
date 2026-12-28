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
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const desktop = matchMedia("(min-width: 851px)");
  const zoomSteps = [1, 1.25, 1.5, 2];
  const manifestURL = new URL(root.dataset.manifest, location.href);
  let publication, focusPage = 1, zoomIndex = 0, busy = false, lastVisible = [];
  let metrics = { spread: false, width: 0, height: 0 };
  let pointerStart = null, suppressClick = 0, resizeTimer, toastTimer;
  const cachedImages = new Map();
  let gaEnabled = false;
  let entryPage = 1;
  const initialParams = new URLSearchParams(location.search);
  const channel = String(initialParams.get("utm_source") || initialParams.get("source") || "").slice(0, 80);
  const action = (name) => find('[data-action="' + name + '"]');
  const clamp = (page) => Math.min(publication.count, Math.max(1, Math.trunc(Number(page) || 1)));
  const chapterAt = (page) => publication.sections.reduce((current, s) => s.page <= page ? s : current, publication.sections[0]);
  const pageAsset = (n) => new URL(publication.pages[n - 1].image, manifestURL).href;
  const pageName = (n) => {
    const section = chapterAt(n);
    return "Halaman " + n + (section ? " — " + section.title : "");
  };
  const analytics = (name, payload = {}) => {
    // Supply site.ga_measurement_id in _config.yml to activate GA4.
    // No analytics network request when an identifier is not configured.
    const detail = { publication_id: publication.id, entry_page: entryPage, ...(channel ? { entry_source: channel } : {}), ...payload };
    root.dispatchEvent(new CustomEvent("zine:analytics", { detail: { event: name, ...detail }, bubbles: true }));
    if (gaEnabled && typeof window.gtag === "function") window.gtag("event", name, detail);
  };
  const setUpAnalytics = () => {
    const id = root.dataset.gaId;
    if (!/^G-[A-Z0-9]+$/.test(id || "")) return;
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    window.gtag("js", new Date());
    window.gtag("config", id, { send_page_view: false });
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(id);
    document.head.append(script);
    gaEnabled = true;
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
        const done = () => { clearTimeout(timer); resolve(); };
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
  const measure = (pages = activePages(), recenter = true) => {
    const padding = parseFloat(getComputedStyle(viewport).paddingLeft) * 2;
    const vertPadding = parseFloat(getComputedStyle(viewport).paddingTop) * 2;
    const aspect = publication.width / publication.height;
    const availableWidth = Math.max(100, viewport.clientWidth - padding - 2);
    const availableHeight = Math.max(160, viewport.clientHeight - vertPadding);
    const fitWidth = Math.min(availableWidth / pages.length, availableHeight * aspect, 720);
    const w = Math.floor(fitWidth * zoomSteps[zoomIndex]);
    const h = Math.round(w / aspect);
    metrics = { spread: pages.length === 2, width: w, height: h };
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
  const leafFace = (n, isBack = false) => {
    const face = document.createElement("div");
    face.className = "turn-face" + (isBack ? " back" : "");
    face.append(image(n));
    return face;
  };
  const leafAnimation = async (before, after, forward) => {
    const leaf = document.createElement("div");
    leaf.className = "turn-leaf";
    leaf.setAttribute("aria-hidden", "true");
    if (before.length === 2 && after.length === 2) {
      // The same sheet shows the departing page on its front and the incoming
      // page on its reverse. Preserve the stationary pages beneath it.
      const stationary = forward ? [before[0], after[1]] : [after[0], before[1]];
      paint(stationary);
      leaf.classList.add(forward ? "turn-forward" : "turn-backward");
      leaf.append(leafFace(forward ? before[1] : before[0]), leafFace(forward ? after[0] : after[1], true));
    } else if (before.length === 1 && after.length === 1) {
      paint(after);
      leaf.classList.add(forward ? "single-forward" : "single-backward");
      leaf.append(leafFace(before[0]));
    } else {
      // Cover and back cover change the book width. Flip the departing
      // single (or outer) page first, then recenter the new spread.
      const old = before.length === 1 ? before[0] : forward ? before[1] : before[0];
      leaf.classList.add(forward ? "single-forward" : "single-backward");
      if (before.length === 2) {
        leaf.style.width = "var(--page-width)";
        leaf.style.left = forward ? "50%" : "0";
      }
      leaf.append(leafFace(old));
    }
    book.append(leaf);
    await new Promise((resolve) => {
      let timer;
      leaf.addEventListener("animationend", () => { clearTimeout(timer); resolve(); }, { once: true });
      timer = setTimeout(resolve, 560);
    });
    leaf.remove();
  };
  const turnTo = async (requested, reason = "jump", animate = false) => {
    if (!publication || busy) return;
    const target = clamp(requested);
    if (target === focusPage) { updateControls(); return; }
    const before = activePages(), after = visibleFor(target);
    busy = true;
    book.setAttribute("aria-busy", "true");
    updateControls();
    try {
      await Promise.all(after.map((n) => loadImage(n, "high")));
      const changed = before.join() !== after.join();
      if (changed && animate && zoomIndex === 0 && !reducedMotion.matches) await leafAnimation(before, after, target > focusPage);
      focusPage = target;
      if (changed) {
        paint(activePages());
        measure();
      }
      updateLocation();
      expose(activePages(), reason);
      preloadNeighbors();
    } finally {
      busy = false;
      book.removeAttribute("aria-busy");
      updateControls();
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
    zoomIndex = Math.max(0, Math.min(zoomSteps.length - 1, index));
    measure();
    updateControls();
  };
  const toggleFullscreen = async () => {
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
      if (e.pointerType === "mouse" || zoomIndex > 0 || busy) return;
      pointerStart = { x: e.clientX, y: e.clientY, id: e.pointerId };
    });
    book.addEventListener("pointercancel", () => { pointerStart = null; });
    book.addEventListener("pointerup", (e) => {
      if (!pointerStart || pointerStart.id !== e.pointerId || zoomIndex > 0) return;
      const dx = e.clientX - pointerStart.x;
      const dy = e.clientY - pointerStart.y;
      pointerStart = null;
      if (Math.abs(dx) >= 42 && Math.abs(dx) > Math.abs(dy) * 1.35) {
        suppressClick = Date.now() + 400;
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
      if (contents.open || transcript.open || ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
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
    pageInput.max = publication.count;
    const pages = activePages();
    buildContents();
    setUpAnalytics();
    await Promise.all(pages.map((n) => loadImage(n, "high")));
    paint(pages);
    measure(pages);
    updateControls();
    updateLocation();
    analytics("zine_open", { page_number: focusPage, section_id: chapterAt(focusPage)?.id || "", view_mode: pages.length === 2 ? "spread" : "single" });
    expose(pages, "entry");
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
