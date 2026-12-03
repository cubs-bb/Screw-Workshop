(function (root) {
  "use strict";

  const minimumMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const enabled = () => !minimumMotion.matches && typeof Element.prototype.animate === "function";

  function frames(el, keyframes, options, signal) {
    if (signal.aborted) return Promise.resolve();
    const animation = el.animate(keyframes, options);
    const cancel = () => animation.cancel();
    signal.addEventListener("abort", cancel, { once: true });
    return animation.finished.catch(() => {}).finally(() => signal.removeEventListener("abort", cancel));
  }

  function tween(duration, draw, signal) {
    if (signal.aborted) return Promise.resolve();
    return new Promise(resolve => {
      let id;
      let start;
      function stop() {
        cancelAnimationFrame(id);
        signal.removeEventListener("abort", stop);
        resolve();
      }
      function tick(now) {
        start ??= now;
        const t = Math.min(1, (now - start) / duration);
        draw(t);
        if (t === 1) stop();
        else id = requestAnimationFrame(tick);
      }
      signal.addEventListener("abort", stop, { once: true });
      id = requestAnimationFrame(tick);
    });
  }

  function pause(duration, signal) {
    if (signal.aborted) return Promise.resolve();
    return new Promise(resolve => {
      const timeout = setTimeout(stop, duration);
      function stop() {
        clearTimeout(timeout);
        signal.removeEventListener("abort", stop);
        resolve();
      }
      signal.addEventListener("abort", stop, { once: true });
    });
  }

  function swing(event, draw, signal) {
    const distance = Math.abs(event.to - event.from);
    const time = Math.min(385, 130 + distance * 2.1);
    return tween(time, t => {
      let progress = (1 - Math.cos(t * Math.PI)) / 2;
      if (event.contact) {
        // Rebound stays inside the traversed arc and cannot cross the contact.
        progress = t < .8 ? (t / .8) ** 1.55 : 1 - Math.min(.15, 2.4 / distance) * Math.sin((t - .8) / .2 * Math.PI);
      }
      draw(event.from + (event.to - event.from) * progress);
    }, signal);
  }

  function drop(el, board, angle, type, signal) {
    const centerY = parseFloat(el.style.top) / 100 * board.clientHeight;
    const distance = board.clientHeight - centerY + el.getBoundingClientRect().height / 2 + 34;
    const shift = angle > 0 ? 10 : -10;
    const travel = (x, y, rotate, scale = 1) =>
      "translate(calc(-50% + " + x + "px), calc(-50% + " + y + "px)) rotate(" + rotate + "deg) scale(" + scale + ")";
    el.style.zIndex = 96;
    return frames(el, [
      { transform: travel(0, 0, angle), offset: 0, easing: "ease-out" },
      { transform: travel(shift * .3, -4, angle + shift * .18, type === "break" ? 1.11 : 1.05),
        opacity: type === "break" ? .7 : 1, offset: .2, easing: "cubic-bezier(.52,.02,.94,.74)" },
      { transform: travel(shift, distance, angle + shift * 2.6, 1.02), opacity: .85, offset: 1 }
    ], { duration: type === "break" ? 265 : 410, fill: "both" }, signal);
  }

  async function fly(token, from, target, fromBoard, signal) {
    const fromX = from.left + from.width / 2;
    const fromY = from.top + from.height / 2;
    const toX = target.left + target.width / 2;
    const toY = target.top + target.height / 2;
    const dx = toX - fromX;
    const dy = toY - fromY;
    const landingScale = target.width * .77 / from.width;
    Object.assign(token.style, {
      left: fromX + "px", top: fromY + "px", width: from.width + "px", height: from.height + "px"
    });
    document.getElementById("motion-layer").append(token);
    const at = (x, y, spin, size) =>
      "translate(-50%,-50%) translate(" + x + "px," + y + "px) rotate(" + spin + "deg) scale(" + size + ")";
    const side = Math.sign(dx || 1) * Math.min(62, Math.max(20, Math.abs(dy) * .20));
    const crest = Math.min(55, Math.max(18, Math.abs(dy) * .17));
    const lift = fromBoard ? 13 : 7;
    const spin = fromBoard ? 330 : 150;
    try {
      await frames(token, [
        { transform: at(0, 0, 0, 1), offset: 0, easing: "ease-out" },
        { transform: at(0, -lift, spin * .36, fromBoard ? 1.20 : 1.10), offset: .24, easing: "ease-in-out" },
        { transform: at(dx * .52 + side, dy * .48 - crest, spin * .79, (landingScale + 1) / 2 + .13), offset: .60, easing: "ease-out" },
        { transform: at(dx, dy, spin, landingScale * 1.07), offset: .91, easing: "ease-in" },
        { transform: at(dx, dy, spin, landingScale), offset: 1 }
      ], { duration: fromBoard ? 455 : 325, fill: "both" }, signal);
    } finally {
      token.remove();
    }
  }

  root.WorkshopMotion = { enabled, frames, pause, swing, drop, fly };
})(globalThis);
