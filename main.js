import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';

// --- CONFIGURATION ---
const CONFIG = {
    BALL_SPEED: 8,
    SPAWN_RATE: 2000, // ms
    PLAYER_HEALTH: 100,
    DIFFICULTY_RAMP: 0.95, // multiplier for spawn rate
    MIN_SPAWN_RATE: 500,
    BALL_RADIUS: 0.15,
    ARENA_SIZE: 15
};

// --- GAME STATE ---
let gameState = 'START'; // START, PLAYING, GAMEOVER
let score = 0;
let dodges = 0;
let health = CONFIG.PLAYER_HEALTH;
let startTime = 0;
let lastSpawnTime = 0;
let currentSpawnRate = CONFIG.SPAWN_RATE;

// --- AUDIO ---
let audioCtx;
const sounds = {
    spawn: { freq: 440, type: 'sine', duration: 0.2, ramp: 880 },
    hit: { freq: 150, type: 'sawtooth', duration: 0.5, ramp: 40 },
    dodge: { freq: 880, type: 'triangle', duration: 0.1, ramp: 1200 },
    start: { freq: 220, type: 'square', duration: 0.8, ramp: 440 }
};

function playSound(name) {
    if (!audioCtx) return;
    const config = sounds[name];
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    
    osc.type = config.type;
    osc.frequency.setValueAtTime(config.freq, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(config.ramp, audioCtx.currentTime + config.duration);
    
    gain.gain.setValueAtTime(0.1, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + config.duration);
    
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    
    osc.start();
    osc.stop(audioCtx.currentTime + config.duration);
}

// --- THREE.JS VARIABLES ---
let scene, camera, renderer, clock;
let playerGroup, controller1, controller2;
let balls = [];
let particles = [];
let npcs = [];
let mixer; // Animation mixer for NPCs
let hudTexture, hudMaterial, hudMesh;
let raycaster = new THREE.Raycaster();
let moveVector = new THREE.Vector3();

// --- INITIALIZATION ---
function init() {
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x00050a);
    scene.fog = new THREE.FogExp2(0x00050a, 0.05);

    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    
    playerGroup = new THREE.Group();
    playerGroup.position.set(0, 0, 5);
    playerGroup.add(camera);
    scene.add(playerGroup);

    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.xr.enabled = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.body.appendChild(renderer.domElement);

    document.body.appendChild(VRButton.createButton(renderer));

    // Lighting
    const ambientLight = new THREE.AmbientLight(0x404040, 0.5);
    scene.add(ambientLight);

    const mainLight = new THREE.DirectionalLight(0x00f2ff, 1);
    mainLight.position.set(10, 20, 10);
    mainLight.castShadow = true;
    mainLight.shadow.mapSize.width = 2048;
    mainLight.shadow.mapSize.height = 2048;
    scene.add(mainLight);

    // Neon floor glow
    const grid = new THREE.GridHelper(100, 50, 0x00f2ff, 0x001122);
    grid.position.y = 0.01;
    scene.add(grid);

    clock = new THREE.Clock();
    
    setupControllers();
    loadModels();
    createHUD();
    setupEvents();

    renderer.setAnimationLoop(animate);
}

function setupControllers() {
    controller1 = renderer.xr.getController(0);
    playerGroup.add(controller1);

    controller2 = renderer.xr.getController(1);
    playerGroup.add(controller2);

    const controllerModelFactory = new XRControllerModelFactory();
    
    const controllerGrip1 = renderer.xr.getControllerGrip(0);
    controllerGrip1.add(controllerModelFactory.createControllerModel(controllerGrip1));
    playerGroup.add(controllerGrip1);

    const controllerGrip2 = renderer.xr.getControllerGrip(1);
    controllerGrip2.add(controllerModelFactory.createControllerModel(controllerGrip2));
    playerGroup.add(controllerGrip2);
}

function loadModels() {
    const loader = new GLTFLoader();

    // Load Arena
    loader.load('coliseo.glb', (gltf) => {
        const model = gltf.scene;
        model.scale.set(1, 1, 1);
        model.traverse(child => {
            if (child.isMesh) {
                child.receiveShadow = true;
                // Add emissive blue to neon parts if possible
                if (child.material.name.toLowerCase().includes('neon')) {
                    child.material.emissive = new THREE.Color(0x00f2ff);
                    child.material.emissiveIntensity = 2;
                }
            }
        });
        scene.add(model);
    }, undefined, (e) => console.error("Error loading coliseo.glb:", e));

    // Load NPCs
    const npcPositions = [
        { pos: [5, 0, -5], model: 'npc_burn_01.glb' },
        { pos: [-5, 0, -5], model: 'npc_burn_02.glb' },
        { pos: [8, 0, 0], model: 'npc_burn_01.glb' }
    ];

    npcPositions.forEach(npcInfo => {
        loader.load(npcInfo.model, (gltf) => {
            const model = gltf.scene;
            model.position.set(...npcInfo.pos);
            model.scale.set(1, 1, 1);
            model.traverse(child => {
                if (child.isMesh) child.castShadow = true;
            });
            scene.add(model);
            npcs.push(model);

            // Add medical label
            createNPCLabel(model, npcInfo.model.includes('01') ? 'PATIENT: BURN-A1' : 'PATIENT: BURN-B2');

            // Handle animations
            if (gltf.animations && gltf.animations.length > 0) {
                if (!mixer) mixer = new THREE.AnimationMixer(model);
                const action = mixer.clipAction(gltf.animations[0]);
                action.play();
            }
        }, undefined, (e) => console.error(`Error loading ${npcInfo.model}:`, e));
    });
}

function createNPCLabel(parent, text) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(0, 50, 100, 0.5)';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#00f2ff';
    ctx.lineWidth = 4;
    ctx.strokeRect(5, 5, 246, 118);
    ctx.font = 'bold 24px Rajdhani';
    ctx.fillStyle = '#00f2ff';
    ctx.textAlign = 'center';
    ctx.fillText(text, 128, 50);
    ctx.font = '18px Rajdhani';
    ctx.fillStyle = '#ffaa00';
    ctx.fillText('STATUS: OBSERVATION', 128, 85);

    const texture = new THREE.CanvasTexture(canvas);
    const material = new THREE.SpriteMaterial({ map: texture });
    const sprite = new THREE.Sprite(material);
    sprite.position.y = 2.2; // Above NPC head
    sprite.scale.set(1, 0.5, 1);
    parent.add(sprite);
}

function createHUD() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    hudTexture = new THREE.CanvasTexture(canvas);
    hudMaterial = new THREE.MeshBasicMaterial({ map: hudTexture, transparent: true, side: THREE.DoubleSide });
    
    const geometry = new THREE.PlaneGeometry(0.8, 0.4);
    hudMesh = new THREE.Mesh(geometry, hudMaterial);
    
    // Attach to camera/player so it floats in front
    hudMesh.position.set(0, 1.5, -1.2); 
    camera.add(hudMesh);
}

function updateHUD() {
    const canvas = hudTexture.image;
    const ctx = canvas.getContext('2d');
    
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    // Background
    ctx.fillStyle = 'rgba(0, 20, 40, 0.8)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#00f2ff';
    ctx.lineWidth = 5;
    ctx.strokeRect(5, 5, canvas.width-10, canvas.height-10);

    // Text
    ctx.font = 'bold 30px Orbitron';
    ctx.fillStyle = '#00f2ff';
    ctx.fillText('MED-DODGE PROTOCOL', 20, 40);

    ctx.font = '24px Rajdhani';
    ctx.fillStyle = '#00ffaa';
    ctx.fillText(`SCORE: ${score.toString().padStart(4, '0')}`, 20, 90);
    ctx.fillText(`DODGES: ${dodges}`, 20, 130);
    
    const time = Math.floor((Date.now() - startTime) / 1000);
    const mins = Math.floor(time / 60).toString().padStart(2, '0');
    const secs = (time % 60).toString().padStart(2, '0');
    ctx.fillText(`TIME: ${mins}:${secs}`, 20, 170);

    // Health Bar
    ctx.fillStyle = '#333';
    ctx.fillRect(20, 200, 472, 30);
    const healthWidth = (health / CONFIG.PLAYER_HEALTH) * 472;
    ctx.fillStyle = health > 30 ? '#00ffaa' : '#ff3366';
    ctx.fillRect(20, 200, healthWidth, 30);
    
    hudTexture.needsUpdate = true;
}

function spawnBall() {
    const geometry = new THREE.SphereGeometry(CONFIG.BALL_RADIUS, 32, 32);
    const material = new THREE.MeshPhongMaterial({
        color: 0x00f2ff,
        emissive: 0x0066ff,
        emissiveIntensity: 0.5,
        transparent: true,
        opacity: 0.8,
        shininess: 100
    });
    const ball = new THREE.Mesh(geometry, material);

    // Add wireframe shell for holographic look
    const wireframe = new THREE.Mesh(
        new THREE.SphereGeometry(CONFIG.BALL_RADIUS * 1.1, 16, 16),
        new THREE.MeshBasicMaterial({ color: 0x00f2ff, wireframe: true, transparent: true, opacity: 0.3 })
    );
    ball.add(wireframe);

    // Spawn randomly in front of player
    const angle = (Math.random() - 0.5) * Math.PI;
    const distance = 25;
    ball.position.set(
        Math.sin(angle) * distance,
        1 + Math.random() * 1.5,
        Math.cos(angle) * -distance
    );

    // Target the player's current position
    const target = playerGroup.position.clone().add(new THREE.Vector3(0, 1.5, 0));
    const direction = new THREE.Vector3().subVectors(target, ball.position).normalize();
    
    ball.userData = { direction, speed: CONFIG.BALL_SPEED };
    
    scene.add(ball);
    balls.push(ball);
    playSound('spawn');

    // Particle trail (simple)
    const trailGeom = new THREE.BoxGeometry(0.05, 0.05, 0.05);
    const trailMat = new THREE.MeshBasicMaterial({ color: 0xff3366, transparent: true, opacity: 0.5 });
    ball.userData.trail = new THREE.Mesh(trailGeom, trailMat);
    scene.add(ball.userData.trail);
}

function updateBalls(delta) {
    for (let i = balls.length - 1; i >= 0; i--) {
        const ball = balls[i];
        ball.position.add(ball.userData.direction.clone().multiplyScalar(ball.userData.speed * delta));
        
        // Trail update
        ball.userData.trail.position.copy(ball.position).sub(ball.userData.direction.clone().multiplyScalar(0.2));

        // Check collision with player body
        const playerPos = playerGroup.position.clone().add(new THREE.Vector3(0, 1, 0));
        const distToPlayer = ball.position.distanceTo(playerPos);
        
        if (distToPlayer < 0.6) {
            takeDamage(20);
            createParticles(ball.position, 0x00f2ff, 15);
            removeBall(i);
            continue;
        }

        // Check collision with controllers (deflection)
        [controller1, controller2].forEach(ctrl => {
            if (ctrl) {
                const ctrlPos = new THREE.Vector3();
                ctrl.getWorldPosition(ctrlPos);
                if (ball.position.distanceTo(ctrlPos) < 0.3) {
                    // Deflect ball!
                    ball.userData.direction.reflect(new THREE.Vector3(0, 0, 1)).normalize();
                    ball.userData.speed *= 1.5; // Speed up on deflection
                    score += 50;
                    playSound('dodge');
                    createParticles(ball.position, 0xffaa00, 5);
                }
            }
        });

        // Check if ball is far behind player (successful dodge)
        if (ball.position.z > playerGroup.position.z + 10) {
            dodges++;
            score += 100;
            playSound('dodge');
            createParticles(ball.position, 0x00ffaa, 10);
            removeBall(i);
        }

        // Slow motion effect if ball is very close
        if (distToPlayer < 1.5 && gameState === 'PLAYING') {
            renderer.xr.getSession()?.updateRenderState({ layers: [] }); // Placeholder for visual effect
            // We could slow down the clock, but that affects everything. 
            // Let's just adjust the speed of the ball temporarily in logic if we wanted.
        }
    }
}

function removeBall(index) {
    const ball = balls[index];
    scene.remove(ball.userData.trail);
    scene.remove(ball);
    balls.splice(index, 1);
}

function createParticles(pos, color, count) {
    for (let i = 0; i < count; i++) {
        const p = new THREE.Mesh(
            new THREE.BoxGeometry(0.05, 0.05, 0.05),
            new THREE.MeshBasicMaterial({ color: color })
        );
        p.position.copy(pos);
        p.userData = {
            velocity: new THREE.Vector3(
                (Math.random() - 0.5) * 5,
                (Math.random() - 0.5) * 5,
                (Math.random() - 0.5) * 5
            ),
            life: 1.0
        };
        scene.add(p);
        particles.push(p);
    }
}

function updateParticles(delta) {
    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.position.add(p.userData.velocity.clone().multiplyScalar(delta));
        p.userData.life -= delta;
        p.scale.setScalar(p.userData.life);
        if (p.userData.life <= 0) {
            scene.remove(p);
            particles.splice(i, 1);
        }
    }
}

function takeDamage(amount) {
    health -= amount;
    playSound('hit');
    if (health <= 0) {
        health = 0;
        endGame();
    }
    // Flash HUD red?
}

function setupEvents() {
    document.getElementById('start-button').addEventListener('click', startGame);
    document.getElementById('restart-button').addEventListener('click', startGame);
    
    window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // Keyboard movement
    window.addEventListener('keydown', (e) => {
        const speed = 0.5;
        if (e.key === 'w') playerGroup.translateZ(-speed);
        if (e.key === 's') playerGroup.translateZ(speed);
        if (e.key === 'a') playerGroup.translateX(-speed);
        if (e.key === 'd') playerGroup.translateX(speed);
    });
}

function handleVRMovement(delta) {
    const session = renderer.xr.getSession();
    if (session) {
        for (const source of session.inputSources) {
            if (source.gamepad) {
                const axes = source.gamepad.axes;
                // Left stick: movement (axes 2, 3)
                if (source.handedness === 'left') {
                    moveVector.set(axes[2], 0, axes[3]);
                    playerGroup.translateOnAxis(moveVector, 2 * delta);
                }
                // Right stick: rotation (axes 2)
                if (source.handedness === 'right') {
                    if (Math.abs(axes[2]) > 0.1) {
                        playerGroup.rotation.y -= axes[2] * delta * 2;
                    }
                }
            }
        }
    }
}

function startGame() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    playSound('start');
    gameState = 'PLAYING';
    health = CONFIG.PLAYER_HEALTH;
    score = 0;
    dodges = 0;
    startTime = Date.now();
    currentSpawnRate = CONFIG.SPAWN_RATE;
    
    document.getElementById('start-screen').classList.add('hidden');
    document.getElementById('game-over-screen').classList.add('hidden');
    
    // Clear existing balls safely
    while(balls.length > 0) {
        removeBall(0);
    }
}

function endGame() {
    gameState = 'GAMEOVER';
    document.getElementById('game-over-screen').classList.remove('hidden');
    document.getElementById('final-time').innerText = Math.floor((Date.now() - startTime) / 1000);
    document.getElementById('final-dodges').innerText = dodges;
    document.getElementById('final-score').innerText = score;
}

function animate() {
    const delta = clock.getDelta();

    if (gameState === 'PLAYING') {
        const now = Date.now();
        if (now - lastSpawnTime > currentSpawnRate) {
            spawnBall();
            lastSpawnTime = now;
            // Ramp difficulty
            currentSpawnRate = Math.max(CONFIG.MIN_SPAWN_RATE, currentSpawnRate * CONFIG.DIFFICULTY_RAMP);
        }

        updateBalls(delta);
        updateParticles(delta);
        handleVRMovement(delta);
        updateHUD();
    }

    if (mixer) mixer.update(delta);

    renderer.render(scene, camera);
}

init();
