function plots(hosts, hours, end, clock) {
  const colors = ['#43d2ff', '#aa85ff', '#54ebae']
  const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null)
  const fmt = (v) => (v === null ? '—' : v.toFixed(1) + '%')
  const series = ['cpu', 'mem', 'disk'].map((key, i) => {
    const samples = hosts.filter((h) => h.history?.[key])
    const data =
      samples.length !== hosts.length || !samples.length
        ? []
        : Array.from({ length: hours * 12 + 1 }, (_, k) =>
            mean(samples.map((h) => h.history[key].at(k - hours * 12 - 1))),
          )
    return {
      name: ['CPU', '内存', '磁盘'][i],
      color: colors[i],
      data,
      current: mean(hosts.map((h) => h[key]).filter(Number.isFinite)),
    }
  })
  const legend = series
    .map(
      (s) =>
        `<span style="--ink:${s.color}"><i></i>${s.name} <b>${fmt(s.current)}</b><small>均 ${fmt(mean(s.data))}</small></span>`,
    )
    .join('')
  const path = (data, w, h, max) =>
    data
      .map((n, i) => `${((i * w) / (data.length - 1)).toFixed(2)},${(h - (n * h) / max).toFixed(2)}`)
      .join(' ')
  function spark(data, ink, bars = false) {
    if (!data || data.length < 2) return ''
    const max = Math.max(...data, 1) * 1.05
    return `<svg class="spark" viewBox="0 0 120 38" aria-hidden="true" preserveAspectRatio="none" style="color:${ink}">${bars ? data.map((v, i) => `<rect x="${(i * 120) / data.length}" y="${38 - (38 * v) / max}" width="${90 / data.length}" height="${(38 * v) / max}" rx="1.3" fill="currentColor" opacity="${0.55 + (0.45 * v) / max}"/>`).join('') : `<polyline fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round" points="${path(data, 120, 37, max)}"/>`}</svg>`
  }
  const at = (index) => clock.format(new Date(end - hours * 3600000 + index * 300000))
  const steps = hours === 24 ? 12 : hours
  function plot() {
    if (!series[0].data.length)
      return `<div class="empty">监控文件提供连续 24 小时的采样后，这里会显示变化曲线。</div>`
    const ticks = Array.from(
      { length: steps + 1 },
      (_, i) => `<span style="left:${(100 * i) / steps}%">${at((i * hours * 12) / steps)}</span>`,
    ).join('')
    const yTicks = Array.from(
      { length: 11 },
      (_, i) => `<span style="bottom:${10 * i}%">${10 * i}%</span>`,
    ).join('')
    const lines = series
      .map((s, i) => {
        const pts = path(s.data, 800, 240, 100)
        return `<linearGradient id="paint${i}" x1="0" x2="0" y1="0" y2="1"><stop stop-color="${s.color}" stop-opacity="${i === 0 ? 0.33 : 0.16}"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient>
   <polygon points="0,240 ${pts} 800,240" fill="url(#paint${i})"/>
   <polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="2.2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/>`
      })
      .reverse()
      .join('')
    return `<div class="plot" tabindex="0" role="slider" aria-label="资源使用率，左右方向键查看采样" aria-valuemin="0" aria-valuemax="${hours * 12}" aria-valuenow="${hours * 12}" style="--dx:${100 / steps}%"><div class="axis-y">${yTicks}</div><div class="axis-x">${ticks}</div><svg viewBox="0 0 800 240" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>${series.map((s) => `<b style="background:${s.color};bottom:${s.current}%"></b>`).join('')}<div class="cursor" hidden><div></div></div></div>`
  }
  function bind(el) {
    if (!el) return
    const cursor = el.querySelector('.cursor')
    let n = hours * 12
    const show = (index) => {
      n = Math.max(0, Math.min(hours * 12, index))
      const pct = (100 * n) / (hours * 12)
      cursor.hidden = false
      cursor.style.left = pct + '%'
      cursor.classList.toggle('flip', pct > 50)
      cursor.firstChild.innerHTML =
        `<strong>${at(n)}</strong>` +
        series.map((s) => `<span style="color:${s.color}">${s.name}　${fmt(s.data[n])}</span>`).join('')
      el.setAttribute('aria-valuenow', n)
      el.setAttribute('aria-valuetext', cursor.textContent)
    }
    el.onpointermove = el.onpointerdown = (e) => {
      const r = el.getBoundingClientRect()
      show(Math.round(((e.clientX - r.left) / r.width) * hours * 12))
    }
    el.onpointerleave = el.onblur = () => (cursor.hidden = true)
    el.onfocus = () => show(n)
    el.onkeydown = (e) => {
      if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault()
        show(n + (e.key === 'ArrowLeft' ? -1 : 1))
      }
    }
  }
  return { legend, plot, bind, spark }
}
