const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const { runInNewContext } = require("node:vm");
const physics = require("../assets/js/physics.js");

const motionSource = readFileSync(join(__dirname, "../assets/js/motion.js"), "utf8");

async function playSwing(event) {
  const queue = new Map();
  let nextFrame = 0;
  const browser = {
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame(callback) {
      const id = ++nextFrame;
      queue.set(id, callback);
      return id;
    },
    cancelAnimationFrame: id => queue.delete(id)
  };
  runInNewContext(motionSource, browser);
  const angles = [];
  const impacts = [];
  const done = browser.WorkshopMotion.swing(event, angle => angles.push(angle), new AbortController().signal,
    () => impacts.push(angles.length));
  for (let time = 0; queue.size && time <= 3500; time += 1000 / 60) {
    const frames = [...queue.values()];
    queue.clear();
    frames.forEach(callback => callback(time));
  }
  assert.equal(queue.size, 0, "the board should come to rest");
  await done;
  return { angles, impacts };
}

function release(obstacle) {
  const plate = { id: 0, x: 315, y: 340, w: 310, h: 52, angle: 45, releaseSide: 1,
    holes: [{ id: 0, offset: -105 }, { id: 1, offset: 105 }] };
  const stop = { id: 1, h: 40, releaseSide: 1, ...obstacle,
    holes: [{ id: 2, offset: 0 }] };
  const level = { plates: obstacle ? [plate, stop] : [plate] };
  physics.prepare(level);
  const previous = { mask: obstacle ? 7 : 3, angles: level.plates.map(body => body.angle), broken: {} };
  return physics.settle(level, previous, previous.mask & ~(1 << 1), previous.broken, true).motions[0];
}

test("a plate released at 45 degrees carries momentum through vertical and settles", async () => {
  const { angles } = await playSwing(release());
  assert.equal(angles[0], 45);
  assert.equal(angles.at(-1), 90);
  assert.ok(angles[4] - angles[3] > angles[1] - angles[0], "starts from rest and accelerates");
  const farthest = Math.max(...angles);
  assert.ok(farthest > 94, "the plate must swing past 90 degrees before turning");
  const returnSwing = Math.min(...angles.slice(angles.indexOf(farthest) + 1));
  assert.ok(returnSwing < 89.5 && 90 - returnSwing < farthest - 90, "the return swing loses energy");
});

test("a same-layer obstacle limits the angle and causes a visible rebound", async () => {
  const event = release({ x: 255, y: 510, w: 132, angle: 0 });
  assert.ok(event.contact && event.to < 90);
  const { angles, impacts } = await playSwing(event);
  assert.ok(angles.every(angle => angle <= event.to + .01), "the plate cannot swing through the obstacle");
  assert.equal(angles.at(-1), event.to);
  assert.ok(impacts.length > 0, "impact is emitted when the board hits, not when the animation ends");
  const firstContact = angles.findIndex(angle => angle > event.to - .3);
  assert.ok(firstContact >= 0 && Math.min(...angles.slice(firstContact + 1)) < event.to - 1,
    "after contact the plate should rebound before coming to rest");
});

test("momentum carries the board into an obstacle past vertical without crossing it", async () => {
  const event = release({ x: 180, y: 489, w: 124, angle: 90 });
  assert.equal(event.contact, false);
  const { angles, impacts } = await playSwing(event);
  const farthest = Math.max(...angles);
  assert.ok(farthest > 90 && farthest < 93, "the board should bounce before entering the obstacle");
  assert.ok(impacts.length > 0);
  assert.equal(angles.at(-1), 90);
});
