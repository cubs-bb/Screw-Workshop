(function () {
  "use strict";

  const puzzle = window.WorkshopPuzzle;
  const { levels, palette, materials } = puzzle;
  const byId = id => document.getElementById(id);
  const board = byId("board");
  const dialog = byId("dialog");
  const racks = byId("racks");
  const bufferSlots = byId("buffer-slots");
  const storageKey = "screw-workshop-v1";
  const tools = {
    drill: { name: "钻头", line: "扩充暂存", detail: "本关增加 1 个暂存位，最多扩至 7 个。", price: 45 },
    hammer: { name: "锤子", line: "拆掉挡板", detail: "选择一块挡板将其拆开，板上的螺丝留待分类。", price: 65 },
    magnet: { name: "磁铁", line: "吸入同色", detail: "收走一颗可以直接装盒的露出螺丝。", price: 40 },
    box: { name: "备用盒", line: "增开一盒", detail: "本关同时开放第三个收纳盒。", price: 55 }
  };
  const milestones = [
    { screws: 30, text: "锤子 ×1", tool: "hammer" },
    { screws: 80, text: "125 金币", coins: 125 },
    { screws: 150, text: "备用盒 ×1", tool: "box" },
    { screws: 210, text: "钻头 ×1", tool: "drill" }
  ];

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (saved?.version === 1 && levels[saved.index] && saved.state && saved.inventory) return saved;
    } catch {}
    return { version: 1, index: 0, state: puzzle.initial(levels[0]), cleared: [], coins: 80,
      inventory: { drill: 1, hammer: 1, magnet: 1, box: 1 }, daily: "", collection: 0, streak: 0, sound: true };
  }

  let save = load();
  let note = "";
  let suggested = -1;
  let hammerSelected = false;
  let boardIndex = -1;
  let parts = [];
  let holes = [];
  let screws = [];
  let audioContext;
  let dialogKind = "";

  const level = () => levels[save.index];
  const state = () => save.state;
  const dailyKey = () => {
    const now = new Date();
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()].join("-");
  };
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
    el.style.setProperty("--dark", c.dark);
    el.style.setProperty("--light", c.light);
  }

  function fastener(color, extra = "") {
    const el = document.createElement("span");
    el.className = "fastener cut-" + palette[color].cut + (extra ? " " + extra : "");
    el.setAttribute("aria-hidden", "true");
    tone(el, color);
    return el;
  }

  function slot(color) {
    const el = document.createElement("span");
    el.className = "hole";
    el.setAttribute("aria-hidden", "true");
    if (color) el.append(fastener(color, "mini-fastener"));
    return el;
  }

  function position(el, item) {
    el.style.left = item.x / puzzle.width * 100 + "%";
    el.style.top = item.y / puzzle.height * 100 + "%";
  }

  function renderBoard() {
    const current = puzzle.geometry(level(), state().mask, state().broken);
    if (boardIndex !== save.index) {
      boardIndex = save.index;
      board.replaceChildren();
      parts = current.plates.map(plate => {
        const part = button("", "plate", () => breakPlate(plate.id));
        const [light, mid, edge] = materials[plate.material];
        part.style.setProperty("--plate-light", light);
        part.style.setProperty("--plate-mid", mid);
        part.style.setProperty("--plate-edge", edge);
        part.style.width = plate.w / puzzle.width * 100 + "%";
        part.style.height = plate.h / puzzle.height * 100 + "%";
        part.style.zIndex = plate.id * 3 + 1;
        part.setAttribute("aria-label", "拆开第 " + (plate.id + 1) + " 块挡板");
        part.dataset.plate = plate.id;
        board.append(part);
        return part;
      });
      holes = current.screws.map(screw => {
        const hole = document.createElement("span");
        hole.className = "board-hole";
        hole.style.zIndex = screw.plate * 3 + 2;
        hole.setAttribute("aria-hidden", "true");
        board.append(hole);
        return hole;
      });
      screws = current.screws.map(screw => {
        const head = button("", "screw", event => removeScrew(screw.id, event.detail === 0));
        head.dataset.screw = screw.id;
        head.dataset.color = screw.color;
        head.style.zIndex = screw.plate * 3 + 3;
        head.setAttribute("aria-label", palette[screw.color].name + "螺丝");
        head.append(fastener(screw.color));
        board.append(head);
        return head;
      });
    }
    for (const plate of current.plates) {
      const part = parts[plate.id];
      position(part, plate);
      part.style.setProperty("--angle", plate.angle + "deg");
      part.dataset.state = plate.present ? "present" : state().broken[plate.id] ? "broken" : "gone";
      part.disabled = !hammerSelected || !plate.present;
      part.tabIndex = part.disabled ? -1 : 0;
    }
    for (const screw of current.screws) {
      const head = screws[screw.id];
      const hole = holes[screw.id];
      position(head, screw);
      position(hole, screw);
      hole.hidden = !current.plates[screw.plate].present;
      head.hidden = !screw.present || screw.covered;
      head.disabled = state().status !== "playing";
      head.classList.toggle("suggested", suggested === screw.id && !head.hidden);
    }
  }

  function renderRacks() {
    const previous = [...racks.children].map(el => el.dataset.box);
    racks.dataset.size = state().boxCount;
    racks.replaceChildren(...state().active.map((box, index) => {
      const el = document.createElement("div");
      const label = document.createElement("span");
      const inserts = document.createElement("div");
      el.className = "rack" + (box ? "" : " empty");
      label.className = "rack-label";
      inserts.className = "holes";
      label.textContent = box ? palette[box.color].name : "已收纳";
      if (box) {
        const dot = document.createElement("span");
        dot.className = "rack-dot";
        dot.setAttribute("aria-hidden", "true");
        label.prepend(dot);
        tone(el, box.color);
        el.dataset.box = box.id;
        el.setAttribute("aria-label", palette[box.color].name + "收纳盒，" + box.count + "/3");
        if (previous[index] !== undefined && previous[index] !== String(box.id)) el.classList.add("swap");
      }
      inserts.append(...Array.from({ length: 3 }, (_, count) => slot(box && count < box.count ? box.color : null)));
      el.append(label, inserts);
      return el;
    }));
    const queued = level().boxes.length - state().next;
    byId("box-queue").textContent = queued ? "待开 " + queued + " 盒" : "最后一批";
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
    bufferSlots.replaceChildren(...Array.from({ length: capacity }, (_, i) => slot(buffer[i])));
    bufferSlots.setAttribute("aria-label", "暂存：" + (buffer.map(color => palette[color].name).join("、") || "空"));
    byId("buffer-count").textContent = buffer.length + " / " + capacity;
    bufferSlots.closest(".buffer").classList.toggle("danger", buffer.length >= capacity - 1);
    byId("buffer-note").textContent = buffer.length >= capacity - 1 ? "暂存快满了" : "异色螺丝先放这里";
    const defaultCopy = status === "won" ? "所有螺丝均已装盒。" : status === "lost" ? "暂存槽已满，可使用钻头或重来。" : level().tip;
    byId("status-copy").textContent = note || defaultCopy;
    byId("restart").innerHTML = status === "won" && save.index < levels.length - 1 ?
      "下一关" : '<span aria-hidden="true">↻</span> 重来';
  }

  function makeControls() {
    for (const [key, item] of Object.entries(tools)) {
      const el = button("", "tool", () => useTool(key));
      el.dataset.tool = key;
      el.innerHTML = '<span class="tool-icon"><i class="icon icon-' + key + '" aria-hidden="true"></i></span>' +
        '<span><strong>' + item.name + '</strong><small>' + item.line + '</small></span><span class="tool-counter"></span>';
      el.title = item.detail;
      byId("tools").append(el);
    }
    levels.forEach((stage, index) => {
      const el = button(String(index + 1).padStart(2, "0"), "stage", () => selectLevel(index));
      el.dataset.mode = stage.mode;
      byId("stages").append(el);
    });
  }

  function renderControls() {
    byId("coins").textContent = save.coins;
    byId("sound").setAttribute("aria-pressed", String(save.sound));
    for (const el of byId("tools").children) {
      const key = el.dataset.tool;
      const count = save.inventory[key];
      el.querySelector(".tool-counter").textContent = count;
      el.setAttribute("aria-label", tools[key].name + "，剩余 " + count + "，" + tools[key].detail);
      if (key === "hammer") el.setAttribute("aria-pressed", String(hammerSelected));
    }
    byId("stage-progress").textContent = save.cleared.length + " / " + levels.length + " 通关";
    [...byId("stages").children].forEach((el, index) => {
      const cleared = save.cleared.includes(index);
      el.disabled = index > 0 && !save.cleared.includes(index - 1) && !cleared;
      el.dataset.cleared = cleared;
      el.setAttribute("aria-current", String(save.index === index));
      el.setAttribute("aria-label", "第 " + (index + 1) + " 关 " + levels[index].name +
        (cleared ? "，已通关" : el.disabled ? "，未解锁" : ""));
    });
    const claimed = save.daily === dailyKey();
    byId("daily").disabled = claimed;
    byId("daily").textContent = claimed ? "已领" : "领取";
    const target = milestones.find(item => item.screws > save.collection);
    byId("collection-count").textContent = target ? save.collection + " / " + target.screws : "奖励已领完";
    byId("collection-bar").max = target?.screws ?? milestones.at(-1).screws;
    byId("collection-bar").value = save.collection;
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
      const frequencies = { click: [560], buffer: [290], box: [540, 720], win: [523, 660, 784], lost: [290, 180], tool: [380, 500] };
      for (const [first, frequency] of frequencies[kind].entries()) {
        const at = audioContext.currentTime + first * .08;
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(frequency, at);
        oscillator.frequency.exponentialRampToValueAtTime(frequency * .78, at + .12);
        gain.gain.setValueAtTime(.055, at);
        gain.gain.exponentialRampToValueAtTime(.001, at + .15);
        oscillator.connect(gain).connect(audioContext.destination);
        oscillator.start(at);
        oscillator.stop(at + .16);
      }
    } catch {}
  }

  function fly(screw, boxIndex) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const source = screws[screw.id].querySelector(".fastener").getBoundingClientRect();
    const target = boxIndex >= 0 ?
      racks.children[boxIndex].querySelectorAll(".hole")[state().active[boxIndex].count] :
      bufferSlots.children[state().buffer.length];
    if (!target || !source.width) return;
    const destination = target.getBoundingClientRect();
    const token = fastener(screw.color, "flying");
    Object.assign(token.style, { left: source.x + "px", top: source.y + "px", width: source.width + "px", height: source.height + "px" });
    document.body.append(token);
    const dx = destination.x + (destination.width - source.width) / 2 - source.x;
    const dy = destination.y + (destination.height - source.height) / 2 - source.y;
    const animation = token.animate([
      { transform: "translate(0, 0) rotate(0deg)" },
      { transform: "translate(" + dx + "px, " + dy + "px) rotate(160deg) scale(.58)", opacity: .68 }
    ], { duration: 240, easing: "cubic-bezier(.25,.68,.38,1)" });
    animation.onfinish = () => token.remove();
    animation.oncancel = () => token.remove();
  }

  function removeScrew(id, keyboard = false) {
    if (state().status !== "playing") return;
    const screw = puzzle.geometry(level(), state().mask, state().broken).available.find(item => item.id === id);
    if (!screw) return;
    if (hammerSelected && !state().broken[screw.plate]) {
      breakPlate(screw.plate);
      return;
    }
    const index = state().active.findIndex(box => box?.color === screw.color);
    const before = state().next;
    fly(screw, index);
    save.state = puzzle.take(level(), state(), screw);
    note = "";
    suggested = -1;
    if (state().status === "won") {
      complete();
      return;
    }
    if (state().status === "lost") save.streak = 0;
    if (state().status === "playing" && state().buffer.length === state().capacity - 1) note = "只剩一个暂存位，先找能直接装盒的螺丝。";
    record();
    render();
    if (state().status === "lost") {
      play("lost");
      openDialog("lost");
      return;
    }
    play(state().next > before ? "box" : index >= 0 ? "click" : "buffer");
    if (keyboard) board.querySelector(".screw:not([hidden])")?.focus();
  }

  function complete() {
    let earned = 0;
    const unlocked = !save.cleared.includes(save.index);
    const extras = [];
    if (unlocked) {
      save.cleared.push(save.index);
      save.streak++;
      earned = level().reward;
      const lastCollection = save.collection;
      save.collection += level().total;
      for (const item of milestones.filter(item => lastCollection < item.screws && save.collection >= item.screws)) {
        if (item.tool) save.inventory[item.tool]++;
        if (item.coins) earned += item.coins;
        extras.push("收藏奖励 " + item.text);
      }
      if (save.streak % 3 === 0) {
        earned += 30;
        extras.push("三连胜奖励 30 金币");
      }
      save.coins += earned;
    }
    record();
    render();
    play("win");
    openDialog("won", { earned, extras, unlocked });
  }

  function selectLevel(index, reset = false) {
    if (!levels[index] || (index > 0 && !save.cleared.includes(index - 1) && !save.cleared.includes(index))) return;
    if (index === save.index && !reset) return;
    if (state().status !== "won" && state().turns > 0) save.streak = 0;
    dialog.close();
    save.index = index;
    save.state = puzzle.initial(level());
    suggested = -1;
    hammerSelected = false;
    note = "";
    boardIndex = -1;
    record();
    render();
    byId("level-name").setAttribute("tabindex", "-1");
    byId("level-name").focus({ preventScroll: true });
    if (matchMedia("(max-width: 730px)").matches) window.scrollTo({ top: 0, behavior: "instant" });
  }

  function breakPlate(id) {
    if (!hammerSelected || !save.inventory.hammer || state().status !== "playing") return;
    const plate = puzzle.geometry(level(), state().mask, state().broken).plates[id];
    if (!plate?.present) return;
    save.state = { ...state(), broken: { ...state().broken, [id]: { x: plate.x, y: plate.y, angle: plate.angle } } };
    save.inventory.hammer--;
    hammerSelected = false;
    suggested = -1;
    note = "挡板已拆开，剩下的螺丝可以继续分类。";
    record();
    render();
    play("tool");
  }

  function useTool(key) {
    if (state().status === "won") return message("本关已经完成。");
    if (!save.inventory[key]) {
      openDialog("shop");
      return;
    }
    if (key === "hammer") {
      if (state().status === "lost") return message("先用钻头或备用盒腾出暂存位。");
      hammerSelected = !hammerSelected;
      suggested = -1;
      note = hammerSelected ? "点击挡板或板上的螺丝来拆板，再按一次锤子可取消。" : "";
      render();
      return;
    }
    if (key === "magnet") {
      if (state().status === "lost") return message("先用钻头或备用盒腾出暂存位。");
      const available = puzzle.geometry(level(), state().mask, state().broken).available;
      const matches = available.filter(screw => state().active.some(box => box?.color === screw.color));
      if (!matches.length) return message("眼下没有能直接装盒的螺丝。");
      const suggestion = puzzle.solve(level(), state())?.[0];
      const chosen = matches.find(screw => screw.id === suggestion) ?? matches.at(-1);
      hammerSelected = false;
      save.inventory.magnet--;
      removeScrew(chosen.id);
      return;
    }
    const expanded = puzzle.extend(level(), state(), key);
    if (!expanded) return message(key === "drill" ? "暂存槽已达到上限。" : "没有更多备用盒可开。");
    const previousStatus = state().status;
    save.state = expanded;
    save.inventory[key]--;
    hammerSelected = false;
    suggested = -1;
    note = key === "drill" ? "已增加一个暂存位。" : "已开启第三个收纳盒。";
    if (state().status === "won") return complete();
    record();
    render();
    play("tool");
    if (previousStatus === "lost") {
      dialog.close();
      if (state().status === "lost") openDialog("lost");
    }
  }

  function message(text) {
    note = text;
    renderProgress();
  }

  function hint() {
    if (state().status !== "playing") return;
    hammerSelected = false;
    const solution = puzzle.solve(level(), state());
    suggested = solution?.[0] ?? -1;
    note = suggested >= 0 ? "可以先拆高亮的" + palette[screws[suggested].dataset.color].name + "螺丝。" :
      "暂时没找到可行拆法，可以使用道具腾位，或重试本关。";
    renderBoard();
    renderProgress();
    renderControls();
    if (suggested >= 0) screws[suggested].focus({ preventScroll: true });
  }

  function openDialog(kind, result) {
    dialogKind = kind;
    const body = byId("dialog-body");
    const actions = byId("dialog-actions");
    const symbols = { help: "?", shop: "◈", lost: "!", won: "✓", collection: "⊕" };
    const titles = { help: "怎么玩", shop: "道具商店", lost: "暂存槽已满", won: "拆解完成", collection: "螺丝收藏" };
    const close = () => dialog.close();
    byId("dialog-emblem").textContent = symbols[kind];
    byId("dialog-title").textContent = titles[kind];
    body.replaceChildren();
    actions.replaceChildren();
    if (kind === "help") {
      body.innerHTML = "<ol><li>点击露出的螺丝。同色螺丝自动入盒，收满三颗就换下一盒。</li><li>没有同色盒时，螺丝会进入暂存槽。对应盒子出现后会自动取走它们。</li><li>挡板剩一颗螺丝时会摆开，拆空后掉落。拆完所有螺丝即可过关。</li><li>暂存槽填满就会卡住。可用钻头抢救，也可以直接重来。</li></ol>";
      actions.append(button("开始拆解", "primary", close));
    } else if (kind === "shop") {
      byId("dialog-title").textContent = "道具商店 · " + save.coins + " 金币";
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
      actions.append(button("返回工坊", "primary", close));
    } else if (kind === "collection") {
      body.textContent = "首次通关时，关卡里的螺丝会计入收藏。达到里程碑后自动发放奖励。";
      const list = document.createElement("div");
      list.className = "collection-items";
      for (const item of milestones) {
        const row = document.createElement("div");
        row.className = "collection-row";
        row.innerHTML = "<strong>" + item.screws + " 颗 · " + item.text + "</strong><span>" +
          (save.collection >= item.screws ? "已获得" : save.collection + " / " + item.screws) + "</span>";
        list.append(row);
      }
      body.append(list);
      actions.append(button("返回工坊", "primary", close));
    } else if (kind === "lost") {
      body.textContent = "现在没有空位放异色螺丝。加开暂存位继续拆，或者重新尝试本关。";
      const add = button("用钻头继续", "primary", () => useTool("drill"));
      add.disabled = state().capacity >= 7 || !save.inventory.drill;
      actions.append(add);
      if (state().boxCount < 3 && state().next < level().boxes.length && save.inventory.box) {
        actions.append(button("打开备用盒", "secondary", () => useTool("box")));
      }
      actions.append(button("重试本关", "secondary", () => selectLevel(save.index, true)));
    } else if (kind === "won") {
      const first = document.createElement("p");
      first.textContent = level().name + " · 已收纳 " + level().total + " 颗螺丝";
      body.append(first);
      const reward = document.createElement("p");
      reward.textContent = result?.unlocked ? "获得 " + result.earned + " 金币" + (result.extras.length ? "（" + result.extras.join("、") + "）" : "") :
        "首通奖励已领取。";
      body.append(reward);
      if (save.index < levels.length - 1) actions.append(button("下一关", "primary", () => selectLevel(save.index + 1)));
      else {
        if (save.cleared.length === levels.length) body.append("工坊的 12 道关卡已全部完成。");
        actions.append(button("返回关卡", "primary", close));
      }
      actions.append(button("再玩一次", "secondary", () => selectLevel(save.index, true)));
    }
    if (!dialog.open) dialog.showModal();
    actions.querySelector("button:not(:disabled)")?.focus();
  }

  byId("hint").addEventListener("click", hint);
  byId("restart").addEventListener("click", () => {
    if (state().status === "won" && save.index < levels.length - 1) selectLevel(save.index + 1);
    else selectLevel(save.index, true);
  });
  byId("sound").addEventListener("click", () => {
    save.sound = !save.sound;
    record();
    renderControls();
    if (save.sound) play("click");
  });
  byId("daily").addEventListener("click", () => {
    if (save.daily === dailyKey()) return;
    save.daily = dailyKey();
    save.coins += 50;
    record();
    renderControls();
    play("tool");
    message("已领取每日补给，金币 +50。");
  });
  document.querySelectorAll("[data-dialog]").forEach(el => {
    el.addEventListener("click", () => openDialog(el.dataset.dialog));
  });
  byId("close-dialog").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => {
    if (dialogKind === "lost" && state().status === "lost") byId("restart").focus({ preventScroll: true });
  });
  window.addEventListener("focus", renderControls);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) renderControls(); });

  makeControls();
  render();
  if (state().status === "lost") openDialog("lost");
})();
