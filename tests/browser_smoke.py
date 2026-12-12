"""Optional end-to-end smoke test: pip install playwright; install Chromium; run local server first."""
import os, json, base64
from playwright.sync_api import sync_playwright
URL=os.getenv('JJ_URL','http://127.0.0.1:8765')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--disable-background-timer-throttling','--disable-renderer-backgrounding','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    host=browser.new_page(viewport={'width':1200,'height':850}); display=browser.new_page(viewport={'width':800,'height':500}); errors=[]
    for page in (host,display):
        page.on('pageerror',lambda e:errors.append(str(e)))
    host.route('https://docs.opencv.org/**',lambda route:route.abort()) # exercise fully offline path
    host.goto(URL);host.click('#create');host.locator('#hostIce').evaluate('(e)=>e.value="[]"');host.click('#newOffer');host.wait_for_function('document.querySelector("#offerOut").value.startsWith("{")');offer=host.input_value('#offerOut')
    display.goto(URL);display.click('#joinHome');display.locator('#joinIce').evaluate('(e)=>e.value="[]"');display.locator('#joinManual').evaluate('(e)=>e.open=true');display.fill('#offerIn',offer);display.click('#makeAnswer');display.wait_for_function('document.querySelector("#answerOut").value.startsWith("{")');answer=display.input_value('#answerOut')
    host.fill('#answerIn',answer);host.click('#acceptAnswer');display.wait_for_selector('#enterDisplay');display.click('#enterDisplay');display.wait_for_selector('#markerCanvas');host.wait_for_function('document.querySelector("#devices").innerText.includes("uncalibrated") && !document.querySelector("#devices").innerText.includes("Waiting")')
    # Build an image of the physical display, including margins; use the actual displayed marker.
    photo=display.evaluate('''()=>{const c=document.createElement('canvas');c.width=1000;c.height=720;const x=c.getContext('2d');x.fillStyle='#607080';x.fillRect(0,0,c.width,c.height);x.drawImage(document.querySelector('#markerCanvas'),100,100,800,500);return c.toDataURL('image/png').split(',')[1]}''')
    host.locator('#photoFile').set_input_files({'name':'wall.png','mimeType':'image/png','buffer':base64.b64decode(photo)})
    host.wait_for_function('document.querySelector("#calStatus").innerText.includes("1 of 1 markers found")',timeout=30000)
    print('Detection:',host.inner_text('#calStatus'));host.click('#apply');host.click('#showContent');display.wait_for_selector('#renderCanvas');display.wait_for_function('document.querySelector("#remoteVideo").readyState>=2',timeout=20000)
    display.wait_for_timeout(1000);display.screenshot(path='/tmp/jj-display.png');host.screenshot(path='/tmp/jj-host.png',full_page=True)
    assert not errors,errors
    assert display.locator('#stageMessage').is_hidden(),display.inner_text('#stageMessage')
    print('PASS: native WebRTC offer/answer, marker calibration, stream and rendering.');browser.close()
