"""Chrome integration for an already built Browser AI site. No Python API server."""
import argparse
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import time
from urllib.parse import urlsplit

import httpx
from websockets.sync.client import connect

PAGES = {
    '/': 'Driver awareness', '/dashboard': 'Overview Dashboard', '/monitor': 'Live Monitoring',
    '/analytics': 'Analytics', '/history': 'Event History', '/simulator': 'EV Safety Simulator',
    '/evaluation': 'Testing and Evaluation', '/settings': 'Settings',
}


def wait(predicate, name, timeout=25):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return
        time.sleep(.2)
    raise AssertionError(name)


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('url')
    args.add_argument('--camera-fixture', type=Path, help='Optional Y4M face recording for Chrome fake capture.')
    args.add_argument('--expect-phone', action='store_true', help='Require a positive phone detection from the camera fixture.')
    args = args.parse_args()
    base = args.url.rstrip('/')
    with TemporaryDirectory(prefix='drivesense-browser-ai-') as directory, httpx.Client(timeout=10, trust_env=False) as http:
        chrome = os.environ.get('DRIVESENSE_CHROME_PATH', 'C:/Program Files/Google/Chrome/Application/chrome.exe')
        flags = [chrome, '--headless=new', '--no-first-run', '--disable-background-networking',
                 '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
                 '--remote-debugging-port=0', f'--user-data-dir={directory}', 'about:blank']
        if args.camera_fixture:
            flags.insert(-1, '--use-file-for-fake-video-capture='+str(args.camera_fixture.resolve()))
        browser = subprocess.Popen(flags, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            port_file = Path(directory)/'DevToolsActivePort'
            wait(port_file.exists, 'Chrome debugging port')
            port = port_file.read_text().splitlines()[0]
            tab = http.get(f'http://127.0.0.1:{port}/json/list').json()[0]
            with connect(tab['webSocketDebuggerUrl'], proxy=None) as ws:
                sequence = 0
                requests = []
                exceptions = []

                def cdp(method, **params):
                    nonlocal sequence
                    sequence += 1
                    ws.send(json.dumps({'id':sequence,'method':method,'params':params}))
                    while True:
                        packet=json.loads(ws.recv(timeout=15))
                        if packet.get('id')==sequence:
                            assert 'error' not in packet, packet
                            return packet.get('result',{})
                        event=packet.get('method')
                        if event in ('Network.requestWillBeSent','Network.webSocketCreated'):
                            params=packet['params']
                            requests.append(params.get('request',params).get('url',''))
                        if event=='Runtime.exceptionThrown':
                            exceptions.append(packet['params'].get('exceptionDetails',{}))

                def js(expression):
                    result=cdp('Runtime.evaluate',expression=expression,returnByValue=True,userGesture=True)
                    assert 'exceptionDetails' not in result,result
                    return result['result'].get('value')

                def has(text):
                    return js('document.body?.innerText?.includes('+json.dumps(text)+')')

                def go(route):
                    cdp('Page.navigate',url=base+route)
                    wait(lambda:js('location.pathname')==route and js('document.querySelector("h1")?.textContent.includes('+json.dumps(PAGES[route])+')'),route)
                    wait(lambda:has('Browser AI Mode'),'mode indicator')

                def click(text):
                    wait(lambda:js('(()=>{const b=[...document.querySelectorAll("button")].find(b=>!b.disabled&&b.textContent.trim()==='+json.dumps(text)+');if(!b)return false;b.click();return true;})()'),text)

                cdp('Page.enable')
                cdp('Network.enable')
                cdp('Runtime.enable')
                for route in PAGES:
                    go(route)
                    for width in (390,768,1366):
                        cdp('Emulation.setDeviceMetricsOverride',width=width,height=950,deviceScaleFactor=1,mobile=width==390)
                        wait(lambda:js('document.documentElement.scrollWidth<=innerWidth+1'),route+' responsive')
                    cdp('Page.reload')
                    wait(lambda:has(PAGES[route]) and has('Browser AI Mode'),route+' refresh')
                go('/monitor')
                wait(lambda:has('Camera inactive'),'camera starts inactive')
                assert not any(url.endswith('.task') or url.endswith('.tflite') for url in requests)
                js('window.realGetUserMedia=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia=()=>Promise.reject(new DOMException("Test","NotAllowedError")); true')
                click('Start Session')
                wait(lambda:has('Camera permission was denied'), 'permission denial')
                js('navigator.mediaDevices.getUserMedia=async c=>window.observedStream=await window.realGetUserMedia(c); true')
                click('Start Session')
                wait(lambda:has('On-device processing') or has('Phone model unavailable') or has('The face model could not initialize'),'model initialization',90)
                assert not has('The face model could not initialize'), js('document.body.innerText')
                wait(lambda:js('document.querySelector("video")?.videoWidth>0'),'camera playback')
                if args.camera_fixture and not args.expect_phone:
                    wait(lambda:has('Near forward') or has('Deviated') or has('Measured'),'actual face pose',30)
                if args.expect_phone:
                    wait(lambda:has('Visible') and has('box confidence'),'positive EfficientDet phone prediction',35)
                assert not has('Phone model unavailable'), 'object model did not load'
                time.sleep(2)
                print('Browser timing sample:',js('[...document.querySelectorAll("dt")].filter(x=>/Camera capture|Face inference|Phone inference|Frame processing/.test(x.textContent)).map(x=>[x.textContent,x.nextElementSibling.textContent])'),flush=True)
                print('Actual SDK and both models initialized with camera fixture.',flush=True)
                click('End Session')
                wait(lambda:js('document.querySelector("dialog[open]")?.textContent.includes("Heuristic session score")'), 'session finalization')
                assert not js('!!document.querySelector("video")')
                assert js('window.observedStream.getTracks().every(t=>t.readyState==="ended")')
                go('/history')
                wait(lambda:has('1 records'), 'persisted browser history')
                click('Inspect')
                wait(lambda:has('Stored heuristic score'), 'record detail')
                js('document.querySelector("button[aria-label=\\"Close details\\"]").click()')
                go('/dashboard')
                wait(lambda:has('1 finalized'), 'consistent overview aggregation')
                go('/analytics')
                wait(lambda:has('1 finalized'), 'consistent analytics aggregation')
                go('/settings')
                click('Performance')
                click('Save settings')
                wait(lambda:has('Settings saved in this browser.'), 'settings persisted')
                cdp('Page.reload')
                wait(lambda:has('faceHz') and js('[...document.querySelectorAll("input")].some(e=>e.parentElement.textContent.includes("faceHz")&&e.value==="8")'),'settings survived refresh')
                click('Clear browser records')
                click('Confirm deletion')
                wait(lambda:has('Browser records cleared.'), 'clear records')
                go('/simulator')
                click('Turn ignition on')
                wait(lambda:has('Normal cruise'), 'manual EV simulation')
                offenders=[u for u in requests if urlsplit(u).scheme in ('ws','wss') or '/api/' in urlsplit(u).path or ':8000' in u]
                assert not offenders, offenders
                assert not exceptions, exceptions
                print('All 8 routes, refresh, responsive widths, denial, real model initialization, camera lifecycle, browser history, settings, EV and zero Python requests passed.')
        finally:
            if browser.poll() is None:
                try:
                    address=http.get(f'http://127.0.0.1:{port}/json/version').json()['webSocketDebuggerUrl']
                    with connect(address,proxy=None,open_timeout=2) as control:
                        control.send(json.dumps({'id':1,'method':'Browser.close'}))
                    browser.wait(8)
                except Exception:
                    browser.terminate()
                    browser.wait(8)


if __name__=='__main__':
    main()
