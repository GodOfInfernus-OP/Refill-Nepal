// 3D tilt that follows the finger or mouse
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  document.querySelectorAll(".tilt, .choice").forEach((c) => {
    const reset = () => { c.style.transform = ""; };
    c.addEventListener("pointermove", (e) => {
      const r = c.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      c.style.transform = `perspective(600px) rotateX(${-y * 14}deg) rotateY(${x * 14}deg)`;
    });
    ["pointerleave", "pointerup", "pointercancel"].forEach((n) => c.addEventListener(n, reset));
  });
}
