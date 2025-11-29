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
    
    // Set car position
    if (game && game.car) {
        game.car.x = canvas.width / 2;
        game.car.y = canvas.height / 2;
    }
}

// Game state
const game = {
    car: {
        x: 0, // Will be set after canvas resize
        y: 0, // Will be set after canvas resize
        width: 40,
        height: 60,
        angle: 0, // in radians
        speed: 0,
        maxSpeed: 5,
        acceleration: 0.2,
        deceleration: 0.1,
        rotationSpeed: 0.05
    },
    keys: {
        w: false,
        a: false,
        s: false,
        d: false
    },
    background: {
        gridSize: 50,
        offsetX: 0,
        offsetY: 0
    },
    barrels: [],
    explosions: [],
    gameOver: false,
    gameOverTime: null // Timestamp when game over was triggered
};

// Keyboard controls
document.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (key === 'w' || key === 'arrowup') game.keys.w = true;
    if (key === 'a' || key === 'arrowleft') game.keys.a = true;
    if (key === 's' || key === 'arrowdown') game.keys.s = true;
    if (key === 'd' || key === 'arrowright') game.keys.d = true;
});

document.addEventListener('keyup', (e) => {
    const key = e.key.toLowerCase();
    if (key === 'w' || key === 'arrowup') game.keys.w = false;
    if (key === 'a' || key === 'arrowleft') game.keys.a = false;
    if (key === 's' || key === 'arrowdown') game.keys.s = false;
    if (key === 'd' || key === 'arrowright') game.keys.d = false;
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

// Initialize barrels
function initBarrels() {
    if (!canvas) return;
    
    game.barrels = [];
    const barrelCount = 8;
    const barrelRadius = 18; // Circular barrels
    
    for (let i = 0; i < barrelCount; i++) {
        let x, y;
        let attempts = 0;
        do {
            x = Math.random() * (canvas.width - barrelRadius * 4) + barrelRadius * 2;
            y = Math.random() * (canvas.height - barrelRadius * 4) + barrelRadius * 2;
            attempts++;
        } while (
            attempts < 50 && 
            (Math.abs(x - game.car.x) < 100 || Math.abs(y - game.car.y) < 100)
        );
        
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

// Draw barrel
function drawBarrel(barrel) {
    if (!ctx || barrel.exploded) return;
    
    ctx.save();
    ctx.translate(barrel.x, barrel.y);
    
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

// Create explosion effect
function createExplosion(x, y) {
    const particleCount = 80; // Even more particles for dramatic effect
    const particles = [];
    
    // Create multiple types of particles
    for (let i = 0; i < particleCount; i++) {
        const angle = (Math.PI * 2 * i) / particleCount + (Math.random() - 0.5) * 1.2;
        const speed = 4 + Math.random() * 8;
        const hue = Math.random() < 0.6 ? Math.random() * 30 : 30 + Math.random() * 30; // Orange to red
        
        particles.push({
            x: x,
            y: y,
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
        x: x,
        y: y,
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

// Update explosion
function updateExplosion(explosion) {
    explosion.frame++;
    
    // Expand the explosion circle with faster initial growth
    if (explosion.radius < explosion.maxRadius) {
        const growthRate = explosion.frame < 10 ? 8 : 3; // Fast initial growth
        explosion.radius = Math.min(explosion.radius + growthRate, explosion.maxRadius);
    }
    
    // Update particles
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

// Draw explosion
function drawExplosion(explosion) {
    if (!ctx) return;
    
    const progress = explosion.frame / explosion.maxFrames;
    const alpha = Math.max(0, 1 - progress * 1.2); // Fade out more gradually
    
    // Draw particles first (behind the main explosion)
    explosion.particles.forEach(particle => {
        ctx.globalAlpha = particle.life * 0.9;
        
        if (particle.glow) {
            // Glowing particles with larger glow
            const glowGradient = ctx.createRadialGradient(
                particle.x, particle.y, 0,
                particle.x, particle.y, particle.size * 3
            );
            glowGradient.addColorStop(0, particle.color);
            glowGradient.addColorStop(0.5, particle.color.replace(')', ', 0.5)').replace('hsl', 'hsla'));
            glowGradient.addColorStop(1, 'transparent');
            ctx.fillStyle = glowGradient;
            ctx.beginPath();
            ctx.arc(particle.x, particle.y, particle.size * 3, 0, Math.PI * 2);
            ctx.fill();
        }
        
        // Particle core
        ctx.fillStyle = particle.color;
        ctx.beginPath();
        ctx.arc(particle.x, particle.y, particle.size / 2, 0, Math.PI * 2);
        ctx.fill();
    });
    
    // Draw multiple expanding circles for layered effect
    if (explosion.radius > 0 && alpha > 0) {
        // Outer glow - bright and visible
        const gradient1 = ctx.createRadialGradient(
            explosion.x, explosion.y, 0,
            explosion.x, explosion.y, explosion.radius
        );
        gradient1.addColorStop(0, `rgba(255, 220, 0, ${alpha * 0.8})`);
        gradient1.addColorStop(0.3, `rgba(255, 150, 0, ${alpha * 0.6})`);
        gradient1.addColorStop(0.6, `rgba(255, 100, 0, ${alpha * 0.4})`);
        gradient1.addColorStop(1, `rgba(255, 50, 0, 0)`);
        ctx.fillStyle = gradient1;
        ctx.beginPath();
        ctx.arc(explosion.x, explosion.y, explosion.radius, 0, Math.PI * 2);
        ctx.fill();
        
        // Inner bright white/yellow core
        const innerRadius = explosion.radius * 0.5;
        const gradient2 = ctx.createRadialGradient(
            explosion.x, explosion.y, 0,
            explosion.x, explosion.y, innerRadius
        );
        gradient2.addColorStop(0, `rgba(255, 255, 255, ${alpha * 1.0})`);
        gradient2.addColorStop(0.3, `rgba(255, 255, 150, ${alpha * 0.8})`);
        gradient2.addColorStop(1, `rgba(255, 200, 0, 0)`);
        ctx.fillStyle = gradient2;
        ctx.beginPath();
        ctx.arc(explosion.x, explosion.y, innerRadius, 0, Math.PI * 2);
        ctx.fill();
        
        // Outer bright ring
        ctx.strokeStyle = `rgba(255, 200, 0, ${alpha * 1.0})`;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(explosion.x, explosion.y, explosion.radius, 0, Math.PI * 2);
        ctx.stroke();
        
        // Additional outer ring for more visibility
        ctx.strokeStyle = `rgba(255, 100, 0, ${alpha * 0.6})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(explosion.x, explosion.y, explosion.radius * 0.8, 0, Math.PI * 2);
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

// Draw background (road with grass)
function drawBackground() {
    if (!ctx || !canvas) return;
    
    // Draw grass
    ctx.fillStyle = '#2d5016';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    // Draw road (center of canvas)
    const roadWidth = 200;
    const roadX = (canvas.width - roadWidth) / 2;
    
    ctx.fillStyle = '#333333';
    ctx.fillRect(roadX, 0, roadWidth, canvas.height);
    
    // Draw road markings (dashed center line)
    ctx.strokeStyle = '#ffff00';
    ctx.lineWidth = 3;
    ctx.setLineDash([20, 20]);
    ctx.beginPath();
    ctx.moveTo(canvas.width / 2, 0);
    ctx.lineTo(canvas.width / 2, canvas.height);
    ctx.stroke();
    ctx.setLineDash([]);
    
    // Draw road edges
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(roadX, 0);
    ctx.lineTo(roadX, canvas.height);
    ctx.moveTo(roadX + roadWidth, 0);
    ctx.lineTo(roadX + roadWidth, canvas.height);
    ctx.stroke();
}

// Draw car (top-down view)
function drawCar() {
    if (!ctx) return;
    
    ctx.save();
    ctx.translate(game.car.x, game.car.y);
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

// Update game state
function update() {
    const car = game.car;
    
    // Update explosions even when game is over
    game.explosions = game.explosions.filter(explosion => updateExplosion(explosion));
    
    if (game.gameOver) return;
    
    // Handle rotation (only when moving)
    if (Math.abs(car.speed) > 0.01) {
        if (game.keys.a) {
            car.angle -= car.rotationSpeed;
        }
        if (game.keys.d) {
            car.angle += car.rotationSpeed;
        }
    }
    
    // Handle acceleration/deceleration
    if (game.keys.w) {
        car.speed = Math.min(car.speed + car.acceleration, car.maxSpeed);
    } else if (game.keys.s) {
        car.speed = Math.max(car.speed - car.acceleration, -car.maxSpeed);
    } else {
        // Natural deceleration
        if (car.speed > 0) {
            car.speed = Math.max(0, car.speed - car.deceleration);
        } else if (car.speed < 0) {
            car.speed = Math.min(0, car.speed + car.deceleration);
        }
    }
    
    // Move car based on angle and speed
    if (Math.abs(car.speed) > 0.01) {
        car.x += Math.sin(car.angle) * car.speed;
        car.y -= Math.cos(car.angle) * car.speed;
    }
    
    // Keep car within canvas bounds
    car.x = Math.max(car.width / 2, Math.min(canvas.width - car.width / 2, car.x));
    car.y = Math.max(car.height / 2, Math.min(canvas.height - car.height / 2, car.y));
    
    // Update barrel physics
    game.barrels.forEach(barrel => {
        if (barrel.exploded) return;
        
        // Apply friction
        barrel.vx *= barrel.friction;
        barrel.vy *= barrel.friction;
        
        // Stop very small velocities
        if (Math.abs(barrel.vx) < 0.1) barrel.vx = 0;
        if (Math.abs(barrel.vy) < 0.1) barrel.vy = 0;
        
        // Update barrel position
        barrel.x += barrel.vx;
        barrel.y += barrel.vy;
        
        // Keep barrels within canvas bounds
        barrel.x = Math.max(barrel.radius, Math.min(canvas.width - barrel.radius, barrel.x));
        barrel.y = Math.max(barrel.radius, Math.min(canvas.height - barrel.radius, barrel.y));
        
        // Bounce off walls (reverse velocity)
        if (barrel.x <= barrel.radius || barrel.x >= canvas.width - barrel.radius) {
            barrel.vx *= -0.7; // Damping on bounce
        }
        if (barrel.y <= barrel.radius || barrel.y >= canvas.height - barrel.radius) {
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
    
    // Update game state
    update();
    
    // Draw car (if not game over)
    if (!game.gameOver) {
        drawCar();
    }
    
    // Draw explosions on top of everything for visibility
    game.explosions.forEach(explosion => drawExplosion(explosion));
    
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
    
    game.car.x = canvas.width / 2;
    game.car.y = canvas.height / 2;
    game.car.angle = 0;
    game.car.speed = 0;
    game.gameOver = false;
    game.gameOverTime = null;
    game.explosions = [];
    initBarrels();
}

// Restart on R key
document.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 'r' && game.gameOver) {
        restartGame();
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
    
    // Initialize barrels after canvas is sized
    initBarrels();
    
    // Start game loop
    gameLoop();
}

