/**
 * @file vision_engine.js
 * @description Local GPU MediaPipe Vision Tasks engine providing:
 *  - 478 3D Facial Landmarks + 52 ARKit FACS Blendshapes
 *  - Exact 3D Head-Pose Euler Angles (Yaw, Pitch, Roll degrees) from 4x4 transformation matrix
 *  - Forehead + Left/Right Cheek skin ROI RGB sampler for Dual POS+CHROM rPPG
 *  - 33-Point Body-Language PoseLandmarker & EfficientDet Terminator ObjectDetector
 */

const MEDIAPIPE_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18';
const MODEL_BASE = 'https://storage.googleapis.com/mediapipe-models';

export class ScorpionVisionEngine {
  constructor() {
    this.ready = false;
    this.faceLandmarker = null;
    this.poseLandmarker = null;
    this.objectDetector = null;
    this._roiCanvas = document.createElement('canvas');
    this._roiCanvas.width = 160;
    this._roiCanvas.height = 120;
    this._roiCtx = this._roiCanvas.getContext('2d', { willReadFrequently: true });
    this._prevPose = null;
  }

  /** @param {(msg: string) => void} [onProgress] */
  async init(onProgress) {
    if (this.ready) return;
    onProgress?.('Loading MediaPipe GPU WASM runtime...');
    const visionMod = await import(`${MEDIAPIPE_CDN}/vision_bundle.mjs`);
    this._visionMod = visionMod;
    this._fileset = await visionMod.FilesetResolver.forVisionTasks(`${MEDIAPIPE_CDN}/wasm`);

    onProgress?.('Loading 478-Landmark Face + 52 FACS Blendshapes model...');
    this.faceLandmarker = await visionMod.FaceLandmarker.createFromOptions(this._fileset, {
      baseOptions: {
        modelAssetPath: `${MODEL_BASE}/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
    this.ready = true;
  }

  async ensurePose() {
    if (this.poseLandmarker || !this._visionMod) return;
    this.poseLandmarker = await this._visionMod.PoseLandmarker.createFromOptions(this._fileset, {
      baseOptions: {
        modelAssetPath: `${MODEL_BASE}/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`,
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numPoses: 1,
    });
  }

  async ensureObjects() {
    if (this.objectDetector || !this._visionMod) return;
    this.objectDetector = await this._visionMod.ObjectDetector.createFromOptions(this._fileset, {
      baseOptions: {
        modelAssetPath: `${MODEL_BASE}/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite`,
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      scoreThreshold: 0.42,
      maxResults: 10,
    });
  }

  /**
   * Analyze a single frame and return landmarks, FACS blendshapes, 3D head Euler angles & skin RGB.
   * @param {HTMLVideoElement} video
   * @param {number} tsMs
   * @param {'voight'|'eulerian'|'pose'|'terminator'|'oracle'} mode
   */
  analyzeFrame(video, tsMs, mode) {
    const out = {
      face: null,
      pose: null,
      objects: null,
      skinRgb: null,
      roiBoxes: [],
      blendshapes: {},
      gazeX: 0,
      gazeY: 0,
      headYaw: 0,
      headPitch: 0,
      headRoll: 0,
      blinkActive: false,
      bodyFidget: 0,
      handToFace: false,
    };

    if (!this.ready || video.readyState < 2) return out;

    if (this.faceLandmarker && (mode === 'voight' || mode === 'pose' || mode === 'oracle')) {
      const fRes = this.faceLandmarker.detectForVideo(video, tsMs);
      out.face = fRes;
      if (mode !== 'oracle' && fRes?.faceLandmarks?.length) {
        const lm = fRes.faceLandmarks[0];
        const sampled = this._sampleSkinRgb(video, lm);
        out.skinRgb = sampled.rgb;
        out.roiBoxes = sampled.boxes;
      }
      if (fRes?.facialTransformationMatrixes?.length) {
        const m = fRes.facialTransformationMatrixes[0].data;
        // Column-major 4x4 rotation block -> Euler Yaw / Pitch / Roll in degrees
        const r00 = m[0], r10 = m[1], r20 = m[2];
        const r21 = m[6], r22 = m[10];
        const sy = Math.hypot(r00, r10);
        out.headPitch = Number((Math.atan2(r21, r22) * (180 / Math.PI)).toFixed(1));
        out.headYaw = Number((Math.atan2(-r20, sy) * (180 / Math.PI)).toFixed(1));
        out.headRoll = Number((Math.atan2(r10, r00) * (180 / Math.PI)).toFixed(1));
      }
      if (fRes?.faceBlendshapes?.length) {
        for (const cat of fRes.faceBlendshapes[0].categories) {
          out.blendshapes[cat.categoryName] = cat.score;
        }
        const b = out.blendshapes;
        out.blinkActive = 0.5 * ((b.eyeBlinkLeft || 0) + (b.eyeBlinkRight || 0)) > 0.46;
        out.gazeX = Number(
          (
            0.5 * ((b.eyeLookOutLeft || 0) + (b.eyeLookInRight || 0)) -
            0.5 * ((b.eyeLookInLeft || 0) + (b.eyeLookOutRight || 0))
          ).toFixed(3)
        );
        out.gazeY = Number(
          (
            0.5 * ((b.eyeLookUpLeft || 0) + (b.eyeLookUpRight || 0)) -
            0.5 * ((b.eyeLookDownLeft || 0) + (b.eyeLookDownRight || 0))
          ).toFixed(3)
        );
      }
    }

    if (mode === 'pose' && this.poseLandmarker) {
      const pRes = this.poseLandmarker.detectForVideo(video, tsMs);
      out.pose = pRes;
      if (pRes?.landmarks?.length) {
        const pts = pRes.landmarks[0];
        if (this._prevPose && this._prevPose.length === pts.length) {
          let move = 0;
          for (const idx of [11, 12, 13, 14, 15, 16]) {
            move += Math.hypot(pts[idx].x - this._prevPose[idx].x, pts[idx].y - this._prevPose[idx].y);
          }
          out.bodyFidget = Math.min(1, move * 4.5);
        }
        this._prevPose = pts.map((p) => ({ x: p.x, y: p.y }));
        const nose = pts[0], lW = pts[15], rW = pts[16];
        out.handToFace =
          Math.hypot(lW.x - nose.x, lW.y - nose.y) < 0.17 ||
          Math.hypot(rW.x - nose.x, rW.y - nose.y) < 0.17;
      }
    }

    if (mode === 'terminator' && this.objectDetector) {
      out.objects = this.objectDetector.detectForVideo(video, tsMs);
    }

    return out;
  }

  _sampleSkinRgb(video, lm) {
    const rw = this._roiCanvas.width;
    const rh = this._roiCanvas.height;
    this._roiCtx.drawImage(video, 0, 0, rw, rh);

    const anchors = [
      { idx: 151, w: 0.075, h: 0.045 },
      { idx: 50, w: 0.055, h: 0.045 },
      { idx: 280, w: 0.055, h: 0.045 },
    ];

    let rSum = 0, gSum = 0, bSum = 0, count = 0;
    const boxes = [];

    for (const a of anchors) {
      const pt = lm[a.idx];
      if (!pt) continue;
      const bx = Math.max(0, Math.min(1 - a.w, pt.x - a.w / 2));
      const by = Math.max(0, Math.min(1 - a.h, pt.y - a.h / 2));
      boxes.push({ x: bx, y: by, w: a.w, h: a.h });

      const px = Math.floor(bx * rw);
      const py = Math.floor(by * rh);
      const pw = Math.max(2, Math.floor(a.w * rw));
      const ph = Math.max(2, Math.floor(a.h * rh));
      const img = this._roiCtx.getImageData(px, py, pw, ph).data;
      for (let i = 0; i < img.length; i += 4) {
        rSum += img[i];
        gSum += img[i + 1];
        bSum += img[i + 2];
        count++;
      }
    }

    if (!count) return { rgb: null, boxes };
    return {
      rgb: {
        r: Number((rSum / count).toFixed(3)),
        g: Number((gSum / count).toFixed(3)),
        b: Number((bSum / count).toFixed(3)),
      },
      boxes,
    };
  }
}
