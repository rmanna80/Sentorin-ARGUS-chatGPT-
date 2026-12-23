"""Browser acceptance suite. Use only synthetic inputs and a loopback test server."""

import json
import os
import threading
import time
from pathlib import Path

import uvicorn
from playwright.sync_api import sync_playwright
import app

ROOT = Path(__file__).resolve().parent
server = uvicorn.Server(
    uvicorn.Config(app.app, host="127.0.0.1", port=8765, log_level="error")
)
thread = threading.Thread(target=server.run, daemon=True)
thread.start()
for _ in range(100):
    if server.started:
        break
    time.sleep(0.05)
assert server.started
errors = []


def open_page(live=False):
    p = browser.new_page(
        viewport={"width": 1366, "height": 768}, reduced_motion="reduce"
    )
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(4000)
    p.goto(app.URL + "/#" + app.KEY if live else (ROOT / "Argus.html").as_uri())
    return p


def shot(p, name):
    if os.environ.get("SHOTS"):
        p.screenshot(path=str(ROOT.parent / (name + ".png")))


def download(p, selector):
    with p.expect_download() as dl:
        p.click(selector)
    return dl.value.path().read_text(encoding="utf8")


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.environ.get("BROWSER_PATH"),
            args=[
                "--no-sandbox",
                "--use-fake-device-for-media-stream",
                "--use-fake-ui-for-media-stream",
            ],
        )
        page = open_page()
        shot(page, "home")
        page.set_viewport_size({"width": 390, "height": 880})
        assert page.evaluate("document.body.scrollWidth<=innerWidth")
        page.set_viewport_size({"width": 1366, "height": 768})
        page.clock.install()
        page.focus("#start")
        page.keyboard.press("Enter")
        for i in range(36):
            if page.locator("#choices button").count():
                page.locator("#choices button").first.click()
            if i == 17:
                shot(page, "demo")
            page.clock.run_for(1000)
        assert page.locator("#events button").count() == 6, (
            errors,
            page.locator("body").inner_text(),
        )
        shot(page, "review")
        report = json.loads(download(page, "#json"))
        assert report["source"] == "simulated" and report["events"][3]["answer"]
        assert len(download(page, "#csv").splitlines()) == 7
        page.locator("#events button").nth(3).click()
        assert "arithmetic" in page.inner_text("#selected")
        page.click("#play")
        page.clock.run_for(1000)
        assert float(page.input_value("#scrub")) > 15
        page.click("#play")
        page.click("#pdf")
        page.pdf(path=str(ROOT.parent / "test.pdf"))
        page.click("#clear")
        page.click("#import")
        page.set_input_files(
            "#file",
            {
                "name": "demo.json",
                "mimeType": "application/json",
                "buffer": json.dumps(report).encode(),
            },
        )
        page.wait_for_selector("#review")
        assert "REPLAY" in page.inner_text("#status")
        assert json.loads(download(page, "#json")) == report
        print(
            "Offline demo, layout, events, answers, CSV, JSON, PDF and replay passed",
            flush=True,
        )
        page.close()
        page = open_page(True)
        page.click("#live")
        assert page.is_disabled("#grant")
        page.check("#agree")
        page.click("#grant")
        page.get_by_text("Begin session", exact=True).click()
        page.wait_for_timeout(3400)
        shot(page, "live")
        page.click("#finish")
        assert "No USB" in page.inner_text("#summary")
        assert "dBFS" in page.inner_text("#summary")
        assert page.is_hidden("#json")
        page.click("#clear")
        print(
            "Live browser media, capture, partial report and memory-only consent passed",
            flush=True,
        )
        page.close()
        page = open_page(True)
        page.evaluate("""() => {
          window.testStreams = []
          const get=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
          navigator.mediaDevices.getUserMedia=async constraints=>{
            const stream=await get(constraints)
            window.testStreams.push(stream)
            if(window.delayOpen)await new Promise(resolve=>window.resumeOpen=resolve)
            return stream
          }
          AnalyserNode.prototype.getFloatTimeDomainData=function(a){a.fill(.01)}
        }""")
        page.click("#live")
        page.check("#agree")
        page.evaluate("window.delayOpen=true")
        page.click("#grant")
        page.wait_for_function("!!window.resumeOpen")
        page.click("#erase")
        page.evaluate("window.resumeOpen()")
        page.wait_for_function("testStreams.every(s=>!s.active)")
        assert page.is_visible("#home")
        page.evaluate("window.delayOpen=false")
        page.click("#live")
        page.select_option("#protocol", "2")
        page.check("#persist")
        page.check("#agree")
        page.click("#grant")
        page.get_by_text("Begin session", exact=True).click()
        page.get_by_text("Check calibration", exact=True).wait_for(timeout=12000)
        assert page.get_by_text("Retry camera", exact=True).is_visible(), (
            page.inner_text("#prompt")
        )
        page.get_by_text("Retry camera", exact=True).click()
        page.wait_for_timeout(350)
        page.click("#erase")
        assert page.evaluate("testStreams.every(s=>!s.active)")
        assert page.is_visible("#home") and not page.inner_text("#summary")
        assert not page.evaluate(
            "Object.keys(localStorage).some(k=>k.startsWith('sentorin:'))"
        )
        print(
            "Withdrawal while opening and mid-retry released every synthetic track",
            flush=True,
        )
        page.click("#live")
        page.select_option("#protocol", "2")
        page.check("#persist")
        page.check("#agree")
        page.click("#grant")
        page.get_by_text("Begin session", exact=True).click()
        page.get_by_text("Check calibration", exact=True).wait_for(timeout=12000)
        assert page.get_by_text("Retry camera", exact=True).is_visible(), (
            page.inner_text("#prompt")
        )
        page.get_by_text("Retry camera", exact=True).click()
        page.wait_for_timeout(1300)
        page.click("#finish")
        partial = json.loads(download(page, "#json"))
        assert partial["references"]["quiet"]["audio"]["value"] < -39
        assert (
            partial["references"]["quiet"]["audio"]["end"]
            <= partial["events"][0]["duration_s"]
        )
        assert partial["events"][0]["stats"]["hr"]["value"] is None
        assert "Face lost" in partial["events"][0]["stats"]["eye"]["excluded"]
        assert partial["events"][1]["attempt"] == 1
        page.click("#save")
        page.fill("#code", "CASE-42")
        page.fill("#secret", "synthetic pass 01")
        page.click("#submit")
        page.get_by_text("Encrypted copy saved in this browser profile.").wait_for(
            timeout=10000
        )
        assert "CASE-42" not in page.evaluate("JSON.stringify(localStorage)")
        page.click("#clear")
        page.locator("nav [data-go=history]").click()
        page.fill("#password", "synthetic pass 01")
        page.locator("#unlock button").first.click()
        page.get_by_text("Replay", exact=True).wait_for(timeout=10000)
        page.get_by_text("Replay", exact=True).click()
        assert json.loads(download(page, "#json")) == partial
        page.click("#clear")
        page.locator("nav [data-go=history]").click()
        page.fill("#password", "synthetic pass 01")
        page.locator("#unlock button").first.click()
        page.locator("#saved button.danger").click(timeout=10000)
        page.click("#submit")
        assert not page.evaluate(
            "Object.keys(localStorage).some(k=>k.startsWith('sentorin:'))"
        )
        print(
            "Audio reference, missing camera and USB, encrypted save, unlock, replay and deletion passed",
            flush=True,
        )
        page.locator("nav [data-go=builder]").click()
        page.select_option("#templates", "Short demo")
        page.click("#add")
        page.locator("#editor .edit").nth(5).locator(".prompt").fill("Additional cue")
        assert len(json.loads(download(page, "#savePlan"))["steps"]) == 7
        page.click("#simulate")
        page.click("#pause")
        page.click("#pause")
        page.click("#skip")
        page.click("#participant")
        assert page.is_hidden("#liveCharts") and page.is_visible("#erase")
        page.click("#erase")
        for _ in range(10):
            page.click("#start")
            page.click("#erase")
        print(
            "Session builder, pause/resume, skip, focus mode and ten start/stop cycles passed",
            flush=True,
        )
        page.click("#live")
        page.select_option("#protocol", "2")
        page.check("#persist")
        page.check("#agree")
        page.click("#grant")
        page.get_by_text("Begin session", exact=True).click()
        page.get_by_text("Check calibration", exact=True).wait_for(timeout=12000)
        assert page.get_by_text("Retry camera", exact=True).is_visible(), (
            page.inner_text("#prompt")
        )
        real_process = app.process
        app.process = lambda mesh, jpeg: dict(count=1, eye=0.31, mouth=0.06, pose=1.0)
        try:
            page.get_by_text("Retry camera", exact=True).click()
            page.wait_for_selector("#review", timeout=44000)
        finally:
            app.process = real_process
        recovered = json.loads(download(page, "#json"))
        q = recovered["references"]["quiet"]
        assert q["audio"]["end"] <= recovered["events"][0]["duration_s"]
        assert q["eye"]["start"] >= recovered["events"][1]["start_s"]
        assert all(e["stats"]["hr"]["value"] is None for e in recovered["events"])
        assert recovered["events"][-1]["type"] == "recovery"
        assert page.evaluate("testStreams.every(s=>!s.active)")
        print(
            "Full temporary loss, camera-only retry, retained audio and recovery export passed",
            flush=True,
        )
        page.click("#clear")
        page.click("#live")
        page.uncheck("#camera")
        page.check("#agree")
        page.click("#grant")
        page.get_by_text("Begin session", exact=True).click()
        page.evaluate(
            "Object.defineProperty(document,'hidden',{value:true,configurable:true}); document.dispatchEvent(new Event('visibilitychange'))"
        )
        assert page.is_visible("#review") and page.evaluate(
            "testStreams.every(s=>!s.active)"
        )
        page.evaluate("delete document.hidden")
        page.click("#clear")
        page.click("#live")
        page.uncheck("#camera")
        page.check("#agree")
        page.click("#grant")
        page.get_by_text("Begin session", exact=True).click()
        page.evaluate("testStreams.at(-1).getTracks()[0].stop()")
        page.wait_for_selector("#review")
        page.click("#clear")
        page.evaluate(
            "() => {navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Denied','NotAllowedError')}}"
        )
        page.click("#live")
        page.check("#agree")
        page.click("#grant")
        page.get_by_text("No available inputs", exact=True).wait_for()
        page.click("#erase")
        page.locator("nav [data-go=settings]").click()
        page.check("#contrast")
        page.check("#motion")
        page.locator("nav [data-go=home]").click()
        page.set_viewport_size({"width": 1093, "height": 614})
        page.click("#start")
        assert page.locator("#erase").bounding_box()["y"] < 500
        assert page.evaluate("document.body.scrollWidth<=innerWidth")
        page.click("#erase")
        page.evaluate(
            "() => {navigator.mediaDevices.getUserMedia=()=>{throw Error('Replay requested access')}}"
        )
        page.click("#import")
        page.set_input_files("#file", str(ROOT / "samples/simulated-v01.json"))
        page.wait_for_selector("#review")
        assert "60.0" in page.inner_text("#summary")
        print(
            "Visibility interruption, lost permission, denial, high contrast, compact viewport and v0.1 replay passed",
            flush=True,
        )
        assert not errors, errors
        browser.close()
finally:
    server.should_exit = True
    thread.join(timeout=5)
