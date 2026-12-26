// Checks that races can be set up everywhere on the map.
// Run all tests with: node --test tools/
const assert = require('assert');
const { MALTA, game, placeCarAtStart, initCheckpoints, initBarrels, findObstacle, isOnLand } = require('./load-game');

// Every start gives a full race on the same road network
const seen = new Set();
for (let i = 0; i < 300; i++) {
    placeCarAtStart();
    initCheckpoints();
    const { name, network } = game.start;
    assert(!findObstacle(game.car, game.car.x, game.car.y), `${name}: the car starts inside something`);
    assert.strictEqual(game.checkpoints.length, game.totalCheckpoints, name);
    for (const c of game.checkpoints) {
        assert(game.town.networks[network].some(j => j.x === c.x && j.y === c.y), `${name}: unreachable checkpoint`);
        assert(!findObstacle(game.car, c.x, c.y), `${name}: blocked checkpoint`);
    }
    if (!seen.has(name)) {
        initBarrels();
        assert(game.barrels.length >= 30, `${name}: only ${game.barrels.length} barrels`);
        assert(game.barrels.every(b => isOnLand(b.x, b.y)), `${name}: barrel in the sea`);
    }
    seen.add(name);
}
assert.strictEqual(seen.size, MALTA.starts.length);
