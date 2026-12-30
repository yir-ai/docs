import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import creatorMarks from './creator-marks.json' with { type: 'json' }

// Builds one reference page per model from openapi/model-contracts.json, in
// English and Chinese. Facts the contract cannot express (channel behavior,
// differences from the maker's API, billing details) live in hand-written notes
// under docs/models/_notes/<creator>/<page>.mdx and are spliced in with <include>.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const contractsPath = path.join(root, 'openapi', 'model-contracts.json')

const LOCALES = {
  en: { dir: 'docs/models', contract: 'en', docs: '/docs', notesRoot: '/models/_notes' },
  zh: { dir: 'docs/zh/models', contract: 'zh-CN', docs: '/zh/docs', notesRoot: '/zh/models/_notes' },
}

// Creator ID → sidebar group title.
const CREATORS = {
  alibaba: 'Alibaba', bfl: 'Black Forest Labs', bytedance: 'ByteDance', elevenlabs: 'ElevenLabs', google: 'Google', heygen: 'HeyGen', higgsfield: 'Higgsfield', hitem3d: 'Hitem3D', hyper3d: 'Hyper3D', ideogram: 'Ideogram', krea: "Krea", klingai: 'Kling AI', lightricks: 'Lightricks',
  meituan: 'Meituan', meshy: 'Meshy', meta: 'Meta', microsoft: 'Microsoft', midjourney: 'Midjourney', minimax: 'MiniMax', nanoapi: 'NanoAPI', openai: 'OpenAI', pixverse: 'PixVerse', prodia: 'Prodia', pruna: 'Pruna AI', recraft: 'Recraft', reve: 'Reve', 'sand-ai': 'Sand AI', 'skywork-ai': 'Skywork AI', spacexai: 'xAI', suno: 'Suno',
  tencent: 'Tencent', topaz: 'Topaz Labs', tripo: 'Tripo',
}

// Models whose notes are shared with another page.
const SHARED_NOTES = {
  'alibaba/happywan-prime': 'alibaba/happywan',
  'bfl/flux-3.1-video-fast': 'bfl/flux-3-1-video',
  'bytedance/video-upscaler': 'topaz/proteus',
  'microsoft/mai-image-2.7-flash': 'microsoft/mai-image-2-7',
  'openai/gpt-image-2.5-flare': 'openai/gpt-image-2-5',
  'openai/gpt-image-2.5-sunburst': 'openai/gpt-image-2-5',
  'higgsfield/genjutsu-1.0-motion-transfer': 'nanoapi/genjutsu-1-0',
  'higgsfield/genjutsu-light-1.0-object-swap': 'higgsfield/genjutsu-lite-1-0',
  'suno/suno-v6-mini': 'suno/suno-v6',
  'suno/suno-v6-wild': 'suno/suno-v6',
  'suno/suno-v6.1': 'suno/suno-v6',
  'suno/suno-v6.1-wild': 'suno/suno-v6',
  'topaz/starlight-precise-2.6': 'topaz/proteus',
}

// Genjutsu's documented workflows are grouped under their maker and version.
// The public model IDs still come from the contract.
const GENJUTSU_VERSIONS = {
  genjutsu: 'Genjutsu',
  'genjutsu-light': 'Genjutsu Light',
}

const GENJUTSU_PAGES = {
  'higgsfield/genjutsu-1.0-motion-transfer': { version: 'genjutsu', slug: 'motion-transfer' },
  'higgsfield/genjutsu-1.0-object-swap': { version: 'genjutsu', slug: 'object-swap' },
  'higgsfield/genjutsu-light-1.0-object-swap': { version: 'genjutsu-light', slug: 'object-swap' },
}

const GENJUTSU_OPERATIONS = {
  'motion-transfer': { en: 'Motion Transfer', zh: '动作迁移' },
  'object-swap': { en: 'Object Swap', zh: '对象替换' },
}

// Models whose market page slug differs from the default ID derivation
// (shared public pages, frozen legacy slugs, or redirected successors).
// Mirrors yir-api yirWebPublicModelSlugV1 + PublicPage + yir-web MODEL_SLUG_REDIRECTS.
const MARKET_PAGE_SLUGS = {
  'higgsfield/genjutsu-1.0-motion-transfer': 'genjutsu-1',
  'higgsfield/genjutsu-light-1.0-object-swap': 'genjutsu-lite-1',
  'klingai/kling-4.5-preview': 'kling-4-5',
  'meta/muse-video': 'muse-video-2',
  'openai/gpt-image-2.5-flare': 'gpt-image-2-5',
  'openai/gpt-image-2.5-sunburst': 'gpt-image-2-5',
  'openai/gpt-image-2.6-flare': 'gpt-image-2-6',
  'openai/gpt-image-2.6-sunburst': 'gpt-image-2-6',
}

// Active contract models that currently have no live public Model Market detail page.
const NO_MARKET_PAGE = new Set([
  'pruna/p-video-avatar',
  'pruna/p-video-replace',
])

const PLAYGROUND_OPERATIONS = new Set(['generate_image', 'generate_video'])

/** Derives the live yir.ai/models/<slug> target for an active model, or null when it falls back to /models. */
export function marketSlug(model) {
  const retired = model.lifecycle?.retired_at && Date.parse(model.lifecycle.retired_at) <= Date.now()
  if (retired || NO_MARKET_PAGE.has(model.id)) return null
  if (MARKET_PAGE_SLUGS[model.id]) return MARKET_PAGE_SLUGS[model.id]
  const name = model.id.includes('/') ? model.id.slice(model.id.lastIndexOf('/') + 1) : model.id
  return name.replaceAll('.0-', '-').replace(/\.0$/, '').replaceAll('.', '-')
}

export function marketUrl(model, lang) {
  const base = lang === 'zh' ? 'https://yir.ai/zh/models' : 'https://yir.ai/models'
  const slug = marketSlug(model)
  return slug ? `${base}/${slug}` : base
}

function modelPageRoute(id) {
  const genjutsu = GENJUTSU_PAGES[id]
  if (genjutsu) return `higgsfield/${genjutsu.version}/${genjutsu.slug}`
  const { creator, slug } = pagePath(id)
  return `${creator}/${slug}`
}

function modelPageTitle(model, lang) {
  const genjutsu = GENJUTSU_PAGES[model.id]
  if (genjutsu) return `${GENJUTSU_VERSIONS[genjutsu.version]} ${GENJUTSU_OPERATIONS[genjutsu.slug][lang]}`
  return (model.locales[LOCALES[lang].contract] ?? model.locales.en).label
}

const TEXT = {
  en: {
    generated: 'Generated by scripts/generate-model-pages.mjs from openapi/model-contracts.json. Do not edit; write notes in',
    operations: { generate_image: '[Image generation](/docs/guides/image-generation)', generate_video: '[Video generation](/docs/guides/video-generation)', generate_music: '[Audio generation](/docs/guides/audio-generation)', generate_sound_effect: '[Audio generation](/docs/guides/audio-generation#sound-effects)', generate_speech: '[Audio generation](/docs/guides/audio-generation#text-to-speech)', generate_3d: '[3D generation](/docs/guides/3d-generation)' },
    alias: 'Alias', aliases: 'Aliases', modelId: 'Model ID', endpoint: 'Endpoint',
    optionalPrompt: 'Text is optional in these input modes on explicitly supported channels:',
    promptMinimum: (limit, modes) => `Minimum prompt length: ${limit} Unicode characters after trimming${modes ? ` (${modes})` : ""}.`,
    promptLimit: (limit, modes) => `Prompt limit: ${limit.toLocaleString('en-US')} characters${modes ? ` (${modes})` : ''}; longer prompts are rejected with 400.`,
    inputModes: 'Input modes', mode: 'Mode', references: 'References', roles: 'Reference roles',
    modeNames: { text: 'Text only', image: 'Image input', reference: 'Reference media', multiview: 'Multi-view images', upscale: 'Upscale (no prompt)', layer_decomposition: 'Layer decomposition' },
    framePair: (resolution, silent) => resolution
      ? `Both frames together limit output to ${code(resolution)}${silent ? ' without audio' : ''}`
      : 'Both frames together require silent video',
    maxClip: s => `up to ${s} s each`,
    maxWithMultiple: s => `with multiple clips, output up to ${s} s`,
    none: '—', atLeastOne: list => `At least one ${list}`, maxDuration: (role, s) => `With \`${role}\`: up to ${s} s`,
    parameters: 'Parameters', param: 'Parameter', desc: 'Description', values: 'Values', def: 'Default', req: 'Required',
    yes: 'Yes', no: 'No', notSet: 'Not set', range: (a, b) => `${a} to ${b}`, onlyIn: m => `Only in ${m}.`,
    examples: 'Examples', example: mode => `\`${mode}\` input:`,
    // Search titles target "<model> API documentation"; pricing searches belong to the yir.ai model pages.
    seoTitle: name => `${name} API Documentation: Parameters & Examples`,
    seoDescription: (name, id, desc) => `${name} API documentation: model ID ${id}, input modes, parameters, defaults and request examples. ${desc}`,
    quickActions: (priceUrl, playgroundUrl) => playgroundUrl
      ? `Compare live channel prices on [Model Market](${priceUrl}), try this model in the [Playground](${playgroundUrl}), or [get an API Key](https://yir.ai/console/api-keys).`
      : `Compare live channel prices on [Model Market](${priceUrl}) or [get an API Key](https://yir.ai/console/api-keys).`,
    contract: (id, priceUrl) => `The authoritative contract is \`GET /v1/models/${id}?view=contract\`. A valid parameter does not mean every channel can run it, so [quote](/docs/concepts/billing#get-a-quote) the complete request. Prices and channels are listed in [Model Market](${priceUrl}).`,
    index: 'All models', model: 'Model', type: 'Type', types: { generate_image: 'Image', generate_video: 'Video', generate_music: 'Music', generate_sound_effect: 'Sound effect', generate_speech: 'Speech', generate_3d: '3D' },
    sep: ', ', colon: ': ',
    subjectOnly: 'only in subjects',
    subjects: {
      title: mode => `Subject references (\`${mode}\`)`,
      intro: 'Give references the same `references[].subject` name to group them into one subject, and refer to it in the prompt as `@<subject>`.',
      photos: (max, images) => `Photo subjects: up to ${max}, each with ${images} \`reference_image\``,
      videos: (max, videos) => `Video subjects: up to ${max}, each with ${videos} \`reference_video\` and no photos`,
      voices: (perSubject, audioOnly) => `Voice: a subject may add ${perSubject} \`reference_audio\` as its voice${audioOnly ? `; up to ${audioOnly} subjects with only \`reference_audio\` are standalone voices` : ''}`,
      mixed: 'Subjects can be combined with ungrouped references; the reference count covers ungrouped references plus subjects, and role limits apply to ungrouped references only.',
      exclusive: 'With subjects, every reference must be a `reference_image` with a subject.',
      overrides: 'With subjects, these values apply:',
      resolution: 'resolution', aspectRatio: 'aspect ratio', duration: 'duration', audio: 'generate audio', seconds: s => `${s} s`, defaultValue: v => ` (default ${v})`,
    },
  },
  zh: {
    generated: '由 scripts/generate-model-pages.mjs 根据 openapi/model-contracts.json 生成，请勿手改；补充说明写在',
    operations: { generate_image: '[图片生成](/zh/docs/guides/image-generation)', generate_video: '[视频生成](/zh/docs/guides/video-generation)', generate_music: '[音频生成](/zh/docs/guides/audio-generation)', generate_sound_effect: '[音频生成](/zh/docs/guides/audio-generation#音效)', generate_speech: '[音频生成](/zh/docs/guides/audio-generation#文字转语音)', generate_3d: '[3D 生成](/zh/docs/guides/3d-generation)' },
    alias: '别名', aliases: '别名', modelId: '模型 ID', endpoint: '接口',
    optionalPrompt: '以下输入模式可在明确支持的渠道省略文字：',
    promptMinimum: (limit, modes) => `提示词去除首尾空白后至少需要 ${limit} 个 Unicode 字符${modes ? `（${modes}）` : ""}。`,
    promptLimit: (limit, modes) => `提示词上限：${limit} 个字符${modes ? `（${modes}）` : ''}，超出时返回 400。`,
    inputModes: '输入模式', mode: '模式', references: '参考数量', roles: '参考角色',
    modeNames: { text: '纯文本', image: '图片输入', reference: '参考素材', multiview: '多视角图片', upscale: '超分（不收提示词）', layer_decomposition: '图层拆分' },
    framePair: (resolution, silent) => resolution
      ? `同时使用首尾帧时仅支持 ${code(resolution)}${silent ? ' 无声视频' : ''}`
      : '同时使用首尾帧时仅支持无声视频',
    maxClip: s => `每段最长 ${s} 秒`,
    maxWithMultiple: s => `多段时输出最长 ${s} 秒`,
    none: '—', atLeastOne: list => `至少包含 ${list} 之一`, maxDuration: (role, s) => `带 \`${role}\` 时最长 ${s} 秒`,
    parameters: '参数', param: '参数', desc: '说明', values: '取值', def: '默认值', req: '必填',
    yes: '是', no: '否', notSet: '不设置', range: (a, b) => `${a}–${b}`, onlyIn: m => `仅 ${m} 模式。`,
    examples: '示例', example: mode => `\`${mode}\` 输入：`,
    seoTitle: name => `${name} API 文档：参数与调用示例`,
    seoDescription: (name, id, desc) => `${name} API 文档：模型 ID ${id}、输入模式、参数取值与默认值，附请求示例。${desc}`,
    quickActions: (priceUrl, playgroundUrl) => playgroundUrl
      ? `在[模型市场](${priceUrl})查看各渠道实时价格，在[调试台](${playgroundUrl})试跑，或前往控制台[获取 API Key](https://yir.ai/zh/console/api-keys)。`
      : `在[模型市场](${priceUrl})查看各渠道实时价格，或前往控制台[获取 API Key](https://yir.ai/zh/console/api-keys)。`,
    contract: (id, priceUrl) => `完整合同以 \`GET /v1/models/${id}?view=contract\` 为准。参数合法不代表每个渠道都能执行，请对完整请求[报价](/zh/docs/concepts/billing#获取报价)。价格与渠道见[模型市场](${priceUrl})。`,
    index: '全部模型', model: '模型', type: '类型', types: { generate_image: '图片', generate_video: '视频', generate_music: '音乐', generate_sound_effect: '音效', generate_speech: '语音', generate_3d: '3D' },
    sep: '、', colon: '：',
    subjectOnly: '仅用于主体',
    subjects: {
      title: mode => `主体参考（\`${mode}\`）`,
      intro: '给参考素材设置相同的 `references[].subject` 名称即可归为一个主体，提示词中用 `@<subject>` 引用。',
      photos: (max, images) => `照片主体：最多 ${max} 个，每个 ${images} 张 \`reference_image\``,
      videos: (max, videos) => `视频主体：最多 ${max} 个，每个 ${videos} 个 \`reference_video\`，不带照片`,
      voices: (perSubject, audioOnly) => `音色：每个主体可加 ${perSubject} 个 \`reference_audio\` 作为其音色${audioOnly ? `；只有 \`reference_audio\` 的主体是独立音色，最多 ${audioOnly} 个` : ''}`,
      mixed: '主体可与未分组参考素材同时使用；参考数量按“未分组参考素材数 + 主体数”计，角色数量限制只计未分组参考素材。',
      exclusive: '使用主体时，所有参考素材都必须是带 subject 的 `reference_image`。',
      overrides: '使用主体时，以下取值生效：',
      resolution: '分辨率', aspectRatio: '画幅', duration: '时长', audio: '生成音频', seconds: s => `${s} 秒`, defaultValue: v => `（默认 ${v}）`,
    },
  },
}

const EXAMPLE_ROLE = { image: ['first_frame', 'reference_image'], reference: ['reference_image', 'reference_video'], multiview: ['front_view', 'back_view'] }
const EXAMPLE_PROMPT = { generate_image: 'A watercolor fox reading a map in a pine forest', generate_video: 'A paper boat drifting down a rainy city street, slow tracking shot', generate_music: 'Warm indie folk, acoustic guitar and soft vocals, a quiet morning walk', generate_sound_effect: 'A heavy wooden door creaking open in an empty stone hall', generate_speech: 'Good morning. The city is still waking up.', generate_3d: 'A weathered wooden armchair with a woven seat' }
const AVATAR_SCRIPT = 'Welcome to the team. Here is what to expect on your first day.'
const MOTION_PROMPT = 'The character in the photo performs the movement from the reference video.'
// The REST API accepts these without a prompt, but OpenAPI clients and SDK 0.16 require one.
const UPSCALE_PROMPT = 'Upscale the source video.'
const SWAP_PROMPT = 'Replace the red mug in @video_1 with the blue mug from @image_1.'
const REFERENCE_VIDEO_PROMPTS = {
  'bytedance/video-upscaler': UPSCALE_PROMPT,
  'topaz/proteus': UPSCALE_PROMPT,
  'topaz/starlight-precise-2.6': UPSCALE_PROMPT,
  'higgsfield/genjutsu-1.0-motion-transfer': MOTION_PROMPT,
  'higgsfield/genjutsu-1.0-object-swap': SWAP_PROMPT,
  'higgsfield/genjutsu-light-1.0-object-swap': SWAP_PROMPT,
  'pruna/p-video-replace': 'Replace the person in the video with the person in the photo.',
}
const AVATAR_PROMPTS = {
  'heygen/avatar-iv': AVATAR_SCRIPT,
  'pruna/p-video-avatar': AVATAR_SCRIPT,
  'heygen/heygen-avatar-6-turbo': 'Face the camera and use small, natural hand gestures while speaking.',
}
// 3D image and multi-view input and image upscaling take no prompt.
const PROMPTLESS_MODES = { generate_3d: ['image', 'multiview'], generate_image: ['upscale'] }
// Vocal music with default parameters needs lyrics.
const EXAMPLE_LYRICS = { generate_music: '[Verse]\nMorning light on an empty street\n[Chorus]\nWalk with me, slow and sweet' }
// Music models that take no custom lyrics: their vocal example asks the model to write them.
const AUTO_LYRICS_MODELS = new Set(['elevenlabs/music-v2', 'elevenlabs/music-v2.5'])

const code = value => `\`${typeof value === 'string' ? value : JSON.stringify(value)}\``
const cell = text => String(text).replace(/\|/g, '\\|').replace(/\n/g, ' ')
// Wraps CLI flags such as Midjourney `--stylize` in code so the site does not typeset `--` as a dash.
const flags = text => String(text).replace(/(^|[\s(])(--[a-z][a-z-]*)/g, '$1`$2`')

/** `openai/gpt-image-2.5-flare` → { creator: 'openai', slug: 'gpt-image-2-5-flare' }. */
export function pagePath(id) {
  const [creator, name] = id.split('/')
  return { creator, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') }
}

/** Merges operations that the contract splits per input mode into one view per operation kind. */
function operationViews(model) {
  const views = new Map()
  for (const op of model.operations) {
    const view = views.get(op.operation) ?? { operation: op.operation, modes: [], constraints: {}, params: new Map() }
    for (const mode of op.input_modes) {
      if (view.modes.includes(mode)) continue
      view.modes.push(mode)
      view.constraints[mode] = op.input_constraints[mode] ?? {}
      for (const param of op.parameters) {
        // Ignored parameters are still accepted for older requests but change nothing
        // (the output follows the input media), so pages neither list nor send them.
        if (param.ignored) continue
        // In reference mode the recording supplies the voice.
        if (op.operation === 'generate_speech' && mode === 'reference' && param.name === 'voice') continue
        const slot = view.params.get(param.name) ?? new Map()
        const key = JSON.stringify({ ...param, locales: undefined })
        const variant = slot.get(key) ?? { param, modes: [] }
        variant.modes.push(mode)
        slot.set(key, variant)
        view.params.set(param.name, slot)
      }
    }
    views.set(op.operation, view)
  }
  return [...views.values()]
}

function roleCell(constraint, t) {
  const lines = []
  if (constraint.reference_counts_by_role) {
    for (const [role, count] of Object.entries(constraint.reference_counts_by_role)) {
      // A role capped at 0 next to subject_references is only accepted inside a subject (e.g. a subject's voice).
      const amount = count.maximum === 0 && constraint.subject_references ? t.subjectOnly : count.minimum === count.maximum ? count.maximum : t.range(count.minimum, count.maximum)
      const limits = [`\`${role}\` ${amount}`]
      if (count.max_input_seconds) limits.push(t.maxClip(count.max_input_seconds))
      if (count.max_duration_with_multiple) limits.push(t.maxWithMultiple(count.max_duration_with_multiple))
      lines.push(limits.join(t.sep))
    }
  } else if (constraint.allowed_reference_roles?.length) {
    lines.push(constraint.allowed_reference_roles.map(role => `\`${role}\``).join(t.sep))
  }
  if (constraint.required_any_reference_roles?.length) {
    lines.push(t.atLeastOne(constraint.required_any_reference_roles.map(role => `\`${role}\``).join(t.sep)))
  }
  for (const [role, seconds] of Object.entries(constraint.max_duration_by_reference_role ?? {})) lines.push(t.maxDuration(role, seconds))
  if (constraint.first_last_frame_resolution || constraint.first_last_frame_silent_only) {
    lines.push(t.framePair(constraint.first_last_frame_resolution, constraint.first_last_frame_silent_only))
  }
  return lines.join('<br />') || t.none
}

/** Subject grouping rules from input_constraints.<mode>.subject_references. */
function subjectLines(mode, limits, t) {
  const s = t.subjects
  const count = (a, b) => a === b ? `${b}` : t.range(a, b)
  const items = [s.photos(limits.max_subjects, count(limits.min_images_per_subject, limits.max_images_per_subject))]
  if (limits.max_videos_per_subject) items.push(s.videos(limits.max_video_subjects, limits.max_videos_per_subject))
  if (limits.max_audios_per_subject) items.push(s.voices(limits.max_audios_per_subject, limits.max_audio_only_subjects))
  items.push(limits.mixed ? s.mixed : s.exclusive)
  const values = list => list.map(code).join(t.sep)
  const overrides = []
  if (limits.resolutions?.length) overrides.push(`${s.resolution}${t.colon}${values(limits.resolutions)}`)
  if (limits.aspect_ratios?.length) overrides.push(`${s.aspectRatio}${t.colon}${values(limits.aspect_ratios)}${limits.default_aspect_ratio ? s.defaultValue(code(limits.default_aspect_ratio)) : ''}`)
  if (limits.allowed_durations?.length) overrides.push(`${s.duration}${t.colon}${values(limits.allowed_durations.map(d => s.seconds(d)))}`)
  else if (limits.max_duration_seconds) overrides.push(`${s.duration}${t.colon}${s.seconds(t.range(limits.min_duration_seconds, limits.max_duration_seconds))}`)
  if (limits.allowed_audios?.length) overrides.push(`${s.audio}${t.colon}${values(limits.allowed_audios)}`)
  const lines = ['', `### ${s.title(mode)}`, '', s.intro, '', ...items.map(item => `- ${item}`)]
  if (overrides.length) lines.push('', s.overrides, '', ...overrides.map(item => `- ${item}`))
  return lines
}

function valuesCell(param, t) {
  const numeric = param.values?.length ? param.values.map(code).join(t.sep)
    : param.minimum !== undefined && param.maximum !== undefined ? t.range(code(param.minimum), code(param.maximum))
    : param.type
  return [numeric, ...(param.string_values ?? []).map(code)].join(t.sep)
}

function exampleRequest(model, view, mode) {
  const parameters = {}
  for (const slot of view.params.values()) {
    for (const { param, modes } of slot.values()) {
      if (modes.includes(mode) && param.default !== undefined) parameters[param.name] = param.default
    }
  }
  const promptless = mode === "layer_decomposition" || PROMPTLESS_MODES[view.operation]?.includes(mode)
  const prompt = AVATAR_PROMPTS[model.id] ?? EXAMPLE_PROMPT[view.operation]
  const input = promptless ? { type: mode } : { type: mode, prompt }
  if (AUTO_LYRICS_MODELS.has(model.id)) parameters.lyrics_optimizer = true
  else if (EXAMPLE_LYRICS[view.operation]) input.lyrics = EXAMPLE_LYRICS[view.operation]
  const constraint = view.constraints[mode]
  if (constraint.max_references) {
    const roles = constraint.allowed_reference_roles ?? []
    const counted = Object.entries(constraint.reference_counts_by_role ?? {}).filter(([, count]) => count.minimum > 0).map(([role]) => role)
    const required = [...new Set([...(constraint.required_reference_roles ?? []), ...counted])]
    const picked = required.length ? required : [(EXAMPLE_ROLE[mode] ?? []).find(role => roles.includes(role)) ?? roles[0]]
    // Fill up to min_references with the remaining example roles (multi-view needs a second view).
    for (const role of [...(EXAMPLE_ROLE[mode] ?? []), ...roles]) {
      if (picked.length >= (constraint.min_references ?? 0)) break
      if (roles.includes(role) && !picked.includes(role)) picked.push(role)
    }
    // Some modes require several files of the same role (e.g. two Grok reference images).
    while (picked.length < constraint.min_references) {
      const next = roles.find(role => picked.filter(r => r === role).length <
        (constraint.reference_counts_by_role?.[role]?.maximum ?? constraint.max_references))
      if (!next) throw new Error(`Cannot satisfy reference minimum for ${model.id} (${mode})`)
      picked.push(next)
    }
    input.references = picked.map((role, index) => ({
      role,
      file_id: picked.length > 1 ? `file_..._${index + 1}` : 'file_...',
    }))
    // Describe the requested operation on the source video.
    if (picked.includes('reference_video')) {
      const instruction = REFERENCE_VIDEO_PROMPTS[model.id]
      if (instruction) input.prompt = instruction
      else if (constraint.prompt_optional) delete input.prompt
      else if (picked.includes('reference_image')) input.prompt = MOTION_PROMPT
    }
    const subjects = constraint.subject_references
    if (subjects && !subjects.mixed && roles.length === 1 && roles[0] === 'reference_image') {
      input.references = Array.from({ length: subjects.min_images_per_subject }, (_, index) =>
        ({ role: 'reference_image', file_id: `file_..._${index + 1}`, subject: 'subject' }))
      input.prompt = '@subject walks into the scene.'
    }
  }
  return { model: model.id, input, parameters }
}

/** Ends a contract description with sentence punctuation so it reads after the lead-in. */
const sentence = (text, lang) => /[.。!！?？]$/.test(text) ? text : `${text}${lang === 'zh' ? '。' : '.'}`

const OPERATION_KEYWORDS = {
  en: {
    generate_image: ['image generation', 'text to image'],
    generate_video: ['video generation', 'text to video'],
    generate_music: ['music generation', 'ai music', 'song'],
    generate_sound_effect: ['sound effects', 'sfx'],
    generate_speech: ['text to speech', 'tts', 'speech', 'voiceover'],
    generate_3d: ['3d generation', '3d model', 'glb'],
  },
  zh: {
    generate_image: ['图片生成', '生图', '文生图'],
    generate_video: ['视频生成', '文生视频'],
    generate_music: ['音乐生成', '音频生成', '歌曲'],
    generate_sound_effect: ['音效', '声音效果'],
    generate_speech: ['文字转语音', '语音合成', '配音', 'tts'],
    generate_3d: ['3D 生成', '3D 模型', '建模', 'glb'],
  },
}

const CREATOR_KEYWORDS = {
  en: {
    alibaba: ['tongyi', 'wanx'],
    bytedance: ['doubao', 'dreamina'],
    klingai: ['kuaishou'],
    midjourney: ['mj'],
    spacexai: ['xai', 'grok'],
    tencent: ['hunyuan'],
    topaz: ['upscale', 'upscaler', 'super resolution'],
  },
  zh: {
    alibaba: ['阿里', '阿里云'],
    bytedance: ['字节', '字节跳动'],
    google: ['谷歌'],
    heygen: ['数字人', '口播'],
    klingai: ['可灵', '快手'],
    meituan: ['美团', '龙猫'],
    microsoft: ['微软'],
    midjourney: ['mj'],
    spacexai: ['xai', 'grok'],
    tencent: ['腾讯', '混元'],
    topaz: ['超分', '放大', '高清修复'],
  },
}

function modelSearchKeywords(model, lang) {
  const [creator] = model.id.split('/')
  const lowerId = model.id.toLowerCase()
  const keywords = new Set([model.id, ...(model.aliases ?? [])])
  if (CREATORS[creator]) keywords.add(CREATORS[creator])
  for (const kw of CREATOR_KEYWORDS[lang][creator] ?? []) keywords.add(kw)

  if (lang === 'zh') {
    if (lowerId.startsWith('bytedance/seedance') || lowerId.startsWith('bytedance/seedream')) {
      keywords.add('即梦')
      keywords.add('豆包')
    }
    if (lowerId.startsWith('alibaba/wan') || lowerId.startsWith('alibaba/happywan')) {
      keywords.add('万相')
      keywords.add('通义万相')
    }
    if (lowerId.startsWith('alibaba/qwen')) {
      keywords.add('通义')
      keywords.add('通义千问')
    }
    if (lowerId.startsWith('minimax/hailuo') || lowerId.startsWith('minimax/minimax-h3') || lowerId.startsWith('minimax/h3')) {
      keywords.add('海螺')
    }
    if (lowerId.startsWith('google/nano-banana')) keywords.add('香蕉')
    if (lowerId.includes('upscaler')) {
      keywords.add('超分')
      keywords.add('放大')
      keywords.add('高清修复')
    }
    if (lowerId.includes('avatar') || lowerId.includes('omnihuman')) {
      keywords.add('数字人')
      keywords.add('对口型')
    }
  } else {
    if (lowerId.startsWith('bytedance/seedance') || lowerId.startsWith('bytedance/seedream')) {
      keywords.add('jimeng')
    }
    if (lowerId.startsWith('minimax/hailuo') || lowerId.startsWith('minimax/minimax-h3') || lowerId.startsWith('minimax/h3')) {
      keywords.add('hailuo')
    }
    if (lowerId.includes('upscaler')) {
      keywords.add('upscale')
      keywords.add('super resolution')
    }
    if (lowerId.includes('avatar') || lowerId.includes('omnihuman')) {
      keywords.add('avatar')
      keywords.add('lip sync')
    }
  }

  for (const op of model.operations) {
    for (const kw of OPERATION_KEYWORDS[lang][op.operation] ?? []) keywords.add(kw)
    if (op.operation === 'generate_image' && (op.input_modes.includes('image') || op.input_modes.includes('reference'))) {
      keywords.add(lang === 'zh' ? '图生图' : 'image to image')
    }
    if (op.operation === 'generate_video' && (op.input_modes.includes('image') || op.input_modes.includes('reference'))) {
      keywords.add(lang === 'zh' ? '图生视频' : 'image to video')
    }
  }
  return [...keywords]
}

export function renderPage(model, lang, notesFile) {
  const retired = model.lifecycle?.retired_at && Date.parse(model.lifecycle.retired_at) <= Date.now()
  const t = TEXT[lang]
  const locale = LOCALES[lang]
  const text = model.locales[locale.contract] ?? model.locales.en
  const title = modelPageTitle(model, lang)
  const genjutsu = GENJUTSU_PAGES[model.id]
  const requestModel = model.id
  const views = operationViews(model)
  const aliases = model.aliases ?? []
  const sidebarLines = [
    ...(genjutsu ? [`  label: ${JSON.stringify(GENJUTSU_OPERATIONS[genjutsu.slug][lang])}`] : []),
    ...(retired ? ['  hidden: true'] : []),
  ]
  const searchKeywords = modelSearchKeywords(model, lang)
  const searchLines = [
    'search:',
    `  keywords: [${searchKeywords.map(item => JSON.stringify(item)).join(', ')}]`,
    ...(retired ? ['  boost: 0.35'] : []),
  ]
  const lines = [
    '---',
    `title: ${JSON.stringify(title)}`,
    `description: ${JSON.stringify(text.description)}`,
    ...(sidebarLines.length ? ['sidebar:', ...sidebarLines] : []),
    ...searchLines,
    'seo:',
    `  title: ${JSON.stringify(t.seoTitle(title))}`,
    `  description: ${JSON.stringify(t.seoDescription(title, requestModel, sentence(text.description, lang)))}`,
    '---',
    '',
    `{/* ${t.generated} ${notesFile ? notesFile.replace(/^\//, 'docs/') : `docs${locale.notesRoot}/`} */}`,
    '',
  ]
  const endpoints = views.map(view => t.operations[view.operation]).join(t.sep)
  const priceUrl = marketUrl(model, lang)
  const playgroundUrl = !retired && views.some(view => PLAYGROUND_OPERATIONS.has(view.operation))
    ? `${lang === 'zh' ? 'https://yir.ai/zh/console/playground' : 'https://yir.ai/console/playground'}?model=${encodeURIComponent(model.id)}`
    : null
  if (genjutsu) {
    lines.push(
      `| ${lang === 'zh' ? '调用时的 `model`' : 'Request `model`'} | ${t.endpoint} |`,
      '| --- | --- |',
      `| ${code(requestModel)} | ${endpoints} |`,
      '',
    )
  } else {
    lines.push(
      `| ${t.modelId} | ${aliases.length > 1 ? t.aliases : t.alias} | ${t.endpoint} |`,
      '| --- | --- | --- |',
      `| ${code(model.id)} | ${aliases.map(code).join(t.sep) || t.none} | ${endpoints} |`,
      '',
    )
  }
  if (!retired) {
    lines.push(t.quickActions(priceUrl, playgroundUrl), '')
  }
  if (model.lifecycle) {
    const at = model.lifecycle.retired_at
    lines.push(lang === 'zh'
      ? `> ${retired ? '已下架' : '弃用预告'}${at ? `，停止新任务时间为 ${at}` : ''}。旧任务和幂等重放保留；不要为结果不明的原请求换幂等键。选择替代模型后核对参数并重新报价，确认是新任务后才使用新键。`
      : `> ${retired ? 'Retired' : 'Deprecation notice'}${at ? `; new jobs stop at ${at}` : ''}. Existing jobs and idempotent replay remain available. Keep the original key for an uncertain submission. Choose a replacement explicitly, review its parameters and get a fresh quote before submitting new work with a new key.`, '')
  }
  if (model.specification_lifecycles?.length) {
    lines.push(
      lang === 'zh' ? '## 规格生命周期' : '## Specification lifecycle',
      '',
      lang === 'zh' ? '| 操作 | 输入模式 | 规格 | 状态 | 截止时间 | 说明 |' : '| Operation | Mode | Spec | Status | Cutoff | Reason |',
      '| --- | --- | --- | --- | --- | --- |',
    )
    for (const item of model.specification_lifecycles) {
      const spec = item.spec ? Object.entries(item.spec).map(([k, v]) => `${k}=${v}`).join(', ') : t.none
      const status = item.lifecycle?.retired_at ? (lang === 'zh' ? '已下架' : 'Retired') : (lang === 'zh' ? '弃用预告' : 'Deprecated')
      const cutoff = item.lifecycle?.retired_at ?? item.lifecycle?.deprecated_at ?? t.none
      const reason = item.lifecycle?.reason ?? t.none
      lines.push(`| ${item.operation ? code(item.operation) : t.none} | ${item.input_mode ? code(item.input_mode) : t.none} | ${cell(spec)} | ${status} | ${cutoff === t.none ? t.none : code(cutoff)} | ${cell(reason)} |`)
    }
    lines.push('')
  }
  for (const view of views) {
    lines.push(`## ${t.inputModes}`, '', `| ${t.mode} | ${t.references} | ${t.roles} |`, '| --- | --- | --- |')
    for (const mode of view.modes) {
      const constraint = view.constraints[mode]
      const count = constraint.max_references ? (constraint.min_references === constraint.max_references ? `${constraint.max_references}` : t.range(constraint.min_references, constraint.max_references)) : t.none
      lines.push(`| \`${mode}\` ${t.modeNames[mode] ?? ''} | ${count} | ${roleCell(constraint, t)} |`)
    }
    const promptOptionalModes = view.modes.filter(mode => view.constraints[mode].prompt_optional === true && !PROMPTLESS_MODES[view.operation]?.includes(mode))
    if (promptOptionalModes.length) lines.push('', `${t.optionalPrompt} ${promptOptionalModes.map(code).join(t.sep)}`)
    const promptMinimums = new Map()
    const promptLimits = new Map()
    for (const mode of view.modes) {
      const minimum = view.constraints[mode].min_prompt_characters
      if (minimum) promptMinimums.set(minimum, [...(promptMinimums.get(minimum) ?? []), mode])
      const limit = view.constraints[mode].max_prompt_characters
      if (limit) promptLimits.set(limit, [...(promptLimits.get(limit) ?? []), mode])
    }
    for (const [limit, modes] of promptMinimums) {
      lines.push("", t.promptMinimum(limit, modes.length < view.modes.length ? modes.map(code).join(t.sep) : ""))
    }
    for (const [limit, modes] of promptLimits) {
      lines.push('', t.promptLimit(limit, modes.length < view.modes.length ? modes.map(code).join(t.sep) : ''))
    }
    for (const mode of view.modes) {
      if (view.constraints[mode].subject_references) lines.push(...subjectLines(mode, view.constraints[mode].subject_references, t))
    }
    lines.push('', `## ${t.parameters}`, '', `| ${t.param} | ${t.desc} | ${t.values} | ${t.def} | ${t.req} |`, '| --- | --- | --- | --- | --- |')
    for (const [name, slot] of view.params) {
      for (const { param, modes } of slot.values()) {
        const label = param.locales[locale.contract] ?? param.locales.en
        const scoped = modes.length < view.modes.length ? ` ${t.onlyIn(modes.map(code).join(t.sep))}` : ''
        lines.push(`| \`${name}\` | ${cell(`${label.label}${t.colon}${flags(label.description)}${scoped}`)} | ${cell(valuesCell(param, t))} | ${param.default === undefined ? t.notSet : code(param.default)} | ${param.required ? t.yes : t.no} |`)
      }
    }
    if (retired) {
      lines.push('')
      continue
    }
    lines.push('', `## ${t.examples}`, '')
    for (const mode of view.modes) {
      lines.push(t.example(mode), '', '```json', JSON.stringify(exampleRequest(model, view, mode), null, 2), '```', '')
    }
  }
  lines.push(t.contract(model.id, priceUrl), '')
  if (notesFile) lines.push(`<include>${notesFile}</include>`, '')
  if (genjutsu) {
    const compatible = aliases.map(code).join(t.sep)
    lines.push(lang === 'zh' ? '## 兼容调用名' : '## Compatible request names', '',
      lang === 'zh' ? `提交和报价也接受 ${compatible}。` : `Submit and quote requests also accept ${compatible}.`, '')
  }
  return lines.join('\n')
}

// Monochrome creator mark (lobehub/icons, MIT, including LongCat, PrunaAI, TencentCloud, TopazLabs, Meshy and Tripo; Ideogram and Higgsfield official symbols; HeyGen and Hyper3D traced from official marks; ElevenLabs and Suno from simple-icons, CC0; Prodia, Midjourney, Hitem3D and NanoAPI drawn to match), inlined so
// it follows the sidebar text color in both themes. Same marks as yir-web.
function creatorIcon(creator) {
  const paths = creatorMarks[creator]
  if (!paths) throw new Error(`Add a sidebar mark for creator ${creator}`)
  return `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="currentColor" fill-rule="evenodd" xmlns="http://www.w3.org/2000/svg">${paths.map((d) => `<path d="${d}"/>`).join('')}</svg>`
}

function renderMeta(title, pages, icon) {
  const iconLine = icon ? `  icon: ${JSON.stringify(icon)},\n` : ''
  return `import { defineMeta } from "blume";\n\n// Generated by scripts/generate-model-pages.mjs.\nexport default defineMeta({\n  title: ${JSON.stringify(title)},\n${iconLine}  display: "group",\n  collapsed: true,\n  pages: ${JSON.stringify(pages)},\n});\n`
}

function renderCatalog(models, lang) {
  const t = TEXT[lang]
  const locale = LOCALES[lang]
  const lines = [`{/* ${t.generated.split(/[;；]/)[0]} */}`, '', `| ${t.model} | ID | ${t.type} |`, '| --- | --- | --- |']
  for (const model of models) {
    if (model.lifecycle?.retired_at && Date.parse(model.lifecycle.retired_at) <= Date.now()) continue
    const label = modelPageTitle(model, lang)
    const types = [...new Set(model.operations.map(op => t.types[op.operation]))].join(t.sep)
    lines.push(`| [${label}](${locale.docs}/models/${modelPageRoute(model.id)}) | ${code(model.id)} | ${types} |`)
  }
  return lines.join('\n') + '\n'
}

/** Every generated file as { relativePath: content }, plus the notes files the pages expect. */
export async function buildPages() {
  const { models } = JSON.parse(await readFile(contractsPath, 'utf8'))
  const sorted = [...models].sort((a, b) => a.id.localeCompare(b.id))
  const files = {}
  const notesUsed = new Set()
  for (const [lang, locale] of Object.entries(LOCALES)) {
    const groups = new Map()
    for (const model of sorted) {
      const route = modelPageRoute(model.id)
      const [creator, slug, operation] = route.split('/')
      if (!CREATORS[creator]) throw new Error(`Add a sidebar title for creator ${creator}`)
      if (!model.lifecycle?.retired_at || Date.parse(model.lifecycle.retired_at) > Date.now()) {
        if (!groups.has(creator)) groups.set(creator, new Set())
        groups.get(creator).add(slug)
        if (operation) {
          const version = `${creator}/${slug}`
          if (!groups.has(version)) groups.set(version, new Set())
          groups.get(version).add(operation)
        }
      }
      const notes = pagePath(model.id)
      const notesRel = SHARED_NOTES[model.id] ?? `${notes.creator}/${notes.slug}`
      const notesPath = `${locale.dir}/_notes/${notesRel}.mdx`
      const exists = await readFile(path.join(root, notesPath), 'utf8').then(() => true, () => false)
      if (exists) notesUsed.add(notesPath)
      files[`${locale.dir}/${route}.mdx`] = renderPage(model, lang, exists ? `${locale.notesRoot}/${notesRel}.mdx` : null)
    }
    for (const [group, pages] of groups) {
      const [creator, version] = group.split('/')
      files[`${locale.dir}/${group}/meta.ts`] = version
        ? renderMeta(GENJUTSU_VERSIONS[version], Object.keys(GENJUTSU_OPERATIONS).filter(operation => pages.has(operation)))
        : renderMeta(CREATORS[creator], [...pages], creatorIcon(creator))
    }
    files[`${locale.dir}/_catalog.mdx`] = renderCatalog(sorted, lang)
  }
  return { files, notesUsed }
}

/** Generated files currently on disk: creator folders and the catalog snippet. */
export async function existingGeneratedFiles() {
  const out = []
  for (const locale of Object.values(LOCALES)) {
    for (const creator of Object.keys(CREATORS)) {
      const dir = `${locale.dir}/${creator}`
      const entries = await readdir(path.join(root, dir), { recursive: true, withFileTypes: true }).catch(error => {
        if (error.code === 'ENOENT') return []
        throw error
      })
      for (const entry of entries) {
        if (!entry.isFile()) continue
        out.push(path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
      }
    }
    out.push(`${locale.dir}/_catalog.mdx`)
  }
  return out
}

/** Notes files that no generated page includes. */
export async function orphanNotes(notesUsed) {
  const orphans = []
  for (const locale of Object.values(LOCALES)) {
    const base = path.join(root, locale.dir, '_notes')
    for (const creator of await readdir(base).catch(() => [])) {
      for (const name of await readdir(path.join(base, creator)).catch(() => [])) {
        const rel = `${locale.dir}/_notes/${creator}/${name}`
        if (!notesUsed.has(rel)) orphans.push(rel)
      }
    }
  }
  return orphans
}

async function main(check) {
  const { files, notesUsed } = await buildPages()
  const orphans = await orphanNotes(notesUsed)
  if (orphans.length) throw new Error(`Notes without a model page:\n${orphans.join('\n')}`)
  const stale = []
  for (const [rel, content] of Object.entries(files)) {
    const current = await readFile(path.join(root, rel), 'utf8').catch(() => null)
    if (current?.replace(/\r\n/g, '\n') !== content) stale.push(rel)
  }
  const extra = (await existingGeneratedFiles()).filter(rel => !(rel in files))
  if (check) {
    if (stale.length || extra.length) throw new Error(`Model pages are stale; run pnpm generate:models\n${[...stale, ...extra].join('\n')}`)
    console.log('Model pages are up to date')
    return
  }
  for (const rel of extra) await rm(path.join(root, rel), { force: true })
  for (const rel of stale) {
    await mkdir(path.dirname(path.join(root, rel)), { recursive: true })
    await writeFile(path.join(root, rel), files[rel], 'utf8')
  }
  console.log(`Wrote ${stale.length} and removed ${extra.length} model page files`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv.includes('--check'))
}
