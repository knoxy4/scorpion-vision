"""Optional smoke test. Run from repo root with Playwright and Chromium installed."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright
sweep = '--sweep' in sys.argv
deck = '--deck' in sys.argv or sweep
fake = """
export class ScorpionVisionEngine {
  async init() {}
  analyzeFrame(video,now,mode){
    if (mode !== 'oracle') throw Error('mode');
    const board = document.querySelector('.o-tile,.o-dealt');
    if (window.ghost && board) throw Error('sampled memory board');
    const pos = document.querySelector('.o-dot,.o-focus') || document.querySelector('[aria-label="King of Diamonds"]')?.parentNode ||
      [...document.querySelectorAll('.o-tile')].find(el=>el.textContent==='Crown');
    const x=pos?(parseFloat(pos.style.left)-50)/34:window.deck?-400/306:-1;
    const y=pos?(parseFloat(pos.style.top)-50)/31:window.deck?-250/186:-1;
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
    if deck:
        click('deck')
        p.evaluate('window.deck=true')
    click('setup')
    p.locator('.o-preview video').wait_for(timeout=4000)
    click('calibrate')
    p.locator('[data-action=start]').wait_for(timeout=36000)
    print('calibration',p.locator('#oracle [role=status]').inner_text(),flush=True)
    if sweep:
        click('lab-train')
        click('sweep')
        p.locator('[data-action=practice]').wait_for(timeout=90000)
        assert p.locator('.ol-training .sampled').count()==52
        print('all 52 calibrated',flush=True)
        click('menu')
        click('ghost')
        p.evaluate('window.ghost=true')
        click('lab-train')
        click('practice')
        p.locator('[data-action=practice]').wait_for(timeout=30000)
        p.reload()
        p.keyboard.press('5')
        click('deck')
        click('ghost')
        click('lab-train')
        assert p.locator('.ol-training .sampled').count()==52
        click('lab-learn')
        with p.expect_download() as download:
            click('download')
        import json
        archive=json.loads(download.value.path().read_text(encoding='utf-8'))
        assert archive['stats']['n']==0 and archive['stats']['lab']['practice']==1
        assert len(archive['trials'])==1
        assert archive['trials'][0]['passes'][0]['trace'][-1][0]<4600
        p.on('dialog',lambda dialog:dialog.accept())
        click('reset')
        click('lab-train')
        assert p.locator('.ol-training .sampled').count()==52
        click('lab-learn')
        with p.expect_download() as download:
            click('download')
        assert json.loads(download.value.path().read_text(encoding='utf-8'))['trials']==[]
        click('clear-map')
        assert p.locator('.ol-training .sampled').count()==0
        assert not errors,errors
        print('reload, Ghost drill, export, game reset and shared map reset passed')
        browser.close()
        sys.exit()
    for mode in ('natural','shuffle','ghost'):
        click(mode)
        p.evaluate('ghost => window.ghost = ghost',mode=='ghost')
        click('start')
        # Simulated gaze on blank frames is top left. Its object is randomized.
        if deck:
            faces = p.locator('.o-dealt .o-card')
            faces.first.wait_for()
            labels = faces.evaluate_all("""cards=>cards.map(c=>{
              const rect=c.getBoundingClientRect();
              if(rect.left<0 || rect.right>innerWidth || rect.top<0 || rect.bottom>innerHeight) throw Error('off screen');
              return c.getAttribute('aria-label');
            })""")
            assert len(set(labels))==len(labels)==52
            expected = labels[0] if mode=='ghost' else 'King of Diamonds'
        else:
            expected = p.locator('.o-tile').first.text_content() if mode=='ghost' else 'Crown'
        p.locator('.o-guess').wait_for(timeout=38000)
        assert expected in p.locator('.o-guess').text_content()
        assert not p.locator('.o-options').is_visible()
        print('revealed before feedback',mode,flush=True)
        if mode=='natural':
            click(51 if deck else 6)
        elif mode=='shuffle':
            click('other')
            click(0)
        click('menu')
    stats=p.evaluate("JSON.parse(localStorage.getItem('scorpion.oracle.v1'))")
    if deck:
        assert 'natural' not in stats
        stats={k.removeprefix('deck-'):v for k,v in stats.items()}
    assert stats['natural']['hits']==1
    assert stats['shuffle']['n']==1 and stats['shuffle']['hits']==0
    assert stats['ghost']['n']==0 and stats['ghost']['skipped']==1
    if deck:
        p.evaluate("window.ghost=false")
        click('natural')
        click('lab-train')
        click('focus')
        p.locator('[data-action=practice]').wait_for(timeout=17000)
        assert p.locator('.ol-training .sampled').count()==8
        click('practice')
        p.locator('[data-action=practice]').wait_for(timeout=22000)
        click('lab-analyze')
        assert p.locator('.ol-matrix rect').count()==2
        click('lab-evolve')
        assert p.locator('progress').get_attribute('value')=='0'
        click('lab-learn')
        with p.expect_download() as download:
            click('download')
        import json
        archive=json.loads(download.value.path().read_text(encoding='utf-8'))
        assert len(archive['trials'])==2
        assert archive['stats']['n']==1 and archive['stats']['lab']['practice']==1
        assert archive['trials'][0]['passes'][0]['trace']
        click('menu')
    click('start')
    p.keyboard.press('Escape')
    p.wait_for_timeout(250)
    assert p.evaluate("document.querySelector('#oracle video').srcObject===null")
    assert not errors,errors
    browser.close()
