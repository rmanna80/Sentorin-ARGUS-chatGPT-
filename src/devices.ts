import { type Scope, type Sample, sound } from "./metrics.ts";
import { Sensor } from "./serial.ts";
export const local = location.origin === "http://127.0.0.1:8765";
const token = local ? location.hash.slice(1) : "";
export const service = local && /^[\w-]{40,50}$/.test(token);
if (service) {
  history.replaceState(null, "", "/");
  const alive = () =>
    fetch("/alive", {
      method: "POST",
      headers: { Authorization: token },
    }).catch(() => {});
  alive();
  setInterval(alive, 25000);
  window.addEventListener("pagehide", () => {
    void fetch("/alive", {
      method: "POST",
      headers: { Authorization: token, "X-Argus-Close": "1" },
      keepalive: true,
    }).catch(() => {});
  });
}
export async function models() {
  if (!service) return null;
  try {
    const r = await fetch("/models", {
      method: "POST",
      headers: { Authorization: token },
    });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}
type Port = {
  open: (o: { baudRate: number }) => Promise<void>;
  readable: ReadableStream<Uint8Array>;
  close: () => Promise<void>;
};
export const serial = (
  navigator as Navigator & { serial?: { requestPort: () => Promise<Port> } }
).serial;
type Face = {
  eye?: number;
  mouth?: number;
  pose?: number;
  why?: string;
  at: number;
  count?: number;
};
type Word = {
  start: number;
  end: number;
  confidence: number | null;
  filler: boolean;
};
export class Blink {
  low = 0;
  last = 0;
  push(eye: number | undefined, at: number) {
    if (eye == null || at - this.last > 150) this.low = 0;
    this.last = at;
    if (eye != null && eye < 0.16 && !this.low) this.low = at;
    else if (eye != null && eye > 0.21 && this.low) {
      const d = at - this.low;
      this.low = 0;
      if (d >= 60 && d <= 500) return Math.round(d);
    }
  }
}
const processor = `class Chunk extends AudioWorkletProcessor{
 constructor(){super();this.buffer=new Int16Array(1600);this.n=0}
 process(inputs){let data=inputs[0]?.[0];if(data)for(let x of data){
 this.buffer[this.n++]=Math.min(32767,Math.max(-32768,Math.round(x*32768)))
 if(this.n===1600){this.port.postMessage(this.buffer);this.n=0}
 }return true}
}registerProcessor('chunk',Chunk)`;
export class Capture {
  active = true;
  streams: MediaStream[] = [];
  sockets: WebSocket[] = [];
  sensor = new Sensor();
  ctx?: AudioContext;
  analyser?: AnalyserNode;
  buf = new Float32Array(2048);
  face?: Face;
  faceLoop = 0;
  seen = -1;
  blink = new Blink();
  blinkMs?: number;
  times: number[] = [];
  reader?: ReadableStreamDefaultReader<Uint8Array>;
  usb = false;
  port?: Port;
  voice?: { at: number; value: number };
  words: Word[] = [];
  speechStart = 0;
  speechClock: number[] = [];
  scope: Scope;
  errors: string[] = [];
  video: HTMLVideoElement;
  started = performance.now();
  diagnostics: Record<string, any> = {
    processed: 0,
    droppedFrames: 0,
    droppedAudio: 0,
    queuePeak: 0,
    effectiveFps: 0,
    serial: this.sensor.diag,
  };
  constructor(scope: Scope, video: HTMLVideoElement) {
    this.scope = scope;
    this.video = video;
  }
  warn(message: string) {
    if (this.active && !this.errors.includes(message))
      this.errors.push(message);
  }
  socket(kind: string) {
    const ws = new WebSocket("ws://127.0.0.1:8765/" + kind, token);
    this.sockets.push(ws);
    ws.onclose = () => this.warn(kind + " processor offline");
    return ws;
  }
  async open(fps: number) {
    if (this.scope.serial && serial) {
      try {
        const p = await serial.requestPort();
        if (!this.active) return;
        await p.open({ baudRate: 115200 });
        if (!this.active) {
          await p.close();
          return;
        }
        this.usb = true;
        this.port = p;
        void this.readPort(p);
      } catch {
        this.warn("USB permission or connection failed");
      }
    }
    for (const key of ["mic", "camera"] as const) {
      if (!this.active) return;
      if (!this.scope[key]) continue;
      let stream: MediaStream | undefined;
      try {
        stream = await navigator.mediaDevices.getUserMedia(
          key === "mic"
            ? {
                audio: {
                  sampleRate: { ideal: 48000 },
                  autoGainControl: false,
                  noiseSuppression: false,
                  echoCancellation: false,
                },
              }
            : { video: { width: 640, height: 480, frameRate: { ideal: fps } } },
        );
        if (!this.active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        this.streams.push(stream);
        const track = stream.getTracks()[0],
          s = track.getSettings();
        this.diagnostics[key] = {
          sampleRate: s.sampleRate,
          frameRate: s.frameRate,
          width: s.width,
          height: s.height,
        };
        track.onended = () => {
          this.warn(key + " permission lost. Restart explicitly to reconnect.");
          if (key === "camera") this.face = undefined;
        };
        if (key === "mic") await this.audio(stream);
        else this.camera(stream);
      } catch {
        stream?.getTracks().forEach((t) => t.stop());
        this.warn("Cannot open " + key + ". Check permissions.");
      }
    }
  }
  get available() {
    return (
      this.usb ||
      this.streams.some((s) =>
        s.getTracks().some((t) => t.readyState === "live"),
      )
    );
  }
  async readPort(p: Port) {
    const reader = (this.reader = p.readable.getReader());
    try {
      let buffer = "",
        decoder = new TextDecoder();
      while (this.active) {
        const { value, done } = await reader.read();
        if (done || !this.active) break;
        const lines = (buffer + decoder.decode(value)).split("\n");
        buffer = lines.pop()!;
        if (buffer.length > 105) buffer = "!overflow!";
        for (const line of lines)
          this.sensor.push(line.replace(/\r$/, ""), performance.now());
      }
    } catch {
      this.warn("USB read failed");
    } finally {
      reader.releaseLock();
      this.usb = false;
      this.warn("USB disconnected");
      this.sensor.reset();
      await p.close().catch(() => {});
    }
  }
  async audio(stream: MediaStream) {
    const ctx = (this.ctx = new AudioContext({ sampleRate: 16000 }));
    await ctx.resume();
    if (!this.active) return;
    const src = ctx.createMediaStreamSource(stream),
      a = (this.analyser = ctx.createAnalyser());
    a.fftSize = 2048;
    src.connect(a);
    if (!service || !ctx.audioWorklet) return;
    const url = URL.createObjectURL(
      new Blob([processor], { type: "text/javascript" }),
    );
    try {
      await ctx.audioWorklet.addModule(url);
      if (!this.active) return;
      const ws = this.socket(this.scope.transcribe ? "words" : "vad");
      const work = new AudioWorkletNode(ctx, "chunk", { numberOfOutputs: 0 });
      const pending: number[] = [];
      work.port.onmessage = (e) => {
        if (!this.active) return;
        if (ws.readyState !== 1 || pending.length >= 3) {
          this.diagnostics.droppedAudio++;
          return;
        }
        const now = performance.now();
        if (!this.speechStart) this.speechStart = now - 100;
        if (this.scope.transcribe) this.speechClock.push(now - 100);
        pending.push(now);
        this.diagnostics.queuePeak = Math.max(
          pending.length,
          this.diagnostics.queuePeak,
        );
        ws.send(e.data);
      };
      ws.onmessage = (e) => {
        if (!this.active) return;
        const data = JSON.parse(e.data);
        if (data.missing) {
          this.warn("English model missing. Voice activity only.");
          return;
        }
        this.voice = { value: data.voice, at: pending.shift() ?? 0 };
        if (data.words) {
          const map = (seconds: number) => {
            const i = Math.min(
              this.speechClock.length - 1,
              Math.floor(seconds * 10),
            );
            return this.speechClock[i] + (seconds - i * 0.1) * 1000;
          };
          for (const w of data.words)
            this.words.push({ ...w, start: map(w.start), end: map(w.end) });
        }
      };
      src.connect(work);
    } catch {
      this.warn("Voice activity unavailable. Level only.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  camera(stream: MediaStream) {
    const video = this.video;
    video.srcObject = stream;
    video.play().catch(() => {});
    const c = document.createElement("canvas"),
      g = c.getContext("2d")!;
    const ws = this.socket("face");
    let busy = false,
      at = 0,
      last = -1;
    ws.onmessage = (e) => {
      if (!this.active) return;
      busy = false;
      const f: Face = { ...JSON.parse(e.data), at };
      this.face = f;
      this.times.push(at);
      if (this.times.length > 30) this.times.shift();
      this.diagnostics.processed++;
      this.diagnostics.frameLatencyMs = performance.now() - at;
      this.diagnostics.effectiveFps =
        this.times.length > 1
          ? ((this.times.length - 1) * 1000) / (at - this.times[0])
          : 0;
      const blink = this.blink.push(f.eye, at);
      if (blink) this.blinkMs = blink;
    };
    this.faceLoop = window.setInterval(() => {
      if (
        !this.active ||
        ws.readyState !== 1 ||
        video.readyState < 2 ||
        stream.getVideoTracks()[0].muted ||
        last === video.currentTime
      )
        return;
      if (busy) {
        this.diagnostics.droppedFrames++;
        return;
      }
      busy = true;
      last = video.currentTime;
      at = performance.now();
      c.width = Math.min(640, video.videoWidth);
      c.height = Math.round((c.width * video.videoHeight) / video.videoWidth);
      g.drawImage(video, 0, 0, c.width, c.height);
      c.toBlob(
        (blob) => {
          if (this.active && blob && ws.readyState === 1 && blob.size < 200000)
            ws.send(blob);
          else busy = false;
        },
        "image/jpeg",
        0.8,
      );
    }, 40);
  }
  read(t: number, now: number): Sample {
    const p: Sample = { t, starts: {}, ends: {}, reasons: {}, metadata: {} },
      r = p.reasons;
    const live = (kind: string) =>
      this.streams.some((s) =>
        s
          .getTracks()
          .some((x) => x.kind === kind && !x.muted && x.readyState === "live"),
      );
    if (this.analyser && this.ctx?.state === "running" && live("audio")) {
      this.analyser.getFloatTimeDomainData(this.buf);
      const v = sound(this.buf);
      if (v.reason) r.audio = v.reason;
      else {
        p.audio = v.audio;
        p.starts.audio = t - 0.128;
        p.quiet = v.audio! < -55;
      }
      if (this.voice && now - this.voice.at < 200 && !v.reason) {
        p.voice = this.voice.value;
        p.ends!.voice = t - (now - this.voice.at) / 1000;
        p.starts.voice = p.ends!.voice - 0.1;
      } else r.voice = v.reason || "Voice detector unavailable";
    } else
      r.voice = r.audio = this.scope.mic
        ? "Microphone unavailable"
        : "Not selected";
    const f = this.face;
    let why = !this.scope.camera
      ? "Not selected"
      : !live("video")
        ? "Camera unavailable"
        : !f || now - f.at > 300
          ? "Tracking stale"
          : f.why ||
            (f.at === this.seen
              ? "No fresh frame"
              : this.diagnostics.effectiveFps < 8
                ? "Frame rate below 8 fps"
                : "");
    if (f && f.count === 1 && !why) {
      this.seen = f.at;
      p.blinkMs = this.blinkMs;
      this.blinkMs = undefined;
      p.metadata!.frameAgeMs = now - f.at;
      for (const k of ["eye", "mouth", "pose"] as const) {
        p[k] = f[k];
        p.starts[k] = p.ends![k] = t - (now - f.at) / 1000;
      }
    } else r.eye = r.mouth = r.pose = why || "Face lost";
    if (this.usb) {
      const v = this.sensor.read(now),
        last = this.sensor.last;
      if (last) {
        p.metadata = {
          ...p.metadata,
          deviceMs: last.ms,
          arrivalMs: this.sensor.arrival - this.started,
          segment: this.sensor.diag.segments,
          uncertaintyMs: Math.abs(this.sensor.diag.driftMs) + 10,
          ...(last.seq != null ? { seq: last.seq } : {}),
        };
      }
      if ("movement" in v && v.movement != null) {
        p.motion = v.movement;
        p.starts.motion = t - 1;
      } else r.motion = v.why || "Collecting 1 s";
      if ("hr" in v && v.hr != null) {
        p.hr = v.hr;
        p.starts.hr = t - 8 - (now - this.sensor.checked) / 1000;
        p.metadata!.periodicity = v.periodicity!;
        p.metadata!.estimateEndS = t - (now - this.sensor.checked) / 1000;
      } else r.hr = v.why;
    } else
      r.hr = r.motion = this.scope.serial
        ? "USB disconnected"
        : "No USB selected";
    return p;
  }
  resetWindow() {
    this.sensor.reset();
    this.face = this.voice = this.blinkMs = undefined;
    this.blink = new Blink();
  }
  stop() {
    this.active = false;
    clearInterval(this.faceLoop);
    this.streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    this.streams = [];
    this.sockets.forEach((w) => {
      w.onmessage = w.onclose = null;
      w.close();
    });
    this.sockets = [];
    void this.ctx?.close().catch(() => {});
    this.ctx = undefined;
    this.analyser = undefined;
    this.buf.fill(0);
    void this.reader?.cancel().catch(() => {});
    this.video.srcObject = null;
    this.resetWindow();
    this.usb = false;
    this.words = [];
    this.speechClock = [];
  }
}
