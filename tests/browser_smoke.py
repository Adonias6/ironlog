"""Phone-first browser regression tests. Requires playwright/openpyxl and Chromium.
Run: python tests/browser_smoke.py (optional IRONLOG_CHROMIUM_PATH).
"""
from datetime import date
from pathlib import Path
import functools, threading, tempfile, os
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
from openpyxl import load_workbook
ROOT = Path(__file__).resolve().parents[1]
handler = functools.partial(SimpleHTTPRequestHandler, directory=str(ROOT))
server = ThreadingHTTPServer(('127.0.0.1',0),handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/'

def nav(page, name):
    page.locator(f'a[data-page="{name}"]').click()
    page.locator(f'#{name}').wait_for(state='visible')

def check_width(page, name):
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth+1'), f'Horizontal overflow: {name}'
    assert page.evaluate('''() => [...document.querySelectorAll('input,textarea,select')].filter(el=>!!el.getClientRects().length).every(el=>parseFloat(getComputedStyle(el).fontSize)>=16)'''), f'Too small inputs: {name}'

with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
    def launch(): return p.chromium.launch(headless=True,executable_path=os.environ.get('IRONLOG_CHROMIUM_PATH'), args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--single-process'])
    errors=[]
    for w,h in [(320,568),(360,800),(390,844),(430,932),(480,900)]:
        browser=launch()
        context=browser.new_context(viewport={'width':w,'height':h},device_scale_factor=2,is_mobile=True,has_touch=True,accept_downloads=True)
        context.add_init_script("window.__IRONLOG_TEST_LOCAL_ONLY__=true");page=context.new_page();page.on('pageerror',lambda e: errors.append(str(e)));page.on('dialog',lambda dialog:dialog.accept())
        page.goto(url); page.get_by_text('No training data yet').first.wait_for(); check_width(page,'dashboard '+str(w))
        nav(page,'log');check_width(page,'log '+str(w));page.locator('#date').fill(date.today().isoformat());page.locator('#session').fill('Push A')
        page.get_by_label('Exercise 1 name',exact=True).fill('Incline Bench Press');page.get_by_label('Exercise 1, set 1 weight kg',exact=True).fill('60');page.get_by_label('Exercise 1, set 1 reps',exact=True).fill('8');
        page.get_by_label('Add set to exercise 1').click();page.get_by_label('Exercise 1, set 2 weight kg',exact=True).fill('70');page.get_by_label('Exercise 1, set 2 reps',exact=True).fill('5');
        page.locator('#add-exercise').click();page.get_by_label('Exercise 2 name',exact=True).fill('Cable Lateral Raise');page.get_by_label('Exercise 2, set 1 weight kg',exact=True).fill('6,25');page.get_by_label('Exercise 2, set 1 reps',exact=True).fill('12');
        page.locator('.exercise-card').nth(1).get_by_role('button',name='RPE & notes').click();page.get_by_label('Exercise 2, set 1 RPE',exact=True).fill('8,5');page.locator('.exercise-notes').nth(1).fill('Controlled tempo');check_width(page,'RPE '+str(w));assert '3 sets ready' in page.locator('#draft-status').inner_text();
        # Draft persists across navigation, reload and browser tab close. No forced download.
        nav(page,'dashboard');nav(page,'log');page.reload();assert page.get_by_label('Exercise 2, set 1 weight kg',exact=True).input_value()=='6,25';assert page.locator('.exercise-card').count()==2
        page.close();context.add_init_script("window.__IRONLOG_TEST_LOCAL_ONLY__=true");page=context.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept());page.goto(url+'#log');assert page.get_by_label('Exercise 1, set 2 reps',exact=True).input_value()=='5';assert 'Controlled tempo'==page.locator('.exercise-notes').nth(1).input_value();
        # Incomplete row is blocked, but remains saved as draft.
        page.get_by_label('Add set to exercise 2').click();page.get_by_label('Exercise 2, set 2 weight kg',exact=True).fill('7,5');page.locator('#submit-log').click();assert 'set 2' in page.locator('#log-error').inner_text();page.get_by_label('Remove exercise 2 set 2').click();
        if w==390: page.screenshot(path='/tmp/ironlog-mobile-log.png',full_page=True)
        page.locator('#submit-log').click();page.locator('#history').wait_for(state='visible');assert '3 sets' in page.locator('#notice').inner_text();assert page.locator('.history-session').count()==1;assert page.locator('.history-exercise').count()==2;assert '6,25 kg' in page.locator('#history-table').inner_text();check_width(page,'history '+str(w));
        nav(page,'dashboard');page.locator('#period').select_option('all');assert '905' in page.locator('#stats').inner_text();assert page.locator('#strength-chart svg').count()==1;page.reload();assert '905' in page.locator('#stats').inner_text();
        if w==390: page.screenshot(path='/tmp/ironlog-mobile-dashboard.png',full_page=True)
        # New draft must survive editing a previously saved set.
        nav(page,'log');page.get_by_label('Exercise 1 name',exact=True).fill('Deadlift');nav(page,'history');page.get_by_label('Edit Incline Bench Press set 1',exact=True).click();page.get_by_label('Exercise 1, set 1 reps',exact=True).fill('9');page.locator('#submit-log').click();assert 'Set updated.' in page.locator('#notice').inner_text();nav(page,'log');assert page.get_by_label('Exercise 1 name',exact=True).input_value()=='Deadlift';
        nav(page,'data');check_width(page,'data '+str(w));
        with page.expect_download() as download:page.locator('#xlsx-export').click()
        path=Path(tmp)/f'raw-{w}.xlsx';download.value.save_as(path);book=load_workbook(path);values=list(book['Raw Sets'].values);assert len(values)==4;assert any(r[3]=='Incline Bench Press' and r[4]==1 and r[6]==9 for r in values[1:]);assert any(r[3]=='Cable Lateral Raise' and r[5]==6.25 and r[7]==8.5 for r in values[1:]);
        # Reimport same file without duplicates; Excel-compressed workbook is accepted.
        saved=Path(tmp)/f'resaved-{w}.xlsx';book.save(saved);page.locator('#xlsx-import').set_input_files(str(saved));page.get_by_text('3 sets imported and merged.').wait_for();assert '3 raw sets' in page.locator('#storage-status').inner_text();
        nav(page,'sleep');check_width(page,'sleep '+str(w))
        date_value=page.locator('input[name=date]').input_value()
        page.locator('input[name=bedtime]').fill('23:30')
        page.locator('input[name=wakeTime]').fill('07:15')
        page.locator('select[name=quality]').select_option('4')
        page.locator('textarea[name=notes]').fill('<img src=x onerror=alert(1)>')
        assert page.locator('.sleep-duration').inner_text()=='Time in bed: 7h 45m'
        page.get_by_role('button',name='Save sleep').click()
        assert page.locator('.sleep-record').count()==1
        assert page.locator('.sleep-avg').inner_text()=='7h 45m'
        assert '0 answered' in page.locator('.headache-frequency').inner_text()
        page.get_by_role('button',name=f'Edit sleep {date_value}').click()
        page.locator('[name=headache]').select_option('yes')
        check_width(page,'headache severity')
        page.locator('[name=severity]').select_option('7')
        page.locator('.sleep-submit').click()
        page.reload()
        assert '7/10' in page.locator('.sleep-record').inner_text()
        assert '1/1' in page.locator('.headache-frequency').inner_text()
        nav(page,'data')
        with page.expect_download() as dl:
            page.locator('#xlsx-export').click()
        with open(dl.value.path(),'rb') as stream:
            book=load_workbook(stream)
            assert tuple(book['Raw Sleep'].values)[1][5:7]==('Yes',7)
        nav(page,'sleep')
        assert page.locator('.sleep-record img').count()==0
        nav(page,'dashboard');check_width(page,'progression dashboard '+str(w))
        assert page.locator('.lift-preview').count()==2
        page.get_by_role('button',name='View Incline Bench Press progression').click()
        assert page.locator('#chart-exercise').input_value()=='Incline Bench Press'
        assert 'Building a picture' in page.locator('#recovery-label').inner_text()
        assert '1 matched day' in page.locator('#matched-count').inner_text()
        assert page.locator('#sleep-training-chart svg circle').count()==1
        page.locator('#chart-metric').select_option('max')
        assert '70 kg' in page.get_by_role('button',name='View Incline Bench Press progression').inner_text()
        nav(page,'sleep')
        check_width(page,'sleep record '+str(w))
        page.reload();assert page.locator('.sleep-record').count()==1
        page.get_by_role('button',name=f'Edit sleep {date_value}').click()
        page.locator('input[name=wakeTime]').fill('08:15')
        page.get_by_role('button',name='Update sleep').click()
        assert page.locator('.sleep-avg').inner_text()=='8h 45m'
        page.get_by_role('button',name=f'Delete sleep {date_value}').click()
        assert page.locator('.sleep-record').count()==0
        assert page.locator('.sleep-avg').inner_text()=='—'
        print(f'PASS {w}×{h}: grouped input, lift cards, sleep comparison, no overflow, save/reload, edit, XLSX',flush=True)
        browser.close()
    browser=launch()
    desktop=browser.new_context(viewport={'width':1280,'height':900});desktop.add_init_script('window.__IRONLOG_TEST_LOCAL_ONLY__=true');page=desktop.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.goto(url);
    page.evaluate('''() => localStorage.setItem('ironlog.v1', JSON.stringify({version:1, rows:[{id:'legacy',date:'2026-12-29',session:'Legacy workout',exercise:'Squat',set:1,weight_kg:125,reps:5,rpe:null,notes:''}]}))''');page.reload();nav(page,'history');assert 'Legacy workout' in page.locator('#history-table').inner_text();nav(page,'dashboard');page.locator('#period').select_option('all');assert '625' in page.locator('#stats').inner_text();print('PASS desktop: existing v1 records remain readable after update',flush=True)
    assert not errors,errors;browser.close()
server.shutdown()
