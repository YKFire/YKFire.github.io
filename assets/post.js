'use strict'

function initReader() {
  const prose = document.querySelector('.prose')
  const outline = document.querySelector('.outline')
  const details = outline?.querySelector('details')
  const nav = outline?.querySelector('nav')
  const sectionName = outline?.querySelector('summary span')
  const progress = document.querySelector('#progress')
  const topbar = document.querySelector('.topbar')
  const mobile = matchMedia('(max-width: 940px)')

  // Preserve incoming fragment links when Markdown repeats the article title.
  const first = prose.firstElementChild
  const title = document.querySelector('.post-header h1')
  if (first?.matches('h1,h2,h3') && first.textContent.trim() === title.textContent.trim()) {
    if (first.id) title.id = first.id
    first.remove()
  }

  const headings = [...prose.querySelectorAll('h1[id],h2[id],h3[id]')].filter(h => h.textContent.trim())
  const links = []
  let current = -1

  function revealCurrent() {
    const link = links[current]
    if (!link || !details.open) return
    const y = link.getBoundingClientRect().top - nav.getBoundingClientRect().top
    if (y < 0 || y + link.offsetHeight > nav.clientHeight) nav.scrollTop += y - nav.clientHeight / 2
  }

  if (outline && headings.length) {
    const topLevel = Math.min(...headings.map(h => Number(h.tagName[1])))
    for (const heading of headings) {
      const level = Number(heading.tagName[1]) - topLevel
      heading.setAttribute('aria-level', String(level + 2))
      const link = document.createElement('a')
      link.href = '#' + encodeURIComponent(heading.id)
      link.textContent = heading.textContent.trim()
      link.style.setProperty('--level', level)
      nav.append(link)
      links.push(link)
    }
    details.open = !mobile.matches
    mobile.addEventListener('change', () => { details.open = !mobile.matches })
    details.addEventListener('toggle', revealCurrent)
    document.addEventListener('click', event => {
      if (mobile.matches && (!outline.contains(event.target) || event.target.closest('a'))) details.open = false
    })
    outline.addEventListener('keydown', event => {
      if (mobile.matches && event.key === 'Escape') {
        details.open = false
        details.querySelector('summary').focus()
      }
    })
    outline.hidden = false
  }

  function updateProgress() {
    const top = topbar.offsetHeight + (mobile.matches && links.length ? outline.offsetHeight : 0)
    const bounds = prose.getBoundingClientRect()
    const amount = (top - bounds.top) / Math.max(1, bounds.height - innerHeight + top)
    progress.style.transform = `scaleX(${Math.min(1, Math.max(0, amount))})`
    if (!links.length) return

    // Find the last heading above the reading line, even in very long tutorials.
    let low = 0
    let high = headings.length
    while (low < high) {
      const mid = Math.floor((low + high) / 2)
      if (headings[mid].getBoundingClientRect().top <= top + 64) low = mid + 1
      else high = mid
    }
    const next = bounds.bottom <= innerHeight ? links.length - 1 : Math.max(0, low - 1)
    if (next === current) return
    links[current]?.removeAttribute('aria-current')
    current = next
    links[current].setAttribute('aria-current', 'location')
    sectionName.textContent = links[current].textContent
    if (!mobile.matches) revealCurrent()
  }

  window.addEventListener('scroll', updateProgress, { passive: true })
  window.addEventListener('resize', updateProgress)
  new ResizeObserver(updateProgress).observe(prose)
  updateProgress()
}

function initImages() {
  const zoom = document.querySelector('#zoom')
  const preview = zoom.querySelector('img')
  for (const img of document.querySelectorAll('.prose img')) {
    if (img.closest('a')) continue
    img.tabIndex = 0
    img.setAttribute('role', 'button')
    img.setAttribute('aria-haspopup', 'dialog')
    img.setAttribute('aria-label', '放大图片 ' + img.alt)
    function openZoom() {
      preview.src = img.currentSrc || img.src
      preview.alt = img.alt
      zoom.showModal()
      zoom.scrollTo(0, 0)
    }
    img.addEventListener('click', openZoom)
    img.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        openZoom()
      }
    })
  }
  preview.addEventListener('click', () => zoom.close())
}

function initCode() {
  for (const pre of document.querySelectorAll('.prose pre')) {
    const bar = document.createElement('div')
    bar.className = 'code-tools'
    const language = pre.closest('.highlighter-rouge')?.className.match(/language-([\w+-]+)/)?.[1]
    bar.textContent = language === 'plaintext' ? 'text' : language || 'code'
    const button = document.createElement('button')
    button.textContent = '复制代码'
    button.setAttribute('aria-live', 'polite')
    let timeout
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(pre.textContent)
        button.textContent = '已复制'
      } catch {
        window.getSelection().selectAllChildren(pre)
        button.textContent = '已选中，请手动复制'
      }
      clearTimeout(timeout)
      timeout = setTimeout(() => { button.textContent = '复制代码' }, 2000)
    })
    bar.append(button)
    pre.before(bar)
  }
}

initReader()
initImages()
initCode()
