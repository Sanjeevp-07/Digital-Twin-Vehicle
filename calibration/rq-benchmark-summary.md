# Section 16 Journal Benchmark Results (RQ1–RQ4)

Generated: 2026-11-29T17:19:32.168Z

## RQ1: Telemetry Latency & Loss (10,000 Live WebSocket Packets)
- **Packets Sent / Received:** 10000 / 10000 (0% loss)
- **Throughput:** 2416 pkt/s
- **Payload Size:** 238 bytes (< 4096 B budget)
- **Latency (ms):** min 1.85, p50 3.78, p95 5.66, p99 7.28, max 9.55

## RQ2: 120 Hz Physics CPU Cost & Particle Quality Tier Caps
- **ODE Steps:** 10000 (83.3s sim time)
- **Avg / p95 CPU Step:** 0.0135 ms / 0.0233 ms (< 2.0 ms budget)
- **Heap Delta:** -8.35 MB (< 50 MB/hr budget)
- **Particle Caps:** Low=160, Medium=320, High=540

## RQ3: Fault-Injection Fidelity
- **Detected DTCs:** P0217, P0480, P0524, P0087, P2463, P0562, P0620
- **Health Index Score:** 69%
- **Freeze Frames Captured:** 7/7

## RQ4: 4XPLOR Driveline & Diff-Lock Validation
- **2H Open Diff Tractive Force:** 1620 N (Rear L/R delta: 13.6 km/h)
- **4L Locked Diff Tractive Force:** 10693 N (Rear L/R delta: 0 km/h)
