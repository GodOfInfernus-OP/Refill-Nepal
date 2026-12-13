// Read-only record for the water point the person picked
(() => {
  const $ = (id) => document.getElementById(id);
  const names = [["Water flow now", 40], ["Flow trend", 30], ["Clarity", 20], ["Household pressure", 10]];
  const cap = (n) => Math.max(0, Math.min(1, n));
  const node = (tag, text) => { const n = document.createElement(tag); n.textContent = text; return n; };
  document.addEventListener("source", ({ detail: s }) => {
    const years = Object.keys(s.history || {}).sort().slice(-5), flow = years.map((y) => Number(s.history[y]) || 0);
    $("h-name").textContent = `${s.name} \u2022 ${s.kind}`;
    $("h-body").hidden = !years.length;
    $("h-note").textContent = s.example ? "SAMPLE DATA: this is a made-up example point, shown to demonstrate the record."
      : years.length ? `Recorded by the community. Last checked: ${s.checked || "not stated"}.`
      : `No flow readings have been recorded for this point yet, so it has no score. ${s.safety_note || ""} Point ID: ${s.id}`;
    if (!years.length) return;
    const top = Math.max(...flow, 1), now = flow[flow.length - 1];
    $("columns").replaceChildren(...years.map((y, i) => {
      const col = node("div", ""), bar = node("i", "");
      col.append(node("span", flow[i]), bar, node("small", y));
      requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.height = `${(flow[i] / top) * 150}px`; }));
      return col;
    }));
    const ratio = [cap(now / 10), years.length > 1 && flow[0] ? cap(now / flow[0]) : null,
      s.ntu != null ? cap(1 - (s.ntu - 5) / 20) : null, s.households ? cap(now * 1440 / s.households / 100) : null];
    let got = 0, possible = 0;
    $("parts").replaceChildren(...names.map(([name, max], i) => {
      const row = node("div", ""), bar = node("div", ""), fill = node("u", "");
      row.className = "part"; bar.className = "bar"; bar.append(fill);
      const points = ratio[i] == null ? null : Math.round(ratio[i] * max);
      if (points != null) { got += points; possible += max; }
      row.append(node("span", name), node("em", points == null ? "Not recorded" : `${points}/${max}`), bar);
      requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.width = `${(ratio[i] || 0) * 100}%`; }));
      return row;
    }));
    const score = Math.round((got / possible) * 100);
    $("score").textContent = score;
    $("ring").style.setProperty("--p", score);
  });
})();
