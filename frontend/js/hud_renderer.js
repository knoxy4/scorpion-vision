/**
 * @file hud_renderer.js
 * @description Tactical v2.0 canvas renderers:
 *  - Main 478-landmark Face Mesh, 3D pose reticle, rPPG ROI & Emotion tag overlay
 *  - Blade-Runner Zoomed "VK Eye-Cam" Iris PIP renderer
 *  - Live 4-Channel Question-Stamped Rolling Polygraph Strip Chart
 *  - Live PPG Pulse Waveform + Live Cardiac FFT Power Spectrum (45-165 BPM)
 *  - Live 2D Eye-Gaze Radar Scope with fading vector trail
 */

const POSE_LINKS = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
];

/** Draw main tactical video HUD overlays. */
export function renderHudOverlay(canvas, video, analysis, opts) {
  const cw = video.videoWidth || 640;
  const ch = video.videoHeight || 360;
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, cw, ch);

  const accent = opts.stressIndex >= 65 ? '#f43f5e' : opts.stressIndex >= 38 ? '#f59e0b' : '#ff8c1a';

  if (analysis.face?.faceLandmarks?.length) {
    const lm = analysis.face.faceLandmarks[0];
    if (opts.showMesh) {
      ctx.fillStyle = 'rgba(34, 211, 238, 0.42)';
      for (let i = 0; i < lm.length; i += 3) {
        ctx.fillRect(lm[i].x * cw - 1, lm[i].y * ch - 1, 2, 2);
      }
      let minX = 1, maxX = 0, minY = 1, maxY = 0;
      for (const p of lm) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      drawTargetCorners(ctx, minX * cw - 8, minY * ch - 8, (maxX - minX) * cw + 16, (maxY - minY) * ch + 16, accent);
      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.fillStyle = accent;
      const topLbl = `LOCKED // ${opts.bpm ? `${opts.bpm} BPM` : 'SYNCING'} // ${opts.affectLabel} // IDX ${opts.stressIndex.toFixed(0)}`;
      ctx.fillText(topLbl, Math.max(8, minX * cw - 8), Math.max(16, minY * ch - 14));
    }

    if (opts.showRoi && analysis.roiBoxes?.length) {
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      for (const b of analysis.roiBoxes) {
        ctx.strokeRect(b.x * cw, b.y * ch, b.w * cw, b.h * ch);
      }
      ctx.setLineDash([]);
    }

    if (opts.showGaze && lm[468] && lm[473]) {
      for (const irisIdx of [468, 473]) {
        const p = lm[irisIdx];
        const ix = p.x * cw;
        const iy = p.y * ch;
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(ix, iy, 6, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(ix, iy); ctx.lineTo(ix + analysis.gazeX * 38, iy - analysis.gazeY * 38); ctx.stroke();
      }
    }
  }

  if (opts.mode === 'pose' && analysis.pose?.landmarks?.length) {
    const pts = analysis.pose.landmarks[0];
    ctx.strokeStyle = '#ff8c1a';
    ctx.lineWidth = 2.5;
    for (const [a, b] of POSE_LINKS) {
      if (!pts[a] || !pts[b]) continue;
      ctx.beginPath(); ctx.moveTo(pts[a].x * cw, pts[a].y * ch); ctx.lineTo(pts[b].x * cw, pts[b].y * ch); ctx.stroke();
    }
    ctx.fillStyle = '#22d3ee';
    for (const idx of [0, 11, 12, 13, 14, 15, 16]) {
      ctx.beginPath(); ctx.arc(pts[idx].x * cw, pts[idx].y * ch, 4, 0, Math.PI * 2); ctx.fill();
    }
  }

  if (opts.mode === 'terminator' && analysis.objects?.detections?.length) {
    ctx.font = '700 12px "JetBrains Mono", monospace';
    for (const det of analysis.objects.detections) {
      const bb = det.boundingBox;
      const cat = det.categories[0];
      const pct = Math.round((cat?.score || 0) * 100);
      drawTargetCorners(ctx, bb.originX, bb.originY, bb.width, bb.height, '#22d3ee');
      ctx.fillStyle = 'rgba(6, 10, 18, 0.78)';
      const tag = `${(cat?.categoryName || 'OBJ').toUpperCase()} ${pct}%`;
      ctx.fillRect(bb.originX, Math.max(0, bb.originY - 20), ctx.measureText(tag).width + 10, 18);
      ctx.fillStyle = '#22d3ee';
      ctx.fillText(tag, bb.originX + 5, Math.max(13, bb.originY - 7));
    }
  }
}

/** Render Blade Runner Zoomed-In Eye/Iris Monitor PIP directly from the video stream. */
export function renderEyeCam(canvas, video, lm, gazeX, gazeY) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  if (!lm || !lm[33] || !lm[263] || video.readyState < 2) return;

  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const minX = Math.min(lm[33].x, lm[263].x) * vw;
  const maxX = Math.max(lm[33].x, lm[263].x) * vw;
  const midY = 0.5 * (lm[33].y + lm[263].y) * vh;
  const spanW = Math.max(60, (maxX - minX) * 1.42);
  const spanH = spanW * (h / w);
  const sx = Math.max(0, Math.min(vw - spanW, (minX + maxX) * 0.5 - spanW * 0.5));
  const sy = Math.max(0, Math.min(vh - spanH, midY - spanH * 0.52));

  ctx.drawImage(video, sx, sy, spanW, spanH, 0, 0, w, h);

  // Subtle green/cyan CRT scanline & iris crosshair overlay
  ctx.fillStyle = 'rgba(34, 211, 238, 0.08)';
  for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);

  if (lm[468] && lm[473]) {
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 1.4;
    for (const idx of [468, 473]) {
      const ix = ((lm[idx].x * vw - sx) / spanW) * w;
      const iy = ((lm[idx].y * vh - sy) / spanH) * h;
      ctx.beginPath(); ctx.arc(ix, iy, 9, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ix, iy); ctx.lineTo(ix + gazeX * 22, iy - gazeY * 22); ctx.stroke();
    }
  }
}

/** Render live 4-channel rolling polygraph strip chart with stamped question lines. */
export function renderPolygraphStrip(canvas, history, markers) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Polygraph ruled paper grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 42) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  for (let y = 24; y < h; y += 24) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }

  if (history.length < 2) return;
  const n = history.length;

  // Draw stamped question markers as vertical amber/blue lines
  ctx.font = '700 10px "JetBrains Mono", monospace';
  for (const mk of markers) {
    const pos = mk.idx;
    if (pos < 0 || pos >= n) continue;
    const x = (pos / Math.max(1, n - 1)) * w;
    ctx.strokeStyle = mk.kind === 'CONTROL' ? 'rgba(34, 211, 238, 0.7)' : 'rgba(244, 63, 94, 0.85)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = mk.kind === 'CONTROL' ? '#67e8f9' : '#fda4af';
    ctx.fillText(mk.tag, Math.min(w - 34, x + 3), 12);
  }

  const drawChannel = (getter, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x = (i / Math.max(1, n - 1)) * w;
      const v = Math.max(0, Math.min(1, getter(history[i])));
      const y = h - 8 - v * (h - 22);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  };

  drawChannel((p) => p.bpmNorm, '#22d3ee');
  drawChannel((p) => p.stressNorm, '#ff8c1a');
  drawChannel((p) => p.tensionNorm, '#e879f9');
  drawChannel((p) => p.voiceNorm, '#10b981');
}

/** Render normalized POS+CHROM heartbeat waveform. */
export function renderPulseWaveform(canvas, wave, dualLock) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.11)';
  for (let y = 18; y < h; y += 18) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }

  if (!wave || wave.length < 2) {
    ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillText('LOCKING DUAL POS+CHROM PULSE (HOLD STEADY 4s)...', 12, h / 2 + 4);
    return;
  }

  ctx.strokeStyle = dualLock ? '#22d3ee' : '#ff8c1a';
  ctx.lineWidth = 2.1;
  ctx.shadowColor = ctx.strokeStyle;
  ctx.shadowBlur = 7;
  ctx.beginPath();
  const mid = h / 2;
  const scaleY = h * 0.16;
  for (let i = 0; i < wave.length; i++) {
    const x = (i / (wave.length - 1)) * w;
    const y = mid - wave[i] * scaleY;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.shadowBlur = 0;
}

/** Render live 48-bin Cardiac FFT Power Spectrum (45..165 BPM). */
export function renderCardiacSpectrum(canvas, bins, peakBpm) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  if (!bins || !bins.length) {
    ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillText('FFT SPECTRUM STANDBY...', 14, h / 2 + 4);
    return;
  }

  const bw = w / bins.length;
  for (let i = 0; i < bins.length; i++) {
    const bh = Math.max(2, bins[i] * (h - 22));
    const isPeak = bins[i] > 0.88;
    ctx.fillStyle = isPeak ? '#22d3ee' : 'rgba(255, 140, 26, 0.65)';
    ctx.fillRect(i * bw + 1, h - 14 - bh, Math.max(2, bw - 2), bh);
  }

  ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
  ctx.font = '600 9px "JetBrains Mono", monospace';
  ctx.fillText('45', 4, h - 3);
  ctx.fillText('105 BPM', w * 0.44, h - 3);
  ctx.fillText('165', w - 22, h - 3);
  if (peakBpm) {
    ctx.fillStyle = '#67e8f9';
    ctx.fillText(`PK ${peakBpm}`, w - 66, 12);
  }
}

/** Render live 2D Eye-Gaze Radar Scope with fading vector trail. */
export function renderGazeRadar(canvas, trail) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  const cx = w / 2;
  const cy = h / 2;
  ctx.clearRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.lineWidth = 1;
  for (const r of [18, 36, 54]) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke(); }
  ctx.beginPath(); ctx.moveTo(cx, 4); ctx.lineTo(cx, h - 4); ctx.moveTo(4, cy); ctx.lineTo(w - 4, cy); ctx.stroke();

  if (!trail.length) return;
  for (let i = 0; i < trail.length; i++) {
    const p = trail[i];
    const alpha = ((i + 1) / trail.length) * 0.85;
    const gx = cx + Math.max(-1, Math.min(1, p.x)) * 50;
    const gy = cy - Math.max(-1, Math.min(1, p.y)) * 50;
    ctx.fillStyle = i === trail.length - 1 ? '#22d3ee' : `rgba(255, 140, 26, ${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(gx, gy, i === trail.length - 1 ? 4.5 : 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawTargetCorners(ctx, x, y, w, h, color) {
  const c = Math.min(18, Math.max(8, Math.min(w, h) * 0.18));
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y + c); ctx.lineTo(x, y); ctx.lineTo(x + c, y);
  ctx.moveTo(x + w - c, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + c);
  ctx.moveTo(x, y + h - c); ctx.lineTo(x, y + h); ctx.lineTo(x + c, y + h);
  ctx.moveTo(x + w - c, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - c);
  ctx.stroke();
}
