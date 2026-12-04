// Renders synthetic statements as PDFs whose extracted text has the same
// shape as the real banks' PDFs, so the parsers can be tested end to end
// (PDF -> unpdf text -> parser). Layout is approximate; text order is what
// matters.

import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib"
import type { DemoStatement, DemoTx } from "./data"

const A4: [number, number] = [595, 842]

const gbp = (n: number) => `${n < 0 ? "-" : ""}£${Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const signedGbp = (n: number) => `${n < 0 ? "-" : "+"}£${Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
const dmy = (iso: string) => `${iso.slice(8, 10)} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`
const dLongY = (iso: string) => `${iso.slice(8, 10)} ${LONG_MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`

interface Ctx {
  doc: PDFDocument
  font: PDFFont
  bold: PDFFont
}

async function newDoc(): Promise<Ctx> {
  const doc = await PDFDocument.create()
  return { doc, font: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) }
}

function text(page: PDFPage, font: PDFFont, s: string, x: number, y: number, size = 9) {
  page.drawText(s, { x, y, size, font })
}

// ---------------------------------------------------------------------------
// Chase UK current account statement
// ---------------------------------------------------------------------------

export interface ChaseOptions {
  holder: string
  addressLines: string[]
  accountNumber: string
  sortCode: string
}

export async function renderChaseUk(statement: DemoStatement, opts: ChaseOptions): Promise<Uint8Array> {
  const { doc, font, bold } = await newDoc()
  const firstName = opts.holder.split(" ")[0]
  const rows = statement.transactions
  const moneyIn = rows.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0)
  const moneyOut = rows.filter((t) => t.amount < 0).reduce((s, t) => s - t.amount, 0)

  const pages: PDFPage[] = []
  let page = doc.addPage(A4)
  pages.push(page)

  // Page 1 header
  let y = 800
  for (const line of [
    "The best way to call or chat with us is via the",
    "'Support' section of the Chase app.",
    "Alternatively, you can call on 0800 000 0000",
  ]) {
    text(page, font, line, 330, y, 8)
    y -= 11
  }
  y -= 10
  for (const line of [opts.holder, ...opts.addressLines]) {
    text(page, font, line, 40, y)
    y -= 12
  }
  y -= 8
  const tableHeader = (p: PDFPage, top: number) => {
    text(p, font, `Account number: ${opts.accountNumber}`, 40, top)
    text(p, font, `Sort code: ${opts.sortCode}`, 40, top - 12)
    text(p, bold, "Date", 40, top - 34)
    text(p, bold, "Transaction details", 110, top - 34)
    text(p, bold, "Amount", 420, top - 34)
    text(p, bold, "Balance", 500, top - 34)
    return top - 52
  }
  y = tableHeader(page, y)

  // Opening balance row
  text(page, font, dmy(statement.periodStart), 40, y)
  text(page, font, "Opening balance", 110, y)
  text(page, font, gbp(statement.openingBalance), 500, y)
  y -= 22

  let balance = statement.openingBalance
  const bottomMargin = () => (pages.length === 1 ? 210 : 70)
  for (const tx of rows) {
    if (y < bottomMargin()) {
      page = doc.addPage(A4)
      pages.push(page)
      y = tableHeader(page, 800)
    }
    balance = Math.round((balance + tx.amount) * 100) / 100
    const typeLine = tx.fx
      ? `${tx.type} | ${tx.fx.currency} ${Math.abs(tx.fx.amount).toLocaleString("en-GB", { minimumFractionDigits: 2 })} | FX rate £1 = ${tx.fx.currency} ${(Math.abs(tx.fx.amount) / Math.abs(tx.amount)).toFixed(4)}`
      : tx.type
    // Draw order mirrors the real PDF: date, merchant, type line, then the
    // amount and balance (aligned with the first line, drawn last).
    text(page, font, dmy(tx.date), 40, y)
    text(page, font, tx.description, 110, y)
    text(page, font, typeLine, 110, y - 11, 7.5)
    text(page, font, signedGbp(tx.amount), 420, y)
    text(page, font, gbp(balance), 500, y)
    y -= 28
  }

  // Closing balance row, like the opening one.
  if (y < bottomMargin()) {
    page = doc.addPage(A4)
    pages.push(page)
    y = tableHeader(page, 800)
  }
  text(page, font, dmy(statement.periodEnd), 40, y)
  text(page, font, "Closing balance", 110, y)
  text(page, font, gbp(statement.closingBalance), 500, y)

  // Summary box at the bottom of page 1, drawn after its rows.
  const p1 = pages[0]
  let sy = 180
  for (const line of [
    `${firstName}'s Spending statement`,
    `${dLongY(statement.periodStart)} - ${dLongY(statement.periodEnd)}`,
    "Opening balance",
    gbp(statement.openingBalance),
    "+",
    "Money in",
    gbp(moneyIn),
    "-",
    "Money out",
    gbp(moneyOut),
    "=",
    "Closing balance",
    gbp(statement.closingBalance),
  ]) {
    text(p1, font, line, 40, sy, 8)
    sy -= 10
  }

  // Legal footer on the last page, page numbers everywhere.
  text(
    pages.at(-1)!,
    font,
    "Chase is a registered trademark and trading name of J.P. Morgan Europe Limited.",
    40,
    40,
    7,
  )
  pages.forEach((p, i) => text(p, font, `Page ${i + 1} of ${pages.length}`, 500, 20, 7))
  return doc.save()
}

// ---------------------------------------------------------------------------
// American Express UK "Account Activity" page saved as PDF
// ---------------------------------------------------------------------------

export interface AmexOptions {
  holder: string
  accountEnding: string
  cardName: string
  printedAt: Date
}

const CURRENCY_NAMES: Record<string, string> = { EUR: "European Union Euro", USD: "US Dollar", MXN: "Mexican Peso" }

export async function renderAmexActivity(statement: DemoStatement, opts: AmexOptions): Promise<Uint8Array> {
  const { doc, font } = await newDoc()
  const day = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`
  const entries = [...statement.transactions].reverse() // newest first, like the website

  const lines: { s: string; size?: number; x?: number }[] = [
    { s: `ACCOUNT ENDING - ${opts.accountEnding}` },
    { s: opts.cardName },
    { s: "CARD MEMBER" },
    { s: opts.holder.toUpperCase() },
    { s: `Card Activity from ${day(statement.periodStart)} to ${day(statement.periodEnd)}` },
    { s: `Transactions ${entries.length} Transaction${entries.length === 1 ? "" : "s"}` },
    { s: "DATE DESCRIPTION AMOUNT" },
  ]
  entries.forEach((tx, i) => {
    const amount = tx.amount < 0 ? gbp(-tx.amount) : `-${gbp(tx.amount)}`
    lines.push({ s: `${day(tx.date)} ${tx.description}` })
    lines.push({ s: "LONDON", size: 7.5 })
    lines.push({ s: `Will appear on your ${dmy(statement.periodEnd).replace(/^0/, "")} statement as`, size: 7.5 })
    lines.push({ s: tx.description, size: 7.5 })
    lines.push({ s: amount, x: 480 })
    lines.push({ s: String(73000 + i * 37), size: 7 })
    lines.push({ s: "METHOD", size: 7 })
    lines.push({ s: tx.type === "Payment" ? "Bank transfer" : "Contactless", size: 7 })
    if (tx.fx) {
      lines.push({ s: "FOREIGN TRANSACTION DETAILS", size: 7 })
      const original = Math.abs(tx.fx.amount).toFixed(2).replace(".", ",")
      lines.push({ s: `Original Amount ${original} ${CURRENCY_NAMES[tx.fx.currency] ?? tx.fx.currency}`, size: 7 })
      lines.push({ s: `Exchange Rate ${(Math.abs(tx.fx.amount) / Math.abs(tx.amount)).toFixed(4)}`, size: 7 })
    }
  })

  const printed = opts.printedAt
  const footer = `${String(printed.getUTCDate()).padStart(2, "0")}/${String(printed.getUTCMonth() + 1).padStart(2, "0")}/${printed.getUTCFullYear()}, 18:02 American Express - Account Activity`
  const url = (n: number, of: number) =>
    `https://global.americanexpress.com/activity/search?from=${statement.periodStart}&to=${statement.periodEnd} ${n}/${of}`

  // Lay out lines over as many pages as needed.
  const perPage = 62
  const pageCount = Math.max(1, Math.ceil(lines.length / perPage))
  for (let p = 0; p < pageCount; p++) {
    const page = doc.addPage(A4)
    let y = 800
    for (const line of lines.slice(p * perPage, (p + 1) * perPage)) {
      text(page, font, line.s, line.x ?? 40, y, line.size ?? 9)
      y -= 12
    }
    text(page, font, footer, 40, 30, 7)
    text(page, font, url(p + 1, pageCount), 40, 20, 7)
  }
  return doc.save()
}

// ---------------------------------------------------------------------------
// A generic bank (no hand-written parser): read by AI
// ---------------------------------------------------------------------------

export interface GenericOptions {
  institution: string
  holder: string
  accountId: string
  currency: string
}

export async function renderGeneric(statement: DemoStatement, opts: GenericOptions): Promise<Uint8Array> {
  const { doc, font, bold } = await newDoc()
  const money = (n: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: opts.currency }).format(n)
  const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`

  let page = doc.addPage(A4)
  let y = 800
  const header = () => {
    text(page, bold, opts.institution, 40, y, 14)
    text(page, font, `Account statement · ${opts.holder} · ${opts.accountId}`, 40, y - 18)
    text(page, font, `Period ${ddmmyyyy(statement.periodStart)} – ${ddmmyyyy(statement.periodEnd)}`, 40, y - 30)
    for (const [label, x] of [["Date", 40], ["Description", 110], ["Paid out", 350], ["Paid in", 420], ["Balance", 490]] as const) {
      text(page, bold, label, x, y - 56)
    }
    y -= 72
  }
  header()
  text(page, font, `Balance brought forward ${money(statement.openingBalance)}`, 110, y)
  y -= 16
  let balance = statement.openingBalance
  const rows: DemoTx[] = statement.transactions
  for (const tx of rows) {
    if (y < 60) {
      page = doc.addPage(A4)
      y = 800
      header()
    }
    balance = Math.round((balance + tx.amount) * 100) / 100
    text(page, font, ddmmyyyy(tx.date), 40, y)
    text(page, font, tx.description, 110, y)
    text(page, font, money(Math.abs(tx.amount)), tx.amount < 0 ? 350 : 420, y)
    text(page, font, money(balance), 490, y)
    y -= 14
  }
  text(page, bold, `Closing balance ${money(statement.closingBalance)}`, 110, y - 10)
  return doc.save()
}
