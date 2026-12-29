"""Isolated sleep form regression. Use IRONLOG_URL for read-only deployment checks."""
import functools, os, threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass

root=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
url=os.getenv('IRONLOG_URL',f'http://127.0.0.1:{server.server_port}/')
with sync_playwright() as pw:
    for engine in [pw.webkit,pw.chromium]:
        opts=dict(executable_path=engine.executable_path) if engine==pw.webkit else dict(
            executable_path=os.getenv('IRONLOG_CHROMIUM_PATH'),args=['--single-process','--disable-gpu','--no-sandbox'])
        b=engine.launch(**opts)
        page=b.new_page(is_mobile=True,has_touch=True,viewport={'width':428,'height':926},locale='en-US')
        page.set_default_timeout(10000)
        page.add_init_script('window.__IRONLOG_TEST_LOCAL_ONLY__=true')
        page.goto(url)
        page.locator('a[data-page=sleep]').click()
        page.locator('.sleep-submit').wait_for()
        def box(selector): return page.locator(selector).bounding_box()
        for w,h in [(428,926),(390,844),(375,812),(360,800),(320,568)]:
            page.set_viewport_size(dict(width=w,height=h))
            for filled in [False,True]:
                page.locator('[name=bedtime]').fill('23:59' if filled else '')
                page.locator('[name=wakeTime]').fill('11:59' if filled else '')
                page.evaluate('window.scrollTo(0,0)')
                date,bed,wake,quality,headache=[box(f'[name={n}]') for n in ['date','bedtime','wakeTime','quality','headache']]
                gap=wake['x']-bed['x']-bed['width']
                if filled:print(engine.name,w,'date',date['width'],'select',quality['width'],'time',bed['width'],'gap',gap,flush=True)
                assert all(abs(date[k]-other[k])<1 for k in ['x','width'] for other in [quality,headache])
                assert abs(bed['width']-wake['width'])<1 and gap>=11.9
                assert abs(bed['x']-date['x'])<1 and abs(wake['x']+wake['width']-date['x']-date['width'])<1
                assert page.evaluate("""()=>document.documentElement.scrollWidth<=innerWidth &&
                  [...document.querySelectorAll('.sleep-form input')].every(e=>parseFloat(getComputedStyle(e).fontSize)>=16 && e.offsetHeight>=46)""")
                if filled:
                    for offset in [0,60,150,280,400]:
                        page.evaluate('y=>scrollTo(0,y)',offset)
                        page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))')
                        notes,save,nav=map(box,['[name=notes]','.sleep-submit','.sidebar'])
                        assert save['y']>=notes['y']+notes['height'] or save['y']+save['height']<=notes['y']
                        if page.locator('.sleep-actions').evaluate("e=>getComputedStyle(e).position==='sticky'"):
                            assert save['y']+save['height']<=nav['y'],(w,offset,save,nav)
                page.locator('[name=notes]').evaluate("e=>e.scrollIntoView({block:'center'})")
                notes,save,nav=map(box,['[name=notes]','.sleep-submit','.sidebar'])
                assert notes['y']+notes['height']<=save['y'] and save['y']+save['height']<=nav['y']+1,(notes,save,nav)
        if not os.getenv('IRONLOG_URL'):
            page.locator('[name=notes]').fill('Fixture only')
            page.locator('.sleep-submit').click()
            page.reload()
            page.locator('.sleep-record').wait_for()
            assert 'Fixture only' in page.locator('.sleep-record').inner_text()
        b.close()
server.shutdown()
