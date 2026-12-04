import { computeKerrRadii, computeZamoFrame } from '../physics/kerr';
import {
  CINEMATIC_PRESETS,
  type QualityPreset,
  type SimulationState,
  type ViewMode,
} from '../state/simState';

export interface HudCallbacks {
  onApplyPreset: (presetId: string) => void;
  onToggleMath: () => void;
  onResetCamera: () => void;
}

/**
 * Collapsible obsidian glassmorphic HUD with live General Relativity telemetry,
 * cinematic presets, real-time physics sliders, toggles, and view-mode switcher.
 */
export class HudController {
  private root: HTMLElement;
  private state: SimulationState;
  private callbacks: HudCallbacks;

  private hudVisible = true;
  private panelCollapsed = false;

  // Live telemetry elements
  private elSpin!: HTMLElement;
  private elRPlus!: HTMLElement;
  private elRIsco!: HTMLElement;
  private elRErgo!: HTMLElement;
  private elDtau!: HTMLElement;
  private elCam!: HTMLElement;
  private elFps!: HTMLElement;
  private elRes!: HTMLElement;

  private containerEl!: HTMLElement;
  private panelEl!: HTMLElement;
  private cinemaHintEl!: HTMLElement;

  constructor(root: HTMLElement, state: SimulationState, callbacks: HudCallbacks) {
    this.root = root;
    this.state = state;
    this.callbacks = callbacks;
    this.buildDom();
    this.syncControlsFromState();
  }

  public setHudVisible(visible: boolean): void {
    this.hudVisible = visible;
    this.containerEl.classList.toggle('cinema-hidden', !visible);
    this.cinemaHintEl.classList.toggle('visible', !visible);
  }

  public toggleHudVisible(): void {
    this.setHudVisible(!this.hudVisible);
  }

  public updateTelemetry(fps: number, resW: number, resH: number): void {
    if (!this.hudVisible) return;
    const radii = computeKerrRadii(this.state.spin);
    const zamo = computeZamoFrame(this.state.camR, this.state.camTheta, this.state.spin);
    const incDeg = (this.state.camTheta * 180) / Math.PI;

    this.elSpin.textContent = `${this.state.spin >= 0 ? '+' : ''}${this.state.spin.toFixed(3)}`;
    this.elRPlus.textContent = `${radii.rPlus.toFixed(3)}M`;
    this.elRIsco.textContent = `${radii.rIsco.toFixed(3)}M`;
    this.elRErgo.textContent = `${zamo.rErgo.toFixed(2)}M`;
    this.elDtau.textContent = zamo.alpha.toFixed(4);
    this.elCam.textContent = `${this.state.camR.toFixed(1)}M · ${incDeg.toFixed(0)}°`;
    this.elFps.textContent = `${Math.round(fps)}`;
    this.elRes.textContent = `${resW}×${resH}`;
  }

  public syncControlsFromState(): void {
    const s = this.state;
    this.setRange('ctrl-spin', s.spin, `${s.spin >= 0 ? '+' : ''}${s.spin.toFixed(3)} a/M`);
    this.setRange('ctrl-temp', s.diskTempPeak, `${Math.round(s.diskTempPeak)} K`);
    this.setRange('ctrl-density', s.diskDensity, `${s.diskDensity.toFixed(2)}×`);
    this.setRange('ctrl-outer', s.diskOuter, `${s.diskOuter.toFixed(1)} M`);
    this.setRange('ctrl-jet', s.jetPower, `${s.jetPower.toFixed(2)}×`);
    this.setRange('ctrl-exposure', s.exposure, `${s.exposure.toFixed(2)}`);
    this.setRange('ctrl-bloom', s.bloomStrength, `${s.bloomStrength.toFixed(2)}`);

    this.setToggle('tog-disk', s.enableDisk);
    this.setToggle('tog-doppler', s.enableDoppler);
    this.setToggle('tog-grav', s.enableGravRedshift);
    this.setToggle('tog-jets', s.enableJets);
    this.setToggle('tog-stars', s.enableStars);
    this.setToggle('tog-orbit', s.autoOrbit);

    this.root.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === s.activePreset);
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.view) === s.viewMode);
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.quality === s.quality);
    });
  }

  private setRange(id: string, value: number, labelText: string): void {
    const input = this.root.querySelector<HTMLInputElement>(`#${id}`);
    const valEl = this.root.querySelector<HTMLElement>(`#${id}-val`);
    if (input) input.value = String(value);
    if (valEl) valEl.textContent = labelText;
  }

  private setToggle(id: string, active: boolean): void {
    const btn = this.root.querySelector<HTMLButtonElement>(`#${id}`);
    if (btn) btn.classList.toggle('active', active);
  }

  private buildDom(): void {
    this.containerEl = document.createElement('div');
    this.containerEl.className = 'hud-layer';

    const presetsHtml = CINEMATIC_PRESETS.map(
      (p) => `
      <button class="preset-card" data-preset="${p.id}">
        <span class="preset-name">${p.name}</span>
        <span class="preset-sub">${p.subtitle}</span>
      </button>
    `
    ).join('');

    this.containerEl.innerHTML = `
      <!-- Top-left branding + live GR telemetry -->
      <header class="telemetry-bar glass">
        <div class="brand">
          <div class="brand-dot"></div>
          <div>
            <div class="brand-title">KERR</div>
            <div class="brand-sub">Binet–Mino GR Raytracer</div>
          </div>
        </div>
        <div class="telemetry-grid">
          <div class="metric"><span>a/M</span><strong id="tel-spin">+0.998</strong></div>
          <div class="metric"><span>r<sub>+</sub></span><strong id="tel-rplus">1.063M</strong></div>
          <div class="metric"><span>r<sub>ISCO</sub></span><strong id="tel-risco">1.237M</strong></div>
          <div class="metric"><span>r<sub>ergo</sub></span><strong id="tel-rergo">1.99M</strong></div>
          <div class="metric"><span>d&tau;/dt</span><strong id="tel-dtau">0.9532</strong></div>
          <div class="metric"><span>CAM</span><strong id="tel-cam">22.0M · 82°</strong></div>
          <div class="metric"><span>FPS</span><strong id="tel-fps">60</strong></div>
          <div class="metric"><span>RES</span><strong id="tel-res">—</strong></div>
        </div>
      </header>

      <!-- Right collapsible control panel -->
      <aside class="control-panel glass" id="control-panel">
        <div class="panel-header">
          <span class="panel-title">SPACETIME &amp; OPTICS</span>
          <div class="panel-actions">
            <button class="icon-btn" id="btn-math" title="Math Reference (M)">&Sigma;</button>
            <button class="icon-btn" id="btn-cinema" title="Cinema Mode (H)">&#9635;</button>
            <button class="icon-btn" id="btn-collapse" title="Collapse Panel">−</button>
          </div>
        </div>

        <div class="panel-scroll" id="panel-scroll">
          <div class="ctrl-group">
            <div class="group-label">PRESETS</div>
            <div class="preset-grid">${presetsHtml}</div>
          </div>

          <div class="ctrl-group">
            <div class="group-label">VISUALIZATION MODE</div>
            <div class="seg-row">
              <button class="seg-btn" data-view="0">Blackbody</button>
              <button class="seg-btn" data-view="1">g-Factor</button>
              <button class="seg-btn" data-view="2">Winding</button>
              <button class="seg-btn" data-view="3">EHT Radio</button>
            </div>
          </div>

          <div class="ctrl-group">
            <div class="group-label">KERR METRIC &amp; DISK</div>
            ${this.sliderRow('ctrl-spin', 'Kerr Spin (a/M)', -0.998, 0.998, 0.002)}
            ${this.sliderRow('ctrl-temp', 'Peak Disk Temp', 2800, 18000, 100)}
            ${this.sliderRow('ctrl-density', 'Disk Density', 0.25, 2.2, 0.05)}
            ${this.sliderRow('ctrl-outer', 'Disk Outer Radius', 11, 28, 0.5)}
            ${this.sliderRow('ctrl-jet', 'Blandford–Znajek Jet', 0, 2.0, 0.05)}
          </div>

          <div class="ctrl-group">
            <div class="group-label">RELATIVISTIC EFFECTS</div>
            <div class="toggle-grid">
              <button class="toggle-pill" id="tog-disk">Accretion Disk</button>
              <button class="toggle-pill" id="tog-doppler">Doppler Beam</button>
              <button class="toggle-pill" id="tog-grav">Grav. Redshift</button>
              <button class="toggle-pill" id="tog-jets">Polar Jets</button>
              <button class="toggle-pill" id="tog-stars">Lensed Stars</button>
              <button class="toggle-pill" id="tog-orbit">Auto-Orbit</button>
            </div>
          </div>

          <div class="ctrl-group">
            <div class="group-label">HDR OPTICS &amp; QUALITY</div>
            ${this.sliderRow('ctrl-exposure', 'Exposure', 0.35, 2.4, 0.05)}
            ${this.sliderRow('ctrl-bloom', 'Physical Bloom', 0.0, 1.0, 0.02)}
            <div class="seg-row" style="margin-top: 8px;">
              <button class="seg-btn" data-quality="performance">Perf</button>
              <button class="seg-btn" data-quality="balanced">Balanced</button>
              <button class="seg-btn" data-quality="ultra">Ultra</button>
            </div>
          </div>
        </div>
      </aside>

      <!-- Bottom-left interaction hints -->
      <footer class="hints-bar glass">
        <span><kbd>Drag</kbd> Orbit</span>
        <span><kbd>Scroll</kbd> Zoom</span>
        <span><kbd>Shift+Drag</kbd> Roll</span>
        <span><kbd>H</kbd> Cinema</span>
        <span><kbd>M</kbd> Equations</span>
        <span><kbd>Space</kbd> Pause</span>
      </footer>
    `;

    this.cinemaHintEl = document.createElement('button');
    this.cinemaHintEl.className = 'cinema-restore glass';
    this.cinemaHintEl.textContent = 'Show HUD (H)';
    this.cinemaHintEl.addEventListener('click', () => this.setHudVisible(true));

    this.root.appendChild(this.containerEl);
    this.root.appendChild(this.cinemaHintEl);

    this.panelEl = this.containerEl.querySelector('#control-panel') as HTMLElement;
    this.elSpin = this.containerEl.querySelector('#tel-spin') as HTMLElement;
    this.elRPlus = this.containerEl.querySelector('#tel-rplus') as HTMLElement;
    this.elRIsco = this.containerEl.querySelector('#tel-risco') as HTMLElement;
    this.elRErgo = this.containerEl.querySelector('#tel-rergo') as HTMLElement;
    this.elDtau = this.containerEl.querySelector('#tel-dtau') as HTMLElement;
    this.elCam = this.containerEl.querySelector('#tel-cam') as HTMLElement;
    this.elFps = this.containerEl.querySelector('#tel-fps') as HTMLElement;
    this.elRes = this.containerEl.querySelector('#tel-res') as HTMLElement;

    this.bindControls();
  }

  private sliderRow(id: string, label: string, min: number, max: number, step: number): string {
    return `
      <label class="slider-row">
        <div class="slider-head">
          <span>${label}</span>
          <span class="slider-val" id="${id}-val"></span>
        </div>
        <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" />
      </label>
    `;
  }

  private bindControls(): void {
    const bindSlider = (id: string, onChange: (v: number) => void) => {
      const el = this.containerEl.querySelector<HTMLInputElement>(`#${id}`);
      if (!el) return;
      el.addEventListener('input', () => {
        onChange(parseFloat(el.value));
        this.state.activePreset = 'custom';
        this.syncControlsFromState();
      });
    };

    bindSlider('ctrl-spin', (v) => (this.state.spin = v));
    bindSlider('ctrl-temp', (v) => (this.state.diskTempPeak = v));
    bindSlider('ctrl-density', (v) => (this.state.diskDensity = v));
    bindSlider('ctrl-outer', (v) => (this.state.diskOuter = v));
    bindSlider('ctrl-jet', (v) => {
      this.state.jetPower = v;
      if (v > 0.02 && !this.state.enableJets) this.state.enableJets = true;
    });
    bindSlider('ctrl-exposure', (v) => (this.state.exposure = v));
    bindSlider('ctrl-bloom', (v) => (this.state.bloomStrength = v));

    const bindToggle = (id: string, key: keyof SimulationState) => {
      const btn = this.containerEl.querySelector<HTMLButtonElement>(`#${id}`);
      if (!btn) return;
      btn.addEventListener('click', () => {
        (this.state[key] as boolean) = !(this.state[key] as boolean);
        this.syncControlsFromState();
      });
    };

    bindToggle('tog-disk', 'enableDisk');
    bindToggle('tog-doppler', 'enableDoppler');
    bindToggle('tog-grav', 'enableGravRedshift');
    bindToggle('tog-jets', 'enableJets');
    bindToggle('tog-stars', 'enableStars');
    bindToggle('tog-orbit', 'autoOrbit');

    this.containerEl.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.preset;
        if (id) this.callbacks.onApplyPreset(id);
      });
    });

    this.containerEl.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.state.viewMode = Number(btn.dataset.view) as ViewMode;
        this.syncControlsFromState();
      });
    });

    this.containerEl.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.state.quality = btn.dataset.quality as QualityPreset;
        this.syncControlsFromState();
      });
    });

    this.containerEl.querySelector('#btn-math')?.addEventListener('click', () => {
      this.callbacks.onToggleMath();
    });

    this.containerEl.querySelector('#btn-cinema')?.addEventListener('click', () => {
      this.setHudVisible(false);
    });

    const collapseBtn = this.containerEl.querySelector('#btn-collapse') as HTMLButtonElement;
    collapseBtn.addEventListener('click', () => {
      this.panelCollapsed = !this.panelCollapsed;
      this.panelEl.classList.toggle('collapsed', this.panelCollapsed);
      collapseBtn.textContent = this.panelCollapsed ? '+' : '−';
    });
  }
}
