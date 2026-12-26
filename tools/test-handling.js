// Checks that the car accelerates, brakes, corners and drifts as intended.
const assert = require('assert');
const { MALTA, MAP_SCALE, game, placeCarAtStart, updateHandling, runSteps } = require('./load-game');

// Handling, on an endless empty plane
const car = game.car;
const drive = (steps, pressed) => {
    const keys = Object.fromEntries([...pressed].map(key => [key === '_' ? 'space' : key, true]));
    const before = { x: car.x, y: car.y, angle: car.angle };
    let maxSlip = 0;
    for (let i = 0; i < steps; i++) {
        updateHandling(car, keys);
        car.x += car.vx;
        car.y += car.vy;
        car.angle += car.yawRate;
        maxSlip = Math.max(maxSlip, slipAngle());
    }
    return { distance: Math.hypot(car.x - before.x, car.y - before.y), turned: car.angle - before.angle, maxSlip };
};
// Angle in degrees between where the car points and where it goes
const slipAngle = () => {
    if (car.speed < 0.5) return 0;
    const cos = (car.vx * Math.sin(car.angle) - car.vy * Math.cos(car.angle)) / car.speed;
    return Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
};
const reset = () => Object.assign(car, { x: 0, y: 0, angle: 0, vx: 0, vy: 0, speed: 0, steer: 0, yawRate: 0 });

reset();
assert.strictEqual(drive(60, 'd').turned, 0, 'turns while standing still');
drive(300, 'w');
assert(car.speed > 6.5 && car.speed <= car.maxSpeed, `top speed ${car.speed}`);
assert(drive(40, 's').distance < 150, 'brakes are too weak');
drive(120, 's');
assert(Math.abs(car.speed - car.maxReverseSpeed) < 0.2, `reverse speed ${car.speed}`);

for (const [key, side] of [['a', -1], ['d', 1]]) {
    // Full steering at full throttle holds the corner without spinning
    reset();
    drive(300, 'w');
    const corner = drive(120, 'w' + key);
    assert(corner.turned * side > 1, `turns only ${corner.turned}`);
    assert(corner.maxSlip < 12, `slides ${corner.maxSlip} degrees without the handbrake`);
    
    // The handbrake starts a drift, and letting go ends it
    reset();
    drive(120, 'w');
    const drift = drive(40, 'w_' + key);
    assert(drift.maxSlip > 20 && drift.maxSlip < 80, `drift angle ${drift.maxSlip}`);
    drive(90, 'w');
    assert(slipAngle() < 3, `still sliding ${slipAngle()} degrees`);
}

// The same time gives the same drive on every screen
const distances = [30, 60, 144].map(refreshRate => {
    placeCarAtStart();
    Object.assign(game, { start: MALTA.starts[0], barrels: [], checkpoints: [], gameStarted: true });
    Object.assign(car, { x: MALTA.starts[0].x * MAP_SCALE, y: MALTA.starts[0].y * MAP_SCALE, angle: MALTA.starts[0].angle });
    game.keys.w = true;
    const { x, y } = car;
    for (let frame = 0; frame < refreshRate; frame++) runSteps(1000 / refreshRate);
    return Math.hypot(car.x - x, car.y - y);
});
assert(Math.max(...distances) - Math.min(...distances) < 15, `distances differ: ${distances}`);
