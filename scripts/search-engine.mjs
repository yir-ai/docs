// Pure client/Node search engine for Yir Docs (consumes Blume's blume-search.json).
// Zero external dependencies; designed for bilingual EN/ZH developer & model docs.

const SOFT_HYPHEN = /\u00AD/gu
const DIACRITICS = /\p{M}+/gu
const NON_ASCII_LATIN = /(?=\P{ASCII})\p{Script=Latin}/gu
const SPECIAL_LATIN = new Map([
  ['ß', 'ss'],
  ['æ', 'ae'],
  ['œ', 'oe'],
  ['ø', 'o'],
  ['ł', 'l'],
  ['đ', 'd'],
  ['ð', 'd'],
  ['ħ', 'h'],
  ['ı', 'i'],
  ['þ', 'th'],
])

const EN_STOP_WORDS = new Set([
  'a', 'an', 'the', 'of', 'to', 'in', 'for', 'on', 'with', 'and', 'or', 'by',
  'is', 'are', 'at', 'from', 'as', 'be', 'it', 'its', 'this', 'that', 'how', 'what',
])

const ZH_QUESTION_WORDS = new Set([
  '怎么', '如何', '什么', '为什么', '哪些', '哪里', '怎样', '请问', '怎么办', '什么是',
  '是什么', '有什么', '有哪些', '怎么查看', '怎么使用', '怎么设置', '怎么配置', '怎么获取',
  '怎么开启', '怎么启用', '怎么用', '怎么配', '怎么装', '怎么算', '怎么充', '怎么传',
  '怎么查', '怎么看', '吗', '呢', '吧', '的', '正在', '已经', '可以', '能够', '应该',
  '需要', '想要', '一下', '一个', '这个', '那个', '是否', '有没有', '或者', '以及',
  '还是', '并且', '了解', '设置', '配置', '使用', '查看', '获取', '开启', '启用',
])

// Only strip unambiguous multi-char question phrases, clauses, and guarded "的" (not single-char
// words like 了/和/与/或/把/给 that break normal compounds such as 了解, 饱和度, 或者).
const ZH_QUESTION_STRIP_RE = /(?:请问|为什么|怎么办|什么是|是什么|有什么|有哪些|怎么查看|怎么使用|怎么设置|怎么配置|怎么获取|怎么开启|怎么启用|怎么用|怎么配|怎么装|怎么算|怎么充|怎么传|怎么查|怎么看|怎么|如何|怎样|什么|哪些|哪里|正在|已经|可以|能够|应该|需要|想要|一下|一个|这个|那个|是否|有没有|或者|以及|还是|并且|了解|设置|配置|使用|查看|获取|开启|启用|(?<![目标])的(?!确)|(?:吗|呢|吧)(?=$))/gu

const MAX_QUERY_LENGTH = 160
const MAX_QUERY_ATOMS = 12

const CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
const FULLWIDTH_ASCII_RE = /[\uFF01-\uFF5E]/gu
const FULLWIDTH_SPACE_RE = /\u3000/gu
const IDENT_SEP_RE = /[\/\\\-_.:]+/gu
const COMPACT_STRIP_RE = /[^\p{L}\p{N}]+/gu
const WORD_SPLIT_RE = /[^\p{L}\p{N}\/_\-.:]+/gu
const REGEX_ESCAPE_RE = /[.*+?^${}()|[\]\\]/gu
const CN_EN_BOUNDARY_RE = /([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+)|([^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\s]+)/gu

export const RESULT_POOL = 48
export const SEARCH_LIMIT = 12

export function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function normalizeText(raw) {
  if (!raw) return ''
  let text = String(raw)
    .replace(SOFT_HYPHEN, '')
    .replace(FULLWIDTH_SPACE_RE, ' ')
    .replace(FULLWIDTH_ASCII_RE, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .normalize('NFC')
    .toLowerCase()

  if (/[^\x00-\x7F]/u.test(text)) {
    text = text.replace(NON_ASCII_LATIN, (ch) =>
      SPECIAL_LATIN.get(ch) ?? ch.normalize('NFD').replace(DIACRITICS, ''),
    )
  }
  return text
}

export function toCompact(norm) {
  return norm.replace(COMPACT_STRIP_RE, '')
}

function addCjkBigrams(run, out) {
  const chars = [...run]
  if (chars.length === 1) {
    out.add(chars[0])
    return
  }
  if (chars.length <= 6) out.add(run)
  for (let i = 0; i < chars.length - 1; i++) {
    out.add(chars[i] + chars[i + 1])
  }
}

export function tokenizeField(norm) {
  const tokens = new Set()
  if (!norm) return tokens
  const chunks = norm.split(WORD_SPLIT_RE).filter(Boolean)
  for (const chunk of chunks) {
    for (const match of chunk.matchAll(CN_EN_BOUNDARY_RE)) {
      const cjk = match[1]
      const latin = match[2]
      if (cjk) {
        addCjkBigrams(cjk, tokens)
      } else if (latin) {
        const cleaned = latin.replace(/^[\/\\\-_.:]+|[\/\\\-_.:]+$/gu, '')
        if (!cleaned) continue
        tokens.add(cleaned)
        const parts = cleaned.split(IDENT_SEP_RE).filter(Boolean)
        if (parts.length > 1) {
          for (const part of parts) {
            tokens.add(part)
          }
          for (const ver of cleaned.matchAll(/\b\d+\.\d+(?:\.\d+)?\b/gu)) {
            tokens.add(ver[0])
          }
          const compact = toCompact(cleaned)
          if (compact.length >= 3) tokens.add(compact)
        }
      }
    }
  }
  return tokens
}

function extractModelIdentifiers(doc) {
  const ids = []
  const route = doc.route || ''
  if (route.includes('/reference/')) {
    const head = (doc.content || '').slice(0, 2500)
    const sectionEp = head.match(
      /\b(GET|POST|PUT|PATCH|DELETE)\s+(\/v\d+\/[a-z0-9_./{}-]+)\s+(?:Request body|Parameters|Query parameters|Path parameters|Headers|Responses|请求体|参数|查询参数|路径参数|响应)/u,
    )
    const epMatch = sectionEp ?? head.slice(0, 700).match(/\b(GET|POST|PUT|PATCH|DELETE)\s+(\/v\d+\/[a-z0-9_./{}-]+)/u)
    if (epMatch) {
      const method = epMatch[1]
      const epPath = epMatch[2].replace(/[.,;:!?)]+$/u, '')
      ids.push(`${method} ${epPath}`, epPath, epPath.replace(/^\/+/u, ''))
    }
    return [...new Set(ids)]
  }
  if (!route.includes('/models/') || route.endsWith('/official-api-differences')) {
    return ids
  }
  const head = (doc.content || '').slice(0, 460)
  const headerMatch = head.match(
    /(?:(?:Model ID|模型 ID)\s+(?:Aliases?|别名)\s+(?:Endpoint|接口)|(?:Request model|调用时的 model)\s+(?:Endpoint|接口))\s+(.+?)\s+(?:Image generation|Video generation|Audio generation|3D generation|图片生成|视频生成|音频生成|3D 生成)/u,
  )
  if (headerMatch) {
    const rawSlice = headerMatch[1].trim()
    const parts = rawSlice.split(/[\s,、]+/u).filter((s) => s && s !== '—' && s !== '-')
    for (const part of parts) {
      if (/^[a-z0-9][a-z0-9._/-]*$/iu.test(part)) {
        ids.push(part)
      }
    }
  } else {
    const m = head.match(/\b([a-z0-9-]+\/[a-z0-9._-]+)\b/iu)
    if (m) ids.push(m[1])
  }
  return [...new Set(ids)]
}

function buildEntry(doc, order) {
  const titleNorm = normalizeText(doc.title)
  const descNorm = normalizeText(doc.description)
  const contentNorm = normalizeText(doc.content)
  const sectionNorm = normalizeText(doc.section)
  const routeNorm = normalizeText(doc.route)
  const breadcrumbNorm = normalizeText((doc.breadcrumb || []).join(' '))

  const identifiers = extractModelIdentifiers(doc)
  const identNorms = identifiers.map(normalizeText).filter(Boolean)
  const keywordNorms = (doc.keywords || []).map(normalizeText).filter(Boolean)

  const metaNorm = [sectionNorm, breadcrumbNorm, routeNorm].filter(Boolean).join(' ')
  const identText = identNorms.join(' ')
  const keywordText = keywordNorms.join(' ')

  const titleTokens = tokenizeField(titleNorm)
  const identTokens = tokenizeField(identText)
  const keywordTokens = tokenizeField(keywordText)
  const metaTokens = tokenizeField(metaNorm)
  const descTokens = tokenizeField(descNorm)
  const contentTokens = tokenizeField(contentNorm)

  const titleLatinTokens = []
  const titleSeen = new Set()
  for (const set of [titleTokens, identTokens, keywordTokens]) {
    for (const tok of set) {
      if (tok.length >= 4 && !CJK_RE.test(tok) && !titleSeen.has(tok)) {
        titleSeen.add(tok)
        titleLatinTokens.push(tok)
      }
    }
  }
  const bodyLatinTokens = []
  const bodySeen = new Set(titleSeen)
  for (const set of [metaTokens, descTokens, contentTokens]) {
    for (const tok of set) {
      if (tok.length >= 4 && !CJK_RE.test(tok) && !bodySeen.has(tok)) {
        bodySeen.add(tok)
        bodyLatinTokens.push(tok)
      }
    }
  }

  return {
    doc,
    order,
    locale: doc.locale || 'en',
    version: doc.version ?? '',
    boost: doc.boost ?? 1,
    titleNorm,
    titleCompact: toCompact(titleNorm),
    identNorms,
    identCompacts: identNorms.map(toCompact),
    keywordNorms,
    keywordCompacts: keywordNorms.map(toCompact),
    metaNorm,
    metaCompact: toCompact(metaNorm),
    descNorm,
    descCompact: toCompact(descNorm),
    contentNorm,
    contentCompact: toCompact(contentNorm),
    titleTokens,
    identTokens,
    keywordTokens,
    metaTokens,
    descTokens,
    contentTokens,
    titleLatinTokens,
    bodyLatinTokens,
  }
}

export function buildSearchIndex(documents = []) {
  const index = { entries: [], routes: new Set() }
  appendDocuments(index, documents)
  return index
}

export function appendDocuments(index, documents) {
  for (const doc of documents) {
    const key = `${doc.locale || 'en'}:${doc.route || ''}`
    if (index.routes.has(key)) continue
    index.routes.add(key)
    index.entries.push(buildEntry(doc, index.entries.length))
  }
  return index
}

export function normalizeLocaleCode(locale) {
  return locale === 'zh' ? 'zh' : 'en'
}

/**
 * Manages lazy per-locale search index fetching with deduplicated combined-index
 * fallback when a split file returns 404 or omits a locale.
 */
export function createLocaleIndexLoader({
  index,
  fetchJson,
  urlFor,
  isDev = false,
  unavailableTtlMs = 30_000,
  now = () => Date.now(),
}) {
  const loadedLocales = new Set()
  const unavailableLocales = new Map()
  const inflight = new Map()

  const recordDocs = (docs) => {
    const present = new Set()
    for (const doc of docs) {
      present.add(normalizeLocaleCode(doc?.locale))
    }
    if (docs.length > 0) {
      appendDocuments(index, docs)
    }
    for (const code of present) {
      loadedLocales.add(code)
      unavailableLocales.delete(code)
    }
    return present
  }

  const isUnavailableActive = (code) => {
    const ts = unavailableLocales.get(code)
    if (ts === undefined) return false
    if (now() - ts < unavailableTtlMs) return true
    unavailableLocales.delete(code)
    return false
  }

  const loadCombined = async (requestedCode) => {
    let task = inflight.get('all')
    if (!task) {
      task = (async () => {
        try {
          const docs = await fetchJson(urlFor('all'))
          if (!Array.isArray(docs) || docs.length === 0) {
            throw new Error('Combined search index is empty')
          }
          recordDocs(docs)
        } finally {
          inflight.delete('all')
        }
      })()
      inflight.set('all', task)
    }
    await task
    if (requestedCode && !loadedLocales.has(requestedCode)) {
      unavailableLocales.set(requestedCode, now())
    }
  }

  const ensureLocale = (locale) => {
    const code = normalizeLocaleCode(locale)
    if (loadedLocales.has(code) || isUnavailableActive(code)) {
      return Promise.resolve()
    }
    if (isDev) {
      return loadCombined(code)
    }
    const existing = inflight.get(code)
    if (existing) return existing

    const task = (async () => {
      try {
        try {
          const docs = await fetchJson(urlFor(code))
          const present = Array.isArray(docs) ? recordDocs(docs) : new Set()
          if (present.has(code)) return
        } catch {
          // Split file 404 / network error: fall back to deduplicated combined index.
        }
        await loadCombined(code)
      } finally {
        inflight.delete(code)
      }
    })()

    inflight.set(code, task)
    return task
  }

  return {
    isLoaded: (locale) => loadedLocales.has(normalizeLocaleCode(locale)),
    isReady: (locale) => {
      const code = normalizeLocaleCode(locale)
      return loadedLocales.has(code) || isUnavailableActive(code)
    },
    ensureLocale,
    ensureAll: async () => {
      await Promise.all([ensureLocale('en'), ensureLocale('zh')])
    },
    resetUnavailable: () => {
      unavailableLocales.clear()
    },
  }
}

export function parseQuery(rawQuery) {
  const norm = normalizeText(rawQuery).trim().slice(0, MAX_QUERY_LENGTH).trim()
  if (!norm) return null
  const fullCompact = toCompact(norm)
  const rawChunks = norm.split(/\s+/u).filter(Boolean)

  const allAtoms = []
  for (let i = 0; i < rawChunks.length; i++) {
    const chunk = rawChunks[i]
    const isLastChunk = i === rawChunks.length - 1
    const subMatches = [...chunk.matchAll(CN_EN_BOUNDARY_RE)]
    for (let j = 0; j < subMatches.length; j++) {
      const cjk = subMatches[j][1]
      const latin = subMatches[j][2]
      const isLast = isLastChunk && j === subMatches.length - 1
      if (cjk) {
        const cleanedParts = cjk.split(ZH_QUESTION_STRIP_RE).filter(Boolean)
        const stripped = cleanedParts.join('')
        const pureQuestion = stripped.length === 0 || ZH_QUESTION_WORDS.has(cjk)
        if (pureQuestion) {
          const subTokens = new Set()
          addCjkBigrams(cjk, subTokens)
          allAtoms.push({
            raw: cjk,
            original: cjk,
            compact: cjk,
            parts: [...subTokens],
            isCjk: true,
            isStopWord: true,
            isLast,
          })
        } else {
          const multiCharParts = cleanedParts.filter((p) => [...p].length >= 2)
          const pieces = multiCharParts.length > 0 ? multiCharParts : [stripped]
          for (let k = 0; k < pieces.length; k++) {
            const piece = pieces[k]
            const subTokens = new Set()
            addCjkBigrams(piece, subTokens)
            allAtoms.push({
              raw: piece,
              original: cjk,
              compact: piece,
              parts: [...subTokens],
              isCjk: true,
              isStopWord: false,
              isLast: isLast && k === pieces.length - 1,
            })
          }
        }
      } else if (latin) {
        const cleaned = latin.replace(/^[\/\\\-_.:]+|[\/\\\-_.:]+$/gu, '')
        if (!cleaned) continue
        const parts = cleaned.split(IDENT_SEP_RE).filter(Boolean)
        allAtoms.push({
          raw: cleaned,
          original: cleaned,
          compact: toCompact(cleaned),
          parts: parts.length > 1 ? parts : [cleaned],
          isCjk: false,
          isStopWord: EN_STOP_WORDS.has(cleaned),
          isLast,
        })
      }
    }
  }

  if (allAtoms.length === 0) return null
  const nonStop = allAtoms.filter((a) => !a.isStopWord)
  const chosen = nonStop.length > 0 ? nonStop : allAtoms
  const seen = new Set()
  const atoms = []
  for (const atom of chosen) {
    if (seen.has(atom.raw)) continue
    seen.add(atom.raw)
    atoms.push(atom)
    if (atoms.length >= MAX_QUERY_ATOMS) break
  }
  const hasCjk = atoms.some((a) => a.isCjk)
  const fullPhrase = norm.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

  return { norm, fullCompact, fullPhrase, atoms, hasCjk }
}

function damerauWithinOne(a, b) {
  const la = a.length
  const lb = b.length
  if (Math.abs(la - lb) > 1) return false
  if (a === b) return true
  let i = 0
  while (i < la && i < lb && a[i] === b[i]) i++
  if (la === lb) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true
    if (i + 1 < la && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)) {
      return true
    }
    return false
  }
  if (la > lb) return a.slice(i + 1) === b.slice(i)
  return a.slice(i) === b.slice(i + 1)
}

function fuzzyMatchesToken(queryTok, docTok) {
  if (damerauWithinOne(queryTok, docTok)) return true
  if (docTok.length >= 5 && docTok.endsWith('s') && damerauWithinOne(queryTok, docTok.slice(0, -1))) {
    return true
  }
  return false
}

function hasPrefixInSet(set, prefix) {
  for (const tok of set) {
    if (tok.startsWith(prefix)) return true
  }
  return false
}

function hasWordBoundaryPhrase(haystack, phrase) {
  if (!haystack || !phrase) return false
  const idx = haystack.indexOf(phrase)
  if (idx === -1) return false
  if (CJK_RE.test(phrase)) return true
  const before = idx === 0 ? '' : haystack[idx - 1]
  const after = idx + phrase.length >= haystack.length ? '' : haystack[idx + phrase.length]
  const isWordChar = (ch) => ch !== '' && /[\p{L}\p{N}]/u.test(ch)
  return !isWordChar(before) && !isWordChar(after)
}

function scoreAtomInField(atom, normText, compactText, tokenSet, weight, allowPrefix) {
  if (!normText) return 0
  if (atom.isCjk) {
    if (normText.includes(atom.raw)) {
      return weight * 1.0
    }
    if ([...atom.raw].length >= 3 && atom.parts.length > 1) {
      let hit = 0
      let denom = 0
      for (const p of atom.parts) {
        if (p === atom.raw || p.length < 2) continue
        denom++
        if (tokenSet.has(p)) hit++
      }
      if (denom > 0 && hit > 0) {
        const ratio = hit / denom
        if (ratio >= 0.5) return weight * (0.35 + 0.35 * ratio)
      }
    }
    return 0
  }

  if (tokenSet.has(atom.raw)) return weight * 1.0

  if (atom.parts.length > 1) {
    if (normText.includes(atom.raw)) return weight * 0.95
    let allParts = true
    for (let i = 0; i < atom.parts.length; i++) {
      const part = atom.parts[i]
      const ok = tokenSet.has(part) || (allowPrefix && i === atom.parts.length - 1 && part.length >= 2 && hasPrefixInSet(tokenSet, part))
      if (!ok) {
        allParts = false
        break
      }
    }
    if (allParts) return weight * 0.85
  }

  if (allowPrefix && atom.raw.length >= 2 && hasPrefixInSet(tokenSet, atom.raw)) {
    return weight * (atom.raw.length >= 4 ? 0.78 : 0.65)
  }

  if (atom.compact.length >= 4 && compactText.includes(atom.compact)) {
    return weight * 0.62
  }

  if (atom.raw.length >= 5 && normText.includes(atom.raw)) {
    return weight * 0.58
  }

  return 0
}

function scoreEntry(entry, query, enableFuzzy) {
  let exactTier = 0
  let score = 0

  const { norm, fullCompact, fullPhrase, atoms, hasCjk } = query
  const titlePhraseNorm = entry.titleNorm.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const coreNorm = atoms.length <= 2
    ? atoms.map((a) => a.raw).join(hasCjk ? '' : ' ')
    : ''
  const hasCore = Boolean(coreNorm && coreNorm !== norm && coreNorm.length >= 2)

  if (
    entry.titleNorm === norm ||
    titlePhraseNorm === fullPhrase ||
    entry.identNorms.includes(norm) ||
    entry.keywordNorms.includes(norm)
  ) {
    exactTier = 4
    score += 155
  } else if (
    hasCore &&
    (entry.titleNorm === coreNorm ||
      entry.identNorms.includes(coreNorm) ||
      entry.keywordNorms.includes(coreNorm))
  ) {
    exactTier = 3
    score += 135
  } else if (
    fullCompact.length >= 3 &&
    (entry.titleCompact === fullCompact ||
      entry.identCompacts.includes(fullCompact) ||
      entry.keywordCompacts.includes(fullCompact))
  ) {
    exactTier = 3
    score += 125
  } else if (
    (norm.length >= 2 && (hasWordBoundaryPhrase(entry.titleNorm, norm) || entry.identNorms.some((s) => s.includes(norm)) || entry.keywordNorms.some((s) => hasWordBoundaryPhrase(s, norm)))) ||
    (fullPhrase.includes(' ') && (hasWordBoundaryPhrase(titlePhraseNorm, fullPhrase) || entry.keywordNorms.some((s) => hasWordBoundaryPhrase(s.replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), fullPhrase))))
  ) {
    exactTier = 2
    score += 65
    if (entry.titleNorm.startsWith(norm) || titlePhraseNorm.startsWith(fullPhrase)) {
      score += 15
    }
  } else if (
    fullCompact.length >= 4 &&
    (entry.titleCompact.includes(fullCompact) ||
      entry.identCompacts.some((s) => s.includes(fullCompact)) ||
      entry.keywordCompacts.some((s) => s.includes(fullCompact)))
  ) {
    exactTier = 2
    score += 48
  }

  if (atoms.length > 1 || (query.hasCjk && [...norm].length >= 2)) {
    if (entry.descNorm.includes(norm)) score += 16
    if (entry.contentNorm.includes(norm)) score += 11
  }

  let matchedAtoms = 0
  let fuzzyMatchedAtoms = 0

  for (const atom of atoms) {
    const allowPrefix = atom.isLast || (!atom.isCjk && atom.raw.length >= 4)
    const sIdent = entry.identNorms.length > 0
      ? scoreAtomInField(atom, entry.identNorms.join(' '), entry.identCompacts.join(' '), entry.identTokens, 15, allowPrefix)
      : 0
    const sTitle = scoreAtomInField(atom, entry.titleNorm, entry.titleCompact, entry.titleTokens, 14, allowPrefix)
    const sKw = entry.keywordNorms.length > 0
      ? scoreAtomInField(atom, entry.keywordNorms.join(' '), entry.keywordCompacts.join(' '), entry.keywordTokens, 12, allowPrefix)
      : 0
    const sMeta = scoreAtomInField(atom, entry.metaNorm, entry.metaCompact, entry.metaTokens, 5, allowPrefix)
    const sDesc = scoreAtomInField(atom, entry.descNorm, entry.descCompact, entry.descTokens, 4.5, allowPrefix)
    const sContent = scoreAtomInField(atom, entry.contentNorm, entry.contentCompact, entry.contentTokens, 2.2, allowPrefix)

    const best = Math.max(sIdent, sTitle, sKw, sMeta, sDesc, sContent)
    if (best > 0) {
      matchedAtoms++
      score += best + (sIdent + sTitle + sKw + sMeta + sDesc + sContent - best) * 0.15
    } else if (enableFuzzy && !atom.isCjk && atom.raw.length >= 4) {
      let fuzzyScore = 0
      for (const tok of entry.titleLatinTokens) {
        if (fuzzyMatchesToken(atom.raw, tok)) {
          fuzzyScore = 11
          break
        }
      }
      if (!fuzzyScore) {
        for (const tok of entry.bodyLatinTokens) {
          if (fuzzyMatchesToken(atom.raw, tok)) {
            fuzzyScore = 2.0
            break
          }
        }
      }
      if (fuzzyScore > 0) {
        fuzzyMatchedAtoms++
        score += fuzzyScore
      }
    }
  }

  const totalMatched = matchedAtoms + fuzzyMatchedAtoms
  if (totalMatched === 0 && exactTier === 0) return null

  const allMatched = matchedAtoms === atoms.length
  const allMatchedWithFuzzy = totalMatched === atoms.length

  const boosted = score * (exactTier >= 3 ? (1 + (entry.boost - 1) * 0.25) : entry.boost)

  let rankTier = 0
  if (exactTier === 4) rankTier = 6
  else if (exactTier === 3) rankTier = 5
  else if (exactTier === 2 && allMatched) rankTier = 4
  else if (allMatched) rankTier = 3
  else if (exactTier === 2) rankTier = 2
  else if (allMatchedWithFuzzy) rankTier = 1
  else rankTier = 0

  return {
    entry,
    rankTier,
    matchedAtoms,
    coverage: totalMatched / atoms.length,
    score: boosted,
  }
}

function runPass(entries, query, filters, enableFuzzy) {
  const scored = []
  for (const entry of entries) {
    if (filters?.locale && entry.locale !== filters.locale) continue
    if (filters?.version !== undefined && entry.version !== filters.version) continue
    const res = scoreEntry(entry, query, enableFuzzy)
    if (res) scored.push(res)
  }
  scored.sort((a, b) =>
    b.rankTier - a.rankTier ||
    b.coverage - a.coverage ||
    b.score - a.score ||
    a.entry.order - b.entry.order,
  )

  const fullHits = scored.filter((item) => item.rankTier >= 3)
  if (fullHits.length > 0) {
    return fullHits.slice(0, RESULT_POOL)
  }
  const filtered = query.atoms.length >= 2
    ? scored.filter((item) => item.coverage >= 0.5 || item.rankTier >= 1)
    : scored
  return (filtered.length > 0 ? filtered : scored).slice(0, RESULT_POOL)
}

function termToRegexSource(term) {
  const escaped = term.replace(REGEX_ESCAPE_RE, '\\$&')
  if (CJK_RE.test(term)) return escaped
  if (IDENT_SEP_RE.test(term)) {
    IDENT_SEP_RE.lastIndex = 0
    return escaped
  }
  return `(?<![\\p{L}\\p{N}])${escaped}`
}

function collectHighlightTiers(rawQuery) {
  const query = parseQuery(rawQuery)
  if (!query) return { primary: [], secondary: [] }
  const primarySet = new Set()
  const secondarySet = new Set()

  if (query.norm.length >= 2 && query.atoms.length <= 3) {
    primarySet.add(query.norm)
  }
  for (const atom of query.atoms) {
    if (atom.raw.length >= 2 || atom.isCjk) {
      primarySet.add(atom.raw)
    }
    for (const part of atom.parts) {
      if ((part.length >= 2 || CJK_RE.test(part)) && !primarySet.has(part)) {
        secondarySet.add(part)
      }
    }
  }

  const sortAndBuild = (set) =>
    [...set]
      .sort((a, b) => b.length - a.length)
      .slice(0, 12)
      .map(termToRegexSource)

  return {
    primary: sortAndBuild(primarySet),
    secondary: sortAndBuild(secondarySet),
  }
}

function compileHighlightRegex(sources, global) {
  if (sources.length === 0) return null
  return new RegExp(`(${sources.join('|')})`, global ? 'giu' : 'iu')
}

function findBestMatchPos(raw, tiers) {
  const primaryRe = compileHighlightRegex(tiers.primary, false)
  if (primaryRe) {
    const pos = raw.search(primaryRe)
    if (pos >= 0) return pos
  }
  const secondaryRe = compileHighlightRegex(tiers.secondary, false)
  if (secondaryRe) {
    return raw.search(secondaryRe)
  }
  return -1
}

function snapSnippetBounds(raw, start, end) {
  const isWordChar = (ch) => ch !== undefined && /[\p{L}\p{N}_]/u.test(ch)
  const isBreakChar = (ch) => ch !== undefined && /[\s。！？；，、,.!?;:()（）【】[\]]/u.test(ch)

  let s = start
  if (s > 0) {
    if (isWordChar(raw[s - 1]) && isWordChar(raw[s])) {
      let back = s
      while (back > 0 && s - back < 18 && isWordChar(raw[back - 1])) back--
      if (back === 0 || !isWordChar(raw[back - 1])) {
        s = back
      } else {
        let fwd = s
        while (fwd < end && fwd - s < 16 && !isBreakChar(raw[fwd])) fwd++
        if (fwd < end) s = fwd + 1
      }
    } else if (!isBreakChar(raw[s - 1])) {
      let fwd = s
      while (fwd < end && fwd - s < 14 && !isBreakChar(raw[fwd])) fwd++
      if (fwd < end && isBreakChar(raw[fwd])) {
        s = fwd + 1
      }
    }
  }

  let e = end
  if (e < raw.length && isWordChar(raw[e - 1]) && isWordChar(raw[e])) {
    let fwd = e
    while (fwd < raw.length && fwd - e < 14 && isWordChar(raw[fwd])) fwd++
    if (fwd - e < 14) {
      e = fwd
    } else {
      let back = e
      while (back > s && e - back < 18 && isWordChar(raw[back - 1])) back--
      if (back > s) e = back
    }
  }

  return [s, e]
}

export function highlightText(text, rawQuery) {
  const raw = String(text ?? '')
  const tiers = collectHighlightTiers(rawQuery)
  if (tiers.primary.length === 0 && tiers.secondary.length === 0) return escapeHtml(raw)

  const primaryTest = compileHighlightRegex(tiers.primary, false)
  const sources = primaryTest && primaryTest.test(raw)
    ? tiers.primary
    : [...tiers.primary, ...tiers.secondary]
  const re = compileHighlightRegex(sources, true)
  if (!re) return escapeHtml(raw)

  const parts = raw.split(re)
  return parts
    .map((part, idx) => (idx % 2 === 1 ? `<mark>${escapeHtml(part)}</mark>` : escapeHtml(part)))
    .join('')
}

export function matchSnippet(text, rawQuery, length = 160) {
  const raw = String(text ?? '')
  const tiers = collectHighlightTiers(rawQuery)
  const pos = findBestMatchPos(raw, tiers)
  if (pos < 0) {
    const [, end] = snapSnippetBounds(raw, 0, Math.min(raw.length, length))
    const trimmed = raw.slice(0, end).trim()
    return trimmed.length < raw.length ? `${trimmed}…` : trimmed
  }
  const rawStart = Math.max(0, pos - Math.floor(length / 3))
  const rawEnd = Math.min(raw.length, rawStart + length)
  const [start, end] = snapSnippetBounds(raw, rawStart, rawEnd)
  const slice = raw.slice(start, end).trim()
  return `${start > 0 ? '…' : ''}${slice}${end < raw.length ? '…' : ''}`
}

function buildExcerpt(description, content, rawQuery) {
  const tiers = collectHighlightTiers(rawQuery)
  const primaryRe = compileHighlightRegex(tiers.primary, false)
  if (description && primaryRe && primaryRe.test(description)) {
    return description
  }
  if (findBestMatchPos(content, tiers) >= 0) {
    return matchSnippet(content, rawQuery, 160)
  }
  if (description) return description
  const [, end] = snapSnippetBounds(content, 0, Math.min(content.length, 140))
  const slice = content.slice(0, end).trim()
  return slice.length < content.length ? `${slice}…` : slice
}

export function searchIndex(index, rawQuery, options = {}) {
  const query = parseQuery(rawQuery)
  if (!query) return { hits: [], sections: [], fallbackLocale: null }

  const locale = options.locale || undefined
  const version = options.version
  const section = options.section || undefined
  const limit = options.limit ?? SEARCH_LIMIT

  let pool = runPass(index.entries, query, { locale, version }, false)
  if (pool.length < 3 && query.atoms.some((a) => !a.isCjk && a.raw.length >= 4)) {
    const fuzzyPool = runPass(index.entries, query, { locale, version }, true)
    if (fuzzyPool.length > pool.length) pool = fuzzyPool
  }

  let fallbackLocale = null
  if (pool.length === 0 && locale && options.allowLocaleFallback !== false) {
    let crossPool = runPass(index.entries, query, { version }, false)
    if (crossPool.length === 0 && query.atoms.some((a) => !a.isCjk && a.raw.length >= 4)) {
      crossPool = runPass(index.entries, query, { version }, true)
    }
    if (crossPool.length > 0) {
      pool = crossPool
      fallbackLocale = crossPool[0].entry.locale
    }
  }

  const docs = pool.map((item) => item.entry.doc)
  const sectionCounts = new Map()
  for (const doc of docs) {
    if (doc.section) {
      sectionCounts.set(doc.section, (sectionCounts.get(doc.section) ?? 0) + 1)
    }
  }
  const sections = [...sectionCounts].map(([label, count]) => ({ count, label }))

  const filtered = section ? docs.filter((d) => d.section === section) : docs
  const hits = filtered.slice(0, limit).map((doc) => ({
    breadcrumb: doc.breadcrumb ?? [],
    content: doc.content,
    excerpt: highlightText(buildExcerpt(doc.description, doc.content, rawQuery), rawQuery),
    locale: doc.locale,
    section: doc.section ?? '',
    title: highlightText(doc.title, rawQuery),
    url: doc.route,
    version: doc.version,
  }))

  return { hits, sections, fallbackLocale }
}
