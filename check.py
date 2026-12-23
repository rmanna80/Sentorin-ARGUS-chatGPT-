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
server = uvicorn.Server(uvicorn.Config(app.app, host='127.0.0.1', port=8765, log_level='error'))
thread = threading.Thread(target=server.run, daemon=True)
thread.start()
for _ in range(100):
    if server.started:
        break
    time.sleep(.05)
assert server.started
errors = []


def open_page(live=False):
    p = browser.new_page(viewport={'width':1366,'height':768}, reduced_motion='reduce')
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.set_default_timeout(4000)
    p.goto(app.URL + '/#' + app.KEY if live else (ROOT / 'Argus.html').as_uri())
    return p


def shot(p,name):
    if os.environ.get('SHOTS'):
        p.screenshot(path=str(ROOT.parent/(name+'.png')))


def download(p, selector):
    with p.expect_download() as dl:
        p.click(selector)
    return dl.value.path().read_text(encoding='utf8')


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('BROWSER_PATH'),args=['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
        page=open_page()
        shot(page,'home')
        page.set_viewport_size({'width':390,'height':880})
        assert page.evaluate('document.body.scrollWidth<=innerWidth')
        page.set_viewport_size({'width':1366,'height':768})
        page.clock.install()
        page.focus('#start')
        page.keyboard.press('Enter')
        for i in range(36):
            if page.locator('#choices button').count():
                page.locator('#choices button').first.click()
            if i==17:
                shot(page,'demo')
            page.clock.run_for(1000)
        assert page.locator('#events button').count()==6, (errors,page.locator('body').inner_text())
        shot(page,'review')
        report=json.loads(download(page,'#json'))
        assert report['source']=='simulated' and report['events'][3]['answer']
        assert len(download(page,'#csv').splitlines())==7
        page.locator('#events button').nth(3).click()
        assert 'arithmetic' in page.inner_text('#selected')
        page.click('#play')
        page.clock.run_for(1000)
        assert float(page.input_value('#scrub'))>15
        page.click('#play')
        page.click('#pdf')
        page.pdf(path=str(ROOT.parent/'test.pdf'))
        page.click('#clear')
        page.click('#import')
        page.set_input_files('#file',{'name':'demo.json','mimeType':'application/json','buffer':json.dumps(report).encode()})
        page.wait_for_selector('#review')
        assert 'REPLAY' in page.inner_text('#status')
        assert json.loads(download(page,'#json'))==report
        print('Offline demo, layout, events, answers, CSV, JSON, PDF and replay passed',flush=True)
        page.close()
        page=open_page(True)
        page.click('#live')
        assert page.is_disabled('#grant')
        page.check('#agree')
        page.click('#grant')
        page.get_by_text('Begin session',exact=True).click()
        page.wait_for_timeout(3400)
        shot(page,'live')
        page.click('#finish')
        assert 'No USB' in page.inner_text('#summary')
        assert 'dBFS' in page.inner_text('#summary')
        assert page.is_hidden('#json')
        page.click('#clear')
        print('Live browser media, capture, partial report and memory-only consent passed',flush=True)
        assert not errors,errors
        browser.close()
finally:
    server.should_exit=True
    thread.join(timeout=5)
