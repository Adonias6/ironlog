"""Local UI smoke test (requires Python playwright/openpyxl and Chromium)."""
from pathlib import Path
import functools, threading, tempfile, os
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
from openpyxl import load_workbook
ROOT=Path(__file__).resolve().parents[1]
handler=functools.partial(SimpleHTTPRequestHandler,directory=str(ROOT))
server=ThreadingHTTPServer(('127.0.0.1',0),handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/'
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
 browser=p.chromium.launch(headless=True,executable_path=os.environ.get('IRONLOG_CHROMIUM_PATH'),args=['--no-sandbox']); context=browser.new_context(viewport={'width':1280,'height':900},accept_downloads=True); page=context.new_page(); errors=[];page.on('pageerror',lambda e: errors.append(str(e)));page.goto(url);page.locator('#stats').wait_for(); assert page.get_by_text('No training data yet').count()==2
 page.locator('a[data-page="log"]').click();page.locator('#date').fill('2026-12-29');page.locator('#session').fill('Push A');page.locator('#exercise').fill('Bench Press');page.get_by_label('Set 1 weight kg').fill('100');page.get_by_label('Set 1 reps').fill('5');page.get_by_label('Set 1 RPE').fill('8');page.locator('#add-set').click();page.get_by_label('Set 2 weight kg').fill('105');page.get_by_label('Set 2 reps').fill('3');page.locator('#submit-log').click();assert '2 sets saved' in page.locator('#notice').inner_text();page.locator('a[data-page="dashboard"]').click();page.locator('#period').select_option('all'); assert '815' in page.locator('#stats').inner_text();assert page.locator('#strength-chart svg').count()==1
 page.screenshot(path='/tmp/ironlog-desktop.png',full_page=True);page.reload();page.locator('#period').select_option('all');assert '815' in page.locator('#stats').inner_text();page.locator('a[data-page="history"]').click();assert page.locator('tbody tr').count()==2;page.get_by_role('button',name='Edit').first.click();page.get_by_label('Set 1 reps').fill('6');page.locator('#submit-log').click();assert 'Set updated.' in page.locator('#notice').inner_text();page.locator('a[data-page="data"]').click();
 with page.expect_download() as download:page.locator('#xlsx-export').click()
 path=Path(tmp)/'raw.xlsx';download.value.save_as(path);book=load_workbook(path);values=list(book['Raw Sets'].values);assert len(values)==3;assert values[1][3]=='Bench Press';assert values[1][6]==6;book.save(Path(tmp)/'resaved.xlsx');print('Excel export: verified raw sheet and edited reps')
 # Fresh browser context: Excel-generated compressed archive import and restore.
 fresh=browser.new_context(viewport={'width':390,'height':844});mobile=fresh.new_page();mobile.on('pageerror',lambda e: errors.append(str(e)));mobile.goto(url+'#data');mobile.on('dialog',lambda dialog:dialog.accept());mobile.locator('#xlsx-import').set_input_files(str(Path(tmp)/'resaved.xlsx'));mobile.get_by_text('2 sets imported and merged.').wait_for();mobile.locator('a[data-page="dashboard"]').click();mobile.locator('#period').select_option('all');assert '915' in mobile.locator('#stats').inner_text();assert mobile.evaluate('document.documentElement.scrollWidth <= window.innerWidth');mobile.screenshot(path='/tmp/ironlog-mobile.png',full_page=True);assert not errors,errors;print('UI smoke test passed: log, edit, persist, export, import, dashboard and mobile layout');browser.close()
server.shutdown()
