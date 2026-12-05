import './style.css';
import { CameraController } from './renderer/CameraController';
import { WebGLPipeline } from './renderer/WebGLPipeline';
import { CINEMATIC_PRESETS, createInitialState } from './state/simState';
import { HudController } from './ui/HudController';
import { MathDrawer } from './ui/MathDrawer';

function bootstrap(): void {
  const canvas = document.getElementById('gl-canvas') as HTMLCanvasElement | null;
  const hudRoot = document.getElementById('hud-root');
  const mathRoot = document.getElementById('math-drawer-root');
  if (!canvas || !hudRoot || !mathRoot) {
    throw new Error('Missing required DOM mount elements.');
  }

  const state = createInitialState();
  let pipeline: WebGLPipeline;
  try {
    pipeline = new WebGLPipeline(canvas);
  } catch (err) {
    const errDiv = document.createElement('div');
    errDiv.className = 'fatal-error';
    errDiv.textContent = err instanceof Error ? err.message : String(err);
    document.body.appendChild(errDiv);
    return;
  }

  const camera = new CameraController(canvas, state);
  const mathDrawer = new MathDrawer(mathRoot);

  const applyPreset = (presetId: string) => {
    const preset = CINEMATIC_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    Object.assign(state, preset.values);
    state.activePreset = preset.id;
    camera.setTarget({
      r: preset.values.camR,
      theta: preset.values.camTheta,
      phi: preset.values.camPhi,
      roll: preset.values.camRoll,
      fovDeg: preset.values.fovDeg,
    });
    hud.syncControlsFromState();
  };

  const hud = new HudController(hudRoot, state, {
    onApplyPreset: applyPreset,
    onToggleMath: () => {
      mathDrawer.toggle();
      mathDrawer.updateLiveValues(state);
    },
    onResetCamera: () => applyPreset(state.activePreset === 'custom' ? 'schwarzschild' : state.activePreset),
  });

  // Keyboard shortcuts: H = Cinema Mode, M = Math Drawer, Space = Pause, R = Reset Preset
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const key = e.key.toLowerCase();
    if (key === 'h') {
      hud.toggleHudVisible();
    } else if (key === 'm') {
      mathDrawer.toggle();
      mathDrawer.updateLiveValues(state);
    } else if (e.code === 'Space') {
      e.preventDefault();
      state.paused = !state.paused;
    } else if (key === 'r') {
      applyPreset(state.activePreset === 'custom' ? 'schwarzschild' : state.activePreset);
    }
  });

  let lastFrame = performance.now();
  let simTime = 0;
  let fpsSmoothed = 60;
  let telemetryAccum = 0;

  const tick = (now: number) => {
    const dt = Math.min((now - lastFrame) / 1000, 0.1);
    lastFrame = now;

    if (dt > 0) {
      const instFps = 1 / dt;
      fpsSmoothed = fpsSmoothed * 0.9 + instFps * 0.1;
    }

    if (!state.paused) {
      simTime += dt;
    }

    camera.update(dt);
    pipeline.render(state, simTime);

    telemetryAccum += dt;
    if (telemetryAccum >= 0.12) {
      telemetryAccum = 0;
      const { width, height } = pipeline.getRenderResolution();
      hud.updateTelemetry(fpsSmoothed, width, height);
      mathDrawer.updateLiveValues(state);
    }

    requestAnimationFrame(tick);
  };

  requestAnimationFrame(tick);
}

bootstrap();
