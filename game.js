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
    
    const maxWidth = Math.min(800, window.innerWidth - 40);
    const maxHeight = Math.min(600, window.innerHeight - 200);
    canvas.width = maxWidth;
    canvas.height = maxHeight;
    
    // Set car position in world coordinates (center of world)
    if (game && game.car) {
        game.car.x = WORLD_WIDTH / 2;
        game.car.y = WORLD_HEIGHT / 2;
        
        // Ensure car doesn't spawn in a house - push it out if needed
        if (game.town && game.town.houses) {
            game.town.houses.forEach(house => {
                handleCarHouseCollision(game.car, house);
            });
        }
        
        // Center camera on car
        game.camera.x = game.car.x - canvas.width / 2;
        game.camera.y = game.car.y - canvas.height / 2;
    }
}

// World dimensions (larger than canvas)
const WORLD_WIDTH = 3000;
const WORLD_HEIGHT = 3000;

// Camera/viewport settings
const CAMERA_EDGE_THRESHOLD = 100; // Distance from edge to trigger scrolling

// Game state
const game = {
    car: {
        x: 0, // World coordinates - will be set after canvas resize
        y: 0, // World coordinates - will be set after canvas resize
        width: 40,
        height: 60,
        angle: 0, // in radians
        speed: 0,
        maxSpeed: 5,
        maxReverseSpeed: 2.5, // Slower max speed in reverse
        acceleration: 0.2,
        reverseAcceleration: 0.1, // Slower acceleration in reverse
        deceleration: 0.03,
        rotationSpeed: 0.05,
        vx: 0, // Velocity X component (for drifting)
        vy: 0, // Velocity Y component (for drifting)
        traction: 0.15 // How quickly velocity aligns with car angle (lower = more drift)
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
    town: {
        streets: [], // Array of street segments {x1, y1, x2, y2, width, isVertical}
        houses: [],   // Array of houses {x, y, width, height, color}
        intersections: [] // Array of intersection points {x, y}
    },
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

// Generate town layout with streets and houses
function generateTown() {
    game.town.streets = [];
    game.town.houses = [];
    game.town.intersections = []; // Track intersection points
    
    const streetWidth = 120; // Scaled up from 80
    const blockSize = 450; // Size of each city block (scaled up from 300)
    const houseSize = 90; // Scaled up from 60
    const houseSpacing = 30; // Scaled up from 20
    
    // Track street positions for intersection detection
    const verticalStreets = [];
    const horizontalStreets = [];
    
    // Create grid of streets
    // Vertical streets
    for (let x = 200; x < WORLD_WIDTH - 200; x += blockSize) {
        verticalStreets.push(x);
        game.town.streets.push({
            x1: x,
            y1: 0,
            x2: x,
            y2: WORLD_HEIGHT,
            width: streetWidth,
            isVertical: true
        });
    }
    
    // Horizontal streets
    for (let y = 200; y < WORLD_HEIGHT - 200; y += blockSize) {
        horizontalStreets.push(y);
        game.town.streets.push({
            x1: 0,
            y1: y,
            x2: WORLD_WIDTH,
            y2: y,
            width: streetWidth,
            isVertical: false
        });
    }
    
    // Mark all intersections
    verticalStreets.forEach(vx => {
        horizontalStreets.forEach(hy => {
            game.town.intersections.push({ x: vx, y: hy });
        });
    });
    
    // Place houses in blocks (between streets)
    // Blocks are between street positions
    for (let i = 0; i < verticalStreets.length - 1; i++) {
        for (let j = 0; j < horizontalStreets.length - 1; j++) {
            const blockLeft = verticalStreets[i] + streetWidth / 2;
            const blockRight = verticalStreets[i + 1] - streetWidth / 2;
            const blockTop = horizontalStreets[j] + streetWidth / 2;
            const blockBottom = horizontalStreets[j + 1] - streetWidth / 2;
            
            const blockWidth = blockRight - blockLeft;
            const blockHeight = blockBottom - blockTop;
            
            // Only place houses if block is large enough
            if (blockWidth > houseSize && blockHeight > houseSize) {
                // Place 2-4 houses per block
                const houseCount = 2 + Math.floor(Math.random() * 3);
                
                for (let k = 0; k < houseCount; k++) {
                    // Random position within block
                    const houseX = blockLeft + houseSpacing + Math.random() * (blockWidth - houseSize - houseSpacing * 2);
                    const houseY = blockTop + houseSpacing + Math.random() * (blockHeight - houseSize - houseSpacing * 2);
                    
                    // Random house colors
                    const colors = ['#8B4513', '#654321', '#A0522D', '#CD853F', '#D2691E'];
                    const color = colors[Math.floor(Math.random() * colors.length)];
                    
                    game.town.houses.push({
                        x: houseX,
                        y: houseY,
                        width: houseSize + Math.random() * 30, // Scaled up variation
                        height: houseSize + Math.random() * 30, // Scaled up variation
                        color: color
                    });
                }
            }
        }
    }
}

// Check if a barrel position overlaps with any house
function barrelOverlapsHouse(barrelX, barrelY, barrelRadius) {
    for (const house of game.town.houses) {
        // House bounding box
        const houseLeft = house.x;
        const houseRight = house.x + house.width;
        const houseTop = house.y;
        const houseBottom = house.y + house.height;
        
        // Find the closest point on the house rectangle to the barrel center
        const closestX = Math.max(houseLeft, Math.min(barrelX, houseRight));
        const closestY = Math.max(houseTop, Math.min(barrelY, houseBottom));
        
        // Calculate distance from barrel center to closest point
        const dx = barrelX - closestX;
        const dy = barrelY - closestY;
        const distance = Math.sqrt(dx * dx + dy * dy);
        
        // Check if barrel overlaps with house (with a small margin for safety)
        if (distance < barrelRadius + 5) {
            return true;
        }
    }
    return false;
}

// Check if a position is outside all streets (not in the road)
function isOutsideRoad(x, y, streetWidth) {
    for (const street of game.town.streets) {
        if (street.isVertical) {
            // Vertical street
            const streetX = street.x1;
            const streetLeft = streetX - streetWidth / 2;
            const streetRight = streetX + streetWidth / 2;
            const streetTop = Math.min(street.y1, street.y2);
            const streetBottom = Math.max(street.y1, street.y2);
            
            // Check if point is within street boundaries
            if (x >= streetLeft && x <= streetRight && y >= streetTop && y <= streetBottom) {
                return false; // Inside a street
            }
        } else {
            // Horizontal street
            const streetY = street.y1;
            const streetTop = streetY - streetWidth / 2;
            const streetBottom = streetY + streetWidth / 2;
            const streetLeft = Math.min(street.x1, street.x2);
            const streetRight = Math.max(street.x1, street.x2);
            
            // Check if point is within street boundaries
            if (x >= streetLeft && x <= streetRight && y >= streetTop && y <= streetBottom) {
                return false; // Inside a street
            }
        }
    }
    return true; // Outside all streets
}

// Check if a position is near a street (outside the road but close to it)
function isNearStreet(x, y, streetWidth) {
    const maxDistanceFromStreet = 80; // Maximum distance from street edge to be considered "near"
    
    for (const street of game.town.streets) {
        if (street.isVertical) {
            // Vertical street
            const streetX = street.x1;
            const streetLeft = streetX - streetWidth / 2;
            const streetRight = streetX + streetWidth / 2;
            const streetTop = Math.min(street.y1, street.y2);
            const streetBottom = Math.max(street.y1, street.y2);
            
            // Check if point is near this street (horizontally aligned and close)
            if (y >= streetTop - maxDistanceFromStreet && y <= streetBottom + maxDistanceFromStreet) {
                // Check if outside the street but close to it
                const distFromLeft = streetLeft - x; // Positive if barrel is to the left of street
                const distFromRight = x - streetRight; // Positive if barrel is to the right of street
                
                if ((distFromLeft > 0 && distFromLeft <= maxDistanceFromStreet) ||
                    (distFromRight > 0 && distFromRight <= maxDistanceFromStreet)) {
                    return true;
                }
            }
        } else {
            // Horizontal street
            const streetY = street.y1;
            const streetTop = streetY - streetWidth / 2;
            const streetBottom = streetY + streetWidth / 2;
            const streetLeft = Math.min(street.x1, street.x2);
            const streetRight = Math.max(street.x1, street.x2);
            
            // Check if point is near this street (vertically aligned and close)
            if (x >= streetLeft - maxDistanceFromStreet && x <= streetRight + maxDistanceFromStreet) {
                // Check if outside the street but close to it
                const distFromTop = streetTop - y; // Positive if barrel is above street
                const distFromBottom = y - streetBottom; // Positive if barrel is below street
                
                if ((distFromTop > 0 && distFromTop <= maxDistanceFromStreet) ||
                    (distFromBottom > 0 && distFromBottom <= maxDistanceFromStreet)) {
                    return true;
                }
            }
        }
    }
    return false;
}

// Initialize checkpoints - place them on streets/intersections
function initCheckpoints() {
    if (!canvas) return;
    
    game.checkpoints = [];
    game.currentCheckpointIndex = 0;
    
    const checkpointRadius = 50;
    const streetWidth = game.town.streets.length > 0 ? game.town.streets[0].width : 120;
    
    // Use intersections as checkpoint locations (they're on streets)
    const availableIntersections = [...game.town.intersections];
    
    // Shuffle and pick random intersections for checkpoints
    for (let i = availableIntersections.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [availableIntersections[i], availableIntersections[j]] = [availableIntersections[j], availableIntersections[i]];
    }
    
    // Select checkpoints, ensuring they're not too close to car start position
    const carStartX = WORLD_WIDTH / 2;
    const carStartY = WORLD_HEIGHT / 2;
    const minDistanceFromStart = 200;
    
    let checkpointsAdded = 0;
    for (const intersection of availableIntersections) {
        if (checkpointsAdded >= game.totalCheckpoints) break;
        
        // Check distance from car start
        const dx = intersection.x - carStartX;
        const dy = intersection.y - carStartY;
        const distance = Math.sqrt(dx * dx + dy * dy);
        
        if (distance >= minDistanceFromStart) {
            // Check that checkpoint doesn't overlap with houses
            let tooCloseToHouse = false;
            for (const house of game.town.houses) {
                const houseCenterX = house.x + house.width / 2;
                const houseCenterY = house.y + house.height / 2;
                const houseDx = intersection.x - houseCenterX;
                const houseDy = intersection.y - houseCenterY;
                const houseDistance = Math.sqrt(houseDx * houseDx + houseDy * houseDy);
                
                if (houseDistance < checkpointRadius + Math.max(house.width, house.height) / 2 + 20) {
                    tooCloseToHouse = true;
                    break;
                }
            }
            
            if (!tooCloseToHouse) {
                game.checkpoints.push({
                    x: intersection.x,
                    y: intersection.y,
                    radius: checkpointRadius,
                    passed: false
                });
                checkpointsAdded++;
            }
        }
    }
    
    // If we didn't get enough checkpoints, add some on street segments
    while (checkpointsAdded < game.totalCheckpoints) {
        const randomStreet = game.town.streets[Math.floor(Math.random() * game.town.streets.length)];
        
        let x, y;
        if (randomStreet.isVertical) {
            x = randomStreet.x1;
            const startY = Math.min(randomStreet.y1, randomStreet.y2);
            const endY = Math.max(randomStreet.y1, randomStreet.y2);
            y = startY + Math.random() * (endY - startY);
        } else {
            y = randomStreet.y1;
            const startX = Math.min(randomStreet.x1, randomStreet.x2);
            const endX = Math.max(randomStreet.x1, randomStreet.x2);
            x = startX + Math.random() * (endX - startX);
        }
        
        // Check distance from car start
        const dx = x - carStartX;
        const dy = y - carStartY;
        const distance = Math.sqrt(dx * dx + dy * dy);
        
        if (distance >= minDistanceFromStart) {
            // Check that checkpoint doesn't overlap with houses
            let tooCloseToHouse = false;
            for (const house of game.town.houses) {
                const houseCenterX = house.x + house.width / 2;
                const houseCenterY = house.y + house.height / 2;
                const houseDx = x - houseCenterX;
                const houseDy = y - houseCenterY;
                const houseDistance = Math.sqrt(houseDx * houseDx + houseDy * houseDy);
                
                if (houseDistance < checkpointRadius + Math.max(house.width, house.height) / 2 + 20) {
                    tooCloseToHouse = true;
                    break;
                }
            }
            
            if (!tooCloseToHouse) {
                game.checkpoints.push({
                    x: x,
                    y: y,
                    radius: checkpointRadius,
                    passed: false
                });
                checkpointsAdded++;
            }
        }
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
    const topEdge = margin;
    const bottomEdge = canvas.height - margin;
    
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
        ctx.fillRect(10, 10, 150, 50);
        
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 24px Arial';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText('Time:', 15, 15);
        ctx.fillText(timeString, 15, 35);
    }
    
    // Draw checkpoint progress
    if (!game.gameOver && !game.gameWon) {
        const passedCount = game.checkpoints.filter(cp => cp.passed).length;
        const totalCount = game.totalCheckpoints;
        const progressText = `Checkpoints: ${passedCount} / ${totalCount}`;
        
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.fillRect(10, 70, 200, 40);
        
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 20px Arial';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(progressText, 15, 75);
        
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

// Initialize barrels
function initBarrels() {
    if (!canvas) return;
    
    game.barrels = [];
    const barrelCount = 60; // More barrels since they're smaller and clustered
    const barrelRadius = 13; // Half of previous size (27 -> 13)
    const streetWidth = game.town.streets.length > 0 ? game.town.streets[0].width : 120;
    
    // Place barrels in clusters near streets
    const clustersPerStreet = 3; // Number of clusters per street segment
    const barrelsPerCluster = 3; // Number of barrels per cluster
    
    // Create clusters along streets
    for (const street of game.town.streets) {
        // Skip intersections to avoid clutter
        const isIntersection = game.town.intersections.some(i => 
            (street.isVertical && Math.abs(i.x - street.x1) < 1) ||
            (!street.isVertical && Math.abs(i.y - street.y1) < 1)
        );
        
        if (isIntersection) continue;
        
        // Determine street length and segment it
        let streetLength, startPos, endPos;
        if (street.isVertical) {
            startPos = Math.min(street.y1, street.y2);
            endPos = Math.max(street.y1, street.y2);
            streetLength = endPos - startPos;
        } else {
            startPos = Math.min(street.x1, street.x2);
            endPos = Math.max(street.x1, street.x2);
            streetLength = endPos - startPos;
        }
        
        // Create clusters along this street
        for (let cluster = 0; cluster < clustersPerStreet; cluster++) {
            // Random position along the street
            const t = 0.2 + Math.random() * 0.6; // Avoid very start/end (20-80% along)
            const clusterPos = startPos + t * streetLength;
            
            // Place barrels in a cluster around this position (closer together)
            const clusterCenterX = street.isVertical ? street.x1 : clusterPos;
            const clusterCenterY = street.isVertical ? clusterPos : street.y1;
            const side = Math.random() < 0.5 ? -1 : 1; // Pick one side for the whole cluster
            
            for (let barrel = 0; barrel < barrelsPerCluster; barrel++) {
                let x, y;
                let attempts = 0;
                let validPosition = false;
                
                do {
                    if (street.isVertical) {
                        // Vertical street - place outside left or right edge
                        const offsetFromEdge = 20 + Math.random() * 40; // 20-60 pixels outside the road
                        x = clusterCenterX + (side * (streetWidth / 2 + offsetFromEdge));
                        // Tighter cluster spread - barrels closer together
                        y = clusterCenterY + (Math.random() - 0.5) * 20; // Reduced from 40 to 20
                    } else {
                        // Horizontal street - place outside top or bottom edge
                        const offsetFromEdge = 20 + Math.random() * 40; // 20-60 pixels outside the road
                        x = clusterCenterX + (Math.random() - 0.5) * 20; // Reduced from 40 to 20
                        y = clusterCenterY + (side * (streetWidth / 2 + offsetFromEdge));
                    }
                    
                    attempts++;
                    
                    // Check if position is valid (outside road, not in house, near street)
                    const tooCloseToCar = Math.abs(x - game.car.x) < 150 || Math.abs(y - game.car.y) < 150;
                    const inHouse = barrelOverlapsHouse(x, y, barrelRadius);
                    const outsideRoad = isOutsideRoad(x, y, streetWidth);
                    const nearStreet = isNearStreet(x, y, streetWidth);
                    
                    validPosition = !tooCloseToCar && !inHouse && outsideRoad && nearStreet;
                } while (attempts < 50 && !validPosition);
                
                // Only add barrel if we found a valid position
                if (validPosition) {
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
        }
    }
    
    // Add some additional random barrels near streets if we didn't get enough
    while (game.barrels.length < barrelCount) {
        let x, y;
        let attempts = 0;
        let validPosition = false;
        
        do {
            // Pick a random street
            const randomStreet = game.town.streets[Math.floor(Math.random() * game.town.streets.length)];
            
            if (randomStreet.isVertical) {
                const streetX = randomStreet.x1;
                const streetTop = Math.min(randomStreet.y1, randomStreet.y2);
                const streetBottom = Math.max(randomStreet.y1, randomStreet.y2);
                const side = Math.random() < 0.5 ? -1 : 1;
                const offsetFromEdge = 20 + Math.random() * 40; // Outside the road
                x = streetX + (side * (streetWidth / 2 + offsetFromEdge));
                y = streetTop + Math.random() * (streetBottom - streetTop);
            } else {
                const streetY = randomStreet.y1;
                const streetLeft = Math.min(randomStreet.x1, randomStreet.x2);
                const streetRight = Math.max(randomStreet.x1, randomStreet.x2);
                const side = Math.random() < 0.5 ? -1 : 1;
                const offsetFromEdge = 20 + Math.random() * 40; // Outside the road
                x = streetLeft + Math.random() * (streetRight - streetLeft);
                y = streetY + (side * (streetWidth / 2 + offsetFromEdge));
            }
            
            attempts++;
            
            const tooCloseToCar = Math.abs(x - game.car.x) < 150 || Math.abs(y - game.car.y) < 150;
            const inHouse = barrelOverlapsHouse(x, y, barrelRadius);
            const outsideRoad = isOutsideRoad(x, y, streetWidth);
            const nearStreet = isNearStreet(x, y, streetWidth);
            
            validPosition = !tooCloseToCar && !inHouse && outsideRoad && nearStreet;
        } while (attempts < 100 && !validPosition);
        
        if (validPosition) {
            game.barrels.push({
                x: x,
                y: y,
                radius: barrelRadius,
                exploded: false,
                vx: 0,
                vy: 0,
                mass: 1.0,
                friction: 0.95
            });
        } else {
            break; // Can't find more valid positions
        }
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

// Check collision between car and house (axis-aligned bounding box)
function checkCarHouseCollision(car, house) {
    // Use a circular approximation for the car for simpler collision
    const carRadius = Math.max(car.width, car.height) / 2;
    const carCenterX = car.x;
    const carCenterY = car.y;
    
    // House bounding box
    const houseLeft = house.x;
    const houseRight = house.x + house.width;
    const houseTop = house.y;
    const houseBottom = house.y + house.height;
    
    // Find the closest point on the house rectangle to the car center
    const closestX = Math.max(houseLeft, Math.min(carCenterX, houseRight));
    const closestY = Math.max(houseTop, Math.min(carCenterY, houseBottom));
    
    // Calculate distance from car center to closest point
    const dx = carCenterX - closestX;
    const dy = carCenterY - closestY;
    const distance = Math.sqrt(dx * dx + dy * dy);
    
    return distance < carRadius;
}

// Handle car-house collision
function handleCarHouseCollision(car, house) {
    if (!checkCarHouseCollision(car, house)) return;
    
    // Calculate collision normal
    const carCenterX = car.x;
    const carCenterY = car.y;
    const houseLeft = house.x;
    const houseRight = house.x + house.width;
    const houseTop = house.y;
    const houseBottom = house.y + house.height;
    
    // Find closest point on house
    const closestX = Math.max(houseLeft, Math.min(carCenterX, houseRight));
    const closestY = Math.max(houseTop, Math.min(carCenterY, houseBottom));
    
    const dx = carCenterX - closestX;
    const dy = carCenterY - closestY;
    const distance = Math.sqrt(dx * dx + dy * dy);
    
    if (distance === 0) return; // Avoid division by zero
    
    const carRadius = Math.max(car.width, car.height) / 2;
    const overlap = carRadius - distance;
    
    if (overlap > 0) {
        // Normalize collision vector
        const nx = dx / distance;
        const ny = dy / distance;
        
        // Push car out of house
        car.x += nx * overlap;
        car.y += ny * overlap;
        
        // Slow down car significantly when hitting a house
        car.speed *= 0.3;
    }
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

// Draw background (town with streets and houses)
function drawBackground() {
    if (!ctx || !canvas) return;
    
    // Draw grass background
    ctx.fillStyle = '#2d5016';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    // Draw visible houses first (so streets appear on top)
    game.town.houses.forEach(house => {
        if (!isVisible(house.x, house.y, Math.max(house.width, house.height))) return;
        
        const screen = worldToScreen(house.x, house.y);
        
        // House base
        ctx.fillStyle = house.color;
        ctx.fillRect(screen.x, screen.y, house.width, house.height);
        
        // House roof (triangle)
        ctx.fillStyle = '#8B0000';
        ctx.beginPath();
        ctx.moveTo(screen.x, screen.y);
        ctx.lineTo(screen.x + house.width / 2, screen.y - house.height * 0.3);
        ctx.lineTo(screen.x + house.width, screen.y);
        ctx.closePath();
        ctx.fill();
        
        // House door
        ctx.fillStyle = '#654321';
        const doorWidth = house.width * 0.2;
        const doorHeight = house.height * 0.4;
        ctx.fillRect(
            screen.x + house.width / 2 - doorWidth / 2,
            screen.y + house.height - doorHeight,
            doorWidth,
            doorHeight
        );
        
        // House windows
        ctx.fillStyle = '#87CEEB';
        const windowSize = house.width * 0.15;
        ctx.fillRect(screen.x + house.width * 0.2, screen.y + house.height * 0.2, windowSize, windowSize);
        ctx.fillRect(screen.x + house.width * 0.7, screen.y + house.height * 0.2, windowSize, windowSize);
        
        // Window frames
        ctx.strokeStyle = '#654321';
        ctx.lineWidth = 2;
        ctx.strokeRect(screen.x + house.width * 0.2, screen.y + house.height * 0.2, windowSize, windowSize);
        ctx.strokeRect(screen.x + house.width * 0.7, screen.y + house.height * 0.2, windowSize, windowSize);
        
        // House outline
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 2;
        ctx.strokeRect(screen.x, screen.y, house.width, house.height);
    });
    
    // Draw streets first
    game.town.streets.forEach(street => {
        // Check if street is visible (account for street width)
        const halfWidth = street.width / 2;
        let minX, maxX, minY, maxY;
        
        if (street.isVertical) {
            // Vertical street - expand horizontally by half width
            minX = Math.min(street.x1, street.x2) - halfWidth;
            maxX = Math.max(street.x1, street.x2) + halfWidth;
            minY = Math.min(street.y1, street.y2);
            maxY = Math.max(street.y1, street.y2);
        } else {
            // Horizontal street - expand vertically by half width
            minX = Math.min(street.x1, street.x2);
            maxX = Math.max(street.x1, street.x2);
            minY = Math.min(street.y1, street.y2) - halfWidth;
            maxY = Math.max(street.y1, street.y2) + halfWidth;
        }
        
        if (maxX < game.camera.x || minX > game.camera.x + canvas.width ||
            maxY < game.camera.y || minY > game.camera.y + canvas.height) {
            return; // Street not visible
        }
        
        const screen1 = worldToScreen(street.x1, street.y1);
        const screen2 = worldToScreen(street.x2, street.y2);
        
        // Draw street (asphalt)
        ctx.fillStyle = '#333333';
        if (street.isVertical) {
            // Vertical street
            ctx.fillRect(
                screen1.x - street.width / 2,
                Math.min(screen1.y, screen2.y),
                street.width,
                Math.abs(screen2.y - screen1.y)
            );
        } else {
            // Horizontal street
            ctx.fillRect(
                Math.min(screen1.x, screen2.x),
                screen1.y - street.width / 2,
                Math.abs(screen2.x - screen1.x),
                street.width
            );
        }
        
        // Draw road markings (center line) - skip intersections
        ctx.strokeStyle = '#ffff00';
        ctx.lineWidth = 3;
        ctx.setLineDash([20, 20]);
        
        if (street.isVertical) {
            // Draw center line in segments, skipping intersections
            const intersectionsOnStreet = game.town.intersections
                .filter(i => Math.abs(i.x - street.x1) < 1)
                .map(i => worldToScreen(i.x, i.y).y)
                .sort((a, b) => a - b);
            
            let startY = Math.min(screen1.y, screen2.y);
            for (let i = 0; i <= intersectionsOnStreet.length; i++) {
                const endY = i < intersectionsOnStreet.length 
                    ? intersectionsOnStreet[i] - street.width / 2
                    : Math.max(screen1.y, screen2.y);
                
                if (endY > startY + 10) {
                    ctx.beginPath();
                    ctx.moveTo(screen1.x, startY);
                    ctx.lineTo(screen1.x, endY);
                    ctx.stroke();
                }
                
                if (i < intersectionsOnStreet.length) {
                    startY = intersectionsOnStreet[i] + street.width / 2;
                }
            }
        } else {
            // Draw center line in segments, skipping intersections
            const intersectionsOnStreet = game.town.intersections
                .filter(i => Math.abs(i.y - street.y1) < 1)
                .map(i => worldToScreen(i.x, i.y).x)
                .sort((a, b) => a - b);
            
            let startX = Math.min(screen1.x, screen2.x);
            for (let i = 0; i <= intersectionsOnStreet.length; i++) {
                const endX = i < intersectionsOnStreet.length 
                    ? intersectionsOnStreet[i] - street.width / 2
                    : Math.max(screen1.x, screen2.x);
                
                if (endX > startX + 10) {
                    ctx.beginPath();
                    ctx.moveTo(startX, screen1.y);
                    ctx.lineTo(endX, screen1.y);
                    ctx.stroke();
                }
                
                if (i < intersectionsOnStreet.length) {
                    startX = intersectionsOnStreet[i] + street.width / 2;
                }
            }
        }
        
        ctx.setLineDash([]);
        
        // Draw road edges
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        if (street.isVertical) {
            // Vertical street edges
            ctx.beginPath();
            ctx.moveTo(screen1.x - street.width / 2, Math.min(screen1.y, screen2.y));
            ctx.lineTo(screen1.x - street.width / 2, Math.max(screen1.y, screen2.y));
            ctx.moveTo(screen1.x + street.width / 2, Math.min(screen1.y, screen2.y));
            ctx.lineTo(screen1.x + street.width / 2, Math.max(screen1.y, screen2.y));
            ctx.stroke();
        } else {
            // Horizontal street edges
            ctx.beginPath();
            ctx.moveTo(Math.min(screen1.x, screen2.x), screen1.y - street.width / 2);
            ctx.lineTo(Math.max(screen1.x, screen2.x), screen1.y - street.width / 2);
            ctx.moveTo(Math.min(screen1.x, screen2.x), screen1.y + street.width / 2);
            ctx.lineTo(Math.max(screen1.x, screen2.x), screen1.y + street.width / 2);
            ctx.stroke();
        }
    });
    
    // Draw intersections on top to clean up the crossing
    game.town.intersections.forEach(intersection => {
        if (!isVisible(intersection.x, intersection.y, 50)) return;
        
        const screen = worldToScreen(intersection.x, intersection.y);
        // Get street width from first street (all streets have same width)
        const streetWidth = game.town.streets.length > 0 ? game.town.streets[0].width : 120;
        
        // Draw intersection as a clean square (covers the crossing)
        ctx.fillStyle = '#333333';
        ctx.fillRect(
            screen.x - streetWidth / 2,
            screen.y - streetWidth / 2,
            streetWidth,
            streetWidth
        );
        
        // Draw intersection border
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.strokeRect(
            screen.x - streetWidth / 2,
            screen.y - streetWidth / 2,
            streetWidth,
            streetWidth
        );
    });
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
    
    const car = game.car;
    const carScreenX = car.x - game.camera.x;
    const carScreenY = car.y - game.camera.y;
    
    // Calculate desired camera position (centered on car)
    let desiredCameraX = car.x - canvas.width / 2;
    let desiredCameraY = car.y - canvas.height / 2;
    
    // Check if car is near edges and adjust camera accordingly
    const edgeThreshold = CAMERA_EDGE_THRESHOLD;
    const scrollSpeed = 3; // How fast camera scrolls
    
    // Horizontal scrolling
    if (carScreenX < edgeThreshold) {
        // Car near left edge, scroll left
        desiredCameraX = car.x - edgeThreshold;
    } else if (carScreenX > canvas.width - edgeThreshold) {
        // Car near right edge, scroll right
        desiredCameraX = car.x - (canvas.width - edgeThreshold);
    }
    
    // Vertical scrolling
    if (carScreenY < edgeThreshold) {
        // Car near top edge, scroll up
        desiredCameraY = car.y - edgeThreshold;
    } else if (carScreenY > canvas.height - edgeThreshold) {
        // Car near bottom edge, scroll down
        desiredCameraY = car.y - (canvas.height - edgeThreshold);
    }
    
    // Smoothly move camera towards desired position
    game.camera.x += (desiredCameraX - game.camera.x) * 0.1;
    game.camera.y += (desiredCameraY - game.camera.y) * 0.1;
    
    // Clamp camera to world bounds
    game.camera.x = Math.max(0, Math.min(WORLD_WIDTH - canvas.width, game.camera.x));
    game.camera.y = Math.max(0, Math.min(WORLD_HEIGHT - canvas.height, game.camera.y));
}

// Update game state
function update() {
    const car = game.car;
    
    // Update explosions even when game is over
    game.explosions = game.explosions.filter(explosion => updateExplosion(explosion));
    
    if (!game.gameStarted || game.gameOver || game.gameWon) return;
    
    // Handle rotation (only when moving)
    if (Math.abs(car.speed) > 0.01) {
        // Increase rotation speed when handbrake is active for better drifting
        // But not too much to prevent over-spinning
        const baseRotationSpeed = car.rotationSpeed;
        let rotationSpeed = baseRotationSpeed;
        
        const isTurning = game.keys.a || game.keys.d;
        const isDrifting = game.keys.space && isTurning && car.speed > 0.5;
        
        if (game.keys.space) {
            if (isDrifting) {
                // Moderate rotation increase during drift - allows car to rotate
                // while velocity maintains direction (creating slip angle)
                const speedFactor = Math.min(car.speed / car.maxSpeed, 1.0);
                rotationSpeed = baseRotationSpeed * (1.8 + 0.7 * speedFactor); // 1.8x to 2.5x
            } else {
                // Just handbrake, not drifting - slight rotation increase
                rotationSpeed = baseRotationSpeed * 1.3;
            }
        }
        
        if (game.keys.a) {
            car.angle -= rotationSpeed;
        }
        if (game.keys.d) {
            car.angle += rotationSpeed;
        }
    }
    
    // Calculate forward direction based on car angle
    const forwardVx = Math.sin(car.angle);
    const forwardVy = -Math.cos(car.angle);
    
    // Get current velocity magnitude
    const currentSpeed = Math.sqrt(car.vx * car.vx + car.vy * car.vy);
    
    // Determine desired direction based on input
    let desiredVx, desiredVy;
    if (game.keys.w) {
        // Moving forward
        desiredVx = forwardVx;
        desiredVy = forwardVy;
    } else if (game.keys.s) {
        // Moving backward
        desiredVx = -forwardVx;
        desiredVy = -forwardVy;
    } else {
        // No input - determine from current velocity direction
        if (currentSpeed > 0.01) {
            desiredVx = car.vx / currentSpeed;
            desiredVy = car.vy / currentSpeed;
            // Check if we're moving more backward than forward relative to car
            const dotProduct = desiredVx * forwardVx + desiredVy * forwardVy;
            if (dotProduct < 0) {
                // Moving backward, so desired direction is backward
                desiredVx = -forwardVx;
                desiredVy = -forwardVy;
            } else {
                // Moving forward
                desiredVx = forwardVx;
                desiredVy = forwardVy;
            }
        } else {
            desiredVx = forwardVx;
            desiredVy = forwardVy;
        }
    }
    
    // Apply acceleration force directly to velocity when keys are pressed
    if (game.keys.w) {
        // Accelerate forward
        car.vx += forwardVx * car.acceleration;
        car.vy += forwardVy * car.acceleration;
    } else if (game.keys.s) {
        // Accelerate backward (with reduced acceleration)
        car.vx -= forwardVx * car.reverseAcceleration;
        car.vy -= forwardVy * car.reverseAcceleration;
    }
    
    // Update car.speed for tracking (based on actual velocity)
    car.speed = Math.sqrt(car.vx * car.vx + car.vy * car.vy);
    
    // REAL DRIFT PHYSICS: Drifting is about oversteer and slip angle
    // The car rotates while velocity maintains direction, creating sideways slide
    const updatedSpeed = Math.sqrt(car.vx * car.vx + car.vy * car.vy);
    const isTurning = game.keys.a || game.keys.d;
    const isDrifting = game.keys.space && isTurning && updatedSpeed > 0.5;
    
    if (updatedSpeed > 0.01) {
        const currentVx = car.vx / updatedSpeed;
        const currentVy = car.vy / updatedSpeed;
        
        // Determine traction - this controls how quickly velocity aligns with car direction
        let currentTraction = car.traction;
        
        if (game.keys.space) {
            if (isDrifting) {
                // When drifting: very low traction allows velocity to maintain direction
                // while car rotates, creating the slip angle (sideways slide)
                // Speed-dependent: faster = less traction = more dramatic drift
                const speedFactor = Math.min(updatedSpeed / car.maxSpeed, 1.0);
                currentTraction = 0.02 * (1 - speedFactor * 0.5); // 0.01 to 0.02 based on speed
            } else {
                // Handbrake but not turning - still low traction
                currentTraction = 0.08;
                // Apply some deceleration
                car.vx *= 0.995;
                car.vy *= 0.995;
            }
        }
        
        // Gradually align velocity with desired direction (traction effect)
        // Low traction = velocity maintains direction while car rotates = drift
        const newVx = (currentVx * (1 - currentTraction) + desiredVx * currentTraction);
        const newVy = (currentVy * (1 - currentTraction) + desiredVy * currentTraction);
        
        // Normalize and scale by current speed
        const newSpeed = Math.sqrt(newVx * newVx + newVy * newVy);
        if (newSpeed > 0.01) {
            car.vx = (newVx / newSpeed) * updatedSpeed;
            car.vy = (newVy / newSpeed) * updatedSpeed;
        }
    }
    
    // Apply friction - maintain speed during drift
    const friction = game.keys.space && isDrifting ? 0.99 : (game.keys.space ? 0.97 : 0.995);
    car.vx *= friction;
    car.vy *= friction;
    
    // Stop very small velocities
    if (Math.abs(car.vx) < 0.05) car.vx = 0;
    if (Math.abs(car.vy) < 0.05) car.vy = 0;
    
    // Clamp velocity to max speed (different for forward vs reverse)
    const finalSpeed = Math.sqrt(car.vx * car.vx + car.vy * car.vy);
    // Determine if moving forward or backward relative to car direction
    const forwardDot = (car.vx * forwardVx + car.vy * forwardVy);
    const effectiveMaxSpeed = forwardDot < 0 ? car.maxReverseSpeed : car.maxSpeed;
    
    if (finalSpeed > effectiveMaxSpeed) {
        car.vx = (car.vx / finalSpeed) * effectiveMaxSpeed;
        car.vy = (car.vy / finalSpeed) * effectiveMaxSpeed;
    }
    
    // Apply natural deceleration when not accelerating
    if (!game.keys.w && !game.keys.s) {
        const speed = Math.sqrt(car.vx * car.vx + car.vy * car.vy);
        if (speed > 0.01) {
            // Use a more gradual deceleration that's proportional to speed
            // This creates a more realistic coasting effect
            const decelFactor = 1 - (car.deceleration / Math.max(speed, 0.5));
            car.vx *= Math.max(0.95, decelFactor); // Minimum 95% retention per frame
            car.vy *= Math.max(0.95, decelFactor);
        }
    }
    
    // Update car.speed for display/other uses (based on actual velocity)
    car.speed = Math.sqrt(car.vx * car.vx + car.vy * car.vy);
    
    // Move car based on velocity (world coordinates)
    if (Math.abs(car.vx) > 0.01 || Math.abs(car.vy) > 0.01) {
        const newX = car.x + car.vx;
        const newY = car.y + car.vy;
        
        // Check collision with houses before moving
        let canMove = true;
        const tempCar = { ...car, x: newX, y: newY };
        
        for (const house of game.town.houses) {
            if (checkCarHouseCollision(tempCar, house)) {
                canMove = false;
                // Handle collision with current position
                handleCarHouseCollision(car, house);
                // Bounce off house (reverse velocity)
                car.vx *= -0.5;
                car.vy *= -0.5;
                break;
            }
        }
        
        // Only move if no collision
        if (canMove) {
            car.x = newX;
            car.y = newY;
        }
    }
    
    // Keep car within world bounds
    car.x = Math.max(car.width / 2, Math.min(WORLD_WIDTH - car.width / 2, car.x));
    car.y = Math.max(car.height / 2, Math.min(WORLD_HEIGHT - car.height / 2, car.y));
    
    // Check collisions with houses (in case car is already inside one)
    game.town.houses.forEach(house => {
        handleCarHouseCollision(car, house);
    });
    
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
    ctx.fillText('CAR GAME', canvas.width / 2, canvas.height / 2 - 100);
    
    // Instructions
    ctx.font = 'bold 32px Arial';
    ctx.fillText('Press R to Start', canvas.width / 2, canvas.height / 2);
    
    // Game instructions
    ctx.font = '20px Arial';
    ctx.fillStyle = '#CCCCCC';
    ctx.fillText('Use WASD or Arrow Keys to drive', canvas.width / 2, canvas.height / 2 + 60);
    ctx.fillText('Hold SPACEBAR to drift!', canvas.width / 2, canvas.height / 2 + 90);
    ctx.fillText('Pass through all checkpoints to win', canvas.width / 2, canvas.height / 2 + 120);
}

// Main game loop
function gameLoop() {
    if (!ctx || !canvas) {
        requestAnimationFrame(gameLoop);
        return;
    }
    
    // Clear canvas
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    // Draw background
    drawBackground();
    
    // Draw barrels
    game.barrels.forEach(barrel => drawBarrel(barrel));
    
    // Draw current checkpoint (only show one at a time)
    if (game.checkpoints.length > 0 && game.currentCheckpointIndex < game.checkpoints.length) {
        drawCheckpoint(game.checkpoints[game.currentCheckpointIndex]);
    }
    
    // Update game state
    update();
    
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
    
    // Request next frame
    requestAnimationFrame(gameLoop);
}

// Restart game
function restartGame() {
    if (!canvas) return;
    
    game.car.x = WORLD_WIDTH / 2;
    game.car.y = WORLD_HEIGHT / 2;
    game.car.angle = 0;
    game.car.speed = 0;
    game.car.vx = 0;
    game.car.vy = 0;
    
    // Ensure car doesn't spawn in a house - push it out if needed
    game.town.houses.forEach(house => {
        handleCarHouseCollision(game.car, house);
    });
    
    game.camera.x = game.car.x - canvas.width / 2;
    game.camera.y = game.car.y - canvas.height / 2;
    game.gameOver = false;
    game.gameOverTime = null;
    game.gameWon = false;
    game.gameWonTime = null;
    game.gameStarted = false;
    game.currentCheckpointIndex = 0;
    game.explosions = [];
    game.startTime = null;
    initBarrels();
    initCheckpoints();
}

// Start/Restart on R key
document.addEventListener('keydown', (e) => {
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
    
    // Generate town layout
    generateTown();
    
    // Initialize barrels after canvas is sized
    initBarrels();
    
    // Initialize checkpoints
    initCheckpoints();
    
    // Don't start timer yet - wait for player to press R
    game.startTime = null;
    game.gameStarted = false;
    
    // Start game loop
    gameLoop();
}

