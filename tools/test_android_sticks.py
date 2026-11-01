import json
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,args=['--enable-unsafe-swiftshader'])
    context=browser.new_context(**p.devices['Pixel 7'])
    page=context.new_page()
    page.goto('http://localhost:3188/')
    page.get_by_role('button',name='Museum betreten').click(timeout=120000)
    assert page.evaluate('document.pointerLockElement === null')
    # Pause expensive software 3D rendering; real browser touch dispatch and React remain active.
    page.evaluate('window.requestAnimationFrame=()=>0')
    sticks=page.locator('.analog-stick')
    boxes=[sticks.nth(i).bounding_box() for i in range(2)]
    print('boxes',json.dumps(boxes),flush=True)
    page.evaluate("window.touchLog=[];for(const t of ['pointerdown','pointermove','pointerup'])document.addEventListener(t,e=>touchLog.push([t,e.clientX,e.clientY,e.pointerId]),true)")
    cdp=context.new_cdp_session(page)
    def touch(kind,points):
        cdp.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':[{'id':i,'x':x,'y':y,'radiusX':5,'radiusY':5} for i,x,y in points]})
        page.wait_for_timeout(80)
    def pos(i):
        return sticks.nth(i).locator('.analog-thumb').evaluate('(e)=>{let m=new DOMMatrix(getComputedStyle(e).transform);return [m.m41,m.m42]}')
    results=[]
    for i,b in enumerate(boxes):
        x=b['x']+b['width']/2;y=b['y']+b['height']/2
        for name,dx,dy in [('up',0,-30),('down',0,30),('left',-30,0),('right',30,0),('below rim',0,70)]:
            touch('touchStart',[(i,x,y)])
            touch('touchMove',[(i,x+dx,y+dy)])
            value=pos(i);results.append([i,name,value])
            if (value[0]*dx+value[1]*dy)<=0: page.screenshot(path=str(Path(__file__).with_name('android-stick-failure.png')))
            assert (value[0]*dx+value[1]*dy)>0,(i,name,value)
            touch('touchEnd',[])
            assert pos(i)==[0,0],pos(i)
    centers=[(i,b['x']+b['width']/2,b['y']+b['height']/2) for i,b in enumerate(boxes)]
    touch('touchStart',centers)
    touch('touchMove',[(i,x,y+30) for i,x,y in centers])
    assert all(pos(i)[1]>0 for i in range(2))
    page.screenshot(path=str(Path(__file__).with_name('android-sticks-down.png')))
    touch('touchEnd',[(0,centers[0][1],centers[0][2]+30)])
    print('partial release',pos(0),pos(1),flush=True)
    assert pos(0)==[0,0] and pos(1)[1]>0
    touch('touchCancel',[])
    assert all(pos(i)==[0,0] for i in range(2))
    print(json.dumps(results),flush=True)
    print('PASS: directions, lower rim, two fingers, independent release, cancel')
    browser.close()
