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

  function el(tag, text) { const n = document.createElement(tag); n.textContent = text; return n; }

  function popup(s) {
    const box = el("div", "");
    box.className = "popup";
    box.append(el("b", s.name), el("p", `${s.kind} · ${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}`),
      el("p", `Status: ${LABELS[s.status]}`), el("p", `Safety: ${s.safety_note || "No information."}`),
      el("p", s.checked ? `Last checked: ${s.checked}` : `Source: ${s.origin} (not checked by us)`));
    const link = el("a", "Get directions");
    link.href = `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`;
    link.target = "_blank"; link.rel = "noopener";
    const sat = el("a", "See in Google satellite");
    sat.href = `https://www.google.com/maps/@?api=1&map_action=map&center=${s.lat},${s.lng}&zoom=18&basemap=satellite`;
    sat.target = "_blank"; sat.rel = "noopener";
    if (!s.example) box.append(link, el("br", ""), sat);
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
    await loadSources(0);
  }

  async function loadSources(attempt) {
    try {
      const res = await fetch("/api/sources");
      if (!res.ok) throw new Error(res.status);
      const data = await res.json();
      sources = data.sources;
      dots.clearLayers();
      markers.clear();
      // draw checked and coloured points last so they sit on top of grey ones
      [...sources].sort((a, b) => (a.status !== "unknown") - (b.status !== "unknown")).forEach((s) => {
        const m = L.circleMarker([s.lat, s.lng], { radius: s.example ? 9 : 7, color: s.example ? "#10213a" : "#fff", weight: s.example ? 2 : 1.5, dashArray: s.example ? "3 3" : null, fillColor: COLORS[s.status], fillOpacity: 1 })
          .bindPopup(() => popup(s), { maxWidth: 240, autoPanPaddingTopLeft: [56, 105], autoPanPaddingBottomRight: [16, 16] }).addTo(dots);
        markers.set(s.id, m);
      });
      // keep any "nearest source" results on screen
      if (!$("results").children.length)
        $("map-message").textContent = data.warning || `${sources.filter((s) => !s.example).length.toLocaleString()} water points from OpenStreetMap and community checks.`;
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
    const near = sources.filter((s) => !s.example).map((s) => ({ ...s, km: distanceKm(lat, lng, s.lat, s.lng) }))
      .sort((a, b) => a.km - b.km);
    let list = near.filter((s) => s.status === "flowing" && s.safety === "safe").slice(0, 3);
    let message = "Nearest sources reported safe and flowing (straight-line distance):";
    if (!list.length) {
      list = near.filter((s) => s.status !== "not_flowing" && s.safety !== "unsafe").slice(0, 3);
      message = list.length
        ? "No source is currently reported safe and flowing. These are the nearest mapped points. They are NOT confirmed, so check them and treat the water."
        : "No water points are available to search right now.";
    }
    $("map-message").textContent = message;
    $("results").replaceChildren(...list.map((s) => {
      const b = el("button", ""); b.type = "button";
      const dot = el("i", ""); dot.className = `dot ${s.status}`;
      const km = s.km < 1 ? `${Math.round(s.km * 1000)} m` : `${s.km.toFixed(1)} km`;
      b.append(dot, el("strong", s.name), ` · ${km} · ${LABELS[s.status]}`);
      b.onclick = () => { map.setView([s.lat, s.lng], 16, { animate: false }); markers.get(s.id).openPopup(); $("map").scrollIntoView({ block: "center" }); };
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
      showNearest(coords.latitude, coords.longitude);
    } catch (err) {
      $("map-message").textContent = locationProblem(err);
    } finally {
      btn.disabled = false;
    }
  };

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
  let photo = { file: null, link: "", busy: false };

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
    const mine = photo = { file: null, link: "", busy: !!original };
    if (!original) return;
    try {
      mine.file = await shrink(original);
      const body = new FormData();
      body.append("photo", mine.file);
      const res = await fetch("/api/photo", { method: "POST", body });
      if (!res.ok) throw new Error(res.status);
      const { path } = await res.json();
      // A link to your own computer is no use to the person receiving it.
      const local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname);
      if (!local) mine.link = location.origin + path;
      if (mine === photo) $("file-name").textContent = `✅ ${original.name} is ready`;
    } catch (err) {
      if (mine === photo) $("file-name").textContent = "⚠️ Could not prepare a link. Please attach the photo in WhatsApp.";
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

  $("report-form").addEventListener("submit", (e) => {
    e.preventDefault();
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
    const lines = [
      "*REFILL NEPAL - Water Problem Report*", "",
      `Name: ${v("name") || "Not given"}`,
      `Problem type: ${type}`,
      `Location: ${v("place") || "See GPS coordinates"}`,
      hasCoords ? `GPS: ${lat}, ${lng} (${fromDevice ? `device GPS, about ${gps.accuracy} m` : "entered manually"})` : "GPS: Not provided",
      ...(hasCoords ? [`Map: https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`] : []),
      `Description: ${v("description")}`,
      `Photo: ${!file ? "None" : photo.link || "I will attach it in this chat"}`
    ];
    const url = `https://wa.me/${window.WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join("\n").toWellFormed?.() ?? lines.join("\n"))}`;
    $("wa-link").href = url;
    const share = { files: photo.file ? [photo.file] : [], text: lines.join("\n") };
    $("share-box").hidden = !(photo.file && navigator.canShare?.(share));
    $("share-btn").onclick = () => navigator.share(share).catch(() => {});
    $("after-submit").hidden = false;
    window.open(url, "_blank", "noopener");
  });
})();
