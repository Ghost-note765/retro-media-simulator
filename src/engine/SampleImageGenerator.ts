/**
 * Deterministic procedural test image & animated demo video generator
 * (100% local Canvas 2D, zero AI, zero network).
 */
export type SamplePatternId = 'retro_calibration' | 'pixel_arcade' | 'motion_demo';

export function generateSampleCanvas(
  pattern: SamplePatternId = 'retro_calibration',
  width = 640,
  height = 480
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D Canvas 不可用。');
  ctx.imageSmoothingEnabled = false;

  if (pattern === 'pixel_arcade') {
    drawPixelArcadeScene(ctx, width, height);
  } else if (pattern === 'motion_demo') {
    renderMotionDemoFrame(canvas, 0);
  } else {
    drawCalibrationScene(ctx, width, height);
  }
  return canvas;
}

/**
 * Deterministic 30/60fps motion scene for verifying TemporalRingBuffer:
 * - Fast horizontal moving white bar (clearly reveals 480i interlace comb teeth & GBA LCD ghosting)
 * - Bouncing retro sprite + scrolling sky/grid
 * - Frame-accurate OSD timecode (clearly reveals hard step-frame cadence)
 */
export function renderMotionDemoFrame(canvas: HTMLCanvasElement, timeSec: number): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.imageSmoothingEnabled = false;

  // Sky
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.62);
  sky.addColorStop(0, '#0a1226');
  sky.addColorStop(0.55, '#1d3c6a');
  sky.addColorStop(1, '#d8704a');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h * 0.62);

  // Drifting glowing sun (tests Tokako & Anime Blue Glow)
  const sunX = w * 0.5 + Math.sin(timeSec * 0.85) * 140;
  const sunY = h * 0.28 + Math.cos(timeSec * 1.1) * 18;
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 64);
  sunGrad.addColorStop(0, '#ffffff');
  sunGrad.addColorStop(0.45, '#d8f4ff');
  sunGrad.addColorStop(0.85, '#ff8e4a');
  sunGrad.addColorStop(1, 'rgba(255, 142, 74, 0)');
  ctx.fillStyle = sunGrad;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 64, 0, Math.PI * 2);
  ctx.fill();

  // Scrolling ground grid
  ctx.fillStyle = '#0f141e';
  ctx.fillRect(0, h * 0.62, w, h * 0.38);
  ctx.strokeStyle = '#38d9c0';
  ctx.lineWidth = 1.5;
  const scrollZ = (timeSec * 1.2) % 1;
  for (let i = 0; i <= 10; i++) {
    const t = ((i + scrollZ) / 11);
    const y = Math.round(h * 0.62 + t * t * h * 0.38) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  for (let i = -8; i <= 8; i++) {
    ctx.beginPath();
    ctx.moveTo(w * 0.5 + i * 24, h * 0.62);
    ctx.lineTo(w * 0.5 + i * 115, h);
    ctx.stroke();
  }

  // High-speed horizontal sweep bar (ultimate 480i interlace & LCD ghosting test!)
  const sweepX = Math.round(((timeSec * 280) % (w + 90)) - 45);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(sweepX, 110, 26, 210);
  ctx.fillStyle = '#ff3366';
  ctx.fillRect(sweepX + 26, 110, 14, 210);
  ctx.fillStyle = '#00e5ff';
  ctx.fillRect(sweepX - 14, 110, 14, 210);

  // Orbiting high-contrast pixel cube
  const bx = Math.round(w * 0.5 + Math.cos(timeSec * 3.2) * 185);
  const by = Math.round(h * 0.52 + Math.sin(timeSec * 6.4) * 52);
  ctx.fillStyle = '#ffe14d';
  ctx.fillRect(bx - 22, by - 22, 44, 44);
  ctx.fillStyle = '#111622';
  ctx.fillRect(bx - 12, by - 12, 24, 24);
  ctx.fillStyle = '#38d9c0';
  ctx.fillRect(bx - 5, by - 5, 10, 10);

  // Top-left compact color bars
  const bars = ['#e6e6e6', '#e6e622', '#22e6e6', '#22e622', '#e622e6', '#e62222', '#2222e6'];
  bars.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(18 + i * 22, 18, 22, 54);
  });

  // Live camcorder timecode OSD (shows exact step-frame holds!)
  const mins = Math.floor(timeSec / 60);
  const secs = Math.floor(timeSec % 60);
  const frames = Math.floor((timeSec * 30) % 30);
  const tc = `REC 00:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fillRect(w - 236, h - 62, 216, 44);
  ctx.strokeStyle = '#ff595e';
  ctx.strokeRect(w - 235.5, h - 61.5, 215, 43);
  ctx.fillStyle = '#ff595e';
  ctx.beginPath();
  ctx.arc(w - 220, h - 40, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 16px monospace';
  ctx.fillText(tc, w - 206, h - 34);
}

function drawCalibrationScene(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.62);
  sky.addColorStop(0, '#0a1428');
  sky.addColorStop(0.45, '#1d3c6a');
  sky.addColorStop(0.82, '#c85a48');
  sky.addColorStop(1, '#f4b56a');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h * 0.62);

  const sunX = Math.round(w * 0.72);
  const sunY = Math.round(h * 0.34);
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 72);
  sunGrad.addColorStop(0, '#ffffff');
  sunGrad.addColorStop(0.45, '#ffe89c');
  sunGrad.addColorStop(0.85, '#ff7340');
  sunGrad.addColorStop(1, 'rgba(255, 115, 64, 0)');
  ctx.fillStyle = sunGrad;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 72, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#182438';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.62);
  ctx.lineTo(w * 0.16, h * 0.40);
  ctx.lineTo(w * 0.34, h * 0.56);
  ctx.lineTo(w * 0.52, h * 0.36);
  ctx.lineTo(w * 0.70, h * 0.55);
  ctx.lineTo(w * 0.88, h * 0.43);
  ctx.lineTo(w, h * 0.58);
  ctx.lineTo(w, h * 0.62);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#101520';
  ctx.fillRect(0, h * 0.62, w, h * 0.38);
  ctx.strokeStyle = '#38d9c0';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const y = Math.round(h * 0.62 + t * t * h * 0.38) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  for (let i = -8; i <= 8; i++) {
    ctx.beginPath();
    ctx.moveTo(w * 0.5 + i * 24, h * 0.62);
    ctx.lineTo(w * 0.5 + i * 110, h);
    ctx.stroke();
  }

  const bars = ['#e6e6e6', '#e6e622', '#22e6e6', '#22e622', '#e622e6', '#e62222', '#2222e6'];
  const barX = 24;
  const barY = 24;
  const barW = 28;
  const barH = 88;
  bars.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(barX + i * barW, barY, barW, barH);
  });
  ctx.strokeStyle = '#ffffff';
  ctx.strokeRect(barX - 0.5, barY - 0.5, bars.length * barW + 1, barH + 1);

  const rampY = barY + barH + 10;
  for (let i = 0; i < 16; i++) {
    const v = Math.round((i / 15) * 255);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(barX + i * 12, rampY, 12, 20);
  }

  const cbX = 24;
  const cbY = h - 128;
  ctx.fillStyle = '#000000';
  ctx.fillRect(cbX - 2, cbY - 2, 108, 108);
  for (let y = 0; y < 52; y += 2) {
    for (let x = 0; x < 52; x += 2) {
      ctx.fillStyle = ((x / 2 + y / 2) % 2 === 0) ? '#ffffff' : '#111111';
      ctx.fillRect(cbX + x, cbY + y, 2, 2);
    }
  }
  for (let y = 0; y < 52; y += 4) {
    for (let x = 0; x < 52; x += 4) {
      ctx.fillStyle = ((x / 4 + y / 4) % 2 === 0) ? '#ff3366' : '#00e5ff';
      ctx.fillRect(cbX + 52 + x, cbY + y, 4, 4);
    }
  }
  for (let i = 0; i < 52; i += 2) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cbX + i, cbY + 52, 1, 52);
    ctx.fillRect(cbX + 52, cbY + 52 + i, 52, 1);
  }

  ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
  ctx.fillRect(w - 224, h - 72, 200, 50);
  ctx.strokeStyle = '#ff9f1c';
  ctx.strokeRect(w - 223.5, h - 71.5, 199, 49);
  ctx.fillStyle = '#ffbf47';
  ctx.font = 'bold 16px monospace';
  ctx.fillText('2003.08.15  19:42', w - 210, h - 48);
  ctx.fillStyle = '#8ef9f3';
  ctx.font = '12px monospace';
  ctx.fillText('SP 00:14:28  640x480', w - 210, h - 30);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 15px monospace';
  ctx.fillText('RETRO SIM TEST CARD', w - 210, 38);
  ctx.fillStyle = '#b9d6ff';
  ctx.font = '12px monospace';
  ctx.fillText('1995-2010 SIGNAL BENCH', w - 210, 56);
}

function drawPixelArcadeScene(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const pw = 160;
  const ph = 120;
  const off = document.createElement('canvas');
  off.width = pw;
  off.height = ph;
  const p = off.getContext('2d')!;
  p.imageSmoothingEnabled = false;

  const bands = ['#161838', '#222b5c', '#324885', '#4c73b0', '#7ca8d6', '#ffd29d'];
  bands.forEach((col, i) => {
    p.fillStyle = col;
    p.fillRect(0, i * 14, pw, 14);
  });

  p.fillStyle = '#fff5e4';
  const drawCloud = (cx: number, cy: number) => {
    p.fillRect(cx, cy, 24, 6);
    p.fillRect(cx + 4, cy - 4, 14, 4);
    p.fillRect(cx + 8, cy - 6, 8, 2);
  };
  drawCloud(18, 22);
  drawCloud(102, 16);

  const bCols = ['#1f294d', '#293766', '#18203d'];
  for (let x = 0; x < pw; x += 16) {
    const bh = 20 + ((x * 7) % 34);
    p.fillStyle = bCols[(x / 16) % bCols.length];
    p.fillRect(x, 84 - bh, 14, bh);
    p.fillStyle = '#ffe169';
    for (let wy = 84 - bh + 3; wy < 80; wy += 5) {
      for (let wx = x + 2; wx < x + 11; wx += 4) {
        if ((wx + wy) % 3 !== 0) p.fillRect(wx, wy, 2, 2);
      }
    }
  }

  p.fillStyle = '#38a149';
  p.fillRect(0, 84, pw, 6);
  p.fillStyle = '#257038';
  p.fillRect(0, 90, pw, 4);
  p.fillStyle = '#9c4b2b';
  p.fillRect(0, 94, pw, 26);
  p.fillStyle = '#6e311c';
  for (let y = 94; y < ph; y += 8) {
    p.fillRect(0, y, pw, 1);
    const offset = ((y - 94) / 8) % 2 === 0 ? 0 : 8;
    for (let x = offset; x < pw; x += 16) {
      p.fillRect(x, y, 1, 8);
    }
  }

  const sx = 68;
  const sy = 64;
  p.fillStyle = '#e62e3d';
  p.fillRect(sx + 2, sy, 12, 4);
  p.fillRect(sx, sy + 2, 16, 2);
  p.fillStyle = '#ffd1a3';
  p.fillRect(sx + 2, sy + 4, 12, 6);
  p.fillStyle = '#141414';
  p.fillRect(sx + 5, sy + 6, 2, 2);
  p.fillRect(sx + 10, sy + 6, 2, 2);
  p.fillStyle = '#00c2d1';
  p.fillRect(sx + 2, sy + 10, 12, 6);
  p.fillStyle = '#29489e';
  p.fillRect(sx + 3, sy + 16, 4, 4);
  p.fillRect(sx + 9, sy + 16, 4, 4);

  p.fillStyle = '#ff385c';
  for (let i = 0; i < 3; i++) {
    const hx = 8 + i * 10;
    p.fillRect(hx + 1, 6, 2, 2);
    p.fillRect(hx + 5, 6, 2, 2);
    p.fillRect(hx, 8, 8, 3);
    p.fillRect(hx + 1, 11, 6, 2);
    p.fillRect(hx + 3, 13, 2, 1);
  }

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, 0, 0, w, h);
}
