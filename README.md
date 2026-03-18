# Kickathon Counter

10,000 kicks for $10,000 — a charity kickathon counter using MediaPipe pose detection.

Uses your webcam to track leg movements and automatically count kicks in real-time.

## Quick Start

No dependencies needed — just Python 3 (pre-installed on Mac).

```bash
git clone https://github.com/YOUR_USERNAME/kickathon.git
cd kickathon
python3 server.py
```

Open http://localhost:3000 in your browser (Chrome recommended).

1. Select your webcam from the dropdown
2. Click **Start Camera**
3. Click **Start Counting**
4. Start kicking!

## Features

- Real-time pose detection via MediaPipe
- Both legs tracked independently
- Adjustable sensitivity (kick threshold, reset threshold, cooldown)
- Progress bar toward 10,000 kicks / $10,000
- Milestone celebrations at 100, 500, 1K, 2.5K, 5K, 7.5K, 10K
- Multiple webcam support
- PTZ camera support (via HTTP snapshot proxy)
- Manual +1 button for corrections
- Kick count persists across page reloads (while server runs)

## Tuning Tips

- **Kick threshold** (default 155°): How far the leg must extend to count. Lower = more sensitive.
- **Reset threshold** (default 120°): Leg must return below this before the next kick counts. Prevents double-counting.
- **Cooldown** (default 500ms): Minimum time between kicks on the same leg.

Stand far enough from the camera so your full body (hips to feet) is visible.
