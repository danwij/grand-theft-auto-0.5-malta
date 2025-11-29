// Canvas setup
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

// Set canvas size
function resizeCanvas() {
    const maxWidth = Math.min(800, window.innerWidth - 40);
    const maxHeight = Math.min(600, window.innerHeight - 200);
    canvas.width = maxWidth;
    canvas.height = maxHeight;
}
resizeCanvas();
window.addEventListener('resize', resizeCanvas);

// Game state
const game = {
    car: {
        x: canvas.width / 2,
        y: canvas.height / 2,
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
    }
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

// Draw background (road with grass)
function drawBackground() {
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
    
    // Car windows (front and back)
    ctx.fillStyle = '#4a90e2';
    ctx.fillRect(-game.car.width / 2 + 5, -game.car.height / 2 + 5, game.car.width - 10, 15);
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
    
    // Handle rotation
    if (game.keys.a) {
        car.angle -= car.rotationSpeed;
    }
    if (game.keys.d) {
        car.angle += car.rotationSpeed;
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
}

// Main game loop
function gameLoop() {
    // Clear canvas
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    // Draw background
    drawBackground();
    
    // Update game state
    update();
    
    // Draw car
    drawCar();
    
    // Request next frame
    requestAnimationFrame(gameLoop);
}

// Start game
gameLoop();

