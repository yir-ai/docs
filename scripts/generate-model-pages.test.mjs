import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildPages, existingGeneratedFiles, marketSlug, marketUrl, orphanNotes, pagePath, renderPage } from './generate-model-pages.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const model = {
  id: 'acme/video-1.5',
  aliases: ['video-1.5'],
  locales: { en: { label: 'Video 1.5', description: 'Acme video.' }, 'zh-CN': { label: 'Video 1.5', description: 'Acme 视频。' } },
  operations: [{
    operation: 'generate_video',
    input_modes: ['text', 'image'],
    input_constraints: {
      text: { min_references: 0, max_references: 0, allowed_reference_roles: [] },
      image: { min_references: 1, max_references: 2, allowed_reference_roles: ['first_frame', 'last_frame'], reference_counts_by_role: { first_frame: { minimum: 1, maximum: 1 }, last_frame: { minimum: 0, maximum: 1 } } },
    },
    parameters: [
      { name: 'duration', type: 'integer', required: true, minimum: 4, maximum: 15, default: 5, locales: { en: { label: 'Duration', description: 'Seconds.' }, 'zh-CN': { label: '时长', description: '秒数。' } } },
      { name: 'resolution', type: 'string', required: false, values: ['720p', '1080p'], locales: { en: { label: 'Resolution', description: 'Output | size.' }, 'zh-CN': { label: '分辨率', description: '输出。' } } },
    ],
  }],
}

test('derives stable page paths from model IDs', () => {
  assert.deepEqual(pagePath('openai/gpt-image-2.5-flare'), { creator: 'openai', slug: 'gpt-image-2-5-flare' })
  assert.deepEqual(pagePath('bytedance/seedance-2.0'), { creator: 'bytedance', slug: 'seedance-2-0' })
})

test('maps active models to live Model Market URLs and gates Playground links by modality', () => {
  assert.equal(marketSlug({ id: 'alibaba/wan-3.0' }), 'wan-3')
  assert.equal(marketSlug({ id: 'bytedance/seedance-2.0-mini' }), 'seedance-2-mini')
  assert.equal(marketSlug({ id: 'openai/gpt-image-2.5-flare' }), 'gpt-image-2-5')
  assert.equal(marketSlug({ id: 'higgsfield/genjutsu-1.0-motion-transfer' }), 'genjutsu-1')
  assert.equal(marketSlug({ id: 'meta/muse-video' }), 'muse-video-2')
  assert.equal(marketSlug({ id: 'pruna/p-video-replace' }), null)
  assert.equal(marketSlug({ id: 'openai/gpt-image-1', lifecycle: { retired_at: '2020-01-01T00:00:00Z' } }), null)
  assert.equal(marketUrl({ id: 'pruna/p-video-replace' }, 'en'), 'https://yir.ai/models')
  assert.equal(marketUrl({ id: 'alibaba/wan-3.0' }, 'zh'), 'https://yir.ai/zh/models/wan-3')

  const enVideo = renderPage(model, 'en', null)
  assert.match(enVideo, /\[Model Market\]\(https:\/\/yir\.ai\/models\/video-1-5\)/)
  assert.match(enVideo, /\[Playground\]\(https:\/\/yir\.ai\/console\/playground\?model=acme%2Fvideo-1\.5\)/)
  assert.match(enVideo, /\[get an API Key\]\(https:\/\/yir\.ai\/console\/api-keys\)/)

  const zhVideo = renderPage(model, 'zh', null)
  assert.match(zhVideo, /\[模型市场\]\(https:\/\/yir\.ai\/zh\/models\/video-1-5\)/)
  assert.match(zhVideo, /\[调试台\]\(https:\/\/yir\.ai\/zh\/console\/playground\?model=acme%2Fvideo-1\.5\)/)
  assert.match(zhVideo, /\[获取 API Key\]\(https:\/\/yir\.ai\/zh\/console\/api-keys\)/)

  const audioModel = { ...model, id: 'suno/suno-v6', operations: [{ ...model.operations[0], operation: 'generate_music' }] }
  const enAudio = renderPage(audioModel, 'en', null)
  assert.match(enAudio, /\[Model Market\]\(https:\/\/yir\.ai\/models\/suno-v6\)/)
  assert.doesNotMatch(enAudio, /console\/playground/)
  assert.match(enAudio, /\[get an API Key\]\(https:\/\/yir\.ai\/console\/api-keys\)/)

  const retired = { ...model, lifecycle: { retired_at: '2020-01-01T00:00:00Z', reason: 'retired' } }
  const enRetired = renderPage(retired, 'en', null)
  assert.doesNotMatch(enRetired, /Compare live channel prices/)
  assert.doesNotMatch(enRetired, /console\/playground/)
  assert.match(enRetired, /\[Model Market\]\(https:\/\/yir\.ai\/models\)/)
})

test('retirement retains the contract and replaces runnable examples with migration guidance', () => {
  const retired = { ...model, lifecycle: { retired_at: '2020-01-01T00:00:00Z', reason: 'retired' } }
  const page = renderPage(retired, 'en', null)
  assert.match(page, /sidebar:\n  hidden: true/)
  assert.match(page, /search:\n  keywords: \[.*"acme\/video-1\.5".*\]\n  boost: 0\.35/)
  assert.match(page, /Retired/)
  assert.match(page, /original idempotency key|original key/)
  assert.match(page, /## Parameters/)
  assert.doesNotMatch(page, /## Examples/)
  assert.match(page, /\| No \|\n\nThe authoritative contract is/)
  assert.match(renderPage(retired, 'zh', null), /已下架/)
})

test('renders modes, per-role counts, ranges and a runnable example per mode', () => {
  const page = renderPage(model, 'en', '/models/_notes/acme/video-1-5.mdx')
  assert.match(page, /\| `image` Image input \| 1 to 2 \| `first_frame` 1<br \/>`last_frame` 0 to 1 \|/)
  assert.match(page, /\| `duration` \| Duration: Seconds\. \| `4` to `15` \| `5` \| Yes \|/)
  assert.match(page, /Output \\\| size\./)
  assert.match(page, /\| `resolution` .* \| Not set \| No \|/)
  assert.match(page, /"role": "first_frame"/)
  assert.doesNotMatch(page, /"role": "last_frame"/)
  assert.match(page, /<include>\/models\/_notes\/acme\/video-1-5\.mdx<\/include>/)
  assert.match(renderPage(model, 'zh', null), /\| `duration` \| 时长：秒数。 \|/)

  const layers = {
    ...model,
    operations: [{
      operation: 'generate_image',
      input_modes: ['layer_decomposition'],
      input_constraints: { layer_decomposition: { min_references: 1, max_references: 1, allowed_reference_roles: ['reference_image'] } },
      parameters: [],
    }],
  }
  assert.match(renderPage(layers, 'en', null), /\| `layer_decomposition` Layer decomposition \| 1 \| `reference_image` \|/)
  assert.match(renderPage(layers, 'zh', null), /\| `layer_decomposition` 图层拆分 \| 1 \| `reference_image` \|/)
})

test('shows resolution and audio limits only for a first and last frame together', () => {
  const paired = structuredClone(model)
  const image = paired.operations[0].input_constraints.image
  image.first_last_frame_resolution = '1080p'
  image.first_last_frame_silent_only = true
  assert.match(renderPage(paired, 'en', null), /Both frames together limit output to `1080p` without audio/)
  assert.match(renderPage(paired, 'zh', null), /同时使用首尾帧时仅支持 `1080p` 无声视频/)
  image.first_last_frame_silent_only = false
  assert.match(renderPage(paired, 'en', null), /Both frames together limit output to `1080p` \|/)
  delete image.first_last_frame_resolution
  image.first_last_frame_silent_only = true
  assert.match(renderPage(paired, 'zh', null), /同时使用首尾帧时仅支持无声视频/)
  assert.doesNotMatch(renderPage(model, 'en', null), /Both frames together/)
})

test('hides ignored parameters from the table and the example request', () => {
  const op = model.operations[0]
  const followsInput = { ...model, operations: [{ ...op, parameters: [{ ...op.parameters[0], ignored: true }, op.parameters[1]] }] }
  for (const lang of ['en', 'zh']) {
    const page = renderPage(followsInput, lang, null)
    assert.doesNotMatch(page, /duration/)
    assert.match(page, /\| `resolution` /)
  }
})

test('examples meet the minimum when several files share one role', () => {
  const input = { min_references: 2, max_references: 7, allowed_reference_roles: ['reference_image'] }
  const op = { ...model.operations[0], input_modes: ['reference'], input_constraints: { reference: input } }
  for (const lang of ['en', 'zh']) {
    const page = renderPage({ ...model, operations: [op] }, lang, null)
    const { references } = JSON.parse(page.split('```json')[1].split('```')[0]).input
    assert.deepEqual(references.map(ref => ref.role), ['reference_image', 'reference_image'])
    assert.equal(new Set(references.map(ref => ref.file_id)).size, 2)
  }
})

test('speech examples use either a preset voice or a recording', () => {
  const speech = {
    ...model,
    operations: [{
      operation: 'generate_speech',
      input_modes: ['text', 'reference'],
      input_constraints: {
        text: { min_references: 0, max_references: 0 },
        reference: { min_references: 1, max_references: 1, allowed_reference_roles: ['reference_audio'] },
      },
      parameters: [{
        name: 'voice', type: 'string', required: false, default: 'Jonah', values: ['Jonah'],
        locales: { en: { label: 'Voice' }, 'zh-CN': { label: '音色' } },
      }],
    }],
  }
  for (const lang of ['en', 'zh']) {
    const examples = renderPage(speech, lang, null).split('```json').slice(1).map(block => JSON.parse(block.split('```')[0]))
    assert.equal(examples[0].parameters.voice, 'Jonah')
    assert.equal(examples[1].input.references[0].role, 'reference_audio')
    assert.ok(!('voice' in examples[1].parameters))
  }
})

test('reference-video examples drop the scene prompt', () => {
  const op = model.operations[0]
  const reference = (constraint) => ({ ...model, operations: [{ ...op, input_modes: ['reference'], input_constraints: { reference: constraint } }] })
  const motion = { min_references: 2, max_references: 2, allowed_reference_roles: ['reference_image', 'reference_video'], required_reference_roles: ['reference_image', 'reference_video'] }
  const upscale = { prompt_optional: true, min_references: 1, max_references: 1, allowed_reference_roles: ['reference_video'], required_reference_roles: ['reference_video'] }
  const motionPage = renderPage(reference(motion), 'en', null)
  assert.doesNotMatch(motionPage, /paper boat/)
  assert.match(motionPage, /"prompt": "The character in the photo performs the movement from the reference video\."/)
  const upscalePage = renderPage(reference(upscale), 'en', null)
  assert.doesNotMatch(upscalePage, /"prompt"/)
  assert.match(upscalePage, /"role": "reference_video"/)
  for (const lang of ['en', 'zh']) {
    const upscaler = { ...reference(upscale), id: 'topaz/proteus' }
    const swap = { ...reference({ ...motion, prompt_optional: true }), id: 'higgsfield/genjutsu-1.0-object-swap' }
    assert.match(renderPage(upscaler, lang, null), /"prompt": "Upscale the source video\."/)
    const page = renderPage(swap, lang, null)
    assert.match(page, /"prompt": "Replace .*@video_1.*@image_1\."/)
    const { references } = JSON.parse(page.split('```json')[1].split('```')[0]).input
    assert.notEqual(references[0].file_id, references[1].file_id)
  }
})

test('keeps generated model pages in sync with the model contract', async () => {
  const { files, notesUsed } = await buildPages()
  assert.deepEqual(await orphanNotes(notesUsed), [], 'notes must belong to a model page')
  for (const [rel, content] of Object.entries(files)) {
    const current = await readFile(path.join(root, rel), 'utf8').catch(() => null)
    assert.equal(current?.replace(/\r\n/g, '\n'), content, `${rel} is stale; run pnpm generate:models`)
  }
  assert.deepEqual((await existingGeneratedFiles()).filter(rel => !(rel in files)), [], 'remove pages of retired models')
})

test('renders numeric duration ranges with additional string values in both languages', () => {
  const extended = structuredClone(model)
  extended.operations[0].parameters[0].string_values = ['auto']
  for (const lang of ['en', 'zh']) {
    const page = renderPage(extended, lang, null)
    const row = page.split('\n').find(line => line.startsWith('| `duration` |'))
    assert.ok(row.includes('`4`'))
    assert.ok(row.includes('`15`'))
    assert.ok(row.includes('`auto`'))
    assert.ok(row.includes(' | `5` |'))
  }
})

test('renders subject grouping, voices and mixed rules from subject_references', () => {
  const subjects = structuredClone(model)
  subjects.operations[0].input_modes.push('reference')
  subjects.operations[0].input_constraints.reference = {
    min_references: 1, max_references: 15, allowed_reference_roles: ['reference_image', 'reference_audio'],
    reference_counts_by_role: { reference_audio: { minimum: 0, maximum: 0 }, reference_image: { minimum: 0, maximum: 10 } },
    subject_references: { min_images_per_subject: 2, max_images_per_subject: 4, max_subjects: 7, mixed: true, max_audios_per_subject: 1, max_audio_only_subjects: 3, max_videos_per_subject: 1, max_video_subjects: 3 },
  }
  const page = renderPage(subjects, 'en', null)
  assert.match(page, /`reference_audio` only in subjects<br \/>`reference_image` 0 to 10/)
  assert.match(page, /### Subject references \(`reference`\)/)
  assert.match(page, /- Photo subjects: up to 7, each with 2 to 4 `reference_image`/)
  assert.match(page, /- Video subjects: up to 3, each with 1 `reference_video`/)
  assert.match(page, /standalone voices/)
  assert.match(page, /combined with ungrouped references/)
  assert.doesNotMatch(page, /With subjects, these values apply/)

  subjects.operations[0].input_constraints.reference.subject_references = { min_images_per_subject: 2, max_images_per_subject: 4, max_subjects: 3, resolutions: ['720p', '4K'], min_duration_seconds: 3, max_duration_seconds: 15 }
  const zh = renderPage(subjects, 'zh', null)
  assert.match(zh, /所有参考素材都必须是带 subject 的 `reference_image`/)
  assert.match(zh, /- 分辨率：`720p`、`4K`/)
  assert.match(zh, /- 时长：3–15 秒/)
  assert.doesNotMatch(zh, /视频主体|音色/)
})
