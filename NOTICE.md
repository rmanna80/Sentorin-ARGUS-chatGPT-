# Third-party components

The application builds on the supplied ARGUS 0.1 code. No third-party deception-detection code, unverified prediction weights or participant datasets are included. Dependency pins are in requirements.lock, speech.lock and package-lock.json. Retain upstream notices and licenses with the Windows archive.

- CPython 3.12.10 Windows x64 embedded distribution from [Python.org](https://www.python.org/downloads/release/python-31210/). License in runtime/LICENSE.txt.
- Face landmarks and detection use the assets bundled in [MediaPipe 0.10.21](https://pypi.org/project/mediapipe/0.10.21/) with OpenCV 4.11.0.86. The face fixture uses Matplotlib's bundled sample. No identity matching.
- Voice activity uses webrtcvad-wheels 2.0.14. Optional word timing uses Vosk 0.3.45 and the unmodified [vosk-model-small-en-us-0.15](https://alphacephei.com/vosk/models) by Alpha Cephei, listed under Apache 2.0. That license is included in runtime/english/LICENSE. English recognition is approximate.
- The original Python wheel licenses and metadata remain under runtime/Lib/site-packages, including each distribution's dist-info folder. The two archive SHA-256 values and source URLs are pinned in windows_build.py.
- The reference firmware uses Espressif Arduino Wire and the ESP32 platform installed independently by PlatformIO. Firmware is built separately. Do not flash a board automatically.
- Before commercial redistribution, review upstream license obligations, native libraries, model terms and dependency advisories. This preview has no code-signing certificate.
