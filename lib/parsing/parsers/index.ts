import type { StatementParser } from "../types"
import { amexUkActivityParser } from "./amex-uk-activity"
import { chaseUkParser } from "./chase-uk"

export const PARSERS: readonly StatementParser[] = [chaseUkParser, amexUkActivityParser]

export function getParser(id: string | null | undefined): StatementParser | undefined {
  return PARSERS.find((p) => p.id === id)
}

/**
 * The parser for this account's bank if the text looks like its format,
 * otherwise any parser that recognises the text (people upload the wrong
 * file to the wrong account more often than you'd think).
 */
export function pickParser(text: string, preferredId: string | null | undefined): StatementParser | undefined {
  const preferred = getParser(preferredId)
  if (preferred?.detect(text)) return preferred
  return PARSERS.find((p) => p.detect(text))
}
