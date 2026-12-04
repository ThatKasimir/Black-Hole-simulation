import { buildBlackbodyLut } from '../physics/blackbody';
import { computeKerrRadii } from '../physics/kerr';
import { buildPageThorneLut } from '../physics/pageThorne';
import { QUALITY_CONFIGS, type SimulationState } from '../state/simState';
import { buildTileableNoise3D } from './noise3d';

import fullscreenVert from './shaders/fullscreen.vert.glsl?raw';
import kerrFrag from './shaders/kerrRaytrace.frag.glsl?raw';
import bloomDownFrag from './shaders/bloomDown.frag.glsl?raw';
import bloomUpFrag from './shaders/bloomUp.frag.glsl?raw';
import compositeFrag from './shaders/composite.frag.glsl?raw';

interface RenderTarget {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  width: number;
  height: number;
}

const BLOOM_MIPS = 4;
const DISK_LUT_OUTER_MAX = 28.0;

export class WebGLPipeline {
  private gl: WebGL2RenderingContext;
  private canvas: HTMLCanvasElement;
  private vao: WebGLVertexArrayObject;

  private raytraceProg: WebGLProgram;
  private bloomDownProg: WebGLProgram;
  private bloomUpProg: WebGLProgram;
  private compositeProg: WebGLProgram;

  private rayLocs: Record<string, WebGLUniformLocation | null> = {};
  private downLocs: Record<string, WebGLUniformLocation | null> = {};
  private upLocs: Record<string, WebGLUniformLocation | null> = {};
  private compLocs: Record<string, WebGLUniformLocation | null> = {};

  private sceneTarget: RenderTarget | null = null;
  private bloomDownTargets: RenderTarget[] = [];
  private bloomUpTargets: RenderTarget[] = [];

  private blackbodyTex: WebGLTexture;
  private pageThorneTex: WebGLTexture;
  private noise3dTex: WebGLTexture;
  private cachedSpin = Number.NaN;

  private useFloatFbo: boolean;
  private renderWidth = 0;
  private renderHeight = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      depth: false,
      stencil: false,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    if (!gl) {
      throw new Error('WebGL2 is required to run the Kerr black hole raytracer.');
    }
    this.gl = gl;

    // Enable floating-point HDR color targets
    const extColorFloat = gl.getExtension('EXT_color_buffer_float');
    const extColorHalf = gl.getExtension('EXT_color_buffer_half_float');
    gl.getExtension('OES_texture_float_linear');
    this.useFloatFbo = Boolean(extColorFloat || extColorHalf);

    const vao = gl.createVertexArray();
    if (!vao) throw new Error('Failed to create VAO');
    this.vao = vao;

    this.raytraceProg = this.createProgram(fullscreenVert, kerrFrag, 'kerrRaytrace');
    this.bloomDownProg = this.createProgram(fullscreenVert, bloomDownFrag, 'bloomDown');
    this.bloomUpProg = this.createProgram(fullscreenVert, bloomUpFrag, 'bloomUp');
    this.compositeProg = this.createProgram(fullscreenVert, compositeFrag, 'composite');

    this.cacheUniforms();
    this.blackbodyTex = this.createBlackbodyTexture();
    this.pageThorneTex = this.createEmptyPageThorneTexture();
    this.noise3dTex = this.createNoise3DTexture();
  }

  public render(state: SimulationState, simTime: number): void {
    const gl = this.gl;
    const qCfg = QUALITY_CONFIGS[state.quality];

    this.ensureSize(qCfg.renderScale);

    // Recompute exact Page-Thorne (1974) temperature LUT whenever spin changes
    if (Math.abs(state.spin - this.cachedSpin) > 1e-6) {
      this.updatePageThorneTexture(state.spin);
      this.cachedSpin = state.spin;
    }

    const radii = computeKerrRadii(state.spin);
    const fovTan = Math.tan(((state.fovDeg * Math.PI) / 180) * 0.5);

    gl.bindVertexArray(this.vao);

    // -------------------------------------------------------------------------
    // Pass 1: Kerr Binet-Mino Geodesic Raytracer -> HDR RGBA16F scene buffer
    // -------------------------------------------------------------------------
    const scene = this.sceneTarget!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fbo);
    gl.viewport(0, 0, scene.width, scene.height);
    gl.useProgram(this.raytraceProg);

    gl.uniform2f(this.rayLocs.uResolution, scene.width, scene.height);
    gl.uniform1f(this.rayLocs.uTime, simTime);
    gl.uniform1f(this.rayLocs.uSpin, state.spin);
    gl.uniform1f(this.rayLocs.uRPlus, radii.rPlus);
    gl.uniform1f(this.rayLocs.uRIsco, radii.rIsco);
    gl.uniform1f(this.rayLocs.uCamR, state.camR);
    gl.uniform1f(this.rayLocs.uCamTheta, state.camTheta);
    gl.uniform1f(this.rayLocs.uCamPhi, state.camPhi);
    gl.uniform1f(this.rayLocs.uCamRoll, state.camRoll);
    gl.uniform1f(this.rayLocs.uFovTan, fovTan);

    gl.uniform1f(this.rayLocs.uDiskOuter, state.diskOuter);
    gl.uniform1f(this.rayLocs.uDiskOuterMax, DISK_LUT_OUTER_MAX);
    gl.uniform1f(this.rayLocs.uDiskTempPeak, state.diskTempPeak);
    gl.uniform1f(this.rayLocs.uDiskDensity, state.diskDensity);
    gl.uniform1f(this.rayLocs.uDiskThickness, state.diskThickness);
    gl.uniform1f(this.rayLocs.uJetPower, state.jetPower);
    gl.uniform1f(this.rayLocs.uStarBrightness, state.starBrightness);

    gl.uniform1i(this.rayLocs.uEnableDisk, state.enableDisk ? 1 : 0);
    gl.uniform1i(this.rayLocs.uEnableDoppler, state.enableDoppler ? 1 : 0);
    gl.uniform1i(this.rayLocs.uEnableGravRedshift, state.enableGravRedshift ? 1 : 0);
    gl.uniform1i(this.rayLocs.uEnableJets, state.enableJets ? 1 : 0);
    gl.uniform1i(this.rayLocs.uEnableStars, state.enableStars ? 1 : 0);
    gl.uniform1i(this.rayLocs.uViewMode, state.viewMode);
    gl.uniform1i(this.rayLocs.uMaxSteps, qCfg.maxSteps);
    gl.uniform1f(this.rayLocs.uBaseStep, qCfg.baseStep);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.pageThorneTex);
    gl.uniform1i(this.rayLocs.uPageThorneLut, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.blackbodyTex);
    gl.uniform1i(this.rayLocs.uBlackbodyLut, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, this.noise3dTex);
    gl.uniform1i(this.rayLocs.uNoiseTex3D, 2);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // -------------------------------------------------------------------------
    // Pass 2: Multi-mip Energy-Conserving Bloom Downsample Pyramid
    // -------------------------------------------------------------------------
    gl.useProgram(this.bloomDownProg);
    let srcTex = scene.tex;
    let srcW = scene.width;
    let srcH = scene.height;

    for (let i = 0; i < BLOOM_MIPS; i++) {
      const dst = this.bloomDownTargets[i];
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
      gl.viewport(0, 0, dst.width, dst.height);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, srcTex);
      gl.uniform1i(this.downLocs.uSource, 0);
      gl.uniform2f(this.downLocs.uTexelSize, 1 / srcW, 1 / srcH);
      gl.uniform1f(this.downLocs.uThreshold, 0.85);
      gl.uniform1f(this.downLocs.uSoftKnee, 0.55);
      gl.uniform1i(this.downLocs.uFirstPass, i === 0 ? 1 : 0);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      srcTex = dst.tex;
      srcW = dst.width;
      srcH = dst.height;
    }

    // -------------------------------------------------------------------------
    // Pass 3: Tent-Filter Bloom Upsample Pyramid
    // -------------------------------------------------------------------------
    gl.useProgram(this.bloomUpProg);
    let lowTex = this.bloomDownTargets[BLOOM_MIPS - 1].tex;
    let lowW = this.bloomDownTargets[BLOOM_MIPS - 1].width;
    let lowH = this.bloomDownTargets[BLOOM_MIPS - 1].height;

    for (let i = BLOOM_MIPS - 2; i >= 0; i--) {
      const high = this.bloomDownTargets[i];
      const dst = this.bloomUpTargets[i];
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
      gl.viewport(0, 0, dst.width, dst.height);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, lowTex);
      gl.uniform1i(this.upLocs.uLowRes, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, high.tex);
      gl.uniform1i(this.upLocs.uHighRes, 1);

      gl.uniform2f(this.upLocs.uTexelSize, 1 / lowW, 1 / lowH);
      gl.uniform1f(this.upLocs.uRadius, 1.15);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      lowTex = dst.tex;
      lowW = dst.width;
      lowH = dst.height;
    }

    // -------------------------------------------------------------------------
    // Pass 4: AgX Filmic Tone Mapping & Composite to Screen
    // -------------------------------------------------------------------------
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.compositeProg);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scene.tex);
    gl.uniform1i(this.compLocs.uScene, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, lowTex);
    gl.uniform1i(this.compLocs.uBloom, 1);

    gl.uniform1f(this.compLocs.uExposure, state.exposure);
    gl.uniform1f(this.compLocs.uBloomStrength, state.bloomStrength);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  public getRenderResolution(): { width: number; height: number } {
    return { width: this.renderWidth, height: this.renderHeight };
  }

  private ensureSize(renderScale: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const displayW = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const displayH = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));

    if (this.canvas.width !== displayW || this.canvas.height !== displayH) {
      this.canvas.width = displayW;
      this.canvas.height = displayH;
    }

    const targetW = Math.max(64, Math.floor(displayW * renderScale));
    const targetH = Math.max(64, Math.floor(displayH * renderScale));

    if (targetW === this.renderWidth && targetH === this.renderHeight && this.sceneTarget) {
      return;
    }

    this.disposeTargets();
    this.renderWidth = targetW;
    this.renderHeight = targetH;

    this.sceneTarget = this.createRenderTarget(targetW, targetH);
    let w = Math.max(16, targetW >> 1);
    let h = Math.max(16, targetH >> 1);
    for (let i = 0; i < BLOOM_MIPS; i++) {
      this.bloomDownTargets.push(this.createRenderTarget(w, h));
      this.bloomUpTargets.push(this.createRenderTarget(w, h));
      w = Math.max(8, w >> 1);
      h = Math.max(8, h >> 1);
    }
  }

  private createRenderTarget(width: number, height: number): RenderTarget {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const internalFormat = this.useFloatFbo ? gl.RGBA16F : gl.RGBA8;
    const type = this.useFloatFbo ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE && this.useFloatFbo) {
      // Fallback safely to RGBA8 if RGBA16F FBO is unsupported on this driver
      this.useFloatFbo = false;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, width, height };
  }

  private disposeTargets(): void {
    const gl = this.gl;
    const destroy = (t: RenderTarget | null) => {
      if (!t) return;
      gl.deleteFramebuffer(t.fbo);
      gl.deleteTexture(t.tex);
    };
    destroy(this.sceneTarget);
    this.sceneTarget = null;
    for (const t of this.bloomDownTargets) destroy(t);
    for (const t of this.bloomUpTargets) destroy(t);
    this.bloomDownTargets = [];
    this.bloomUpTargets = [];
  }

  private createBlackbodyTexture(): WebGLTexture {
    const gl = this.gl;
    const width = 256;
    const data = buildBlackbodyLut(width);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    // RGBA16F with FLOAT source is core WebGL2 and guarantees hardware linear filtering
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, 1, 0, gl.RGBA, gl.FLOAT, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  private createNoise3DTexture(): WebGLTexture {
    const gl = this.gl;
    const size = 64;
    const data = buildTileableNoise3D(size);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.texImage3D(
      gl.TEXTURE_3D,
      0,
      gl.RGBA8,
      size,
      size,
      size,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      data
    );
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.REPEAT);
    return tex;
  }

  private createEmptyPageThorneTexture(): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  private updatePageThorneTexture(spin: number): void {
    const gl = this.gl;
    const width = 512;
    const profile = buildPageThorneLut(spin, DISK_LUT_OUTER_MAX, width);
    gl.bindTexture(gl.TEXTURE_2D, this.pageThorneTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, width, 1, 0, gl.RED, gl.FLOAT, profile.lut);
  }

  private compileShader(type: number, source: string, label: string): WebGLShader {
    const gl = this.gl;
    const shader = gl.createShader(type);
    if (!shader) throw new Error(`Unable to create shader: ${label}`);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
      gl.deleteShader(shader);
      throw new Error(`Shader compile error (${label}):\n${log}`);
    }
    return shader;
  }

  private createProgram(vsSrc: string, fsSrc: string, label: string): WebGLProgram {
    const gl = this.gl;
    const vs = this.compileShader(gl.VERTEX_SHADER, vsSrc, `${label}.vert`);
    const fs = this.compileShader(gl.FRAGMENT_SHADER, fsSrc, `${label}.frag`);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog) || 'Unknown link error';
      gl.deleteProgram(prog);
      throw new Error(`Program link error (${label}):\n${log}`);
    }
    return prog;
  }

  private cacheUniforms(): void {
    const gl = this.gl;
    const rayNames = [
      'uResolution', 'uTime', 'uSpin', 'uRPlus', 'uRIsco',
      'uCamR', 'uCamTheta', 'uCamPhi', 'uCamRoll', 'uFovTan',
      'uDiskOuter', 'uDiskOuterMax', 'uDiskTempPeak', 'uDiskDensity', 'uDiskThickness',
      'uJetPower', 'uStarBrightness',
      'uEnableDisk', 'uEnableDoppler', 'uEnableGravRedshift', 'uEnableJets', 'uEnableStars',
      'uViewMode', 'uMaxSteps', 'uBaseStep',
      'uPageThorneLut', 'uBlackbodyLut', 'uNoiseTex3D',
    ];
    for (const name of rayNames) {
      this.rayLocs[name] = gl.getUniformLocation(this.raytraceProg, name);
    }

    for (const name of ['uSource', 'uTexelSize', 'uThreshold', 'uSoftKnee', 'uFirstPass']) {
      this.downLocs[name] = gl.getUniformLocation(this.bloomDownProg, name);
    }
    for (const name of ['uLowRes', 'uHighRes', 'uTexelSize', 'uRadius']) {
      this.upLocs[name] = gl.getUniformLocation(this.bloomUpProg, name);
    }
    for (const name of ['uScene', 'uBloom', 'uExposure', 'uBloomStrength']) {
      this.compLocs[name] = gl.getUniformLocation(this.compositeProg, name);
    }
  }
}
