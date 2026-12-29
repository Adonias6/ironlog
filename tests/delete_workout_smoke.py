from datetime import date, timedelta
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from pathlib import Path
import functools,os
from playwright.sync_api import sync_playwright
base=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(("127.0.0.1",0),functools.partial(SimpleHTTPRequestHandler,directory=str(base)))
Thread(target=server.serve_forever,daemon=True).start()
url=f"http://127.0.0.1:{server.server_port}/#history"
today=date.today().isoformat()
yesterday=(date.today()-timedelta(days=1)).isoformat()
def row(id,exercise,session,day=today,weight=40):
    return {"id":id,"date":day,"session":session,"exercise":exercise,"set":1,"weight_kg":weight,"reps":5,"rpe":None,"notes":""}
rows=[row("a","Bench","Push"),row("b","Fly","Push"),row("c","Fly","Push",yesterday),row("d","Squat","Legs")]
sleep={"id":today,"date":today,"bedtime":"23:00","wakeTime":"07:00","quality":4,"notes":"","durationMinutes":480}
with sync_playwright() as p:
    for w in [320,360,390,430,480,1280]:
        browser=p.chromium.launch(headless=True,executable_path=os.environ.get("IRONLOG_CHROMIUM_PATH"),args=["--no-sandbox","--disable-dev-shm-usage","--single-process"])
        context=browser.new_context(viewport={"width":w,"height":850},is_mobile=w<500,has_touch=w<500)
        context.add_init_script("window.__IRONLOG_TEST_LOCAL_ONLY__=true")
        page=context.new_page(); errors=[]; page.on("pageerror",lambda e: errors.append(str(e)))
        page.goto(url)
        page.evaluate("""({rows,sleep})=>{localStorage.setItem('ironlog.v1',JSON.stringify({version:1,rows}));localStorage.setItem('ironlog.sleep.v1',JSON.stringify({version:1,rows:[sleep]}));}""",{"rows":rows,"sleep":sleep})
        page.reload()
        assert page.locator(".history-session").count()==3
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
        name=f"Delete workout Push on {today}"
        target=page.get_by_role("button",name=name,exact=True)
        page.locator("#history-search").fill("Bench")
        assert "1 of 2 sets" in page.locator(".history-session-heading").inner_text()
        messages=[]
        def cancel(d):
            messages.append(d.message);d.dismiss()
        page.once("dialog",cancel);target.click()
        assert "all 2 sets across 2 exercises" in messages[0] and "hidden by search" in messages[0]
        assert target.count()==1
        page.once("dialog",lambda d:d.accept());target.click()
        assert "Workout deleted. 2 sets removed." in page.locator("#notice").inner_text()
        page.locator("#history-search").fill("")
        assert page.locator(".history-session").count()==2
        assert target.count()==0
        assert page.get_by_role("button",name=f"Delete workout Push on {yesterday}",exact=True).count()==1
        assert page.get_by_role("button",name=f"Delete workout Legs on {today}",exact=True).count()==1
        page.reload();assert page.locator(".history-session").count()==2
        page.locator('a[data-page="sleep"]').click()
        assert page.locator(".sleep-record").count()==1
        assert not errors,errors
        print(f"PASS {w}px: cancel, whole workout including hidden exercise, preserve other sessions/dates/sleep, reload",flush=True)
        browser.close()
server.shutdown()
