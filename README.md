# KERR — General-Relativistic Black Hole Raytracer

**[Live Demo →](https://thatkasimir.github.io/Black-Hole-simulation/)** · **[Mathematical Report (`PHYSICS.md`)](./PHYSICS.md)**

![Kerr Black Hole Raytracer Preview](./docs/preview.png)

A real-time **Kerr spacetime** general-relativistic black hole raytracer built with **Vite + TypeScript + WebGL2 (`GLSL 300 es`)**.

## Highlights

- **Exact Kerr Null-Geodesic Raytracer**: Singularity-free **Binet–Mino** RK4 integration ($u = 1/r$, $v = \cos\theta$, Mino time $d\tau_M = d\lambda/\Sigma$) from a ZAMO orthonormal observer tetrad—capturing exact frame-dragging, the asymmetric D-shaped Kerr shadow, Einstein rings, and multi-order lensed photon rings across $a/M \in [-0.998, +0.998]$.
- **Page–Thorne (1974) Accretion Disk**: Exact Bardeen–Press–Teukolsky ISCO $r_{\text{ISCO}}(a_*)$, exact relativistic thin-disk flux LUT, volumetric turbulence with non-tangling Keplerian differential shear, exact relativistic redshift factor $g = \nu_{\text{obs}}/\nu_{\text{em}}$, Liouville $g^4$ Doppler beaming, and Planckian CIE 1931 blackbody colorimetry.
- **Spin-Coupled Blandford–Znajek Jets & Lensed Milky Way**: Parabolic polar plasma jets scaling with $\Omega_H^2$ and bulk Lorentz Doppler beaming, against a gravitationally lensed procedural starfield and galactic band.
- **Multi-Pass HDR Optics**: `RGBA16F` HDR rendering, 4-level energy-conserving Jimenez/Kawase bloom pyramid with Karis-average prefilter, and AgX filmic tone mapping.
- **Interactive HUD & Live KaTeX Math Drawer**: Live GR telemetry ($r_+$, $r_{\text{ISCO}}$, $r_{\text{ergo}}$, $d\tau/dt$, FPS), 6 cinematic presets, 4 scientific visualization modes (*Blackbody*, *$g$-Factor Map*, *Photon Winding*, *EHT 230 GHz*), and an in-app KaTeX mathematical reference drawer.
- **Standalone Technical Report & Verification Suite**: Full derivations in [PHYSICS.md](./PHYSICS.md) and automated General Relativity benchmarks in `src/physics/__tests__/kerr.test.ts`.

## Quick Start

```bash
npm install
npm run dev
```

## Verification & Build

```bash
npm test       # Run Vitest General Relativity physics benchmarks
npm run build  # TypeScript check + Vite production build
```

## Controls

| Input | Action |
| :--- | :--- |
| **Drag** | Orbit inclination & azimuth |
| **Scroll / Pinch** | Zoom radial distance ($r_0$) |
| **Shift + Drag** | Camera roll |
| **`H`** | Toggle full-screen Cinema Mode |
| **`M`** | Toggle KaTeX Math Reference drawer |
| **`Space`** | Pause / resume orbital simulation |
| **`R`** | Reset active preset camera |
