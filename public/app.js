// ========================================
// Kickathon Counter - MediaPipe Pose Detection
// ========================================

// --- State ---
let kickCount = 0;
let isCounting = false;
let cameraSource = 'webcam'; // 'webcam' or 'ptz'
let kickThreshold = 155;     // Knee angle threshold for kick detection (higher = more extended)
let resetThreshold = 120;    // Leg must return below this angle before next kick counts
let cooldownMs = 500;        // Cooldown between kicks
let minVisibility = 0.7;     // Minimum landmark visibility confidence

// Kick detection state per leg
const legs = {
  left:  { phase: 'ready', lastKickTime: 0 },  // phases: ready -> kicked -> recovering -> ready
  right: { phase: 'ready', lastKickTime: 0 }
};

// Rate tracking
const kickTimestamps = [];

// FPS tracking
let frameCount = 0;
let lastFpsTime = performance.now();

// MediaPipe
let pose = null;
let camera = null;
let ptzInterval = null;

// Milestones
const MILESTONES = [100, 500, 1000, 2500, 5000, 7500, 10000];
let celebratedMilestones = new Set();

// --- DOM refs ---
const videoEl = document.getElementById('video');
const canvasEl = document.getElementById('canvas');
const ctx = canvasEl.getContext('2d');
const kickCountEl = document.getElementById('kick-count');
const dollarCountEl = document.getElementById('dollar-count');
const progressFillEl = document.getElementById('progress-fill');
const progressPctEl = document.getElementById('progress-pct');
const leftAngleEl = document.getElementById('left-angle');
const rightAngleEl = document.getElementById('right-angle');
const kickRateEl = document.getElementById('kick-rate');
const fpsEl = document.getElementById('fps-display');
const kickFlashEl = document.getElementById('kick-flash');
const placeholderEl = document.getElementById('video-placeholder');

// --- Utility ---
function calcAngle(a, b, c) {
  // Angle at point b (the knee), given hip(a), knee(b), ankle(c)
  const ab = { x: a.x - b.x, y: a.y - b.y };
  const cb = { x: c.x - b.x, y: c.y - b.y };
  const dot = ab.x * cb.x + ab.y * cb.y;
  const magAB = Math.sqrt(ab.x * ab.x + ab.y * ab.y);
  const magCB = Math.sqrt(cb.x * cb.x + cb.y * cb.y);
  if (magAB === 0 || magCB === 0) return 0;
  const cosAngle = Math.max(-1, Math.min(1, dot / (magAB * magCB)));
  return (Math.acos(cosAngle) * 180) / Math.PI;
}

function formatNumber(n) {
  return n.toLocaleString();
}

// --- UI Updates ---
function updateDisplay() {
  kickCountEl.textContent = formatNumber(kickCount);
  dollarCountEl.textContent = '$' + formatNumber(kickCount);

  const pct = Math.min((kickCount / 10000) * 100, 100);
  progressFillEl.style.width = pct + '%';
  progressPctEl.textContent = pct.toFixed(1) + '%';

  // Kick rate (kicks per minute over last 60s)
  const now = Date.now();
  const recentKicks = kickTimestamps.filter(t => now - t < 60000);
  const rate = recentKicks.length;
  kickRateEl.textContent = rate + '/min';
}

function showKickFlash() {
  kickFlashEl.classList.remove('hidden');
  // Force re-trigger animation
  kickFlashEl.style.animation = 'none';
  kickFlashEl.offsetHeight; // trigger reflow
  kickFlashEl.style.animation = '';
  setTimeout(() => kickFlashEl.classList.add('hidden'), 400);
}

function checkMilestone() {
  for (const m of MILESTONES) {
    if (kickCount >= m && !celebratedMilestones.has(m)) {
      celebratedMilestones.add(m);
      showMilestone(m);
      break;
    }
  }
}

function showMilestone(n) {
  const overlay = document.getElementById('milestone-overlay');
  document.getElementById('milestone-text').textContent =
    formatNumber(n) + ' KICKS!';
  document.getElementById('milestone-dollars').textContent =
    '$' + formatNumber(n) + ' Raised!';
  overlay.classList.remove('hidden');
  setTimeout(() => overlay.classList.add('hidden'), 4000);
}

function registerKick() {
  kickCount++;
  kickTimestamps.push(Date.now());
  updateDisplay();
  showKickFlash();
  checkMilestone();

  // Sync to server
  fetch('/api/kicks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ count: kickCount })
  }).catch(() => {}); // silent fail — local count is primary
}

// --- Kick Detection ---
// Uses a state machine with hysteresis:
//   ready -> kicked (angle exceeds kickThreshold)
//   kicked -> recovering (cooldown elapsed)
//   recovering -> ready (angle drops below resetThreshold)
// This prevents double-counting and requires a full kick-return cycle.

function checkLeg(leg, angle, now) {
  if (leg.phase === 'ready' && angle > kickThreshold) {
    // Leg extended past threshold — count it
    leg.phase = 'kicked';
    leg.lastKickTime = now;
    registerKick();
  } else if (leg.phase === 'kicked' && (now - leg.lastKickTime) > cooldownMs) {
    // Cooldown elapsed, wait for leg to return
    leg.phase = 'recovering';
  } else if (leg.phase === 'recovering' && angle < resetThreshold) {
    // Leg returned to resting position — ready for next kick
    leg.phase = 'ready';
  }
}

function detectKicks(landmarks) {
  if (!isCounting) return;

  // MediaPipe Pose landmarks:
  // 23=left_hip, 25=left_knee, 27=left_ankle
  // 24=right_hip, 26=right_knee, 28=right_ankle
  const lHip = landmarks[23], lKnee = landmarks[25], lAnkle = landmarks[27];
  const rHip = landmarks[24], rKnee = landmarks[26], rAnkle = landmarks[28];

  const now = Date.now();

  // Left leg — require all 3 joints visible with high confidence
  if (lHip && lKnee && lAnkle &&
      lHip.visibility > minVisibility &&
      lKnee.visibility > minVisibility &&
      lAnkle.visibility > minVisibility) {
    const leftAngle = calcAngle(lHip, lKnee, lAnkle);
    leftAngleEl.textContent = Math.round(leftAngle) + '°';
    checkLeg(legs.left, leftAngle, now);
  }

  // Right leg
  if (rHip && rKnee && rAnkle &&
      rHip.visibility > minVisibility &&
      rKnee.visibility > minVisibility &&
      rAnkle.visibility > minVisibility) {
    const rightAngle = calcAngle(rHip, rKnee, rAnkle);
    rightAngleEl.textContent = Math.round(rightAngle) + '°';
    checkLeg(legs.right, rightAngle, now);
  }
}

// --- MediaPipe Pose callback ---
function onPoseResults(results) {
  // FPS
  frameCount++;
  const now = performance.now();
  if (now - lastFpsTime >= 1000) {
    fpsEl.textContent = frameCount;
    frameCount = 0;
    lastFpsTime = now;
  }

  // Draw
  canvasEl.width = canvasEl.clientWidth;
  canvasEl.height = canvasEl.clientHeight;
  ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);

  if (results.poseLandmarks) {
    // Draw skeleton
    drawConnectors(ctx, results.poseLandmarks, POSE_CONNECTIONS, {
      color: 'rgba(255, 255, 255, 0.3)',
      lineWidth: 2,
      visibilityMin: 0.5
    });

    // Highlight legs
    const legConnections = [
      [23, 25], [25, 27], [27, 29], [27, 31], // left leg
      [24, 26], [26, 28], [28, 30], [28, 32]  // right leg
    ];

    for (const [i, j] of legConnections) {
      const a = results.poseLandmarks[i];
      const b = results.poseLandmarks[j];
      if (a && b && a.visibility > 0.5 && b.visibility > 0.5) {
        ctx.beginPath();
        ctx.moveTo(a.x * canvasEl.width, a.y * canvasEl.height);
        ctx.lineTo(b.x * canvasEl.width, b.y * canvasEl.height);
        ctx.strokeStyle = '#ff6b35';
        ctx.lineWidth = 4;
        ctx.stroke();
      }
    }

    // Draw key joints
    const keyJoints = [23, 24, 25, 26, 27, 28];
    for (const idx of keyJoints) {
      const lm = results.poseLandmarks[idx];
      if (lm && lm.visibility > 0.5) {
        ctx.beginPath();
        ctx.arc(lm.x * canvasEl.width, lm.y * canvasEl.height, 6, 0, 2 * Math.PI);
        ctx.fillStyle = '#f7c948';
        ctx.fill();
        ctx.strokeStyle = '#ff6b35';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    detectKicks(results.poseLandmarks);
  }
}

// --- Initialize MediaPipe Pose ---
function initPose() {
  pose = new Pose({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`
  });

  pose.setOptions({
    modelComplexity: 1,      // 0=lite, 1=full, 2=heavy
    smoothLandmarks: true,
    enableSegmentation: false,
    minDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5
  });

  pose.onResults(onPoseResults);
}

// --- Camera enumeration ---
const webcamSelect = document.getElementById('webcam-select');

async function enumerateWebcams() {
  // Need a temporary stream to get permission, then enumerate
  try {
    const tempStream = await navigator.mediaDevices.getUserMedia({ video: true });
    tempStream.getTracks().forEach(t => t.stop());
  } catch (err) {
    // Permission denied — we'll still try to enumerate
  }

  const devices = await navigator.mediaDevices.enumerateDevices();
  const videoDevices = devices.filter(d => d.kind === 'videoinput');

  webcamSelect.innerHTML = '';
  videoDevices.forEach((device, i) => {
    const option = document.createElement('option');
    option.value = device.deviceId;
    option.textContent = device.label || `Camera ${i + 1}`;
    webcamSelect.appendChild(option);
  });
}

// Enumerate on page load
enumerateWebcams();
// Re-enumerate when devices change (e.g. plugging in a camera)
navigator.mediaDevices.addEventListener('devicechange', enumerateWebcams);

// --- Camera Sources ---
async function startWebcam() {
  try {
    const selectedId = webcamSelect.value;
    const constraints = {
      video: selectedId
        ? { deviceId: { exact: selectedId }, width: 640, height: 480 }
        : { width: 640, height: 480 }
    };

    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    videoEl.srcObject = stream;
    await videoEl.play();
    placeholderEl.classList.add('hidden');

    // Re-enumerate now that we have permission (labels become available)
    enumerateWebcams();

    // Feed frames to MediaPipe manually instead of using Camera utility
    // (Camera utility ignores device selection and opens its own stream)
    let animId = null;
    let processing = false;

    async function feedFrame() {
      if (!videoEl.srcObject) return; // stopped
      if (!processing && pose && videoEl.readyState >= 2) {
        processing = true;
        await pose.send({ image: videoEl });
        processing = false;
      }
      animId = requestAnimationFrame(feedFrame);
    }

    // Store cancel function so stopCamera can kill the loop
    camera = {
      stop: () => { if (animId) cancelAnimationFrame(animId); }
    };
    feedFrame();
  } catch (err) {
    alert('Camera access denied or unavailable: ' + err.message);
  }
}

function startPtzCamera() {
  const ip = document.getElementById('ptz-ip').value.trim();
  if (!ip) {
    alert('Please enter the PTZ camera IP address');
    return;
  }

  placeholderEl.classList.add('hidden');

  // Create an offscreen image to load snapshots
  const img = new Image();
  img.crossOrigin = 'anonymous';

  ptzInterval = setInterval(async () => {
    try {
      const response = await fetch(`/api/camera-snapshot?ip=${encodeURIComponent(ip)}`);
      if (!response.ok) throw new Error('Snapshot failed');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);

      img.onload = async () => {
        // Draw to a temp canvas for MediaPipe
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = img.naturalWidth;
        tempCanvas.height = img.naturalHeight;
        const tempCtx = tempCanvas.getContext('2d');
        tempCtx.drawImage(img, 0, 0);

        // Also show in the video area
        canvasEl.width = canvasEl.clientWidth;
        canvasEl.height = canvasEl.clientHeight;
        ctx.drawImage(img, 0, 0, canvasEl.width, canvasEl.height);

        if (pose) await pose.send({ image: tempCanvas });
        URL.revokeObjectURL(url);
      };
      img.src = url;
    } catch (err) {
      console.warn('PTZ snapshot error:', err.message);
    }
  }, 200); // ~5 FPS from PTZ snapshots
}

function stopCamera() {
  if (camera) {
    camera.stop();
    camera = null;
  }
  if (ptzInterval) {
    clearInterval(ptzInterval);
    ptzInterval = null;
  }
  if (videoEl.srcObject) {
    videoEl.srcObject.getTracks().forEach(t => t.stop());
    videoEl.srcObject = null;
  }
}

// --- Controls ---
function setSource(source) {
  cameraSource = source;
  document.getElementById('btn-webcam').classList.toggle('active', source === 'webcam');
  document.getElementById('btn-ptz').classList.toggle('active', source === 'ptz');
  document.getElementById('webcam-config').classList.toggle('hidden', source !== 'webcam');
  document.getElementById('ptz-config').classList.toggle('hidden', source !== 'ptz');
}

function startCamera() {
  stopCamera();
  if (!pose) initPose();

  if (cameraSource === 'webcam') {
    startWebcam();
  } else {
    startPtzCamera();
  }

  document.getElementById('btn-toggle-counting').disabled = false;
  document.getElementById('btn-start-camera').textContent = 'Restart Camera';
}

function toggleCounting() {
  isCounting = !isCounting;
  const btn = document.getElementById('btn-toggle-counting');
  btn.textContent = isCounting ? 'Stop Counting' : 'Start Counting';
  btn.classList.toggle('counting', isCounting);
}

function manualKick() {
  registerKick();
}

function resetCount() {
  if (confirm('Reset kick count to 0?')) {
    kickCount = 0;
    kickTimestamps.length = 0;
    celebratedMilestones.clear();
    legs.left.phase = 'ready';
    legs.right.phase = 'ready';
    updateDisplay();
    fetch('/api/reset', { method: 'POST' }).catch(() => {});
  }
}

function updateThreshold(val) {
  kickThreshold = parseInt(val);
  document.getElementById('threshold-value').textContent = val;
}

function updateReset(val) {
  resetThreshold = parseInt(val);
  document.getElementById('reset-value').textContent = val;
}

function updateCooldown(val) {
  cooldownMs = parseInt(val);
  document.getElementById('cooldown-value').textContent = val;
}

// --- Init ---
// Load saved state from server
fetch('/api/state')
  .then(r => r.json())
  .then(state => {
    if (state.count > 0) {
      kickCount = state.count;
      // Mark milestones already passed
      for (const m of MILESTONES) {
        if (kickCount >= m) celebratedMilestones.add(m);
      }
      updateDisplay();
    }
  })
  .catch(() => {});

updateDisplay();
