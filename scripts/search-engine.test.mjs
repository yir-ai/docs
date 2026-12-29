import assert from 'node:assert/strict'
import test from 'node:test'

import {
  appendDocuments,
  buildSearchIndex,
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
    content: '429 YIR_RATE_LIMITED, 402 YIR_INSUFFICIENT_BALANCE, 404 YIR_MODEL_NOT_FOUND.',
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
