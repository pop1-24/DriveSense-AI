import base64, hashlib, json, os, subprocess, tempfile, time
from contextlib import closing
from pathlib import Path
from threading import Thread
import httpx, uvicorn
from websockets.sync.client import connect
from run_system import check_port

def wait(fn, label, seconds=22):
    deadline=time.monotonic()+seconds
    while time.monotonic()<deadline:
        try:
            if fn(): return
        except (httpx.HTTPError,OSError): pass
        time.sleep(.18)
    raise AssertionError(label)

api, web='http://127.0.0.1:18107','http://127.0.0.1:15177'
check_port(18107)
check_port(15177)
real=Path('backend/dms_sessions.db')
before=hashlib.sha256(real.read_bytes()).hexdigest() if real.exists() else None
with tempfile.TemporaryDirectory(prefix='drivesense-phase7-') as temp, httpx.Client(trust_env=False,timeout=5) as http:
    work=Path(temp)
    os.environ.update(DRIVESENSE_DB_PATH=str(work/'cases.db'), DRIVESENSE_SYNTHETIC='1',
                      DRIVESENSE_BACKEND_URL=api, DRIVESENSE_SETTINGS_PATH=str(work/'settings.json'))
    import backend.main as main
    from backend.db.database import get_db_connection, log_event
    server=uvicorn.Server(uvicorn.Config(main.app,host='127.0.0.1',port=18107,log_level='warning',timeout_graceful_shutdown=4))
    thread=Thread(target=server.run,daemon=True)
    thread.start()
    vite=chrome=debug=None
    try:
        wait(lambda:http.get(api+'/').status_code==200,'FastAPI startup',30)
        vite=subprocess.Popen(['node','node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','15177','--strictPort'],cwd='frontend')
        wait(lambda:http.get(web+'/health').status_code==200,'Vite startup')
        profile=work/'chrome'
        chrome=subprocess.Popen([os.environ.get('DRIVESENSE_CHROME_PATH',r'C:/Program Files/Google/Chrome/Application/chrome.exe'),'--headless=new','--no-first-run',
            '--disable-background-networking','--remote-debugging-port=0',f'--user-data-dir={profile}','about:blank'],
            stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        wait(lambda:(profile/'DevToolsActivePort').exists(),'Chrome DevTools')
        debug=(profile/'DevToolsActivePort').read_text().splitlines()[0]
        tab=next(p for p in http.get(f'http://127.0.0.1:{debug}/json/list').json() if p['type']=='page')
        exceptions=[]
        with connect(tab['webSocketDebuggerUrl'],proxy=None,max_size=16_000_000) as ws:
            sequence=0
            def cdp(method,**params):
                global sequence
                sequence+=1
                ws.send(json.dumps({'id':sequence,'method':method,'params':params}))
                while True:
                    packet=json.loads(ws.recv(timeout=14))
                    if packet.get('id')==sequence:
                        assert 'error' not in packet,packet
                        return packet.get('result',{})
                    if packet.get('method')=='Runtime.exceptionThrown':
                        exceptions.append(packet['params'])
            def js(expression):
                result=cdp('Runtime.evaluate',expression=expression,returnByValue=True,userGesture=True)
                assert 'exceptionDetails' not in result,result
                return result['result'].get('value')
            def has(label): return js('document.body.innerText.includes('+json.dumps(label)+')')
            def go(path,title):
                for attempt in range(2):
                    cdp('Page.navigate',url=web+path+'?browser-check='+str(sequence+1))
                    try:
                        wait(lambda:js('location.pathname')==path and has(title),path+' title',12)
                        return
                    except AssertionError:
                        if attempt:
                            raise
            def click(label):
                assert js('(()=>{const b=[...document.querySelectorAll("button")].find(b=>!b.disabled && (b.textContent.trim()==='+
                    json.dumps(label)+' || b.getAttribute("aria-label")==='+json.dumps(label)+'));if(!b)return false;b.click();return true})()'),label
            def size(width,height,mobile=False):
                cdp('Emulation.setDeviceMetricsOverride',width=width,height=height,deviceScaleFactor=1,mobile=mobile)
            def field(selector,value):
                js('(()=>{const e=document.querySelector('+json.dumps(selector)+');Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),"value").set.call(e,'+
                    json.dumps(value)+');e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}));})()')
            def snap(name):
                screenshots=Path('.venv/phase7-review');screenshots.mkdir(exist_ok=True)
                (screenshots/name).write_bytes(base64.b64decode(cdp('Page.captureScreenshot',format='png')['data']))
            cdp('Page.enable')
            cdp('Runtime.enable')
            size(1440,1050)
            pages = [('/','DriveSense AI'),('/dashboard','Overview'),('/monitor','Live Monitoring'),
                     ('/analytics','Analytics'),('/simulator','EV Safety Simulator'),('/history','Event History'),
                     ('/evaluation','Testing and Evaluation'),('/settings','Settings')]
            for route,title in pages:
                go(route,title)
                for width in (390,768,1024,1366,1920):
                    size(width,900,width==390)
                    wait(lambda:js('document.documentElement.scrollWidth<=innerWidth'),f'{route} overflow at {width}',3)
            print('All eight routes verified at 390, 768, 1024, 1366 and 1920 px',flush=True)
            go('/','DriveSense AI')
            wait(lambda:js('document.querySelector(".landing-hero-image").naturalWidth>0'),'landing image')
            js('document.querySelector("a[href=\\"/dashboard\\"]").click()')
            wait(lambda:js('location.pathname')=='/dashboard','landing launch link')
            go('/dashboard','Overview')
            js('''(() => {const Native=window.WebSocket; window.WebSocket=class extends Native {constructor(...args){super(...args); if(String(args[0]).includes("/ws/telemetry"))window.dsTelemetrySocket=this;}}; document.querySelector('a[href="/monitor"]').click();})()''')
            wait(lambda:has('Capture buffer capacity'),'live diagnostics')
            wait(lambda:js('window.dsTelemetrySocket?.readyState===1'),'first monitoring WebSocket')
            js('window.dsOldSocket=window.dsTelemetrySocket; window.dsOldSocket.close()')
            wait(lambda:js('window.dsTelemetrySocket!==window.dsOldSocket && window.dsTelemetrySocket.readyState===1'),'WebSocket reconnect')
            wait(lambda:js('document.querySelector("img[src*=video_feed]")?.naturalWidth>0'),'live MJPEG decoded')
            current = http.get(api+'/api/session/current').json()['session_id']
            second = connect(api.replace('http','ws',1)+'/ws/telemetry',proxy=None,open_timeout=3)
            with second:
                assert json.loads(second.recv(timeout=5))['session_id']==current
                assert http.get(api+'/api/session/current').json()['session_id']==current
            click('End Session')
            wait(lambda:js('document.querySelector("dialog[open]")?.textContent.includes("Heuristic session score")') and js('!!document.querySelector("dialog[open]")'),'accessible debrief')
            cdp('Input.dispatchKeyEvent',type='rawKeyDown',key='Escape',code='Escape',windowsVirtualKeyCode=27)
            wait(lambda:not js('!!document.querySelector("dialog[open]")'),'debrief Escape dismissal')
            assert http.get(api+'/api/session/'+current+'/summary').status_code==200
            go('/dashboard','Overview')
            wait(lambda:has('Recorded session time'),'dashboard session metrics')
            wait(lambda:main.streamer.stream_clients==0,'navigating away released MJPEG clients',5)
            size(1440,1050)
            go('/analytics','Analytics')
            wait(lambda:has('No alerts in this range'),'empty alert analytics')
            now=time.time()
            with closing(get_db_connection()) as conn, conn:
                conn.execute("INSERT INTO sessions (id,start_time,status,duration_seconds,safety_score) VALUES ('fixture-session',?,'COMPLETED',280,78)",(now-90,))
            for n in range(18):
                log_event('fixture-session','DROWSY_YAWN' if n%2 else 'CRITICAL_DROWSY',2+n,.15,'Fixture sample',0,now-60-n)
            go('/analytics','Analytics')
            average=http.get(api+'/api/analytics?range=7d').json()['totals']['average_safety_score']
            scored=round(average,2)
            average_label=f'{scored:g} / 100'
            wait(lambda:has('Longest logged event') and has(average_label) and js('document.querySelectorAll(".recharts-surface").length>=6'),'populated analytics charts')
            snap('analytics.png')
            go('/history','Event History')
            wait(lambda:has('fixture-session') or has('ture-session'),'session list')
            js('document.querySelector("[title=fixture-session]").closest("tr").querySelector("button").click()')
            wait(lambda:has('Stored heuristic score: 78'),'session detail')
            click('Close details')
            click('Detection events')
            wait(lambda:has('18 records'),'event pagination')
            click('Next')
            wait(lambda:has('Page 2 of 2'),'second page')
            field('#history-search','not a fixture')
            wait(lambda:has('No matching records'),'search empty')
            field('#history-search','Fixture sample')
            wait(lambda:has('18 records'),'search matching')
            click('Inspect')
            wait(lambda:has('Stored peak metric'),'event detail')
            click('Close details')
            cdp('Page.setDownloadBehavior',behavior='allow',downloadPath=str(work.resolve()))
            click('Export filtered CSV')
            wait(lambda:(work/'drivesense-events.csv').exists(),'CSV downloaded')
            assert (work/'drivesense-events.csv').read_text().count('Fixture sample')==18
            size(390,844,True)
            assert js('document.documentElement.scrollWidth <= innerWidth + 1')
            snap('history-mobile.png')
            print('Phase 4C browser checks passed: empty and populated analytics, charts, details, search, pagination, CSV and mobile',flush=True)
            go('/simulator','EV Safety Simulator')
            wait(lambda:has('Virtual ignition off'),'initial ignition')
            click('Turn ignition on')
            wait(lambda:has('Normal cruise'),'manual normal response')
            field('select','critical')
            wait(lambda:has('Simulated slowdown and hazards') and has('0xD501'),'manual critical response and virtual CAN')
            snap('simulator.png')
            click('Live AI mode')
            wait(lambda:has('Live driver information is unavailable'),'synthetic live input unavailable')
            from unittest.mock import patch
            original=main.streamer.get_latest_telemetry
            packet={'stale':False}
            def pilot():
                data=original()
                return {**data,'source':'webcam','session_active':True,'monitoring_status':'ready',
                        'driver_state':'DISTRACTED','timestamp':time.time()-(15 if packet['stale'] else 0),
                        'active_alert':{'event_type':'DISTRACTED_PHONE'},'risk_cues':['phone_presence']}
            with patch.object(main.streamer,'get_latest_telemetry',side_effect=pilot):
                wait(lambda:has('Phone-related distraction') and has('Visual attention warning'),'live AI state')
                packet['stale']=True
                wait(lambda:has('Live driver information is unavailable'),'stale live AI')
            size(390,844,True)
            assert js('document.documentElement.scrollWidth<=innerWidth+1')
            print('Phase 4D browser checks passed: ignition, demo, virtual CAN, live/missing/stale modes and mobile',flush=True)
            go('/settings','Settings')
            wait(lambda:js('document.querySelector("#ear_threshold")?.value')=='0.22','loaded settings')
            field('#ear_threshold','0.27')
            click('Save settings')
            wait(lambda:has('Settings saved.'),'settings saved')
            assert http.get(api+'/api/config').json()['ear_threshold']==0.27
            assert (work/'settings.json').is_file()
            go('/settings','Settings')
            wait(lambda:js('document.querySelector("#ear_threshold")?.value')=='0.27','settings persisted')
            field('#ear_threshold','-1')
            click('Save settings')
            wait(lambda:js('!!document.querySelector("[role=alert]")'),'invalid setting visible')
            assert http.get(api+'/api/config').json()['ear_threshold']==0.27
            click('Load defaults')
            wait(lambda:js('document.querySelector("#ear_threshold")?.value')=='0.22','settings reset draft')
            click('Save settings')
            wait(lambda:has('Settings saved.'),'defaults applied')
            click('Capture neutral baseline')
            wait(lambda:has('Waiting for valid frontal webcam samples.'),'synthetic rejected for calibration')
            from unittest.mock import patch
            original=main.streamer.get_latest_telemetry
            def neutral():
                return {**original(),'source':'webcam','monitoring_status':'ready','timestamp':time.time(),
                        'ear':.28,'mar':.16,'yaw':2,'pitch':-1,'roll':0,'driver_state':'NORMAL', 'raw_signals':{'ear':.28,'mar':.16,'yaw':2,'pitch':-1,'roll':0}}
            with patch.object(main.streamer,'get_latest_telemetry',side_effect=neutral):
                wait(lambda:has('Reference captured.'),'calibration reference review')
            click('Apply reference')
            click('Save settings')
            wait(lambda: http.get(api+'/api/settings').json()['config']['neutral_ear']==.28,'neutral EAR applied')
            wait(lambda:has('Settings saved.'),'calibration settings response')
            click('Performance')
            wait(lambda:has('Performance loaded.'),'performance preset draft')
            click('Save settings')
            wait(lambda: http.get(api+'/api/settings').json()['config']['video_fps_limit']==16,'performance preset saved')
            wait(lambda:has('Settings saved.'),'performance settings response')
            click('Save reference')
            wait(lambda:has('Neutral reference saved in this browser.'),'reference saved')
            go('/settings','Settings')
            wait(lambda:has('Reference saved'),'reference persists')
            click('Reset reference')
            wait(lambda:has('Saved reference cleared.'),'reference reset')
            snap('settings.png')

            go('/evaluation','Testing and Evaluation')
            wait(lambda:has('Not Yet Evaluated') and has('Ground-truth intervals'),'initial evaluation state')
            import cv2, numpy as np
            path=work/'blank.avi'
            writer=cv2.VideoWriter(str(path),cv2.VideoWriter_fourcc(*'MJPG'),10,(96,64))
            assert writer.isOpened()
            for i in range(12): writer.write(np.zeros((64,96,3),dtype=np.uint8))
            writer.release()
            cdp('DOM.enable')
            root=cdp('DOM.getDocument')['root']['nodeId']
            chooser=cdp('DOM.querySelector',nodeId=root,selector='input[type=file]')['nodeId']
            cdp('DOM.setFileInputFiles',nodeId=chooser,files=[str(path)])
            field('textarea','start_sec,end_sec,label\n0,1,normal')
            field('#evaluation-condition','Synthetic blank clip')
            click('Run offline evaluation')
            wait(lambda:has('Replay results') and has('12 decoded frames') and has('No valid facial measurements'),'offline upload and replay',40)
            assert has('Not Yet Evaluated') and has('UNAVAILABLE')
            cdp('Page.setDownloadBehavior',behavior='allow',downloadPath=str(work.resolve()))
            click('Export report')
            wait(lambda:bool(list(work.glob('drivesense-evaluation-*.json'))),'report downloaded')
            report=json.loads(next(work.glob('drivesense-evaluation-*.json')).read_text())
            assert report['condition']=='Synthetic blank clip' and report['frames']==12 and report['metrics']['status']=='not_evaluated'
            snap('evaluation.png')
            size(390,844,True)
            assert js('document.documentElement.scrollWidth<=innerWidth+1')
            for route,title in [('/','DriveSense'),('/dashboard','Overview Dashboard'),('/monitor','Live Monitoring'),
                                ('/analytics','Analytics'),('/simulator','EV Safety Simulator'),('/history','Event History'),
                                ('/evaluation','Testing and Evaluation'),('/settings','Settings')]:
                go(route,title)
                assert js('document.documentElement.scrollWidth<=innerWidth+1'),route
                if route=='/dashboard':
                    wait(lambda:has('Recorded sessions') and has('System health'),'overview regression')
                if route=='/monitor':
                    wait(lambda:has('Telemetry connected') and has('Synthetic preview') and js('document.querySelector("img[src*=video_feed]")?.naturalWidth>0'),'live monitor regression')
            print('Phase 4E browser checks passed: persisted settings/validation/reset, neutral capture/save/reset, real video decode/report export, all eight routes and mobile',flush=True)
            go('/dashboard','Overview')
            wait(lambda:main.streamer.stream_clients==0,'all browser MJPEG streams released before restart',8)
            stop_started=time.monotonic()
            server.should_exit=True
            thread.join(15)
            assert not thread.is_alive(),'initial backend shutdown'
            assert time.monotonic()-stop_started < 4, 'backend shutdown reached its graceful timeout'
            wait(lambda:has('Backend offline.'),'dashboard offline after backend shutdown')
            server=uvicorn.Server(uvicorn.Config(main.app,host='127.0.0.1',port=18107,log_level='warning',timeout_graceful_shutdown=4))
            thread=Thread(target=server.run,daemon=True)
            thread.start()
            wait(lambda:http.get(api+'/').status_code==200,'backend restart',30)
            wait(lambda:has('Recorded session time') and not has('Backend offline.'),'dashboard recovered after restart')
            assert not exceptions,exceptions
            print('Phase 7 browser integration passed including backend recovery',flush=True)
    finally:
        if chrome:
            try:
                address=http.get(f'http://127.0.0.1:{debug}/json/version').json()['webSocketDebuggerUrl']
                with connect(address,proxy=None,open_timeout=2) as control:
                    control.send(json.dumps({'id':1,'method':'Browser.close'}))
                chrome.wait(10)
            except Exception:
                chrome.terminate()
                chrome.wait(10)
        if vite:
            vite.terminate()
            vite.wait(10)
        server.should_exit=True
        thread.join(15)
        assert not thread.is_alive(),'Test server shutdown'
        assert (hashlib.sha256(real.read_bytes()).hexdigest() if real.exists() else None)==before,'Real database changed during tests'
        print('Real SQLite file unchanged',flush=True)
