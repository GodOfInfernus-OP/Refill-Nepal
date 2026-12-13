// Scroll-driven 3D particles: water drop -> mountain -> ripples
(() => {
  const story = document.querySelector(".story"), canvas = document.getElementById("scene"), ctx = canvas.getContext("2d");
  const slides = story.querySelectorAll(".slide");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const N = innerWidth < 700 ? 900 : 1800, TAU = Math.PI * 2;
  const pts = Array.from({ length: N }, (_, i) => {
    const u = (i + 0.5) / N, a = i * 2.39996, t = u * Math.PI, r = Math.sqrt(u);
    const w = Math.sin(t) * Math.sin(t / 2) * 1.1;
    const peak = Math.max(0, 1 - r) * 1.9 + Math.sin(a * 3) * r * (1 - r) * 0.8;
    const ring = 0.25 + (i % 6) * 0.25;
    return [
      [Math.cos(a) * w, -Math.cos(t) * 1.25, Math.sin(a) * w],
      [Math.cos(a) * r * 1.6, 0.8 - peak, Math.sin(a) * r * 1.6],
      [Math.cos(a) * ring, 0.3, Math.sin(a) * ring]
    ];
  });
  let W, H, px = 0, visible = true;
  const size = () => {
    const d = Math.min(devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = W * d; canvas.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0);
  };
  size(); addEventListener("resize", size);
  addEventListener("pointermove", (e) => { px = e.clientX / innerWidth - 0.5; });
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(story);

  function draw(time) {
    requestAnimationFrame(draw);
    if (!visible) return;
    const box = story.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, -box.top / (box.height - innerHeight))) * 2;
    const k = Math.min(1, Math.floor(p)), f = p - k, ease = f * f * (3 - 2 * f);
    slides.forEach((s, i) => s.classList.toggle("on", i === Math.round(p)));
    const spin = (calm ? 0 : time / 4000) + p * 2 + px, c = Math.cos(spin), s = Math.sin(spin);
    const wide = W > 800, cx = W * (wide ? 0.66 : 0.5), cy = H * (wide ? 0.52 : 0.32);
    const scale = Math.min(W, H) * (wide ? 0.3 : 0.27);
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    pts.forEach((shape, i) => {
      const a = shape[k], b = shape[k + 1];
      let x = a[0] + (b[0] - a[0]) * ease, y = a[1] + (b[1] - a[1]) * ease;
      const z = a[2] + (b[2] - a[2]) * ease;
      if (!calm) y += Math.sin(time / 500 + Math.hypot(x, z) * 6) * 0.08 * (p / 2);
      const rz = x * s + z * c, depth = 3.6 / (3.6 + rz);
      ctx.fillStyle = `hsla(${185 + (i % 40)},95%,${55 - rz * 14}%,.8)`;
      ctx.beginPath();
      ctx.arc(cx + (x * c - z * s) * scale * depth, cy + y * scale * depth, 1.5 * depth * depth, 0, TAU);
      ctx.fill();
    });
  }
  requestAnimationFrame(draw);

  // sections rise in as you scroll
  const io = new IntersectionObserver((list) => list.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add("seen"); io.unobserve(e.target); }
  }), { threshold: 0.08 });
  document.querySelectorAll(".section").forEach((n) => { n.classList.add("reveal"); io.observe(n); });
})();
