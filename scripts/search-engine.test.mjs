import assert from 'node:assert/strict'
import test from 'node:test'

import {
  appendDocuments,
  buildSearchIndex,
  createLocaleIndexLoader,
  highlightText,
  matchSnippet,
  normalizeText,
  parseQuery,
  searchIndex,
} from './search-engine.mjs'

const sampleDocs = [
  {
    route: '/zh/docs/models/alibaba/wan-2-6',
    title: 'Wan 2.6',
    description: '阿里巴巴通义万相视频模型',
    content: '模型 ID 别名 接口 alibaba/wan-2.6 wan-2.6、wan2.6 视频生成 时长 5、10',
    section: 'Alibaba',
    breadcrumb: ['模型', 'Alibaba'],
    locale: 'zh',
    version: '',
    keywords: ['alibaba/wan-2.6', 'wan-2.6', 'wan2.6', '万相', '通义万相'],
  },
  {
    route: '/zh/docs/models/alibaba/wan-2-7',
    title: 'Wan 2.7',
    description: '阿里巴巴通义万相视频模型',
    content: '模型 ID 别名 接口 alibaba/wan-2.7 wan-2.7、wan2.7 视频生成 时长 5、10',
    section: 'Alibaba',
    breadcrumb: ['模型', 'Alibaba'],
    locale: 'zh',
    version: '',
    keywords: ['alibaba/wan-2.7', 'wan-2.7', 'wan2.7', '万相', '通义万相'],
  },
  {
    route: '/zh/docs/models/openai/gpt-image-2',
    title: 'GPT Image 2',
    description: 'OpenAI 旗舰生图模型',
    content: '模型 ID 别名 接口 openai/gpt-image-2 gpt-image-2 图片生成 1K、2K、4K',
    section: 'OpenAI',
    breadcrumb: ['模型', 'OpenAI'],
    locale: 'zh',
    version: '',
    keywords: ['openai/gpt-image-2', 'gpt-image-2', 'OpenAI', '生图'],
  },
  {
    route: '/zh/docs/models/klingai/kling-3-0',
    title: 'Kling 3.0',
    description: '快手可灵第三代视频生成模型',
    content: '模型 ID 别名 接口 klingai/kling-3.0 kling-3.0、kling-v3 视频生成 4K',
    section: 'Kling AI',
    breadcrumb: ['模型', 'Kling AI'],
    locale: 'zh',
    version: '',
    keywords: ['klingai/kling-3.0', 'kling-3.0', 'kling-v3', '可灵', '快手'],
  },
  {
    route: '/zh/docs/models/bytedance/seedance-2-0',
    title: 'Seedance 2.0',
    description: '字节跳动视频生成模型',
    content: '模型 ID 别名 接口 bytedance/seedance-2.0 seedance-2.0 视频生成',
    section: 'ByteDance',
    breadcrumb: ['模型', 'ByteDance'],
    locale: 'zh',
    version: '',
    keywords: ['bytedance/seedance-2.0', 'seedance-2.0', '即梦', '豆包'],
  },
  {
    route: '/zh/docs/concepts/billing',
    title: '报价与计费',
    description: '读取请求的估价，用 max_cost 封顶，并了解计费与充值。',
    content: '按渠道实际账单计费。支持充值赠送和自动充值。',
    section: '核心概念',
    breadcrumb: ['核心概念'],
    locale: 'zh',
    version: '',
    boost: 2.6,
    keywords: ['定价', '价格', '费用', '充值', '发票', '退款'],
  },
  {
    route: '/zh/docs/console',
    title: 'Console',
    description: '管理 API Key、Routing Profile、调试台、日志与告警。',
    content: 'Yir Console 用于管理 Key 与路由、查看 Job。',
    section: 'Console',
    breadcrumb: ['Console'],
    locale: 'zh',
    version: '',
    boost: 2.3,
    keywords: ['控制台', '调试台', 'playground', '日志', '告警'],
  },
  {
    route: '/docs/reference/files/create-files',
    title: 'Upload a file',
    description: 'Create an upload URL for a reference file.',
    content: 'POST /v1/files Creates a presigned upload slot for reference images, videos, or audio.',
    section: 'Files',
    breadcrumb: ['API Reference', 'Files'],
    locale: 'en',
    version: '',
  },
  {
    route: '/docs/reference/images/submit-image-generation',
    title: 'Submit an image generation job',
    description: 'Create an asynchronous image generation job.',
    content: 'POST /v1/images/generations Submits an async image generation job.',
    section: 'Images',
    breadcrumb: ['API Reference', 'Images'],
    locale: 'en',
    version: '',
  },
  {
    route: '/docs/reference/files/get-file',
    title: 'Get a file',
    description: 'Read metadata for an uploaded file.',
    content: 'GET /v1/files/{id} Returns file metadata and expiration time.',
    section: 'Files',
    breadcrumb: ['API Reference', 'Files'],
    locale: 'en',
    version: '',
  },
  {
    route: '/docs/account-api',
    title: 'Account API',
    description: 'Read account analytics and change settings.',
    content: 'Account API allows analytics and alerts management across an application.',
    section: 'Console',
    breadcrumb: ['Console'],
    locale: 'en',
    version: '',
  },
  {
    route: '/docs/models/bfl/flux-2-klein-4b',
    title: 'FLUX.2 [klein] 4B',
    description: 'Black Forest Labs image model.',
    content: 'Model ID Alias Endpoint bfl/flux-2-klein-4b flux-2-klein-4b Image generation 2048x2048 2048x1536 2016x864 0',
    section: 'Black Forest Labs',
    breadcrumb: ['Models', 'Black Forest Labs'],
    locale: 'en',
    version: '',
  },
  {
    route: '/docs/models/bytedance/seedance-2-0',
    title: 'Seedance 2.0',
    description: 'ByteDance video model.',
    content: 'Model ID Alias Endpoint bytedance/seedance-2.0 seedance-2.0 Video generation',
    section: 'ByteDance',
    breadcrumb: ['Models', 'ByteDance'],
    locale: 'en',
    version: '',
  },
  {
    route: '/docs/production/webhooks',
    title: 'Webhooks',
    description: 'Receive terminal Job events over HTTPS and verify signatures.',
    content: 'Verify X-Yir-Signature using YIR_WEBHOOK_SECRET and HMAC SHA-256.',
    section: 'Production',
    breadcrumb: ['Production'],
    locale: 'en',
    version: '',
    boost: 2.5,
    keywords: ['webhook', 'callback', 'x-yir-signature', 'yir_webhook_secret'],
  },
  {
    route: '/docs/production/error-codes',
    title: 'Error codes',
    description: 'Every stable Yir error code and HTTP status.',
    content: '429 YIR_RATE_LIMITED, 402 YIR_INSUFFICIENT_BALANCE, 404 YIR_MODEL_NOT_FOUND. Applies to POST /v1/images/generations and /v1/files.',
    section: 'Production',
    breadcrumb: ['Production'],
    locale: 'en',
    version: '',
    boost: 2.8,
    keywords: ['429', 'rate_limited', 'insufficient_balance', 'model_not_found'],
  },
]

test('normalizes full-width characters, diacritics and splits mixed CN/EN queries', () => {
  assert.equal(normalizeText('ＡＰＩ　Café'), 'api cafe')
  const q = parseQuery('Webhook签名')
  assert.deepEqual(q.atoms.map((a) => a.raw), ['webhook', '签名'])
  const stopQ = parseQuery('Get a file')
  assert.deepEqual(stopQ.atoms.map((a) => a.raw), ['get', 'file'])
  const zhQ = parseQuery('怎么计费')
  assert.deepEqual(zhQ.atoms.map((a) => a.raw), ['计费'])
})

test('ranks exact model IDs first in Chinese without dropping multi-prefix matches', () => {
  const index = buildSearchIndex(sampleDocs)
  assert.equal(searchIndex(index, 'alibaba/wan-2.6', { locale: 'zh' }).hits[0]?.url, '/zh/docs/models/alibaba/wan-2-6')
  assert.equal(searchIndex(index, 'klingai/kling-3.0', { locale: 'zh' }).hits[0]?.url, '/zh/docs/models/klingai/kling-3-0')
  assert.equal(searchIndex(index, 'openai/gpt-image-2', { locale: 'zh' }).hits[0]?.url, '/zh/docs/models/openai/gpt-image-2')
})

test('avoids English single-letter and digit prefix explosion', () => {
  const index = buildSearchIndex(sampleDocs)
  assert.equal(searchIndex(index, 'Get a file', { locale: 'en' }).hits[0]?.url, '/docs/reference/files/get-file')
  assert.equal(searchIndex(index, 'seedance 2.0', { locale: 'en' }).hits[0]?.url, '/docs/models/bytedance/seedance-2-0')
})

test('supports concatenated variants, unprefixed error codes, synonyms and typo fallback', () => {
  const index = buildSearchIndex(sampleDocs)
  assert.equal(searchIndex(index, 'kling3', { locale: 'zh' }).hits[0]?.url, '/zh/docs/models/klingai/kling-3-0')
  assert.equal(searchIndex(index, '即梦', { locale: 'zh' }).hits[0]?.url, '/zh/docs/models/bytedance/seedance-2-0')
  assert.equal(searchIndex(index, '控制台', { locale: 'zh' }).hits[0]?.url, '/zh/docs/console')
  assert.equal(searchIndex(index, 'rate_limited', { locale: 'en' }).hits[0]?.url, '/docs/production/error-codes')
  assert.equal(searchIndex(index, 'webhok', { locale: 'en' }).hits[0]?.url, '/docs/production/webhooks')
  assert.equal(searchIndex(index, 'X-Yir-Signature', { locale: 'en' }).hits[0]?.url, '/docs/production/webhooks')
})

test('falls back across locales when current locale has zero matches and deduplicates appends', () => {
  const index = buildSearchIndex(sampleDocs.filter((d) => d.locale === 'en'))
  appendDocuments(index, sampleDocs.filter((d) => d.locale === 'zh'))
  appendDocuments(index, sampleDocs.filter((d) => d.locale === 'zh'))
  assert.equal(index.entries.length, sampleDocs.length)

  const res = searchIndex(index, '怎么计费', { locale: 'en' })
  assert.equal(res.fallbackLocale, 'zh')
  assert.equal(res.hits[0]?.url, '/zh/docs/concepts/billing')
})

test('escapes HTML safely in highlightText and matchSnippet', () => {
  const highlighted = highlightText('<script>alert("webhook")</script>', 'webhook')
  assert.equal(highlighted.includes('<script>'), false)
  assert.match(highlighted, /&lt;script&gt;.*<mark>webhook<\/mark>.*&lt;\/script&gt;/)
  const snippet = matchSnippet('Alpha beta gamma webhook delta', 'webhook', 20)
  assert.match(snippet, /webhook/)
})

test('ranks API Reference endpoints above higher-boost prose pages', () => {
  const index = buildSearchIndex(sampleDocs)
  assert.equal(
    searchIndex(index, 'POST /v1/images/generations', { locale: 'en' }).hits[0]?.url,
    '/docs/reference/images/submit-image-generation',
  )
  assert.equal(
    searchIndex(index, '/v1/files', { locale: 'en' }).hits[0]?.url,
    '/docs/reference/files/create-files',
  )
})

test('splits Chinese natural language clauses without breaking compound words and caps oversized pasted queries', () => {
  const q1 = parseQuery('怎么取消正在运行的任务')
  assert.deepEqual(q1.atoms.map((a) => a.raw), ['取消', '运行', '任务'])
  const q2 = parseQuery('如何设置最高费用')
  assert.deepEqual(q2.atoms.map((a) => a.raw), ['最高费用'])
  const q3 = parseQuery('怎么查看余额')
  assert.deepEqual(q3.atoms.map((a) => a.raw), ['余额'])
  const q4 = parseQuery('设置')
  assert.deepEqual(q4.atoms.map((a) => a.raw), ['设置'])

  // Guard normal Chinese compounds against single-char particle stripping regressions.
  assert.deepEqual(parseQuery('什么是饱和度').atoms.map((a) => a.raw), ['饱和度'])
  assert.deepEqual(parseQuery('饱和度是什么').atoms.map((a) => a.raw), ['饱和度'])
  assert.deepEqual(parseQuery('了解计费').atoms.map((a) => a.raw), ['计费'])
  assert.deepEqual(parseQuery('图片或者视频').atoms.map((a) => a.raw), ['图片', '视频'])
  assert.deepEqual(parseQuery('柔和光线').atoms.map((a) => a.raw), ['柔和光线'])
  assert.deepEqual(parseQuery('目的地址').atoms.map((a) => a.raw), ['目的地址'])
  assert.deepEqual(parseQuery('报价与计费').atoms.map((a) => a.raw), ['报价与计费'])
  assert.deepEqual(parseQuery('参与回调').atoms.map((a) => a.raw), ['参与回调'])
  assert.deepEqual(parseQuery('支持视频吗').atoms.map((a) => a.raw), ['支持视频'])

  const huge = parseQuery('error '.repeat(500) + 'YIR_RATE_LIMITED')
  assert.ok(huge.atoms.length <= 12)
})

test('highlights full identifiers cleanly without mid-word sub-matches or chopped words', () => {
  // Must not highlight "rate" inside "separate".
  const noMidWord = highlightText('Use a separate key per environment for rate limits.', 'rate_limited')
  assert.doesNotMatch(noMidWord, /sepa<mark>rate<\/mark>/i)
  assert.match(noMidWord, /<mark>rate<\/mark> limits/)

  // Must prefer full identifier match over sub-token when both appear.
  const fullIdent = highlightText('Set webhook_url and verify with YIR_WEBHOOK_SECRET in env.', 'YIR_WEBHOOK_SECRET')
  assert.match(fullIdent, /<mark>YIR_WEBHOOK_SECRET<\/mark>/)
  assert.doesNotMatch(fullIdent, /<mark>webhook<\/mark>_url/i)

  // matchSnippet locates full identifier later in text instead of stopping at an early sub-token.
  const longDoc = 'Set webhook_url on requests. ' + 'Details about delivery retries. '.repeat(12) + 'Export YIR_WEBHOOK_SECRET on your server.'
  const located = matchSnippet(longDoc, 'YIR_WEBHOOK_SECRET', 120)
  assert.match(located, /YIR_WEBHOOK_SECRET/)
  assert.doesNotMatch(located, /^…[a-z]{1,4}\s/i)
})

test('preserves section filtering during cross-locale fallback', () => {
  const index = buildSearchIndex(sampleDocs)
  const fallbackFiltered = searchIndex(index, '万相', {
    locale: 'en',
    section: 'Alibaba',
    allowLocaleFallback: true,
  })
  assert.equal(fallbackFiltered.fallbackLocale, 'zh')
  assert.equal(fallbackFiltered.hits.length, 2)
  assert.ok(fallbackFiltered.hits.every((h) => h.section === 'Alibaba'))
})

test('createLocaleIndexLoader deduplicates 404 fallback, tracks missing locales without permanent lock, and retries after failures', async () => {
  const enDocs = sampleDocs.filter((d) => d.locale === 'en')
  const zhDocs = sampleDocs.filter((d) => d.locale === 'zh')
  const urlFor = (loc) => (loc === 'all' ? '/docs/blume-search.json' : `/docs/blume-search-${loc}.json`)

  // 1) Split files 404 concurrently -> combined index fetched only once and both locales marked loaded.
  {
    const index = buildSearchIndex([])
    const calls = []
    const loader = createLocaleIndexLoader({
      index,
      urlFor,
      fetchJson: async (url) => {
        calls.push(url)
        if (url !== '/docs/blume-search.json') throw new Error('HTTP 404')
        await new Promise((r) => setTimeout(r, 15))
        return [...enDocs, ...zhDocs]
      },
    })
    await loader.ensureAll()
    assert.equal(calls.filter((u) => u === '/docs/blume-search.json').length, 1)
    assert.equal(loader.isLoaded('en'), true)
    assert.equal(loader.isLoaded('zh'), true)
  }

  // 2) Split zh 404 and combined index lacks zh -> zh is NOT marked loaded, cools down briefly,
  //    then retries after TTL or resetUnavailable() once zh becomes available.
  {
    const index = buildSearchIndex([])
    const calls = []
    let clock = 1000
    let zhAvailable = false
    const loader = createLocaleIndexLoader({
      index,
      urlFor,
      unavailableTtlMs: 30_000,
      now: () => clock,
      fetchJson: async (url) => {
        calls.push(url)
        if (url === '/docs/blume-search-zh.json') {
          if (!zhAvailable) throw new Error('HTTP 404')
          return zhDocs
        }
        if (url === '/docs/blume-search.json') return enDocs
        return enDocs
      },
    })

    await loader.ensureLocale('zh')
    assert.equal(loader.isLoaded('en'), true)
    assert.equal(loader.isLoaded('zh'), false)
    assert.equal(loader.isReady('zh'), true)

    // Subsequent keystrokes within TTL must not hammer 404 + combined index again.
    const callsAfterFirst = calls.length
    await loader.ensureLocale('zh')
    assert.equal(calls.length, callsAfterFirst)

    // Reopening dialog or TTL expiry clears cooldown and loads zh once it is back.
    zhAvailable = true
    loader.resetUnavailable()
    assert.equal(loader.isReady('zh'), false)
    await loader.ensureLocale('zh')
    assert.equal(loader.isLoaded('zh'), true)
    assert.equal(searchIndex(index, '怎么计费', { locale: 'zh' }).hits[0]?.url, '/zh/docs/concepts/billing')
  }

  // 3) Transient total failure does not cache failure; next attempt succeeds.
  {
    const index = buildSearchIndex([])
    let online = false
    const loader = createLocaleIndexLoader({
      index,
      urlFor,
      fetchJson: async (url) => {
        if (!online) throw new Error('network down')
        return url.endsWith('-zh.json') ? zhDocs : enDocs
      },
    })
    await assert.rejects(() => loader.ensureLocale('zh'))
    assert.equal(loader.isReady('zh'), false)
    online = true
    await loader.ensureLocale('zh')
    assert.equal(loader.isLoaded('zh'), true)
  }
})
