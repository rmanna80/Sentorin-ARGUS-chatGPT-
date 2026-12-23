import { type Report } from "./session.ts";
import { importReport } from "./reports.ts";
import { demand } from "./protocol.ts";
const enc = new TextEncoder();
const prefix = "sentorin:argus:2:";
const base64 = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 8192)
    s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s);
};
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function key(pass: string, salt: Uint8Array<ArrayBuffer>) {
  demand(pass.length >= 12, "Use at least 12 characters.");
  const raw = await crypto.subtle.importKey(
    "raw",
    enc.encode(pass),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    raw,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function seal(
  pass: string,
  id: string,
  r: Report,
  days: number,
  valid: () => boolean,
) {
  demand(
    r.source === "simulated" || r.consented?.persist,
    "Saving was not authorized.",
  );
  demand(/^[a-z0-9_-]{1,32}$/i.test(id), "Use a short participant code.");
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const name = prefix + crypto.randomUUID(),
    until = Date.now() + 86400000 * days;
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: enc.encode(name + until) },
    await key(pass, salt),
    enc.encode(JSON.stringify({ id, r })),
  );
  if (valid())
    localStorage.setItem(
      name,
      JSON.stringify({
        until,
        salt: base64(salt),
        iv: base64(iv),
        data: base64(new Uint8Array(data)),
      }),
    );
}
export function purge() {
  for (const name of Object.keys(localStorage).filter((n) =>
    n.startsWith(prefix),
  )) {
    try {
      if (JSON.parse(localStorage[name]).until <= Date.now())
        localStorage.removeItem(name);
    } catch {}
  }
}
export async function unlock(pass: string) {
  purge();
  const list: { name: string; id: string; r: Report; until: number }[] = [];
  for (const name of Object.keys(localStorage).filter((n) =>
    n.startsWith(prefix),
  )) {
    try {
      const { until, salt, iv, data } = JSON.parse(localStorage[name]);
      const raw = await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: bytes(iv),
          additionalData: enc.encode(name + until),
        },
        await key(pass, bytes(salt)),
        bytes(data),
      );
      const { id, r } = JSON.parse(new TextDecoder().decode(raw));
      list.push({ name, id, r: importReport(r), until });
    } catch {}
  }
  return list;
}
