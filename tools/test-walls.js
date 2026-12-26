// Checks that houses and the sea stop the car.
const assert = require('assert');
const { game, placeCarAtStart, findObstacle, moveCar, isOnLand, runSteps } = require('./load-game');

// The map corner is open sea
assert(!isOnLand(100, 100));
assert(findObstacle(game.car, 100, 100));

// Whatever the car drives into, it never ends up somewhere blocked
for (let i = 0; i < 400; i++) {
    placeCarAtStart();
    const angle = i * 2.4;
    for (let frame = 0; frame < 300; frame++) {
        game.car.vx = Math.cos(angle) * 5;
        game.car.vy = Math.sin(angle) * 5;
        game.car.yawRate = Math.sin(i + frame / 20) * 0.05;
        moveCar(game.car);
        assert(!findObstacle(game.car, game.car.x, game.car.y), `${game.start.name}: the car went into something`);
    }
}

// Gaps as wide as the car, where it can't move either way: it gets put back on the road and can drive on
for (const [x, y, angle] of [
    [102738.39492538341, 88323.71376652826, 1.3216198085611939],
    [93758.63210894447, 34148.934697416815, -0.4190746398246964],
    [99517.38076342428, 88172.27365241088, 0.853297000867571],
    [609471.8776818152, 449696.7445790583, -0.6171005755316136]
]) {
    placeCarAtStart();
    Object.assign(game, { gameStarted: true, gameOver: false, gameWon: false, barrels: [], checkpoints: [] });
    Object.assign(game.car, { x, y, angle });
    game.keys.w = true;
    for (let frame = 0; frame < 60 * 4; frame++) runSteps(1000 / 60);
    assert(!findObstacle(game.car, game.car.x, game.car.y));
    assert(Math.hypot(game.car.x - x, game.car.y - y) > 40, `still stuck at ${x}, ${y}`);
}
