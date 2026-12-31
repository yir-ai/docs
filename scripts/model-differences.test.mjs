import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// The Yir column of docs/models/official-api-differences.mdx (and its Chinese
// twin) restates facts from the model contract. Each claim below mirrors one
// statement on that page, so a contract change that makes the page wrong fails
// here: re-check the row in both languages, then update the claim.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pages = ['docs/models/official-api-differences.mdx', 'docs/zh/models/official-api-differences.mdx']
const c = JSON.parse(await readFile(path.join(root, 'openapi', 'model-contracts.json'), 'utf8'))
const retired = new Set()
const M = id => c.models.find(m => m.id === id) ?? (retired.add(id), { operations: [] })
const modes = id => [...new Set(M(id).operations.flatMap(o => o.input_modes))].sort()
const P = (id, name, mode = 'text') => M(id).operations.find(o => o.input_modes.includes(mode))?.parameters.find(p => p.name === name)
const C = (id, mode) => M(id).operations.find(o => o.input_modes.includes(mode))?.input_constraints[mode]
const vals = (id, name, mode) => P(id, name, mode)?.values
const def = (id, name, mode) => P(id, name, mode)?.default
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const sameSet = (a, b) => eq([...(a ?? [])].map(String).sort(), [...b].map(String).sort())

const results = []
const check = (claim, ok, actual) => results.push({ claim, ok: !!ok, actual })

// Gemini Omni
const go = 'google/gemini-omni-1.1-flash'
check('omni duration 4/6/8/10', sameSet(vals(go, 'duration'), [4, 6, 8, 10]), vals(go, 'duration'))
check('omni duration default 4', def(go, 'duration') === 4, def(go, 'duration'))
check('omni resolution 720p/1080p/4K', sameSet(vals(go, 'resolution'), ['720p', '1080p', '4K']), vals(go, 'resolution'))
check('omni image mode first_frame plus optional last_frame', sameSet(C(go, 'image')?.allowed_reference_roles, ['first_frame', 'last_frame']), C(go, 'image')?.allowed_reference_roles)
check('omni up to 7 reference_image', C(go, 'reference')?.max_references === 7 && sameSet(C(go, 'reference')?.allowed_reference_roles, ['reference_image']), C(go, 'reference'))
// Other Google
check('gemini-2.5-flash-image aspect default 1:1, no auto', def('google/gemini-2.5-flash-image', 'aspect_ratio') === '1:1' && !vals('google/gemini-2.5-flash-image', 'aspect_ratio').includes('auto'), vals('google/gemini-2.5-flash-image', 'aspect_ratio'))
const fl = 'google/gemini-3.1-flash-lite-image'
check('flash-lite 10 ratios, default 1:1, no auto', vals(fl, 'aspect_ratio').length === 10 && def(fl, 'aspect_ratio') === '1:1' && !vals(fl, 'aspect_ratio').includes('auto'), vals(fl, 'aspect_ratio'))
for (const id of ['google/gemini-2.5-flash-image', fl, 'alibaba/qwen-image-2.1', 'bytedance/seedream-5.5']) {
  check(id + ' auto only for edits', vals(id, 'aspect_ratio', 'image').includes('auto') && !vals(id, 'aspect_ratio', 'text').includes('auto') && def(id, 'aspect_ratio', 'image') === '1:1', vals(id, 'aspect_ratio', 'image'))
}
const nb2 = 'google/nano-banana-2'
check('nano-banana-2 has 0.5K', vals(nb2, 'resolution').includes('0.5K'), vals(nb2, 'resolution'))
check('nano-banana-2 aspect default auto, no 9:21', def(nb2, 'aspect_ratio') === 'auto' && !vals(nb2, 'aspect_ratio').includes('9:21'), vals(nb2, 'aspect_ratio'))
check('nano-banana-2 has image_search', !!P(nb2, 'image_search'), !!P(nb2, 'image_search'))
const nb21 = 'google/nano-banana-2.1'
check('nano-banana-2.1 aspect default auto, no search', def(nb21, 'aspect_ratio') === 'auto' && !P(nb21, 'web_search') && !P(nb21, 'image_search'), vals(nb21, 'aspect_ratio'))
const nb3 = 'google/nano-banana-3'
check('nano-banana-3 aspect default auto, no search', def(nb3, 'aspect_ratio') === 'auto' && !P(nb3, 'web_search') && !P(nb3, 'image_search'), vals(nb3, 'aspect_ratio'))
check('nano-banana-3 background auto/opaque/transparent, default auto', def(nb3, 'background') === 'auto' && sameSet(vals(nb3, 'background'), ['auto', 'opaque', 'transparent']), vals(nb3, 'background'))
check('nano-banana-3 edit takes 14 images, one mask and one video', sameSet(C(nb3, 'image')?.allowed_reference_roles, ['reference_image', 'mask', 'reference_video']) && C(nb3, 'image')?.reference_counts_by_role?.mask?.maximum === 1 && C(nb3, 'image')?.reference_counts_by_role?.reference_video?.maximum === 1 && C(nb3, 'image')?.reference_counts_by_role?.reference_image?.maximum === 14, C(nb3, 'image'))
const nbp = 'google/nano-banana-pro'
check('nano-banana-pro no web_search', !P(nbp, 'web_search'), !!P(nbp, 'web_search'))
check('nano-banana-pro 14 ratios + auto', sameSet(vals(nbp, 'aspect_ratio'), [
  'auto', '1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9', '4:1', '1:4', '8:1', '1:8',
]), vals(nbp, 'aspect_ratio'))
for (const v of ['google/veo-3.1-generate-001', 'google/veo-3.1-fast-generate-001']) {
  check(`${v} image mode first_frame plus optional last_frame`, sameSet(C(v, 'image')?.allowed_reference_roles, ['first_frame', 'last_frame']), C(v, 'image')?.allowed_reference_roles)
}
check('veo-3.1 no reference mode', !modes('google/veo-3.1-generate-001').includes('reference'), modes('google/veo-3.1-generate-001'))
{
  const fast = C('google/veo-3.1-fast-generate-001', 'reference')
  check('veo-3.1-fast reference mode takes 1-3 reference images', fast?.min_references === 1 && fast?.max_references === 3 && sameSet(fast?.allowed_reference_roles, ['reference_image']), fast)
}
// Seedance defaults
for (const s of ['seedance-2.0', 'seedance-2.0-fast', 'seedance-2.0-mini']) {
  const id = 'bytedance/' + s
  check(`${s} resolution default 480p`, def(id, 'resolution') === '480p', def(id, 'resolution'))
  const d = ['seedance-2.0-fast', 'seedance-2.0-mini'].includes(s) ? 5 : 4
  check(`${s} duration default ${d}`, def(id, 'duration') === d, def(id, 'duration'))
  check(`${s} aspect default 16:9`, def(id, 'aspect_ratio') === '16:9', def(id, 'aspect_ratio'))
  check(`${s} generate_audio default false`, def(id, 'generate_audio') === false, def(id, 'generate_audio'))
}
const s25 = 'bytedance/seedance-2.5'
check('seedance-2.5 resolution default 720p', def(s25, 'resolution') === '720p', def(s25, 'resolution'))
check('seedance-2.5 duration default 4', def(s25, 'duration') === 4, def(s25, 'duration'))
check('seedance-2.5 reference duration accepts auto', sameSet(P(s25, 'duration', 'reference')?.string_values, ['auto']), P(s25, 'duration', 'reference')?.string_values)
for (const mode of ['text', 'image']) check('seedance-2.5 ' + mode + ' duration stays numeric', !P(s25, 'duration', mode)?.string_values?.length, P(s25, 'duration', mode)?.string_values)
check('seedance-2.5 generate_audio default false', def(s25, 'generate_audio') === false, def(s25, 'generate_audio'))
check('seedance-2.5 first frame: only auto, default auto', sameSet(vals(s25, 'aspect_ratio', 'image'), ['auto']) && def(s25, 'aspect_ratio', 'image') === 'auto', [vals(s25, 'aspect_ratio', 'image'), def(s25, 'aspect_ratio', 'image')])
check('seedance-2.5 text resolution includes 4K', sameSet(vals(s25, 'resolution'), ['480p', '720p', '1080p', '4K']), vals(s25, 'resolution'))
for (const mode of ['text', 'image', 'reference']) check('seedance-2.5 ' + mode + ' resolution 480p/720p/1080p/4K', sameSet(vals(s25, 'resolution', mode), ['480p', '720p', '1080p', '4K']), vals(s25, 'resolution', mode))
check('seedance-2.5 audio-only references allowed, up to 10 audio', !C(s25, 'reference')?.required_any_reference_roles && C(s25, 'reference')?.reference_counts_by_role?.reference_audio?.maximum === 10, C(s25, 'reference'))
const withLastFrame = c.models.filter(m => m.operations.some(o => o.parameters.some(p => p.name === 'return_last_frame'))).map(m => m.id)
check('return_last_frame on Seedance 2.0, 2.5 Flash, 2.6 and 2.6 Flash', eq(withLastFrame, ['bytedance/seedance-2.0', 'bytedance/seedance-2.5-flash', 'bytedance/seedance-2.6', 'bytedance/seedance-2.6-flash']), withLastFrame)
check('seedance-2.0 resolution up to 4K', sameSet(vals('bytedance/seedance-2.0', 'resolution'), ['480p', '720p', '1080p', '4K']), vals('bytedance/seedance-2.0', 'resolution'))
for (const s of ['seedance-2.0-fast', 'seedance-2.0-mini']) {
  const id = 'bytedance/' + s
  check(`${s} duration 4-15`, P(id, 'duration')?.minimum === 4 && P(id, 'duration')?.maximum === 15 && !P(id, 'duration')?.values, P(id, 'duration'))
  const roles = C(id, 'reference')?.reference_counts_by_role
  check(`${s} references 9 images, 3 videos, 3 audio`, roles?.reference_image?.maximum === 9 && roles?.reference_video?.maximum === 3 && roles?.reference_audio?.maximum === 3, roles)
  for (const mode of ['text', 'image', 'reference']) {
    const ratios = vals(id, 'aspect_ratio', mode)
    check(`${s} ${mode} accepts auto, defaults to 16:9`, ratios.includes('auto') && !ratios.includes('adaptive') && def(id, 'aspect_ratio', mode) === '16:9', ratios)
  }
}
check('seedream-4.5 up to 10 refs', C('bytedance/seedream-4.5', 'image')?.max_references === 10, C('bytedance/seedream-4.5', 'image')?.max_references)
for (const mode of ['text', 'image']) {
  const ratios = vals('bytedance/seedream-4.5', 'aspect_ratio', mode)
  check('seedream-4.5 9:21 and edit-only auto ' + mode, ratios.includes('9:21') && ratios.includes('auto') === (mode === 'image'), ratios)
}
check('seedream-5.0-pro resolution 1K/2K default 1K', sameSet(vals('bytedance/seedream-5.0-pro', 'resolution'), ['1K', '2K']) && def('bytedance/seedream-5.0-pro', 'resolution') === '1K', [vals('bytedance/seedream-5.0-pro', 'resolution'), def('bytedance/seedream-5.0-pro', 'resolution')])
// Alibaba
for (const a of ['wan-2.6', 'wan-2.7', 'wan-3.0', 'happyhorse-1.1']) check(`${a} resolution default 720p`, def('alibaba/' + a, 'resolution') === '720p', def('alibaba/' + a, 'resolution'))
for (const q of ['qwen-image-2.1', 'qwen-image-3.0-pro', 'qwen-image-3.5']) check(`${q} default 1K 1:1`, def('alibaba/' + q, 'resolution') === '1K' && def('alibaba/' + q, 'aspect_ratio') === '1:1', [def('alibaba/' + q, 'resolution'), def('alibaba/' + q, 'aspect_ratio')])
const qwen35 = 'alibaba/qwen-image-3.5'
check('qwen-image-3.5 1K/2K, 8 ratios (+auto on edits), 16 exact sizes, transparent bg and seed', sameSet(modes(qwen35), ['image', 'text']) && sameSet(vals(qwen35, 'resolution'), ['1K', '2K']) && vals(qwen35, 'aspect_ratio', 'text')?.length === 8 && vals(qwen35, 'aspect_ratio', 'image')?.includes('auto') && def(qwen35, 'aspect_ratio', 'image') === '1:1' && vals(qwen35, 'size')?.length === 16 && sameSet(vals(qwen35, 'background'), ['auto', 'transparent']) && P(qwen35, 'seed')?.minimum === 0 && P(qwen35, 'seed')?.maximum === 2147483647 && C(qwen35, 'image')?.min_references === 1 && C(qwen35, 'image')?.max_references === 10, C(qwen35, 'image'))
const hh = 'alibaba/happyhorse-1.1'
check('happyhorse duration 3..15 default 5', P(hh, 'duration')?.minimum === 3 && P(hh, 'duration')?.maximum === 15 && def(hh, 'duration') === 5, P(hh, 'duration'))
check('happyhorse reference: 1-9 images, 5 ratios, default 1080p', C(hh, 'reference')?.max_references === 9 && sameSet(vals(hh, 'aspect_ratio', 'reference'), ['16:9', '9:16', '1:1', '4:3', '3:4']) && def(hh, 'resolution', 'reference') === '1080p', [C(hh, 'reference'), vals(hh, 'aspect_ratio', 'reference'), def(hh, 'resolution', 'reference')])
check('happyhorse res 720p/1080p, text 5 ratios', sameSet(vals(hh, 'resolution'), ['720p', '1080p']) && sameSet(vals(hh, 'aspect_ratio'), ['16:9', '9:16', '1:1', '4:3', '3:4']), [vals(hh, 'resolution'), vals(hh, 'aspect_ratio')])
for (const id of ['openai/gpt-image-2.5-flare', 'openai/gpt-image-2.5-sunburst', 'openai/gpt-image-2.6-flare', 'openai/gpt-image-2.6-sunburst', 'alibaba/qwen-image-2.1', 'bytedance/seedream-5.5']) {
  for (const mode of ['text', 'image']) {
    check(`${id} ${mode} background auto/opaque/transparent`, def(id, 'background', mode) === 'auto' && sameSet(vals(id, 'background', mode), ['auto', 'opaque', 'transparent']), vals(id, 'background', mode))
  }
}
check('gpt-image-2 no background', !P('openai/gpt-image-2', 'background'), !!P('openai/gpt-image-2', 'background'))
check('qwen-image-2.1 1K/2K with 7 ratios', sameSet(vals('alibaba/qwen-image-2.1', 'resolution'), ['1K', '2K']) && vals('alibaba/qwen-image-2.1', 'aspect_ratio').length === 7, [vals('alibaba/qwen-image-2.1', 'resolution'), vals('alibaba/qwen-image-2.1', 'aspect_ratio')?.length])
const qwen30 = 'alibaba/qwen-image-3.0-pro'
check('qwen-image-3.0-pro editing preserves five preset ratios and adds automatic fitting', sameSet(modes(qwen30), ['image', 'text']) && C(qwen30, 'image')?.min_references === 1 && C(qwen30, 'image')?.max_references === 3 && sameSet(vals(qwen30, 'aspect_ratio', 'image'), ['1:1', '4:3', '3:4', '16:9', '9:16', 'auto']) && sameSet(vals(qwen30, 'resolution', 'image'), ['1K', '2K']), C(qwen30, 'image'))
for (const mode of ['text', 'image']) {
  const range = P(qwen30, 'size', mode)?.pixel_size
  check(`Qwen Image 3.0 Pro ${mode} exact sizes`, range?.min_side === 512 && range?.max_side === 2048 && range?.max_1k_pixels === 2250000, range)
}
const w26 = 'alibaba/wan-2.6'
check('wan-2.6 duration 5..15 (text)', Math.min(...(vals(w26, 'duration') ?? [P(w26, 'duration').minimum])) === 5 && Math.max(...(vals(w26, 'duration') ?? [P(w26, 'duration').maximum])) === 15, [vals(w26, 'duration'), P(w26, 'duration').minimum, P(w26, 'duration').maximum])
check('wan-2.6 references: 5 or 10', sameSet(vals(w26, 'duration', 'reference'), [5, 10]), vals(w26, 'duration', 'reference'))
check('wan-2.6 res 720p/1080p; text 16:9/9:16/1:1', sameSet(vals(w26, 'resolution'), ['720p', '1080p']) && sameSet(vals(w26, 'aspect_ratio'), ['16:9', '9:16', '1:1']), [vals(w26, 'resolution'), vals(w26, 'aspect_ratio')])
check('wan-2.7 image, text and reference', eq(modes('alibaba/wan-2.7'), ['image', 'reference', 'text']), modes('alibaba/wan-2.7'))
for (const w of ['alibaba/wan-2.7-image', 'alibaba/wan-2.7-image-pro']) check(`${w} editing: 1–9 references, automatic or 7 fixed ratios and 2K default`, sameSet(modes(w), ['image', 'text']) && C(w, 'image')?.min_references === 1 && C(w, 'image')?.max_references === 9 && sameSet(vals(w, 'aspect_ratio', 'image'), ['auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3']) && def(w, 'aspect_ratio', 'image') === 'auto' && sameSet(vals(w, 'resolution', 'image'), ['1K','2K']) && def(w, 'resolution', 'image') === '2K', C(w, 'image'))
check('wan-2.7-image default 1K', def('alibaba/wan-2.7-image', 'resolution') === '1K', def('alibaba/wan-2.7-image', 'resolution'))
const w30 = 'alibaba/wan-3.0'
check('wan-3.0 duration 2..30', P(w30, 'duration')?.minimum === 2 && P(w30, 'duration')?.maximum === 30, P(w30, 'duration'))
for (const mode of ['text', 'image', 'reference']) {
  for (const model of [w30, 'bytedance/seedance-2.5-flash', 'bytedance/seedance-2.6']) {
    const seed = P(model, 'seed', mode)
    check(`${model} ${mode} seed range`, seed?.minimum === 0 && seed?.maximum === 2147483647, seed)
  }
  check('wan-3.0 wide ' + mode, vals(w30, 'aspect_ratio', mode).includes('21:9'), vals(w30, 'aspect_ratio', mode))
}
check('wan-3.0 21:9, default 16:9, adaptive available', vals(w30, 'aspect_ratio').includes('21:9') && def(w30, 'aspect_ratio') === '16:9' && vals(w30, 'aspect_ratio').includes('adaptive'), [vals(w30, 'aspect_ratio'), def(w30, 'aspect_ratio')])
check('wan-3.0 generate_audio default false', def(w30, 'generate_audio') === false, def(w30, 'generate_audio'))
check('wan-3.0 references: images, videos and audio', sameSet(C(w30, 'reference')?.allowed_reference_roles ?? [], ['reference_image', 'reference_video', 'reference_audio']), C(w30, 'reference')?.allowed_reference_roles)
check('z-image-turbo default 1K 1:1, 7 ratios', def('alibaba/z-image-turbo', 'resolution') === '1K' && def('alibaba/z-image-turbo', 'aspect_ratio') === '1:1' && vals('alibaba/z-image-turbo', 'aspect_ratio').length === 7, vals('alibaba/z-image-turbo', 'aspect_ratio'))
// BFL / Prodia
for (const f of ['bfl/flux-2-flex', 'bfl/flux-2-max']) {
  const ratios = ['1:1', '4:3', '3:4', '16:9', '9:16']
  if (f === 'bfl/flux-2-flex') ratios.push('auto')
  check(`${f} 1MP editing with 1–8 images`, sameSet(modes(f), ['image', 'text']) && C(f, 'image')?.min_references === 1 &&
    C(f, 'image')?.max_references === 8 && sameSet(vals(f, 'resolution', 'image'), ['1MP']) &&
    sameSet(vals(f, 'aspect_ratio', 'image'), ratios) && def(f, 'aspect_ratio', 'image') === '1:1', C(f, 'image'))
}
for (const mode of ['text', 'image']) {
  const ratios = vals('bfl/flux-2-pro', 'aspect_ratio', mode)
  const expected = ['1:1', '3:4', '4:3', '16:9', '9:16', '3:2', '2:3', '21:9']
  if (mode === 'image') expected.push('auto')
  check('flux-2-pro 1MP ratios ' + mode, sameSet(vals('bfl/flux-2-pro', 'resolution', mode), ['1MP']) && sameSet(ratios, expected), ratios)
  const levels = vals('bytedance/seedream-5.0-flash', 'resolution', mode)
  check('seedream-5.0-flash resolution ' + mode, sameSet(levels, ['1K', '1.5K', '2K']), levels)
}
for (const f of ['flux-2-flex', 'flux-pro-1.1']) check(`${f} 1MP with 5 ratios`, sameSet(vals('bfl/' + f, 'resolution'), ['1MP']) && vals('bfl/' + f, 'aspect_ratio').length === 5, [vals('bfl/' + f, 'resolution'), vals('bfl/' + f, 'aspect_ratio')])
const klein = 'bfl/flux-2-klein-4b'
check('Klein 4B defaults and editing', def(klein, 'resolution') === '1MP' && def(klein, 'aspect_ratio') === '1:1' && vals(klein, 'size').includes('1536x1024') && C(klein, 'image').max_references === 4, C(klein, 'image'))
for (const id of ['bfl/flux-3.1-video', 'bfl/flux-3.1-video-fast']) {
  const duration = P(id, 'duration')
  check(id + ' duration and video inputs', duration.minimum === 5 && duration.maximum === 20 && duration.default === 5 && sameSet(C(id, 'image').allowed_reference_roles, ['first_frame']) && C(id, 'reference').max_references === 8, duration)
}
check('Recraft V4.1 raster', eq(modes('recraft/recraft-v4.1'), ['text']) && vals('recraft/recraft-v4.1', 'aspect_ratio').length === 14 && eq(vals('recraft/recraft-v4.1', 'resolution'), ['1K']), modes('recraft/recraft-v4.1'))
check('flux-2-max 1MP to 4MP text in 5 ratios', sameSet(vals('bfl/flux-2-max', 'resolution'), ['1MP', '2MP', '3MP', '4MP']) && sameSet(vals('bfl/flux-2-max', 'aspect_ratio'), ['1:1', '4:3', '3:4', '16:9', '9:16']), [vals('bfl/flux-2-max', 'resolution'), vals('bfl/flux-2-max', 'aspect_ratio')])
check('flux-kontext-pro 9 ratios default 1:1', vals('bfl/flux-kontext-pro', 'aspect_ratio').length === 9 && def('bfl/flux-kontext-pro', 'aspect_ratio') === '1:1', vals('bfl/flux-kontext-pro', 'aspect_ratio'))
check('flux-pro-1.1 text only', eq(modes('bfl/flux-pro-1.1'), ['text']), modes('bfl/flux-pro-1.1'))
check('flux-pro-1.1-ultra 5 ratios default 1:1, has 2K', vals('bfl/flux-pro-1.1-ultra', 'aspect_ratio').length === 5 && def('bfl/flux-pro-1.1-ultra', 'aspect_ratio') === '1:1' && vals('bfl/flux-pro-1.1-ultra', 'resolution').includes('2K'), [vals('bfl/flux-pro-1.1-ultra', 'aspect_ratio'), vals('bfl/flux-pro-1.1-ultra', 'resolution')])
check('prodia 1K with 5 ratios', sameSet(vals('prodia/flux-fast-schnell', 'resolution'), ['1K']) && sameSet(vals('prodia/flux-fast-schnell', 'aspect_ratio'), ['1:1', '4:3', '3:4', '16:9', '9:16']), [vals('prodia/flux-fast-schnell', 'resolution'), vals('prodia/flux-fast-schnell', 'aspect_ratio')])
// Kling / MiniMax
const kling26 = C('klingai/kling-2.6', 'image')
check('kling-2.6 optional last frame, silent 1080p only with the pair', kling26?.first_last_frame_resolution === '1080p' &&
  kling26.first_last_frame_silent_only === true && kling26.reference_counts_by_role?.first_frame?.minimum === 1 &&
  kling26.reference_counts_by_role?.last_frame?.minimum === 0 && kling26.reference_counts_by_role?.last_frame?.maximum === 1, kling26)
check('kling-2.6 frame roles, aspect auto', sameSet(kling26?.allowed_reference_roles, ['first_frame', 'last_frame']) && sameSet(vals('klingai/kling-2.6', 'aspect_ratio', 'image'), ['auto']), [C('klingai/kling-2.6', 'image'), vals('klingai/kling-2.6', 'aspect_ratio', 'image')])
check('kling-2.6 generate_audio default false', def('klingai/kling-2.6', 'generate_audio') === false && vals('klingai/kling-2.6', 'generate_audio')?.includes(true), [vals('klingai/kling-2.6', 'generate_audio'), def('klingai/kling-2.6', 'generate_audio')])
check('kling-3.0 duration 3..15', P('klingai/kling-3.0', 'duration')?.minimum === 3 && P('klingai/kling-3.0', 'duration')?.maximum === 15, P('klingai/kling-3.0', 'duration'))
check('minimax-h3 defaults 768P / 6s', def('minimax/minimax-h3', 'resolution') === '768P' && def('minimax/minimax-h3', 'duration') === 6, [def('minimax/minimax-h3', 'resolution'), def('minimax/minimax-h3', 'duration')])
check('minimax-h3-max defaults 480p / 5s', String(def('minimax/minimax-h3-max', 'resolution')).toLowerCase() === '480p' && def('minimax/minimax-h3-max', 'duration') === 5, [def('minimax/minimax-h3-max', 'resolution'), def('minimax/minimax-h3-max', 'duration')])
for (const h of ['minimax-h3', 'minimax-h3-max']) check(`${h} first frame aspect only adaptive`, sameSet(vals('minimax/' + h, 'aspect_ratio', 'image') ?? [], ['adaptive']), vals('minimax/' + h, 'aspect_ratio', 'image'))
check('minimax-h3-max has reference mode', modes('minimax/minimax-h3-max').includes('reference'), modes('minimax/minimax-h3-max'))
const mu = 'minimax/music-2.6'
const muParams = M(mu).operations.flatMap(o => o.parameters.map(p => p.name))
check('music-2.6 text only, no audio_setting parameters', eq(modes(mu), ['text']) && sameSet(muParams, ['instrumental', 'lyrics_optimizer', 'n']), [modes(mu), muParams])
check('music-2.6 instrumental and lyrics_optimizer default false', def(mu, 'instrumental') === false && def(mu, 'lyrics_optimizer') === false, [def(mu, 'instrumental'), def(mu, 'lyrics_optimizer')])
check('music-2.6 lyrics_optimizer requires omitting lyrics', /Omit input\.lyrics/.test(P(mu, 'lyrics_optimizer')?.locales.en.description ?? ''), P(mu, 'lyrics_optimizer')?.locales.en.description)
const mu3 = 'minimax/music-3'
check('music-3 no instrumental or lyrics_optimizer', sameSet(M(mu3).operations.flatMap(o => o.parameters.map(p => p.name)), ['n']), M(mu3).operations.flatMap(o => o.parameters.map(p => p.name)))
for (const el of ['elevenlabs/music-v2', 'elevenlabs/music-v2.5']) check(`${el} duration 30/60/120/180/240/300 default 60`, sameSet(vals(el, 'duration'), [30, 60, 120, 180, 240, 300]) && def(el, 'duration') === 60, vals(el, 'duration'))
for (const [sfx, max] of [['elevenlabs/sound-effects-v2', 22], ['elevenlabs/sound-effects-v3', 30]]) {
  const duration = P(sfx, 'duration')
  check(sfx + ' fractional duration, loop and prompt influence', duration?.type === 'number' && duration.minimum === 0.5 && duration.maximum === max && def(sfx, 'duration') === 5 &&
    P(sfx, 'loop')?.type === 'boolean' && P(sfx, 'prompt_influence')?.minimum === 0 && P(sfx, 'prompt_influence')?.maximum === 1 &&
    sameSet(M(sfx).operations.flatMap(o => o.parameters.map(p => p.name)), ['duration', 'loop', 'prompt_influence', 'n']), duration)
}
check('suno-v6 n fixed at 2', eq(vals('suno/suno-v6', 'n'), [2]), vals('suno/suno-v6', 'n'))
// xAI
const gi = 'spacexai/grok-imagine-image'
for (const mode of ['text', 'image']) {
  const ratios = vals(gi, 'aspect_ratio', mode)
  const expected = ['1:1', '16:9', '9:16', '3:2', '2:3', '4:3', '3:4']
  if (mode === 'image') expected.push('auto')
  check('grok-image ratios default 1:1 ' + mode, sameSet(ratios, expected) && def(gi, 'aspect_ratio', mode) === '1:1', ratios)
}
check('grok-image 1K and 2K', sameSet(vals(gi, 'resolution'), ['1K', '2K']), vals(gi, 'resolution'))
check('grok-image edit 1 ref', C(gi, 'image')?.max_references === 1, C(gi, 'image')?.max_references)
const g2 = 'spacexai/grok-imagine-image-2.0'
check('grok-2.0 quality low/medium default low', sameSet(vals(g2, 'quality'), ['low', 'medium']) && def(g2, 'quality') === 'low', [vals(g2, 'quality'), def(g2, 'quality')])
check('grok-2.0 no quality when editing', !P(g2, 'quality', 'image'), !!P(g2, 'quality', 'image'))
check('grok-2.0 7 ratios default 1:1', vals(g2, 'aspect_ratio').length === 7 && def(g2, 'aspect_ratio') === '1:1', vals(g2, 'aspect_ratio'))
check('grok-2.0 edits accept auto', vals(g2, 'aspect_ratio', 'image')?.includes('auto'), vals(g2, 'aspect_ratio', 'image'))
check('grok-2.0 edit up to 5 refs', C(g2, 'image')?.max_references === 5, C(g2, 'image')?.max_references)
const gv = 'spacexai/grok-imagine-video'
check('grok-video default duration 6', def(gv, 'duration') === 6, def(gv, 'duration'))
check('grok-video text durations 1..15 plus 30', sameSet(vals(gv, 'duration'), [...Array.from({ length: 15 }, (_, i) => i + 1), 30]), vals(gv, 'duration'))
check('grok-video reference 2-7 images, 1..10 s default 8', C(gv, 'reference')?.min_references === 2 && C(gv, 'reference')?.max_references === 7 && P(gv, 'duration', 'reference')?.minimum === 1 && P(gv, 'duration', 'reference')?.maximum === 10 && def(gv, 'duration', 'reference') === 8, [C(gv, 'reference'), P(gv, 'duration', 'reference')])
check('grok-video audio always on', sameSet(vals(gv, 'generate_audio'), [true]) && sameSet(vals(gv, 'generate_audio', 'image'), [true]), [vals(gv, 'generate_audio'), vals(gv, 'generate_audio', 'image')])
check('grok-video image input aspect auto only', sameSet(vals(gv, 'aspect_ratio', 'image'), ['auto']) && def(gv, 'aspect_ratio', 'image') === 'auto', vals(gv, 'aspect_ratio', 'image'))
check('grok-video no 4:3/3:4, default 16:9', !vals(gv, 'aspect_ratio').includes('4:3') && !vals(gv, 'aspect_ratio').includes('3:4') && def(gv, 'aspect_ratio') === '16:9', vals(gv, 'aspect_ratio'))
// Other image
check('recraft-v3 5 ratios default 1:1, text only', vals('recraft/recraft-v3', 'aspect_ratio').length === 5 && def('recraft/recraft-v3', 'aspect_ratio') === '1:1' && eq(modes('recraft/recraft-v3'), ['text']), [vals('recraft/recraft-v3', 'aspect_ratio'), modes('recraft/recraft-v3')])
const muse = 'meta/muse-image-1.0'
check('muse text ratios and native edit size with up to 10 images', def(muse, 'aspect_ratio') === '1:1' && sameSet(vals(muse, 'aspect_ratio'), ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9', '9:21', 'auto']) && sameSet(modes(muse), ['image', 'text']) && sameSet(vals(muse, 'resolution', 'image'), ['auto']) && def(muse, 'aspect_ratio', 'image') === 'auto' && sameSet(vals(muse, 'aspect_ratio', 'image'), vals(muse, 'aspect_ratio')) && C(muse, 'image')?.max_references === 10, C(muse, 'image'))
const hy35 = 'tencent/hy-image-3.5'
check('hy-image-3.5 1K/2K default 2K, 6 ratios (+auto default on edits), 1-5 refs and seed 1..2147483647', sameSet(modes(hy35), ['image', 'text']) && sameSet(vals(hy35, 'resolution'), ['1K', '2K']) && def(hy35, 'resolution') === '2K' && sameSet(vals(hy35, 'aspect_ratio', 'text'), ['1:1', '4:3', '3:4', '16:9', '9:16', '21:9']) && def(hy35, 'aspect_ratio', 'text') === '1:1' && vals(hy35, 'aspect_ratio', 'image')?.includes('auto') && def(hy35, 'aspect_ratio', 'image') === 'auto' && C(hy35, 'image')?.min_references === 1 && C(hy35, 'image')?.max_references === 5 && P(hy35, 'seed')?.minimum === 1 && P(hy35, 'seed')?.maximum === 2147483647, C(hy35, 'image'))
// 3D
const tr = 'tripo/tripo-h3.1', p2 = 'tripo/tripo-p2', hi = 'hitem3d/hi3d-v3.0', me = 'meshy/meshy-7.1'
const views = ['front_view', 'left_view', 'back_view', 'right_view']
check('tripo text and image only, triangle only', eq(modes(tr), ['image', 'text']) && sameSet(vals(tr, 'topology'), ['triangle']), [modes(tr), vals(tr, 'topology')])
check('tripo texture none/standard/hd', sameSet(vals(tr, 'texture'), ['none', 'standard', 'hd']), vals(tr, 'texture'))
check('tripo p2 text and image only, triangle only, face_limit 48..50000 no default', eq(modes(p2), ['image', 'text']) && sameSet(vals(p2, 'topology'), ['triangle']) && P(p2, 'face_limit')?.minimum === 48 && P(p2, 'face_limit')?.maximum === 50000 && def(p2, 'face_limit') === undefined, [modes(p2), vals(p2, 'topology'), P(p2, 'face_limit')])
check('hi3d image and multiview only, front plus left/back/right', eq(modes(hi), ['image', 'multiview']) && sameSet(C(hi, 'multiview')?.allowed_reference_roles, views) && sameSet(vals(hi, 'pbr', 'image'), [false, true]) && def(hi, 'pbr', 'image') === true, [modes(hi), C(hi, 'multiview')?.allowed_reference_roles])
check('hi3d texture none/standard, face_limit 100000..5000000 no default', sameSet(vals(hi, 'texture', 'image'), ['none', 'standard']) && P(hi, 'face_limit', 'image')?.minimum === 100000 && P(hi, 'face_limit', 'image')?.maximum === 5000000 && def(hi, 'face_limit', 'image') === undefined, [vals(hi, 'texture', 'image'), P(hi, 'face_limit', 'image')])
check('meshy text, image and multiview, face_limit 100..300000 default 30000, triangle/quad', eq(modes(me), ['image', 'multiview', 'text']) && sameSet(C(me, 'multiview')?.allowed_reference_roles, views) && P(me, 'face_limit')?.minimum === 100 && P(me, 'face_limit')?.maximum === 300000 && def(me, 'face_limit') === 30000 && sameSet(vals(me, 'topology'), ['triangle', 'quad']), [modes(me), P(me, 'face_limit'), vals(me, 'topology')])
check('meshy texture none/standard', sameSet(vals(me, 'texture'), ['none', 'standard']), vals(me, 'texture'))
// Retired models: the page says they were removed from the model list.
for (const id of ['google/veo-3.0-generate-001', 'google/gemini-omni-video', 'openai/gpt-image-1', 'openai/gpt-image-1.5', 'bytedance/seedance-1.5-pro', 'reve/reve-2.1']) check(`${id} keeps a retired historical contract`, Boolean(c.models.find(m => m.id === id)?.lifecycle?.retired_at), null)


test('the Yir column of the official API differences page matches the model contract', () => {
  const wrong = [
    ...[...retired].map(id => `${id} is no longer in the contract; remove its rows`),
    ...results.filter(r => !r.ok).map(r => `${r.claim} (contract now: ${JSON.stringify(r.actual)})`),
  ]
  assert.deepEqual(wrong, [], 'Update the row in both official-api-differences pages, then this claim')
})

test('rules for every model hold across the contract', () => {
  const roles = new Set(['reference_image', 'first_frame', 'keyframe', 'last_frame', 'reference_video', 'reference_audio', 'mask', 'front_view', 'left_view', 'back_view', 'right_view'])
  for (const model of c.models) {
    for (const op of model.operations) {
      const n = op.parameters.find(p => p.name === 'n')
      if (op.input_modes.includes('layer_decomposition')) {
        // Seedream 5.5: 2–100 images, default 30; Nano Banana 3: 3–6 layers including the background, default 4.
        const expected = { 'bytedance/seedream-5.5': [2, 100, 30], 'google/nano-banana-3': [3, 6, 4] }[model.id]
        assert.ok(expected, `${model.id}: unexpected layer decomposition model`)
        assert.equal(n, undefined)
        const maxImages = op.parameters.find(p => p.name === 'max_images')
        assert.deepEqual([maxImages?.minimum, maxImages?.maximum, maxImages?.default], expected)
      } else if (op.input_modes.includes('upscale')) {
        // Nano Banana 3 upscale: one output per input image (1–14), so there is no n; only the target resolution.
        assert.equal(model.id, 'google/nano-banana-3', `${model.id}: unexpected upscale model`)
        assert.deepEqual(op.parameters.map(p => p.name), ['resolution'])
      } else {
        assert.deepEqual(n?.values, model.id.startsWith('suno/') ? [2] : model.id.startsWith('midjourney/') ? [4] : [1], `${model.id}: n is 1 (Suno v6 family: 2, Midjourney: 4)`)
      }
      for (const constraint of Object.values(op.input_constraints)) {
        for (const role of constraint.allowed_reference_roles) assert.ok(roles.has(role), `${model.id}: ${role} is not a documented reference role`)
      }
    }
  }
})

// Retired models may still be named, only to point callers at their replacements.
const withdrawn = new Set(['google/veo-3.0-generate-001', 'google/gemini-omni-video', 'openai/gpt-image-1', 'bytedance/seedance-1.5-pro'])

test('every model the differences pages name is still in the contract', async () => {
  const known = new Set([...c.models.map(m => m.id), ...withdrawn])
  for (const page of pages) {
    const text = await readFile(path.join(root, page), 'utf8')
    const named = [...new Set(text.match(/`[a-z]+\/[a-z0-9.-]+`/g) ?? [])].map(id => id.slice(1, -1))
    assert.deepEqual(named.filter(id => !known.has(id)), [], `${page} names retired models`)
  }
})
