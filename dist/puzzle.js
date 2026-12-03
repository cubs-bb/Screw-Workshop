(function (root) {
  "use strict";

  const physics = typeof module !== "undefined" && module.exports ? require("./physics.js") : root.WorkshopPhysics;
  const { width, height, geometry } = physics;
  const palette = {
    coral: { name: "珊瑚红", light: "#ffb1a0", color: "#fa705a", dark: "#b73e2c", cut: "cross" },
    teal: { name: "薄荷绿", light: "#a8f6dd", color: "#46c8a0", dark: "#187b63", cut: "slash" },
    gold: { name: "琥珀黄", light: "#ffe59c", color: "#ffbd50", dark: "#a65c13", cut: "line" },
    lilac: { name: "丁香紫", light: "#e5d1ff", color: "#b996f2", dark: "#6d48a6", cut: "diamond" },
    blue: { name: "钴蓝", light: "#a5c6ff", color: "#608ff2", dark: "#2d54a7", cut: "cross" },
    pink: { name: "莓果粉", light: "#ffbcdd", color: "#ef80af", dark: "#a74573", cut: "slash" },
    lime: { name: "青柠绿", light: "#e4f59d", color: "#a9cf49", dark: "#5b781d", cut: "line" },
    sky: { name: "湖水蓝", light: "#bbf0fc", color: "#62c7e3", dark: "#207995", cut: "diamond" },
    orange: { name: "柿子橙", light: "#ffc892", color: "#f0974d", dark: "#a74819", cut: "diamond" }
  };
  const plates = {
    blue: ["#c3d5ff", "#82a5fa", "#547feb"],
    gold: ["#fff0bb", "#ffda78", "#e6ab37"],
    lilac: ["#eee2ff", "#c8adf4", "#ab87e4"],
    teal: ["#caffed", "#82dfc3", "#44bc9f"],
    coral: ["#ffddc8", "#ffab89", "#e57655"],
    sky: ["#d2f5ff", "#9edff0", "#63b6d6"]
  };

  // Plates are listed from back to front. Each row defines the bar and its holes.
  const levels = [
    {
      name: "午后支架", mode: "教学", tip: "点一下露出的螺丝。同色装满三颗就会换盒。",
      rows: [
        [330, 210, 388, -8, [-166, 0, 166], "blue", 22],
        [332, 193, 260, -56, [-100, -3, 103], "gold", -33],
        [259, 191, 268, 51, [-106, 2, 106], "lilac", 28],
        [403, 196, 268, 49, [-108, -15, 105], "teal", -29]
      ]
    },
    {
      name: "三向接头", mode: "教学", tip: "颜色暂时对不上？这颗螺丝会先进入暂存槽。",
      rows: [
        [330, 220, 360, 0, [-152, 0, 152], "gold", -18],
        [330, 177, 282, 90, [-98, 0, 98], "blue", 27],
        [262, 198, 330, -34, [-125, -1, 121], "teal", 36],
        [411, 198, 320, 33, [-118, 1, 118], "coral", -39]
      ], borrow: [[0, 3]]
    },
    {
      name: "斜桥", mode: "普通", tip: "剩一颗螺丝时，挡板会绕着它摆开，露出下面的螺丝。",
      rows: [
        [322, 262, 376, -9, [-162, 0, 162], "teal", 20],
        [329, 120, 390, -8, [-139, 0, 139], "sky", -35],
        [270, 193, 297, 58, [-105, 0, 105], "coral", 22],
        [396, 196, 309, 59, [-110, 0, 110], "blue", -22],
        [336, 188, 340, -20, [-125, 0, 125], "lilac", 42]
      ], borrow: [[0, 4], [1, 3]]
    },
    {
      name: "风向标", mode: "普通", tip: "暂存里的螺丝会在对应颜色的盒子出现时自动入盒。",
      rows: [
        [327, 189, 400, 0, [-173, 0, 173], "blue", -24],
        [332, 187, 294, 90, [-104, 0, 104], "sky", 26],
        [335, 180, 326, -43, [-120, 0, 120], "lilac", -35],
        [269, 218, 308, 27, [-108, 0, 108], "teal", 26],
        [392, 216, 308, -27, [-108, 0, 108], "gold", -26]
      ], borrow: [[0, 4], [1, 3]]
    },
    {
      name: "折页机构", mode: "挑战", tip: "有些同色螺丝藏在异色挡板下面，先留好暂存位。",
      rows: [
        [330, 196, 426, 9, [-184, 0, 184], "blue", -18],
        [218, 186, 254, 90, [-88, 0, 88], "gold", 34],
        [439, 196, 282, 90, [-100, 0, 100], "lilac", -33],
        [301, 116, 356, 16, [-128, 0, 128], "sky", 27],
        [355, 262, 348, -22, [-126, 0, 126], "teal", -27],
        [332, 195, 297, -55, [-109, 0, 109], "coral", 39]
      ], borrow: [[0, 4], [1, 3], [2, 5]]
    },
    {
      name: "黄铜花盘", mode: "奖励", tip: "收好黄铜盘的全部螺丝，可领 30 金币。",
      rows: [
        [330, 194, 390, 0, [-140, 0, 140], "gold", 22, 68],
        [330, 194, 303, 60, [-105, 0, 105], "coral", -25, 68],
        [330, 194, 303, -60, [-105, 0, 105], "gold", 26, 68],
        [330, 194, 227, 0, [-73, 0, 73], "coral", -36, 68]
      ], colors: ["gold", "coral", "gold", "teal"]
    },
    {
      name: "梭形吊架", mode: "普通", tip: "留意挡板摆开后的新孔位，再决定拆哪一颗。",
      rows: [
        [330, 194, 456, 0, [-202, 0, 202], "blue", 18],
        [330, 194, 303, 90, [-106, 0, 106], "gold", -25],
        [237, 142, 293, -28, [-105, 0, 105], "sky", 18],
        [432, 240, 290, -28, [-105, 0, 105], "lilac", -18],
        [239, 243, 280, 29, [-101, 0, 101], "coral", -24],
        [421, 143, 289, 31, [-104, 0, 104], "teal", 24]
      ], borrow: [[0, 5], [2, 3]]
    },
    {
      name: "回声格栅", mode: "挑战", tip: "暂存槽填满就会卡住。钻头能多开一个位置。",
      rows: [
        [329, 197, 426, 0, [-186, 0, 186], "teal", -25],
        [206, 194, 300, 90, [-109, 0, 109], "gold", 26],
        [331, 194, 300, 90, [-109, 0, 109], "blue", -26],
        [455, 194, 300, 90, [-109, 0, 109], "lilac", 28],
        [330, 107, 356, 4, [-151, 0, 151], "coral", 22],
        [330, 277, 356, -4, [-151, 0, 151], "sky", -22],
        [330, 193, 368, -30, [-149, 0, 149], "blue", 33]
      ], borrow: [[0, 4], [1, 3], [2, 5], [13, 6]]
    },
    {
      name: "层叠棱镜", mode: "普通", tip: "备用盒可以同时接收第三种颜色。",
      rows: [
        [330, 195, 360, 90, [-134, 0, 134], "blue", -24],
        [330, 254, 364, 9, [-155, 0, 155], "lilac", 27],
        [327, 138, 350, -8, [-147, 0, 147], "gold", -27],
        [242, 199, 309, 53, [-106, 0, 106], "teal", 33],
        [419, 199, 309, -53, [-106, 0, 106], "teal", -29],
        [220, 135, 233, -25, [-75, 0, 75], "coral", -21],
        [442, 248, 235, -26, [-75, 0, 75], "sky", 21]
      ], borrow: [[0, 4], [2, 5], [13, 6]]
    },
    {
      name: "六角铜章", mode: "奖励", tip: "这一关可以放心练习拆板，通关奖励 30 金币。",
      rows: [
        [330, 194, 380, 0, [-139, 0, 139], "coral", 22],
        [330, 194, 334, 61, [-119, 0, 119], "gold", 25],
        [330, 194, 334, -61, [-119, 0, 119], "gold", -25],
        [330, 142, 246, 0, [-82, 0, 82], "coral", 25],
        [330, 246, 246, 0, [-82, 0, 82], "gold", -24]
      ], colors: ["gold", "teal", "coral", "gold", "lilac"]
    },
    {
      name: "偏心转轴", mode: "普通", tip: "磁铁会替你收走一颗当前能直接装盒的螺丝。",
      rows: [
        [331, 193, 426, -3, [-187, 0, 187], "sky", -20],
        [330, 193, 298, 90, [-109, 0, 109], "blue", 32],
        [226, 193, 280, 69, [-99, 0, 99], "gold", -26],
        [438, 192, 280, -69, [-99, 0, 99], "lilac", 26],
        [263, 191, 387, -25, [-143, 0, 143], "teal", 29],
        [398, 191, 387, 25, [-143, 0, 143], "coral", -29],
        [330, 250, 331, 0, [-111, 0, 111], "gold", 32],
        [330, 129, 331, 0, [-111, 0, 111], "blue", -32]
      ], borrow: [[0, 4], [1, 3], [2, 5], [13, 7]]
    },
    {
      name: "工坊压轴", mode: "挑战", tip: "给暂存槽留点余地，有时先凑齐第二个盒子更划算。",
      rows: [
        [330, 194, 452, 0, [-199, 0, 199], "blue", -18],
        [330, 194, 314, 90, [-114, 0, 114], "gold", 26],
        [241, 193, 332, 50, [-116, 0, 116], "teal", -21],
        [415, 193, 332, -50, [-116, 0, 116], "lilac", 21],
        [242, 190, 332, -53, [-115, 0, 115], "coral", 24],
        [414, 192, 332, 53, [-115, 0, 115], "sky", -24],
        [330, 104, 366, 2, [-134, 0, 134], "blue", 31],
        [330, 284, 365, -2, [-134, 0, 134], "teal", -31],
        [330, 193, 335, -15, [-116, 0, 116], "gold", 38]
      ], borrow: [[0, 4], [1, 3], [2, 5], [3, 2], [13, 6]]
    }
  ];

  function makeLevel(spec, index) {
    let total = 0;
    const scale = 1.5;
    const level = {
      name: spec.name, mode: spec.mode, tip: spec.tip, reward: spec.mode === "奖励" ? 30 : 20,
      plates: spec.rows.map(([x, y, w, angle, offsets, material, releaseSide, h = 57], id) => ({
        id, material, releaseSide, angle: angle + 90, w: w * scale, h: h * scale,
        x: width / 2 - (y - 194) * scale,
        y: height * .485 + (x - 330) * scale,
        holes: offsets.map(offset => ({ id: total++, offset: offset * scale }))
      }))
    };
    level.total = total;
    level.fullMask = (1 << total) - 1;
    const availableColors = Object.keys(palette);
    const colorOffset = index < 2 ? index : (index * 2) % availableColors.length;
    const colors = spec.colors ?? Array.from({ length: total / 3 }, (_, i) => availableColors[(i + colorOffset) % availableColors.length]);
    level.boxes = colors.map((color, id) => ({ color, id }));
    physics.prepare(level);
    const holes = level.plates.flatMap(plate => plate.holes);
    const route = [];
    let state = initial(level);
    while (state.mask) {
      const available = board(level, state).available;
      const screw = available.sort((a, b) => b.layer - a.layer || b.id - a.id)[0];
      if (!screw) throw new Error("挡板无法拆解：" + level.name);
      route.push(screw.id);
      const mask = state.mask & ~(1 << screw.id);
      state = { ...state, angles: physics.settle(level, state, mask, state.broken).angles, mask };
    }
    level.route = route;
    // Borrowed colors raise buffer pressure without invalidating the reachable route.
    const placement = colors.flatMap(color => [color, color, color]);
    for (const [early, future] of spec.borrow ?? []) {
      const late = future * 3;
      [placement[early], placement[late]] = [placement[late], placement[early]];
    }
    route.forEach((id, order) => { holes[id].color = placement[order]; });
    return level;
  }

  function initial(level) {
    return { mask: level.fullMask, active: level.boxes.slice(0, 2).map(box => ({ ...box, count: 0 })), next: 2, buffer: [],
      capacity: 5, boxCount: 2, broken: {}, angles: level.plates.map(plate => plate.angle), status: "playing", turns: 0 };
  }

  function board(level, state) {
    return geometry(level, state.mask, state.broken, state.angles);
  }

  function settledState(level, state) {
    const { angles } = physics.settle(level, state, state.mask, state.broken);
    return { ...state, angles };
  }

  function portraitState(level, state) {
    return settledState(level, { ...state, angles: state.angles.map(angle => angle + 90) });
  }

  function sortScrews(level, state, events) {
    const active = state.active;
    let moved = true;
    while (moved) {
      moved = false;
      for (let i = 0; i < active.length; i++) {
        const box = active[i];
        if (!box) continue;
        while (box.count < 3) {
          const buffered = state.buffer.indexOf(box.color);
          if (buffered === -1) break;
          events?.push({ type: "shelve", color: box.color, fromBuffer: buffered, lane: i, slot: box.count });
          state.buffer.splice(buffered, 1);
          box.count++;
          moved = true;
        }
        if (box.count === 3) {
          const incoming = level.boxes[state.next];
          active[i] = incoming ? { ...incoming, count: 0 } : null;
          events?.push({ type: "swap", lane: i, box: active[i] ? { ...active[i] } : null });
          if (incoming) state.next++;
          moved = true;
        }
      }
    }
    state.status = !state.mask && !state.buffer.length && !active.some(Boolean) ? "won" :
      state.buffer.length >= state.capacity ? "lost" : "playing";
    return state;
  }

  function take(level, state, screw, trace = false) {
    const next = { ...state, mask: state.mask & ~(1 << screw.id), turns: state.turns + 1,
      active: state.active.map(box => box && { ...box }), buffer: [...state.buffer] };
    const sorting = trace ? [] : null;
    const lane = next.active.findIndex(box => box?.color === screw.color);
    if (lane >= 0) {
      sorting?.push({ type: "shelve", color: screw.color, screw: screw.id, lane, slot: next.active[lane].count });
      next.active[lane].count++;
    } else {
      sorting?.push({ type: "store", color: screw.color, screw: screw.id, slot: next.buffer.length });
      next.buffer.push(screw.color);
    }
    sortScrews(level, next, sorting);
    const settled = physics.settle(level, state, next.mask, next.broken, trace);
    next.angles = settled.angles;
    return trace ? { state: next, sorting, motions: settled.motions } : next;
  }

  function extend(level, state, type, trace = false) {
    const active = state.active.map(box => box && { ...box });
    const next = { ...state, buffer: [...state.buffer], active };
    const sorting = trace ? [] : null;
    if (type === "drill" && state.capacity < 7) {
      next.capacity++;
      sorting?.push({ type: "expand" });
    } else if (type === "box" && state.boxCount < 3 && state.next < level.boxes.length) {
      const box = { ...level.boxes[state.next], count: 0 };
      next.boxCount++;
      next.next++;
      active.push(box);
      sorting?.push({ type: "swap", lane: 2, box: { ...box } });
    } else return null;
    sortScrews(level, next, sorting);
    return trace ? { state: next, sorting, motions: [] } : next;
  }

  function breakPlate(level, state, id) {
    const broken = { ...state.broken, [id]: true };
    const { angles, motions } = physics.settle(level, state, state.mask, broken, true);
    return { state: { ...state, broken, angles }, sorting: [], motions };
  }

  function tryRoute(level, state, route) {
    const remaining = route.filter(id => state.mask & (1 << id));
    for (const id of remaining) {
      if (state.status !== "playing") return null;
      const screw = board(level, state).available.find(item => item.id === id);
      if (!screw) return null;
      state = take(level, state, screw);
    }
    return state.status === "won" ? remaining : null;
  }

  function solve(level, start, limit = 14000) {
    const witnessed = tryRoute(level, start, level.route);
    if (witnessed) return witnessed;
    const visited = new Set();
    const boards = new Map();
    let steps = 0;
    function dfs(state) {
      if (state.status === "won") return [];
      if (state.status === "lost" || steps++ >= limit) return null;
      const poseKey = state.mask + "/" + state.angles.join(",");
      const key = poseKey + "/" + state.next + "/" + state.active.map(b => b ? b.id + "." + b.count : "-").join(",") +
        "/" + [...state.buffer].sort().join(",");
      if (visited.has(key)) return null;
      visited.add(key);
      if (!boards.has(poseKey)) boards.set(poseKey, board(level, state).available);
      const matches = screw => Number(state.active.some(box => box?.color === screw.color));
      const options = [...boards.get(poseKey)].sort((a, b) => matches(b) - matches(a) || b.layer - a.layer || b.id - a.id);
      for (const screw of options) {
        const result = dfs(take(level, state, screw));
        if (result) return [screw.id, ...result];
        if (steps >= limit) break;
      }
      return null;
    }
    return dfs(start);
  }

  const api = { width, height, palette, materials: plates, levels: levels.map(makeLevel), board, initial,
    portraitState, settledState, take, extend, breakPlate, solve };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.WorkshopPuzzle = api;
})(globalThis);
