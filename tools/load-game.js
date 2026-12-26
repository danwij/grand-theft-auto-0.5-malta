// Loads the game without a browser, for the tests. There is no canvas, so it doesn't start by itself.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const context = vm.createContext({
    console: { ...console, error() {} },
    document: { getElementById: id => id === 'gameCanvas' ? null : { addEventListener() {} }, addEventListener() {}, readyState: 'complete' },
    window: {}
});
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
vm.runInContext(`${read('malta-map.js')}\n${read('game.js')}
    centerCamera = () => {};
    loadTown();
    this.api = {
        MALTA, MAP_SCALE, game, placeCarAtStart, initCheckpoints, initBarrels, findObstacle, moveCar,
        isOnLand, updateHandling, runSteps, searchAddresses, findRoute, toggleMap
    };`, context);
module.exports = context.api;
