'use strict'

const root = document.documentElement
const menu = document.querySelector('#nav')
const toggle = document.querySelector('#toggle-nav')
const finder = document.querySelector('#finder')
const input = finder.querySelector('input')
const results = document.querySelector('#results')
const statusLine = document.querySelector('#result-status')
const toTop = document.querySelector('#to-top')

function save(key, value) {
  try { localStorage.setItem(key, value) } catch {}
}

document.querySelector('#theme').addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'
  save('theme', root.dataset.theme)
})

function setMenu(open) {
  toggle.setAttribute('aria-expanded', String(open))
  menu.classList.toggle('open', open)
}
toggle.addEventListener('click', () => setMenu(!menu.classList.contains('open')))
document.addEventListener('click', event => {
  if (!toggle.contains(event.target)) setMenu(false)
})

const filter = document.querySelector('.filter')
if (filter) {
  document.addEventListener('click', event => {
    if (!filter.contains(event.target) || event.target.closest('a')) filter.open = false
  })
  filter.addEventListener('keydown', event => {
    if (event.key === 'Escape' && filter.open) {
      filter.open = false
      filter.querySelector('summary').focus()
    }
  })
  filter.addEventListener('focusout', event => {
    if (!filter.contains(event.relatedTarget)) filter.open = false
  })
}

const articles = document.querySelector('.articles')
if (articles) {
  const choices = document.querySelectorAll('[data-view]')
  function setView(view) {
    articles.classList.toggle('list', view === 'list')
    choices.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.view === view)))
  }
  try { setView(localStorage.getItem('layout') === 'list' ? 'list' : 'grid') } catch {}
  choices.forEach(button => button.addEventListener('click', () => {
    setView(button.dataset.view)
    save('layout', button.dataset.view)
  }))
}

function showToTop() {
  toTop.hidden = window.scrollY < window.innerHeight
}
window.addEventListener('scroll', showToTop, { passive: true })
showToTop()
toTop.addEventListener('click', () => {
  window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
})

document.querySelectorAll('dialog').forEach(dialog => {
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close())
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return
    const box = dialog.getBoundingClientRect()
    if (event.clientX < box.left || event.clientX > box.right ||
        event.clientY < box.top || event.clientY > box.bottom) dialog.close()
  })
})

// Download the full-text index only when a reader opens search.
let index
const normalize = text => text.normalize('NFKC').toLowerCase()
async function openSearch() {
  if (document.querySelector('dialog[open]')) return
  setMenu(false)
  finder.showModal()
  input.select()
  if (index) return
  statusLine.textContent = '正在加载文章…'
  try {
    const response = await fetch(finder.dataset.index)
    if (!response.ok) throw new Error(response.status)
    const posts = await response.json()
    index = posts.map(post => ({
      ...post,
      fields: [post.title, post.topics, post.summary || '', post.text].map(normalize)
    }))
    search()
  } catch {
    statusLine.textContent = '文章加载失败，请关闭后重试。'
  }
}

function search() {
  if (!index) return
  const query = normalize(input.value.trim())
  const words = query.split(/\s+/)
  const hits = []
  for (const post of index) {
    const matches = words.map(word => post.fields.findIndex(field => field.includes(word)))
    if (!matches.includes(-1)) {
      hits.push({ post, rank: matches.reduce((sum, position) => sum + position, 0) })
    }
  }
  hits.sort((a, b) => a.rank - b.rank)
  statusLine.textContent = !query ? '最近发布' : hits.length ? `找到 ${hits.length} 篇文章` : '没有匹配的文章，试试其他关键词。'
  results.replaceChildren()
  for (const { post } of query ? hits : hits.slice(0, 6)) {
    const link = document.createElement('a')
    link.href = post.url
    link.textContent = post.title
    const details = document.createElement('small')
    details.textContent = post.date + '  ·  ' + post.topics
    link.append(details)
    results.append(link)
  }
  results.scrollTop = 0
}

const searchButton = document.querySelector('[data-search]')
searchButton.title = '搜索文章 ' + (/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K')
searchButton.addEventListener('click', openSearch)
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    openSearch()
  } else if (event.key === 'Escape' && menu.classList.contains('open')) {
    setMenu(false)
    toggle.focus()
  }
})
input.addEventListener('input', search)
finder.addEventListener('keydown', event => {
  if (event.isComposing) return
  const first = results.firstElementChild
  if (event.key === 'Enter' && event.target === input) {
    first?.click()
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const active = document.activeElement
    if (event.key === 'ArrowDown') {
      (results.contains(active) ? active.nextElementSibling : first)?.focus()
    } else if (results.contains(active)) {
      (active.previousElementSibling || input).focus()
    }
  }
})
