const $ = (id) => document.getElementById(id);
const pct = (x) => (x == null ? '-' : Math.round(x * 100) + '%');
const dark = () => matchMedia('(prefers-color-scheme: dark)').matches;
function draw(canvas, rows) {
  const cols = rows[0].length;
  canvas.width = cols; canvas.height = rows.length; canvas.style.height = Math.max(rows.length * 6, 200) + 'px';
  const ctx = canvas.getContext('2d'), img = ctx.createImageData(cols, rows.length), base = dark() ? [31, 31, 29] : [247, 247, 245];
  rows.forEach((counts, y) => {
    const max = Math.max(1, ...counts);
    counts.forEach((v, x) => {
      const t = Math.sqrt(v / max), i = (y * cols + x) * 4;
      img.data[i] = base[0] + (240 - base[0]) * t;
      img.data[i + 1] = base[1] + (150 - base[1]) * t;
      img.data[i + 2] = base[2] + (40 - base[2]) * t;
      img.data[i + 3] = 255;
    });
  });
  ctx.putImageData(img, 0, 0);
}
function stats(rows) {
  let top = 0, unused = 0;
  for (const r of rows) {
    const total = r.reduce((a, b) => a + b, 0) || 1, sorted = [...r].sort((a, b) => b - a);
    top += sorted.slice(0, Math.ceil(r.length / 4)).reduce((a, b) => a + b, 0) / total;
    unused += r.filter((c) => c === 0).length;
  }
  return { conc: top / rows.length, unused };
}
async function tick() {
  let d;
  try { d = await (await fetch('/api/experts', { cache: 'no-store' })).json(); } catch { return; }
  const live = d && d.heat && d.heat.length;
  $('liveOff').style.display = live ? 'none' : 'block';
  $('live').style.display = live ? 'block' : 'none';
  if (live) {
    $('gen').textContent = d.generatedTokens.toLocaleString();
    $('overlap').textContent = pct(d.nextTokenOverlap);
    $('conc').textContent = pct(d.concentration);
    $('unused').textContent = d.unusedExperts.toLocaleString();
    draw($('heat'), d.heat.map((L) => L.counts));
    $('legend').textContent = `${d.heat.length} layers x ${d.heat[0].counts.length} experts, ${d.nUsed} used per token.`;
  }
  const p = d && d.prompt && d.prompt.layers && d.prompt.layers.length ? d.prompt : null;
  $('readOff').style.display = p ? 'none' : 'block';
  $('read').style.display = p ? 'block' : 'none';
  if (p) {
    const s = stats(p.layers);
    $('rprompts').textContent = (p.prompts || 0).toLocaleString();
    $('rconc').textContent = pct(s.conc);
    $('runused').textContent = s.unused.toLocaleString();
    $('rwhen').textContent = p.updated ? new Date(p.updated).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '-';
    draw($('rheat'), p.layers);
    $('rlegend').textContent = `${p.layers.length} layers x ${p.layers[0].length} experts.`;
  }
}
tick();
setInterval(tick, 2000);
