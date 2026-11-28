const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path');
const mode = process.argv[2] || 'preview', out = process.argv[3];
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  page.on('pageerror', e => console.log('ERR', e.message));
  await page.goto('file://' + path.join(__dirname, process.env.HTML || 'rail5.html'));
  await page.waitForFunction('window.ready === true', null, { timeout: 30000 });
  if (mode === 'sfx') { fs.writeFileSync(out, JSON.stringify(await page.evaluate(() => ({ dur: window.DUR, sfx: window.SFX })))); }
  else if (mode === 'preview') {
    for (const t of process.argv.slice(4).map(Number)) { await page.evaluate(t => seek(t), t); await page.screenshot({ path: path.join(out, `p_${t}.png`) }); }
  } else {
    const fps = 30, dur = await page.evaluate(() => window.DUR), N = Math.round(dur * fps);
    const a = +(process.env.FROM || 0), b = +(process.env.TO || N);
    const ff = spawn('ffmpeg', ['-y', '-f', 'image2pipe', '-framerate', String(fps), '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '17', '-preset', 'medium', out], { stdio: ['pipe', 'ignore', 'inherit'] });
    for (let f = a; f < Math.min(b, N); f++) {
      await page.evaluate(t => seek(t), f / fps);
      const buf = await page.screenshot({ type: 'jpeg', quality: 92 });
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    }
    ff.stdin.end(); await new Promise(r => ff.on('close', r));
  }
  await browser.close();
})();
