(function (root) {
  "use strict";

  const width = 630;
  const height = 1120;
  const frame = { left: 12, right: 618, top: 14, bottom: 1106 };
  const ticks = 4;
  const clearance = 1;
  const headRadius = 25.5;
  const driverClearance = 12;
  const swingStep = 1 / 120;
  const motionGravity = 11800;
  const swingDamping = .43;
  const rebound = .39;
  const radians = angle => angle * Math.PI / 180;
  const degrees = angle => angle * 180 / Math.PI;
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const normalAngle = angle => ((angle + 180) % 360 + 360) % 360 - 180;
  const contains = (mask, id) => Boolean(mask & (1 << id));

  function along(x, y, offset, angle) {
    return { x: x + offset * Math.cos(radians(angle)), y: y + offset * Math.sin(radians(angle)) };
  }

  function capsule(plate, pose) {
    const r = plate.h / 2;
    const end = plate.w / 2 - r;
    return { a: along(pose.x, pose.y, -end, pose.angle), b: along(pose.x, pose.y, end, pose.angle), r };
  }

  function pointDistanceSquared(p, a, b) {
    const x = b.x - a.x;
    const y = b.y - a.y;
    const u = clamp(((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y), 0, 1);
    return (p.x - a.x - u * x) ** 2 + (p.y - a.y - u * y) ** 2;
  }

  function overlaps(p, q, margin = 0) {
    const px = p.b.x - p.a.x, py = p.b.y - p.a.y;
    const qx = q.b.x - q.a.x, qy = q.b.y - q.a.y;
    const dx = q.a.x - p.a.x, dy = q.a.y - p.a.y;
    const denominator = px * qy - py * qx;
    if (Math.abs(denominator) > 1e-8) {
      const t = (dx * qy - dy * qx) / denominator;
      const u = (dx * py - dy * px) / denominator;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return true;
    }
    const shortest = Math.min(
      pointDistanceSquared(p.a, q.a, q.b), pointDistanceSquared(p.b, q.a, q.b),
      pointDistanceSquared(q.a, p.a, p.b), pointDistanceSquared(q.b, p.a, p.b)
    );
    return shortest < (p.r + q.r + margin) ** 2;
  }

  function prepare(level) {
    for (const plate of level.plates) {
      plate.home = capsule(plate, plate);
      plate.layer = 0;
      for (let i = 0; i < plate.id; i++) {
        const behind = level.plates[i];
        if (overlaps(plate.home, behind.home, clearance)) plate.layer = Math.max(plate.layer, behind.layer + 1);
      }
      plate.pinMask = 0;
      for (const hole of plate.holes) {
        Object.assign(hole, along(plate.x, plate.y, hole.offset, plate.angle));
        plate.pinMask |= 1 << hole.id;
      }
    }
    level.frontFirst = [...level.plates].sort((a, b) => b.layer - a.layer || b.id - a.id);
  }

  function solePin(plate, mask) {
    const pins = mask & plate.pinMask;
    return pins && !(pins & (pins - 1)) ? plate.holes.find(hole => contains(pins, hole.id)) : null;
  }

  function poseAt(plate, pin, angle) {
    return pin ? { ...along(pin.x, pin.y, -pin.offset, angle), angle } : { x: plate.x, y: plate.y, angle: plate.angle };
  }

  function outside(shape) {
    const { a, b, r } = shape;
    return Math.min(a.x, b.x) - r < frame.left || Math.max(a.x, b.x) + r > frame.right ||
      Math.min(a.y, b.y) - r < frame.top || Math.max(a.y, b.y) + r > frame.bottom;
  }

  function geometry(level, mask, broken = {}, angles = []) {
    const plates = level.plates.map(plate => {
      const pin = solePin(plate, mask);
      const pose = poseAt(plate, pin, angles[plate.id] ?? plate.angle);
      return { ...plate, ...pose, pin, shape: capsule(plate, pose), present: Boolean(plate.pinMask & mask) && !broken[plate.id] };
    });
    const occluders = plates.filter(plate => plate.present);
    const screws = plates.flatMap(plate => plate.holes.map(hole => {
      const present = contains(mask, hole.id);
      const covered = present && occluders.some(upper => upper.layer > plate.layer &&
        pointDistanceSquared(hole, upper.shape.a, upper.shape.b) < (upper.shape.r + driverClearance) ** 2);
      return { ...hole, plate: plate.id, layer: plate.layer, covered, present };
    }));
    return { plates, screws, available: screws.filter(screw => screw.present && !screw.covered) };
  }

  function sweepClear(from, to, blocked) {
    const steps = Math.ceil(Math.abs(to - from) / .75);
    let clear = from;
    for (let i = 1; i <= steps; i++) {
      let candidate = i === steps ? to : from + (to - from) * i / steps;
      if (blocked(candidate)) {
        for (let refinement = 0; refinement < 7; refinement++) {
          const middle = (clear + candidate) / 2;
          if (blocked(middle)) candidate = middle;
          else clear = middle;
        }
        return clear;
      }
      clear = candidate;
    }
    return clear;
  }

  function swingPath(plate, pin, move, gravityAngle, blocked) {
    const { from, to, contact } = move;
    const direction = Math.sign(to - from);
    const inertiaPerMass = (plate.w ** 2 + plate.h ** 2) / 12 + pin.offset ** 2;
    // Stabilize playback time for large plates and pins very near the center.
    const rate = clamp(Math.sqrt(motionGravity * Math.abs(pin.offset) / inertiaPerMass), 4.8, 8);
    const gravity = rate * rate;
    const drag = 2 * swingDamping * rate;
    let angle = from;
    const initialTilt = Math.abs(from - gravityAngle);
    let velocity = initialTilt > 178 ? direction * .5 : 0;
    let quiet = 0;
    const samples = [from];
    const impacts = [];

    for (let frame = 1; frame <= 300; frame++) {
      const torquePerInertia = -gravity * Math.sin(radians(angle - gravityAngle));
      velocity += (torquePerInertia - drag * velocity) * swingStep;
      const projected = angle + degrees(velocity * swingStep);
      const atStop = contact && direction * (projected - to) >= 0;
      const candidate = atStop ? to : projected;
      angle = sweepClear(angle, candidate, blocked);
      if (atStop || angle !== candidate) {
        if (Math.abs(velocity) > .48) impacts.push(frame);
        velocity = -velocity * rebound;
      }
      samples.push(angle);
      const still = Math.abs(angle - to) <= .55 && Math.abs(velocity) < .11;
      quiet = still ? quiet + 1 : 0;
      if (quiet === 3) break;
    }
    samples.push(to);
    return { samples, impacts, sampleMs: swingStep * 1000 };
  }

  function settle(level, previous, mask, broken, trace = false) {
    const angles = previous.angles.slice();
    const motions = trace ? [] : null;
    const bodies = level.plates.map(plate => {
      const active = Boolean(mask & plate.pinMask);
      const pin = active ? solePin(plate, mask) : null;
      const angle = pin ? angles[plate.id] : plate.angle;
      const pose = poseAt(plate, pin, angle);
      if (!broken[plate.id] && active) return { plate, pin, shape: capsule(plate, pose) };
      if (motions && !previous.broken[plate.id] && (previous.mask & plate.pinMask)) {
        const lastPin = solePin(plate, previous.mask);
        motions.push({ type: broken[plate.id] ? "break" : "fall", plate: plate.id, pose: poseAt(plate, lastPin, previous.angles[plate.id]) });
      }
      return null;
    });
    const hinged = level.frontFirst.map(plate => bodies[plate.id]).filter(body => body?.pin?.offset);
    if (!hinged.length) return { angles, motions };

    for (const body of hinged) {
      const { plate, pin } = body;
      const angle = angles[plate.id];
      let delta = normalAngle((pin.offset < 0 ? 90 : -90) - angle);
      if (delta === -180 && plate.releaseSide > 0) delta = 180;
      body.target = Math.round((angle + delta) * ticks);
      body.neighbors = bodies.filter(other => other && other !== body && other.plate.layer === plate.layer);
      body.posts = level.plates.flatMap(other => other.id !== plate.id && other.layer === plate.layer ?
        other.holes.filter(hole => contains(mask, hole.id)) : []);
    }

    // A body that was blocked can continue if another hinge moves out of the way.
    // Every sweep advances a finite number of ticks toward the same gravity target.
    let changed = true;
    while (changed) {
      changed = false;
      for (const body of hinged) {
        const { plate, pin, target } = body;
        const start = Math.round(angles[plate.id] * ticks);
        const direction = Math.sign(target - start);
        if (!direction) continue;
        let current = start;
        let contact = false;
        const shapeAt = value => capsule(plate, poseAt(plate, pin, value / ticks));
        const blocked = shape => outside(shape) || body.neighbors.some(other => overlaps(shape, other.shape, clearance)) ||
          body.posts.some(post => pointDistanceSquared(post, shape.a, shape.b) < (shape.r + headRadius) ** 2);
        while (current !== target) {
          const next = current + direction * Math.min(ticks, Math.abs(target - current));
          if (blocked(shapeAt(next))) {
            while (current + direction !== next && !blocked(shapeAt(current + direction))) current += direction;
            contact = true;
            break;
          }
          current = next;
        }
        if (current === start) continue;
        angles[plate.id] = current / ticks;
        body.shape = shapeAt(current);
        if (motions) {
          const move = { type: "swing", plate: plate.id, from: start / ticks, to: current / ticks, contact };
          const path = swingPath(plate, pin, move, target / ticks, angle => blocked(shapeAt(angle * ticks)));
          motions.push({ ...move, ...path });
        }
        changed = true;
      }
    }
    return { angles, motions };
  }

  const api = { width, height, frame, prepare, geometry, settle };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.WorkshopPhysics = api;
})(globalThis);
