"""Run against a clean local origin only, with cloud startup disabled."""
from datetime import date, timedelta
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright
import threading, os, functools

root=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(SimpleHTTPRequestHandler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/'
with sync_playwright() as pw:
    for w,h in [(320,568),(390,844),(1280,900)]:
        b=pw.chromium.launch(executable_path=os.getenv('IRONLOG_CHROMIUM_PATH'),
            args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--single-process'])
        p=b.new_page(viewport=dict(width=w,height=h),is_mobile=w<700,has_touch=w<700)
        p.set_default_timeout(5000)
        p.add_init_script('window.__IRONLOG_TEST_LOCAL_ONLY__=true')
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        dialogs=[]
        accept_save=False
        accept_replace=False
        def answer(d):
            dialogs.append(d.message)
            if d.type=='prompt': d.accept('History copy')
            elif (accept_save and 'completed' in d.message) or (accept_replace and 'Replace' in d.message): d.accept()
            else: d.dismiss()
        p.on('dialog',answer)
        p.goto(url+'#log')
        q=p.locator
        def nav(name):q(f'a[data-page="{name}"]').click()
        def width():assert p.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
        assert q('#templates').is_hidden()
        q('#session').fill('Fixture')
        q('.exercise-name').fill('Test press')
        q('.weight').fill('30')
        q('.reps').fill('8')
        p.get_by_label('Duplicate last set of exercise 1').click()
        assert q('.reps').nth(1).input_value()=='8'
        q('#keep-template').check()
        assert q('#template-name').input_value()=='Fixture'
        q('#submit-log').click()
        q('.save-template').wait_for()
        assert not dialogs
        q('.save-template').click()
        nav('log')
        assert q('#template-choice option').count()==2
        q('#edit-template').click()
        q('#session').fill('Edited')
        q('.weight').first.fill('40')
        q('#submit-log').click()
        assert q('.exercise-name').input_value()==''
        q('#template-choice').select_option(label='Edited')
        # Cancel a mistaken selection, restoring an existing draft even after reload.
        q('#session').fill('Unfinished')
        q('.exercise-name').fill('Row')
        q('.weight').fill('25')
        q('.reps').fill('9')
        accept_replace=True
        q('#start-template').click()
        accept_replace=False
        p.reload()
        assert q('#cancel-template').is_visible()
        q('#cancel-template').click()
        assert q('#session').input_value()=='Unfinished'
        assert q('.exercise-name').input_value()=='Row'
        assert q('.weight').input_value()=='25'
        assert q('#cancel-template').is_hidden()
        q('#template-choice').select_option(label='Edited')
        accept_replace=True
        q('#start-template').click()
        accept_replace=False
        p.reload()
        assert q('#session').input_value()=='Edited'
        assert q('#date').input_value()==date.today().isoformat()
        assert q('.weight').first.input_value()=='40'
        width()
        p.evaluate('window.scrollTo(0,200)')
        assert q('#submit-log').evaluate('e=>e.getBoundingClientRect().bottom<=innerHeight')
        q('#start-template').click()
        assert 'Replace' in dialogs[-1]
        q('#submit-log').click()
        assert 'completed' in dialogs[-1]
        nav('history')
        assert q('.history-session').count()==1
        assert '40 kg' not in q('#history-table').inner_text()
        nav('log')
        accept_save=True
        q('#submit-log').click()
        q('#history').wait_for()
        assert q('.history-session').count()==2
        assert '40 kg' in q('#history-table').inner_text()
        yesterday=(date.today()-timedelta(days=1)).isoformat()
        p.evaluate("""d=>localStorage.setItem('ironlog.sleep.v1',JSON.stringify({version:1,rows:[
          {date:d,bedtime:'23:21',wakeTime:'07:11',quality:5,headache:true,severity:5,notes:'test'}]}))""",yesterday)
        nav('sleep')
        p.reload()
        for key,value in dict(date=date.today().isoformat(),bedtime='23:21',wakeTime='07:11',headache='',notes='').items():
            assert q(f'[name={key}]').input_value()==value,key
        width()
        p.evaluate('window.scrollTo(0,200)')
        assert q('.sleep-submit').evaluate('e=>e.getBoundingClientRect().bottom<=innerHeight')
        assert not errors,errors
        print('PASS',w,flush=True)
        b.close()
server.shutdown()
