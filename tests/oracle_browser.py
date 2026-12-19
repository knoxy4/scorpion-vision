"""Optional smoke test. Run from repo root with Playwright and Chromium installed."""
from pathlib import Path
from playwright.sync_api import sync_playwright
fake = """
export class ScorpionVisionEngine {
  async init() {}
  analyzeFrame(video,now,mode){
    if (mode !== 'oracle') throw Error('mode');
    const board = document.querySelector('.o-tile');
    if (window.ghost && board) throw Error('sampled memory board');
    const pos = document.querySelector('.o-dot') || [...document.querySelectorAll('.o-tile')].find(el=>el.textContent==='Crown');
    const x=pos?(parseFloat(pos.style.left)-50)/34:-1;
    const y=pos?(parseFloat(pos.style.top)-50)/31:-1;
    const p=Array.from({length:478},()=>({x:.4,y:.4}));
    p[133].x=p[263].x=.5;
    p[468]=p[473]={x:.45+x*.01,y:.4+y*.01};
    return {face:{faceLandmarks:[p]},blendshapes:{},gazeX:x*.3,gazeY:y*.3,headYaw:0,headPitch:0};
  }
}
"""
with sync_playwright() as pw:
    browser=pw.chromium.launch(args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
    p=browser.new_page(viewport={'width':1280,'height':720})
    errors=[]
    p.on("pageerror",lambda e:errors.append(str(e)))
    def serve(r):
        url=r.request.url
        if not url.startswith('http://localhost:8765/'): return r.abort()
        name=url.split('8765/')[1] or 'index.html'
        if name=='js/vision_engine.js': return r.fulfill(body=fake,content_type='text/javascript')
        if name.startswith('api/'): return r.fulfill(json={})
        return r.fulfill(path=Path('frontend')/name)
    p.route('**/*',serve)
    p.goto('http://localhost:8765/')
    p.keyboard.press('5')
    def click(id): p.locator(f'#oracle [data-action="{id}"]').click(timeout=3500)
    click('setup')
    p.locator('.o-preview video').wait_for(timeout=4000)
    click('calibrate')
    p.locator('[data-action=start]').wait_for(timeout=27000)
    print('calibration',p.locator('#oracle [role=status]').inner_text(),flush=True)
    for mode in ('natural','shuffle','ghost'):
        click(mode)
        p.evaluate('ghost => window.ghost = ghost',mode=='ghost')
        click('start')
        # Simulated gaze on blank frames is top left. Its object is randomized.
        expected = p.locator('.o-tile').first.text_content() if mode=='ghost' else 'Crown'
        p.locator('.o-guess').wait_for(timeout=22000)
        assert p.locator('.o-guess').text_content()==expected
        assert not p.locator('.o-options').is_visible()
        print('revealed before feedback',mode,flush=True)
        if mode=='natural':
            click(6)
        elif mode=='shuffle':
            click('other')
            click(0)
        click('menu')
    stats=p.evaluate("JSON.parse(localStorage.getItem('scorpion.oracle.v1'))")
    assert stats['natural']['hits']==1
    assert stats['shuffle']['n']==1 and stats['shuffle']['hits']==0
    assert stats['ghost']['n']==0 and stats['ghost']['skipped']==1
    click('start')
    p.keyboard.press('Escape')
    p.wait_for_timeout(250)
    assert p.evaluate("document.querySelector('#oracle video').srcObject===null")
    assert not errors,errors
    browser.close()
