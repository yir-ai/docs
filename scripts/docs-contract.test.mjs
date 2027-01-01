import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { fileURLToPath } from 'node:url'
import { buildSearchIndex, searchIndex as querySearchIndex } from './search-engine.mjs'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const docsRoot = path.resolve(scriptDirectory, '..')
const publicOpenApiPath = path.join(docsRoot, 'openapi', 'gateway-openapi.json')
const publicModelContractsPath = path.join(
  docsRoot,
  'openapi',
  'model-contracts.json',
)
const referenceOpenApiPath = path.join(
  docsRoot,
  'openapi',
  'gateway-openapi.reference.json',
)
const pnpmCommand =
  process.platform === 'win32'
    ? {
        executable: 'powershell',
        prefix: [
          '-NoProfile',
          '-File',
          path.join(process.env.PNPM_HOME ?? '', 'pnpm.ps1'),
        ],
      }
    : { executable: 'pnpm', prefix: [] }

const requiredPages = [
  'index',
  'getting-started/authentication',
  'getting-started/quickstart',
  'integrations/index',
  'integrations/sdk',
  'integrations/vercel-ai-sdk',
  'integrations/openai-compatibility',
  'guides/image-generation',
  'guides/video-generation',
  'guides/audio-generation',
  'guides/3d-generation',
  'guides/input-files',
  'models/index',
  'models/openai/gpt-image-2',
  'models/openai/gpt-image-2-5-flare',
  'models/official-api-differences',
  'concepts/task-lifecycle',
  'concepts/providers',
  'concepts/routing',
  'concepts/billing',
  'production/webhooks',
  'production/checklist',
  'production/error-codes',
  'production/troubleshooting',
  'console/index',
]

const reviewedOperations = [
  'GET /v1/balance',
  'POST /v1/images/quotes',
  'POST /v1/images/generations',
  'POST /v1/videos/quotes',
  'POST /v1/videos/generations',
  'POST /v1/3d/quotes',
  'POST /v1/3d/generations',
  'POST /v1/audio/quotes',
  'POST /v1/audio/generations',
  'POST /v1/music/quotes',
  'POST /v1/music/generations',
  'POST /v1/files',
  'POST /v1/files/{id}/complete',
  'GET /v1/files/{id}',
  'GET /v1/files/{id}/content',
  'GET /v1/models',
  'GET /v1/models/{creator}/{model}',
  'POST /v1/quotes',
  'GET /v1/jobs/{id}',
  'GET /v1/jobs/{id}/status',
  'POST /v1/jobs/{id}/cancel',
]

test('defines repo-owned English and Simplified Chinese Blume pages', async () => {
  for (const page of requiredPages) {
    await assertPageHasFrontmatter(path.join(docsRoot, 'docs', `${page}.mdx`))
    await assertPageHasFrontmatter(
      path.join(docsRoot, 'docs', 'zh', `${page}.mdx`),
    )
  }
})

test(
  'builds production Blume docs with localized guides and no AI chat entry points',
  {
    timeout: 300_000,
  },
  async (t) => {
    // A full release test needs sitemap/search artifacts that --isolated skips.
    // Build a disposable project copy instead of touching the live dev runtime.
    const scratchRoot = path.join(docsRoot, '.tmp')
    await mkdir(scratchRoot, { recursive: true })
    const blumeRoot = await mkdtemp(path.join(scratchRoot, 'docs-contract-'))
    t.after(async () => {
      assert.equal(path.dirname(blumeRoot), scratchRoot)
      await rm(blumeRoot, { recursive: true, force: true })
    })
    const excluded = new Set(['node_modules', '.blume', '.blume-verify', 'dist', '.git', 'patches', '.tmp'])
    for (const entry of await readdir(docsRoot)) {
      if (excluded.has(entry) || entry.startsWith('.env') || entry.endsWith('.log')) continue
      await cp(path.join(docsRoot, entry), path.join(blumeRoot, entry), { recursive: true })
    }
    await symlink(path.join(docsRoot, 'node_modules'), path.join(blumeRoot, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir')
    // The copy sits in this repo's ignored .tmp/, and Blume drops the edit link
    // from pages git ignores; a repo of its own keeps the pages unignored.
    const gitInit = spawnSync('git', ['init', '-q'], { cwd: blumeRoot, encoding: 'utf8', windowsHide: true })
    assert.equal(gitInit.status, 0, gitInit.stderr)
    const result = spawnSync(
      pnpmCommand.executable,
      [...pnpmCommand.prefix, 'run', 'build'],
      {
        cwd: blumeRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          CI: '1',
        },
        windowsHide: true,
      },
    )

    assert.ifError(result.error)
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)

    const englishGuide = await readFile(
      path.join(
        blumeRoot,
        'dist',
        'docs',
        'production',
        'checklist',
        'index.html',
      ),
      'utf8',
    )
    const chineseGuide = await readFile(
      path.join(
        blumeRoot,
        'dist',
        'zh',
        'docs',
        'production',
        'checklist',
        'index.html',
      ),
      'utf8',
    )
    const englishProviders = await readFile(
      path.join(blumeRoot, 'dist', 'docs', 'concepts', 'providers', 'index.html'),
      'utf8',
    )
    const chineseProviders = await readFile(
      path.join(blumeRoot, 'dist', 'zh', 'docs', 'concepts', 'providers', 'index.html'),
      'utf8',
    )
    const reference = await readFile(
      path.join(blumeRoot, 'dist', 'docs', 'reference', 'index.html'),
      'utf8',
    )
    const chineseReference = await readFile(
      path.join(blumeRoot, 'dist', 'zh', 'docs', 'reference', 'index.html'),
      'utf8',
    )
    const chineseReferenceOperation = await readFile(
      path.join(blumeRoot, 'dist', 'zh', 'docs', 'reference', 'jobs', 'get-job', 'index.html'),
      'utf8',
    )
    const sitemap = await readFile(
      path.join(blumeRoot, 'dist', 'docs', 'sitemap.xml'),
      'utf8',
    )
    const searchIndex = JSON.parse(
      await readFile(
        path.join(blumeRoot, 'dist', 'docs', 'blume-search.json'),
        'utf8',
      ),
    )
    const searchIndexEn = JSON.parse(
      await readFile(
        path.join(blumeRoot, 'dist', 'docs', 'blume-search-en.json'),
        'utf8',
      ),
    )
    const searchIndexZh = JSON.parse(
      await readFile(
        path.join(blumeRoot, 'dist', 'docs', 'blume-search-zh.json'),
        'utf8',
      ),
    )
    const agentReadability = JSON.parse(
      await readFile(
        path.join(blumeRoot, 'dist', 'docs', 'agent-readability.json'),
        'utf8',
      ),
    )
    const apiCatalog = JSON.parse(
      await readFile(
        path.join(blumeRoot, 'dist', 'docs', 'api-catalog.json'),
        'utf8',
      ),
    )
    const llms = await readFile(
      path.join(blumeRoot, 'dist', 'docs', 'llms.txt'),
      'utf8',
    )
    const llmsFull = await readFile(
      path.join(blumeRoot, 'dist', 'docs', 'llms-full.txt'),
      'utf8',
    )
    const thirdPartyNotices = await readFile(
      path.join(blumeRoot, 'dist', 'docs', 'third-party-notices.txt'),
      'utf8',
    )
    const rootEntries = (
      await (await import('node:fs/promises')).readdir(
        path.join(blumeRoot, 'dist'),
      )
    ).sort()
    const astroEntries = await (await import('node:fs/promises')).readdir(
      path.join(blumeRoot, 'dist', 'docs', '_astro'),
    )
    const siteSearchAssets = await Promise.all(
      astroEntries
        .filter((entry) => entry.endsWith('.js'))
        .map(async (entry) => ({
          entry,
          content: await readFile(path.join(blumeRoot, 'dist', 'docs', '_astro', entry), 'utf8'),
        })),
    )
    const siteSearchAsset = siteSearchAssets.find(({ content }) =>
      content.includes('/docs/blume-search-'),
    )
    assert.ok(siteSearchAsset, 'built SiteSearch client asset is missing')

    for (const [html, language, pagePath] of [
      [englishGuide, 'en', '/docs/production/checklist'],
      [chineseGuide, 'zh', '/zh/docs/production/checklist'],
      [reference, 'en', '/docs/reference'],
      [chineseReference, 'zh', '/zh/docs/reference'],
    ]) {
      const match = html.match(/href="(https:\/\/github\.com\/yir-ai\/docs\/issues\/new\?[^"]+)"/)
      assert.ok(match, 'every guide and API reference needs a correction link')
      const issue = new URL(match[1].replaceAll('&amp;', '&'))
      assert.equal(issue.searchParams.get('template'), 'documentation.yml')
      assert.equal(issue.searchParams.get('language'), language)
      assert.equal(issue.searchParams.get('page'), `https://yir.ai${pagePath}`)
      assert.ok(issue.searchParams.get('title').startsWith('[Docs] '))
    }
    assert.match(englishGuide, /Production checklist/)
    assert.match(chineseGuide, /上线检查清单/)
    assert.match(englishProviders, /Providers and managed supply/)
    assert.match(chineseProviders, /渠道与托管供应/)
    assert.match(reference, /Yir Standard Async AIGC API/)
    assert.match(
      englishGuide,
      /<link rel="canonical" href="https:\/\/yir\.ai\/docs\/production\/checklist"/,
    )
    assert.match(
      sitemap,
      /<loc>https:\/\/yir\.ai\/docs\/production\/checklist<\/loc>/,
    )
    assert.match(
      sitemap,
      /<loc>https:\/\/yir\.ai\/zh\/docs\/production\/checklist<\/loc>/,
    )
    assert.match(
      englishProviders,
      /<link rel="canonical" href="https:\/\/yir\.ai\/docs\/concepts\/providers"/,
    )
    assert.match(
      sitemap,
      /<loc>https:\/\/yir\.ai\/docs\/concepts\/providers<\/loc>/,
    )
    assert.match(
      sitemap,
      /<loc>https:\/\/yir\.ai\/zh\/docs\/concepts\/providers<\/loc>/,
    )
    assert.match(
      chineseReference,
      /<link rel="canonical" href="https:\/\/yir\.ai\/zh\/docs\/reference"/,
    )
    assert.match(
      chineseReferenceOperation,
      /<link rel="canonical" href="https:\/\/yir\.ai\/zh\/docs\/reference\/jobs\/get-job"/,
    )
    assert.match(
      chineseReferenceOperation,
      /<meta property="og:url" content="https:\/\/yir\.ai\/zh\/docs\/reference\/jobs\/get-job"/,
    )
    assert.match(chineseReferenceOperation, /<html[^>]* lang="zh"/)
    assert.match(chineseReferenceOperation, /获取 Job/)
    // Reference chrome labels come from patches/blume@*.patch.
    assert.match(chineseReferenceOperation, />响应</)
    assert.match(chineseReferenceOperation, />必填</)
    assert.doesNotMatch(chineseReferenceOperation, />Responses</)
    assert.ok(
      searchIndex.some(
        (page) => page.route === '/docs/production/checklist',
      ),
    )
    assert.ok(
      searchIndex.some(
        (page) => page.route === '/zh/docs/production/checklist',
      ),
    )
    assert.ok(searchIndex.some((page) => page.route === '/docs/concepts/providers'))
    assert.ok(searchIndex.some((page) => page.route === '/zh/docs/concepts/providers'))

    for (const [from, to] of [
      [['docs', 'guides', 'clients'], '/docs/integrations/sdk'],
      [['docs', 'guides', 'music-generation'], '/docs/guides/audio-generation'],
      [['zh', 'docs', 'guides', 'music-generation'], '/zh/docs/guides/audio-generation'],
      [['zh', 'docs', 'console', 'webhooks'], '/zh/docs/production/webhooks#endpoints-and-delivery-history'],
    ]) {
      const redirect = await readFile(
        path.join(blumeRoot, 'dist', ...from, 'index.html'),
        'utf8',
      )
      assert.ok(redirect.includes(`url=${to}"`) || redirect.includes(`url=https://yir.ai${to}"`), `${from.join('/')} must redirect to ${to}`)
    }

    for (const locale of ['docs', 'zh/docs']) {
      for (const [oldPath, newPath, modelId] of [
        ['nanoapi/genjutsu-1-0', 'higgsfield/genjutsu/motion-transfer', 'higgsfield/genjutsu-1.0-motion-transfer'],
        ['higgsfield/genjutsu-1-0-object-swap', 'higgsfield/genjutsu/object-swap', 'higgsfield/genjutsu-1.0-object-swap'],
        ['higgsfield/genjutsu-lite-1-0', 'higgsfield/genjutsu-light/object-swap', 'higgsfield/genjutsu-light-1.0-object-swap'],
      ]) {
        const oldPage = await readFile(path.join(blumeRoot, 'dist', locale, 'models', oldPath, 'index.html'), 'utf8')
        const newPage = await readFile(path.join(blumeRoot, 'dist', locale, 'models', newPath, 'index.html'), 'utf8')
        const target = `/${locale}/models/${newPath}`
        assert.ok(oldPage.includes(`url=${target}"`) || oldPage.includes(`url=https://yir.ai${target}"`))
        assert.ok(newPage.includes(modelId))
      }
    }

    assert.deepEqual(rootEntries, [
      'docs',
      'zh',
    ])
    assert.match(englishGuide, /\/docs\/_astro\//)
    assert.doesNotMatch(englishGuide, /(?<![A-Za-z0-9_-])\/_astro\//)
    assert.match(englishGuide, /href="\/docs\/third-party-notices\.txt"/)
    assert.doesNotMatch(englishGuide, /href="\/third-party-notices\.txt"/)
    assert.match(thirdPartyNotices, /Lucide/)
    assert.match(englishGuide, /class="yir-footer-icon"[^>]*>[\s\S]*?viewBox="0 0 98 96"/)
    assert.doesNotMatch(englishGuide, /docs\.yir\.ai/)
    assert.doesNotMatch(chineseGuide, /href="(?:https:\/\/yir\.ai)?\/docs\/zh\//)
    assert.match(englishGuide, /href="https:\/\/github\.com\/yir-ai\/docs\/edit\/main\/docs\/production\/checklist\.mdx"/)
    assert.match(chineseGuide, /href="https:\/\/github\.com\/yir-ai\/docs\/edit\/main\/docs\/zh\/production\/checklist\.mdx"/)
    assert.equal(searchIndexEn.length + searchIndexZh.length, searchIndex.length)
    assert.ok(searchIndexEn.every((page) => page.locale === 'en'))
    assert.ok(searchIndexZh.every((page) => page.locale === 'zh'))
    assert.match(siteSearchAsset.content, /\/docs\/blume-search-/)

    // End-to-end golden search quality checks on the real built index.
    const liveSearch = buildSearchIndex(searchIndex)
    const goldenQueries = [
      ['zh', 'alibaba/wan-2.6', '/zh/docs/models/alibaba/wan-2-6'],
      ['zh', 'klingai/kling-3.0', '/zh/docs/models/klingai/kling-3-0'],
      ['zh', 'openai/gpt-image-2', '/zh/docs/models/openai/gpt-image-2'],
      ['zh', 'bfl/flux-2-pro', '/zh/docs/models/bfl/flux-2-pro'],
      ['zh', 'GPT Image 2', '/zh/docs/models/openai/gpt-image-2'],
      ['zh', 'ElevenLabs Eleven v3', '/zh/docs/models/elevenlabs/eleven-v3'],
      ['zh', 'ElevenLabs Eleven v4', '/zh/docs/models/elevenlabs/eleven-v4'],
      ['zh', '控制台', '/zh/docs/console'],
      ['zh', '鉴权', '/zh/docs/getting-started/authentication'],
      ['zh', '怎么计费', '/zh/docs/concepts/billing'],
      ['zh', '了解计费', '/zh/docs/concepts/billing'],
      ['zh', '价格', '/zh/docs/concepts/billing'],
      ['zh', '限流', '/zh/docs/production/error-codes'],
      ['zh', '429', '/zh/docs/production/error-codes'],
      ['zh', 'YIR_RATE_LIMITED', '/zh/docs/production/error-codes'],
      ['zh', 'YIR_WEBHOOK_SECRET', '/zh/docs/production/webhooks'],
      ['zh', 'webhook_url', '/zh/docs/production/webhooks'],
      ['zh', '如何设置最高费用', '/zh/docs/concepts/billing'],
      ['zh', 'POST /v1/images/generations', '/zh/docs/reference/images/submit-image-generation'],
      ['zh', 'GET /v1/balance', '/zh/docs/reference/wallet/get-balance'],
      ['zh', '怎么查看余额', '/zh/docs/concepts/billing'],
      ['zh', 'tts', '/zh/docs/guides/audio-generation'],
      ['zh', '配音', '/zh/docs/guides/audio-generation'],
      ['en', 'Get a file', '/docs/reference/files/get-file'],
      ['en', 'POST /v1/images/generations', '/docs/reference/images/submit-image-generation'],
      ['en', 'GET /v1/jobs/{id}', '/docs/reference/jobs/get-job'],
      ['en', 'POST /v1/jobs/{id}/cancel', '/docs/reference/jobs/cancel-job'],
      ['en', 'GET /v1/balance', '/docs/reference/wallet/get-balance'],
      ['en', 'POST /v1/quotes', '/docs/reference/images/quote-batch'],
      ['en', '/v1/files', '/docs/reference/files/create-files'],
      ['en', 'webhook_url', '/docs/production/webhooks'],
      ['en', 'ai music', '/docs/guides/audio-generation'],
      ['en', 'seedance 2.0', '/docs/models/bytedance/seedance-2-0'],
      ['en', 'openai/gpt-image-2', '/docs/models/openai/gpt-image-2'],
      ['en', 'YIR_WEBHOOK_SECRET', '/docs/production/webhooks'],
      ['en', 'createYirAIProvider', '/docs/integrations/vercel-ai-sdk'],
      ['en', 'rate_limited', '/docs/production/error-codes'],
      ['en', 'insufficient_balance', '/docs/production/error-codes'],
      ['en', 'webhok', '/docs/production/webhooks'],
      ['en', 'biling', '/docs/concepts/billing'],
      ['en', 'newapi', '/docs/integrations/openai-compatibility'],
      ['en', 'kling3', '/docs/models/klingai/kling-3-0'],
    ]
    for (const [locale, query, expectedUrl] of goldenQueries) {
      const res = querySearchIndex(liveSearch, query, { locale })
      assert.equal(
        res.hits[0]?.url,
        expectedUrl,
        `[${locale}] "${query}" expected #1 ${expectedUrl}, got ${res.hits.slice(0, 3).map((h) => h.url).join(', ')}`,
      )
    }
    // Chinese colloquial brand queries hit the right creator's models.
    assert.match(querySearchIndex(liveSearch, '即梦', { locale: 'zh' }).hits[0]?.url ?? '', /^\/zh\/docs\/models\/bytedance\//)
    assert.match(querySearchIndex(liveSearch, '可灵', { locale: 'zh' }).hits[0]?.url ?? '', /^\/zh\/docs\/models\/klingai\//)
    assert.match(querySearchIndex(liveSearch, '万相', { locale: 'zh' }).hits[0]?.url ?? '', /^\/zh\/docs\/models\/alibaba\//)
    assert.match(querySearchIndex(liveSearch, '海螺', { locale: 'zh' }).hits[0]?.url ?? '', /^\/zh\/docs\/models\/minimax\//)
    assert.match(querySearchIndex(liveSearch, '混元', { locale: 'zh' }).hits[0]?.url ?? '', /^\/zh\/docs\/models\/tencent\//)
    // Cross-locale fallback: Chinese query on English page surfaces Chinese results,
    // and section filtering continues to work on the fallback pool.
    const crossLocale = querySearchIndex(liveSearch, '快速上手', { locale: 'en' })
    assert.equal(crossLocale.fallbackLocale, 'zh')
    assert.equal(crossLocale.hits[0]?.url, '/zh/docs/getting-started/quickstart')
    const crossFiltered = querySearchIndex(liveSearch, '快速上手', { locale: 'en', section: '生成' })
    assert.equal(crossFiltered.fallbackLocale, 'zh')
    assert.ok(crossFiltered.hits.length > 0 && crossFiltered.hits.every((h) => h.section === '生成'))
    // Natural-language Chinese cancellation question surfaces lifecycle or cancel endpoint first.
    const zhCancel = querySearchIndex(liveSearch, '怎么取消正在运行的任务', { locale: 'zh' })
    assert.ok(
      ['/zh/docs/concepts/task-lifecycle', '/zh/docs/reference/jobs/cancel-job'].includes(zhCancel.hits[0]?.url),
      `expected task-lifecycle or cancel-job #1, got ${zhCancel.hits.slice(0, 3).map((h) => h.url).join(', ')}`,
    )
    // Retired model pages remain searchable when explicitly queried, below active pages.
    assert.equal(
      querySearchIndex(liveSearch, 'openai/gpt-image-1', { locale: 'en' }).hits[0]?.url,
      '/docs/models/openai/gpt-image-1',
    )
    assert.equal(agentReadability.artifacts.api, undefined)
    assert.equal(agentReadability.artifacts.aiCatalog, undefined)
    assert.equal(
      agentReadability.artifacts.apiCatalog,
      'https://yir.ai/docs/api-catalog.json',
    )
    assert.ok(
      apiCatalog.linkset.some((entry) =>
        entry.anchor === 'https://yir.ai/docs/reference' &&
        entry['service-doc']?.[0]?.href === entry.anchor,
      ),
    )
    assert.match(llms, /https:\/\/yir\.ai\/docs\/api-catalog\.json/u)
    assert.match(llms, /https:\/\/yir\.ai\/docs\/index\.md/u)
    assert.doesNotMatch(llms, /https:\/\/yir\.ai\/index\.md/u)
    assert.doesNotMatch(llms, /Reference for the /u)
    assert.doesNotMatch(llms, /…/u)
    assert.match(llms, /^#### API 参考$/mu)
    assert.match(llms, /^##### 图片$/mu)
    assert.doesNotMatch(llmsFull, /\{\/\* (?:Generated by|由 scripts\/)/u)
    assert.doesNotMatch(llmsFull, /^#{1,6}\s+.+\[#[^\]\s]+\]\s*$/mu)
    const zhRefQuoteMd = await readFile(
      path.join(blumeRoot, 'dist', 'zh', 'docs', 'reference', 'images', 'quote-image-generation.md'),
      'utf8',
    )
    assert.match(zhRefQuoteMd, /\*\*请求体\*\*/u)
    assert.match(zhRefQuoteMd, /\*\*响应\*\*/u)
    assert.match(zhRefQuoteMd, /响应示例（200）：/u)
    assert.doesNotMatch(zhRefQuoteMd, /\*\*Responses\*\*|Response example,|Reference for the /u)
    for (const text of [llms, llmsFull]) {
      assert.doesNotMatch(text, /\/\.well-known\/api-catalog/u)
    }

    const builtHtmlFiles = await findFilesWithExtension(
      path.join(blumeRoot, 'dist'),
      '.html',
    )
    for (const file of builtHtmlFiles) {
      const html = await readFile(file, 'utf8')
      assert.doesNotMatch(
        html,
        /href="\/(?:getting-started|integrations|guides|concepts|production|reference|support)(?:\/|")/u,
        `${path.relative(blumeRoot, file)} links outside the Docs mounts`,
      )
      assert.doesNotMatch(html, /rel="(?:ai-catalog|ard|service-desc)"/u)
    }

    for (const html of [
      englishGuide,
      chineseGuide,
      englishProviders,
      chineseProviders,
      reference,
      chineseReference,
    ]) {
      assert.equal(/\/api\/ask|<blume-ask|data-ask-enabled/i.test(html), false)
      assert.equal(/data-open-in=/i.test(html), false)
      assert.match(html, /data-blume-theme-toggle/)
      assert.match(html, /yir-theme/)
    }
  },
)

test('publishes only the reviewed Standard API operations', async () => {
  const openapi = await readJson(referenceOpenApiPath)
  const operations = Object.entries(openapi.paths ?? {}).flatMap(
    ([route, pathItem]) =>
      Object.keys(pathItem)
        .filter((method) =>
          ['get', 'post', 'put', 'patch', 'delete'].includes(method),
        )
        .map((method) => `${method.toUpperCase()} ${route}`),
  )

  assert.deepEqual([...operations].sort(), [...reviewedOperations].sort())
})

test(
  'keeps reference operations consistent with the committed public OpenAPI',
  async () => {
    const [source, reference] = await Promise.all([
      readJson(publicOpenApiPath),
      readJson(referenceOpenApiPath),
    ])
    for (const [route, item] of Object.entries(reference.paths)) {
      for (const [method, operation] of Object.entries(item)) {
        assert.deepEqual(operation, source.paths[route]?.[method])
      }
    }
    assert.deepEqual(reference.components, source.components)
  },
)

test('keeps the public static model contracts localized', async () => {
  const catalog = await readJson(publicModelContractsPath)
  assert.equal(catalog.schema_version, 'v1')
  assert.match(catalog.schema_ref, /standard-openapi\.json/)
  assert.ok(catalog.models.length > 0)

  for (const model of catalog.models) {
    assert.ok(model.locales.en?.label)
    assert.ok(model.locales['zh-CN']?.label)
    assert.ok(model.operations.length > 0)
  }
})

test('does not publish internal routes or browser API proxying', async () => {
  const files = [
    'README.md',
    'openapi/gateway-openapi.json',
    'openapi/gateway-openapi.reference.json',
    'openapi/model-contracts.json',
    ...(await findMdxFiles(path.join(docsRoot, 'docs'))).map((file) =>
      path.join('docs', file),
    ),
  ]
  const forbidden = ['api', 'admin', 'gateway'].map(name => '/' + 'x-' + name)

  for (const file of files) {
    const content = await readFile(path.join(docsRoot, file), 'utf8')
    for (const prefix of forbidden) {
      assert.equal(
        content.includes(prefix),
        false,
        `${file} exposes internal prefix ${prefix}`,
      )
    }
  }
})

test('does not publish private keys or GitHub access tokens', async () => {
  const files = [
    'README.md',
    'openapi/gateway-openapi.json',
    'openapi/gateway-openapi.reference.json',
    'openapi/model-contracts.json',
    ...(await findMdxFiles(path.join(docsRoot, 'docs'))).map((file) =>
      path.join('docs', file),
    ),
  ]
  const forbidden = [
    {
      label: 'private key',
      pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
    },
    {
      label: 'GitHub access token',
      pattern: /\b(?:ghp|github_pat)_[A-Za-z0-9_]{20,}\b/,
    },
  ]

  for (const file of files) {
    const content = await readFile(path.join(docsRoot, file), 'utf8')
    for (const item of forbidden) {
      assert.equal(
        item.pattern.test(content),
        false,
        `${file} exposes ${item.label}`,
      )
    }
  }
})

test('builds a standalone static site without deployment hooks', async () => {
  const manifest = await readJson(path.join(docsRoot, 'package.json'))
  assert.equal(manifest.scripts?.build.includes('prepare-site.mjs'), true)
  assert.equal('deploy:preview' in manifest.scripts, false)
  assert.equal('deploy:check' in manifest.scripts, false)
  assert.equal('wrangler' in manifest.devDependencies, false)
  await assert.rejects(readFile(path.join(docsRoot, 'wrangler.jsonc'), 'utf8'))
})

test('teaches safe Bearer authentication and required generation keys', async () => {
  const [authentication, quickstart] = await Promise.all([
    readFile(
      path.join(docsRoot, 'docs', 'getting-started', 'authentication.mdx'),
      'utf8',
    ),
    readFile(
      path.join(docsRoot, 'docs', 'getting-started', 'quickstart.mdx'),
      'utf8',
    ),
  ])

  assert.match(authentication, /Authorization: Bearer <YIR_API_KEY>/)
  assert.match(authentication, /Every account has a \*\*default Gateway Key\*\*/i)
  assert.match(authentication, /YIR_ACCOUNT_API_KEY/)
  assert.match(authentication, /not interchangeable.*neither grants internal Admin API access/)
  assert.match(authentication, /reveal and copy it/i)
  assert.match(authentication, /old secret stops working as soon as rotation succeeds/i)
  assert.match(authentication, /never accepts upstream credentials/i)
  assert.equal(quickstart.match(/--header "Idempotency-Key: \$YIR_IDEMPOTENCY_KEY"/g)?.length, 1)
  assert.match(quickstart, /same key and body return the original Job/)
  assert.match(quickstart, /Requests without a key are rejected with `400 YIR_INVALID_REQUEST`/)
  assert.match(quickstart, /"model": "openai\/gpt-image-2"/)
  assert.match(quickstart, /gateway\.yir\.ai\/v1\/jobs\/\$YIR_JOB_ID/)
  assert.equal(/\/kie\/|\/apimart\//i.test(quickstart), false)
})

test('exposes reviewed lightweight job status operation in both OpenAPI documents without detail leakage', async () => {
  const [publicOpenApi, referenceOpenApi] = await Promise.all([
    readJson(publicOpenApiPath),
    readJson(referenceOpenApiPath),
  ])

  for (const [name, openapi] of [
    ['gateway-openapi.json', publicOpenApi],
    ['gateway-openapi.reference.json', referenceOpenApi],
  ]) {
    const statusItem = openapi.paths?.['/v1/jobs/{id}/status']
    assert.ok(statusItem, `${name} must include /v1/jobs/{id}/status path`)
    assert.ok(statusItem.get, `${name} must define GET on /v1/jobs/{id}/status`)

    const getOp = statusItem.get
    assert.deepEqual(getOp.security, [{ BearerAuth: [] }], `${name} status operation must require BearerAuth`)

    const response200 = getOp.responses?.['200']
    assert.ok(response200, `${name} must define 200 response for status GET`)
    const schemaRef = response200.content?.['application/json']?.schema?.$ref
    assert.equal(
      schemaRef,
      '#/components/schemas/JobStatusResponse',
      `${name} 200 response schema must reference JobStatusResponse`,
    )

    const statusSchema = openapi.components?.schemas?.JobStatusResponse
    assert.ok(statusSchema, `${name} must define components.schemas.JobStatusResponse`)
    assert.equal(statusSchema.type, 'object')
    assert.equal(statusSchema.additionalProperties, false)

    const requiredFields = [...(statusSchema.required ?? [])].sort()
    assert.deepEqual(
      requiredFields,
      ['error', 'id', 'status'],
      `${name} JobStatusResponse required fields must be id, status, error`,
    )

    const propertyKeys = Object.keys(statusSchema.properties ?? {}).sort()
    assert.deepEqual(
      propertyKeys,
      ['cancellation', 'error', 'id', 'status'],
      `${name} JobStatusResponse properties must strictly be id, status, error, cancellation`,
    )
  }
})

test('writes first-touch yir_src cookie and forwards utm_* via same-origin Rybbit with fallback', async () => {
  const configSource = await readFile(path.join(docsRoot, 'blume.config.ts'), 'utf8')
  const match = configSource.match(/const rybbitPageviews = `([\s\S]*?)`;/u)
  assert.ok(match, 'blume.config.ts must define rybbitPageviews')
  const scriptSource = match[1].replace(/\\\\/g, '\\')

  async function runScript({
    pathname,
    search = '',
    referrer = '',
    initialCookie = '',
    failSameOrigin = false,
    optOut = false,
  }) {
    const cookies = []
    let cookieStore = initialCookie
    const fetchCalls = []
    const listeners = new Map()
    const document = {
      get cookie() {
        return cookieStore
      },
      set cookie(value) {
        cookies.push(value)
        const pair = value.split(';', 1)[0]
        cookieStore = cookieStore ? `${cookieStore}; ${pair}` : pair
      },
      referrer,
      addEventListener(type, fn) {
        listeners.set(type, fn)
      },
    }
    const location = {
      hostname: 'yir.ai',
      host: 'yir.ai',
      protocol: 'https:',
      pathname,
      search,
    }
    const fetch = (url, init) => {
      fetchCalls.push({ url, init })
      if (failSameOrigin && url === '/x-e/track') {
        return Promise.reject(new TypeError('Blocked by CSP'))
      }
      return Promise.resolve({ ok: true })
    }
    const window = { __RYBBIT_OPTOUT__: optOut }
    runInNewContext(scriptSource, {
      window,
      document,
      location,
      fetch,
      URL,
      URLSearchParams,
      Date,
      Math,
      screen: { width: 1440, height: 900 },
      navigator: { doNotTrack: '0', language: 'en-US' },
      localStorage: { getItem: () => null },
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    return { cookies, fetchCalls, listeners }
  }

  // First docs landing from ChatGPT with sensitive extra query param
  const first = await runScript({
    pathname: '/docs/models/openai/gpt-image-2/',
    search: '?utm_source=chatgpt.com&utm_medium=referral&token=secret123',
    referrer: 'https://chatgpt.com/c/abc',
  })
  assert.equal(first.cookies.length, 1)
  assert.match(first.cookies[0], /^yir_src=[^;]+; Path=\/; Max-Age=5184000; SameSite=Lax; Secure$/u)
  const decoded = new URLSearchParams(decodeURIComponent(first.cookies[0].split(';', 1)[0].slice('yir_src='.length)))
  assert.equal(decoded.get('utm_source'), 'chatgpt.com')
  assert.equal(decoded.get('utm_medium'), 'referral')
  assert.equal(decoded.get('referrer_origin'), 'https://chatgpt.com')
  assert.equal(decoded.get('landing_path'), '/docs/models/openai/gpt-image-2')
  assert.equal(decoded.get('token'), null)
  assert.ok(Number(decoded.get('first_seen_at')) > 1_700_000_000)

  assert.equal(first.fetchCalls.length, 1)
  assert.equal(first.fetchCalls[0].url, '/x-e/track')
  assert.equal(first.fetchCalls[0].init.mode, 'same-origin')
  const body = JSON.parse(first.fetchCalls[0].init.body)
  assert.equal(body.pathname, '/docs/models/openai/gpt-image-2')
  assert.equal(body.querystring, '?utm_source=chatgpt.com&utm_medium=referral')
  assert.equal(body.referrer, 'https://chatgpt.com')

  // CSP rejection on /x-e/track falls back cleanly to events.sungerine.com
  const fallback = await runScript({
    pathname: '/zh/docs/getting-started/quickstart',
    search: '?utm_source=google',
    failSameOrigin: true,
  })
  assert.equal(fallback.fetchCalls.length, 2)
  assert.equal(fallback.fetchCalls[0].url, '/x-e/track')
  assert.equal(fallback.fetchCalls[1].url, 'https://events.sungerine.com/api/track')
  assert.equal(fallback.fetchCalls[1].init.mode, 'cors')
  assert.equal(JSON.parse(fallback.fetchCalls[1].init.body).querystring, '?utm_source=google')

  // Existing yir_src cookie is preserved; same-site referrer is stripped; invalid 404 token path is redacted
  const existing = await runScript({
    pathname: '/docs/notFound_SECRET_TOKEN',
    referrer: 'https://yir.ai/models/gpt-image-2',
    initialCookie: 'yir_src=landing_path%3D%252F',
  })
  assert.equal(existing.cookies.length, 0)
  assert.equal(JSON.parse(existing.fetchCalls[0].init.body).pathname, '/:other')

  const invalidPathFirst = await runScript({
    pathname: '/docs/bad_TOKEN',
    referrer: 'https://yir.ai/models/gpt-image-2',
    optOut: true,
  })
  assert.equal(invalidPathFirst.fetchCalls.length, 0)
  assert.equal(invalidPathFirst.cookies.length, 1)
  const redacted = new URLSearchParams(decodeURIComponent(invalidPathFirst.cookies[0].split(';', 1)[0].slice('yir_src='.length)))
  assert.equal(redacted.get('landing_path'), '/:other')
  assert.equal(redacted.get('referrer_origin'), null)
})

test('SiteHeader theme sync shares yir-theme across cookie, localStorage and toggle clicks', async () => {
  const source = await readFile(path.join(docsRoot, 'components', 'SiteHeader.astro'), 'utf8')
  const prefMatch = source.match(/const preferenceSync = `([\s\S]*?)`;/)
  const headerMatch = source.match(/const headerScript = `([\s\S]*?)`;/)
  assert.ok(prefMatch, 'expected preferenceSync inline script')
  assert.ok(headerMatch, 'expected headerScript inline script')

  const decodeTemplate = (raw) => raw.replace(/\\\\/g, '\\')
  const prefCode = decodeTemplate(prefMatch[1])
  const headerCode = decodeTemplate(headerMatch[1])

  const createEnv = ({ initialCookie = '', initialStorage = {}, systemDark = true } = {}) => {
    let cookieStr = initialCookie
    let dark = systemDark
    const store = new Map(Object.entries(initialStorage))
    const listeners = new Map()
    const docListeners = new Map()
    const mediaListeners = []
    const toggleAttrs = { 'aria-pressed': 'false' }
    const toggleButton = {
      setAttribute: (k, v) => { toggleAttrs[k] = String(v) },
      getAttribute: (k) => toggleAttrs[k] ?? null,
      closest: (sel) => (sel === '[data-blume-theme-toggle]' ? toggleButton : null),
    }
    let themeColor = '#0b0a09'
    const metaThemeColor = {
      setAttribute: (k, v) => { if (k === 'content') themeColor = String(v) },
    }
    const root = {
      dataset: { theme: 'dark' },
      style: { colorScheme: 'dark' },
      toggleAttribute: () => false,
      hasAttribute: () => false,
      removeAttribute: () => {},
      setAttribute: () => {},
    }
    const matchMedia = (query) => ({
      matches: query === '(prefers-color-scheme: dark)' ? dark : false,
      addEventListener: (_type, fn) => mediaListeners.push(fn),
      removeEventListener: () => {},
    })
    const win = {
      location: { pathname: '/docs/overview', search: '', hash: '', protocol: 'https:', replace: () => {} },
      navigator: { platform: 'Win32' },
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)) },
        removeItem: (k) => { store.delete(k) },
      },
      addEventListener: (type, fn) => {
        if (!listeners.has(type)) listeners.set(type, [])
        listeners.get(type).push(fn)
      },
      getComputedStyle: () => ({ opacity: '1' }),
      matchMedia,
    }
    const doc = {
      documentElement: root,
      visibilityState: 'visible',
      head: { appendChild: () => {}, removeChild: () => {} },
      createElement: () => ({ appendChild: () => {} }),
      createTextNode: () => ({}),
      querySelector: (sel) => (sel === 'meta[name="theme-color"]' ? metaThemeColor : null),
      querySelectorAll: (sel) => (sel === '[data-blume-theme-toggle]' ? [toggleButton] : []),
      addEventListener: (type, fn) => {
        if (!docListeners.has(type)) docListeners.set(type, [])
        docListeners.get(type).push(fn)
      },
      get cookie() { return cookieStr },
      set cookie(value) {
        const pair = String(value).split(';', 1)[0]
        const eq = pair.indexOf('=')
        const name = pair.slice(0, eq).trim()
        const parts = cookieStr ? cookieStr.split(/;\s*/).filter((p) => !p.startsWith(`${name}=`)) : []
        parts.push(pair)
        cookieStr = parts.join('; ')
      },
    }
    const run = (code) =>
      new Function(
        'window',
        'document',
        'localStorage',
        'location',
        'navigator',
        'addEventListener',
        'matchMedia',
        'requestAnimationFrame',
        'setTimeout',
        code,
      )(
        win,
        doc,
        win.localStorage,
        win.location,
        win.navigator,
        win.addEventListener,
        win.matchMedia,
        (fn) => fn(),
        (fn) => fn(),
      )

    return {
      win,
      doc,
      root,
      store,
      toggleButton,
      toggleAttrs,
      getThemeColor: () => themeColor,
      run,
      setSystemDark: (next) => {
        dark = next
        mediaListeners.forEach((fn) => fn())
      },
      emitWindow: (type, event = {}) => (listeners.get(type) ?? []).forEach((fn) => fn(event)),
      emitDocument: (type, event = {}) => (docListeners.get(type) ?? []).forEach((fn) => fn(event)),
    }
  }

  // 1. 未手动设置时默认跟随系统偏好，移除陈旧 blume-theme，并响应系统变化
  const defEnv = createEnv({ initialStorage: { 'blume-theme': 'dark' }, systemDark: false })
  defEnv.run(prefCode)
  assert.equal(defEnv.root.dataset.theme, 'light')
  assert.equal(defEnv.root.style.colorScheme, 'light')
  assert.equal(defEnv.store.has('blume-theme'), false)
  assert.equal(defEnv.toggleAttrs['aria-pressed'], 'true')

  defEnv.setSystemDark(true)
  assert.equal(defEnv.root.dataset.theme, 'dark')
  assert.equal(defEnv.toggleAttrs['aria-pressed'], 'false')

  // 2. 无 Cookie 时回退读取 localStorage["yir-theme"] 作为长期偏好
  const lsEnv = createEnv({ initialStorage: { 'yir-theme': 'light' }, systemDark: true })
  lsEnv.run(prefCode)
  assert.equal(lsEnv.root.dataset.theme, 'light')
  assert.equal(lsEnv.root.style.colorScheme, 'light')
  assert.equal(lsEnv.getThemeColor(), '#ffffff')
  assert.equal(lsEnv.store.get('blume-theme'), 'light')
  assert.equal(lsEnv.toggleAttrs['aria-pressed'], 'true')

  // 3. 旧版 yir-theme=system Cookie 视为未锁定（跟随系统，不回退读 localStorage）
  const sysEnv = createEnv({
    initialCookie: 'yir-theme=system',
    initialStorage: { 'yir-theme': 'light' },
    systemDark: true,
  })
  sysEnv.run(prefCode)
  assert.equal(sysEnv.root.dataset.theme, 'dark')
  assert.equal(sysEnv.store.has('blume-theme'), false)

  sysEnv.setSystemDark(false)
  assert.equal(sysEnv.root.dataset.theme, 'light')

  // 4. 手动点击切换写入 Cookie yir-theme + localStorage["yir-theme"] + blume-theme 锁定长期偏好
  const clickEnv = createEnv({ systemDark: true })
  clickEnv.run(prefCode)
  clickEnv.run(headerCode)
  clickEnv.emitDocument('click', { target: clickEnv.toggleButton })
  assert.equal(clickEnv.root.dataset.theme, 'light')
  assert.equal(clickEnv.root.style.colorScheme, 'light')
  assert.equal(clickEnv.getThemeColor(), '#ffffff')
  assert.equal(clickEnv.toggleAttrs['aria-pressed'], 'true')
  assert.equal(clickEnv.store.get('yir-theme'), 'light')
  assert.equal(clickEnv.store.get('blume-theme'), 'light')
  assert.match(clickEnv.doc.cookie, /(?:^|;\s*)yir-theme=light(?:;|$)/)

  // 手动锁定后，系统再变化也不覆盖用户偏好
  clickEnv.setSystemDark(false)
  clickEnv.setSystemDark(true)
  assert.equal(clickEnv.root.dataset.theme, 'light')

  // 跨标签页 storage 事件同步
  clickEnv.doc.cookie = 'yir-theme=dark; Path=/'
  clickEnv.store.set('yir-theme', 'dark')
  clickEnv.emitWindow('storage', { key: 'yir-theme' })
  assert.equal(clickEnv.root.dataset.theme, 'dark')
  assert.equal(clickEnv.getThemeColor(), '#0b0a09')
  assert.equal(clickEnv.toggleAttrs['aria-pressed'], 'false')
})

async function readJson(file) {
  return JSON.parse(await readFile(file, 'utf8'))
}

async function assertPageHasFrontmatter(file) {
  const content = await readFile(file, 'utf8')
  assert.match(content, /^---\r?\n/)
  assert.match(content, /\r?\ntitle:\s*(?:"[^"]+"|'[^']+'|[^\r\n]+)\r?\n/)
  assert.match(
    content,
    /\r?\ndescription:\s*(?:"[^"]+"|'[^']+'|[^\r\n]+)\r?\n/,
  )
}

async function findMdxFiles(directory, relativeDirectory = '') {
  const { readdir } = await import('node:fs/promises')
  const entries = await readdir(path.join(directory, relativeDirectory), {
    withFileTypes: true,
  })
  const files = []

  for (const entry of entries) {
    if (entry.name === 'node_modules') continue
    const relativePath = path.join(relativeDirectory, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await findMdxFiles(directory, relativePath)))
    } else if (entry.isFile() && entry.name.endsWith('.mdx')) {
      files.push(relativePath)
    }
  }

  return files
}

async function findFilesWithExtension(directory, extension) {
  const { readdir } = await import('node:fs/promises')
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []

  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await findFilesWithExtension(entryPath, extension)))
    } else if (entry.isFile() && entry.name.endsWith(extension)) {
      files.push(entryPath)
    }
  }

  return files
}
