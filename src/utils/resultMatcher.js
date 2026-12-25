const DATE_RE = /\b(\d{1,2})\s*[\/.-]\s*(\d{1,2})\s*[\/.-]\s*(\d{2,4})\b/;
const TRIPLET_RE = /\b\d{3}\s*-\s*\d{2}\s*-\s*\d{3}\b/g;
const ALL_RESULT_RE = /\ball\s+result'?s?\b/i;
const DAY_GAMES_RE = /\bday\s+game'?s?\b/i;
const NIGHT_GAMES_RE = /\bnight\s+game'?s?\b/i;
const MIN_FINAL_RESULT_TRIPLETS = 6;

function normalizeForMatch(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘`]/g, "'")
    .replace(/[*_~]/g, '');
}

function extractResultDate(text) {
  const match = normalizeForMatch(text).match(DATE_RE);
  if (!match) {
    return null;
  }

  const day = Number(match[1]);
  const month = Number(match[2]);
  let year = Number(match[3]);
  if (year < 100) {
    year += 2000;
  }

  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 2000 || year > 2100) {
    return null;
  }

  const dd = String(day).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  return {
    display: `${dd}/${mm}/${year}`,
    sortKey: year * 10000 + month * 100 + day,
  };
}

export function analyzeFinalResultMessage(text) {
  if (typeof text !== 'string' || text.trim().length === 0) {
    return null;
  }

  const normalized = normalizeForMatch(text);
  const dateInfo = extractResultDate(normalized);
  if (!dateInfo) {
    return null;
  }

  const triplets = normalized.match(TRIPLET_RE) ?? [];
  const hasAllResults = ALL_RESULT_RE.test(normalized);
  const hasDayGames = DAY_GAMES_RE.test(normalized);
  const hasNightGames = NIGHT_GAMES_RE.test(normalized);

  const hasSectionHeaders = hasAllResults || (hasDayGames && hasNightGames);
  const isFinalResult =
    triplets.length >= MIN_FINAL_RESULT_TRIPLETS && hasSectionHeaders;

  if (!isFinalResult) {
    return null;
  }

  return {
    date: dateInfo.display,
    dateSortKey: dateInfo.sortKey,
    tripletCount: triplets.length,
    hasAllResults,
    hasDayGames,
    hasNightGames,
  };
}

/**
 * Given chronologically sorted messages, returns the latest final-result message
 * (with `resultDate` attached), or null if none matches the pattern.
 */
export function findLatestFinalResult(messages = []) {
  let best = null;

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    const analysis = analyzeFinalResultMessage(msg?.text);
    if (!analysis) {
      continue;
    }

    const msgTimestampMs = Date.parse(msg.timestamp) || 0;
    const isNewer =
      !best ||
      analysis.dateSortKey > best.analysis.dateSortKey ||
      (analysis.dateSortKey === best.analysis.dateSortKey &&
        (analysis.tripletCount > best.analysis.tripletCount ||
          (analysis.tripletCount === best.analysis.tripletCount &&
            msgTimestampMs >= best.timestampMs)));

    if (isNewer) {
      best = {
        message: msg,
        analysis,
        timestampMs: msgTimestampMs,
      };
    }
  }

  if (!best) {
    return null;
  }

  return {
    ...best.message,
    resultDate: best.analysis.date,
  };
}
