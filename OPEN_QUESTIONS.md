# Risks, Mitigations & Open Questions (Section 17)

All seed values in `shared/vehicle-spec.scorpio-n.json` and `shared/dtc-registry.json` carry `"verified": false` until signed off against official Mahindra documentation.

## 1. Risk & Mitigation Matrix

| Risk / Question | Implemented Technical Mitigation | Status |
| :--- | :--- | :--- |
| **No licensed Scorpio-N 3D asset** | `src/vehicle/scorpio-n-loader.js` binds to the Section 9.2 node-naming contract so any official `assets/scorpio-n/scorpio-n.glb` swaps in with zero code changes; procedural Scorpio-N SUV fallback matches proportions (`4662 / 1917 / 1857 / 2750 mm`). | Mitigated |
| **Spec values unverified** | Every seed value carries `"verified": false`; Infotainment `Vehicle` tab surfaces explicit **`Claimed (Unverified)`** badges next to unverified values. | Mitigated |
| **Trademark and branding permission** | Visual labels, colours, VIN/firmware strings, and disclaimers live solely in `shared/branding.config.json`. Both apps display `"Concept demonstration, not an official Mahindra product"`. | Mitigated |
| **DTC credibility** | `shared/dtc-registry.json` uses generic SAE J2012 seed meanings (`verified: false`) plus explicit `-DEMO` suffixes (`C1201-DEMO`, `C1401-DEMO`) where generic codes don't apply (e.g., replacing v2.3.0 `C0035` brake overheat). | Mitigated |
| **Performance on weak hardware** | 24-frame startup benchmark in `src/main.js` auto-selects `Low` / `Medium` / `High` particle caps (`160 / 320 / 540`) for the pooled `InstancedMesh`, with live telemetry on `F3`. | Mitigated |
| **Scope creep** | Enforced 70% fidelity rule per subsystem: physics ODE, live visual (3D + 2D), injectable fault (`Shift+D`), and weighted health + RUL entry. | Mitigated |
| **Inconsistent thresholds in v2.3.0 docs** | Unified strictly into `shared/dtc-registry.json` (`coolantTemp > 105 °C`, `oilPressureBar < 1.1 bar`, `railPressureBar < 1.8 / 180 bar`) as the sole backend authority. | Resolved |

## 2. Unverified Specification Items
1. **Gear Ratios & Final Drive:** Seed 6-speed MT/AT gear ratios and `finalDrive` (`3.91` / `3.73`) pending official workshop manual check.
2. **Kerb Mass by Trim:** `1,915 – 2,120 kg` across `diesel_at_4x4`, `diesel_mt_4x4`, `diesel_mt_4x2`, `petrol_at_4x2`, `petrol_mt_4x2`.
3. **Aerodynamics (`Cd` & Frontal Area):** `Cd = 0.40`, `A = 3.0 m²` engineering assumptions.
4. **4XPLOR Low-Range Ratio & Torque Split:** `2.48x` low range and fixed `4H` (`35%`) / `4L` (`50%`) front torque splits.
5. **Fuel Tank & BS6 Phase 2 Hardware:** `57 L` tank and EGR/DPF/SCR trim applicability.
6. **Wheel/Tyre Circumference & MY Paint Palette:** `255/60 R18` / `245/65 R17` and 6-colour palette verification.

## 3. Open Decisions for Sanjeev / Mahindra
- [ ] Confirm `diesel_at_4x4` (Z8L 2.2L mHawk AT 4XPLOR) as default showcase trim.
- [ ] Availability of official Mahindra CAD/GLB model, spec sheet, or ECU DBC/signal definitions.
- [ ] Target conference display hardware (1080p laptop, 4K display, or projector).
- [ ] Scope of Hindi (`hi`) UI localization beyond the seed strings in `shared/i18n.json`.
- [ ] Roadmap for adding future Mahindra platforms (`XUV700`, `BE 6`, `Thar ROXX`).
