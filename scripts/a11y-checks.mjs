// Projecteigen controles op de gebouwde HTML, naast axe. Pure functies (DOM in,
// bevindingen uit) zodat ze testbaar zijn zonder Hugo-build. Aangeroepen vanuit
// scripts/a11y-scan.mjs; tests in tests/js/a11y-checks.test.mjs.

// --- Zwevende voetnootmarkeringen -------------------------------------------
// Een `footnote-ref` die de ref-term-transformatie van `normen/single.html` heeft
// gemist, is een zwevend nummer zonder brontekst. Controle op de gerenderde HTML,
// niet op de markdown: Goldmark voorspellen met regex werkte twee kanten op
// verkeerd (zie scripts/validate-norms.py). Sitebreed: de transformatie draait
// via de article.html-shadow op álle inhoudspagina's (sinds de hover op de
// Over-pagina's, feedback 25 augustus 2026), dus een gemiste marker is overal
// een half-getransformeerde pagina. Alleen de sectie-indexen niet: dat zijn
// list-templates zonder transformatie.
export function zwevendeVoetnootFouten(document, url) { // eslint-disable-line no-unused-vars
  // Heeft de pagina het onbewerkte Goldmark-voetnotenblok nog, dan draait de
  // tooltip-transformatie er niet (homepage/hero, 404): een kale markering is
  // daar een correcte voetnoot, geen fout.
  if (document.querySelector('div.footnotes')) return []
  return [...document.querySelectorAll('a.footnote-ref')].map(a => a.getAttribute('href') || '(zonder href)')
}

// --- Ref-term die alleen uit interpunctie bestaat ----------------------------
// Is het blok vóór de markering alleen interpunctie ("):"), dan slaagt de
// transformatie maar wordt de ref-term een klikdoel van een paar pixels — WCAG
// 2.5.8 vraagt 24x24 CSS-px of genoeg ruimte. Onzichtbaar voor de controle
// hierboven; daarom apart.
const LETTER_OF_CIJFER = /[\p{L}\p{N}]/u

export function korteRefTermFouten(document) {
  return [...document.querySelectorAll('a.ref-term')]
    .map(a => (a.textContent || '').trim())
    .filter(tekst => tekst.length > 0 && !LETTER_OF_CIJFER.test(tekst))
}

// --- Lege alt ---------------------------------------------------------------
// Een lege alt op een informatieve afbeelding is een 1.1.1-fout die niemand
// vangt: axe leest hem als "bewust decoratief" en .htmltest.yml zet
// `IgnoreAltEmpty: true`. Vandaar deze expliciete lijst, met reden per item.
export const DECORATIEF = new Map([
  ['/images/hero', 'Hero op de homepage; de <h1> eronder zegt hetzelfde (bevinding 20).'],
  ['/images/logo-rijksoverheid', 'Rijksoverheid-lint in de kop; het woordmerk ernaast staat in dezelfde link en is de naam (params.logo, thema-header).'],
])

// "/images/hero_hu_b08cab36f00ecf30.webp" → "/images/hero", zodat de sleutel niet
// verandert bij hercompressie. Extensie, `_hu_<hex>` en fingerprint-hash kunnen in
// beide volgordes staan, dus in een lus tot er niets meer af gaat.
export const zonderHash = src => {
  let s = (src || '').replace(/\.[a-z0-9]+$/i, '')
  for (let vorig = null; vorig !== s;) {
    vorig = s
    s = s.replace(/_hu_[0-9a-f]+$/i, '').replace(/\.[0-9a-f]{32,}$/i, '')
  }
  return s
}

// De site staat onder een subpad (baseURL eindigt op /archiefwet/), dus een src
// is "/archiefwet/images/hero…". De sleutels in DECORATIEF blijven zonder dat
// voorvoegsel; vergelijken op het eind van het pad.
const isDecoratief = sleutel => [...DECORATIEF.keys()].some(k => sleutel.endsWith(k))

export function legeAltFouten(document) {
  return [...document.querySelectorAll('img[alt=""]')]
    .map(img => zonderHash(img.getAttribute('src')))
    .filter(sleutel => !isDecoratief(sleutel))
    .map(sleutel => sleutel || '(zonder src)')
}

// --- Kopvolgorde ------------------------------------------------------------
// Voor de PDF-invoer (index.pdfdata.json, gecontroleerd in scripts/pdf-build.mjs),
// en via normKopvolgordeFouten hieronder ook voor de normpagina's op de site.
// In de PDF volgt de structuurboom uit de koppen. Een overgeslagen niveau is daar geen opmaakkwestie maar
// een structuurfout: Acrobat rapporteert hem als "Juiste insluiting via nesting",
// en dat is precies waarop de auto-getagde PDF in docs/toegankelijkheid/
// struikelt. Axe dekt dit niet: `heading-order` valt onder best-practice en de
// scan draait alleen de WCAG-tags.
//
// Twee fouten, want ze hebben verschillende oorzaken: meer dan één <h1> betekent
// dat een template twee documenttitels zet, een sprong betekent dat er een
// niveau ontbreekt tussen kop en subkop.
export function kopvolgordeFouten(document) {
  const koppen = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')]
  const fouten = []
  let vorig = 0
  let h1s = 0
  for (const kop of koppen) {
    const niveau = Number(kop.tagName[1])
    if (niveau === 1 && ++h1s === 2) {
      fouten.push(`meer dan één <h1>; de tweede is "${tekst(kop)}"`)
    }
    if (vorig && niveau > vorig + 1) {
      fouten.push(`h${vorig} → h${niveau} slaat een niveau over bij "${tekst(kop)}"`)
    }
    vorig = niveau
  }
  return fouten
}

const tekst = el => (el.textContent || '').trim().slice(0, 60)

// --- Kopvolgorde op de normpagina's ------------------------------------------
// Dezelfde controle op de site (issue #151). De Markdown zet een voorschrift
// altijd als h4, ook zonder h3-thema erboven; _partials/kopniveaus-voorschriften.html
// trekt dat recht. Valt die stap weg, dan springt een normpagina weer van h2
// "Voorschriften" naar h4 "Voorschrift", en wie met een schermlezer van kop naar
// kop gaat, mist een niveau (WCAG 1.3.1). Alleen de normpagina's (article.norm):
// daar is de regel ingevoerd. Ook staan alle voorschriften van een norm op
// hetzelfde niveau: anders lijkt het ene voorschrift ondergeschikt aan het
// andere (norm 4, #172).
export function normKopvolgordeFouten(document) {
  const norm = document.querySelector('article.norm')
  if (!norm) return []
  const fouten = kopvolgordeFouten(document)
  const voorschriften = [...norm.querySelectorAll('h3, h4, h5, h6')].filter((h) => /^Voorschrift\b/.test(h.textContent.trim()))
  const afwijkend = voorschriften.find((h) => h.tagName !== voorschriften[0].tagName)
  if (afwijkend) {
    const naam = (h) => `"${h.textContent.trim()}" (${h.tagName.toLowerCase()})`
    fouten.push(`voorschriften op verschillende kopniveaus: ${naam(voorschriften[0])} en ${naam(afwijkend)}`)
  }
  return fouten
}

// --- Dubbele id's -----------------------------------------------------------
// Ook voor de PDF-invoer. Het kaderdocument zet acht normen achter elkaar en
// Goldmark nummert voetnoten per pagina, dus zonder prefix per norm bestaat
// `fn:1` acht keer. Elke verwijzing landt dan op de eerste — in een document van
// tachtig pagina's stuurt dat de lezer naar de verkeerde bron. Axe's
// `duplicate-id` is in axe 4.10 best-practice geworden en draait hier dus niet.
export function dubbeleIdFouten(document) {
  const gezien = new Set()
  const dubbel = new Set()
  for (const el of document.querySelectorAll('[id]')) {
    const id = el.getAttribute('id')
    if (gezien.has(id)) dubbel.add(id)
    else gezien.add(id)
  }
  return [...dubbel]
}

// --- Lijsttype uit de bron ---------------------------------------------------
// `{type="a"}` onder een lijst (goldmark-blokattribuut) maakt een a) b)-lijst.
// Laat een Hugo-update het attribuut vallen, dan staat er stil weer 1. 2. in
// een wettekst die "sub a" noemt. Telt de regels in de Markdown-bron tegen de
// <ol type="a"> in de gebouwde pagina.
export function lijstTypeFouten(document, bron) {
  const verwacht = (bron.match(/^\{[^}\n]*\btype="a"[^}\n]*\}[ \t]*$/gm) || []).length
  const gevonden = document.querySelectorAll('ol[type="a"]').length
  return verwacht === gevonden ? [] : [`de bron heeft ${verwacht} lijst(en) met {type="a"}, de pagina ${gevonden} <ol type="a">`]
}
