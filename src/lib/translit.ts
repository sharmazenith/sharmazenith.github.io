/* Roman (the way Hindi and Urdu are typed on a phone) to Devanagari, by rules, entirely in the browser: nothing is sent anywhere.
   It is an assist for the word list, not a dictionary: spellings in Roman are loose, so it makes the usual choice and the writer can change the result. */
const CONS: [string, string][] = [
  ["chh", "छ"], ["ch", "च"], ["kh", "ख"], ["gh", "घ"], ["jh", "झ"], ["th", "थ"], ["dh", "ध"], ["ph", "फ"], ["bh", "भ"], ["sh", "श"],
  ["k", "क"], ["g", "ग"], ["c", "क"], ["j", "ज"], ["t", "त"], ["d", "द"], ["n", "न"], ["p", "प"], ["b", "ब"], ["m", "म"], ["y", "य"],
  ["r", "र"], ["l", "ल"], ["v", "व"], ["w", "व"], ["s", "स"], ["h", "ह"], ["f", "फ़"], ["z", "ज़"], ["q", "क़"], ["x", "क्स"],
  ["T", "ट"], ["D", "ड"], ["N", "ण"], ["R", "ड़"], ["S", "ष"],
]
// vowels: independent form, and the mark that goes on a consonant ("" = the vowel a, which a consonant already carries)
const VOW: [string, string, string][] = [
  ["aa", "आ", "ा"], ["ai", "ऐ", "ै"], ["au", "औ", "ौ"], ["ee", "ई", "ी"], ["ii", "ई", "ी"], ["oo", "ऊ", "ू"], ["uu", "ऊ", "ू"],
  ["a", "अ", ""], ["i", "इ", "ि"], ["u", "उ", "ु"], ["e", "ए", "े"], ["o", "ओ", "ो"],
]
// endings that carry a nasal: tumhein -> तुम्हें, main -> मैं, hoon -> हूं
const NASAL_END: [string, string, string][] = [["ein", "एं", "ें"], ["ain", "ऐं", "ैं"], ["oon", "ऊं", "ूं"], ["een", "ईं", "ीं"]]
const HALANT = "्"
const hasLetter = (s: string) => /[a-zA-Z]/.test(s)

function lex(w: string) {
  const out: { c?: string; r?: string; v?: [string, string]; ch?: string }[] = []
  for (let i = 0; i < w.length;) {
    const rest = w.slice(i)
    const c = CONS.find(([k]) => rest.startsWith(k))
    if (c) { out.push({ c: c[1], r: c[0] }); i += c[0].length; continue }
    const lower = rest.toLowerCase()
    const nz = NASAL_END.find(([k]) => lower === k)
    if (nz) { out.push({ v: [nz[1], nz[2]] }); break }
    const v = VOW.find(([k]) => lower.startsWith(k))
    if (v) { out.push({ v: [v[1], v[2]] }); i += v[0].length; continue }
    out.push({ ch: w[i] }); i++
  }
  return out
}

function word(w: string): string {
  const toks = lex(w)
  const isC = (t?: { c?: string }) => !!t?.c
  const isV = (t?: { v?: unknown }) => !!t?.v
  let out = ""
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], prev = toks[i - 1], next = toks[i + 1], last = i === toks.length - 1
    if (t.ch !== undefined) { out += t.ch; continue }
    if (t.v) {
      const [full, mark] = t.v
      const key = t.v[0]
      if (!isC(prev)) { out += full; continue } // a vowel that starts a word, or follows another vowel, stands on its own
      // a lone a, i or u closing a word is the long sound in this kind of Roman: saba -> सबा, kahani -> कहानी
      out += last && key === "अ" ? "ा" : last && key === "इ" ? "ी" : last && key === "उ" ? "ू" : mark
      continue
    }
    // a consonant
    out += t.c
    if (isV(next)) continue // the vowel that follows will mark it
    if (last) continue // a word ends on a bare consonant
    // a consonant with no vowel before the next consonant: usually the unwritten a (sulagte), sometimes a joined cluster (pyaar, dost, mushkil)
    const n = next as { c?: string; r?: string }
    if (!isC(n)) continue
    const start = !prev || !(isC(prev) || isV(prev))
    const joinsY = /^(y|r|v|w|l)$/.test(n.r ?? "")
    const twin = n.r === t.r
    const sCluster = /^(s|sh)$/.test(t.r ?? "") && /^(k|t|p|m|n)$/.test(n.r ?? "")
    const beforeEnd = i === toks.length - 2 && isV(prev) && /^(s|sh|k|p|f)$/.test(t.r ?? "")
    const soft = /^(m|n|l|r)$/.test(t.r ?? "") && n.r === "h" // tumhein, kahna
    if (start || joinsY || twin || sCluster || beforeEnd || soft) out += HALANT
  }
  // n or m before a consonant, after a vowel, is the nasal dot: ज़िंदगी, हंस
  return out.replace(/([ािीुूेैोौअइउएओऐऔआईऊ])[नम]्?(?=[कखगघचछजझटठडढतथदधपफबभ])/g, (_m, v) => v + "ं")
}

export function toDevanagari(roman: string): string {
  return roman.replace(/[A-Za-z]+/g, (w) => (hasLetter(w) ? word(w) : w))
}
