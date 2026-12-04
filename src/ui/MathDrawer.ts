import katex from 'katex';
import { computeKerrRadii, computeZamoFrame } from '../physics/kerr';
import type { SimulationState } from '../state/simState';

function tex(latex: string, displayMode = true): string {
  return katex.renderToString(latex, {
    displayMode,
    throwOnError: false,
    strict: false,
  });
}

/**
 * Interactive slide-over KaTeX mathematical reference drawer synced live to the
 * current Kerr black hole parameters and camera coordinates.
 */
export class MathDrawer {
  private root: HTMLElement;
  private drawerEl: HTMLElement;
  private liveValuesEl: HTMLElement;
  private isOpen = false;

  constructor(root: HTMLElement) {
    this.root = root;
    this.drawerEl = document.createElement('aside');
    this.drawerEl.className = 'math-drawer';
    this.drawerEl.setAttribute('aria-hidden', 'true');

    this.drawerEl.innerHTML = `
      <div class="math-drawer-header">
        <div>
          <div class="math-eyebrow">GENERAL RELATIVITY REFERENCE</div>
          <h2 class="math-title">Kerr Spacetime Formulation</h2>
        </div>
        <button class="icon-btn" id="math-close-btn" title="Close (M)" aria-label="Close math drawer">✕</button>
      </div>
      <div class="math-live-strip" id="math-live-values"></div>
      <div class="math-drawer-body">
        <section class="math-section">
          <h3>1. Kerr Metric (Boyer–Lindquist, ${tex('G=c=M=1', false)})</h3>
          <p>Axisymmetric vacuum solution parameterized by dimensionless spin ${tex('a_* = a/M \\in (-1, 1)', false)}:</p>
          <div class="math-eq">${tex(
            'ds^2 = -\\left(1 - \\frac{2r}{\\Sigma}\\right)dt^2 - \\frac{4ar\\sin^2\\theta}{\\Sigma}dt\\,d\\phi + \\frac{\\Sigma}{\\Delta}dr^2 + \\Sigma\\,d\\theta^2 + \\frac{A\\sin^2\\theta}{\\Sigma}d\\phi^2'
          )}</div>
          <div class="math-eq">${tex(
            '\\Sigma = r^2 + a^2\\cos^2\\theta, \\quad \\Delta = r^2 - 2r + a^2, \\quad A = (r^2 + a^2)^2 - a^2\\Delta\\sin^2\\theta'
          )}</div>
        </section>

        <section class="math-section">
          <h3>2. Binet–Mino Null Geodesics (Singularity-Free)</h3>
          <p>Switching to Mino time ${tex('d\\tau_M = d\\lambda/\\Sigma', false)}, inverse radius ${tex('u = 1/r', false)}, and polar cosine ${tex('v = \\cos\\theta', false)} eliminates polar (${tex('1/\\sin^3\\theta', false)}) and horizon (${tex('1/\\Delta', false)}) singularities while keeping potentials ${tex('\\mathcal{O}(1)', false)} from ${tex('r=\\infty', false)} to ${tex('r_+', false)}:</p>
          <div class="math-eq">${tex(
            '\\left(\\frac{du}{d\\tau_M}\\right)^2 = U(u) = \\left[E + a(aE - L_z)u^2\\right]^2 - K u^2(1 - 2u + a^2 u^2)'
          )}</div>
          <div class="math-eq">${tex(
            '\\frac{d^2 u}{d\\tau_M^2} = 2a(aE - L_z)u\\,P_u(u) - K(u - 3u^2 + 2a^2 u^3)'
          )}</div>
          <div class="math-eq">${tex(
            '\\frac{d^2 v}{d\\tau_M^2} = -(Q + L_z^2 - a^2 E^2)v - 2a^2 E^2 v^3, \\quad K = Q + (L_z - aE)^2'
          )}</div>
          <p class="math-note">At ${tex('a = 0', false)}, the radial ODE reduces identically to Einstein's 1915 Binet equation ${tex('u\'\' + u = 3Mu^2', false)}.</p>
        </section>

        <section class="math-section">
          <h3>3. ZAMO Orthonormal Observer Tetrad</h3>
          <p>Camera rays are initialized in the Locally Non-Rotating Frame dragged at angular velocity ${tex('\\omega = 2ar/A', false)} with gravitational lapse ${tex('\\alpha = \\sqrt{\\Sigma\\Delta/A}', false)}:</p>
          <div class="math-eq">${tex(
            'L_z = -\\sqrt{\\frac{A}{\\Sigma}}\\sin\\theta_0\\,n^{(\\phi)}, \\qquad E = \\alpha + \\omega L_z'
          )}</div>
          <div class="math-eq">${tex(
            '\\frac{d\\tau}{dt}\\Big|_{\\text{ZAMO}} = \\alpha = \\sqrt{\\frac{\\Sigma\\Delta}{A}}'
          )}</div>
        </section>

        <section class="math-section">
          <h3>4. Relativistic Redshift &amp; Liouville Invariance</h3>
          <p>For circular equatorial Keplerian plasma (${tex('\\Omega_K = (r^{3/2} + a)^{-1}', false)}), the exact frequency shift ${tex('g = \\nu_{\\text{obs}}/\\nu_{\\text{em}}', false)} transforms bolometric intensity by ${tex('g^4', false)} and blackbody temperature linearly:</p>
          <div class="math-eq">${tex(
            'u^t_{\\text{em}} = \\frac{r^{3/2} + a}{\\sqrt{r^3 - 3r^2 + 2a r^{3/2}}}, \\qquad g = \\frac{1}{u^t_{\\text{em}}(E - \\Omega_K L_z)}'
          )}</div>
          <div class="math-eq">${tex(
            'I_{\\text{obs}} = g^4 I_{\\text{em}}, \\qquad T_{\\text{obs}} = g \\cdot T_{\\text{em}}(r)'
          )}</div>
        </section>

        <section class="math-section">
          <h3>5. Page–Thorne (1974) Accretion Disk &amp; ISCO</h3>
          <p>The disk terminates at the exact Bardeen–Press–Teukolsky ISCO ${tex('r_{\\text{ISCO}}(a_*)', false)} with zero-torque boundary condition ${tex('F(r_{\\text{ISCO}}) = 0', false)} and temperature ${tex('T_{\\text{em}}(r) \\propto F(r)^{1/4}', false)}:</p>
          <div class="math-eq">${tex(
            'F(x) \\propto \\frac{3}{2x^4(x^3 - 3x + 2a_*)}\\left[x - x_0 - \\frac{3}{2}a_*\\ln\\frac{x}{x_0} - \\sum_{k=1}^{3} \\frac{3(x_k - a_*)^2}{x_k \\prod_{j\\neq k}(x_k - x_j)}\\ln\\frac{x - x_k}{x_0 - x_k}\\right]'
          )}</div>
          <p class="math-note">Full derivations &amp; numerical error benchmarks are documented in <code>PHYSICS.md</code>.</p>
        </section>
      </div>
    `;

    this.root.appendChild(this.drawerEl);
    this.liveValuesEl = this.drawerEl.querySelector('#math-live-values') as HTMLElement;

    const closeBtn = this.drawerEl.querySelector('#math-close-btn') as HTMLButtonElement;
    closeBtn.addEventListener('click', () => this.setOpen(false));
  }

  public toggle(): boolean {
    this.setOpen(!this.isOpen);
    return this.isOpen;
  }

  public setOpen(open: boolean): void {
    this.isOpen = open;
    this.drawerEl.classList.toggle('open', open);
    this.drawerEl.setAttribute('aria-hidden', String(!open));
  }

  public getOpen(): boolean {
    return this.isOpen;
  }

  public updateLiveValues(state: SimulationState): void {
    if (!this.isOpen) return;
    const radii = computeKerrRadii(state.spin);
    const zamo = computeZamoFrame(state.camR, state.camTheta, state.spin);
    this.liveValuesEl.innerHTML = `
      <div class="live-chip"><span>a/M</span><strong>${state.spin >= 0 ? '+' : ''}${state.spin.toFixed(3)}</strong></div>
      <div class="live-chip"><span>r<sub>+</sub></span><strong>${radii.rPlus.toFixed(3)} M</strong></div>
      <div class="live-chip"><span>r<sub>ISCO</sub></span><strong>${radii.rIsco.toFixed(3)} M</strong></div>
      <div class="live-chip"><span>r<sub>ph</sub></span><strong>${radii.rPhoton.toFixed(3)} M</strong></div>
      <div class="live-chip"><span>d&tau;/dt</span><strong>${zamo.alpha.toFixed(4)}</strong></div>
      <div class="live-chip"><span>&omega;<sub>FD</sub></span><strong>${zamo.omega.toFixed(5)}</strong></div>
    `;
  }
}
