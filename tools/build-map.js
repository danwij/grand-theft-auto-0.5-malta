// Downloads Malta, Gozo and Comino from OpenStreetMap and writes ../malta-map.js.
// Run with: node tools/build-map.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const BBOX = '35.78,14.18,36.09,14.58';
const MARGIN = 1000; // Sea around the islands, in map units

// Road widths in metres. Narrow streets are slightly widened so the car fits.
const ROAD_WIDTHS = {
    motorway: 9, trunk: 9, primary: 8, secondary: 8, tertiary: 7,
    unclassified: 6, residential: 6, living_street: 5
};

// Places a race can start: [name, latitude, longitude]
const STARTS = [
    ['Valletta', 35.8985, 14.5125],
    ['Sliema', 35.9120, 14.5030],
    ['Mosta', 35.9097, 14.4256],
    ['Rabat', 35.8815, 14.3990],
    ['Marsaxlokk', 35.8415, 14.5440],
    ['Mellieħa', 35.9565, 14.3625],
    ['Victoria, Gozo', 36.0440, 14.2395],
    ['Xagħra, Gozo', 36.0500, 14.2645]
];

async function download(query) {
    const response = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'User-Agent': 'osm-extract' },
        body: new URLSearchParams({ data: `[out:json][timeout:100];${query}out geom qt;` })
    });
    if (!response.ok) throw new Error(`Overpass returned ${response.status}, try again in a minute`);
    const result = await response.json();
    // Overpass reports timeouts as a remark on an otherwise successful, incomplete answer
    if (result.remark) throw new Error(result.remark);
    return result.elements;
}

// Map units are 0.1 m, x to the east and y to the south
const LAT0 = 35.94;
const toX = lon => lon * 111320 * Math.cos(LAT0 * Math.PI / 180) * 10;
const toY = lat => -lat * 110950 * 10;
const project = geometry => geometry.map(p => [Math.round(toX(p.lon)), Math.round(toY(p.lat))]);

// Joins line pieces that share end points into closed rings; open leftovers are dropped
function joinRings(lines) {
    const rings = [];
    const pending = new Set(lines);
    const same = (a, b) => a[0] === b[0] && a[1] === b[1];
    for (const first of pending) {
        pending.delete(first);
        let ring = first.slice();
        while (!same(ring[0], ring[ring.length - 1])) {
            const end = ring[ring.length - 1];
            const next = [...pending].find(l => same(l[0], end) || same(l[l.length - 1], end));
            if (!next) break;
            pending.delete(next);
            ring = ring.concat((same(next[0], end) ? next : next.slice().reverse()).slice(1));
        }
        if (ring.length > 3 && same(ring[0], ring[ring.length - 1])) rings.push(ring.slice(0, -1));
    }
    return rings;
}

const otherNames = tags => ['name:en', 'alt_name', 'alt_name:en', 'loc_name', 'loc_name:en', 'old_name', 'int_name']
    .map(key => tags[key]).filter(Boolean);

function isInRing([x, y], ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

async function main() {
    const roadTypes = Object.keys(ROAD_WIDTHS).join('|');
    // Two downloads at a time, because the server doesn't allow more
    const [roadAndCoastWays, buildingData] = await Promise.all([
        download(`(way[highway~"^(${roadTypes})(_link)?$"](${BBOX});way[natural=coastline](${BBOX}););`),
        download(`(way[building](${BBOX});relation[building][type=multipolygon](${BBOX}););`)
    ]);
    const [councilData, addressData] = await Promise.all([
        download(`relation[boundary=administrative][admin_level=8](${BBOX});`),
        download(`(node[place~"^(city|town|village|suburb|hamlet|quarter|neighbourhood)$"](${BBOX});nwr["addr:housenumber"]["addr:street"](${BBOX}););`)
    ]);
    const roadWays = roadAndCoastWays.filter(way => way.tags.highway);
    const coastWays = roadAndCoastWays.filter(way => way.tags.natural === 'coastline');

    const roads = roadWays.map(way => ({
        width: ROAD_WIDTHS[way.tags.highway.replace('_link', '')] * 10,
        name: way.tags.name,
        otherNames: otherNames(way.tags),
        nodes: way.nodes,
        points: project(way.geometry)
    }));
    // shortcut: courtyards are filled in, keep inner rings if they should be drivable
    const buildings = buildingData.flatMap(b => joinRings(b.type === 'way'
        ? [project(b.geometry)]
        : b.members.filter(m => m.role === 'outer' && m.geometry).map(m => project(m.geometry))));
    const land = joinRings(coastWays.map(way => project(way.geometry)));

    // Which roads connect to each other (Malta and Gozo have no road between them)
    const parent = new Map();
    const find = n => {
        while (parent.has(n)) n = parent.get(n);
        return n;
    };
    const degree = new Map();
    const nodeInfo = new Map();
    for (const road of roads) {
        road.nodes.forEach((n, i) => {
            const isEnd = i === 0 || i === road.nodes.length - 1;
            degree.set(n, (degree.get(n) || 0) + (isEnd ? 1 : 2));
            const width = Math.max(road.width, nodeInfo.get(n)?.width || 0);
            nodeInfo.set(n, { point: road.points[i], width });
            const a = find(road.nodes[0]), b = find(n);
            if (a !== b) parent.set(b, a);
        });
    }
    const networkSize = new Map();
    for (const n of nodeInfo.keys()) networkSize.set(find(n), (networkSize.get(find(n)) || 0) + 1);
    const networks = [...networkSize].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([root]) => root);

    // Junctions grouped by network: Malta, Gozo, everything else
    const junctions = [[], [], []];
    for (const [n, { point, width }] of nodeInfo) {
        if (degree.get(n) < 3) continue;
        const network = networks.indexOf(find(n));
        junctions[network < 0 ? 2 : network].push([...point, width]);
    }

    // Closest spot on one of the given roads that is part of a big network, facing along the road
    for (const road of roads) road.network = networks.indexOf(find(road.nodes[0]));
    const closestSpot = (x, y, candidates) => {
        let best = { distance: Infinity };
        for (const { points, network } of candidates) {
            if (network < 0) continue;
            for (let i = 1; i < points.length; i++) {
                const [x1, y1] = points[i - 1], [x2, y2] = points[i];
                const dx = x2 - x1, dy = y2 - y1;
                const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)));
                const px = Math.round(x1 + t * dx), py = Math.round(y1 + t * dy);
                const distance = Math.hypot(px - x, py - y);
                if (distance < best.distance) {
                    best = { x: px, y: py, angle: +Math.atan2(dx, -dy).toFixed(3), network, distance };
                }
            }
        }
        return best;
    };

    const starts = STARTS.map(([name, lat, lon]) => {
        const spot = closestSpot(toX(lon), toY(lat), roads);
        assert(spot.distance < 2000, `${name} is ${spot.distance / 10} m from a road`);
        assert.strictEqual(spot.network, name.includes('Gozo') ? 1 : 0, `${name} is on the wrong island`);
        return { name, ...spot };
    });

    // Addresses to search for: towns first, then every named street per local council
    const inGozo = network => network === 1 ? ', Gozo' : '';
    const addresses = addressData.filter(e => e.tags.place && e.tags.name).flatMap(e => {
        const spot = closestSpot(toX(e.lon), toY(e.lat), roads);
        if (spot.distance > 5000) return [];
        const name = (e.tags['name:en'] || e.tags.name) + inGozo(spot.network);
        return [{ name, area: '', other: [e.tags.name, ...otherNames(e.tags)].join(' '), spot, numbers: [] }];
    });
    const councils = councilData.map(c => ({
        name: c.tags['name:en'] || c.tags.name,
        localName: c.tags.name,
        rings: joinRings(c.members.filter(m => m.role === 'outer' && m.geometry).map(m => project(m.geometry)))
    }));
    assert(councils.length >= 60 && councils.every(c => c.rings.length > 0), 'Council boundaries are incomplete');

    const streets = new Map();
    for (const road of roads) {
        if (!road.name || road.network < 0) continue;
        const middle = road.points[Math.floor(road.points.length / 2)];
        const council = councils.find(c => c.rings.some(ring => isInRing(middle, ring)));
        const key = `${road.name}|${councils.indexOf(council)}`; // Two councils are called Ir-Rabat
        if (!streets.has(key)) streets.set(key, { name: road.name, council, roads: [] });
        streets.get(key).roads.push(road);
    }
    const streetsByName = new Map();
    for (const street of streets.values()) {
        const points = street.roads.flatMap(r => r.points);
        const average = axis => points.reduce((sum, p) => sum + p[axis], 0) / points.length;
        street.spot = closestSpot(average(0), average(1), street.roads);
        street.area = (street.council?.name || '') + inGozo(street.spot.network);
        const names = [street.council?.localName, ...street.roads.flatMap(r => r.otherNames)];
        street.other = [...new Set(names.filter(Boolean))].join(' ');
        street.numbers = [];
        const key = street.name.toLowerCase();
        streetsByName.set(key, [...(streetsByName.get(key) || []), street]);
        addresses.push(street);
    }

    // House numbers belong to the closest street with the name in the address
    let numberCount = 0;
    for (const { tags, ...e } of addressData) {
        if (!tags['addr:housenumber']) continue;
        const { lat, lon } = e.center || (e.bounds
            ? { lat: (e.bounds.minlat + e.bounds.maxlat) / 2, lon: (e.bounds.minlon + e.bounds.maxlon) / 2 } : e);
        const closest = (streetsByName.get(tags['addr:street'].toLowerCase()) || [])
            .map(street => ({ street, spot: closestSpot(toX(lon), toY(lat), street.roads) }))
            .sort((a, b) => a.spot.distance - b.spot.distance)[0];
        if (!closest || closest.spot.distance > 1500) continue;
        closest.street.numbers.push([tags['addr:housenumber'], closest.spot]);
        numberCount++;
    }
    assert(addresses.length > 5000 && numberCount > 2000, 'The addresses look incomplete');

    assert(roads.length > 15000 && buildings.length > 30000 && land.length > 3, 'The download looks incomplete');

    // Shift everything so the map starts at 0,0
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of land.flat()) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    minX -= MARGIN; minY -= MARGIN; maxX += MARGIN; maxY += MARGIN;

    // First point is absolute, the rest are steps from the previous one, which keeps the file small
    const encode = points => points.flatMap(([x, y], i) => i === 0
        ? [x - minX, y - minY]
        : [x - points[i - 1][0], y - points[i - 1][1]]);
    const encodeSpot = ({ x, y, angle, network }) => [x - minX, y - minY, angle, network];
    const lines = list => `[\n${list.map(item => JSON.stringify(item)).join(',\n')}\n]`;

    const output = path.join(__dirname, '..', 'malta-map.js');
    fs.writeFileSync(output, `// Generated by tools/build-map.js, do not edit.
// Map data © OpenStreetMap contributors, available under the Open Database License:
// https://www.openstreetmap.org/copyright
// Units are 0.1 m. Shapes are [x, y, dx, dy, dx, dy, ...]; roads have their width first.
// Addresses are [name, area, other names, x, y, angle, network, [[house number, x, y, angle, network], ...]].
const MALTA = {
width: ${maxX - minX},
height: ${maxY - minY},
starts: ${lines(starts.map(({ name, x, y, angle, network }) =>
        ({ name, x: x - minX, y: y - minY, angle, network })))},
addresses: ${lines(addresses.map(({ name, area, other, spot, numbers }) =>
        [name, area, other, ...encodeSpot(spot), numbers.map(([number, at]) => [number, ...encodeSpot(at)])]))},
junctions: ${lines(junctions.map(group => group.flatMap(([x, y, w]) => [x - minX, y - minY, w])))},
land: ${lines(land.map(encode))},
roads: ${lines(roads.map(road => [road.width, ...encode(road.points)]))},
buildings: ${lines(buildings.map(encode))}
};
`);
    console.log(`${roads.length} roads, ${buildings.length} buildings, ${land.length} islands, ` +
        `junctions ${junctions.map(j => j.length)}, ${(fs.statSync(output).size / 1e6).toFixed(1)} MB`);
    console.log(`${addresses.length} addresses, ${numberCount} house numbers`);
    starts.forEach(s => console.log(`${s.name}: ${Math.round(s.distance / 10)} m from the requested spot`));
}

main().catch(error => {
    console.error(error.message);
    process.exit(1);
});
