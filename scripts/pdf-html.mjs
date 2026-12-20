// Van norm-HTML (uit index.pdfdata.json) naar TaggedPdf-aanroepen.
//
// De vervanger van de replaceRE-reeks uit de vroegere print-templates: dezelfde
// bewerkingen (terugspringpijlen weg, voetnoot-items plat, kop "Bronnen",
// interne links absoluut, ankerprefix per norm in het kaderdocument), maar op
// een echte DOM en met de structuurboom als uitvoer in plaats van HTML.
import { parseHTML } from 'linkedom'

/**
 * Interne links worden sitelinks. Via de URL-resolver tegen de pagina-URL,
 * zodat óók "../doel/", "bijlage.pdf" en "//host/pad" kloppen — een relatieve
 * URI in een gedownloade PDF lost nergens tegen op.
 */
function absoluteLink(href, basisUrl) {
  if (!href) return href
  try {
    return new URL(href, basisUrl).href
  } catch {
    return href
  }
}

/**
 * In het kaderdocument wordt een verwijzing naar een andere norm een sprong
 * bínnen het document in plaats van een weblink: wie de PDF offline of als
 * bijlage leest, blijft in het document (zelfde gedrag als de oude export met
 * `normDests`). ctx.normDests: slug → { dest: 'norm-<id>', prefix: 'n<id>-' }.
 */
function normSprong(href, ctx) {
  if (!ctx.normDests) return null
  // Op de opgeloste URL matchen, zodat óók "../07-vernietigen/", een volledige
  // https-link en een root-relatief pad een sprong worden — een vormvaste
  // regex liet die stil degraderen tot weblinks.
  let abs, normenBasis
  try {
    abs = new URL(href, ctx.basisUrl || ctx.siteUrl)
    // Tegen de volledige site-URL, niet alleen het pad: onder een subpad
    // (…/archiefwet/) begint het pad niet met /normen/ en zou elke sprong
    // stil een weblink worden.
    normenBasis = new URL('normen/', ctx.siteUrl.endsWith('/') ? ctx.siteUrl : ctx.siteUrl + '/')
  } catch {
    return null
  }
  const kaal = abs.origin + abs.pathname
  if (!kaal.startsWith(normenBasis.href)) return null
  const rest = kaal.slice(normenBasis.href.length)
  const slug = rest.split('/')[0]
  if (!slug || rest.replace(/\/$/, '') !== slug) return null
  const doel = ctx.normDests[slug]
  if (!doel) return null
  const anker = abs.hash ? abs.hash.slice(1) : ''
  // Alleen naar een anker springen dat in de PDF van die norm echt bestaat;
  // een layout-anker (#referenties) degradeert naar het begin van de norm —
  // zoals de oude export deed — in plaats van een dode sprong die de build
  // breekt.
  if (anker && doel.ankers && doel.ankers.has(anker)) return doel.prefix + anker
  return doel.dest
}

const isLijst = (el) => el.nodeType === 1 && /^(ul|ol)$/i.test(el.tagName)

// Eén blok-regex voor detectie, dispatch én blokken(): drie uiteenlopende
// lijstjes lieten een <div><table>…</div> langs de fail-loud-guards glippen.
const BLOK_RE = /^(p|ul|ol|h[1-6]|blockquote|div|section|article|figure|table|thead|tbody|pre|img|hr|details|summary|header|footer|aside|main|nav|dl|dt|dd|address)$/i

// Idem voor wat de pijplijn (nog) niet kan: één lijst, op beide plekken.
const ONGESTEUND_RE = /^(table|thead|tbody|figure|pre|img|dl|dt|dd|address)$/i

/**
 * Alle ankers die deze norm in de PDF echt krijgt: de id's uit kern en body
 * plus de gesynthetiseerde "kern". Een layoutanker van de site (#toc,
 * #referenties, …) staat hier dus níét in — een link daarheen wordt een
 * sitelink of, cross-norm, een sprong naar het begin van die norm.
 */
export function ankersVan(data) {
  const ankers = new Set(['kern'])
  for (const html of [data.kern_html, data.body_html]) {
    if (!html) continue
    const { document } = parseHTML(`<!DOCTYPE html><html><body>${html}</body></html>`)
    // Alleen id's die de pijplijn ook echt als bestemming registreert
    // (koppen, lijst-items, alinea's): élk id claimen liet een sprong toe
    // naar een element zonder bestemming, en dan brak einde() de build.
    for (const el of document.querySelectorAll('h1[id],h2[id],h3[id],h4[id],h5[id],h6[id],li[id],p[id]')) {
      ankers.add(el.getAttribute('id'))
    }
  }
  return ankers
}

/**
 * Per voetnoot-id ("fn:1") de platte brontekst, zoals de site hem in het
 * aria-label van "Bekijk bron" zet (_partials/voetnoot-tooltips.html): zonder
 * de bronlink en de terugspringpijl, leestekens aan het eind eraf, ingekort
 * tot 90 tekens op een woordgrens. Een link naar de bronnenlijst toont in de
 * PDF alleen het nummer; dit wordt zijn beschrijving.
 */
export function bronTeksten(html) {
  const bronnen = new Map()
  if (!html) return bronnen
  const { document } = parseHTML(`<!DOCTYPE html><html><body>${html}</body></html>`)
  for (const li of document.querySelectorAll('.footnotes ol > li[id]')) {
    const kopie = li.cloneNode(true)
    for (const a of kopie.querySelectorAll('a')) {
      if ((a.getAttribute('class') || '').includes('footnote-backref') || a.textContent.trim() === 'Bekijk bron') a.remove()
    }
    const tekst = kopie.textContent.replace(/\s+/g, ' ').trim().replace(/[ .;:]+$/, '')
    if (tekst) bronnen.set(li.getAttribute('id'), kort(tekst, 90))
  }
  return bronnen
}

/**
 * "Bekijk bron" heet op de site "Bekijk bron: <brontekst>" (aria-label in
 * _partials/voetnoot-tooltips.html en normen/single.html); runsVan neemt het
 * label over als beschrijving van de link.
 */
function labelBronlinks(el, bron) {
  if (!bron) return
  for (const a of el.querySelectorAll('a')) {
    if (a.textContent.trim() === 'Bekijk bron' && !a.hasAttribute('aria-label')) a.setAttribute('aria-label', `Bekijk bron: ${bron}`)
  }
}

// Zoals Hugo's `truncate`: niet midden in een woord afbreken.
function kort(tekst, max) {
  if (tekst.length <= max) return tekst
  const grens = tekst.lastIndexOf(' ', max)
  return (grens > 0 ? tekst.slice(0, grens) : tekst.slice(0, max)).trimEnd() + '…'
}

/** `start` van een <ol>, met 0 als geldige waarde (Number(...) || 1 at hem op). */
function olStart(el) {
  const s = Number(el.getAttribute('start'))
  return el.hasAttribute('start') && Number.isFinite(s) ? s : 1
}

/** Nummering van een <ol>: 'a' bij type="a", anders '1'. */
function olNummering(el) {
  return el.getAttribute('type') === 'a' ? 'a' : '1'
}

/**
 * Inline-inhoud van een element naar runs voor TaggedPdf.
 * ctx: { prefix, siteUrl, underlineLinks }. Geneste lijsten binnen een <li>
 * worden overgeslagen; die verwerkt lijstItems() apart als L in de LI.
 */
export function runsVan(el, ctx, basis = {}, top = true) {
  const runs = []
  for (const kind of el.childNodes) {
    if (kind.nodeType === 3) {
      const t = kind.textContent.replace(/\s+/g, ' ')
      if (t) runs.push({ ...basis, text: t })
      continue
    }
    if (kind.nodeType !== 1 || isLijst(kind)) continue
    const tag = kind.tagName.toLowerCase()
    if (tag === 'br') {
      // Hard regeleinde: als \n schrijft pdfkit een nieuwe regel. Zonder deze
      // run plakten de woorden eromheen aan elkaar.
      runs.push({ ...basis, text: '\n' })
      continue
    }
    if (tag === 'img') {
      throw new Error('<img> wordt nog niet ondersteund in de PDF-pijplijn (scripts/pdf-html.mjs); ' +
        'een afbeelding zou stilletjes uit de PDF verdwijnen terwijl de site hem toont')
    }
    if (tag === 'strong' || tag === 'b') runs.push(...runsVan(kind, ctx, { ...basis, bold: true }, false))
    else if (tag === 'em' || tag === 'i') runs.push(...runsVan(kind, ctx, { ...basis, italics: true }, false))
    else if (tag === 'sup') runs.push(...runsVan(kind, ctx, { ...basis, sup: true }, false))
    // Taalmarkering (vreemde-termen.html, WCAG 3.1.2): de taal reist mee op de
    // run en wordt in de PDF een Span met /Lang.
    else if (tag === 'span' && kind.getAttribute('lang')) {
      runs.push(...runsVan(kind, ctx, { ...basis, lang: kind.getAttribute('lang') }, false))
    }
    else if (tag === 'a') {
      const cls = kind.getAttribute('class') || ''
      const href = kind.getAttribute('href') || ''
      if (cls.includes('footnote-backref')) continue // pijltjes: geen doel op papier
      const run = { ...basis, text: kind.textContent.replace(/\s+/g, ' ') }
      if (cls.includes('footnote-ref')) {
        // Sprong naar de bronnenlijst, als superscript zoals op de site.
        run.sup = true
        run.goTo = ctx.prefix + href.replace(/^#/, '')
        const bron = ctx.bronnen?.get(href.replace(/^#/, ''))
        run.alt = bron ? `Bron ${run.text}: ${bron}` : `Bron ${run.text}`
      } else if (href.startsWith('#')) {
        // Alleen een sprong als het anker in déze PDF bestaat; een anker dat
        // de site-layout maakt (#toc, #referenties) wordt een link naar de
        // pagina — een dode sprong zou de build op geldige content breken.
        if (!ctx.eigenAnkers || ctx.eigenAnkers.has(href.slice(1))) {
          run.goTo = ctx.prefix + href.slice(1)
        } else {
          run.link = (ctx.basisUrl || ctx.siteUrl) + href
          if (ctx.underlineLinks) run.underline = true
        }
      } else {
        const sprong = normSprong(href, ctx)
        if (sprong) run.goTo = sprong
        else {
          run.link = absoluteLink(href, ctx.basisUrl || ctx.siteUrl)
          if (ctx.underlineLinks) run.underline = true
        }
      }
      if (kind.getAttribute('aria-label') && !run.alt) run.alt = kind.getAttribute('aria-label')
      if (run.text) runs.push(run)
    } else runs.push(...runsVan(kind, ctx, basis, false))
  }
  // Blokgedrag van HTML: randwitruimte weg — maar alléén op blokniveau. Deze
  // functie recursiveert voor strong/em/sup, en daar zou de trim de spatie
  // bínnen het element opeten ("voor<strong> vet</strong>" werd "voorvet").
  if (top && runs.length) {
    runs[0].text = runs[0].text.replace(/^\s+/, '')
    runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/\s+$/, '')
  }
  return runs.filter((r) => r.text)
}

/**
 * <ul>/<ol> → items voor TaggedPdf.lijst(). Elk item is een reeks segmenten in
 * documentvolgorde: tekst en geneste lijsten wisselen elkaar af, zodat
 * "tekst, sublijst, tekst" in de PDF dezelfde volgorde houdt als op de site
 * (runsVan alleen zou de tekst ná de sublijst ervóór plakken).
 */
export function lijstItems(lijstEl, ctx) {
  return [...lijstEl.children].map((li) => {
    const segmenten = []
    let buffer = null
    const spoel = () => {
      if (!buffer) return
      const runs = runsVan(buffer, ctx)
      if (runs.length) segmenten.push({ runs })
      buffer = null
    }
    for (const node of [...li.childNodes]) {
      if (node.nodeType === 1 && ONGESTEUND_RE.test(node.tagName)) {
        throw new Error(`<${node.tagName.toLowerCase()}> in een lijst-item wordt nog niet ondersteund in de PDF-pijplijn; ` +
          'de inhoud zou als aan elkaar geplakte tekst in het item belanden')
      }
      if (node.nodeType === 1 && isLijst(node)) {
        spoel()
        segmenten.push({ sub: {
          items: lijstItems(node, ctx),
          geordend: node.tagName.toLowerCase() === 'ol',
          start: olStart(node),
          nummering: olNummering(node),
        } })
      } else {
        buffer = buffer || li.ownerDocument.createElement('span')
        buffer.appendChild(node)
      }
    }
    spoel()
    return { segmenten, id: li.getAttribute('id') ? ctx.prefix + li.getAttribute('id') : undefined }
  })
}

/**
 * Eén norm in het document schrijven: kern, body, bronnenlijst.
 *
 * @param pdf     TaggedPdf
 * @param data    één item uit index.pdfdata.json (titel, kern_html, body_html…)
 * @param opties  prefix     ankerprefix ("n3-") in het kaderdocument
 *                kopShift   0 (losse norm) of 1 (kader: h2 → H3)
 *                siteUrl    voor absolute links
 *                sectie     structuurelement om in te schrijven (kader)
 *                bladwijzer outline-ouder voor de subkoppen
 */
/**
 * Thema's die in de PDF een alinea worden (#172). In norm 4 staat Voorschrift
 * 4.1 vóór het eerste `###`-thema en staan de andere voorschriften eronder.
 * Als kop zou het thema de voorschriften op twee niveaus zetten (H3 en H4), en
 * gelijk trekken kan niet: dan sprong 4.1 van H2 naar H4. In een sectie met een
 * voorschrift vóór het eerste thema wordt het thema daarom een vette alinea,
 * met zijn anker. Een sectie waarin elk voorschrift onder een thema staat
 * (norm 1), houdt de thema's als kop. Alleen een h4 die met "Voorschrift"
 * begint telt: een andere h4 vóór een h3 maakt van niets een alinea.
 * pdf-build.mjs meldt waar het gebeurt.
 */
export function themasAlsAlinea(document) {
  const themas = new Set()
  let kopSectie = null
  const sluit = () => {
    if (kopSectie && kopSectie.losVoorschrift) for (const h of kopSectie.themas) themas.add(h)
  }
  for (const h of document.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    const niveau = Number(h.tagName[1])
    if (niveau <= 2) {
      sluit()
      kopSectie = { losVoorschrift: false, themas: [] }
    } else if (kopSectie && niveau === 3) {
      kopSectie.themas.push(h)
    } else if (kopSectie && niveau === 4 && kopSectie.themas.length === 0 && /^Voorschrift\b/.test(h.textContent.trim())) {
      kopSectie.losVoorschrift = true
    }
  }
  sluit()
  return themas
}

export function schrijfNorm(pdf, data, opties) {
  const { prefix = '', kopShift = 0, siteUrl, paginaUrl, sectie, bladwijzer, normDests } = opties
  const ctx = { prefix, siteUrl, basisUrl: paginaUrl || siteUrl, normDests, eigenAnkers: ankersVan(data), bronnen: bronTeksten(data.body_html) }

  // --- Kern -------------------------------------------------------------------
  // Zonder kop, net als op de site (keuze 31 augustus 2026, zie
  // docs/pdr/0004-normtekst-woord-voor-woord-review-gaat-voor.md): de kerntekst is de eerste alinea
  // onder de titel. Wel een named destination, voor wie ernaar verwijst.
  if (data.kern_html) {
    // De bestemming aan het eerste blok mét tekst: een leeg eerste blok zou
    // hem stil overslaan, waarna elke #kern-sprong de build breekt.
    let kernId = prefix + 'kern'
    for (const blok of blokken(data.kern_html)) {
      if (isLijst(blok)) {
        pdf.lijst(lijstItems(blok, ctx), { geordend: blok.tagName.toLowerCase() === 'ol', start: olStart(blok), nummering: olNummering(blok), ouder: sectie, id: kernId })
        kernId = undefined
        continue
      }
      const runs = runsVan(blok, ctx)
      if (!runs.length) continue
      pdf.alinea(runs, { ouder: sectie, id: kernId })
      kernId = undefined
    }
    for (const blok of blokken(data.kern_bron_html || '')) {
      const kopie = blok.cloneNode(true)
      for (const a of kopie.querySelectorAll('a')) a.remove()
      labelBronlinks(blok, kopie.textContent.replace(/\s+/g, ' ').trim().replace(/^Bron:\s*/, '').replace(/[ .;:]+$/, ''))
      pdf.alinea(runsVan(blok, ctx), { stijl: 'bronnen', ouder: sectie })
    }
  }

  // --- Body -----------------------------------------------------------------
  const { document } = parseHTML(`<!DOCTYPE html><html><body>${data.body_html || ''}</body></html>`)

  // Bronnenlijst apart nemen; Goldmark zet hem in <div class="footnotes">.
  const voetnoten = document.querySelector('.footnotes ol')
  document.querySelector('.footnotes')?.remove()

  // Kopniveaus voor de structuurboom. De normbladen slaan niveaus over
  // (`## Voorschriften` → `#### Voorschrift`, zonder `###`-thema), en dat is
  // woord-voor-woord zo afgesproken. In de PDF mag een kop hoogstens één niveau
  // dieper dan de vorige (PDF/UA, "juiste insluiting via nesting"), dus de tag
  // wordt genormaliseerd: H2 → H3 in plaats van H4. De opmaak volgt wél het
  // oorspronkelijke niveau, zodat "Voorschrift" er blijft uitzien als op de site.
  //
  // Gelijke HTML-niveaus krijgen gelijke tags: na `## Voorschriften` wordt elke
  // `#### Voorschrift` H3 en elke `##### Criteria` eronder H4.
  // Daarvoor onthoudt `tagVoor` per HTML-niveau de gekozen tag; een kop op een
  // hoger niveau vergeet de diepere mappings, want daaronder begint de telling
  // opnieuw.
  const tagVoor = new Map()
  const themaAlsAlinea = themasAlsAlinea(document)
  let vorigTag = 1 + kopShift // de documenttitel (of de normtitel in het kader)
  const heeftBlokkinderen = (el) => [...el.children].some((k) => BLOK_RE.test(k.tagName))
  // Kinderen van body of van een wrapper verwerken met een buffer voor kale
  // tekst en inline elementen: "<div>Let op: <p>…</p></div>" toont "Let op:"
  // op de site, dus dat mag hier niet stilletjes wegvallen.
  const verwerkKinderen = (nodes, doc) => {
    let buffer = null
    const spoel = () => {
      if (!buffer) return
      const runs = runsVan(buffer, ctx)
      if (runs.length) pdf.alinea(runs, { ouder: sectie })
      buffer = null
    }
    for (const node of [...nodes]) {
      if (node.nodeType === 1 && BLOK_RE.test(node.tagName)) {
        spoel()
        verwerk(node)
      } else {
        buffer = buffer || doc.createElement('span')
        buffer.appendChild(node)
      }
    }
    spoel()
  }
  const verwerk = (el) => {
    const tag = el.tagName.toLowerCase()
    const m = tag.match(/^h([1-6])$/)
    if (m && themaAlsAlinea.has(el)) {
      const id = el.getAttribute('id')
      const runs = runsVan(el, ctx, { bold: true })
      if (runs.length) pdf.alinea(runs, { ouder: sectie, id: id ? prefix + id : undefined })
    } else if (m) {
      // Ook h1 (de validator verbiedt hem in normteksten, maar stil een
      // alinea van een kop maken mag nooit) en geklemd op H2–H6: PDF 1.7 kent
      // geen H7, en onder de documenttitel begint de body op H2.
      const niveau = Number(m[1])
      for (const k of [...tagVoor.keys()]) if (k > niveau) tagVoor.delete(k)
      const tagNiveau = tagVoor.get(niveau) ?? Math.min(Math.max(niveau + kopShift, 2), vorigTag + 1, 6)
      tagVoor.set(niveau, tagNiveau)
      vorigTag = tagNiveau
      const id = el.getAttribute('id')
      // Als runs, niet als platte tekst: een kop kan een voetnootmarkering
      // dragen (norm 4), en die moet superscript blijven én springen.
      // Stijl h5/h6 bestaat niet apart; die tonen als h4.
      pdf.kop(tagNiveau, runsVan(el, ctx), {
        stijl: 'h' + Math.min(Math.max(niveau, 2), 4),
        id: id ? prefix + id : undefined,
        ouder: sectie,
      })
      if (niveau === 2 && bladwijzer) pdf.bladwijzer(el.textContent.trim(), { ouder: bladwijzer })
    } else if (tag === 'p') {
      const runs = runsVan(el, ctx)
      const id = el.getAttribute('id')
      if (runs.length) pdf.alinea(runs, { ouder: sectie, id: id ? prefix + id : undefined })
    } else if (isLijst(el)) {
      pdf.lijst(lijstItems(el, ctx), {
        geordend: tag === 'ol',
        // `start` van de <ol> meenemen: een hervatte nummering ("3. 4.") mag
        // in de PDF niet stilletjes weer bij 1 beginnen.
        start: olStart(el),
        nummering: olNummering(el),
        ouder: sectie,
      })
    } else if (tag === 'blockquote') {
      // Citaat: de alinea's als P bínnen een BlockQuote-element, cursief als
      // visueel onderscheid; een lijst in het citaat gaat als gewone lijst
      // verder (inhoud en volgorde boven citaat-semantiek). Kale tekst en
      // inline elementen (unsafe-HTML zonder <p>) bufferen als alinea, zodat
      // er niets stilletjes wegvalt.
      let alineas = []
      let buffer = null
      const spoelBuffer = () => {
        if (!buffer) return
        const runs = runsVan(buffer, ctx).map((r) => ({ italics: true, ...r }))
        if (runs.length) alineas.push(runs)
        buffer = null
      }
      // Vóór een blok-kind (lijst, hr) eerst de opgebouwde alinea's als citaat
      // wegschrijven: anders belandde de lijst vóór de alinea's die er in de
      // bron vóór staan en klopte de leesvolgorde niet meer.
      const spoelCitaat = () => {
        spoelBuffer()
        if (alineas.length) pdf.citaat(alineas, { ouder: sectie })
        alineas = []
      }
      for (const kind of [...el.childNodes]) {
        const kindTag = kind.nodeType === 1 ? kind.tagName.toLowerCase() : null
        if (kindTag === 'p') {
          spoelBuffer()
          alineas.push(runsVan(kind, ctx).map((r) => ({ italics: true, ...r })))
        } else if (kindTag && BLOK_RE.test(kindTag)) {
          spoelCitaat()
          verwerk(kind)
        } else {
          buffer = buffer || el.ownerDocument.createElement('span')
          buffer.appendChild(kind)
        }
      }
      spoelCitaat()
    } else if (ONGESTEUND_RE.test(tag)) {
      // Nog niet ondersteund in de structuurboom. Stil platslaan tot één
      // alinea zou de site en de "toegankelijke" PDF uiteen laten lopen
      // zonder dat een controle het ziet — dan liever een bouwfout.
      throw new Error(`<${tag}> wordt nog niet ondersteund in de PDF-pijplijn (scripts/pdf-html.mjs); ` +
        'bouw er structuurondersteuning voor of haal het element uit de content')
    } else if (tag === 'hr') {
      pdf.lijn()
    } else if (heeftBlokkinderen(el)) {
      // Wrapper (div, section, …): de blokken erin verwerken in plaats van
      // alles door runsVan te halen — die slaat lijsten juist over; kale
      // tekst tussen de blokken buffert mee.
      verwerkKinderen(el.childNodes, el.ownerDocument)
    } else if (el.textContent.trim()) {
      pdf.alinea(runsVan(el, ctx), { ouder: sectie })
    }
  }
  verwerkKinderen(document.body.childNodes, document)

  // --- Bronnen ----------------------------------------------------------------
  // Goldmark zet de voetnoten zonder kop; zonder "Bronnen" valt wie op koppen
  // navigeert midden in een genummerde lijst (zelfde keuze als de oude exports).
  if (voetnoten) {
    pdf.kop(2 + kopShift, 'Bronnen', { stijl: 'bronnenH', ouder: sectie })
    // Via lijstItems, net als de lijsten in de body: alle alinea's van een
    // voetnoot komen mee, en een geneste lijst in een voetnoot blijft een
    // lijst in plaats van stilletjes te verdwijnen.
    for (const li of voetnoten.children) labelBronlinks(li, ctx.bronnen.get(li.getAttribute('id')))
    const items = lijstItems(voetnoten, { ...ctx, underlineLinks: true })
    pdf.lijst(items, { stijl: 'bronnen', geordend: true, ouder: sectie })
  }
}

/**
 * Losse HTML (kern, bron) als blokelementen. Een `kern` uit de front matter
 * markdownified zonder <p>; staat er dan een inline element in (een link),
 * dan zijn `children` alleen dat element en zou de rest van de tekst
 * verdwijnen (norm 5). Daarom: zijn er tekstknopen op het hoogste niveau, dan
 * is het geheel één alinea.
 */
function blokken(html) {
  if (!html || !html.trim()) return []
  const { document } = parseHTML(`<!DOCTYPE html><html><body>${html}</body></html>`)
  // Losse tekst en inline elementen bufferen tot een alinea, blok-elementen
  // apart doorgeven: alles in één synthetische <p> stoppen slokte een lijst
  // tussen de tekst op (runsVan slaat lijsten over) en per kind verwerken
  // verloor de link/nadruk van een kern die louter inline is.
  const uit = []
  let p = null
  for (const node of [...document.body.childNodes]) {
    if (node.nodeType === 1 && BLOK_RE.test(node.tagName)) {
      if (p) { uit.push(p); p = null }
      uit.push(node)
    } else if (node.nodeType === 3 || node.nodeType === 1) {
      p = p || document.createElement('p')
      p.appendChild(node)
    }
  }
  if (p) uit.push(p)
  return uit.filter((b) => b.textContent.trim() || BLOK_RE.test(b.tagName))
}
