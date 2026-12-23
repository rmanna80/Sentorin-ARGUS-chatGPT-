"""Profile a full real-time, hardware-free run including browser child processes."""

import os
import statistics
import time
from pathlib import Path

import psutil
from playwright.sync_api import sync_playwright

root = psutil.Process()
with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=os.environ.get("BROWSER_PATH"), args=["--no-sandbox"]
    )
    page = browser.new_page(viewport={"width": 1366, "height": 768})
    page.goto((Path(__file__).resolve().parents[1] / "Argus.html").as_uri())
    page.locator("nav [data-go=builder]").click()
    page.evaluate("""() => {
      window.work=[]
      const old=window.setInterval
      window.setInterval=(fn,n)=>old(()=>{const a=performance.now();fn();work.push(performance.now()-a)},n)
    }""")
    start = time.monotonic()
    page.click("#simulate")
    peak = 0
    while not page.is_visible("#review"):
        time.sleep(0.5)
        assert time.monotonic() - start < 160
        group = [root] + root.children(recursive=True)
        peak = max(peak, sum(p.memory_info().rss for p in group if p.is_running()))
    elapsed = time.monotonic() - start
    cpu = sum(sum(p.cpu_times()[:2]) for p in group if p.is_running())
    values = page.evaluate("work")
    print(
        dict(
            seconds=elapsed,
            ticks=len(values),
            p95_ms=statistics.quantiles(values, n=100)[94],
            max_ms=max(values),
            peak_mib=peak / 1048576,
            one_core_percent=cpu * 100 / elapsed,
        )
    )
    browser.close()
