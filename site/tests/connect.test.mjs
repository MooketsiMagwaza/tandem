// Two pages in one browser stand in for the laptop and the phone. The laptop's camera is a picture of the phone's own code.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { launch, serve, wait } from '../tools/browser.mjs'
const SHOTS = process.env.SHOTS
let site, browser
before(async () => {
  site = await serve()
  // With the camera allowed a browser gives its real address, and this one has only a stand-in for a camera.
  browser = await launch('--disable-features=WebRtcHideLocalIpsWithMdns')
})
after(async () => {
  await browser?.close()
  site?.close()
})
const text = (s) => `document.querySelector('${s}').textContent`,
  shown = (s) => `!!document.querySelector('${s}')?.checkVisibility()`,
  click = (s) => `document.querySelector('${s}').click()`
async function pair() {
  const laptop = await browser.page(site.url + 'connect/')
  await laptop.run(`(()=>{
    const c=document.createElement('canvas');c.width=1280;c.height=720;const g=c.getContext('2d')
    window.hold=(src)=>{const i=new Image();i.onload=()=>{window.held=i};i.src=src}
    setInterval(()=>{g.fillStyle='#777';g.fillRect(0,0,1280,720);if(window.held){g.save();g.translate(640,360);g.rotate(.12);g.drawImage(window.held,-190,-190,380,380);g.restore()}},60)
    navigator.mediaDevices.getUserMedia=async()=>window.eye=c.captureStream(15)
  })()`)
  await laptop.run(click('#with-camera'))
  await laptop.until(`!!document.querySelector('#offer').dataset.link`)
  const link = await laptop.run(`document.querySelector('#offer').dataset.link`)
  const phone = await browser.page(link, { width: 390, height: 844 })
  assert.equal(await phone.run('location.hash'), '')
  if (SHOTS) (await laptop.shot(SHOTS + '/codes.png'), await phone.shot(SHOTS + '/join.png'))
  await phone.run(click('#join'))
  await phone.until(shown('#reply'))
  if (SHOTS) await phone.shot(SHOTS + '/reply.png')
  await laptop.run(`hold(${JSON.stringify(await phone.run(`document.querySelector('#reply').toDataURL()`))})`)
  await laptop.until(shown('#screen'))
  await phone.until(shown('#screen'))
  return { laptop, phone }
}
test('a code each way connects two browsers, and they do what the page says', async () => {
  const { laptop, phone } = await pair()
  assert.equal(await laptop.run(`window.eye.getTracks().every(t=>t.readyState==='ended')`), true, 'the camera is still on')

  // Text arrives as text, whatever it looks like.
  const words = '<img src=x onerror=alert(1)> at six?'
  for (const [from, to] of [[laptop, phone], [phone, laptop]]) {
    await from.run(`(()=>{const i=document.querySelector('#say input');i.value=${JSON.stringify(words)};document.querySelector('#say').requestSubmit()})()`)
    await to.until(`[...document.querySelectorAll('#thread p:not(.mine)')].some(p=>p.textContent===${JSON.stringify(words)})`)
    await from.until(`document.querySelectorAll('#thread .mine').length===1`)
    assert.equal(await to.run(`document.querySelectorAll('#thread img').length`), 0)
  }
  await laptop.run(click('#ring'))
  await laptop.until(`${text('#answer')}==='The phone is ringing'`)

  await laptop.run(click('#ask'))
  await phone.until(shown('#request'))
  if (SHOTS) (await wait(4000), await laptop.shot(SHOTS + '/laptop.png'), await phone.shot(SHOTS + '/phone.png'))
  // Let go early: nothing. A tap is not an answer.
  await phone.run(click('#allow'))
  await wait(1100)
  assert.ok(await phone.run(shown('#request')))
  await phone.run(`document.querySelector('#allow').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))`)
  await laptop.until(`${text('#answer')}.startsWith('The phone said yes')`)
  assert.ok(!(await phone.run(shown('#request'))))
  await laptop.run(click('#ask'))
  await phone.until(shown('#request'))
  await phone.run(click('#deny'))
  await laptop.until(`${text('#answer')}==='The phone said no.'`)

  await phone.run(click('#leave'))
  await laptop.until(`${text('#ended h2')}==='The phone has gone'`)
  assert.equal(await laptop.run(`document.querySelectorAll('#thread p').length`), 0)
  for (const p of [laptop, phone]) {
    assert.deepEqual(p.faults, [])
    assert.deepEqual(p.asked.filter((u) => !u.startsWith(site.url) && !/^(data|blob|about):/.test(u)), [])
    assert.equal(await p.run('localStorage.length+sessionStorage.length'), 0)
  }
})
test('a code from something else is turned away, with a reason', async () => {
  const p = await browser.page(site.url + 'connect/#nonsense', { width: 390, height: 844 })
  await p.run(click('#join'))
  await p.until(`${text('#ended h2')}==='That code didn’t work'`)
  const l = await browser.page(site.url + 'connect/')
  await l.run(click('#without'))
  await l.until(`!!document.querySelector('#offer').dataset.link`)
  await l.run(`(()=>{document.querySelector('#pasted').value='https://example.com';document.querySelector('#paste form').requestSubmit()})()`)
  await l.until(`${text('#status')}.startsWith('That was another code')`)
  assert.deepEqual([...p.faults, ...l.faults], [])
})
test('two devices that can’t reach each other are told why', async () => {
  const l = await browser.page(site.url + 'connect/')
  await l.run(click('#without'))
  await l.until(`!!document.querySelector('#offer').dataset.link`)
  // An address kept for examples: nobody answers there.
  const answer = ['1', 'abcd', 'x'.repeat(24), 'ab'.repeat(32), '192.0.2.1:9'].map(encodeURIComponent).join('~')
  await l.run(`(()=>{document.querySelector('#pasted').value='${answer}';document.querySelector('#paste form').requestSubmit()})()`)
  await l.until(`${text('#ended h2')}==='They couldn’t find each other'`, 30000)
  assert.match(await l.run(text('#ended .why')), /same Wi-Fi/)
})
test('falling back to paste after a failed preview releases the camera', async () => {
  const p = await browser.page(site.url + 'connect/')
  await p.run(`(()=>{
    navigator.mediaDevices.getUserMedia=async()=>window.eye=document.createElement('canvas').captureStream(1)
    document.querySelector('#camera').play=async()=>{throw Error('Playback blocked')}
  })()`)
  await p.run(click('#with-camera'))
  await p.until(`window.eye && document.querySelector('#paste').open`)
  assert.equal(await p.run(`window.eye.getTracks().every(t=>t.readyState==='ended') && document.querySelector('#camera').srcObject===null`), true)
})
