/**
 * The colours of the diagrams by day and by night. A picture knows nothing of the page that it stands on, so here are
 * the site's own (ui/style/tokens.css) once more: as they look on paper, where half of them let it through.
 */
export interface Palette {
  isNight: boolean;
  paper: string;
  fill: string;
  fill2: string;
  line2: string;
  ink: string;
  ink2: string;
  ink3: string;
  /** What becomes of a hue as the ground of words, and where it says something by itself: its lightness and its chroma. */
  tile: string;
  strong: string;
  /** The hues where only their colour tells the parts of a chart apart: each has a lightness and a chroma of its own. */
  series: string[];
  /** From little to much, */
  ramp: string[];
  /** and from the one end over nothing to the other. */
  diverging: string[];
}

export const DAY: Palette = {
  isNight: false,
  paper: "#ffffff",
  fill: "#f3f2f2",
  fill2: "#e8e8e8",
  line2: "#d2d1d1",
  ink: "#1c1b18",
  ink2: "#615f58",
  ink3: "#8d8b83",
  tile: "0.925 0.045",
  strong: "0.53 0.13",
  series: ["#1371c9", "#b98a02", "#b85594", "#01834a", "#7a51af", "#b63a40", "#069499", "#d17017"],
  ramp: ["#e7f1fe", "#bfdafc", "#86b8f3", "#5198e9", "#1e74ca", "#095397", "#0b3662"],
  diverging: ["#972527", "#d15c56", "#f3aca5", "#efeeec", "#9ac5f7", "#3d88da", "#06559d"],
};
export const NIGHT: Palette = {
  isNight: true,
  paper: "#1e1e1c",
  fill: "#2e2e2c",
  fill2: "#3b3b3a",
  line2: "#50504e",
  ink: "#eeede8",
  ink2: "#aeaca4",
  ink3: "#827f77",
  tile: "0.33 0.055",
  strong: "0.77 0.115",
  series: ["#5497e3", "#c49312", "#c964a3", "#3eb774", "#a57dde", "#d76364", "#06b0b6", "#da7f37"],
  ramp: ["#1a2737", "#1e3c5e", "#22548a", "#2f70b8", "#4e92df", "#83b8f6", "#c3defe"],
  diverging: ["#f5968f", "#d15c56", "#853532", "#3b3b3a", "#255488", "#4489d5", "#83b8f6"],
};

/** For what comes in several colours, in the order of `series`. Two that follow each other are easy to tell apart. */
const HUES = [253, 84, 344, 155, 302, 22, 199, 55];
const RED = 5;

/** The colours for the parts of a chart. After the eight come paler ones, so that not two parts have the same. */
export const coloursOf = ({ series, isNight }: Palette): string[] => [
  ...series,
  ...HUES.map((hue) => `oklch(${isNight ? "0.5 0.08" : "0.78 0.08"} ${hue})`),
];

/** The colours by the names that Mermaid has for them. */
export function themeOf(palette: Palette): object {
  const { paper, fill, fill2, line2, ink, ink2, ink3 } = palette;
  const inHues = (lc: string) => [...HUES, ...HUES].map((hue) => `oklch(${lc} ${hue})`);
  const [tiles, strong] = [inHues(palette.tile), inHues(palette.strong)];
  return {
    background: paper,
    textColor: ink,
    titleColor: ink,
    lineColor: ink2,
    primaryColor: fill,
    primaryTextColor: ink,
    primaryBorderColor: ink3,
    secondaryColor: fill2,
    secondaryTextColor: ink,
    secondaryBorderColor: line2,
    tertiaryColor: paper,
    tertiaryBorderColor: line2,
    // Boxes, what goes around some of them, and notes
    mainBkg: fill,
    nodeBorder: ink3,
    clusterBkg: paper,
    clusterBorder: line2,
    noteBkgColor: fill2,
    noteTextColor: ink,
    noteBorderColor: line2,
    // Tables
    rowOdd: paper,
    rowEven: fill,
    erMarkerFill: paper,
    // Mind maps, timelines, and all else that tells its parts apart by their ground
    cScale: tiles,
    cScaleInv: strong,
    scaleLabelColor: ink,
    seriesColorArray: tiles,
    // Charts
    plotColorArray: coloursOf(palette),
    pieStrokeColor: paper,
    pieOuterStrokeColor: line2,
    pieOuterStrokeWidth: "1px",
    pieOpacity: 1,
    pieTitleTextSize: "16px",
    pieSectionTextSize: "14px",
    pieLegendTextSize: "14px",
    // Branches
    git: strong,
    gitInv: strong.map(() => ink),
    gitBranchLabel: strong.map(() => paper),
    // Plans
    sectionBkgColor: fill,
    altSectionBkgColor: paper,
    excludeBkgColor: fill,
    gridColor: line2,
    taskBkgColor: tiles[0],
    taskBorderColor: strong[0],
    activeTaskBkgColor: tiles[0],
    activeTaskBorderColor: strong[0],
    doneTaskBkgColor: fill2,
    doneTaskBorderColor: line2,
    critBkgColor: tiles[RED],
    critBorderColor: strong[RED],
    todayLineColor: strong[RED],
    ...Object.fromEntries(strong.map((_, i) => [`kanbanColumn${i}`, fill])),
    // What stands on several axes at once
    radar: { axisColor: line2, graticuleColor: line2, graticuleOpacity: 0, curveOpacity: 0.15, curveStrokeWidth: 2 },
    ...Object.fromEntries(palette.series.map((colour, i) => [`venn${i + 1}`, colour])),
    // The fields of a packet, and what stands for itself in a grammar
    packetStartByteColor: ink2,
    packetEndByteColor: ink2,
    packetBlockStrokeColor: line2,
    packetBlockFillColor: fill,
    railroad: { terminalFill: tiles[0], terminalStroke: strong[0] },
  };
}

/**
 * The colours that a text can name, as `var(--text)`: those that every page has (theming.md of the codesk-design skill),
 * so that a drawing looks the same in either place. A `soft` one is the ground for words, beside the `series` for a line.
 */
export function tokensOf({ paper, fill, fill2, line2, ink, ink2, ink3, tile, series, isNight }: Palette): string {
  const soft = HUES.map((hue) => `oklch(${tile} ${hue})`);
  const tokens = {
    bg: paper,
    surface: paper,
    "surface-2": fill,
    text: ink,
    "text-2": ink2,
    "text-3": ink3,
    border: fill2,
    "border-strong": line2,
    accent: series[0],
    "accent-text": isNight ? DAY.ink : paper,
    "accent-soft": soft[0],
    positive: series[3],
    negative: series[RED],
    warning: series[1],
    ...Object.fromEntries(
      series.flatMap((colour, i) => [
        [`series-${i + 1}`, colour],
        [`soft-${i + 1}`, soft[i]],
      ]),
    ),
  };
  return Object.entries(tokens)
    .map(([name, colour]) => `--${name}: ${colour};`)
    .join(" ");
}
