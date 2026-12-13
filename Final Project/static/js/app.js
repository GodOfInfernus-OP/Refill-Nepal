(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const COLORS = { flowing: "#1fa855", not_flowing: "#e0362c", seasonal: "#f5c518", unknown: "#b8c0c8" };
  const LABELS = { flowing: "Flowing", not_flowing: "Not flowing", seasonal: "Seasonal", unknown: "Unknown" };

  // ---------- Location ----------
  function getPosition() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation || !window.isSecureContext) return reject({ code: "insecure" });
      navigator.geolocation.getCurrentPosition(resolve, reject,
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
    });
  }
  function locationProblem(err) {
    if (err.code === 1) return "No problem. Location permission was denied. You can allow it in your browser settings and try again.";
    if (err.code === "insecure") return "Location only works on a secure (https) page in a supported browser.";
    return "We could not find your location. Check that GPS is on and try again.";
  }

  // ---------- Map ----------
  let map = null, dots = null, sources = [], youMarker = null;
  const markers = new Map();
  const store = new Map();
  const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
  let filter = "all", here = null;

  // Well-known water sites, so the map is never empty. Positions are approximate.
  const PLACES = "Sundhara, Kathmandu|27.7006|85.3121;Manga Hiti, Patan|27.6738|85.3253;Alko Hiti, Patan|27.6790|85.3240;Balaju Baise Dhara|27.7340|85.3050;Godawari Kunda|27.5970|85.3800;Budhanilkantha|27.7782|85.3622;Sundarijal|27.7710|85.4270;Matatirtha|27.6900|85.2360;Sundhara, Sankhu|27.7290|85.4650;Dudh Pokhari, Bhaktapur|27.6720|85.4290;Muktinath 108 Dhara|28.8167|83.8717;Tatopani, Myagdi|28.4950|83.6560;Seti River, Pokhara|28.2380|83.9880;Phewa Lake|28.2150|83.9450;Begnas Lake|28.1750|84.0970;Rara Lake|29.5280|82.0880;Gosaikunda|28.0820|85.4150;Tilicho Lake|28.6830|83.8560;Phoksundo Lake|29.2000|82.9500;Ghodaghodi Lake|28.6870|80.9450;Ruru Kshetra, Ridi|27.9480|83.4330;Barahakshetra|26.8600|87.1550;Mai Pokhari, Ilam|27.0090|87.9300;Janaki Temple ponds, Janakpur|26.7300|85.9250;Swargadwari|28.1170|82.6700;Khaptad Lake|29.3800|81.1400".split(";").map((row, i) => {
    const [name, lat, lng] = row.split("|");
    return { id: `place/${i}`, name, kind: "Water landmark", lat: +lat, lng: +lng, status: "unknown", safety: "unverified",
      safety_note: "Heritage or natural water site, position approximate. Not confirmed for drinking.",
      checked: null, origin: "Built-in list", landmark: true };
  });
  const tint = (s) => s.status !== "unknown" ? COLORS[s.status] : s.landmark ? "#a855f7" : s.kind === "Spring" ? "#22d3ee" : "#3b82f6";

  // Ask OpenStreetMap straight from the phone, only for the area needed.
  async function fetchArea(area, prefix = "", limit = 600, wait = 30) {
    const q = `[out:json][timeout:${wait - 5}];${prefix}(nwr["natural"="spring"]${area};nwr["amenity"~"^(drinking_water|water_point)$"]${area};nwr["amenity"="fountain"]["drinking_water"="yes"]${area};nwr["man_made"~"^(water_tap|water_well)$"]${area};);out center ${limit};`;
    for (const url of OVERPASS) {
      try {
        const res = await fetch(url, { method: "POST", body: new URLSearchParams({ data: q }), signal: AbortSignal.timeout?.(wait * 1000) });
        if (!res.ok) continue;
        const data = await res.json();
        if (data.remark) continue;
        addSources(data.elements.map(fromOSM).filter(Boolean), false);
        return true;
      } catch { /* try the next server */ }
    }
    return false;
  }

  function fromOSM(e) {
    const t = e.tags || {}, p = e.lat != null ? e : e.center;
    if (!p) return null;
    const kind = t.natural === "spring" ? "Spring" : t.man_made === "water_tap" ? "Water tap"
      : t.man_made === "water_well" ? "Water well" : "Drinking water point";
    const broken = t.disused === "yes" || t.abandoned === "yes" || ["broken", "closed", "out_of_order", "non_operational"].includes(t.operational_status);
    const seasonal = (t.seasonal && t.seasonal !== "no") || t.intermittent === "yes";
    const bad = t.drinking_water === "no";
    return { id: `${e.type}/${e.id}`, name: t["name:en"] || t.name || `Unnamed ${kind.toLowerCase()}`, kind,
      lat: p.lat, lng: p.lon, status: broken ? "not_flowing" : seasonal ? "seasonal" : "unknown",
      safety: bad ? "unsafe" : "unverified",
      safety_note: bad ? "Marked NOT drinking water on OpenStreetMap." : "Not tested by us. Boil or filter before drinking.",
      checked: null, origin: "OpenStreetMap" };
  }

  function addSources(list, override) {
    for (const s of list) {
      if (!override && store.has(s.id)) continue;
      store.set(s.id, s);
      markers.get(s.id)?.remove();
      const m = L.circleMarker([s.lat, s.lng], { radius: s.example ? 9 : 7, color: s.example ? "#10213a" : "#fff", weight: s.example ? 2 : 1.5, dashArray: s.example ? "3 3" : null, fillColor: tint(s), fillOpacity: 1 })
        .bindPopup(() => popup(s), { maxWidth: 240, autoPanPaddingTopLeft: [56, 105], autoPanPaddingBottomRight: [16, 16] }).addTo(dots);
      m.on("click", () => select(s));
      markers.set(s.id, m);
    }
    sources = [...store.values()];
    renderDash();
  }

  const select = (s) => document.dispatchEvent(new CustomEvent("source", { detail: s }));
  function openHealth(s) { select(s); $("health").scrollIntoView({ behavior: "smooth" }); }
  $("h-demo").onclick = () => { const s = sources.find((x) => x.example); if (s) select(s); };
  $("near-fab").onclick = () => { $("map-section").scrollIntoView(); $("nearest-btn").click(); };

  function focusSource(s) {
    map.setView([s.lat, s.lng], 16, { animate: false });
    markers.get(s.id).openPopup();
    openHealth(s);
  }

  function renderDash() {
    const real = sources.filter((s) => !s.example);
    const set = (id, n) => {
      const node = $(id), from = Number(node.dataset.n) || 0, start = performance.now();
      node.dataset.n = n;
      const step = (t) => {
        if (Number(node.dataset.n) !== n) return;
        const k = Math.max(0, Math.min(1, (t - start) / 800));
        node.textContent = Math.round(from + (n - from) * k).toLocaleString();
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    set("s-total", real.length);
    set("s-risk", real.filter((s) => s.status === "not_flowing" || s.status === "seasonal").length);
    set("s-checked", real.filter((s) => s.checked).length);
    const homes = real.reduce((n, s) => n + (Number(s.households) || 0), 0);
    $("s-homes").textContent = homes ? homes.toLocaleString() : "\u2014";
    const c = here || map.getCenter();
    const rows = real.filter((s) => filter === "all" || s.status === filter)
      .map((s) => [distanceKm(c.lat, c.lng, s.lat, s.lng), s]).sort((a, b) => a[0] - b[0]).slice(0, 40);
    $("s-count").textContent = `${rows.length} shown`;
    $("points").replaceChildren(...(rows.length ? rows.map(([km, s]) => {
      const b = el("button", ""); b.type = "button";
      const info = el("span", ""); info.append(el("strong", s.name), el("small", `${s.kind} \u2022 ${km.toFixed(1)} km \u2022 ${s.checked ? "Checked " + s.checked : "Not checked"}`));
      const tag = el("span", LABELS[s.status]); tag.className = `pill p-${s.status}`;
      if (s.flow_lpm) tag.textContent += ` \u2022 ${s.flow_lpm} L/m`;
      b.append(info, tag); b.onclick = () => focusSource(s);
      const li = el("li", ""); li.append(b); return li;
    }) : [el("li", "No points here yet. Zoom into your area on the map.")]));
  }

  function el(tag, text) { const n = document.createElement(tag); n.textContent = text; return n; }

  function popup(s) {
    const box = el("div", "");
    box.className = "popup";
    box.append(el("b", s.name), el("p", `${s.kind} · ${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}`),
      el("p", `Status: ${LABELS[s.status]}`), el("p", `Safety: ${s.safety_note || "No information."}`),
      el("p", s.checked ? `Last checked: ${s.checked}` : `Source: ${s.origin} (not checked by us)`));
    const link = el("a", "Get directions");
    const to = s.landmark ? encodeURIComponent(s.name + ", Nepal") : `${s.lat},${s.lng}`;
    link.href = `https://www.google.com/maps/dir/?api=1&destination=${to}`;
    link.target = "_blank"; link.rel = "noopener";
    const sat = el("a", "See in Google satellite");
    sat.href = `https://www.google.com/maps/@?api=1&map_action=map&center=${s.lat},${s.lng}&zoom=18&basemap=satellite`;
    sat.target = "_blank"; sat.rel = "noopener";
    const more = el("button", "See health record \u2193"); more.type = "button"; more.className = "btn soft"; more.onclick = () => openHealth(s);
    box.append(more, el("br", ""));
    if (!s.example) box.append(link);
    if (!s.example && !s.landmark) box.append(el("br", ""), sat);
    return box;
  }

  async function initMap() {
    if (!window.L) { $("map-message").textContent = "The map could not be loaded."; return; }
    map = L.map("map", { preferCanvas: true, scrollWheelZoom: false }).setView([28.3, 84.1], 7);
    map.on("focus", () => map.scrollWheelZoom.enable());
    map.on("blur", () => map.scrollWheelZoom.disable());
    const esri = "https://server.arcgisonline.com/ArcGIS/rest/services/";
    const satellite = L.layerGroup([
      L.tileLayer(esri + "World_Imagery/MapServer/tile/{z}/{y}/{x}",
        { maxZoom: 19, maxNativeZoom: 17, attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics" }),
      L.tileLayer(esri + "Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
        { maxZoom: 19, maxNativeZoom: 17 })
    ]);
    const street = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    });
    const layers = { "Satellite": satellite, "Street map": street };
    let first = satellite;
    if (window.google?.maps && L.gridLayer.googleMutant) {
      first = L.gridLayer.googleMutant({ type: "hybrid" });
      layers["Google satellite"] = first;
    }
    first.addTo(map);
    L.control.layers(layers, null, { collapsed: false }).addTo(map);
    dots = L.layerGroup().addTo(map);
    let timer;
    const seen = [];
    map.on("moveend", () => {
      clearTimeout(timer);
      renderDash();
      timer = setTimeout(async () => {
        const b = map.getBounds();
        if (map.getZoom() < 11 || seen.some((a) => a.contains(b))) return;
        const wide = b.pad(0.2);
        if (await fetchArea(`(${wide.getSouth()},${wide.getWest()},${wide.getNorth()},${wide.getEast()})`)) seen.push(wide);
      }, 900);
    });
    document.querySelectorAll("[data-filter]").forEach((b) => b.onclick = () => {
      filter = b.dataset.filter;
      document.querySelectorAll("[data-filter]").forEach((x) => x.setAttribute("aria-pressed", x === b));
      renderDash();
    });
    addSources(PLACES, false);
    const fly = (p) => map.flyTo([p[0], p[1]], p[2], { duration: 1.8 });
    document.querySelectorAll("[data-fly]").forEach((b) => b.onclick = () => fly(b.dataset.fly.split(",").map(Number)));
    $("tour-btn").onclick = () => {
      const s = PLACES[Math.floor(Math.random() * PLACES.length)];
      map.once("moveend", () => markers.get(s.id).openPopup());
      fly([s.lat, s.lng, 13]);
    };
    // every mapped spring and tap in Nepal, fetched by the phone itself
    $("map-message").textContent = "Loading water points across Nepal\u2026";
    // pulsing ripples on well-known sites
    PLACES.forEach((s) => L.marker([s.lat, s.lng], { interactive: false, keyboard: false,
      icon: L.divIcon({ className: "pulse", iconSize: [34, 34] }) }).addTo(map));
    fetchArea("(area.np)", 'area["ISO3166-1"="NP"][admin_level=2]->.np;', 6000, 95).then(async (ok) => {
      if (!ok) for (const spot of ["27.70,85.32", "28.21,83.98", "26.81,87.28", "28.05,81.62"]) {
        if (await fetchArea(`(around:25000,${spot})`)) ok = true;
      }
      $("map-message").textContent = ok ? `${sources.filter((s) => !s.example).length.toLocaleString()} water points on the map.`
        : "Showing well-known sites. Zoom into your area to load more points.";
    });
    await loadSources(0);
  }

  async function loadSources(attempt) {
    try {
      const res = await fetch("/api/sources");
      if (!res.ok) throw new Error(res.status);
      const data = await res.json();
      addSources(data.sources, true);
      // keep any "nearest source" results on screen
      if (!$("results").children.length)
        $("map-message").textContent = `${sources.filter((s) => !s.example).length.toLocaleString()} water points from OpenStreetMap and community checks.`;
      // the server is still downloading: ask again shortly
      if (data.loading && attempt < 30) setTimeout(() => loadSources(attempt + 1), 10000);
    } catch (e) {
      $("map-message").textContent = "Water points could not be loaded. Please refresh the page.";
    }
  }

  function distanceKm(aLat, aLng, bLat, bLng) {
    const r = Math.PI / 180;
    const h = Math.sin((bLat - aLat) * r / 2) ** 2 +
      Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin((bLng - aLng) * r / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
  }

  function showNearest(lat, lng) {
    const near = sources.filter((s) => !s.example && !s.landmark).map((s) => ({ ...s, km: distanceKm(lat, lng, s.lat, s.lng) }))
      .sort((a, b) => a.km - b.km);
    let list = near.filter((s) => s.status === "flowing" && s.safety === "safe").slice(0, 8);
    let message = "Nearest sources reported safe and flowing (straight-line distance):";
    if (!list.length) {
      list = near.filter((s) => s.status !== "not_flowing" && s.safety !== "unsafe").slice(0, 8);
      message = list.length
        ? "No source is currently reported safe and flowing. These are the nearest mapped points. They are NOT confirmed, so check them and treat the water."
        : "No water points could be loaded. Check your internet connection and try again.";
    }
    list = list.concat(sources.filter((s) => s.landmark).map((s) => ({ ...s, km: distanceKm(lat, lng, s.lat, s.lng) }))
      .sort((a, b) => a.km - b.km).slice(0, 3));
    $("map-message").textContent = message;
    $("results").replaceChildren(...list.map((s) => {
      const b = el("button", ""); b.type = "button";
      const dot = el("i", ""); dot.className = `dot ${s.status}`;
      const km = s.km < 1 ? `${Math.round(s.km * 1000)} m` : `${s.km.toFixed(1)} km`;
      b.append(dot, el("strong", s.name), ` · ${km} · ${s.landmark ? "Water site, not confirmed for drinking" : LABELS[s.status]}`);
      b.onclick = () => focusSource(s);
      const li = el("li", ""); li.append(b); return li;
    }));
    if (youMarker) youMarker.remove();
    youMarker = L.circleMarker([lat, lng], { radius: 9, color: "#fff", weight: 3, fillColor: "#0b6fd3", fillOpacity: 1 })
      .addTo(map).bindPopup("You are here");
    map.fitBounds([[lat, lng], ...list.map((s) => [s.lat, s.lng])], { padding: [40, 40], maxZoom: 15 });
  }

  const mapReady = initMap();

  $("nearest-btn").onclick = async () => {
    if (!map) return;
    const btn = $("nearest-btn");
    btn.disabled = true;
    $("results").replaceChildren();
    $("map-message").textContent = "Please allow location access so we can find water near you…";
    try {
      const { coords } = await getPosition();
      await mapReady;
      await searchFrom(coords.latitude, coords.longitude);
    } catch (err) {
      $("map-message").textContent = `${locationProblem(err)} Instead, tap the map where you are.`;
      map.once("click", (e) => searchFrom(e.latlng.lat, e.latlng.lng));
      $("map").scrollIntoView({ block: "center" });
    } finally {
      btn.disabled = false;
    }
  };

  async function searchFrom(lat, lng) {
    here = { lat, lng };
    $("map-message").textContent = "Searching for water around you\u2026";
    for (const radius of [5000, 20000, 50000]) {
      const ok = await fetchArea(`(around:${radius},${lat},${lng})`);
      const found = sources.filter((s) => !s.example && !s.landmark && distanceKm(lat, lng, s.lat, s.lng) <= radius / 1000).length;
      if (!ok || found >= 3) break;
    }
    renderDash();
    showNearest(lat, lng);
  }

  // ---------- Report ----------
  let gps = null, locating = false;

  async function locate() {
    if (locating) return;
    locating = true;
    $("gps-btn").disabled = true;
    $("gps-message").textContent = "Please allow location access…";
    try {
      const { coords } = await getPosition();
      gps = { lat: coords.latitude.toFixed(6), lng: coords.longitude.toFixed(6), accuracy: Math.round(coords.accuracy) };
      $("lat").value = gps.lat;
      $("lng").value = gps.lng;
      $("gps-message").textContent = `✅ Location found: ${gps.lat}, ${gps.lng} (accurate to about ${gps.accuracy} m)`;
    } catch (err) {
      $("gps-message").textContent = `${locationProblem(err)} You can type the location below instead.`;
    } finally {
      locating = false;
      $("gps-btn").disabled = false;
    }
  }
  $("gps-btn").onclick = locate;
  document.querySelectorAll("[data-report]").forEach((a) => a.addEventListener("click", () => {
    if (!$("lat").value && !$("lng").value) locate();
  }));

  let previewUrl = null;
  let photo = { file: null, busy: false, url: null };
  let sending = false;

  // Shrinking the picture also removes hidden details such as where it was taken.
  async function shrink(file) {
    const img = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.82));
    return new File([blob], "water-problem.jpg", { type: "image/jpeg" });
  }

  async function preparePhoto(original) {
    const mine = photo = { file: null, busy: !!original, url: null };
    if (!original) return;
    try {
      mine.file = await shrink(original);
      if (mine === photo) $("file-name").textContent = `✅ ${original.name} is ready`;
    } catch {
      if (mine === photo) $("file-name").textContent = "⚠️ Could not read this photo. Attach it in WhatsApp.";
    } finally {
      mine.busy = false;
    }
  }

  $("photo").onchange = () => {
    const file = $("photo").files[0];
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = file ? URL.createObjectURL(file) : null;
    $("preview").hidden = $("file-name").hidden = $("remove-photo").hidden = !file;
    $("drop-empty").hidden = !!file;
    if (file) { $("preview").src = previewUrl; $("file-name").textContent = "Preparing photo…"; }
    preparePhoto(file);
  };
  $("remove-photo").onclick = () => {
    $("photo").value = "";
    $("photo").onchange();
    $("after-submit").hidden = true;
  };

  // Any edit makes an earlier WhatsApp link out of date.
  $("report-form").addEventListener("input", () => { $("after-submit").hidden = true; $("form-error").hidden = true; });

  function fail(message, field) {
    $("form-error").textContent = message;
    $("form-error").hidden = false;
    if (field === "lat") $("coords").open = true;
    (field === "type" ? document.querySelector('input[name="type"]') : $(field)).focus();
  }

  $("report-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (sending) return;
    $("after-submit").hidden = true;
    $("form-error").hidden = true;
    const v = (id) => $(id).value.trim();
    const lat = v("lat"), lng = v("lng"), hasCoords = lat !== "" || lng !== "";

    const type = document.querySelector('input[name="type"]:checked')?.value;
    if (!type) return fail("Please choose a problem type.", "type");
    if (hasCoords && !(lat && lng && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180))
      return fail("Please check the latitude and longitude, or clear both and type a place name.", "lat");
    if (!hasCoords && !v("place")) return fail("Please add your GPS location or type a place name.", "place");
    if (!v("description")) return fail("Please describe the problem.", "description");

    const fromDevice = gps && lat === gps.lat && lng === gps.lng;
    const file = $("photo").files[0];
    if (file && photo.busy) return fail("The photo is still loading. Please press Submit again in a moment.", "photo");

    // Save the photo online first, so WhatsApp gets a permanent link instead of a file name.
    let photoLine = "None", note = "";
    if (file) {
      const mine = photo, btn = e.submitter || document.querySelector("#report-form [type=submit]"), label = btn.textContent;
      photoLine = "I will attach it in this chat";
      if (!mine.url && photo.file && window.uploadReportPhoto) {
        sending = btn.disabled = true;
        try {
          mine.url = await window.uploadReportPhoto(mine.file, (pct) => { btn.textContent = `Uploading photo… ${pct}%`; });
        } catch (err) {
          console.error("Photo upload failed", err);
          note = "⚠️ The photo could not be saved online. Your report is still ready; attach the photo in WhatsApp.";
        } finally {
          sending = btn.disabled = false;
          btn.textContent = label;
        }
        if (mine !== photo) return; // the photo was changed while uploading
      } else if (!mine.url) {
        note = "⚠️ Photo saving is not set up yet. Attach the photo in WhatsApp.";
      }
      if (mine.url) photoLine = mine.url;
    }

    const lines = [
      "*REFILL NEPAL - Water Problem Report*", "",
      `Name: ${v("name") || "Not given"}`,
      `Problem type: ${type}`,
      `Location: ${v("place") || "See GPS coordinates"}`,
      hasCoords ? `GPS: ${lat}, ${lng} (${fromDevice ? `device GPS, about ${gps.accuracy} m` : "entered manually"})` : "GPS: Not provided",
      ...(hasCoords ? [`Map: https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`] : []),
      `Description: ${v("description")}`,
      `Photo: ${photoLine}`
    ];
    const text = lines.join("\n");
    const url = `https://wa.me/${window.WHATSAPP_NUMBER}?text=${encodeURIComponent(text.toWellFormed?.() ?? text)}`;
    $("wa-link").href = url;
    $("photo-note").textContent = note;
    $("photo-note").hidden = !note;
    $("after-submit").hidden = false;
    // If the browser blocks this pop-up after the upload, the button above still works.
    window.open(url, "_blank", "noopener");
  });
})();
