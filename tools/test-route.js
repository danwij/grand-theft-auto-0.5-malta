// Checks that the route to the next checkpoint is the shortest one over the roads, and that the map pauses the game.
const assert = require('assert');
const { MALTA, game, placeCarAtStart, initCheckpoints, findRoute, runSteps, toggleMap } = require('./load-game');

// Shortest way by simply trying everything up to a maximum length
function shortestLength([startX, startY], goal, maxLength) {
    const key = (x, y) => x * 1000000 + y;
    const shortest = new Map([[key(startX, startY), 0]]);
    const queue = [key(startX, startY)];
    for (const current of queue) {
        for (const next of game.town.roadGraph.get(current)) {
            const nextKey = key(next.x, next.y);
            const length = shortest.get(current) + next.length;
            if (length > maxLength || length >= (shortest.get(nextKey) ?? Infinity)) continue;
            shortest.set(nextKey, length);
            queue.push(nextKey);
        }
    }
    return shortest.get(key(goal.x, goal.y));
}

for (let i = 0; i < 200; i++) {
    game.chosenStart = MALTA.starts[i % MALTA.starts.length];
    placeCarAtStart();
    initCheckpoints();
    const goal = game.checkpoints[i % 5];
    const route = findRoute(game.car, goal);
    assert(route, `${game.start.name}: no route`);
    const { points, length } = route;
    assert(Math.hypot(points[0][0] - game.car.x, points[0][1] - game.car.y) < 1, 'does not start at the car');
    assert.deepStrictEqual([...points.at(-1)], [goal.x, goal.y]);
    
    // Every step follows a road
    let total = Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]);
    for (let j = 2; j < points.length; j++) {
        const [x, y] = points[j - 1];
        const next = game.town.roadGraph.get(x * 1000000 + y).find(n => n.x === points[j][0] && n.y === points[j][1]);
        assert(next, 'leaves the road');
        total += next.length;
    }
    assert(Math.abs(total - length) < 1);
    
    // Compare the part after the first road point with the shortest way from there
    const [first, second] = points;
    const rest = length - Math.hypot(second[0] - first[0], second[1] - first[1]);
    assert(rest - shortestLength(second, goal, rest + 1) <= 50, 'not the shortest route');
}

// Opening the map stops the clock, closing it continues where it was
game.gameStarted = true;
game.startTime = Date.now() - 5000;
runSteps(100);
assert(game.route.points.length > 1);
const { startTime } = game;
toggleMap();
assert(game.mapOpenedAt);
game.mapOpenedAt -= 60000; // As if it was open for a minute
toggleMap();
assert.strictEqual(game.mapOpenedAt, null);
assert(Math.abs(game.startTime - startTime - 60000) < 1000);
