"""Run from the project root using Playwright's simulated camera."""
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    b=pw.chromium.launch(args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
    p=b.new_page()
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    # Accelerate instrument time, supplying one deterministic decoded frame per tick.
    p.add_init_script("""
      let clock=0;performance.now=()=>clock+=55;
      Object.defineProperty(HTMLVideoElement.prototype,'currentTime',{get(){return clock/1000}});
    """)
    fake="""
    export class ScorpionVisionEngine {
      async init(){
        this._visionMod={HandLandmarker:{createFromOptions:async()=>({
          close(){},detectForVideo(){
            if(!document.querySelector('#oracle main').textContent.includes('Locked'))throw Error('early throw');
            return {landmarks:[]}
          }
        })}};
      }
      analyzeFrame(){
        const dot=document.querySelector('.o-dot');
        const x=dot?(parseFloat(dot.style.left)-50)/34:-1;
        const y=dot?(parseFloat(dot.style.top)-50)/31:-1;
        const p=Array.from({length:478},()=>({x:.4,y:.4}));
        p[133].x=p[263].x=.5;p[468]=p[473]={x:.45+x*.01,y:.4+y*.01};
        if(window.recall && document.querySelector('.v-item'))throw Error('sampled preview');
        return {face:{faceLandmarks:[p]},blendshapes:{},gazeX:x*.3,gazeY:y*.3,headYaw:0,headPitch:0};
      }
    }"""
    def serve(r):
        if not r.request.url.startswith('http://localhost:8765/'):return r.abort()
        name=r.request.url.split('8765/')[1] or 'index.html'
        if name=='js/vision_engine.js':return r.fulfill(body=fake,content_type='text/javascript')
        if name.startswith('api/'):return r.fulfill(json={})
        r.fulfill(path=Path('frontend')/name)
    p.route('**/*',serve)
    p.set_default_timeout(17000)
    p.goto('http://localhost:8765/')
    p.keyboard.press('6')
    def click(id):p.locator(f'[data-action="{id}"]').click()
    click('v-setup')
    click('calibrate')
    p.get_by_text('Recalibrate',exact=True).wait_for()
    for i in range(6):
        click('v-'+str(i))
        if i==0:p.locator('#v-file').set_input_files('docs/oracle-deck.png')
        if i==5:
            p.fill('#v-count','1')
            p.fill('#v-recall','3')
            p.check('#v-signals')
            click('v-save')
            p.evaluate('window.recall=true')
        click('v-start')
        if i in [1,2,5]:click('answer-0')
        if i==0:p.locator('.v-map').first.wait_for()
        if i==3:p.locator('[data-action=v-next]').wait_for()
        if i==4:p.get_by_text('Mean nose error',exact=False).wait_for()
        click('menu')
        print('Completed',i,flush=True)
    click('v-history')
    assert p.locator('.v-row').count()==6
    assert 'blinks' in p.locator('.v-row').first.inner_text()
    assert not errors,errors
    b.close()
