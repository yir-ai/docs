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
const distRoot = path.resolve(scriptDirectory, '..', 'dist')
const englishRoot = path.join(distRoot, 'docs')
const chineseRoot = path.join(distRoot, 'zh', 'docs')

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
