import { eventHorizonRadius } from '../physics/kerr';
import type { SimulationState } from '../state/simState';

export interface CameraTarget {
  r: number;
  theta: number;
  phi: number;
  roll: number;
  fovDeg: number;
}

/**
 * Smooth critically-damped Boyer-Lindquist spherical orbit + zoom camera controller.
 * Supports mouse drag, wheel zoom, shift+drag roll, and touch pinch-zoom.
 */
export class CameraController {
  private canvas: HTMLCanvasElement;
  private state: SimulationState;
  private target: CameraTarget;

  private isDragging = false;
  private lastX = 0;
  private lastY = 0;
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;
  private onInteract?: () => void;

  constructor(canvas: HTMLCanvasElement, state: SimulationState, onInteract?: () => void) {
    this.canvas = canvas;
    this.state = state;
    this.onInteract = onInteract;
    this.target = {
      r: state.camR,
      theta: state.camTheta,
      phi: state.camPhi,
      roll: state.camRoll,
      fovDeg: state.fovDeg,
    };
    this.bindEvents();
  }

  public setTarget(partial: Partial<CameraTarget>): void {
    if (partial.r !== undefined) this.target.r = partial.r;
    if (partial.theta !== undefined) this.target.theta = partial.theta;
    if (partial.phi !== undefined) this.target.phi = partial.phi;
    if (partial.roll !== undefined) this.target.roll = partial.roll;
    if (partial.fovDeg !== undefined) this.target.fovDeg = partial.fovDeg;
  }

  public update(dt: number): void {
    const rMin = eventHorizonRadius(this.state.spin) + 0.65;
    this.target.r = Math.max(rMin, Math.min(75.0, this.target.r));
    this.target.theta = Math.max(0.06, Math.min(Math.PI - 0.06, this.target.theta));

    if (this.state.autoOrbit && !this.state.paused && !this.isDragging) {
      this.target.phi += dt * 0.14;
    }

    const alpha = 1 - Math.exp(-Math.min(dt, 0.1) * 7.5);
    this.state.camR += (this.target.r - this.state.camR) * alpha;
    this.state.camTheta += (this.target.theta - this.state.camTheta) * alpha;
    this.state.camPhi += (this.target.phi - this.state.camPhi) * alpha;
    this.state.camRoll += (this.target.roll - this.state.camRoll) * alpha;
    this.state.fovDeg += (this.target.fovDeg - this.state.fovDeg) * alpha;

    // Keep state safely outside event horizon even when spin changes rapidly
    if (this.state.camR < rMin) {
      this.state.camR = rMin;
    }
  }

  private bindEvents(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      this.canvas.setPointerCapture(e.pointerId);
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.activePointers.size === 1) {
        this.isDragging = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      } else if (this.activePointers.size === 2) {
        this.lastPinchDist = this.getPinchDistance();
      }
      this.onInteract?.();
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 2) {
        const dist = this.getPinchDistance();
        if (this.lastPinchDist > 0 && dist > 0) {
          const factor = this.lastPinchDist / dist;
          this.target.r *= factor;
        }
        this.lastPinchDist = dist;
        return;
      }

      if (!this.isDragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;

      if (e.shiftKey) {
        this.target.roll += dx * 0.005;
      } else {
        this.target.phi -= dx * 0.0062;
        this.target.theta -= dy * 0.0056;
      }
    });

    const release = (e: PointerEvent) => {
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) {
        this.lastPinchDist = 0;
      }
      if (this.activePointers.size === 0) {
        this.isDragging = false;
      }
    };

    this.canvas.addEventListener('pointerup', release);
    this.canvas.addEventListener('pointercancel', release);

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const zoomFactor = Math.exp(e.deltaY * 0.0012);
        this.target.r *= zoomFactor;
        this.onInteract?.();
      },
      { passive: false }
    );
  }

  private getPinchDistance(): number {
    const pts = Array.from(this.activePointers.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }
}
