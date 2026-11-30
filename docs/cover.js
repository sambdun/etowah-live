/* Etowah Live: cover photos crossfade every 6 seconds. Holds still when the viewer prefers reduced motion,
   pauses while the tab is hidden, and the dots jump to a photo. */
(() => {
  const slides = [...document.querySelectorAll("#slides .slide")];
  const dots = document.getElementById("dots");
  if (slides.length < 2 || !dots) return;
  const still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let i = 0, timer = null;
  slides.forEach((s, n) => {
    const b = document.createElement("button");
    b.type = "button"; b.setAttribute("aria-label", "Photo " + (n + 1) + ": " + s.alt);
    b.addEventListener("click", () => { go(n); restart(); });
    dots.appendChild(b);
  });
  function go(n) {
    slides[i].classList.remove("on");
    i = (n + slides.length) % slides.length;
    const s = slides[i];
    s.loading = "eager";
    s.classList.remove("on"); void s.offsetWidth; s.classList.add("on");   // restart the slow zoom
    [...dots.children].forEach((d, k) => d.setAttribute("aria-current", String(k === i)));
    const next = slides[(i + 1) % slides.length]; next.loading = "eager";  // fetch the next photo ahead of time
  }
  function restart() { clearInterval(timer); if (!still && !document.hidden) timer = setInterval(() => go(i + 1), 6000); }
  document.addEventListener("visibilitychange", restart);
  go(0); restart();
})();
