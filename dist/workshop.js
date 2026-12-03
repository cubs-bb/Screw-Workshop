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
    drill: { name: "钻头", line: "加一个暂存位", detail: "本关增加一个暂存位，最多七个。", price: 45 },
    hammer: { name: "锤子", line: "拆开挡板", detail: "拆开选中的挡板，螺丝留在原处待收纳。", price: 65 },
    magnet: { name: "磁铁", line: "吸入同色螺丝", detail: "吸走一颗可以直接入盒的露出螺丝。", price: 40 },
    box: { name: "备用盒", line: "增开收纳盒", detail: "在本关开启第三个收纳盒。", price: 55 }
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
  let note = loaded.updated ? "挡板物理已更新。这一局已从头开始，通关记录和道具已保留。" : "";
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
      part.setAttribute("aria-label", "拆开第 " + (plate.id + 1) + " 块挡板");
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
      head.setAttribute("aria-label", palette[screw.color].name + "螺丝");
      head.append(fastener(screw.color));
      position(head, screw);
      board.append(head);
      return head;
    }));
  }

  function renderBoard(visible = state()) {
    if (builtFor !== save.index) buildBoard();
    const current = puzzle.board(level(), visible);
    board.setAttribute("aria-busy", String(Boolean(presentation)));
    for (const plate of current.plates) {
      const part = parts[plate.id];
      drawPose(part, plate);
      part.style.zIndex = plate.layer * 10 + 6;
      part.hidden = !plate.present;
      part.disabled = Boolean(presentation) || !hammerSelected || !plate.present;
      part.tabIndex = part.disabled ? -1 : 0;
    }
    for (const screw of current.screws) {
      const head = screws[screw.id];
      head.hidden = !screw.present;
      head.dataset.covered = String(screw.covered);
      head.disabled = Boolean(presentation) || screw.covered || state().status !== "playing";
      head.tabIndex = head.disabled ? -1 : 0;
      head.setAttribute("aria-hidden", String(screw.covered));
      head.classList.toggle("suggested", suggested === screw.id && !head.disabled);
    }
  }

  function labelRack(el, box) {
    el.dataset.count = box.count;
    el.setAttribute("aria-label", palette[box.color].name + "收纳盒，" + box.count + "/3");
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
    title.textContent = box ? palette[box.color].name : "已收纳";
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
    const queued = level().boxes.length - state().next;
    byId("box-queue").textContent = queued ? "还有 " + queued + " 盒" : "最后一批";
  }

  function writeBuffer(buffer, capacity) {
    bufferSlots.replaceChildren(...Array.from({ length: capacity }, (_, i) => slot(buffer[i])));
    bufferSlots.setAttribute("aria-label", "暂存：" + (buffer.map(color => palette[color].name).join("、") || "空"));
    byId("buffer-count").textContent = buffer.length + " / " + capacity;
    bufferSlots.closest(".buffer").classList.toggle("danger", buffer.length >= capacity - 1);
    byId("buffer-note").textContent = buffer.length >= capacity - 1 ? "所剩空位不多" : "无同色盒时先放这里";
  }

  function renderProgress() {
    const { turns, status, capacity, buffer } = state();
    byId("level-counter").textContent = "第 " + String(save.index + 1).padStart(2, "0") + " 关";
    byId("level-mode").textContent = level().mode;
    byId("level-mode").dataset.mode = level().mode;
    byId("level-name").textContent = level().name;
    byId("progress-count").textContent = turns + " / " + level().total;
    byId("progress-bar").max = level().total;
    byId("progress-bar").value = turns;
    writeBuffer(buffer, capacity);
    const tip = status === "won" ? "所有螺丝都已装盒。" : status === "lost" ? "暂存槽已满，可用钻头继续或重来。" : level().tip;
    byId("status-copy").textContent = note || tip;
    byId("restart").innerHTML = status === "won" && save.index < levels.length - 1 ?
      "下一关" : '<span aria-hidden="true">↻</span>重来';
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
    byId("sound").setAttribute("aria-pressed", String(save.sound));
    byId("hint").disabled = Boolean(presentation) || state().status !== "playing";
    document.querySelectorAll("[data-dialog]").forEach(el => { el.disabled = Boolean(presentation); });
    for (const el of byId("tools").children) {
      const key = el.dataset.tool;
      const count = save.inventory[key];
      el.querySelector(".tool-counter").textContent = count;
      el.disabled = Boolean(presentation);
      el.setAttribute("aria-label", tools[key].name + "，剩余 " + count + "，" + tools[key].detail);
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

  async function sortAnimation(events, before, source, signal) {
    const tray = before.active.map(box => box && { ...box });
    const buffer = [...before.buffer];
    let capacity = before.capacity;
    for (const event of events) {
      if (signal.aborted) return;
      if (event.type === "expand") {
        capacity++;
        writeBuffer(buffer, capacity);
      } else if (event.type === "swap") {
        const rail = racks.children[event.lane];
        if (rail) {
          const outgoing = rail.firstElementChild;
          play("box");
          await motion.frames(outgoing, [
            { transform: "translateX(0) rotate(0)" }, { transform: "translateX(45%) rotate(2deg)", opacity: 0 }
          ], { duration: 145, easing: "ease-in" }, signal);
        }
        if (signal.aborted) return;
        tray[event.lane] = event.box;
        if (!rail) {
          racks.dataset.size = "3";
          racks.append(lane(event.box));
        } else rail.replaceChildren(createRack(event.box));
        await motion.frames(racks.children[event.lane].firstElementChild, [
          { transform: "translateX(-32%)", opacity: 0 }, { transform: "translateX(0)", opacity: 1 }
        ], { duration: 180, easing: "cubic-bezier(.18,.84,.35,1)" }, signal);
      } else {
        const box = event.type === "shelve" ? racks.children[event.lane].firstElementChild : null;
        const target = box ? box.querySelectorAll(".hole")[event.slot] : bufferSlots.children[event.slot];
        const fromBoard = event.screw !== undefined;
        const from = fromBoard ? source : flightFrom(bufferSlots.children[event.fromBuffer]);
        if (!fromBoard) bufferSlots.children[event.fromBuffer].classList.add("in-flight");
        if (from?.width && target) {
          const flying = fastener(event.color, "flying");
          await motion.fly(flying, from, target.getBoundingClientRect(), fromBoard, signal);
        }
        if (signal.aborted) return;
        if (box) {
          fillHole(target, event.color);
          tray[event.lane].count++;
          labelRack(box, tray[event.lane]);
          if (!fromBoard) buffer.splice(event.fromBuffer, 1);
        } else buffer.push(event.color);
        writeBuffer(buffer, capacity);
        play(box ? "land" : "buffer");
        const landed = (box ? target : bufferSlots.children[event.slot]).querySelector(".fastener");
        await motion.frames(landed, [
          { transform: "scale(1,.88)", filter: "brightness(1.18)" },
          { transform: "scale(.94,1.08)", offset: .45 }, { transform: "scale(1,1)" }
        ], { duration: 125, easing: "ease-out" }, signal);
      }
    }
  }

  async function plateAnimation(events, next, signal, extracting) {
    if (!events.length) return;
    if (extracting) await motion.pause(105, signal);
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
        }, signal, () => play("contact"));
      } else {
        drawPose(part, move.pose);
        await motion.drop(part, board, move.pose.angle, move.type, signal);
        if (!signal.aborted) {
          part.hidden = true;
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

  function finish(token, show = true) {
    if (presentation !== token) return;
    presentation = null;
    token.controller.abort();
    if (!show) return;
    render();
    const status = state().status;
    if (status === "won") {
      play("win");
      openDialog("won", token.reward);
    } else if (status === "lost") {
      play("lost");
      openDialog("lost");
    } else if (token.keyboard) board.querySelector('.screw:not([hidden]):not(:disabled)')?.focus({ preventScroll: true });
  }

  function present(result, { id, keyboard = false, tool = false } = {}) {
    const before = state();
    const source = id === undefined ? null : flightFrom(screws[id]);
    const token = { controller: new AbortController(), keyboard, reward: null };
    presentation = token;
    save.state = result.state;
    if (state().status === "won") token.reward = unlockReward();
    if (state().status === "lost") save.streak = 0;
    if (state().status === "playing" && state().buffer.length === state().capacity - 1) {
      note = "只剩一个暂存位，先找能直接装盒的螺丝。";
    }
    record();
    if (dialog.open && dialogKind === "lost" && state().status !== "lost") dialog.close();
    if (tool) play("tool");
    else if (id !== undefined) play("lift");
    if (!motion.enabled() || document.hidden) {
      finish(token);
      return;
    }
    const { signal } = token.controller;
    renderBoard(before);
    renderControls();
    if (id !== undefined) screws[id].hidden = true;
    Promise.all([
      sortAnimation(result.sorting, before, source, signal),
      plateAnimation(result.motions, result.state, signal, id !== undefined)
    ]).then(() => finish(token)).catch(error => {
      console.error(error);
      finish(token);
    });
  }

  function removeScrew(id, keyboard = false) {
    if (presentation || state().status !== "playing") return;
    const screw = puzzle.board(level(), state()).available.find(item => item.id === id);
    if (!screw) return;
    if (hammerSelected && !state().broken[screw.plate]) {
      breakPlate(screw.plate);
      return;
    }
    note = "";
    suggested = -1;
    present(puzzle.take(level(), state(), screw, true), { id, keyboard });
  }

  function levelLocked(index) {
    return index > 0 && !save.cleared.includes(index) && !save.cleared.includes(index - 1);
  }

  function selectLevel(index, reset = false) {
    if (!levels[index] || levelLocked(index)) return;
    dialog.close();
    if (index === save.index && !reset && state().status === "playing") return;
    if (presentation) finish(presentation, false);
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
    note = "挡板已拆开，剩下的螺丝可以继续分类。";
    present(puzzle.breakPlate(level(), state(), id), { tool: true });
  }

  function message(text) {
    note = text;
    byId("status-copy").textContent = note;
  }

  function useTool(key) {
    if (presentation) return;
    if (state().status === "won") return message("本关已经完成。");
    if (!save.inventory[key]) return openDialog("shop");
    if (key === "hammer") {
      if (state().status === "lost") return message("先用钻头或备用盒腾出暂存位。");
      hammerSelected = !hammerSelected;
      suggested = -1;
      note = hammerSelected ? "选择要拆的挡板，再点一次锤子可取消。" : "";
      renderBoard();
      renderControls();
      renderProgress();
      return;
    }
    if (key === "magnet") {
      if (state().status === "lost") return message("先用钻头或备用盒腾出暂存位。");
      const matches = puzzle.board(level(), state()).available.filter(screw => state().active.some(box => box?.color === screw.color));
      if (!matches.length) return message("眼下没有能直接装盒的螺丝。");
      const suggestion = puzzle.solve(level(), state())?.[0];
      const chosen = matches.find(screw => screw.id === suggestion) ?? matches.at(-1);
      hammerSelected = false;
      save.inventory.magnet--;
      removeScrew(chosen.id);
      return;
    }
    const result = puzzle.extend(level(), state(), key, true);
    if (!result) return message(key === "drill" ? "暂存槽已达到上限。" : "没有更多备用盒可开。");
    save.inventory[key]--;
    hammerSelected = false;
    suggested = -1;
    note = key === "drill" ? "已增加一个暂存位。" : "已开启第三个收纳盒。";
    present(result, { tool: true });
  }

  function hint() {
    if (presentation || state().status !== "playing") return;
    hammerSelected = false;
    suggested = puzzle.solve(level(), state())?.[0] ?? -1;
    note = suggested >= 0 ? "试着拆掉高亮的" + palette[screws[suggested].dataset.color].name + "螺丝。" :
      "暂时找不到可行拆法。可以用道具腾位，或重试本关。";
    renderBoard();
    renderProgress();
    renderControls();
    if (suggested >= 0) screws[suggested].focus({ preventScroll: true });
  }

  function renderLevelPicker(body) {
    const caption = document.createElement("p");
    caption.className = "level-caption";
    caption.textContent = "已通关 " + save.cleared.length + " / " + levels.length;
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
      const buy = button(item.price + " 金币", "secondary", () => {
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
      buy.setAttribute("aria-label", "花 " + item.price + " 金币购买" + item.name);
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
    const titles = { help: "怎么玩", shop: "道具商店", lost: "暂存槽已满", won: "拆解完成", levels: "选择关卡" };
    const close = () => dialog.close();
    byId("dialog-emblem").textContent = symbols[kind];
    byId("dialog-title").textContent = titles[kind];
    body.replaceChildren();
    actions.replaceChildren();
    if (kind === "help") {
      body.innerHTML = "<ol><li>拆露出的螺丝。同色三颗入满一盒，异色暂时留在暂存槽。</li><li>挡板剩一颗螺丝时会绕它摆动。等遮挡移开，再拆露出的螺丝。</li><li>对应颜色的盒子出现后，暂存中的螺丝会自动飞进去。</li><li>暂存填满就会卡住，可以用钻头加一个空位。</li></ol>";
      actions.append(button("开始拆解", "primary", close));
    } else if (kind === "levels") {
      renderLevelPicker(body);
      actions.append(button("返回工坊", "secondary", close));
    } else if (kind === "shop") {
      byId("dialog-title").textContent = "道具商店 · " + save.coins + " 金币";
      renderShop(body);
      actions.append(button("返回工坊", "primary", close));
    } else if (kind === "lost") {
      body.textContent = "加开暂存位，或打开备用盒收走对色螺丝，就能继续拆。";
      const add = button("用钻头继续", "primary", () => useTool("drill"));
      add.disabled = state().capacity >= 7 || !save.inventory.drill;
      actions.append(add);
      if (state().boxCount < 3 && state().next < level().boxes.length && save.inventory.box) {
        actions.append(button("打开备用盒", "secondary", () => useTool("box")));
      }
      actions.append(button("重试本关", "secondary", () => selectLevel(save.index, true)));
    } else if (kind === "won") {
      const line = document.createElement("p");
      line.textContent = level().name + " · 已收纳 " + level().total + " 颗螺丝";
      const reward = document.createElement("p");
      reward.className = "win-reward";
      reward.textContent = result?.unlocked ? "+" + result.earned + " 金币" +
        (result.streakReward ? " · 含三连胜奖励" : "") : "首通奖励已领取";
      body.append(line, reward);
      if (save.index < levels.length - 1) actions.append(button("下一关", "primary", () => selectLevel(save.index + 1)));
      else {
        body.append("工坊的 12 道关卡已全部完成。");
        actions.append(button("选择关卡", "primary", () => openDialog("levels")));
      }
      actions.append(button("再玩一次", "secondary", () => selectLevel(save.index, true)));
    }
    if (!dialog.open) dialog.showModal();
    (body.querySelector('[aria-current="true"]') ?? actions.querySelector("button:not(:disabled)"))?.focus();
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
    if (presentation || event.target.closest(".screw") || hammerSelected || state().status !== "playing") return;
    const rect = board.getBoundingClientRect();
    const x = (event.clientX - rect.left) * puzzle.width / rect.width;
    const y = (event.clientY - rect.top) * puzzle.height / rect.height;
    if (puzzle.board(level(), state()).screws.some(screw => screw.covered && Math.hypot(x - screw.x, y - screw.y) < 30)) {
      message("这颗螺丝还被挡板压着，先移开上层挡板。");
    }
  });
  window.addEventListener("resize", () => { if (presentation) finish(presentation); });
  document.addEventListener("visibilitychange", () => { if (document.hidden && presentation) finish(presentation); });

  makeControls();
  if (loaded.migrated) record();
  render();
  const restoredStatus = state().status;
  if (restoredStatus === "won" || restoredStatus === "lost") openDialog(restoredStatus);
})();
