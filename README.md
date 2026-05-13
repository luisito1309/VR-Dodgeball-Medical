# Med-Dodge VR: Medical Training Simulator

An immersive VR Dodgeball simulator built with **Three.js** and **WebXR**, designed for Meta Quest 3.

## 🥽 Project Goal
Create a futuristic VR dodgeball simulation inside a 3D coliseum for educational medical training (burn injury observation).

## 🚀 Features
- **Full WebXR Support**: Optimized for Meta Quest 3.
- **Realistic 3D Models**: Arena and interactive burn-patient NPCs.
- **Dodgeball Gameplay**: Dynamic spawning, collision detection, and deflection mechanics.
- **Procedural Audio**: Real-time synthesized SFX.
- **Holographic HUD**: Floating statistics in the VR space.

## 🛠️ Tech Stack
- HTML5
- CSS3 (Glassmorphism design)
- JavaScript (Vanilla)
- Three.js
- WebXR API

## 📦 How to run
Since it uses WebXR and GLTF models, it must be served via a web server.

### Option 1: GitHub Pages (Recommended)
1. Go to your GitHub Repository Settings.
2. Navigate to **Pages**.
3. Select the `main` branch and `/root`.
4. Click Save. Your project will be live with **HTTPS**, allowing it to work on the Meta Quest browser!

### Option 2: Local Server
```bash
python -m http.server 8000
```

## 🎮 Controls
- **Left Joystick**: Move
- **Right Joystick**: Rotate
- **Physical movement**: Dodge incoming balls!
- **Hands/Controllers**: Deflect balls to score points.
