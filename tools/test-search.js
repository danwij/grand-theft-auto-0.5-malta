// Checks that addresses are found and that a race can start at every one of them.
const assert = require('assert');
const { MALTA, game, placeCarAtStart, initCheckpoints, findObstacle, searchAddresses } = require('./load-game');

const first = query => searchAddresses(query)[0]?.name;
assert.strictEqual(first('sliema'), 'Sliema');
assert.strictEqual(first('bugibba'), 'Buġibba'); // Without Maltese letters
assert.strictEqual(first('triq il-kbira mosta'), 'Triq il-Kbira, Mosta');
assert.strictEqual(first('St Julians'), "Saint Julian's");
assert.strictEqual(first('marsaskala'), 'Marsascala'); // Other spelling
assert.strictEqual(first('Triq ir-Repubblika, Valletta'), 'Triq ir-Repubblika, Valletta');
assert.strictEqual(first('republic street valletta'), 'Triq ir-Repubblika, Valletta'); // English name
assert.strictEqual(first('222 Triq ir-Repubblika, Valletta'), '222 Triq ir-Repubblika, Valletta');
assert.strictEqual(first('triq ir-repubblika 222 valletta'), '222 Triq ir-Repubblika, Valletta');
assert.match(searchAddresses('9999 Triq ir-Repubblika, Valletta')[0].note, /9999/);
assert.strictEqual(searchAddresses('qqqq').length, 0);
assert.strictEqual(searchAddresses(' , triq').length, 0);

// The car fits at every address, and every tenth one gets a full race
MALTA.addresses.forEach(([name, area, , x, y, angle, network, numbers], i) => {
    for (const spot of [[x, y, angle, network], ...numbers.map(n => n.slice(1))]) {
        game.chosenStart = { name, x: spot[0], y: spot[1], angle: spot[2], network: spot[3] };
        placeCarAtStart();
        assert(!findObstacle(game.car, game.car.x, game.car.y), `${name}, ${area}: the car starts inside something`);
    }
    if (i % 10 === 0) {
        initCheckpoints();
        assert.strictEqual(game.checkpoints.length, game.totalCheckpoints, name);
    }
});
