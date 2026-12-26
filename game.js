// Canvas setup
const canvas = document.getElementById('gameCanvas');
if (!canvas) {
    console.error('Canvas element not found!');
}
const ctx = canvas ? canvas.getContext('2d') : null;
if (!ctx) {
    console.error('Could not get 2d context!');
}

// Set canvas size
function resizeCanvas() {
    if (!canvas) return;
    
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    
    // The search and controls lie over the game: keep the arrow and scores clear of them
    const search = document.getElementById('addressSearch').getBoundingClientRect();
    const controls = document.querySelector('.controls').getBoundingClientRect();
    game.hud.top = search.bottom;
    game.hud.bottom = canvas.height - controls.top;
    game.hud.scoresTop = search.left < 220 ? search.bottom + 10 : 10;
    
    // Keep the car in view
    centerCamera();
    game.mapDrawn = false;
}

// World dimensions (larger than canvas), 20 pixels per meter
const MAP_SCALE = 2; // Pixels per map unit (0.1 m)
const WORLD_WIDTH = MALTA.width * MAP_SCALE;
const WORLD_HEIGHT = MALTA.height * MAP_SCALE;
const CELL_SIZE = 1000; // Size of the grid cells used to look up what is nearby

// Game speed: always 60 steps per second, whatever the refresh rate of the screen
const STEP_MS = 1000 / 60;

// Game state
const game = {
    car: {
        x: 0, // World coordinates - will be set after canvas resize
        y: 0, // World coordinates - will be set after canvas resize
        width: 40,
        height: 60,
        angle: 0, // in radians
        speed: 0,
        vx: 0, // Velocity in world coordinates, pixels per step
        vy: 0,
        stuckAt: null, // Where the car last got going, and how many steps it has been trying since
        stuckSteps: 0,
        steer: 0, // Current angle of the front wheels, in radians
        yawRate: 0, // How fast the car is turning, radians per step
        
        // Handling, in pixels and steps (1/60 s). 1 pixel per step is about 11 km/h
        maxSpeed: 7,
        maxReverseSpeed: 2.5,
        acceleration: 0.14,
        reverseAcceleration: 0.08,
        braking: 0.22,
        handbraking: 0.04,
        rolling: 0.02, // Slowing down without throttle
        maxSteer: 0.75,
        steerSpeed: 0.075, // How fast the wheels turn
        wheelBase: 40, // Shorter turns tighter
        grip: 0.17, // Sideways grip of the tires, limits how fast corners can be taken
        slideGrip: 0.09, // Grip once the car is sliding
        handbrakeGrip: 0.05 // Grip with the handbrake on
    },
    keys: {
        w: false,
        a: false,
        s: false,
        d: false,
        space: false
    },
    camera: {
        x: 0, // Camera position in world coordinates
        y: 0  // Camera position in world coordinates
    },
    hud: { top: 0, bottom: 0, scoresTop: 10 }, // Space taken by the search and controls
    previous: null, // Car and camera one step ago, for smooth drawing between steps
    town: {
        streets: null, // Grid of street segments {x1, y1, x2, y2, width, dashOffset}
        houses: null,   // Grid of houses {points, color}
        intersections: null, // Grid of intersections {x, y, radius}
        roadGraph: null, // Map of road points to the points they connect to
        networks: [], // Intersections per connected road network (Malta, Gozo, other)
        islands: [] // Coastlines {points}
    },
    route: null, // Way to the next checkpoint {points, length, checkpoint, age}
    mapOpenedAt: null, // Timestamp when the map was opened, null while it is closed
    mapDrawn: false, // The map only has to be drawn once each time it opens
    chosenStart: null, // Address picked in the search, null for a random town
    start: null, // Where this race starts {name, x, y, angle, network}
    barrels: [],
    explosions: [],
    gameOver: false,
    gameOverTime: null, // Timestamp when game over was triggered
    gameWon: false,
    gameWonTime: null, // Timestamp when game was won
    gameStarted: false, // Whether the game has started (after pressing R)
    checkpoints: [], // Array of checkpoint positions {x, y, radius, passed}
    currentCheckpointIndex: 0, // Index of the current active checkpoint
    startTime: null, // Timestamp when game started
    totalCheckpoints: 5 // Total number of checkpoints
};

// Keyboard controls
document.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (key === 'w' || key === 'arrowup') game.keys.w = true;
    if (key === 'a' || key === 'arrowleft') game.keys.a = true;
    if (key === 's' || key === 'arrowdown') game.keys.s = true;
    if (key === 'd' || key === 'arrowright') game.keys.d = true;
    if (e.key === ' ') {
        e.preventDefault(); // Prevent page scroll
        game.keys.space = true;
    }
});

document.addEventListener('keyup', (e) => {
    const key = e.key.toLowerCase();
    if (key === 'w' || key === 'arrowup') game.keys.w = false;
    if (key === 'a' || key === 'arrowleft') game.keys.a = false;
    if (key === 's' || key === 'arrowdown') game.keys.s = false;
    if (key === 'd' || key === 'arrowright') game.keys.d = false;
    if (e.key === ' ') {
        game.keys.space = false;
    }
});

// Mobile controls
const upBtn = document.getElementById('upBtn');
const leftBtn = document.getElementById('leftBtn');
const downBtn = document.getElementById('downBtn');
const rightBtn = document.getElementById('rightBtn');

function setupMobileButton(button, key) {
    button.addEventListener('touchstart', (e) => {
        e.preventDefault();
        game.keys[key] = true;
    });
    button.addEventListener('touchend', (e) => {
        e.preventDefault();
        game.keys[key] = false;
    });
    button.addEventListener('mousedown', (e) => {
        e.preventDefault();
        game.keys[key] = true;
    });
    button.addEventListener('mouseup', (e) => {
        e.preventDefault();
        game.keys[key] = false;
    });
}

setupMobileButton(upBtn, 'w');
setupMobileButton(leftBtn, 'a');
setupMobileButton(downBtn, 's');
setupMobileButton(rightBtn, 'd');

// Put items in every grid cell their bounding box touches, so only nearby ones are looked at
function buildGrid(items) {
    const cells = new Map();
    for (const item of items) {
        for (let cx = Math.floor(item.minX / CELL_SIZE); cx <= Math.floor(item.maxX / CELL_SIZE); cx++) {
            for (let cy = Math.floor(item.minY / CELL_SIZE); cy <= Math.floor(item.maxY / CELL_SIZE); cy++) {
                const key = cellKey(cx, cy);
                if (!cells.has(key)) cells.set(key, []);
                cells.get(key).push(item);
            }
        }
    }
    return cells;
}

function cellKey(cx, cy) {
    return cx * 100000 + cy;
}

// All items whose bounding box touches the given rectangle
function itemsInArea(grid, minX, minY, maxX, maxY) {
    const found = new Set();
    for (let cx = Math.floor(minX / CELL_SIZE); cx <= Math.floor(maxX / CELL_SIZE); cx++) {
        for (let cy = Math.floor(minY / CELL_SIZE); cy <= Math.floor(maxY / CELL_SIZE); cy++) {
            for (const item of grid.get(cellKey(cx, cy)) || []) {
                if (item.maxX >= minX && item.minX <= maxX && item.maxY >= minY && item.minY <= maxY) {
                    found.add(item);
                }
            }
        }
    }
    return found;
}

// Turn a stored shape ([x, y, dx, dy, ...]) into world points [[x, y], ...]
function decodeShape(shape, firstIndex = 0) {
    const points = [];
    let x = 0;
    let y = 0;
    for (let i = firstIndex; i < shape.length; i += 2) {
        x += shape[i];
        y += shape[i + 1];
        points.push([x * MAP_SCALE, y * MAP_SCALE]);
    }
    return points;
}

function boundsOf(points) {
    const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const [x, y] of points) {
        bounds.minX = Math.min(bounds.minX, x);
        bounds.minY = Math.min(bounds.minY, y);
        bounds.maxX = Math.max(bounds.maxX, x);
        bounds.maxY = Math.max(bounds.maxY, y);
    }
    return bounds;
}

// Load streets, houses, intersections and coastline from the Malta map
function loadTown() {
    const streets = [];
    for (const road of MALTA.roads) {
        const width = road[0] * MAP_SCALE;
        const points = decodeShape(road, 1);
        let dashOffset = 0; // Keeps the center line dashes even through bends
        for (let i = 1; i < points.length; i++) {
            const [x1, y1] = points[i - 1];
            const [x2, y2] = points[i];
            streets.push({
                x1, y1, x2, y2, width, dashOffset,
                minX: Math.min(x1, x2) - width / 2,
                minY: Math.min(y1, y2) - width / 2,
                maxX: Math.max(x1, x2) + width / 2,
                maxY: Math.max(y1, y2) + width / 2
            });
            dashOffset += Math.hypot(x2 - x1, y2 - y1);
        }
    }
    
    // Maltese limestone colors
    const colors = ['#E3CFA0', '#D9C08C', '#CDB27C', '#E8D9B5', '#C9AE7F'];
    const houses = MALTA.buildings.map((shape, i) => {
        const points = decodeShape(shape);
        return { points, color: colors[i % colors.length], ...boundsOf(points) };
    });
    
    // Grouped by road network, since there is no road between Malta and Gozo
    game.town.networks = MALTA.junctions.map(group => {
        const intersections = [];
        for (let i = 0; i < group.length; i += 3) {
            const x = group[i] * MAP_SCALE;
            const y = group[i + 1] * MAP_SCALE;
            const radius = group[i + 2] * MAP_SCALE / 2;
            intersections.push({
                x, y, radius, minX: x - radius, minY: y - radius, maxX: x + radius, maxY: y + radius
            });
        }
        return intersections;
    });
    
    game.town.streets = buildGrid(streets);
    game.town.roadGraph = buildRoadGraph(streets);
    game.town.houses = buildGrid(houses);
    game.town.intersections = buildGrid(game.town.networks.flat());
    game.town.islands = MALTA.land.map(shape => {
        const points = decodeShape(shape);
        return { points, ...boundsOf(points) };
    });
}

// Cut a polygon down to the part inside a rectangle (Sutherland-Hodgman)
function clipPolygon(points, minX, minY, maxX, maxY) {
    const sides = [[0, minX, 1], [0, maxX, -1], [1, minY, 1], [1, maxY, -1]];
    for (const [axis, limit, sign] of sides) {
        const clipped = [];
        for (let i = 0; i < points.length; i++) {
            const a = points[(i || points.length) - 1];
            const b = points[i];
            const aInside = (a[axis] - limit) * sign >= 0;
            const bInside = (b[axis] - limit) * sign >= 0;
            if (aInside !== bInside) {
                const t = (limit - a[axis]) / (b[axis] - a[axis]);
                clipped.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
            }
            if (bInside) clipped.push(b);
        }
        points = clipped;
    }
    return points;
}

// Land polygons inside one grid cell, worked out the first time the cell is needed
const landCells = new Map();
function landInCell(cx, cy) {
    const key = cellKey(cx, cy);
    if (!landCells.has(key)) {
        // Overlap the neighbouring cells a little so no gaps show between them
        const minX = cx * CELL_SIZE - 2;
        const minY = cy * CELL_SIZE - 2;
        const maxX = minX + CELL_SIZE + 4;
        const maxY = minY + CELL_SIZE + 4;
        landCells.set(key, game.town.islands
            .filter(i => i.maxX >= minX && i.minX <= maxX && i.maxY >= minY && i.minY <= maxY)
            .map(i => clipPolygon(i.points, minX, minY, maxX, maxY))
            .filter(points => points.length > 0));
    }
    return landCells.get(key);
}

function isInPolygon(x, y, points) {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i];
        const [xj, yj] = points[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

function isOnLand(x, y) {
    return landInCell(Math.floor(x / CELL_SIZE), Math.floor(y / CELL_SIZE))
        .some(points => isInPolygon(x, y, points));
}

// Closest point to (x, y) on the line from (x1, y1) to (x2, y2)
function closestPointOnLine(x, y, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / lengthSquared));
    const px = x1 + t * dx;
    const py = y1 + t * dy;
    return { x: px, y: py, distance: Math.hypot(x - px, y - py) };
}

// Closest point to (x, y) on a house wall
function closestPointOnHouse(x, y, house) {
    let closest = { distance: Infinity };
    for (let i = 0, j = house.points.length - 1; i < house.points.length; j = i++) {
        const point = closestPointOnLine(x, y, ...house.points[j], ...house.points[i]);
        if (point.distance < closest.distance) closest = point;
    }
    return closest;
}

// Check if a circle overlaps with any house
function overlapsHouse(x, y, radius) {
    for (const house of itemsInArea(game.town.houses, x - radius, y - radius, x + radius, y + radius)) {
        if (isInPolygon(x, y, house.points) || closestPointOnHouse(x, y, house).distance < radius) return true;
    }
    return false;
}

// Check if a position is outside all streets (not in the road)
function isOutsideRoad(x, y) {
    for (const street of itemsInArea(game.town.streets, x, y, x, y)) {
        if (closestPointOnLine(x, y, street.x1, street.y1, street.x2, street.y2).distance <= street.width / 2) {
            return false;
        }
    }
    return true;
}

// Put every road point in a graph: point -> the points it is connected to
function buildRoadGraph(streets) {
    const graph = new Map();
    const connect = (x1, y1, x2, y2) => {
        const key = pointKey(x1, y1);
        if (!graph.has(key)) graph.set(key, []);
        graph.get(key).push({ x: x2, y: y2, length: Math.hypot(x2 - x1, y2 - y1) });
    };
    for (const { x1, y1, x2, y2 } of streets) {
        connect(x1, y1, x2, y2);
        connect(x2, y2, x1, y1);
    }
    return graph;
}

function pointKey(x, y) {
    return x * 1000000 + y;
}

// Shortest way over the roads to a checkpoint (A*), one-way streets are ignored.
// Returns {points: [[x, y], ...], length}, or null when there is no road to it
function findRoute(from, checkpoint) {
    const goal = pointKey(checkpoint.x, checkpoint.y);
    const reached = new Map();
    
    // Points to look at, grouped by the total distance if we go through them. Groups of
    // 50 pixels (2.5 m) make this fast, and the route at most that much longer than needed
    const groups = [];
    let current = 0;
    const reach = (x, y, distance, previous) => {
        const key = pointKey(x, y);
        if (distance >= (reached.get(key)?.distance ?? Infinity)) return;
        const point = { x, y, key, distance, previous };
        reached.set(key, point);
        const total = distance + Math.hypot(checkpoint.x - x, checkpoint.y - y);
        const group = Math.max(current, Math.floor(total / 50));
        groups[group] ??= [];
        groups[group].push(point);
    };
    
    // Start on the closest road, in both directions
    const start = closestRoadPoint(from.x, from.y);
    const { x1, y1, x2, y2 } = start.street;
    reach(x1, y1, Math.hypot(x1 - start.x, y1 - start.y), null);
    reach(x2, y2, Math.hypot(x2 - start.x, y2 - start.y), null);
    
    for (; current < groups.length; current++) {
        for (const point of groups[current] || []) {
            if (reached.get(point.key) !== point) continue; // Found a shorter way here since
            if (point.key === goal) {
                const points = [];
                for (let p = point; p; p = p.previous) points.push([p.x, p.y]);
                points.push([start.x, start.y]);
                return { points: points.reverse(), length: point.distance };
            }
            for (const next of game.town.roadGraph.get(point.key)) {
                reach(next.x, next.y, point.distance + next.length, point);
            }
        }
    }
    return null;
}

// Keep the route up to date while driving, a few times per second
function updateRoute() {
    const checkpoint = game.checkpoints[game.currentCheckpointIndex];
    if (!checkpoint) {
        game.route = null;
        return;
    }
    if (game.route?.checkpoint === checkpoint && ++game.route.age < 10) return;
    game.route = { ...findRoute(game.car, checkpoint), checkpoint, age: 0 };
}

// Put the car at the chosen address, or in a random town
function placeCarAtStart() {
    const start = game.chosenStart || MALTA.starts[Math.floor(Math.random() * MALTA.starts.length)];
    game.start = start;
    game.car.x = start.x * MAP_SCALE;
    game.car.y = start.y * MAP_SCALE;
    game.car.angle = start.angle;
    game.car.speed = 0;
    game.car.vx = 0;
    game.car.vy = 0;
    game.car.steer = 0;
    game.car.yawRate = 0;
    game.car.stuckAt = null;
    game.previous = null;
    game.route = null;
    game.mapOpenedAt = null;
    centerCamera();
}

function centerCamera() {
    game.camera.x = game.car.x - canvas.width / 2;
    game.camera.y = game.car.y - canvas.height / 2;
}

// Plain lowercase letters and digits, so "Hamrun" finds "Ħamrun"
function normalizeText(text) {
    return text.toLowerCase().replace(/['’]s\b/g, 's').replace(/ħ/g, 'h').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, ' ').trim();
}

// Words that say nothing about which street it is
const COMMON_WORDS = new Set(['triq', 'street', 'st', 'road', 'rd', 'malta']);
function searchWords(text) {
    return normalizeText(text).split(' ').filter(word => word && !COMMON_WORDS.has(word));
}

let addressIndex = null;
function getAddressIndex() {
    addressIndex ??= MALTA.addresses.map(([name, area, otherNames, x, y, angle, network, numbers]) => ({
        label: area ? `${name}, ${area}` : name,
        isTown: !area,
        nameWords: searchWords(name),
        otherWords: searchWords(`${area} ${otherNames}`),
        spot: { x, y, angle, network },
        numbers
    }));
    return addressIndex;
}

// Find towns and streets, best match first. Returns [{name, note, x, y, angle, network}, ...]
function searchAddresses(query, limit = 8) {
    const words = searchWords(query);
    if (words.length === 0) return [];
    
    const matches = [];
    for (const address of getAddressIndex()) {
        let wordsInName = 0;
        let houseNumber = null;
        const isMatch = words.every(word => {
            if (address.nameWords.some(w => w.startsWith(word))) {
                wordsInName++;
                return true;
            }
            if (address.otherWords.some(w => w.startsWith(word))) {
                if (address.isTown) wordsInName++; // Another name of the town itself
                return true;
            }
            // A number that isn't part of the street name is a house number
            if (!/^\d/.test(word) || houseNumber) return false;
            houseNumber = word;
            return true;
        });
        if (!isMatch || (houseNumber && words.length === 1)) continue;
        
        const house = houseNumber && address.numbers.find(([number]) =>
            normalizeText(number).split(' ').includes(houseNumber));
        matches.push({
            // Prefer words in the name itself, towns, a known house number, and names without extra words
            score: wordsInName * 10 + (address.isTown || house ? 5 : 0) - address.nameWords.length,
            name: house ? `${house[0]} ${address.label}` : address.label,
            note: houseNumber && !house ? `number ${houseNumber} is not on the map` : '',
            ...(house ? { x: house[1], y: house[2], angle: house[3], network: house[4] } : address.spot)
        });
    }
    return matches.sort((a, b) => b.score - a.score).slice(0, limit);
}

// Start a new race at an address, or in a random town
function startAt(address) {
    game.chosenStart = address;
    restartGame();
}

function setupAddressSearch() {
    const form = document.getElementById('addressSearch');
    const input = document.getElementById('addressInput');
    const list = document.getElementById('addressResults');
    const status = document.getElementById('addressStatus');
    
    const close = () => {
        list.replaceChildren();
        status.textContent = '';
    };
    const choose = address => {
        close();
        input.value = address ? address.name : '';
        document.activeElement.blur(); // Give the keyboard back to the car
        startAt(address);
    };
    
    // Typing must not drive the car or start the race
    form.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Escape') close();
    });
    
    input.addEventListener('input', () => {
        close();
        const results = searchAddresses(input.value);
        if (results.length === 0 && input.value.trim().length > 2) status.textContent = 'No address found';
        list.append(...results.map(address => {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = address.note ? `${address.name} (${address.note})` : address.name;
            button.addEventListener('click', () => choose(address));
            const item = document.createElement('li');
            item.append(button);
            return item;
        }));
    });
    
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        const [best] = searchAddresses(input.value);
        if (best) choose(best);
        else status.textContent = 'No address found';
    });
    
    document.getElementById('randomStart').addEventListener('click', () => choose(null));
}

// Initialize checkpoints - a chain of intersections, each a short drive from the previous one
function initCheckpoints() {
    game.checkpoints = [];
    game.currentCheckpointIndex = 0;
    
    const minDistance = 4000; // 200 m
    const intersections = game.town.networks[game.start.network];
    let previous = game.car;
    
    while (game.checkpoints.length < game.totalCheckpoints) {
        // Within 500 m, or further away when there are few junctions around
        let options = [];
        for (let maxDistance = 10000; options.length === 0; maxDistance *= 2) {
            options = intersections.filter(i => {
                const distance = Math.hypot(i.x - previous.x, i.y - previous.y);
                return distance >= minDistance && distance <= maxDistance &&
                    game.checkpoints.every(c => Math.hypot(i.x - c.x, i.y - c.y) >= minDistance / 2);
            });
        }
        const { x, y } = options[Math.floor(Math.random() * options.length)];
        previous = { x, y, radius: 50, passed: false };
        game.checkpoints.push(previous);
    }
}

// Check if car has passed through a checkpoint
function checkCheckpointCollision(car, checkpoint) {
    if (checkpoint.passed) return false;
    
    const carCenterX = car.x;
    const carCenterY = car.y;
    const carRadius = Math.max(car.width, car.height) / 2;
    
    const dx = carCenterX - checkpoint.x;
    const dy = carCenterY - checkpoint.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    
    return distance < (carRadius + checkpoint.radius);
}

// Draw checkpoint
function drawCheckpoint(checkpoint) {
    if (!ctx || checkpoint.passed) return;
    
    // Only draw if visible
    if (!isVisible(checkpoint.x, checkpoint.y, checkpoint.radius)) return;
    
    const screen = worldToScreen(checkpoint.x, checkpoint.y);
    
    ctx.save();
    
    // Draw outer ring (pulsing effect)
    const pulse = Math.sin(Date.now() / 200) * 0.3 + 0.7; // Pulse between 0.4 and 1.0
    ctx.strokeStyle = `rgba(0, 255, 0, ${pulse})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(screen.x, screen.y, checkpoint.radius, 0, Math.PI * 2);
    ctx.stroke();
    
    // Draw inner circle
    ctx.fillStyle = 'rgba(0, 255, 0, 0.3)';
    ctx.beginPath();
    ctx.arc(screen.x, screen.y, checkpoint.radius * 0.7, 0, Math.PI * 2);
    ctx.fill();
    
    // Draw center marker
    ctx.fillStyle = '#00FF00';
    ctx.beginPath();
    ctx.arc(screen.x, screen.y, 8, 0, Math.PI * 2);
    ctx.fill();
    
    // Draw checkpoint number (if it's the current one)
    const checkpointNum = game.checkpoints.indexOf(checkpoint) + 1;
    if (checkpointNum === game.currentCheckpointIndex + 1) {
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 20px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(checkpointNum.toString(), screen.x, screen.y);
    }
    
    ctx.restore();
}

// Calculate edge indicator position for off-screen checkpoint
function getCheckpointIndicatorPosition(checkpoint) {
    if (!canvas || !checkpoint) return null;
    
    // Check if checkpoint is visible
    if (isVisible(checkpoint.x, checkpoint.y, checkpoint.radius)) {
        return null; // Checkpoint is visible, no indicator needed
    }
    
    // Convert checkpoint to screen coordinates
    const screen = worldToScreen(checkpoint.x, checkpoint.y);
    
    // Calculate direction from center of screen to checkpoint
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    const dx = screen.x - centerX;
    const dy = screen.y - centerY;
    const angle = Math.atan2(dy, dx);
    
    // Calculate intersection point with screen edge
    const margin = 30; // Distance from edge
    const leftEdge = margin;
    const rightEdge = canvas.width - margin;
    const topEdge = game.hud.top + margin;
    const bottomEdge = canvas.height - game.hud.bottom - margin;
    
    // Calculate where the ray from center intersects the screen edges
    const cosAngle = Math.cos(angle);
    const sinAngle = Math.sin(angle);
    
    let edgeX, edgeY;
    
    // Calculate intersection distances to each edge
    let tLeft = Infinity, tRight = Infinity, tTop = Infinity, tBottom = Infinity;
    
    if (cosAngle > 0.001) {
        tRight = (rightEdge - centerX) / cosAngle;
    } else if (cosAngle < -0.001) {
        tLeft = (leftEdge - centerX) / cosAngle;
    }
    
    if (sinAngle > 0.001) {
        tBottom = (bottomEdge - centerY) / sinAngle;
    } else if (sinAngle < -0.001) {
        tTop = (topEdge - centerY) / sinAngle;
    }
    
    // Find the smallest positive t (closest intersection)
    const t = Math.min(
        tLeft > 0 ? tLeft : Infinity,
        tRight > 0 ? tRight : Infinity,
        tTop > 0 ? tTop : Infinity,
        tBottom > 0 ? tBottom : Infinity
    );
    
    // Calculate intersection point
    edgeX = centerX + cosAngle * t;
    edgeY = centerY + sinAngle * t;
    
    // Clamp to screen bounds
    edgeX = Math.max(leftEdge, Math.min(rightEdge, edgeX));
    edgeY = Math.max(topEdge, Math.min(bottomEdge, edgeY));
    
    return {
        x: edgeX,
        y: edgeY,
        angle: angle
    };
}

// Draw checkpoint indicator arrow at edge of screen
function drawCheckpointIndicator(indicatorPos) {
    if (!ctx || !canvas || !indicatorPos) return;
    
    ctx.save();
    
    // Gentle pulsing effect (0.5 to 1.0 opacity)
    const pulse = Math.sin(Date.now() / 800) * 0.25 + 0.75; // Slower, gentler pulse
    
    const arrowSize = 25;
    const arrowX = indicatorPos.x;
    const arrowY = indicatorPos.y;
    const angle = indicatorPos.angle;
    
    ctx.translate(arrowX, arrowY);
    ctx.rotate(angle);
    
    // Draw arrow with pulsing opacity
    ctx.globalAlpha = pulse;
    ctx.fillStyle = '#00FF00';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    
    // Draw arrow shape (pointing right, will be rotated)
    ctx.beginPath();
    ctx.moveTo(arrowSize, 0); // Tip
    ctx.lineTo(-arrowSize * 0.5, -arrowSize * 0.6); // Bottom left
    ctx.lineTo(-arrowSize * 0.3, 0); // Inner left
    ctx.lineTo(-arrowSize * 0.5, arrowSize * 0.6); // Top left
    ctx.closePath();
    
    ctx.fill();
    ctx.stroke();
    
    // Draw glow effect
    ctx.globalAlpha = pulse * 0.3;
    ctx.fillStyle = '#00FF00';
    ctx.beginPath();
    ctx.arc(0, 0, arrowSize * 1.2, 0, Math.PI * 2);
    ctx.fill();
    
    ctx.restore();
}

// Draw UI (timer and checkpoint progress)
function drawUI() {
    if (!ctx || !canvas) return;
    
    ctx.save();
    
    // Draw timer
    const top = game.hud.scoresTop;
    if (game.startTime) {
        // Calculate elapsed time - use gameOverTime/gameWonTime if game ended, otherwise current time
        let endTime = Date.now();
        if (game.gameOver && game.gameOverTime) {
            endTime = game.gameOverTime;
        } else if (game.gameWon && game.gameWonTime) {
            endTime = game.gameWonTime;
        }
        const elapsed = (endTime - game.startTime) / 1000; // Convert to seconds
        const minutes = Math.floor(elapsed / 60);
        const seconds = (elapsed % 60).toFixed(2);
        const timeString = `${minutes}:${seconds.padStart(5, '0')}`;
        
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.fillRect(10, top, 150, 50);
        
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 24px Arial';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText('Time:', 15, top + 5);
        ctx.fillText(timeString, 15, top + 25);
    }
    
    // Draw checkpoint progress
    if (!game.gameOver && !game.gameWon) {
        const passedCount = game.checkpoints.filter(cp => cp.passed).length;
        const totalCount = game.totalCheckpoints;
        const progressText = `Checkpoints: ${passedCount} / ${totalCount}`;
        
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.fillRect(10, top + 60, 200, 40);
        
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 20px Arial';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(progressText, 15, top + 65);
        
        // Draw checkpoint indicator if current checkpoint is off-screen
        if (game.checkpoints.length > 0 && game.currentCheckpointIndex < game.checkpoints.length) {
            const currentCheckpoint = game.checkpoints[game.currentCheckpointIndex];
            const indicatorPos = getCheckpointIndicatorPosition(currentCheckpoint);
            if (indicatorPos) {
                drawCheckpointIndicator(indicatorPos);
            }
        }
    }
    
    ctx.restore();
}

// Initialize barrels - next to streets along the course
function initBarrels() {
    game.barrels = [];
    const barrelCount = 60;
    const barrelRadius = 13;
    const spread = 2000; // How far from the straight line between checkpoints barrels can be
    const course = [{ x: game.car.x, y: game.car.y }, ...game.checkpoints];
    
    for (let attempts = 0; attempts < 5000 && game.barrels.length < barrelCount; attempts++) {
        // Random spot along the course, then a random street close to it
        const leg = Math.floor(Math.random() * (course.length - 1));
        const t = Math.random();
        const nearX = course[leg].x + t * (course[leg + 1].x - course[leg].x) + (Math.random() - 0.5) * 2 * spread;
        const nearY = course[leg].y + t * (course[leg + 1].y - course[leg].y) + (Math.random() - 0.5) * 2 * spread;
        const streets = [...itemsInArea(game.town.streets, nearX - 200, nearY - 200, nearX + 200, nearY + 200)];
        if (streets.length === 0) continue;
        const street = streets[Math.floor(Math.random() * streets.length)];
        
        // Random spot along that street, just outside one of its edges
        const dx = street.x2 - street.x1;
        const dy = street.y2 - street.y1;
        const length = Math.hypot(dx, dy);
        if (length === 0) continue;
        const along = Math.random();
        const side = Math.random() < 0.5 ? -1 : 1;
        const offset = side * (street.width / 2 + 20 + Math.random() * 40); // 20-60 pixels outside the road
        const x = street.x1 + along * dx - offset * dy / length;
        const y = street.y1 + along * dy + offset * dx / length;
        
        const tooCloseToCar = Math.hypot(x - game.car.x, y - game.car.y) < 300;
        if (tooCloseToCar || !isOutsideRoad(x, y) || !isOnLand(x, y) || overlapsHouse(x, y, barrelRadius + 5)) continue;
        
        game.barrels.push({
            x: x,
            y: y,
            radius: barrelRadius,
            exploded: false,
            vx: 0, // Velocity X
            vy: 0, // Velocity Y
            mass: 1.0,
            friction: 0.95 // Friction coefficient (0.95 = 5% speed loss per frame)
        });
    }
}

// Convert world coordinates to screen coordinates
function worldToScreen(worldX, worldY) {
    return {
        x: worldX - game.camera.x,
        y: worldY - game.camera.y
    };
}

// Check if a world position is visible on screen
function isVisible(worldX, worldY, radius = 0) {
    const screen = worldToScreen(worldX, worldY);
    return screen.x + radius >= 0 && screen.x - radius <= canvas.width &&
           screen.y + radius >= 0 && screen.y - radius <= canvas.height;
}

// Draw barrel
function drawBarrel(barrel) {
    if (!ctx || barrel.exploded) return;
    
    // Only draw if visible
    if (!isVisible(barrel.x, barrel.y, barrel.radius)) return;
    
    const screen = worldToScreen(barrel.x, barrel.y);
    
    ctx.save();
    ctx.translate(screen.x, screen.y);
    
    // Barrel body (circular, red)
    ctx.fillStyle = '#8B0000';
    ctx.beginPath();
    ctx.arc(0, 0, barrel.radius, 0, Math.PI * 2);
    ctx.fill();
    
    // Black bands (horizontal lines on circular barrel)
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, barrel.radius, 0, Math.PI * 2);
    ctx.stroke();
    
    // Top and bottom bands
    ctx.fillStyle = '#000000';
    ctx.fillRect(-barrel.radius, -barrel.radius * 0.3, barrel.radius * 2, 4);
    ctx.fillRect(-barrel.radius, barrel.radius * 0.3 - 4, barrel.radius * 2, 4);
    
    // Explosive warning symbol (triangle on top)
    ctx.strokeStyle = '#FFD700';
    ctx.fillStyle = '#FFD700';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -barrel.radius + 4);
    ctx.lineTo(-6, -barrel.radius - 2);
    ctx.lineTo(6, -barrel.radius - 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    
    // Exclamation mark
    ctx.fillStyle = '#000000';
    ctx.fillRect(-1.5, -barrel.radius + 2, 3, 6);
    ctx.beginPath();
    ctx.arc(0, -barrel.radius + 10, 2, 0, Math.PI * 2);
    ctx.fill();
    
    // Outline
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, barrel.radius, 0, Math.PI * 2);
    ctx.stroke();
    
    ctx.restore();
}

// Create explosion effect (world coordinates)
function createExplosion(worldX, worldY) {
    const particleCount = 80; // Even more particles for dramatic effect
    const particles = [];
    
    // Create multiple types of particles
    for (let i = 0; i < particleCount; i++) {
        const angle = (Math.PI * 2 * i) / particleCount + (Math.random() - 0.5) * 1.2;
        const speed = 4 + Math.random() * 8;
        const hue = Math.random() < 0.6 ? Math.random() * 30 : 30 + Math.random() * 30; // Orange to red
        
        particles.push({
            x: worldX,
            y: worldY,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life: 1.0,
            decay: 0.01 + Math.random() * 0.02, // Slower decay for longer visibility
            size: 5 + Math.random() * 8,
            color: `hsl(${hue}, 100%, ${50 + Math.random() * 40}%)`,
            glow: Math.random() > 0.6 // More glowing particles
        });
    }
    
    game.explosions.push({
        particles: particles,
        x: worldX,
        y: worldY,
        radius: 0,
        maxRadius: 100, // Even bigger explosion
        frame: 0,
        maxFrames: 60 // Longer duration
    });
}

// Explode a barrel and trigger chain reactions
function explodeBarrel(barrel, sourceX, sourceY) {
    if (barrel.exploded) return;
    
    barrel.exploded = true;
    
    // Create explosion at barrel location
    createExplosion(barrel.x, barrel.y);
    
    const explosionRadius = 120; // Radius for chain explosions
    
    // Check if car is caught in this explosion
    if (!game.gameOver) {
        const car = game.car;
        const carRadius = Math.max(car.width, car.height) / 2;
        
        const dx = car.x - barrel.x;
        const dy = car.y - barrel.y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        
        if (distance < explosionRadius + carRadius) {
            // Car caught in explosion!
            createExplosion(car.x, car.y);
            game.gameOver = true;
            game.gameOverTime = Date.now();
        }
    }
    
    // Check for chain explosions - barrels within explosion radius
    game.barrels.forEach(otherBarrel => {
        if (otherBarrel.exploded || otherBarrel === barrel) return;
        
        const dx = otherBarrel.x - barrel.x;
        const dy = otherBarrel.y - barrel.y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        
        if (distance < explosionRadius) {
            // Chain explosion! Trigger with a slight delay for visual effect
            setTimeout(() => {
                explodeBarrel(otherBarrel, barrel.x, barrel.y);
            }, 50 + Math.random() * 100); // 50-150ms delay for cascading effect
        }
    });
}

// Update explosion (particles use world coordinates)
function updateExplosion(explosion) {
    explosion.frame++;
    
    // Expand the explosion circle with faster initial growth
    if (explosion.radius < explosion.maxRadius) {
        const growthRate = explosion.frame < 10 ? 8 : 3; // Fast initial growth
        explosion.radius = Math.min(explosion.radius + growthRate, explosion.maxRadius);
    }
    
    // Update particles (world coordinates)
    explosion.particles = explosion.particles.filter(particle => {
        particle.x += particle.vx;
        particle.y += particle.vy;
        particle.vx *= 0.96; // Slight slowdown
        particle.vy *= 0.96;
        particle.life -= particle.decay;
        return particle.life > 0;
    });
    
    // Keep explosion visible for a bit even after particles fade
    return explosion.particles.length > 0 || explosion.frame < explosion.maxFrames;
}

// Draw explosion (world coordinates)
function drawExplosion(explosion) {
    if (!ctx) return;
    
    // Only draw if visible
    if (!isVisible(explosion.x, explosion.y, explosion.maxRadius)) return;
    
    const screen = worldToScreen(explosion.x, explosion.y);
    const progress = explosion.frame / explosion.maxFrames;
    const alpha = Math.max(0, 1 - progress * 1.2); // Fade out more gradually
    
    // Draw particles first (behind the main explosion)
    explosion.particles.forEach(particle => {
        const particleScreen = worldToScreen(particle.x, particle.y);
        ctx.globalAlpha = particle.life * 0.9;
        
        if (particle.glow) {
            // Glowing particles with larger glow
            const glowGradient = ctx.createRadialGradient(
                particleScreen.x, particleScreen.y, 0,
                particleScreen.x, particleScreen.y, particle.size * 3
            );
            glowGradient.addColorStop(0, particle.color);
            glowGradient.addColorStop(0.5, particle.color.replace(')', ', 0.5)').replace('hsl', 'hsla'));
            glowGradient.addColorStop(1, 'transparent');
            ctx.fillStyle = glowGradient;
            ctx.beginPath();
            ctx.arc(particleScreen.x, particleScreen.y, particle.size * 3, 0, Math.PI * 2);
            ctx.fill();
        }
        
        // Particle core
        ctx.fillStyle = particle.color;
        ctx.beginPath();
        ctx.arc(particleScreen.x, particleScreen.y, particle.size / 2, 0, Math.PI * 2);
        ctx.fill();
    });
    
    // Draw multiple expanding circles for layered effect
    if (explosion.radius > 0 && alpha > 0) {
        // Outer glow - bright and visible
        const gradient1 = ctx.createRadialGradient(
            screen.x, screen.y, 0,
            screen.x, screen.y, explosion.radius
        );
        gradient1.addColorStop(0, `rgba(255, 220, 0, ${alpha * 0.8})`);
        gradient1.addColorStop(0.3, `rgba(255, 150, 0, ${alpha * 0.6})`);
        gradient1.addColorStop(0.6, `rgba(255, 100, 0, ${alpha * 0.4})`);
        gradient1.addColorStop(1, `rgba(255, 50, 0, 0)`);
        ctx.fillStyle = gradient1;
        ctx.beginPath();
        ctx.arc(screen.x, screen.y, explosion.radius, 0, Math.PI * 2);
        ctx.fill();
        
        // Inner bright white/yellow core
        const innerRadius = explosion.radius * 0.5;
        const gradient2 = ctx.createRadialGradient(
            screen.x, screen.y, 0,
            screen.x, screen.y, innerRadius
        );
        gradient2.addColorStop(0, `rgba(255, 255, 255, ${alpha * 1.0})`);
        gradient2.addColorStop(0.3, `rgba(255, 255, 150, ${alpha * 0.8})`);
        gradient2.addColorStop(1, `rgba(255, 200, 0, 0)`);
        ctx.fillStyle = gradient2;
        ctx.beginPath();
        ctx.arc(screen.x, screen.y, innerRadius, 0, Math.PI * 2);
        ctx.fill();
        
        // Outer bright ring
        ctx.strokeStyle = `rgba(255, 200, 0, ${alpha * 1.0})`;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(screen.x, screen.y, explosion.radius, 0, Math.PI * 2);
        ctx.stroke();
        
        // Additional outer ring for more visibility
        ctx.strokeStyle = `rgba(255, 100, 0, ${alpha * 0.6})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(screen.x, screen.y, explosion.radius * 0.8, 0, Math.PI * 2);
        ctx.stroke();
    }
    
    ctx.globalAlpha = 1.0;
}

// Collision detection between car and barrel
function checkCollision(car, barrel) {
    if (barrel.exploded) return false;
    
    // Circular collision detection
    const carCenterX = car.x;
    const carCenterY = car.y;
    const carRadius = Math.max(car.width, car.height) / 2;
    
    const dx = carCenterX - barrel.x;
    const dy = carCenterY - barrel.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    
    return distance < (carRadius + barrel.radius);
}

// Handle collision between car and barrel with physics
function handleCarBarrelCollision(car, barrel) {
    if (barrel.exploded) return;
    
    const carCenterX = car.x;
    const carCenterY = car.y;
    const carRadius = Math.max(car.width, car.height) / 2;
    
    const dx = barrel.x - carCenterX;
    const dy = barrel.y - carCenterY;
    const distance = Math.sqrt(dx * dx + dy * dy);
    
    if (distance < (carRadius + barrel.radius)) {
        // Calculate car's velocity vector
        const carVx = Math.sin(car.angle) * car.speed;
        const carVy = -Math.cos(car.angle) * car.speed;
        const carSpeed = Math.abs(car.speed);
        
        // Explosion threshold - explode if car speed is above 3.5
        const explosionThreshold = 3.5;
        
        if (carSpeed > explosionThreshold) {
            // Explode! Use chain explosion function
            explodeBarrel(barrel, car.x, car.y);
            
            // Also create explosion at car location
            createExplosion(car.x, car.y);
            for (let i = 0; i < 3; i++) {
                const offsetX = (Math.random() - 0.5) * 40;
                const offsetY = (Math.random() - 0.5) * 40;
                createExplosion(barrel.x + offsetX, barrel.y + offsetY);
            }
            game.gameOver = true;
            game.gameOverTime = Date.now();
        } else {
            // Push the barrel instead
            const overlap = (carRadius + barrel.radius) - distance;
            if (overlap > 0) {
                // Normalize collision vector
                const nx = dx / distance;
                const ny = dy / distance;
                
                // Separate the barrel from the car
                barrel.x += nx * overlap * 0.5;
                barrel.y += ny * overlap * 0.5;
                
                // Push barrel based on car's velocity
                const pushForce = carSpeed * 0.8; // Transfer 80% of car's speed
                barrel.vx += nx * pushForce;
                barrel.vy += ny * pushForce;
                
                // Also push car back slightly
                car.x -= nx * overlap * 0.3;
                car.y -= ny * overlap * 0.3;
                car.speed *= 0.7; // Slow down car when pushing
            }
        }
    }
}

// Find what stops the car at a position: null if it can be there, otherwise the direction pointing away from it.
// The car is two circles, front and back, so it can drive close alongside walls.
function findObstacle(car, x, y, angle = car.angle) {
    const radius = car.width / 2;
    const offset = car.height / 2 - radius;
    const dx = Math.sin(angle) * offset;
    const dy = -Math.cos(angle) * offset;
    return findCircleObstacle(car, x + dx, y + dy, radius) || findCircleObstacle(car, x - dx, y - dy, radius);
}

// The road surface is always free, because widened streets, bridges and archways overlap houses and sea.
function findCircleObstacle(car, x, y, radius) {
    let road = { distance: Infinity };
    for (const street of itemsInArea(game.town.streets, x, y, x, y)) {
        const point = closestPointOnLine(x, y, street.x1, street.y1, street.x2, street.y2);
        if (point.distance <= street.width / 2 - radius) return null;
        if (point.distance < road.distance) road = point;
    }
    
    let inside = !isOnLand(x, y);
    let wall = { distance: radius };
    for (const house of itemsInArea(game.town.houses, x - radius, y - radius, x + radius, y + radius)) {
        if (isInPolygon(x, y, house.points)) inside = true;
        const point = closestPointOnHouse(x, y, house);
        if (point.distance < wall.distance) wall = point;
    }
    
    if (inside) {
        // Drove off a road into a house or the sea: back towards the road, or back where the car came from
        if (road.distance < Infinity) return { nx: (road.x - x) / road.distance, ny: (road.y - y) / road.distance };
        const speed = Math.hypot(car.vx, car.vy) || 1;
        return { nx: -car.vx / speed, ny: -car.vy / speed };
    }
    if (wall.distance >= radius) return null;
    if (wall.distance === 0) return { nx: 0, ny: 0 };
    return { nx: (x - wall.x) / wall.distance, ny: (y - wall.y) / wall.distance };
}

// Move and turn the car, sliding along whatever it hits
function moveCar(car) {
    const angle = car.angle + car.yawRate;
    const hit = findObstacle(car, car.x + car.vx, car.y + car.vy, angle);
    let move = [car.vx, car.vy, angle];
    if (hit) {
        // Bounce back at half speed, but keep most of the speed along the wall
        const intoWall = Math.min(0, car.vx * hit.nx + car.vy * hit.ny);
        car.vx = (car.vx - 1.5 * intoWall * hit.nx) * 0.97;
        car.vy = (car.vy - 1.5 * intoWall * hit.ny) * 0.97;
        car.speed = Math.hypot(car.vx, car.vy);
        move = [
            [car.vx, car.vy, angle],
            [car.vx + 2 * hit.nx, car.vy + 2 * hit.ny, angle], // Nudged off the wall, so the car can turn away
            [car.vx, car.vy, car.angle]
        ].find(([dx, dy, a]) => !findObstacle(car, car.x + dx, car.y + dy, a));
        if (!move) {
            car.yawRate = 0;
            return;
        }
    }
    car.x += move[0];
    car.y += move[1];
    car.angle = move[2];
}

// Closest point on the middle of any street
function closestRoadPoint(x, y) {
    for (let range = 500; ; range *= 2) {
        let closest = { distance: Infinity };
        for (const street of itemsInArea(game.town.streets, x - range, y - range, x + range, y + range)) {
            const point = closestPointOnLine(x, y, street.x1, street.y1, street.x2, street.y2);
            if (point.distance < closest.distance) closest = { ...point, street };
        }
        if (closest.distance <= range) return closest;
    }
}

// The car can get wedged in a gap of its own width. After 3 seconds of trying to
// drive without getting anywhere, put it back on the road
function freeStuckCar(car, keys) {
    if (!car.stuckAt || Math.hypot(car.x - car.stuckAt.x, car.y - car.stuckAt.y) > 20) {
        car.stuckAt = { x: car.x, y: car.y };
        car.stuckSteps = 0;
    }
    if (keys.w || keys.s) car.stuckSteps++;
    if (car.stuckSteps < 180) return;
    
    const { x, y } = closestRoadPoint(car.x, car.y);
    Object.assign(car, { x, y, vx: 0, vy: 0, speed: 0, yawRate: 0, stuckAt: null });
}

// Check collision between two barrels
function checkBarrelBarrelCollision(barrel1, barrel2) {
    if (barrel1.exploded || barrel2.exploded) return;
    
    const dx = barrel2.x - barrel1.x;
    const dy = barrel2.y - barrel1.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const minDistance = barrel1.radius + barrel2.radius;
    
    if (distance < minDistance && distance > 0) {
        // Normalize collision vector
        const nx = dx / distance;
        const ny = dy / distance;
        
        // Separate barrels
        const overlap = minDistance - distance;
        const separationX = nx * overlap * 0.5;
        const separationY = ny * overlap * 0.5;
        
        barrel1.x -= separationX;
        barrel1.y -= separationY;
        barrel2.x += separationX;
        barrel2.y += separationY;
        
        // Exchange momentum (simple elastic collision)
        const relativeVx = barrel2.vx - barrel1.vx;
        const relativeVy = barrel2.vy - barrel1.vy;
        const dotProduct = relativeVx * nx + relativeVy * ny;
        
        if (dotProduct > 0) {
            const impulse = 2 * dotProduct / (barrel1.mass + barrel2.mass);
            barrel1.vx += impulse * barrel2.mass * nx;
            barrel1.vy += impulse * barrel2.mass * ny;
            barrel2.vx -= impulse * barrel1.mass * nx;
            barrel2.vy -= impulse * barrel1.mass * ny;
        }
    }
}

// Add a polygon to the current drawing path
function tracePolygon(points) {
    points.forEach(([x, y], i) => {
        if (i === 0) ctx.moveTo(x - game.camera.x, y - game.camera.y);
        else ctx.lineTo(x - game.camera.x, y - game.camera.y);
    });
    ctx.closePath();
}

// Draw the route to the next checkpoint as green dots
function drawRoute(dotSize, spacing) {
    if (!game.route?.points) return;
    
    ctx.save();
    ctx.strokeStyle = '#00FF00';
    ctx.lineWidth = dotSize;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([0, spacing]);
    ctx.beginPath();
    // From the checkpoint to the car, so the dots stay in place while the car moves
    for (let i = game.route.points.length - 1; i >= 0; i--) {
        const [x, y] = game.route.points[i];
        ctx.lineTo(x - game.camera.x, y - game.camera.y);
    }
    ctx.stroke();
    ctx.restore();
}

// Open or close the map. The game and its timer are paused while it is open
function toggleMap() {
    if (game.mapOpenedAt) {
        game.startTime += Date.now() - game.mapOpenedAt;
        game.mapOpenedAt = null;
    } else if (game.gameStarted && !game.gameOver && !game.gameWon) {
        game.mapOpenedAt = Date.now();
        game.mapDrawn = false;
        game.route = null; // Start the route exactly at the car
        updateRoute();
    }
}

// Draw the map, zoomed to show the car and the whole route
function drawMap() {
    const car = game.car;
    const checkpoint = game.route.checkpoint;
    const points = [[car.x, car.y], [checkpoint.x, checkpoint.y], ...(game.route.points || [])];
    const { minX, minY, maxX, maxY } = boundsOf(points);
    
    const margin = 60;
    const top = game.hud.top + 50; // Leaves room for the title
    const width = canvas.width - 2 * margin;
    const height = Math.max(100, canvas.height - top - game.hud.bottom - 2 * margin);
    const scale = Math.min(0.15, width / (maxX - minX), height / (maxY - minY));
    
    // Everything is drawn relative to the camera, so point it at the map area
    const camera = { ...game.camera };
    game.camera.x = (minX + maxX) / 2 - canvas.width / 2 / scale;
    game.camera.y = (minY + maxY) / 2 - (top + margin + height / 2) / scale;
    const left = game.camera.x;
    const up = game.camera.y;
    
    ctx.fillStyle = '#1f6f9f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.scale(scale, scale);
    ctx.fillStyle = '#2d5016';
    ctx.beginPath();
    game.town.islands.forEach(island => tracePolygon(island.points));
    ctx.fill();
    drawTown(left, up, left + canvas.width / scale, up + canvas.height / scale);
    drawRoute(7 / scale, 13 / scale);
    ctx.restore();
    
    // Checkpoint
    const toMap = ({ x, y }) => [(x - left) * scale, (y - up) * scale];
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#FFFFFF';
    ctx.fillStyle = '#008000';
    ctx.beginPath();
    ctx.arc(...toMap(checkpoint), 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 16px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(game.currentCheckpointIndex + 1, ...toMap(checkpoint));
    
    // Car, as an arrow in the direction it points
    ctx.save();
    ctx.translate(...toMap(car));
    ctx.rotate(car.angle);
    ctx.fillStyle = '#ff4444';
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.lineTo(11, 13);
    ctx.lineTo(0, 7);
    ctx.lineTo(-11, 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    
    // Title
    const distance = game.route.points ? `${Math.round(game.route.length / 20)} m to` : 'No road to';
    const title = `${distance} checkpoint ${game.currentCheckpointIndex + 1} of ${game.totalCheckpoints} - press M to close`;
    ctx.font = 'bold 18px Arial';
    const titleWidth = Math.min(canvas.width - 20, ctx.measureText(title).width + 30);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
    ctx.fillRect((canvas.width - titleWidth) / 2, game.hud.top + 10, titleWidth, 36);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(title, canvas.width / 2, game.hud.top + 28, titleWidth - 20);
    
    Object.assign(game.camera, camera);
}

// Draw background (sea, land, houses and streets)
function drawBackground() {
    if (!ctx || !canvas) return;
    
    const left = game.camera.x;
    const top = game.camera.y;
    const right = left + canvas.width;
    const bottom = top + canvas.height;
    
    // Draw sea, then land on top
    ctx.fillStyle = '#1f6f9f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#2d5016';
    for (let cx = Math.floor(left / CELL_SIZE); cx <= Math.floor(right / CELL_SIZE); cx++) {
        for (let cy = Math.floor(top / CELL_SIZE); cy <= Math.floor(bottom / CELL_SIZE); cy++) {
            ctx.beginPath();
            landInCell(cx, cy).forEach(tracePolygon);
            ctx.fill();
        }
    }
    
    drawTown(left, top, right, bottom);
}

// Draw the houses and streets inside a part of the world
function drawTown(left, top, right, bottom) {
    // Draw visible houses first (so streets appear on top)
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2;
    for (const house of itemsInArea(game.town.houses, left, top, right, bottom)) {
        ctx.fillStyle = house.color;
        ctx.beginPath();
        tracePolygon(house.points);
        ctx.fill();
        ctx.stroke();
    }
    
    // Draw all road edges before the asphalt, so edges don't cross other streets
    const streets = itemsInArea(game.town.streets, left, top, right, bottom);
    const drawStreets = (color, extraWidth) => {
        ctx.strokeStyle = color;
        ctx.lineCap = 'round';
        for (const street of streets) {
            ctx.lineWidth = street.width + extraWidth;
            ctx.beginPath();
            ctx.moveTo(street.x1 - left, street.y1 - top);
            ctx.lineTo(street.x2 - left, street.y2 - top);
            ctx.stroke();
        }
        ctx.lineCap = 'butt';
    };
    drawStreets('#ffffff', 4);
    drawStreets('#333333', 0);
    
    // Draw road markings (center line)
    ctx.strokeStyle = '#ffff00';
    ctx.lineWidth = 3;
    ctx.setLineDash([20, 20]);
    for (const street of streets) {
        ctx.lineDashOffset = street.dashOffset;
        ctx.beginPath();
        ctx.moveTo(street.x1 - left, street.y1 - top);
        ctx.lineTo(street.x2 - left, street.y2 - top);
        ctx.stroke();
    }
    ctx.setLineDash([]);
    
    // Cover the markings where streets cross
    ctx.fillStyle = '#333333';
    for (const intersection of itemsInArea(game.town.intersections, left, top, right, bottom)) {
        ctx.beginPath();
        ctx.arc(intersection.x - left, intersection.y - top, intersection.radius, 0, Math.PI * 2);
        ctx.fill();
    }
}

// Draw car (top-down view)
function drawCar() {
    if (!ctx) return;
    
    const screen = worldToScreen(game.car.x, game.car.y);
    
    ctx.save();
    ctx.translate(screen.x, screen.y);
    ctx.rotate(game.car.angle);
    
    // Car body
    ctx.fillStyle = '#ff4444';
    ctx.fillRect(-game.car.width / 2, -game.car.height / 2, game.car.width, game.car.height);
    
    // Car outline
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2;
    ctx.strokeRect(-game.car.width / 2, -game.car.height / 2, game.car.width, game.car.height);
    
    // FRONT INDICATOR - Bright yellow/orange front section
    ctx.fillStyle = '#FFAA00';
    ctx.fillRect(-game.car.width / 2, -game.car.height / 2, game.car.width, game.car.height / 3);
    
    // Front headlights (white/yellow circles)
    ctx.fillStyle = '#FFFFAA';
    ctx.beginPath();
    ctx.arc(-game.car.width / 4, -game.car.height / 2 + 8, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(game.car.width / 4, -game.car.height / 2 + 8, 4, 0, Math.PI * 2);
    ctx.fill();
    
    // Front arrow indicator pointing forward
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.moveTo(0, -game.car.height / 2 - 5);
    ctx.lineTo(-4, -game.car.height / 2 + 2);
    ctx.lineTo(4, -game.car.height / 2 + 2);
    ctx.closePath();
    ctx.fill();
    
    // Car windows (front and back)
    ctx.fillStyle = '#4a90e2';
    ctx.fillRect(-game.car.width / 2 + 5, -game.car.height / 2 + 5, game.car.width - 10, 12);
    ctx.fillRect(-game.car.width / 2 + 5, game.car.height / 2 - 20, game.car.width - 10, 15);
    
    // Car wheels
    ctx.fillStyle = '#222222';
    // Front wheels
    ctx.fillRect(-game.car.width / 2 - 3, -game.car.height / 2 + 10, 6, 12);
    ctx.fillRect(game.car.width / 2 - 3, -game.car.height / 2 + 10, 6, 12);
    // Back wheels
    ctx.fillRect(-game.car.width / 2 - 3, game.car.height / 2 - 22, 6, 12);
    ctx.fillRect(game.car.width / 2 - 3, game.car.height / 2 - 22, 6, 12);
    
    ctx.restore();
}

// Update camera based on car position
function updateCamera() {
    if (!canvas) return;
    
    // Look ahead of the car, further when it goes faster
    const lookAhead = 25;
    const desiredCameraX = game.car.x + game.car.vx * lookAhead - canvas.width / 2;
    const desiredCameraY = game.car.y + game.car.vy * lookAhead - canvas.height / 2;
    
    // Smoothly move camera towards desired position
    game.camera.x += (desiredCameraX - game.camera.x) * 0.1;
    game.camera.y += (desiredCameraY - game.camera.y) * 0.1;
    
    // Clamp camera to world bounds
    game.camera.x = Math.max(0, Math.min(WORLD_WIDTH - canvas.width, game.camera.x));
    game.camera.y = Math.max(0, Math.min(WORLD_HEIGHT - canvas.height, game.camera.y));
}

function clamp(value, limit) {
    return Math.max(-limit, Math.min(limit, value));
}

// Work out the car's new velocity and turning from the controls
function updateHandling(car, keys) {
    // Split the velocity into forward and sideways, seen from the car
    const sin = Math.sin(car.angle);
    const cos = Math.cos(car.angle);
    let forward = car.vx * sin - car.vy * cos;
    let sideways = car.vx * cos + car.vy * sin;
    const speed = Math.hypot(forward, sideways);
    
    // Throttle, brakes and reverse. The engine pulls less near top speed
    if (keys.w && forward < 0) forward = Math.min(0, forward + car.braking);
    else if (keys.w) forward += car.acceleration * (1 - (forward / car.maxSpeed) ** 2);
    else if (keys.s && forward > 0) forward = Math.max(0, forward - car.braking);
    else if (keys.s) forward -= car.reverseAcceleration * (1 - (forward / car.maxReverseSpeed) ** 2);
    else forward -= clamp(forward, car.rolling + 0.004 * Math.abs(forward));
    if (keys.space) forward -= clamp(forward, car.handbraking);
    
    // The wheels take a moment to turn, so short taps give small corrections
    const targetSteer = ((keys.d ? 1 : 0) - (keys.a ? 1 : 0)) * car.maxSteer;
    car.steer += clamp(targetSteer - car.steer, car.steerSpeed);
    
    // Turn with the front wheels, but no faster than the tires can hold.
    // The handbrake lets the back swing out further
    const swing = keys.space ? 2.2 * (1 - Math.abs(sideways) / Math.max(speed, 1)) : 1; // Less when already sideways
    const turnLimit = car.grip * swing / Math.max(speed, 1);
    let turn = clamp(forward / car.wheelBase * Math.tan(car.steer), turnLimit);
    // Without the handbrake a sliding car straightens itself out
    if (!keys.space) turn += 0.03 * sideways / Math.max(speed, 1);
    car.yawRate += (turn - car.yawRate) * 0.2;
    
    // The tires stop sideways movement up to their grip, the rest is a slide
    const isSliding = Math.abs(sideways) > 1;
    const grip = keys.space ? car.handbrakeGrip : isSliding ? car.slideGrip : car.grip;
    sideways -= clamp(sideways, grip);
    
    car.vx = forward * sin + sideways * cos;
    car.vy = -forward * cos + sideways * sin;
    car.speed = Math.hypot(car.vx, car.vy);
}

// Update game state
function update() {
    const car = game.car;
    
    // Update explosions even when game is over
    game.explosions = game.explosions.filter(explosion => updateExplosion(explosion));
    
    if (!game.gameStarted || game.gameOver || game.gameWon) return;
    
    const { x: oldX, y: oldY, angle: oldAngle } = car;
    updateHandling(car, game.keys);
    moveCar(car);
    freeStuckCar(car, game.keys);
    
    // Keep car within world bounds
    car.x = Math.max(car.width / 2, Math.min(WORLD_WIDTH - car.width / 2, car.x));
    car.y = Math.max(car.height / 2, Math.min(WORLD_HEIGHT - car.height / 2, car.y));
    
    // Update camera
    updateCamera();
    
    // Check checkpoint collisions
    if (game.checkpoints.length > 0 && game.currentCheckpointIndex < game.checkpoints.length) {
        const currentCheckpoint = game.checkpoints[game.currentCheckpointIndex];
        if (checkCheckpointCollision(car, currentCheckpoint)) {
            currentCheckpoint.passed = true;
            game.currentCheckpointIndex++;
            
            // If all checkpoints passed, win the game!
            if (game.currentCheckpointIndex >= game.checkpoints.length) {
                // All checkpoints passed!
                game.gameWon = true;
                game.gameWonTime = Date.now();
            }
        }
    }
    
    updateRoute();
    
    // Update barrel physics
    game.barrels.forEach(barrel => {
        if (barrel.exploded) return;
        
        // Apply friction
        barrel.vx *= barrel.friction;
        barrel.vy *= barrel.friction;
        
        // Stop very small velocities
        if (Math.abs(barrel.vx) < 0.1) barrel.vx = 0;
        if (Math.abs(barrel.vy) < 0.1) barrel.vy = 0;
        
        // Update barrel position (world coordinates)
        barrel.x += barrel.vx;
        barrel.y += barrel.vy;
        
        // Keep barrels within world bounds
        barrel.x = Math.max(barrel.radius, Math.min(WORLD_WIDTH - barrel.radius, barrel.x));
        barrel.y = Math.max(barrel.radius, Math.min(WORLD_HEIGHT - barrel.radius, barrel.y));
        
        // Bounce off walls (reverse velocity)
        if (barrel.x <= barrel.radius || barrel.x >= WORLD_WIDTH - barrel.radius) {
            barrel.vx *= -0.7; // Damping on bounce
        }
        if (barrel.y <= barrel.radius || barrel.y >= WORLD_HEIGHT - barrel.radius) {
            barrel.vy *= -0.7; // Damping on bounce
        }
    });
    
    // Check barrel-to-barrel collisions
    for (let i = 0; i < game.barrels.length; i++) {
        for (let j = i + 1; j < game.barrels.length; j++) {
            checkBarrelBarrelCollision(game.barrels[i], game.barrels[j]);
        }
    }
    
    // Check collisions with barrels (with physics)
    game.barrels.forEach(barrel => {
        handleCarBarrelCollision(car, barrel);
    });
    
    // A barrel can push the car back into a house, so undo the move if that happened
    if (findObstacle(car, car.x, car.y)) {
        car.x = oldX;
        car.y = oldY;
        car.angle = oldAngle;
    }
}

// Draw game over screen
function drawGameOver() {
    if (!ctx || !canvas) return;
    
    // Semi-transparent overlay so explosions are visible
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 48px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BOOM!', canvas.width / 2, canvas.height / 2 - 30);
    
    ctx.font = '24px Arial';
    ctx.fillText('Press R to restart', canvas.width / 2, canvas.height / 2 + 30);
}

// Draw win screen with stats
function drawWinScreen() {
    if (!ctx || !canvas) return;
    
    // Semi-transparent overlay
    ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    // Calculate stats
    const elapsed = game.gameWonTime ? (game.gameWonTime - game.startTime) / 1000 : 0;
    const minutes = Math.floor(elapsed / 60);
    const seconds = (elapsed % 60).toFixed(2);
    const timeString = `${minutes}:${seconds.padStart(5, '0')}`;
    const checkpointsPassed = game.checkpoints.filter(cp => cp.passed).length;
    const totalCheckpoints = game.totalCheckpoints;
    
    // Win message
    ctx.fillStyle = '#00FF00';
    ctx.font = 'bold 48px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('RACE COMPLETE!', canvas.width / 2, canvas.height / 2 - 150);
    
    // Stats box background
    const statsBoxY = canvas.height / 2 - 50;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.fillRect(canvas.width / 2 - 200, statsBoxY - 80, 400, 160);
    ctx.strokeStyle = '#00FF00';
    ctx.lineWidth = 3;
    ctx.strokeRect(canvas.width / 2 - 200, statsBoxY - 80, 400, 160);
    
    // Stats
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 28px Arial';
    ctx.fillText('Final Stats', canvas.width / 2, statsBoxY - 50);
    
    ctx.font = '24px Arial';
    ctx.fillText(`Time: ${timeString}`, canvas.width / 2, statsBoxY - 10);
    ctx.fillText(`Checkpoints: ${checkpointsPassed} / ${totalCheckpoints}`, canvas.width / 2, statsBoxY + 30);
    
    // Restart instruction
    ctx.font = '20px Arial';
    ctx.fillStyle = '#CCCCCC';
    ctx.fillText('Press R to restart', canvas.width / 2, canvas.height / 2 + 100);
}

// Draw start screen
function drawStartScreen() {
    if (!ctx || !canvas) return;
    
    // Semi-transparent overlay
    ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    // Title
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 56px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Grant Theft Malta 0.5', canvas.width / 2, canvas.height / 2 - 100, canvas.width - 20);
    
    ctx.font = '24px Arial';
    ctx.fillText(`Start: ${game.start.name}`, canvas.width / 2, canvas.height / 2 - 50, canvas.width - 40);
    
    // Instructions
    ctx.font = 'bold 32px Arial';
    ctx.fillText('Press R to Start', canvas.width / 2, canvas.height / 2);
    
    // Game instructions
    ctx.font = '20px Arial';
    ctx.fillStyle = '#CCCCCC';
    ctx.fillText('Use WASD or Arrow Keys to drive', canvas.width / 2, canvas.height / 2 + 60);
    ctx.fillText('Hold SPACEBAR to drift!', canvas.width / 2, canvas.height / 2 + 90);
    ctx.fillText('Follow the green dots through all checkpoints to win', canvas.width / 2, canvas.height / 2 + 120, canvas.width - 20);
    ctx.fillText('Press M for the map', canvas.width / 2, canvas.height / 2 + 150);
}

// Run as many game steps as fit in the elapsed time, returns how far we are into the next one (0-1)
let unusedTime = 0;
function runSteps(elapsed) {
    unusedTime += Math.min(elapsed, 100); // Don't race through a pause, like a hidden tab
    while (unusedTime >= STEP_MS) {
        unusedTime -= STEP_MS;
        game.previous = {
            x: game.car.x, y: game.car.y, angle: game.car.angle,
            cameraX: game.camera.x, cameraY: game.camera.y
        };
        update();
    }
    return unusedTime / STEP_MS;
}

// Main game loop
let lastFrameTime = null;
function gameLoop(time) {
    if (!ctx || !canvas) {
        requestAnimationFrame(gameLoop);
        return;
    }
    
    // The map pauses the game
    if (game.mapOpenedAt) {
        if (!game.mapDrawn) drawMap();
        game.mapDrawn = true;
        lastFrameTime = time;
        requestAnimationFrame(gameLoop);
        return;
    }
    
    // Update game state
    const progress = runSteps(time - (lastFrameTime ?? time));
    lastFrameTime = time;
    
    // Draw the car and camera between the last two steps, then put the real values back
    const { x, y, angle } = game.car;
    const { x: cameraX, y: cameraY } = game.camera;
    if (game.previous) {
        const blend = (from, to) => from + (to - from) * progress;
        game.car.x = blend(game.previous.x, x);
        game.car.y = blend(game.previous.y, y);
        game.car.angle = blend(game.previous.angle, angle);
        game.camera.x = blend(game.previous.cameraX, cameraX);
        game.camera.y = blend(game.previous.cameraY, cameraY);
    }
    
    // Clear canvas
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    // Draw background
    drawBackground();
    drawRoute(12, 36);
    
    // Draw barrels
    game.barrels.forEach(barrel => drawBarrel(barrel));
    
    // Draw current checkpoint (only show one at a time)
    if (game.checkpoints.length > 0 && game.currentCheckpointIndex < game.checkpoints.length) {
        drawCheckpoint(game.checkpoints[game.currentCheckpointIndex]);
    }
    
    // Draw car (if not game over or won)
    if (!game.gameOver && !game.gameWon) {
        drawCar();
    }
    
    // Draw explosions on top of everything for visibility
    game.explosions.forEach(explosion => drawExplosion(explosion));
    
    // Draw UI (timer and progress) - only when game has started
    if (game.gameStarted) {
        drawUI();
    }
    
    // Draw start screen if game hasn't started
    if (!game.gameStarted) {
        drawStartScreen();
    }
    
    // Draw win screen
    if (game.gameWon && game.gameWonTime) {
        drawWinScreen();
    }
    
    // Draw game over screen only after 2 seconds
    if (game.gameOver && game.gameOverTime) {
        const timeSinceExplosion = Date.now() - game.gameOverTime;
        if (timeSinceExplosion >= 2000) { // 2 seconds = 2000ms
            drawGameOver();
        }
    }
    
    Object.assign(game.car, { x, y, angle });
    Object.assign(game.camera, { x: cameraX, y: cameraY });
    
    // Request next frame
    requestAnimationFrame(gameLoop);
}

// Restart game
function restartGame() {
    if (!canvas) return;
    
    placeCarAtStart();
    game.gameOver = false;
    game.gameOverTime = null;
    game.gameWon = false;
    game.gameWonTime = null;
    game.gameStarted = false;
    game.currentCheckpointIndex = 0;
    game.explosions = [];
    game.startTime = null;
    initCheckpoints();
    initBarrels();
}

// Start/Restart on R key, map on M key
document.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 'm' && !e.repeat) toggleMap();
    if (e.key.toLowerCase() === 'r') {
        if (!game.gameStarted) {
            // Start the game
            game.gameStarted = true;
            game.startTime = Date.now();
        } else if (game.gameOver || game.gameWon) {
            // Restart the game
            restartGame();
        }
    }
});

// Initialize game when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initGame);
} else {
    initGame();
}

function initGame() {
    if (!canvas || !ctx) {
        console.error('Failed to initialize canvas');
        return;
    }
    
    // Resize canvas first to set dimensions
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    
    // Load the map and pick a start
    loadTown();
    placeCarAtStart();
    
    // Initialize checkpoints, then barrels along the way
    initCheckpoints();
    initBarrels();
    
    setupAddressSearch();
    
    // Don't start timer yet - wait for player to press R
    game.startTime = null;
    game.gameStarted = false;
    
    // Start game loop
    requestAnimationFrame(gameLoop);
}

