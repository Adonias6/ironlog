import os, tempfile,threading,functools
from datetime import date
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1];server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(SimpleHTTPRequestHandler,directory=str(root)));threading.Thread(target=server.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{server.server_port}/'
with tempfile.TemporaryDirectory() as profile,sync_playwright() as p:
 def launch():return p.chromium.launch_persistent_context(profile,executable_path=os.environ.get('IRONLOG_CHROMIUM_PATH'),headless=True,viewport={'width':390,'height':844},is_mobile=True,has_touch=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--single-process'])
 c=launch();c.add_init_script("window.__IRONLOG_TEST_LOCAL_ONLY__=true");pg=c.pages[0];pg.goto(url+'#log');pg.get_by_label('Exercise 1 name',exact=True).fill('Squat');pg.get_by_label('Exercise 1, set 1 weight kg',exact=True).fill('120');pg.get_by_label('Exercise 1, set 1 reps',exact=True).fill('5');assert '1 set ready' in pg.locator('#draft-status').inner_text();c.close()
 c=launch();c.add_init_script("window.__IRONLOG_TEST_LOCAL_ONLY__=true");pg=c.pages[0];pg.goto(url);pg.locator('#resume-draft').wait_for();pg.locator('#resume-draft').click();assert pg.get_by_label('Exercise 1 name',exact=True).input_value()=='Squat';assert pg.get_by_label('Exercise 1, set 1 weight kg',exact=True).input_value()=='120';pg.locator('#submit-log').click();assert '1 set' in pg.locator('#notice').inner_text();c.close()
 c=launch();c.add_init_script("window.__IRONLOG_TEST_LOCAL_ONLY__=true");pg=c.pages[0];pg.goto(url);pg.locator('#stats').wait_for();assert '600' in pg.locator('#stats').inner_text();assert pg.locator('#resume-draft').is_hidden();c.close();print('PASS: closed/reopened entire mobile browser twice; saved draft then completed workout retained, no file upload')
server.shutdown()
