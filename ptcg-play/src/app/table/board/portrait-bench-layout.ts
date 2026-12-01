const ASPECT_RATIO = 1.37;
const TOP_HAND_COUNT_SPACE = 28;
const MAX_BENCH_CAPACITY = 8;
export const MIN_BOARD_WIDTH = 260;
export const MIN_BOARD_HEIGHT = 300;


export function activeCardSize(width: number, height: number, scale: number): number {
  return (width <= 390 && height <= 600 ? 72 : 87) * scale;
}

/** Reserve both player areas by viewport, never by the number of cards in play. */
export function portraitBenchLayout(width: number, height: number, scale: number,
  capacities: number[], normalHandSpace: number) {
  const activeSize = activeCardSize(width, height, scale);
  const activeHeight = activeSize * ASPECT_RATIO;
  if (height < 464) {
    return shortBoardLayout(width, height, scale, capacities, normalHandSpace);
  }
  // Give the height reclaimed by compact Active cards to the visible hand.
  const minimumHandSpace = 74 + 2 * (87 * scale * ASPECT_RATIO - activeHeight);
  const overhead = (rows: number, gap: number) => 12 + (rows - 1) * gap;
  // The opponent has one 44px rail; our bench has Prizes and Discard rails.
  const widthLimit = (columns: number, gap: number, own = false) =>
    (width - (own ? 116 : 72) - (columns - 1) * gap) / columns;
  let playerGap = 8;
  let boardGap = 8;
  let handSpace = normalHandSpace;
  let ownMinimum = 64 * scale;
  let bottomColumns = Math.ceil(capacities[1] / 2);
  let bottomRows = 2;
  const minimumTopHeight = () => TOP_HAND_COUNT_SPACE + activeHeight + playerGap + overhead(1, 4) + 54 * scale * ASPECT_RATIO;
  const minimumBottomHeight = () => activeHeight + playerGap + overhead(bottomRows, 6)
    + ownMinimum * bottomRows * ASPECT_RATIO;
  const fieldsHeight = () => height - 4 - handSpace - boardGap;

  if (fieldsHeight() < minimumTopHeight() + minimumBottomHeight()) {
    ownMinimum = 60 * scale;
    playerGap = 4;
    boardGap = 2;
  }
  if (fieldsHeight() < minimumTopHeight() + minimumBottomHeight() && handSpace > minimumHandSpace) {
    handSpace = Math.max(minimumHandSpace, height - 4 - boardGap - minimumTopHeight() - minimumBottomHeight());
  }
  const smallestTopHeight = TOP_HAND_COUNT_SPACE + activeHeight + playerGap + overhead(1, 4) + 33 * scale * ASPECT_RATIO;
  if (fieldsHeight() < smallestTopHeight + minimumBottomHeight()) {
    const fittedSize = (fieldsHeight() - smallestTopHeight - activeHeight - playerGap - overhead(2, 6)) / (2 * ASPECT_RATIO);
    // Compact native screens (including the SE) retain more legible cards in
    // two rows than an eight-card fallback row beside both pile buttons.
    if (fittedSize >= 36 * scale) {
      ownMinimum = fittedSize;
    } else {
      // Very short embedded phones retain full-size Active cards and controls.
      // Reserve the same one-row budget for either bench capacity.
      bottomColumns = capacities[1];
      bottomRows = 1;
      ownMinimum = Math.min(64 * scale, widthLimit(8, 6, true));
    }
  }

  // Aim for the midpoint, leaving enough room for our two bench rows. The
  // constraint uses a fixed card size, so 5 -> 8 capacity cannot move Actives.
  let topFieldHeight = Math.min(fieldsHeight() / 2, fieldsHeight() - minimumBottomHeight());
  if (bottomRows === 1) {
    const topWithCount = TOP_HAND_COUNT_SPACE + activeHeight + playerGap + overhead(1, 4) + ownMinimum * ASPECT_RATIO;
    topFieldHeight = Math.min(fieldsHeight() - minimumBottomHeight(), Math.max(topFieldHeight, topWithCount));
  }
  const bottomFieldHeight = fieldsHeight() - topFieldHeight;
  const bottomSize = Math.min(69 * scale, widthLimit(bottomColumns, 6, true),
    (bottomFieldHeight - activeHeight - playerGap - overhead(bottomRows, 6)) / (bottomRows * ASPECT_RATIO));
  const topSizeFor = (columns: number) => {
    const rows = Math.ceil(capacities[0] / columns);
    return Math.min(bottomSize, widthLimit(columns, 4),
      (topFieldHeight - TOP_HAND_COUNT_SPACE - activeHeight - playerGap - overhead(rows, 4)) / (rows * ASPECT_RATIO));
  };
  let topColumns = capacities[0];
  let topSize = topSizeFor(topColumns);
  const alternateColumns = Math.ceil(capacities[0] / 2);
  const alternateSize = topSizeFor(alternateColumns);
  if (alternateSize >= topSize + 4 * scale) {
    topColumns = alternateColumns;
    topSize = alternateSize;
  }
  if (topSize < Math.min(32 * scale, widthLimit(MAX_BENCH_CAPACITY, 6, true))) {
    return shortBoardLayout(width, height, scale, capacities, normalHandSpace);
  }
  return { activeSize, topColumns, bottomColumns, topSize, bottomSize, handSpace, playerGap, boardGap, topFieldHeight };
}


// Keep both Actives on the same center line, with room for both benches and
// the hand. Reserve space using the largest bench supported by the game.
function shortBoardLayout(width: number, height: number, scale: number, capacities: number[], normalHandSpace: number) {
  const handSpace = Math.min(normalHandSpace, 74);
  const playerGap = 4;
  const boardGap = 4;
  const fieldHeight = (height - 4 - handSpace - boardGap - TOP_HAND_COUNT_SPACE) / 2;
  const cardHeight = fieldHeight - playerGap - 12;
  const activeSize = Math.min(activeCardSize(width, height, scale), cardHeight * 0.56 / ASPECT_RATIO);
  const benchSize = (rows: number) => {
    const columns = MAX_BENCH_CAPACITY / rows;
    return Math.min(69 * scale, (width - 116 - (columns - 1) * 6) / columns,
      (cardHeight - activeSize * ASPECT_RATIO - (rows - 1) * 6) / (rows * ASPECT_RATIO));
  };
  const oneRow = benchSize(1);
  const twoRows = benchSize(2);
  const rows = twoRows > oneRow + 4 * scale ? 2 : 1;
  const size = rows === 1 ? oneRow : twoRows;
  const [topColumns, bottomColumns] = capacities.map(capacity => Math.ceil(capacity / rows));
  return { activeSize, topColumns, bottomColumns, topSize: size, bottomSize: size,
    handSpace, playerGap, boardGap, topFieldHeight: fieldHeight + TOP_HAND_COUNT_SPACE };
}

/** Fit two Bench rows above the counter tray in the portrait attack view. */
export function phantomBenchLayout(width: number, height: number, scale: number, capacities: number[]) {
  const [topColumns, bottomColumns] = capacities.map(capacity => Math.ceil(capacity / 2));
  const topRows = Math.min(capacities[0], 2);
  const bottomRows = 2;
  const instructionGap = Math.min(86, Math.max(68, width * .145));
  const topGaps = (topRows - 1) * 4;
  const bottomGaps = instructionGap;
  const playerGap = 6;
  const boardGap = 6;
  const handSpace = 8;
  const available = height - 4 - handSpace - TOP_HAND_COUNT_SPACE - 24 - topGaps - bottomGaps - 2 * playerGap - boardGap;
  const activeSize = Math.min(114 * scale, width * .23, available * .42 / (2 * ASPECT_RATIO));
  const activeHeight = activeSize * ASPECT_RATIO;
  const size = Math.min(112 * scale, (available - 2 * activeHeight) / ((topRows + bottomRows) * ASPECT_RATIO),
    (width - 112 - (topColumns - 1) * 4) / topColumns,
    (width - 112 - (bottomColumns - 1) * 6) / bottomColumns);
  const topFieldHeight = TOP_HAND_COUNT_SPACE + activeHeight + playerGap + topRows * size * ASPECT_RATIO + topGaps + 12;
  return { activeSize, topColumns, bottomColumns, topSize: size, bottomSize: size,
    handSpace, playerGap, boardGap, topFieldHeight, instructionGap };
}
