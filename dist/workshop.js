(() => {
  "use strict";

  const puzzle = window.WorkshopPuzzle;
  const motion = window.WorkshopMotion;
  const { levels, palette, materials } = puzzle;
  const byId = id => document.getElementById(id);
  const board = byId("board");
  const dialog = byId("dialog");
  const racks = byId("racks");
  const bufferSlots = byId("buffer-slots");
  const storageKey = "screw-workshop-v2";
  const boardRevision = 2;
  const tools = {
    drill: { name: "Drill", line: "Add a slot", detail: "Adds one holding slot for this level, up to seven.", price: 45 },
    hammer: { name: "Hammer", line: "Break a plate", detail: "Breaks the selected plate and leaves its screws to sort.", price: 65 },
    magnet: { name: "Magnet", line: "Collect a screw", detail: "Removes one exposed screw that fits an open box.", price: 40 },
    box: { name: "Spare Box", line: "Add a box", detail: "Opens a third color box for this level.", price: 55 }
  };

  function fresh() {
    return { version: 2, layout: "portrait", boardRevision, index: 0, state: puzzle.initial(levels[0]), cleared: [], coins: 80,
      inventory: { drill: 1, hammer: 1, magnet: 1, box: 1 }, streak: 0, sound: true };
  }

  function read(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }

  function load() {
    const current = read(storageKey);
    if (current?.version === 2 && levels[current.index] && current.state?.angles?.length === levels[current.index].plates.length &&
      current.inventory && Array.isArray(current.cleared)) {
      const isPortrait = current.layout === "portrait";
      if (isPortrait && current.boardRevision === boardRevision) return { data: current, updated: false };
      const restore = isPortrait ? puzzle.settledState : puzzle.portraitState;
      current.state = restore(levels[current.index], current.state);
      current.layout = "portrait";
      current.boardRevision = boardRevision;
      return { data: current, migrated: true, updated: false };
    }
    const legacy = read("screw-workshop-v1");
    if (legacy?.version !== 1 || !levels[legacy.index]) return { data: fresh(), updated: false };

    const data = fresh();
    data.index = legacy.index;
    data.cleared = legacy.cleared ?? [];
    data.coins = legacy.coins ?? data.coins;
    data.inventory = { ...data.inventory, ...legacy.inventory };
    data.sound = legacy.sound ?? data.sound;
    data.streak = legacy.streak ?? data.streak;
    const currentLevel = levels[data.index];
    data.state = puzzle.initial(currentLevel);
    if (legacy.state?.status === "won") {
      data.state = { ...data.state, mask: 0, active: [null, null], next: currentLevel.boxes.length,
        turns: currentLevel.total, status: "won" };
    }
    return { data, migrated: true, updated: legacy.state?.status !== "won" && legacy.state?.turns > 0 };
  }

  const loaded = load();
  const save = loaded.data;
  let note = loaded.updated ? "A physics update restarted this attempt. Your cleared levels and tools were saved." : "";
  let suggested = -1;
  let hammerSelected = false;
  let builtFor = -1;
  let parts = [];
  let screws = [];
  let audioContext;
  let presentation;
  let dialogKind = "";

  const level = () => levels[save.index];
  const state = () => save.state;
  const record = () => {
    try { localStorage.setItem(storageKey, JSON.stringify(save)); } catch {}
  };

  function button(label, className, action) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = className;
    el.textContent = label;
    el.addEventListener("click", action);
    return el;
  }

  function tone(el, color) {
    const c = palette[color];
    el.style.setProperty("--tone", c.color);
    el.style.setProperty("--tone-deep", c.dark);
    el.style.setProperty("--tone-light", c.light);
  }

  function fastener(color, extra = "") {
    const el = document.createElement("span");
    el.className = "fastener cut-" + palette[color].cut + (extra ? " " + extra : "");
    el.setAttribute("aria-hidden", "true");
    tone(el, color);
    return el;
  }

  function fillHole(el, color) {
    el.replaceChildren();
    if (color) el.append(fastener(color, "mini-fastener"));
  }

  function slot(color) {
    const el = document.createElement("span");
    el.className = "hole";
    el.setAttribute("aria-hidden", "true");
    if (color) fillHole(el, color);
    return el;
  }

  function position(el, item) {
    el.style.left = item.x / puzzle.width * 100 + "%";
    el.style.top = item.y / puzzle.height * 100 + "%";
  }

  function drawPose(el, pose) {
    position(el, pose);
    el.style.setProperty("--angle", pose.angle + "deg");
  }

  function buildBoard() {
    builtFor = save.index;
    board.replaceChildren();
    parts = level().plates.map(plate => {
      const part = button("", "plate", () => breakPlate(plate.id));
      const [light, mid, edge] = materials[plate.material];
      part.style.setProperty("--plate-light", light);
      part.style.setProperty("--plate-mid", mid);
      part.style.setProperty("--plate-edge", edge);
      part.style.width = plate.w / puzzle.width * 100 + "%";
      part.style.height = plate.h / puzzle.height * 100 + "%";
      part.setAttribute("aria-label", "Break plate " + (plate.id + 1));
      part.dataset.plate = plate.id;
      part.append(...plate.holes.map(hole => {
        const port = document.createElement("span");
        port.className = "plate-port";
        port.style.left = (50 + hole.offset / plate.w * 100) + "%";
        return port;
      }));
      board.append(part);
      return part;
    });
    screws = level().plates.flatMap(plate => plate.holes.map(screw => {
      const head = button("", "screw", event => removeScrew(screw.id, event.detail === 0));
      head.dataset.screw = screw.id;
      head.dataset.color = screw.color;
      head.style.zIndex = plate.layer * 10 + 7;
      head.setAttribute("aria-label", palette[screw.color].name + " screw");
      head.append(fastener(screw.color));
      position(head, screw);
      board.append(head);
      return head;
    }));
  }

  function renderBoard() {
    if (builtFor !== save.index) buildBoard();
    const current = puzzle.board(level(), state());
    board.setAttribute("aria-busy", String(Boolean(presentation)));
    for (const plate of current.plates) {
      const part = parts[plate.id];
      drawPose(part, plate);
      part.style.zIndex = plate.layer * 10 + 6;
      part.hidden = !plate.present;
      part.disabled = Boolean(presentation) || !hammerSelected || !plate.present;
      part.tabIndex = part.disabled ? -1 : 0;
    }
    renderScrews(current);
  }

  function renderScrews(current) {
    const logical = state();
    const moving = presentation?.mechanical;
    const drawn = moving ? {
      ...logical, mask: logical.mask | moving.fallingPins, angles: moving.angles, broken: moving.broken
    } : logical;
    for (const screw of (current ?? puzzle.board(level(), drawn)).screws) {
      const head = screws[screw.id];
      const hidden = !(logical.mask & (1 << screw.id));
      if (head.hidden !== hidden) head.hidden = hidden;
      const covered = String(screw.covered);
      const disabled = screw.covered || logical.status !== "playing";
      if (head.disabled !== disabled) {
        head.disabled = disabled;
        head.tabIndex = disabled ? -1 : 0;
      }
      if (head.dataset.covered !== covered) {
        head.dataset.covered = covered;
        head.setAttribute("aria-hidden", covered);
      }
      head.classList.toggle("queued", Boolean(presentation?.taps.has(screw.id)));
      head.classList.toggle("suggested", suggested === screw.id && !head.disabled);
    }
  }

  function labelRack(el, box) {
    el.dataset.count = box.count;
    el.setAttribute("aria-label", palette[box.color].name + " box, " + box.count + " of 3 filled");
  }

  function createRack(box) {
    const el = document.createElement("div");
    el.className = "rack" + (box ? "" : " empty");
    const label = document.createElement("div");
    label.className = "rack-label";
    const marker = document.createElement("span");
    marker.className = "rack-marker";
    marker.setAttribute("aria-hidden", "true");
    const title = document.createElement("strong");
    title.textContent = box ? palette[box.color].name : "Sorted";
    const tally = document.createElement("span");
    tally.className = "rack-tally";
    tally.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 3; i++) tally.append(document.createElement("i"));
    label.append(marker, title, tally);
    const sockets = document.createElement("div");
    sockets.className = "rack-sockets";
    sockets.append(...Array.from({ length: 3 }, (_, i) => slot(box && i < box.count ? box.color : null)));
    if (box) {
      el.setAttribute("role", "group");
      el.dataset.box = box.id;
      tone(el, box.color);
      labelRack(el, box);
    }
    el.append(label, sockets);
    return el;
  }

  function lane(box) {
    const el = document.createElement("div");
    el.className = "rack-lane";
    el.append(createRack(box));
    return el;
  }

  function renderRacks() {
    racks.dataset.size = state().boxCount;
    racks.replaceChildren(...state().active.map(lane));
  }

  function labelBuffer(buffer, capacity) {
    const filled = buffer.filter(Boolean);
    bufferSlots.setAttribute("aria-label", "Holding tray, " + (filled.map(color => palette[color].name).join(", ") || "empty"));
    byId("buffer-count").textContent = filled.length + " / " + capacity;
    bufferSlots.closest(".buffer").classList.toggle("danger", filled.length >= capacity - 1);
    byId("buffer-note").textContent = filled.length >= capacity - 1 ? "Tray nearly full" : "For colors without a box";
  }

  function writeBuffer(buffer, capacity) {
    bufferSlots.replaceChildren(...Array.from({ length: capacity }, (_, i) => slot(buffer[i])));
    labelBuffer(buffer, capacity);
  }

  function renderProgress(updateBuffer = true) {
    const { turns, status, capacity, buffer } = state();
    byId("level-counter").textContent = "Level " + String(save.index + 1).padStart(2, "0");
    byId("level-mode").textContent = level().mode;
    byId("level-mode").dataset.mode = level().mode;
    byId("level-name").textContent = level().name;
    byId("progress-count").textContent = turns + " / " + level().total;
    byId("progress-bar").max = level().total;
    byId("progress-bar").value = turns;
    const queued = level().boxes.length - state().next;
    byId("box-queue").textContent = queued ? queued + (queued === 1 ? " box left" : " boxes left") : "Last batch";
    if (updateBuffer) writeBuffer(buffer, capacity);
    const tip = status === "won" ? "All screws sorted." : status === "lost" ? "The holding tray is full. Use a tool or restart." : level().tip;
    byId("status-copy").textContent = note || tip;
    byId("restart").innerHTML = !presentation && status === "won" && save.index < levels.length - 1 ?
      "Next Level" : '<span aria-hidden="true">↻</span>Restart';
  }

  function makeControls() {
    for (const [key, item] of Object.entries(tools)) {
      const el = button("", "tool", () => useTool(key));
      el.dataset.tool = key;
      el.innerHTML = '<span class="tool-icon"><i class="icon icon-' + key + '" aria-hidden="true"></i></span>' +
        '<span class="tool-copy"><strong>' + item.name + '</strong><small>' + item.line + '</small></span><span class="tool-counter"></span>';
      el.title = item.detail;
      byId("tools").append(el);
    }
  }

  function renderControls() {
    byId("coins").textContent = save.coins;
    byId("shop").setAttribute("aria-label", "Tool Shop, " + save.coins + " coins");
    byId("sound").setAttribute("aria-pressed", String(save.sound));
    byId("hint").disabled = Boolean(presentation) || state().status !== "playing";
    document.querySelectorAll("[data-dialog]").forEach(el => { el.disabled = Boolean(presentation); });
    for (const el of byId("tools").children) {
      const key = el.dataset.tool;
      const count = save.inventory[key];
      el.querySelector(".tool-counter").textContent = count;
      el.disabled = Boolean(presentation);
      el.setAttribute("aria-label", tools[key].name + ", " + count + " remaining. " + tools[key].detail);
      if (key === "hammer") el.setAttribute("aria-pressed", String(hammerSelected));
    }
  }

  function render() {
    renderBoard();
    renderRacks();
    renderProgress();
    renderControls();
  }

  function play(kind) {
    if (!save.sound || !window.AudioContext) return;
    try {
      audioContext ||= new AudioContext();
      if (audioContext.state === "suspended") audioContext.resume().catch(() => {});
      const frequencies = { lift: [330, 475], land: [510], buffer: [265], contact: [150], box: [535, 690],
        win: [523, 659, 784], lost: [290, 180], tool: [370, 500] };
      frequencies[kind].forEach((frequency, index) => {
        const at = audioContext.currentTime + index * .065;
        const osc = audioContext.createOscillator();
        const volume = audioContext.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(frequency, at);
        osc.frequency.exponentialRampToValueAtTime(frequency * .78, at + .105);
        volume.gain.setValueAtTime(index === 0 ? .07 : .045, at);
        volume.gain.exponentialRampToValueAtTime(.001, at + .125);
        osc.connect(volume).connect(audioContext.destination);
        osc.start(at);
        osc.stop(at + .135);
      });
    } catch {}
  }

  function flightFrom(el) {
    return el?.querySelector(".fastener")?.getBoundingClientRect();
  }

  async function placeScrew(token, event) {
    const { sorting, controller: { signal } } = token;
    const box = event.type === "shelve" ? racks.children[event.lane].firstElementChild : null;
    const target = box ? box.querySelectorAll(".hole")[event.slot] : bufferSlots.children[event.slot];
    const fromBoard = event.screw !== undefined;
    const buffered = fromBoard ? null : bufferSlots.children[event.fromBuffer];
    const from = fromBoard ? event.source : flightFrom(buffered);
    if (from?.width) {
      buffered?.classList.add("in-flight");
      await motion.fly(fastener(event.color, "flying"), from, target.getBoundingClientRect(), fromBoard, signal);
    }
    if (signal.aborted) return;
    fillHole(target, event.color);
    if (box) {
      labelRack(box, { color: event.color, count: Number(box.dataset.count) + 1 });
    } else {
      sorting.buffer[event.slot] = event.color;
      labelBuffer(sorting.buffer, sorting.capacity);
    }
    if (buffered) {
      sorting.buffer.splice(event.fromBuffer, 1);
      writeBuffer(sorting.buffer, sorting.capacity);
    }
    play(box ? "land" : "buffer");
    target.firstElementChild.classList.add("landed");
  }

  async function changeRack(token, event) {
    const { sorting, controller: { signal } } = token;
    if (event.type === "expand") {
      sorting.capacity++;
      writeBuffer(sorting.buffer, sorting.capacity);
      return;
    }
    if (event.type === "shelve") return placeScrew(token, event);
    const rail = racks.children[event.lane];
    if (rail) {
      await motion.pause(96, signal);
      if (signal.aborted) return;
      play("box");
      await motion.frames(rail.firstElementChild, [
        { transform: "translateX(0)" }, { transform: "translateX(45%)", opacity: 0 }
      ], { duration: 100, easing: "ease-in" }, signal);
    }
    if (signal.aborted) return;
    if (rail) rail.replaceChildren(createRack(event.box));
    else {
      racks.dataset.size = "3";
      racks.append(lane(event.box));
    }
    await motion.frames(racks.children[event.lane].firstElementChild, [
      { transform: "translateX(-32%)", opacity: 0 }, { transform: "translateX(0)", opacity: 1 }
    ], { duration: 125, easing: "ease-out" }, signal);
  }

  function sortScrews(token) {
    const { sorting } = token;
    if (presentation !== token || sorting.changingRack) return;
    // Board screws have distinct destinations until a rack swap or a buffer transfer changes the slots.
    while (sorting.events[0]?.screw !== undefined) {
      const flight = placeScrew(token, sorting.events.shift());
      sorting.flights.add(flight);
      flight.then(() => {
        sorting.flights.delete(flight);
        sortScrews(token);
      }, error => recoverPresentation(token, error));
    }
    if (sorting.flights.size) return;
    const change = sorting.events.shift();
    if (!change) return finishWhenIdle(token);
    sorting.changingRack = true;
    changeRack(token, change).then(() => {
      sorting.changingRack = false;
      sortScrews(token);
    }, error => recoverPresentation(token, error));
  }

  async function plateAnimation(token, events, next, extracting) {
    const { mechanical: moving, controller: { signal } } = token;
    if (extracting) await motion.pause(70, signal);
    if (signal.aborted) return;
    const finalPoses = puzzle.board(level(), next).plates;
    for (const move of events) {
      if (signal.aborted) return;
      const part = parts[move.plate];
      if (move.type === "swing") {
        const { pin } = finalPoses[move.plate];
        await motion.swing(move, angle => {
          const radians = angle * Math.PI / 180;
          drawPose(part, { x: pin.x - pin.offset * Math.cos(radians), y: pin.y - pin.offset * Math.sin(radians), angle });
          moving.angles[move.plate] = angle;
          renderScrews();
        }, signal, () => play("contact"));
      } else {
        drawPose(part, move.pose);
        await motion.drop(part, board, move.pose.angle, move.type, signal);
        if (!signal.aborted) {
          part.hidden = true;
          moving.fallingPins &= ~level().plates[move.plate].pinMask;
          if (move.type === "break") moving.broken[move.plate] = true;
          renderScrews();
          play("contact");
        }
      }
    }
  }

  function unlockReward() {
    const unlocked = !save.cleared.includes(save.index);
    if (!unlocked) return { unlocked, earned: 0, streakReward: 0 };
    save.cleared.push(save.index);
    save.streak++;
    const streakReward = save.streak % 3 === 0 ? 30 : 0;
    const earned = level().reward + streakReward;
    save.coins += earned;
    return { unlocked, earned, streakReward };
  }

  function finish(token, { show = true, keepSorting = false } = {}) {
    if (presentation !== token) return;
    presentation = null;
    token.controller.abort();
    if (!show) return;
    if (keepSorting) {
      renderBoard();
      renderProgress(false);
      renderControls();
    } else render();
    const status = state().status;
    if (status === "won") {
      play("win");
      openDialog("won", token.reward);
    } else if (status === "lost") {
      play("lost");
      openDialog("lost");
    } else if (token.keyboard) board.querySelector('.screw:not([hidden]):not(:disabled)')?.focus({ preventScroll: true });
  }

  function finishWhenIdle(token) {
    const { sorting } = token;
    if (presentation === token && !token.mechanical && !token.taps.size &&
      !sorting.events.length && !sorting.flights.size && !sorting.changingRack) finish(token, { keepSorting: true });
  }

  function interruptPresentation() {
    const token = presentation;
    if (!token) return;
    finish(token);
    for (const [id, keyboard] of token.taps) {
      if (state().status !== "playing") break;
      removeScrew(id, keyboard, true);
    }
  }

  function recoverPresentation(token, error) {
    if (presentation !== token) return;
    console.error(error);
    interruptPresentation();
  }

  function startPlateAnimation(token, result, before, extracting) {
    const fallingPins = result.motions.reduce((pins, move) => move.type === "fall" ?
      pins | (before.mask & level().plates[move.plate].pinMask) : pins, 0);
    const layers = new Set(result.motions.map(move => level().plates[move.plate].layer));
    token.mechanical = { angles: [...before.angles], broken: { ...before.broken }, fallingPins, layers };
    plateAnimation(token, result.motions, result.state, extracting).then(() => {
      if (presentation !== token) return;
      token.mechanical = null;
      renderBoard();
      // Keep the order of taps that need the moving plates to settle before they can be processed.
      for (const [id, keyboard] of token.taps) {
        if (presentation !== token || token.mechanical || state().status !== "playing") break;
        token.taps.delete(id);
        takeScrew(id, keyboard);
      }
      renderScrews();
      finishWhenIdle(token);
    }, error => recoverPresentation(token, error));
  }

  function present(result, { id, keyboard = false, tool = false, instant = false } = {}) {
    const before = state();
    const source = id === undefined ? null : flightFrom(screws[id]);
    const token = presentation ??= {
      controller: new AbortController(), keyboard, reward: null, mechanical: null, taps: new Map(),
      sorting: { buffer: [...before.buffer], capacity: before.capacity, events: [], flights: new Set(), changingRack: false }
    };
    token.keyboard = keyboard;
    save.state = result.state;
    if (state().status === "won") token.reward = unlockReward();
    if (state().status === "lost") save.streak = 0;
    if (state().status !== "playing") token.taps.clear();
    if (state().status === "playing" && state().buffer.length === state().capacity - 1) {
      note = "One holding slot left. Look for screws that fit an open box.";
    }
    record();
    if (dialog.open && dialogKind === "lost" && state().status !== "lost") dialog.close();
    if (tool) play("tool");
    else if (id !== undefined) play("lift");
    if (instant || !motion.enabled() || document.hidden) {
      finish(token);
      return;
    }
    if (result.motions.length) startPlateAnimation(token, result, before, id !== undefined);
    board.setAttribute("aria-busy", "true");
    renderScrews();
    renderControls();
    renderProgress(false);
    token.sorting.events.push(...result.sorting.map(event => ({ ...event, source })));
    sortScrews(token);
  }

  function queueTap(id, keyboard) {
    presentation.taps.set(id, keyboard);
    screws[id].classList.add("queued");
  }

  function takeScrew(id, keyboard, instant) {
    const screw = puzzle.board(level(), state()).available.find(item => item.id === id);
    if (!screw) return;
    if (hammerSelected && !state().broken[screw.plate]) {
      breakPlate(screw.plate);
      return;
    }
    const result = puzzle.take(level(), state(), screw, true);
    const moving = presentation?.mechanical;
    // The contact geometry for a moving plate stays fixed until its sweep is complete.
    if (moving && (result.motions.length || moving.layers.has(screw.layer))) {
      queueTap(id, keyboard);
      return;
    }
    note = "";
    suggested = -1;
    present(result, { id, keyboard, instant });
  }

  function removeScrew(id, keyboard = false, instant = false) {
    if (state().status !== "playing" || presentation?.taps.has(id)) return;
    if (presentation?.taps.size) queueTap(id, keyboard);
    else takeScrew(id, keyboard, instant);
  }

  function levelLocked(index) {
    return index > 0 && !save.cleared.includes(index) && !save.cleared.includes(index - 1);
  }

  function selectLevel(index, reset = false) {
    if (!levels[index] || levelLocked(index)) return;
    dialog.close();
    if (index === save.index && !reset && state().status === "playing") return;
    if (presentation) finish(presentation, { show: false });
    if (state().status !== "won" && state().turns > 0) save.streak = 0;
    save.index = index;
    save.state = puzzle.initial(level());
    suggested = -1;
    hammerSelected = false;
    note = "";
    builtFor = -1;
    record();
    render();
    byId("level-name").setAttribute("tabindex", "-1");
    byId("level-name").focus({ preventScroll: true });
  }

  function breakPlate(id) {
    if (presentation || !hammerSelected || !save.inventory.hammer || state().status !== "playing") return;
    const plate = puzzle.board(level(), state()).plates[id];
    if (!plate?.present) return;
    save.inventory.hammer--;
    hammerSelected = false;
    suggested = -1;
    note = "Plate removed. Its screws are still on the board.";
    present(puzzle.breakPlate(level(), state(), id), { tool: true });
  }

  function message(text) {
    note = text;
    byId("status-copy").textContent = note;
  }

  function useTool(key) {
    if (presentation) return;
    if (state().status === "won") return message("This level is already complete.");
    if (!save.inventory[key]) return openDialog("shop");
    if (key === "hammer") {
      if (state().status === "lost") return message("Use a drill or spare box to make room first.");
      hammerSelected = !hammerSelected;
      suggested = -1;
      note = hammerSelected ? "Choose a plate to break. Tap Hammer again to cancel." : "";
      renderBoard();
      renderControls();
      renderProgress();
      return;
    }
    if (key === "magnet") {
      if (state().status === "lost") return message("Use a drill or spare box to make room first.");
      const matches = puzzle.board(level(), state()).available.filter(screw => state().active.some(box => box?.color === screw.color));
      if (!matches.length) return message("No exposed screws fit an open box right now.");
      const suggestion = puzzle.solve(level(), state())?.[0];
      const chosen = matches.find(screw => screw.id === suggestion) ?? matches.at(-1);
      hammerSelected = false;
      save.inventory.magnet--;
      removeScrew(chosen.id);
      return;
    }
    const result = puzzle.extend(level(), state(), key, true);
    if (!result) return message(key === "drill" ? "The holding tray is at maximum capacity." : "You can't open another box right now.");
    save.inventory[key]--;
    hammerSelected = false;
    suggested = -1;
    note = key === "drill" ? "Added one holding slot." : "Opened a third color box.";
    present(result, { tool: true });
  }

  function hint() {
    if (presentation || state().status !== "playing") return;
    hammerSelected = false;
    suggested = puzzle.solve(level(), state())?.[0] ?? -1;
    note = suggested >= 0 ? "Try the highlighted " + palette[screws[suggested].dataset.color].name.toLowerCase() + " screw." :
      "No move found. Try making room with a tool or restarting.";
    renderBoard();
    renderProgress();
    renderControls();
    if (suggested >= 0) screws[suggested].focus({ preventScroll: true });
  }

  function renderLevelPicker(body) {
    const caption = document.createElement("p");
    caption.className = "level-caption";
    caption.textContent = save.cleared.length + " / " + levels.length + " levels cleared";
    const grid = document.createElement("div");
    grid.className = "stages";
    levels.forEach((stage, index) => {
      const tile = button("", "stage", () => selectLevel(index));
      const number = document.createElement("b");
      const name = document.createElement("span");
      number.textContent = String(index + 1).padStart(2, "0");
      name.textContent = stage.name;
      tile.append(number, name);
      tile.disabled = levelLocked(index);
      tile.dataset.mode = stage.mode;
      tile.dataset.cleared = String(save.cleared.includes(index));
      tile.setAttribute("aria-current", String(index === save.index));
      grid.append(tile);
    });
    body.append(caption, grid);
  }

  function renderShop(body) {
    const list = document.createElement("div");
    list.className = "shop-items";
    for (const [key, item] of Object.entries(tools)) {
      const row = document.createElement("div");
      row.className = "shop-row";
      const text = document.createElement("span");
      text.innerHTML = "<strong>" + item.name + "</strong><small>" + item.detail + "</small>";
      const buy = button(item.price + " coins", "secondary", () => {
        if (save.coins < item.price) return;
        save.coins -= item.price;
        save.inventory[key]++;
        record();
        renderControls();
        play("tool");
        openDialog("shop");
        body.querySelector('[data-buy="' + key + '"]:not(:disabled)')?.focus();
      });
      buy.dataset.buy = key;
      buy.disabled = save.coins < item.price;
      buy.setAttribute("aria-label", "Buy " + item.name + " for " + item.price + " coins");
      row.append(text, buy);
      list.append(row);
    }
    body.append(list);
  }

  function openDialog(kind, result) {
    dialogKind = kind;
    const body = byId("dialog-body");
    const actions = byId("dialog-actions");
    const symbols = { help: "?", shop: "◈", lost: "!", won: "✓", levels: "▦" };
    const titles = { help: "Game Rules", shop: "Tool Shop", lost: "Holding Tray Full", won: "Level Complete", levels: "Select a Level" };
    const close = () => dialog.close();
    byId("dialog-emblem").textContent = symbols[kind];
    byId("dialog-title").textContent = titles[kind];
    body.replaceChildren();
    actions.replaceChildren();
    if (kind === "help") {
      body.append(byId("rules-content").content.cloneNode(true));
      actions.append(button("Back to Game", "primary", close));
    } else if (kind === "levels") {
      renderLevelPicker(body);
      actions.append(button("Back to Game", "secondary", close));
    } else if (kind === "shop") {
      byId("dialog-title").textContent = "Tool Shop · " + save.coins + " coins";
      renderShop(body);
      actions.append(button("Back to Game", "primary", close));
    } else if (kind === "lost") {
      body.textContent = "Add a slot or open a spare box to make room and keep playing.";
      const add = button("Use Drill", "primary", () => useTool("drill"));
      add.disabled = state().capacity >= 7 || !save.inventory.drill;
      actions.append(add);
      if (state().boxCount < 3 && state().next < level().boxes.length && save.inventory.box) {
        actions.append(button("Open Spare Box", "secondary", () => useTool("box")));
      }
      actions.append(button("Retry Level", "secondary", () => selectLevel(save.index, true)));
    } else if (kind === "won") {
      const line = document.createElement("p");
      line.textContent = level().name + " · " + level().total + " screws sorted";
      const reward = document.createElement("p");
      reward.className = "win-reward";
      reward.textContent = result?.unlocked ? "+" + result.earned + " coins" +
        (result.streakReward ? " · Includes a three-win bonus" : "") : "First-clear reward already claimed";
      body.append(line, reward);
      if (save.index < levels.length - 1) actions.append(button("Next Level", "primary", () => selectLevel(save.index + 1)));
      else {
        body.append("You cleared all 12 levels.");
        actions.append(button("Select a Level", "primary", () => openDialog("levels")));
      }
      actions.append(button("Play Again", "secondary", () => selectLevel(save.index, true)));
    }
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    const focusTarget = kind === "help" ? byId("close-dialog") :
      body.querySelector('[aria-current="true"]') ?? actions.querySelector("button:not(:disabled)");
    focusTarget?.focus({ preventScroll: true });
  }

  byId("hint").addEventListener("click", hint);
  byId("restart").addEventListener("click", () => {
    if (presentation) return selectLevel(save.index, true);
    if (state().status === "won" && save.index < levels.length - 1) selectLevel(save.index + 1);
    else selectLevel(save.index, true);
  });
  byId("sound").addEventListener("click", () => {
    save.sound = !save.sound;
    record();
    renderControls();
    if (save.sound) play("land");
  });
  document.querySelectorAll("[data-dialog]").forEach(el => {
    el.addEventListener("click", () => openDialog(el.dataset.dialog));
  });
  byId("close-dialog").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
  board.addEventListener("click", event => {
    if (event.target.closest(".screw") || hammerSelected || state().status !== "playing") return;
    const rect = board.getBoundingClientRect();
    const x = (event.clientX - rect.left) * puzzle.width / rect.width;
    const y = (event.clientY - rect.top) * puzzle.height / rect.height;
    if (puzzle.board(level(), state()).screws.some(screw => !screws[screw.id].hidden &&
      screws[screw.id].dataset.covered === "true" && Math.hypot(x - screw.x, y - screw.y) < 30)) {
      message("A plate is blocking this screw. Move it out of the way first.");
    }
  });
  window.addEventListener("resize", interruptPresentation);
  document.addEventListener("visibilitychange", () => { if (document.hidden) interruptPresentation(); });

  makeControls();
  if (loaded.migrated) record();
  render();
  const restoredStatus = state().status;
  if (restoredStatus === "won" || restoredStatus === "lost") openDialog(restoredStatus);
})();
