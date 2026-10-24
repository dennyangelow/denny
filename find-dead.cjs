// find-dead.cjs — търси файлове, които никой не импортира.
// Пусни от главната папка:  node find-dead.cjs
// Само ЧЕТЕ — нищо не трие. Резултатът е списък за ръчна проверка.
const fs = require('fs'), path = require('path')

const ROOT = process.cwd()
const SCAN_DIRS = ['app', 'components', 'lib', 'hooks', 'scripts', 'public/css']
const SKIP_DIR = new Set(['node_modules', '.next', '.git', '.vercel'])
const CODE_EXT = /\.(tsx?|jsx?|cjs|mjs|css)$/i
// Next.js ги зарежда сам — не са "мъртви", дори никой да не ги импортира
const SPECIAL = /^(page|layout|loading|error|global-error|not-found|template|default|route|middleware|robots|sitemap|manifest|opengraph-image|twitter-image|icon|apple-icon|instrumentation)\.(tsx?|jsx?)$/i

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIR.has(e.name)) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (CODE_EXT.test(e.name)) out.push(p)
  }
  return out
}

const files = SCAN_DIRS.flatMap(d => walk(path.join(ROOT, d)))
for (const f of ['middleware.ts', 'next.config.js', 'tailwind.config.js', 'postcss.config.js']) {
  if (fs.existsSync(path.join(ROOT, f))) files.push(path.join(ROOT, f))
}
const text = new Map(files.map(f => [f, fs.readFileSync(f, 'utf8')]))
const rel = f => path.relative(ROOT, f).split(path.sep).join('/')

const dead = [], copies = []
for (const f of files) {
  const base = path.basename(f)
  if (/ - |copy|\(\d+\)|\.bak|\.old/i.test(base)) { copies.push(rel(f)); continue }
  if (SPECIAL.test(base) || /^(middleware|next\.config|tailwind\.config|postcss\.config)\./.test(base)) continue
  const stem = base.replace(/\.[^.]+$/, '')
  const re = new RegExp('[\'"`][^\'"`\\n]*\\b' + stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\.\\w+)?[\'"`]')
  let used = false
  for (const [g, t] of text) {
    if (g === f) continue
    if (re.test(t)) { used = true; break }
  }
  if (!used) dead.push(rel(f))
}

console.log('\n=== КОПИЯ / СТАРИ ФАЙЛОВЕ (по името) ===')
copies.forEach(f => console.log('  ' + f))
console.log('\n=== НИКОЙ НЕ ГИ ИМПОРТИРА (вероятно мъртви) ===')
dead.forEach(f => console.log('  ' + f))
console.log(`\nПроверени: ${files.length} файла. Преди изтриване провери всеки ръчно (Ctrl+Shift+F по името).`)
