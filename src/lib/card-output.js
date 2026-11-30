// A BBO card to the convention-card library's form, and from there to the ACBL
// PDFs or a link that opens it in another app. Everything is imported on first
// use: the renderer is a couple of megabytes, and most page views never ask.

import { parseCardFetch } from '../parsers/cc-xml.js'
import { SAVED_FIELD } from './import-plan.js'
import { ownBytes } from './bytes.js'
import { bridgeClassroomBase } from './classroom.js'

// The fragment of these links never reaches a server (the library's DECISIONS.md, 20).
export const CARD_EDITOR = 'https://bridge-craftwork.com/card/'

/** The library's record for a cc_fetch.php response. Only ACBL cards map to it. */
export async function recordFromFetch(xml) {
  const card = parseCardFetch(xml)
  if ((card.style ?? 'ACBL') !== 'ACBL') {
    throw new Error(`This is a ${card.style} card; only ACBL cards can be converted.`)
  }
  const { importBboJson } = await import('@bridge-craftwork/convention-card/js/bbo.js')
  return importBboJson({ cards: [card] })
}

/** The URL that opens `record` in the card editor at bridge-craftwork.com. */
export async function cardEditorUrl(record) {
  const { encodeCardForUrl } = await import('./handoff.js')
  return `${CARD_EDITOR}#import=${encodeCardForUrl(record)}`
}

/** The URL that hands `record` to Bridge Classroom, which saves it once signed in. */
// As convention-card's web/src/handoffToBridgeClassroom.js builds it, with our
// encoder, at the Bridge Classroom address the user visits (lib/classroom.js).
export async function bridgeClassroomUrl(record, tld = 'org') {
  const { encodeCardForUrl } = await import('./handoff.js')
  const payload = encodeCardForUrl({
    name: record.name || null,
    description: record.description || null,
    card_data: record.card_data || {},
  })
  return `${bridgeClassroomBase(tld)}#/convention-card?import=${payload}`
}

const isPdf = (bytes) => String.fromCharCode(...bytes.subarray(0, 4)) === '%PDF'

/** One BBO card from a PDF's bytes, and anything the user should check about it. */
export async function cardFromPdf(bytes) {
  const [{ importCard }, { exportBboCard }] = await Promise.all([
    import('@bridge-craftwork/convention-card/js/importCard.js'),
    import('@bridge-craftwork/convention-card/js/bbo.js'),
  ])
  const read = await importCard(bytes, { from: 'pdf' })
  const notes = []
  if (read.report?.source === 'boxes') {
    notes.push(
      `“${read.name}” was read from the PDF's boxes: suit symbols and some wording can be lost, and BBO may show different boxes ticked. Check the card after importing.`
    )
  }
  if (read.report?.skipped?.length) {
    notes.push(`${read.report.skipped.length} box(es) in the PDF couldn't be read, and were left out.`)
  }
  const card = exportBboCard(read.card_data, { name: read.name })
  // A date in the PDF is the date of the card inside it, not of edits to the boxes.
  if (read.report?.source !== 'card') delete card.fields?.[SAVED_FIELD]
  return { card, notes }
}

/** What an import file holds: `{ cards, exported_at?, notes }`, from our JSON, the card editor's or Bridge Classroom's, or a PDF. */
export async function readImportFile(file) {
  const bytes = ownBytes(await file.arrayBuffer())
  if (isPdf(bytes)) {
    const { card, notes } = await cardFromPdf(bytes)
    return { cards: [card], notes }
  }
  const parsed = JSON.parse(new TextDecoder().decode(bytes))
  const { isBundle } = await import('@bridge-craftwork/convention-card/js/cardBundle.js')
  if (Array.isArray(parsed?.cards) && !isBundle(parsed)) return { ...parsed, notes: [] }
  // A card saved from the card editor or Bridge Classroom, or their "Export
  // all" file: each card as BBO's
  const [{ importCards }, { exportBboCard }] = await Promise.all([
    import('@bridge-craftwork/convention-card/js/importCard.js'),
    import('@bridge-craftwork/convention-card/js/bbo.js'),
  ])
  const records = await importCards(parsed)
  return { cards: records.map((r) => exportBboCard(r.card_data, { name: r.name })), notes: [] }
}
