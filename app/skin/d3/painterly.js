// Hậu kỳ WebGL2 siêu nhẹ 60 FPS (Three.js r170):
// Pass 1: Render scene vào Linear HDR target (giữ 100% độ sắc nét cho standee 2.5D, chữ ô đất & xúc xắc).
// Pass 2: Soft Bloom bán phân giải (1 cặp blur tách H/V siêu nhẹ) + Composite ACES giữ sắc độ,
//         nâng ấm sang trọng và vignette viền ngoài dịu nhẹ tập trung ánh nhìn vào bàn cờ trung tâm.
import * as THREE from 'three';

const LW = 'vec3(0.2126, 0.7152, 0.0722)';

const FS_VS = /* glsl */`
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// Extract vùng sáng HDR + blur ngang 5-tap (tận dụng bilinear GPU) trong cùng 1 pass nửa phân giải
const FS_BLOOM_H = /* glsl */`
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uScene;
uniform vec2 uStep;
uniform float uThr;

vec3 extractBright(vec2 uv) {
  vec3 c = clamp(texture(uScene, uv).rgb, vec3(0.0), vec3(12.0));
  float l = dot(c, ${LW});
  float knee = 0.35;
  float soft = clamp(l - uThr + knee, 0.0, 2.0 * knee);
  soft = (soft * soft) / (4.0 * knee + 1e-4);
  float contrib = max(soft, l - uThr) / max(l, 1e-4);
  return min(c * contrib, vec3(4.5));
}

void main() {
  vec3 acc = extractBright(vUv) * 0.22702703;
  acc += (extractBright(vUv + uStep * 1.38461538) + extractBright(vUv - uStep * 1.38461538)) * 0.31621622;
  acc += (extractBright(vUv + uStep * 3.23076923) + extractBright(vUv - uStep * 3.23076923)) * 0.07027027;
  fragColor = vec4(acc, 1.0);
}`;

// Blur dọc 5-tap hoàn tất bloom mềm mại
const FS_BLOOM_V = /* glsl */`
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uTex;
uniform vec2 uStep;

void main() {
  vec3 acc = texture(uTex, vUv).rgb * 0.22702703;
  acc += (texture(uTex, vUv + uStep * 1.38461538).rgb + texture(uTex, vUv - uStep * 1.38461538).rgb) * 0.31621622;
  acc += (texture(uTex, vUv + uStep * 3.23076923).rgb + texture(uTex, vUv - uStep * 3.23076923).rgb) * 0.07027027;
  fragColor = vec4(acc, 1.0);
}`;

// Composite cuối: ACES hue-preserving + khử răng cưa cạnh HDR theo hướng (bảo toàn chữ & sprite) + luxury warmth grade + vignette + anti-banding dither
const FS_COMPOSITE = /* glsl */`
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec4 uParams;  // x=exposure, y=bloom, z=grade, w=vignette
uniform vec4 uStyle;   // x=warmth, y=satBoost, z=invW, w=invH
uniform vec4 uAa;      // x=edgeMinThr, y=edgeRelThr, z=subpixMax, w=maxBlend
uniform vec4 uMood;    // x=desat (0..1), y=crimson (0..1), z=vigBoost (0..0.7), w=expBoost (-0.5..0.5)
uniform float uSharp;  // 0..1: Contrast Adaptive Sharpening (CAS) chống nhòe sân cờ trên màn hình nhỏ

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

vec3 tonemapHueSafe(vec3 c) {
  vec3 a = aces(c);
  float pk = max(c.r, max(c.g, c.b));
  vec3 h = c * (aces(vec3(pk)).x / max(pk, 1e-5));
  float keep = 0.52 * smoothstep(0.32, 1.55, pk) * (1.0 - 0.65 * smoothstep(8.0, 48.0, pk));
  vec3 o = mix(a, h, keep);
  float po = max(o.r, max(o.g, o.b));
  float roll = clamp(0.38 * smoothstep(0.78, 1.0, po), 0.0, 0.72);
  return mix(o, po * vec3(1.0, 0.975, 0.93), roll);
}

vec3 linearToSrgb(vec3 c) {
  c = max(c, vec3(0.0));
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

float sampleLuma(vec2 uv) {
  vec3 c = clamp(texture(uScene, uv).rgb, vec3(0.0), vec3(16.0)) * uParams.x;
  vec3 t = c / (vec3(1.0) + c);
  return dot(sqrt(max(t, vec3(0.0))), ${LW});
}

vec3 sampleSceneSharp(vec2 uv) {
  vec3 sM = clamp(texture(uScene, uv).rgb, vec3(0.0), vec3(32.0));
  if (uSharp <= 0.001) return sM;
  vec2 inv = uStyle.zw;
  vec3 pM = sqrt(min(sM, vec3(16.0)));
  vec3 pN = sqrt(clamp(texture(uScene, uv + vec2(0.0,  inv.y)).rgb, vec3(0.0), vec3(16.0)));
  vec3 pS = sqrt(clamp(texture(uScene, uv + vec2(0.0, -inv.y)).rgb, vec3(0.0), vec3(16.0)));
  vec3 pE = sqrt(clamp(texture(uScene, uv + vec2( inv.x, 0.0)).rgb, vec3(0.0), vec3(16.0)));
  vec3 pW = sqrt(clamp(texture(uScene, uv + vec2(-inv.x, 0.0)).rgb, vec3(0.0), vec3(16.0)));
  vec3 mn = min(pM, min(min(pN, pS), min(pE, pW)));
  vec3 mx = max(pM, max(max(pN, pS), max(pE, pW)));
  vec3 amp = sqrt(clamp(min(mn, max(vec3(0.0), 1.6 - mx)) / max(mx, vec3(1e-4)), 0.0, 1.0));
  vec3 w = -amp * clamp(uSharp, 0.0, 1.0) * 0.175;
  vec3 pOut = max(vec3(0.0), (pM + (pN + pS + pE + pW) * w) / (1.0 + 4.0 * w));
  return mix(pOut * pOut, sM, step(vec3(16.0), sM));
}

vec3 tonemapPixel(vec2 uv, vec3 bloomAdd) {
  vec3 s = clamp(texture(uScene, uv).rgb, vec3(0.0), vec3(32.0));
  return linearToSrgb(tonemapHueSafe((s + bloomAdd) * uParams.x));
}

// Khử răng cưa hậu-tonemap có chọn lọc theo hướng cạnh (directional FXAA span-only -> mịn mép mái nhà HDR, giữ sắc nét tuyệt đối cho chữ & mặt sân)
vec3 applyEdgeAA(vec2 uv, vec3 bloomAdd) {
  vec2 inv = uStyle.zw;
  vec3 centerG = linearToSrgb(tonemapHueSafe((sampleSceneSharp(uv) + bloomAdd) * uParams.x));
  if (uAa.w <= 0.001) return centerG;

  float lM = sampleLuma(uv);
  float lN = sampleLuma(uv + vec2(0.0,  inv.y));
  float lS = sampleLuma(uv + vec2(0.0, -inv.y));
  float lE = sampleLuma(uv + vec2( inv.x, 0.0));
  float lW = sampleLuma(uv + vec2(-inv.x, 0.0));

  float lMin = min(lM, min(min(lN, lS), min(lE, lW)));
  float lMax = max(lM, max(max(lN, lS), max(lE, lW)));
  float lRange = lMax - lMin;
  if (lRange < max(uAa.x, lMax * uAa.y)) return centerG;

  float lNW = sampleLuma(uv + vec2(-inv.x,  inv.y));
  float lNE = sampleLuma(uv + vec2( inv.x,  inv.y));
  float lSW = sampleLuma(uv + vec2(-inv.x, -inv.y));
  float lSE = sampleLuma(uv + vec2( inv.x, -inv.y));

  float lNS = lN + lS;
  float lEW = lE + lW;
  float edgeH = abs(lNW + lNE - 2.0 * lN) + 2.0 * abs(lW + lE - 2.0 * lM) + abs(lSW + lSE - 2.0 * lS);
  float edgeV = abs(lNW + lSW - 2.0 * lW) + 2.0 * abs(lN + lS - 2.0 * lM) + abs(lNE + lSE - 2.0 * lE);
  bool isHorz = edgeH >= edgeV;

  float l1 = isHorz ? lS : lW;
  float l2 = isHorz ? lN : lE;
  float g1 = abs(l1 - lM);
  float g2 = abs(l2 - lM);
  bool is1Steeper = g1 >= g2;
  float gradScaled = 0.25 * max(g1, g2);

  vec2 stepN = isHorz ? vec2(0.0, is1Steeper ? -inv.y : inv.y)
                      : vec2(is1Steeper ? -inv.x : inv.x, 0.0);
  vec2 stepT = isHorz ? vec2(inv.x, 0.0) : vec2(0.0, inv.y);

  float lLocalAvg = 0.5 * ((is1Steeper ? l1 : l2) + lM);
  vec2 curUv = uv + stepN * 0.5;
  vec2 uvP = curUv + stepT;
  vec2 uvN = curUv - stepT;
  float lEndP = sampleLuma(uvP) - lLocalAvg;
  float lEndN = sampleLuma(uvN) - lLocalAvg;
  bool doneP = abs(lEndP) >= gradScaled;
  bool doneN = abs(lEndN) >= gradScaled;

  for (int i = 0; i < 4; i++) {
    if (doneP && doneN) break;
    if (!doneP) { uvP += stepT; lEndP = sampleLuma(uvP) - lLocalAvg; doneP = abs(lEndP) >= gradScaled; }
    if (!doneN) { uvN -= stepT; lEndN = sampleLuma(uvN) - lLocalAvg; doneN = abs(lEndN) >= gradScaled; }
  }

  float distP = isHorz ? (uvP.x - uv.x) : (uvP.y - uv.y);
  float distN = isHorz ? (uv.x - uvN.x) : (uv.y - uvN.y);
  bool isCloserP = distP < distN;
  float distMin = min(distP, distN);
  float spanLen = max(distP + distN, 1e-5);
  bool lMCenterLower = lM < lLocalAvg;
  bool goodSpan = ((isCloserP ? lEndP : lEndN) < 0.0) != lMCenterLower;
  float edgeOffset = goodSpan ? (0.5 - distMin / spanLen) : 0.0;

  float subpixOffset = 0.0;
  if (uAa.z > 0.001) {
    float lAvg = (2.0 * (lNS + lEW) + (lNW + lNE + lSW + lSE)) / 12.0;
    float sp = clamp(abs(lAvg - lM) / max(lRange, 1e-5), 0.0, 1.0);
    sp = (-2.0 * sp + 3.0) * sp * sp;
    subpixOffset = sp * sp * uAa.z;
  }

  float blend = clamp(max(edgeOffset, subpixOffset), 0.0, uAa.w);
  if (blend <= 0.001) return centerG;
  vec3 neighborG = tonemapPixel(uv + stepN, bloomAdd);
  return mix(centerG, neighborG, blend);
}

vec3 luxuryGrade(vec3 g, float warmth, float satBoost) {
  float l = dot(g, ${LW});
  vec3 sh = vec3(0.95, 0.99, 1.05);
  float warmMask = clamp((g.r - g.b) * 2.0, 0.0, 1.0);
  vec3 hi = mix(vec3(1.0), vec3(1.0 + 0.065 * warmth, 1.0 + 0.01 * warmth, 1.0 - 0.07 * warmth), warmMask);
  vec3 c = g * mix(sh, hi, smoothstep(0.08, 0.72, l));
  c *= l / max(dot(c, ${LW}), 1e-4);
  // S-curve tinh tế giữ nổi khối bàn cờ & tượng nhân vật mà không bệt vùng tối
  c += 0.16 * (c - 0.38) * c * (1.0 - c);
  float l2 = dot(c, ${LW});
  float sat = (1.0 + satBoost + 0.08 * warmMask * warmth) * (1.0 - 0.10 * smoothstep(0.68, 0.96, l2));
  c = mix(vec3(l2), c, sat);
  return clamp(c, 0.0, 1.0);
}

float hashDither(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z) - 0.5;
}

void main() {
  vec3 bloomAdd = texture(uBloom, vUv).rgb * (0.24 * uParams.y);
  vec3 g = applyEdgeAA(vUv, bloomAdd);
  g = mix(g, luxuryGrade(g, uStyle.x, uStyle.y), uParams.z);

  // Cinematic mood grading (bankruptcy cutscene noir/crimson tint, hit flash) — zero extra pass cost
  if (uMood.x > 0.001 || uMood.y > 0.001 || abs(uMood.w) > 0.001) {
    float lum = dot(g, ${LW});
    vec3 noir = vec3(lum * 0.96, lum * 0.94, lum * 1.04);
    g = mix(g, noir, clamp(uMood.x, 0.0, 1.0));
    vec3 crimsonEdge = vec3(1.16, 0.72, 0.78);
    g = mix(g, g * crimsonEdge + vec3(0.08, 0.0, 0.02) * (1.0 - lum), clamp(uMood.y, 0.0, 1.0));
    g *= max(0.2, 1.0 + uMood.w);
  }

  // Vignette viền ngoài êm dịu hướng sự tập trung về bàn cờ trung tâm
  vec2 centered = (vUv - 0.5) * vec2(1.12, 1.02);
  float r = length(centered);
  float vig = 1.0 - clamp(uParams.w + uMood.z, 0.0, 0.92) * smoothstep(0.46 - uMood.z * 0.22, 0.98, r);
  g *= vig;

  // Dither siêu nhỏ khử sọc màu trên nền không gian tối
  g += hashDither(gl_FragCoord.xy) / 255.0;
  fragColor = vec4(clamp(g, 0.0, 1.0), 1.0);
}`;

const PRESETS = {
  luxury: { enabled: true, exposure: 1.12, bloom: 0.78, grade: 0.84, vignette: 0.24, threshold: 0.96, warmth: 0.95, satBoost: 0.08 },
  cosmos: { enabled: true, exposure: 1.14, bloom: 0.92, grade: 0.82, vignette: 0.22, threshold: 0.88, warmth: 0.55, satBoost: 0.10 },
  crisp:  { enabled: true, exposure: 1.10, bloom: 0.55, grade: 0.70, vignette: 0.18, threshold: 1.05, warmth: 0.75, satBoost: 0.05 },
  subtle: { enabled: true, exposure: 1.08, bloom: 0.42, grade: 0.55, vignette: 0.14, threshold: 1.10, warmth: 0.60, satBoost: 0.03 },
  off:    { enabled: false },
};

export function createPainterlyPass(renderer, { isMobile = false } = {}) {
  const state = { ...PRESETS.luxury, strength: 1.0, preset: 'luxury' };

  if (!renderer.capabilities.isWebGL2) {
    state.enabled = false;
    return {
      state,
      enabled: false,
      resize() {},
      setCompact() {},
      setPreset(p) {
        if (typeof p === 'string' && PRESETS[p]) Object.assign(state, PRESETS[p], { preset: p });
        else if (p && typeof p === 'object') Object.assign(state, p);
        state.enabled = false;
      },
      setMood() {},
      resetMood() {},
      render(scene, camera) {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
      },
      dispose() {},
    };
  }

  const gl = renderer.getContext();
  // Ưu tiên EXT_color_buffer_float (chuẩn WebGL2 hỗ trợ RGBA16F + renderbufferStorageMultisample 4x MSAA)
  const hasColorBufFloat = !!gl.getExtension('EXT_color_buffer_float');
  const hasHalfFloat = hasColorBufFloat || !!gl.getExtension('EXT_color_buffer_half_float');
  const maxCap = Math.min(4, renderer.capabilities.maxSamples || 0);
  let rtType = hasHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;
  let msaaSamples = 0;

  if (maxCap >= 2) {
    if (hasColorBufFloat) {
      let best = 0;
      try {
        if (typeof gl.getInternalformatParameter === 'function') {
          const list = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES);
          if (list && list.length) {
            for (let i = 0; i < list.length; i++) {
              if (list[i] <= maxCap && list[i] > best) best = list[i];
            }
          }
        }
      } catch {}
      msaaSamples = best >= 2 ? best : maxCap;
      rtType = THREE.HalfFloatType;
    } else {
      // Nếu GPU không hỗ trợ MSAA trên HalfFloat, ưu tiên 4x MSAA trên RGBA8 để loại bỏ hoàn toàn răng cưa 3D
      rtType = THREE.UnsignedByteType;
      msaaSamples = maxCap;
    }
  }

  const isHdr = rtType === THREE.HalfFloatType;
  state.samples = msaaSamples;
  state.hdr = isHdr;
  if (!isHdr) {
    state.threshold = 0.78;
    state.bloom = 0.52;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(geo, null);
  quad.frustumCulled = false;

  const mkMat = (fragmentShader, uniforms) => new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FS_VS,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
  });

  const mkRT = (w, h, { depth = false, samples = 0 } = {}) => {
    const opts = {
      type: rtType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: depth,
      stencilBuffer: false,
      generateMipmaps: false,
    };
    if (samples > 0) {
      opts.samples = samples;
      opts.resolveDepthBuffer = false;
      opts.resolveStencilBuffer = false;
    }
    return new THREE.WebGLRenderTarget(Math.max(2, w), Math.max(2, h), opts);
  };

  let curW = 0, curH = 0, curQuality = 2, cutsceneFast = false, compactMode = !!isMobile;
  let sceneRT = null, bloomA = null, bloomB = null;
  const zeroBloomTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
  zeroBloomTex.needsUpdate = true;

  // Tắt hoàn toàn subpixMax (0.0) để FXAA không bao giờ làm mờ chữ tiếng Việt & họa tiết ô đất ngay cả khi GPU mobile thiếu MSAA
  const aaHigh = msaaSamples >= 4
    ? new THREE.Vector4(0.055, 0.166, 0.0, 0.45)
    : (msaaSamples >= 2 ? new THREE.Vector4(0.048, 0.145, 0.0, 0.42) : new THREE.Vector4(0.042, 0.13, 0.0, 0.48));
  const aaVec = aaHigh.clone();

  const uBloomH = { uScene: { value: null }, uStep: { value: new THREE.Vector2() }, uThr: { value: state.threshold } };
  const uBloomV = { uTex: { value: null }, uStep: { value: new THREE.Vector2() } };
  const moodCur = new THREE.Vector4(0, 0, 0, 0);
  const moodTgt = new THREE.Vector4(0, 0, 0, 0);
  let lastMoodT = performance.now();
  const uComp = {
    uScene: { value: null },
    uBloom: { value: null },
    uParams: { value: new THREE.Vector4(state.exposure, state.bloom, state.grade, state.vignette) },
    uStyle: { value: new THREE.Vector4(state.warmth, state.satBoost, 1, 1) },
    uAa: { value: aaVec },
    uMood: { value: moodCur },
    uSharp: { value: compactMode ? 0.80 : 0.20 },
  };

  const mBloomH = mkMat(FS_BLOOM_H, uBloomH);
  const mBloomV = mkMat(FS_BLOOM_V, uBloomV);
  const mComp = mkMat(FS_COMPOSITE, uComp);

  function ensureSize(w, h, force = false) {
    w = Math.max(2, w | 0);
    h = Math.max(2, h | 0);
    if (!force && w === curW && h === curH && sceneRT) return;
    sceneRT?.dispose();
    bloomA?.dispose();
    bloomB?.dispose();
    curW = w;
    curH = h;
    // Giữ bloom nửa phân giải (shift = 1) trên mobile/màn nhỏ để tránh quầng bloom 1/4 độ phân giải phủ mờ lên mặt sân cờ
    const shift = (curQuality >= 2 || compactMode || Math.min(w, h) <= 1100) ? 1 : 2;
    const hw = Math.max(2, w >> shift);
    const hh = Math.max(2, h >> shift);
    // Trên mobile ưu tiên DPR Retina 2.25x + 2x MSAA (vừa nét gấp đôi vừa nhẹ băng thông GPU để giữ 60 FPS)
    const samples = (curQuality === 0 || isMobile) ? Math.min(2, msaaSamples) : msaaSamples;
    sceneRT = mkRT(w, h, { depth: true, samples });
    bloomA = curQuality > 0 ? mkRT(hw, hh) : null;
    bloomB = curQuality > 0 ? mkRT(hw, hh) : null;

    uBloomH.uScene.value = sceneRT.texture;
    uBloomV.uTex.value = bloomA ? bloomA.texture : zeroBloomTex;
    uComp.uScene.value = sceneRT.texture;
    uComp.uBloom.value = bloomB ? bloomB.texture : zeroBloomTex;
  }

  const drawPass = (mat, target) => {
    quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(quad, fsCam);
  };

  const sizeVec = new THREE.Vector2();

  return {
    state,
    get enabled() { return state.enabled; },
    set enabled(v) { state.enabled = !!v; },
    resize(w, h) {
      if (w > 1 && h > 1) ensureSize(w, h);
    },
    setCompact(on) {
      const next = !!on;
      if (next === compactMode) return;
      compactMode = next;
      if (curW > 1 && curH > 1) ensureSize(curW, curH, true);
    },
    setPreset(preset) {
      if (typeof preset === 'string' && PRESETS[preset]) {
        Object.assign(state, PRESETS[preset], { preset });
      } else if (preset && typeof preset === 'object') {
        Object.assign(state, preset);
      }
      if (!isHdr && state.threshold > 0.82) state.threshold = 0.78;
    },
    setQuality(tier = 2) {
      const q = Math.max(0, Math.min(2, tier | 0));
      if (q === curQuality) return;
      curQuality = q;
      // Ở tier 1/0 tắt thêm FXAA hậu kỳ khi GPU đã có MSAA để cắt tới 17 lượt đọc texture mỗi pixel
      if (q >= 2) aaVec.copy(aaHigh);
      else if (q === 1) aaVec.set(aaHigh.x, aaHigh.y, 0, msaaSamples >= 2 ? 0 : aaHigh.w * 0.7);
      else aaVec.set(0.1, 0.2, 0, 0);
      if (curW > 1 && curH > 1) ensureSize(curW, curH, true);
    },
    setCutsceneFast(on) {
      cutsceneFast = !!on;
      if (cutsceneFast) {
        aaVec.set(0.1, 0.2, 0, 0);
      } else if (curQuality >= 2) {
        aaVec.copy(aaHigh);
      } else if (curQuality === 1) {
        aaVec.set(aaHigh.x, aaHigh.y, 0, msaaSamples >= 2 ? 0 : aaHigh.w * 0.7);
      } else {
        aaVec.set(0.1, 0.2, 0, 0);
      }
    },
    setMood({ desat = 0, crimson = 0, vignetteBoost = 0, exposureBoost = 0 } = {}) {
      moodTgt.set(desat, crimson, vignetteBoost, exposureBoost);
    },
    resetMood() {
      moodTgt.set(0, 0, 0, 0);
    },
    render(scene, camera) {
      if (!state.enabled) {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        return;
      }
      renderer.getDrawingBufferSize(sizeVec);
      const w = Math.max(2, sizeVec.x | 0);
      const h = Math.max(2, sizeVec.y | 0);
      ensureSize(w, h);

      const prevTM = renderer.toneMapping;
      const prevAutoClear = renderer.autoClear;
      renderer.toneMapping = THREE.NoToneMapping;

      // Pass 1: Render scene trực tiếp vào target HDR
      renderer.setRenderTarget(sceneRT);
      renderer.autoClear = true;
      renderer.clear();
      renderer.render(scene, camera);

      // Pass 2a/2b: Separable Soft Bloom (trên mobile nâng nhẹ ngưỡng & giảm sương bloom để chữ ô đất luôn trong trẻo)
      const doBloom = !cutsceneFast && curQuality > 0 && bloomA && bloomB && state.bloom > 0.01;
      if (doBloom) {
        const hw = bloomA.width;
        const hh = bloomA.height;
        uBloomH.uThr.value = compactMode ? (state.threshold + 0.14) : state.threshold;
        uBloomH.uStep.value.set(1.25 / hw, 0.0);
        drawPass(mBloomH, bloomA);

        uBloomV.uStep.value.set(0.0, 1.25 / hh);
        drawPass(mBloomV, bloomB);
        uComp.uBloom.value = bloomB.texture;
      } else {
        uComp.uBloom.value = zeroBloomTex;
      }

      // Pass 2c: Composite cuối ra màn hình chính (CAS làm nét + ACES + luxury warmth + edge focus vignette + cinematic mood)
      const nowM = performance.now();
      const dtM = Math.min(0.05, Math.max(0.001, (nowM - lastMoodT) / 1000));
      lastMoodT = nowM;
      moodCur.lerp(moodTgt, 1 - Math.exp(-dtM * 6.5));
      const bloomAmt = doBloom ? (compactMode ? state.bloom * 0.58 : state.bloom) : 0;
      uComp.uParams.value.set(state.exposure, bloomAmt, state.grade, state.vignette);
      uComp.uStyle.value.set(state.warmth, state.satBoost, 1.0 / w, 1.0 / h);
      uComp.uSharp.value = cutsceneFast ? 0.0 : (compactMode ? 0.80 : 0.20);
      drawPass(mComp, null);

      renderer.autoClear = prevAutoClear;
      renderer.toneMapping = prevTM;
    },
    dispose() {
      sceneRT?.dispose();
      bloomA?.dispose();
      bloomB?.dispose();
      zeroBloomTex.dispose();
      mBloomH.dispose();
      mBloomV.dispose();
      mComp.dispose();
      geo.dispose();
      sceneRT = bloomA = bloomB = null;
      curW = curH = 0;
    },
  };
}
