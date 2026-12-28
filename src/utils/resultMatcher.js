
const TRIPLET_RE = /\b\d{3}\s*-\s*\d{2}\s*-\s*\d{3}\b/g;

const ALL_RESULT_RE = /\ball\s+results?\b/i;
const DAY_GAMES_RE = /\bday\s+games?\b/i;
const NIGHT_GAMES_RE = /\bnight\s+games?\b/i;

const MIN_FINAL_RESULT_TRIPLETS = 3;

function normalizeForMatch(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘`]/g, "'")
    .replace(/[*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function analyzeFinalResultMessage(text) {
  if (typeof text !== 'string' || !text.trim()) {
    return null;
  }

  const normalized = normalizeForMatch(text);

  const triplets = normalized.match(TRIPLET_RE) ?? [];

  const hasAllResults = ALL_RESULT_RE.test(normalized);
  const hasDayGames = DAY_GAMES_RE.test(normalized);
  const hasNightGames = NIGHT_GAMES_RE.test(normalized);

  // Accept either ALL RESULTS or DAY + NIGHT sections.
  const hasResultHeading =
    hasAllResults || (hasDayGames && hasNightGames);

  const isFinalResult =
    hasResultHeading &&
    triplets.length >= MIN_FINAL_RESULT_TRIPLETS;

  if (!isFinalResult) {
    return null;
  }

  // Date is optional. Extract it only when available.
  const dateMatch = normalized.match(
    /\b(\d{1,2})\s*[\/.-]\s*(\d{1,2})\s*[\/.-]\s*(\d{2,4})\b/
  );

  let resultDate = null;
  let dateSortKey = 0;

  if (dateMatch) {
    const day = Number(dateMatch[1]);
    const month = Number(dateMatch[2]);
    let year = Number(dateMatch[3]);

    if (year < 100) year += 2000;

    const parsedDate = new Date(year, month - 1, day);

    if (
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= 31 &&
      year >= 2000 &&
      year <= 2100 &&
      parsedDate.getFullYear() === year &&
      parsedDate.getMonth() === month - 1 &&
      parsedDate.getDate() === day
    ) {
      resultDate = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
      dateSortKey = year * 10000 + month * 100 + day;
    }
  }

  return {
    date: resultDate,
    dateSortKey,
    tripletCount: triplets.length,
    hasAllResults,
    hasDayGames,
    hasNightGames,
  };
}

/**
 * Finds the latest matching final-result message.
 */
export function findLatestFinalResult(messages = []) {
  let best = null;

  for (const msg of messages) {
    const analysis = analyzeFinalResultMessage(msg?.text);

    if (!analysis) continue;

    const timestampMs = Date.parse(msg.timestamp) || 0;

    const isNewer =
      !best ||
      (analysis.dateSortKey > 0 &&
        (best.analysis.dateSortKey === 0 ||
          analysis.dateSortKey > best.analysis.dateSortKey)) ||
      (analysis.dateSortKey === best.analysis.dateSortKey &&
        timestampMs >= best.timestampMs);

    if (isNewer) {
      best = {
        message: msg,
        analysis,
        timestampMs,
      };
    }
  }

  if (!best) return null;

  return {
    ...best.message,
    resultDate: best.analysis.date,
  };
}
