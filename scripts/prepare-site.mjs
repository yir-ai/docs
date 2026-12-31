import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(scriptDirectory, '..')
const distRoot = path.resolve(scriptDirectory, '..', 'dist')
const englishRoot = path.join(distRoot, 'docs')
const chineseRoot = path.join(distRoot, 'zh', 'docs')

const REFERENCE_SECTION_ZH = {
  Images: '图片',
  Videos: '视频',
  Audio: '音频',
  Files: '文件',
  Models: '模型',
  Jobs: '任务',
  Wallet: '钱包',
}

// A quoted asset path with no leading slash, as Vite's preload dependency lists write it.
const unmountedAssetPath = /(["'`])_astro\//gu

const sharedDirectories = ['_astro', 'og', 'blume-nav']
const sharedFiles = [
  '404.html',
  'agent-readability.json',
  'blume-search.json',
  'llms-full.txt',
  'llms.txt',
  'robots.txt',
  'sitemap.xml',
  'third-party-notices.txt',
]

await assertDirectory(englishRoot)
await assertDirectory(chineseRoot)

for (const directory of sharedDirectories) {
  await moveIntoEnglishMount(directory)
}

for (const file of sharedFiles) {
  await moveIntoEnglishMount(file)
}
await rename(
  path.join(distRoot, '.well-known', 'api-catalog'),
  path.join(englishRoot, 'api-catalog.json'),
)

await moveRootMarkdownMirror('docs.md', path.join('docs', 'index.md'))
await moveRootMarkdownMirror('docs.mdx', path.join('docs', 'index.mdx'))
await moveRootMarkdownMirror(
  path.join('zh', 'docs.md'),
  path.join('zh', 'docs', 'index.md'),
)
await moveRootMarkdownMirror(
  path.join('zh', 'docs.mdx'),
  path.join('zh', 'docs', 'index.mdx'),
)

await rm(path.join(distRoot, 'index.md'), { force: true })
await rm(path.join(distRoot, 'index.mdx'), { force: true })
await rm(path.join(distRoot, '404.json'), { force: true })
await rm(path.join(distRoot, '404.md'), { force: true })
await rm(path.join(distRoot, 'api'), { force: true, recursive: true })
await rm(path.join(distRoot, 'openapi.json'), { force: true })
await rm(path.join(distRoot, 'vercel.json'), { force: true })
await rm(path.join(distRoot, '_headers'), { force: true })
// Redirect pages live under the mounts; nginx serves them as static HTML.
await rm(path.join(distRoot, '_redirects'), { force: true })
await rm(path.join(distRoot, 'blume-redirects.json'), { force: true })
await rm(path.join(distRoot, '.well-known'), { force: true, recursive: true })

await rewriteTextFiles(distRoot)
await polishAgentArtifacts(distRoot)
await splitSearchIndexByLocale(englishRoot)
await assertNoUnmountedAssetPaths(distRoot)
await assertMountedSearchClient(distRoot)

const allowedRootEntries = new Set([
  'docs',
  'zh',
])
const unexpectedRootEntries = (await readdir(distRoot)).filter(
  (entry) => !allowedRootEntries.has(entry),
)

if (unexpectedRootEntries.length > 0) {
  throw new Error(
    `Static site contains unexpected root entries: ${unexpectedRootEntries.join(', ')}`,
  )
}

async function moveIntoEnglishMount(relativePath) {
  const source = path.join(distRoot, relativePath)
  const destination = path.join(englishRoot, relativePath)
  await mkdir(path.dirname(destination), { recursive: true })
  await rename(source, destination)
}

async function moveRootMarkdownMirror(sourcePath, destinationPath) {
  const source = path.join(distRoot, sourcePath)
  const destination = path.join(distRoot, destinationPath)
  await mkdir(path.dirname(destination), { recursive: true })
  await rename(source, destination)
}

async function assertDirectory(directory) {
  const info = await stat(directory).catch(() => null)
  if (!info?.isDirectory()) {
    throw new Error(`Expected Blume output directory is missing: ${directory}`)
  }
}

async function rewriteTextFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      await rewriteTextFiles(entryPath)
      continue
    }
    if (!entry.isFile() || !isTextFile(entry.name)) continue

    const original = await readFile(entryPath, 'utf8')
    const rewritten = rewriteMountedPaths(
      original,
      isWithinDirectory(entryPath, chineseRoot),
    )
    if (rewritten !== original) {
      await writeFile(entryPath, rewritten, 'utf8')
    }
  }
}

function isTextFile(fileName) {
  return /\.(?:css|html|js|json|map|md|mdx|txt|xml)$/u.test(fileName)
}

function rewriteMountedPaths(content, chinese) {
  const rootPath = (pathValue) =>
    new RegExp(`(?<!/docs)/${escapeRegExp(pathValue)}`, 'gu')
  const docsPrefix = chinese ? '/zh/docs' : '/docs'

  const rewritten = content
    .replace(rootPath('_astro/'), '/docs/_astro/')
    .replace(rootPath('og/'), '/docs/og/')
    .replace(rootPath('blume-nav/'), '/docs/blume-nav/')
    .replace(rootPath('blume-search.json'), '/docs/blume-search.json')
    .replace(rootPath('agent-readability.json'), '/docs/agent-readability.json')
    .replace(rootPath('llms-full.txt'), '/docs/llms-full.txt')
    .replace(rootPath('llms.txt'), '/docs/llms.txt')
    .replace(rootPath('index.md'), '/docs/index.md')
    .replace(rootPath('sitemap.xml'), '/docs/sitemap.xml')
    .replace(rootPath('third-party-notices.txt'), '/docs/third-party-notices.txt')
    .replaceAll('/.well-known/api-catalog', '/docs/api-catalog.json')
    .replace(rootPath('docs.md'), '/docs/index.md')
    .replace(rootPath('docs.mdx'), '/docs/index.mdx')
    .replace(rootPath('zh/docs.md'), '/zh/docs/index.md')
    .replace(rootPath('zh/docs.mdx'), '/zh/docs/index.mdx')
    .replace(
      /(^|["'(\s`>]|https:\/\/yir\.ai)\/(getting-started|integrations|guides|concepts|production|reference|support)(?=\/|["'#?`\s<])/gu,
      `$1${docsPrefix}/$2`,
    )
    // Blume 2.3+ reads the base through deployBase() instead of inlining "/".
    .replace(
      /\((?:`\/`|["']\/["']|[A-Za-z_$][\w$]*\(\)),(["'`])blume-search\.json\1\)/gu,
      '(`/docs/`,$1blume-search.json$1)',
    )
    // Vite's preload helper prefixes dependency lists with the "/" base, so a
    // bare "_astro/x.js" would preload from /_astro/ and 404 under the mount.
    // Runs after the rootPath rewrites, whose lookbehind would double it.
    .replace(unmountedAssetPath, '$1docs/_astro/')

  return rewritten
}

async function assertNoUnmountedAssetPaths(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      await assertNoUnmountedAssetPaths(entryPath)
    } else if (entry.isFile() && /\.(?:html|js)$/u.test(entry.name)) {
      const content = await readFile(entryPath, 'utf8')
      if (/(?<![\w/])\/_astro\/|(["'`])_astro\//u.test(content)) {
        throw new Error(`Asset path outside the docs mount in ${path.relative(distRoot, entryPath)}`)
      }
      if (/(?<![\w/])\/third-party-notices\.txt/u.test(content)) {
        throw new Error(`Third-party notices path outside the docs mount in ${path.relative(distRoot, entryPath)}`)
      }
    }
  }
}

async function splitSearchIndexByLocale(docsMountDir) {
  const fullPath = path.join(docsMountDir, 'blume-search.json')
  const documents = JSON.parse(await readFile(fullPath, 'utf8'))
  if (!Array.isArray(documents) || documents.length === 0) {
    throw new Error('Built blume-search.json is empty or not an array')
  }
  const byLocale = { en: [], zh: [] }
  for (const doc of documents) {
    const loc = doc.locale === 'zh' ? 'zh' : 'en'
    byLocale[loc].push(doc)
  }
  if (byLocale.en.length === 0 || byLocale.zh.length === 0) {
    throw new Error(
      `Expected both en and zh search documents (got en=${byLocale.en.length}, zh=${byLocale.zh.length})`,
    )
  }
  await Promise.all([
    writeFile(path.join(docsMountDir, 'blume-search-en.json'), JSON.stringify(byLocale.en), 'utf8'),
    writeFile(path.join(docsMountDir, 'blume-search-zh.json'), JSON.stringify(byLocale.zh), 'utf8'),
  ])
}

async function assertMountedSearchClient(directory) {
  const docsMount = path.join(directory, 'docs')
  for (const file of ['blume-search.json', 'blume-search-en.json', 'blume-search-zh.json']) {
    const info = await stat(path.join(docsMount, file)).catch(() => null)
    if (!info?.isFile() || info.size === 0) {
      throw new Error(`Expected search index artifact is missing or empty: docs/${file}`)
    }
  }
  const astroDir = path.join(docsMount, '_astro')
  const entries = await readdir(astroDir)
  let foundSiteSearch = false
  for (const entry of entries) {
    if (!entry.endsWith('.js')) continue
    const content = await readFile(path.join(astroDir, entry), 'utf8')
    if (content.includes('/docs/blume-search-')) {
      foundSiteSearch = true
    }
    if (/(?<![\w/])\/blume-search(?:-(?:en|zh))?\.json/u.test(content)) {
      throw new Error(`Unmounted search index URL found in docs/_astro/${entry}`)
    }
  }
  if (!foundSiteSearch) {
    throw new Error('Built SiteSearch bundle with /docs/blume-search-{locale}.json loader is missing under docs/_astro')
  }
}

function isWithinDirectory(filePath, directory) {
  const relativePath = path.relative(directory, filePath)
  return relativePath !== '' && !relativePath.startsWith('..') && !path.isAbsolute(relativePath)
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

async function loadReferenceSummaries() {
  const [enSpec, zhSpec] = await Promise.all([
    readFile(path.join(repoRoot, 'openapi', 'gateway-openapi.reference.json'), 'utf8').then(JSON.parse),
    readFile(path.join(repoRoot, 'openapi', 'gateway-openapi.reference.zh.json'), 'utf8').then(JSON.parse),
  ])
  return {
    en: buildSpecSummaries(enSpec, false),
    zh: buildSpecSummaries(zhSpec, true),
  }
}

function buildSpecSummaries(spec, chinese) {
  const operations = new Map()
  for (const [route, item] of Object.entries(spec.paths ?? {})) {
    for (const [method, operation] of Object.entries(item ?? {})) {
      if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue
      const key = `${method.toUpperCase()} ${route}`
      const text = summarizeProse(operation.description || operation.summary || '', chinese)
      operations.set(key, text ? `${key} — ${text}` : key)
    }
  }
  return {
    overview: firstParagraph(spec.info?.description || ''),
    operations,
  }
}

function firstParagraph(text) {
  return String(text).split(/\r?\n\r?\n/u)[0].replace(/\s+/gu, ' ').trim()
}

function summarizeProse(text, chinese) {
  const paragraph = firstParagraph(text)
  if (!paragraph) return ''
  const sentences = chinese
    ? paragraph.match(/[^。！？]+[。！？]?/gu)?.map((s) => s.trim()).filter(Boolean) ?? [paragraph]
    : paragraph.split(/(?<=[.!?])\s+/u).map((s) => s.trim()).filter(Boolean)
  let out = sentences[0] ?? paragraph
  if (sentences.length > 1 && out.length < (chinese ? 28 : 75) && out.length + sentences[1].length + 1 <= (chinese ? 90 : 180)) {
    out = chinese ? `${out}${sentences[1]}` : `${out} ${sentences[1]}`
  }
  return out
}

async function polishAgentArtifacts(rootDir) {
  const summaries = await loadReferenceSummaries()
  await polishLlmsTxt(path.join(rootDir, 'docs', 'llms.txt'), summaries)
  await polishLlmsFullTxt(path.join(rootDir, 'docs', 'llms-full.txt'))
  await polishMarkdownMirrors(rootDir, summaries)
}

async function polishLlmsTxt(filePath, summaries) {
  const original = await readFile(filePath, 'utf8')
  let inChinese = false
  const lines = original.split('\n').map((rawLine) => {
    const line = rawLine.replace(/\r$/u, '')
    if (line === '## 简体中文') {
      inChinese = true
      return line
    }
    if (line.startsWith('## ') && line !== '## 简体中文') {
      inChinese = false
      return line
    }
    if (inChinese) {
      if (line === '#### Reference') return '#### API 参考'
      const groupMatch = line.match(/^##### (Images|Videos|Audio|Files|Models|Jobs|Wallet)$/u)
      if (groupMatch) return `##### ${REFERENCE_SECTION_ZH[groupMatch[1]]}`
    }
    const overviewMatch = line.match(/^(-\s+\[[^\]]+\]\(https:\/\/yir\.ai(\/zh)?\/docs\/reference\)):.*$/u)
    if (overviewMatch) {
      const loc = overviewMatch[2] ? 'zh' : 'en'
      return `${overviewMatch[1]}: ${summaries[loc].overview}`
    }
    const opMatch = line.match(/^(-\s+\[[^\]]+\]\(https:\/\/yir\.ai(\/zh)?\/docs\/reference\/[^)]+\)):.*Reference for the (GET|POST|PUT|PATCH|DELETE) (\/[^\s]+) endpoint\b.*$/u)
    if (opMatch) {
      const loc = opMatch[2] ? 'zh' : 'en'
      const key = `${opMatch[3]} ${opMatch[4]}`
      const summary = summaries[loc].operations.get(key)
      if (summary) return `${opMatch[1]}: ${summary}`
    }
    return line
  })
  const updated = lines.join('\n')
  if (updated.includes('https://yir.ai/index.md')) {
    throw new Error('docs/llms.txt still contains unmounted https://yir.ai/index.md')
  }
  if (updated.includes('Reference for the ')) {
    throw new Error('docs/llms.txt still contains unlocalized/truncated Reference suffix')
  }
  await writeFile(filePath, updated, 'utf8')
}

async function polishLlmsFullTxt(filePath) {
  const original = await readFile(filePath, 'utf8')
  const lines = original.split(/\r?\n/u)
  const sourceIndexes = []
  for (let i = 0; i < lines.length; i += 1) {
    if (/^Source:\s+https?:\/\//u.test(lines[i])) sourceIndexes.push(i)
  }
  if (sourceIndexes.length === 0) return

  const parts = []
  let cursor = 0
  for (let idx = 0; idx < sourceIndexes.length; idx += 1) {
    const sourceLine = sourceIndexes[idx]
    const url = lines[sourceLine].slice('Source:'.length).trim()
    parts.push(lines.slice(cursor, sourceLine + 1).join('\n'))

    let bodyEnd = lines.length
    if (idx + 1 < sourceIndexes.length) {
      let nextHeaderStart = sourceIndexes[idx + 1] - 1
      while (nextHeaderStart > sourceLine && !lines[nextHeaderStart].startsWith('# ')) {
        nextHeaderStart -= 1
      }
      while (nextHeaderStart > sourceLine && (lines[nextHeaderStart - 1].trim() === '' || lines[nextHeaderStart - 1].trim() === '---')) {
        nextHeaderStart -= 1
      }
      bodyEnd = nextHeaderStart
    }
    const rawBody = lines.slice(sourceLine + 1, bodyEnd).join('\n')
    const cleaned = cleanMarkdownBody(rawBody, {
      chineseReference: url.startsWith('https://yir.ai/zh/docs/reference'),
    })
    parts.push(cleaned ? `\n${cleaned}` : '')
    cursor = bodyEnd
  }
  if (cursor < lines.length) {
    parts.push(lines.slice(cursor).join('\n'))
  }
  await writeFile(filePath, parts.join('\n'), 'utf8')
}

async function polishMarkdownMirrors(directory, summaries) {
  const entries = await readdir(directory, { withFileTypes: true })
  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      await polishMarkdownMirrors(entryPath, summaries)
      continue
    }
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue

    const original = await readFile(entryPath, 'utf8')
    const rel = path.relative(distRoot, entryPath).replaceAll(path.sep, '/')
    const chineseReference = rel === 'zh/docs/reference.md' || rel.startsWith('zh/docs/reference/')
    const englishReference = rel === 'docs/reference.md' || rel.startsWith('docs/reference/')

    let frontmatter = ''
    let body = original
    const fmMatch = original.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/u)
    if (fmMatch) {
      frontmatter = fmMatch[0]
      body = original.slice(frontmatter.length)
    }

    if ((chineseReference || englishReference) && frontmatter) {
      const loc = chineseReference ? 'zh' : 'en'
      let replacement = null
      if (rel === 'docs/reference.md' || rel === 'zh/docs/reference.md') {
        replacement = summaries[loc].overview
      } else {
        const epMatch = body.match(/^`(GET|POST|PUT|PATCH|DELETE) (\/[^`]+)`$/mu)
        if (epMatch) {
          replacement = summaries[loc].operations.get(`${epMatch[1]} ${epMatch[2]}`) ?? null
        }
      }
      if (replacement) {
        frontmatter = frontmatter.replace(
          /^(  description:)(?: >-?\r?\n(?:    .*\r?\n)+| .*\r?\n)/mu,
          `$1 ${JSON.stringify(replacement)}\n`,
        )
      }
    }

    const cleanedBody = cleanMarkdownBody(body, { chineseReference })
    const updated = `${frontmatter}${cleanedBody}\n`
    if (updated !== original) {
      await writeFile(entryPath, updated, 'utf8')
    }
  }
}

function cleanMarkdownBody(body, { chineseReference }) {
  const lines = body.split(/\r?\n/u)
  const out = []
  let inFence = false
  let inMdxComment = false

  for (let line of lines) {
    if (/^\s*```/u.test(line)) {
      inFence = !inFence
      out.push(line)
      continue
    }
    if (inFence) {
      out.push(line)
      continue
    }
    if (inMdxComment) {
      if (line.includes('*/}')) inMdxComment = false
      continue
    }
    if (/^\s*\{\/\*[\s\S]*?\*\/\}\s*$/u.test(line)) {
      continue
    }
    if (/^\s*\{\/\*/u.test(line)) {
      inMdxComment = true
      continue
    }
    // Strip Blume custom heading anchor suffix (`## Heading [#custom-id]`).
    line = line.replace(/^(#{1,6}\s+.+?)\s+\[#[^\]\s]+\]\s*$/u, '$1')

    if (chineseReference) {
      line = line
        .replace(/^\*\*Request body\*\* \(`([^`]+)`, required\)$/u, '**请求体**（`$1`，必填）')
        .replace(/^\*\*Request body\*\* \(`([^`]+)`, optional\)$/u, '**请求体**（`$1`，可选）')
        .replace(/^\*\*Request body\*\*$/u, '**请求体**')
        .replace(/^\*\*Path parameters\*\*$/u, '**路径参数**')
        .replace(/^\*\*Query parameters\*\*$/u, '**查询参数**')
        .replace(/^\*\*Headers\*\*$/u, '**请求头**')
        .replace(/^\*\*Responses\*\*$/u, '**响应**')
        .replace(/^Request body example:$/u, '请求体示例：')
        .replace(/^Response example, (\d+):$/u, '响应示例（$1）：')
        .replace(/^Version (.+)$/u, '版本 $1')
        .replace(/^Base URL: /u, 'Base URL：')
      const refHeading = line.match(/^## (Images|Videos|Audio|Files|Models|Jobs|Wallet)$/u)
      if (refHeading) {
        line = `## ${REFERENCE_SECTION_ZH[refHeading[1]]}`
      }
    }
    out.push(line)
  }

  return out
    .join('\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim()
}
