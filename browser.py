"""Chromium product checks. No personal files or third-party fixtures."""
from contextlib import contextmanager
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import shutil
import subprocess
from hashlib import sha256
import sys

from playwright.sync_api import sync_playwright, expect
from release import ROOT, WEB, stage

@contextmanager
def site(live):
    if live:
        yield 'https://loaff123.github.io/pickpair/'
        return
    with TemporaryDirectory() as temp:
        stage(Path(temp)/'pickpair')
        handler = partial(SimpleHTTPRequestHandler, directory=temp)
        with ThreadingHTTPServer(('127.0.0.1',0), handler) as server:
            thread=Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                yield f'http://127.0.0.1:{server.server_port}/pickpair/'
            finally:
                server.shutdown()
                thread.join()


def exercise(browser, url, dest, width, height):
    page = browser.new_page(viewport=dict(width=width,height=height))
    page.set_default_timeout(12000)
    errors, requests = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('requestfailed', lambda r: errors.append(r.url))
    page.on('console',lambda x: errors.append(x.text) if x.type in ['warning','error'] else None)
    page.on('response',lambda r: errors.append(r.url) if r.status>=400 else None)
    page.context.on('request',lambda r: requests.append((r.method,r.url)))

    def fits():
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
    def download(name):
        with page.expect_download() as pending:
            page.click('#'+name.split('.')[0])
        assert pending.value.suggested_filename==name
        assert pending.value.path().read_bytes()==(dest/'cli'/name).read_bytes(),name
    def upload(name,raw):
        page.set_input_files('#file',dict(name=name,mimeType='text/csv',buffer=raw))

    page.goto(url)
    page.wait_for_selector('#scores .score')
    page.reload()
    expect(page.locator('#scores')).to_contain_text('2,005 baskets')
    expect(page.locator('#scores')).to_contain_text('+17')
    expect(page.locator('#scores')).to_contain_text('+21')
    expect(page.locator('#swaps')).to_contain_text('23084')
    expect(page.get_by_role('spinbutton',name='Max lost')).to_have_count(1)
    expect(page.locator('html')).to_have_attribute('lang','en')
    fits()
    page.screenshot(path=dest/f'en-{width}.png',full_page=True)
    for name in ['input.csv','plan.json','next.csv','changes.csv']:
        download(name)
    page.select_option('#period','later')
    expect(page.locator('#rows')).to_contain_text('Lost')
    page.focus('#more')
    page.keyboard.press('Space')
    expect(page.locator('#page')).to_have_text('2 / 2')
    page.click('#prev')
    page.select_option('#sku','20712')
    page.focus('#protect')
    page.keyboard.press('Enter')
    expect(page.locator('#locks')).to_contain_text('20712')
    expect(page.locator('#swaps')).not_to_contain_text('20712')
    page.fill('#cap','')
    expect(page.locator('#locks button')).to_be_disabled()
    page.fill('#cap','2')
    page.click('#locks button')
    expect(page.locator('#swaps')).to_contain_text('20712')
    page.click('#lang')
    expect(page.locator('html')).to_have_attribute('lang','zh-CN')
    expect(page.locator('#scores')).to_contain_text('后期回放')
    fits()
    page.evaluate('scrollTo(0,0)')
    page.screenshot(path=dest/f'zh-{width}.png',full_page=True)
    page.select_option('#month','1')
    page.select_option('#slots','256')
    expect(page.locator('#scores')).to_contain_text('-2')
    expect(page.locator('#evidence')).to_contain_text('超过')
    page.check('#multi')
    expect(page.locator('#results')).to_be_visible()
    page.select_option('#month','5')
    page.select_option('#slots','48')
    expect(page.locator('#planNote')).to_contain_text('3 个')
    expect(page.locator('#swaps')).to_contain_text('21733')
    page.click('#reverse')
    expect(page.locator('#scores')).to_contain_text('-2')
    page.click('#together')
    expect(page.locator('#planNote')).to_contain_text('3 个')
    page.select_option('#source','pair')
    expect(page.locator('#planNote')).to_contain_text('12 个')
    expect(page.locator('#scores')).to_contain_text('+10')
    page.select_option('#moves','1')
    expect(page.locator('#swaps')).to_contain_text('COCOA')
    page.select_option('#moves','0')
    expect(page.locator('#swaps')).to_contain_text('保持不变')
    page.select_option('#moves','2')
    page.fill('#cap','-1')
    expect(page.locator('#error')).to_be_visible()
    expect(page.locator('#ledger')).to_be_hidden()
    page.fill('#cap','0')
    expect(page.locator('#swaps')).to_contain_text('保持不变')
    page.click('#reset')
    expect(page.locator('#scores')).to_contain_text('+10')
    before=len(requests)
    upload('broken.csv',(ROOT/'examples/broken.csv').read_bytes())
    expect(page.locator('#error')).to_be_visible()
    expect(page.locator('#downloads')).to_be_hidden()
    upload('case-'+'x'*120+'.csv',b'kind,count,items\nrack,0,A B\norder,40,X Y\n')
    expect(page.locator('#scores')).to_contain_text('+40')
    expect(page.locator('.score')).to_have_count(1)
    fits()
    upload('oct.csv',(dest/'cli/input.csv').read_bytes())
    expect(page.locator('#scores')).to_contain_text('+17')
    download('plan.json')
    assert requests[before:]==[],requests[before:]
    for name in WEB:
        if name=='.nojekyll':
            continue
        data=page.evaluate("""async name=>{
            const r=await fetch(name,{cache:'no-store'})
            if(!r.ok) throw Error(name)
            return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await r.arrayBuffer())))
        }""",name)
        assert bytes(data)==sha256((ROOT/name).read_bytes()).digest(),name
    assert not errors,errors
    assert all(m=='GET' and u.startswith(url) for m,u in requests),requests
    page.close()
    print('PASS',width,height,'assets, layout, keyboard, language, coverage, file privacy, downloads')


if __name__=='__main__':
    output=Path(sys.argv[1]).resolve()
    output.mkdir(parents=True)
    subprocess.run(['node','cli.mjs','demo',output/'cli'],cwd=ROOT,
                   check=True,stdout=subprocess.DEVNULL)
    with site('--live' in sys.argv) as base, sync_playwright() as p:
        with p.chromium.launch(executable_path=shutil.which('chromium')) as b:
            print(base,b.version)
            for view in [(1366,900),(390,844),(320,720),(768,1024)]:
                exercise(b,base,output,*view)
