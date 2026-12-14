/**
 * Quick Search Utility Functions
 * Pure functions for Bible reference autocomplete logic
 */

export interface Book {
  id: number
  translation_id: number
  book_number: number
  name: string
  abbreviation: string
  testament: string
}

export interface AutocompleteResult {
  suggestion: string
  matchedBook?: Book
  chapter?: number
  verse?: number
  stage: "book" | "chapter" | "verse" | "complete" | "none"
}

/**
 * Convert number to Roman numeral for numbered books
 */
export function numberToRoman(num: number): string {
  if (num === 1) return "I"
  if (num === 2) return "II"
  if (num === 3) return "III"
  return String(num)
}

/**
 * Normalize input: convert leading numbers to Roman numerals for matching
 * Examples: "1 S" -> "I S", "2 C" -> "II C", "3 J" -> "III J"
 */
export function normalizeInput(input: string): string {
  const trimmed = input.trim()
  const leadingNumberMatch = trimmed.match(/^(\d+)\s*(.*)$/)

  if (leadingNumberMatch) {
    const num = parseInt(leadingNumberMatch[1])
    const rest = leadingNumberMatch[2]
    return numberToRoman(num) + (rest ? " " + rest : "")
  }

  return trimmed
}

/**
 * Strip diacritics/accents for accent-insensitive comparison (e.g. "Génesis" -> "Genesis")
 */
export function stripAccents(str: string): string {
  return str.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
}

/**
 * Convert leading Roman numeral prefix ("I ", "II ", "III ") back to Arabic ("1 ", "2 ", "3 ")
 * so translations whose book names use Arabic digits (e.g. "1 Juan", "1 Samuel") also match.
 */
function romanToArabicPrefix(str: string): string {
  return str
    .replace(/^iii(?=\s|$)/i, "3")
    .replace(/^ii(?=\s|$)/i, "2")
    .replace(/^i(?=\s|$)/i, "1")
}

/**
 * Find matching book by name or abbreviation (case & accent insensitive, Roman/Arabic numbered book aware)
 */
export function findMatchingBook(bookInput: string, books: Book[]): Book | undefined {
  const normalized = bookInput.toLowerCase()

  // 1. Exact lowercase prefix match (original behavior)
  const exact = books.find(
    b =>
      b.name.toLowerCase().startsWith(normalized) ||
      b.abbreviation.toLowerCase().startsWith(normalized)
  )
  if (exact) return exact

  // 2. Accent-insensitive or Arabic-numbered prefix match (e.g. "genesis" -> "Génesis", "I juan" -> "1 Juan")
  const normStripped = stripAccents(normalized)
  const arabicVariant = romanToArabicPrefix(normalized)
  const arabicStripped = stripAccents(arabicVariant)
  const arabicNoSpace = arabicStripped.replace(/^(\d+)\s+/, "$1")

  return books.find(b => {
    const nameLower = b.name.toLowerCase()
    const nameStripped = stripAccents(nameLower)
    const abbrLower = b.abbreviation.toLowerCase()
    const abbrStripped = stripAccents(abbrLower)

    return (
      nameStripped.startsWith(normStripped) ||
      nameLower.startsWith(arabicVariant) ||
      nameStripped.startsWith(arabicStripped) ||
      abbrStripped.startsWith(normStripped) ||
      abbrStripped.startsWith(arabicNoSpace)
    )
  })
}

/**
 * Parse Bible reference input and return autocomplete suggestion
 */
export function getAutocompleteSuggestion(
  input: string,
  books: Book[]
): AutocompleteResult {
  const trimmed = input.trim()

  if (!trimmed) {
    return { suggestion: "", stage: "none" }
  }

  const normalizedInput = normalizeInput(trimmed)

  // Check if it's just a number (for numbered books like "1", "2", "3")
  if (/^\d+$/.test(trimmed)) {
    const matchingBook =
      books.find(b => b.name.startsWith(normalizedInput + " ")) ??
      books.find(b => b.name.startsWith(trimmed + " "))

    if (matchingBook) {
      const prefixUsed = matchingBook.name.startsWith(normalizedInput + " ")
        ? normalizedInput
        : trimmed
      const remainder = matchingBook.name.slice(prefixUsed.length)
      return {
        suggestion: prefixUsed + remainder + " 1:1",
        matchedBook: matchingBook,
        chapter: 1,
        verse: 1,
        stage: "book"
      }
    }
  }

  // Parse: "NumberedBook Chapter:Verse" or "BookName Chapter:Verse"
  // Match patterns like: "I J", "I John", "John", "John 3", "John 3:16", "Génesis 1:1", "1 Juan 1:9"
  const match = normalizedInput.match(/^([IVX]+\s+[\p{L}]+|[IVX]+\s+[\p{L}\s]+|[\p{L}\s]+?)\s*(\d+)?:?(\d+)?$/u)

  if (!match) {
    return { suggestion: "", stage: "none" }
  }

  const bookInput = match[1].trim()
  const chapterNum = match[2]
  const verseNum = match[3]

  const matchingBook = findMatchingBook(bookInput, books)

  if (!matchingBook) {
    return { suggestion: "", stage: "none" }
  }

  // Stage 1: Autocomplete book name + suggest 1:1
  if (!chapterNum) {
    return {
      suggestion: matchingBook.name + " 1:1",
      matchedBook: matchingBook,
      chapter: 1,
      verse: 1,
      stage: "book"
    }
  }

  const chapter = parseInt(chapterNum)

  // Stage 2: Suggest colon after chapter
  if (!verseNum && !trimmed.includes(':')) {
    return {
      suggestion: trimmed + ":1",
      matchedBook: matchingBook,
      chapter,
      verse: 1,
      stage: "chapter"
    }
  }

  // Stage 3: Has colon but no verse number yet
  if (!verseNum && trimmed.includes(':')) {
    return {
      suggestion: "",
      matchedBook: matchingBook,
      chapter,
      stage: "verse"
    }
  }

  // Stage 4: Complete reference
  if (verseNum) {
    const verse = parseInt(verseNum)
    return {
      suggestion: "",
      matchedBook: matchingBook,
      chapter,
      verse,
      stage: "complete"
    }
  }

  return { suggestion: "", stage: "none" }
}

/**
 * Determine what should happen when Tab/Arrow-Right is pressed
 */
export function getTabNavigationResult(
  currentInput: string,
  currentSuggestion: string
): string {
  if (!currentSuggestion || currentSuggestion === currentInput) {
    return currentInput
  }

  const trimmed = currentInput.trim()
  const suggestionTrimmed = currentSuggestion.trim()

  // Extract the full book name from the suggestion
  const bookNameMatch = suggestionTrimmed.match(/^(((?:[IVX]+|\d+)\s+)?[\p{L}\s]+)\s+\d+:\d+$/u)

  if (bookNameMatch) {
    const fullBookName = bookNameMatch[1]

    // Check if current input matches the COMPLETE book name
    const currentIsCompleteBookName =
      trimmed === fullBookName + " " || trimmed === fullBookName

    // Check if current input has a chapter number
    const escapedBook = fullBookName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const escapedStrippedBook = stripAccents(fullBookName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const hasChapter =
      (new RegExp(`^${escapedBook}\\s+\\d+`, 'iu').test(trimmed) ||
        new RegExp(`^${escapedStrippedBook}\\s+\\d+`, 'iu').test(stripAccents(trimmed))) &&
      !trimmed.includes(':')

    // Stage 1: Still typing book name -> advance to complete book name
    if (!currentIsCompleteBookName && !hasChapter) {
      return fullBookName + " "
    }

    // Stage 2: Has chapter -> advance to chapter with colon
    if (hasChapter) {
      const chapterMatch = suggestionTrimmed.match(/^(((?:[IVX]+|\d+)\s+)?[\p{L}\s]+\s+\d+):\d+$/u)
      if (chapterMatch) {
        return chapterMatch[1] + ":"
      }
    }
  }

  // Default: accept full suggestion
  return currentSuggestion
}

/**
 * Canonical 66-book chapter counts so the stepped Chapter picker can suggest
 * valid chapters immediately without extra backend round-trips.
 */
export const CANONICAL_BOOK_CHAPTER_COUNTS: Record<number, number> = {
  1: 50, 2: 40, 3: 27, 4: 36, 5: 34, 6: 24, 7: 21, 8: 4, 9: 31, 10: 24,
  11: 22, 12: 25, 13: 29, 14: 36, 15: 10, 16: 13, 17: 10, 18: 42, 19: 150, 20: 31,
  21: 12, 22: 8, 23: 66, 24: 52, 25: 5, 26: 48, 27: 12, 28: 14, 29: 3, 30: 9,
  31: 1, 32: 4, 33: 7, 34: 3, 35: 3, 36: 3, 37: 2, 38: 14, 39: 4,
  40: 28, 41: 16, 42: 24, 43: 21, 44: 28, 45: 16, 46: 16, 47: 13, 48: 6, 49: 6,
  50: 4, 51: 4, 52: 5, 53: 3, 54: 6, 55: 4, 56: 3, 57: 1, 58: 13, 59: 5,
  60: 5, 61: 3, 62: 5, 63: 1, 64: 1, 65: 1, 66: 22,
}

export function getBookChapterCount(bookNumber?: number): number {
  if (!bookNumber) return 150
  return CANONICAL_BOOK_CHAPTER_COUNTS[bookNumber] ?? 150
}

function buildInputVariants(raw: string): string[] {
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed) return []
  const variants = new Set<string>()
  const add = (v: string) => {
    const clean = v.trim().toLowerCase()
    if (!clean) return
    variants.add(clean)
    variants.add(stripAccents(clean))
  }
  add(trimmed)
  const romNorm = normalizeInput(trimmed)
  add(romNorm)
  const romNoSpace = romNorm.replace(/^([ivx]+)\s+/i, "$1")
  add(romNoSpace)
  const arabic = romanToArabicPrefix(romNorm)
  add(arabic)
  add(arabic.replace(/^(\d+)\s+/, "$1"))
  return Array.from(variants)
}

/**
 * Find ranked matching Bible books (case- & accent-insensitive, Roman/Arabic aware)
 * for non-interrupting book selection dropdowns.
 */
export function findMatchingBooks(
  bookInput: string,
  books: Book[],
  limit = 10
): Book[] {
  if (!books.length) return []
  const variants = buildInputVariants(bookInput)
  if (variants.length === 0) return books.slice(0, limit)

  const exactMatches: Book[] = []
  const namePrefixMatches: Book[] = []
  const abbrPrefixMatches: Book[] = []
  const seen = new Set<number>()

  for (const b of books) {
    const nameLower = b.name.toLowerCase()
    const nameStripped = stripAccents(nameLower)
    const abbrLower = b.abbreviation.toLowerCase()
    const abbrStripped = stripAccents(abbrLower)

    const isExact = variants.some(
      (v) =>
        nameLower === v ||
        nameStripped === v ||
        abbrLower === v ||
        abbrStripped === v
    )
    if (isExact) {
      if (!seen.has(b.book_number)) {
        seen.add(b.book_number)
        exactMatches.push(b)
      }
      continue
    }

    const isNamePrefix = variants.some(
      (v) => nameLower.startsWith(v) || nameStripped.startsWith(v)
    )
    if (isNamePrefix) {
      if (!seen.has(b.book_number)) {
        seen.add(b.book_number)
        namePrefixMatches.push(b)
      }
      continue
    }

    const isAbbrPrefix = variants.some(
      (v) => abbrLower.startsWith(v) || abbrStripped.startsWith(v)
    )
    if (isAbbrPrefix && !seen.has(b.book_number)) {
      seen.add(b.book_number)
      abbrPrefixMatches.push(b)
    }
  }

  return [...exactMatches, ...namePrefixMatches, ...abbrPrefixMatches].slice(0, limit)
}

/**
 * Wait before showing an inline auto-complete ghost string so 1–2 letter prefixes
 * like "N" or "Ne" never visually cut the user off before they type e.g. "Neh"
 * or a known abbreviation like "Ps" / "Jn".
 */
export function shouldOfferInlineBookSuggestion(
  bookInput: string,
  books: Book[]
): boolean {
  const trimmed = bookInput.trim()
  if (!trimmed) return false

  const variants = buildInputVariants(trimmed)
  const hasExactBookOrAbbr = books.some((b) => {
    const nameLower = b.name.toLowerCase()
    const nameStripped = stripAccents(nameLower)
    const abbrLower = b.abbreviation.toLowerCase()
    const abbrStripped = stripAccents(abbrLower)
    return variants.some(
      (v) =>
        abbrLower === v ||
        abbrStripped === v ||
        nameLower === v ||
        nameStripped === v
    )
  })
  if (hasExactBookOrAbbr) return true

  return trimmed.length >= 3 && findMatchingBooks(trimmed, books, 1).length > 0
}

/**
 * Parse a complete typed/pasted reference (e.g. "Nehemiah 12:27", "John 3:16", "1 Cor 13")
 * for direct jump on Enter.
 */
export function parseFullReferenceInput(
  input: string,
  books: Book[]
): { book: Book; chapter: number; verse?: number } | null {
  const trimmed = input.trim()
  if (!trimmed || !books.length) return null

  const normalized = normalizeInput(trimmed)
  const match = normalized.match(
    /^([IVX]+\s+[\p{L}\s]+?|[\p{L}\s]+?)\s+(\d+)(?::(\d+))?$/u
  )
  if (!match) return null

  const bookPart = match[1].trim()
  const chapterNum = Number.parseInt(match[2], 10)
  const verseNum = match[3] ? Number.parseInt(match[3], 10) : undefined
  if (!Number.isFinite(chapterNum) || chapterNum < 1) return null

  const ranked = findMatchingBooks(bookPart, books, 1)
  const book = ranked[0]
  if (!book) return null

  return {
    book,
    chapter: chapterNum,
    verse: Number.isFinite(verseNum) && (verseNum ?? 0) >= 1 ? verseNum : undefined,
  }
}
