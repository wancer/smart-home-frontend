import {
  Chart as ChartJS,
  BarController,
  BarElement,
  CategoryScale,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Title,
  Tooltip,
} from "chart.js";

// Every Chart.js component the app uses, registered once (import this module before drawing a chart).
ChartJS.register(
  BarController,
  BarElement,
  CategoryScale,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Title,
  Tooltip,
);

export type ChartColor = { border: string; background: string };

export const CHART_COLORS: Record<string, ChartColor> = {
  power:         { border: "#ef4444", background: "rgba(239,68,68,0.15)" },
  powerConsumed: { border: "#7c3aed", background: "rgba(124,58,237,0.7)" },
  current:       { border: "#f43f5e", background: "rgba(244,63,94,0.15)" },
  voltage:       { border: "#64748b", background: "rgba(100,116,139,0.15)" },
  temperature:   { border: "#f97316", background: "rgba(249,115,22,0.15)" },
  humidity:      { border: "#06b6d4", background: "rgba(6,182,212,0.1)" },
  co2:           { border: "#3b82f6", background: "rgba(59,130,246,0.15)" },
  pressure:      { border: "#84cc16", background: "rgba(132,204,22,0.15)" },
  gasRatio:      { border: "#14b8a6", background: "rgba(20,184,166,0.15)" },
  illuminance:   { border: "#f59e0b", background: "rgba(245,158,11,0.15)" },
  colorTemp:     { border: "#a855f7", background: "rgba(168,85,247,0.15)" },
  dcPower:       { border: "#eab308", background: "rgba(234,179,8,0.15)" },
  dcCurrent:     { border: "#6366f1", background: "rgba(99,102,241,0.15)" },
  dcVoltage:     { border: "#ec4899", background: "rgba(236,72,153,0.15)" },
  apparentPower: { border: "#fb7185", background: "rgba(251,113,133,0.15)" },
  reactivePower: { border: "#c084fc", background: "rgba(192,132,252,0.15)" },
  powerFactor:   { border: "#0ea5e9", background: "rgba(14,165,233,0.15)" },
  dewPoint:      { border: "#0d9488", background: "rgba(13,148,136,0.15)" },
  dcBusVoltage:  { border: "#db2777", background: "rgba(219,39,119,0.15)" },
  dcShuntVoltage:{ border: "#be185d", background: "rgba(190,24,93,0.15)" },
  colorRed:      { border: "#dc2626", background: "rgba(220,38,38,0.15)" },
  colorGreen:    { border: "#16a34a", background: "rgba(22,163,74,0.15)" },
  colorBlue:     { border: "#2563eb", background: "rgba(37,99,235,0.15)" },
  colorClear:    { border: "#94a3b8", background: "rgba(148,163,184,0.15)" },
  leak:          { border: "#0284c7", background: "rgba(2,132,199,0.25)" },
  contact:       { border: "#9333ea", background: "rgba(147,51,234,0.2)" },
  battery:       { border: "#65a30d", background: "rgba(101,163,13,0.15)" },
  batteryVoltage:{ border: "#4d7c0f", background: "rgba(77,124,15,0.15)" },
  chip:          { border: "#a855f7", background: "rgba(168,85,247,0.15)" },
  heap:          { border: "#0891b2", background: "rgba(8,145,178,0.15)" },
  berryHeap:     { border: "#d97706", background: "rgba(217,119,6,0.15)" },
  loadAvg:       { border: "#e11d48", background: "rgba(225,29,72,0.15)" },
  wifiSignal:    { border: "#2563eb", background: "rgba(37,99,235,0.15)" },
  wifiLinkCount: { border: "#7c3aed", background: "rgba(124,58,237,0.15)" },
  mqttCount:     { border: "#059669", background: "rgba(5,150,105,0.15)" },
  raw:           { border: "#78716c", background: "rgba(120,113,108,0.15)" },
  online:        { border: "#22c55e", background: "rgba(34,197,94,0.25)" },
};

/** Tooltip listing every series at the hovered x position. */
export const indexTooltip = { mode: "index" as const, intersect: false };

/** Common options of the time-series line charts: no animation (they update live), hover by x. */
export const lineChartBase = {
  responsive: true,
  animation: { duration: 0 },
  interaction: indexTooltip,
};

export const timeAxis = {
  ticks: {
    maxTicksLimit: 12,
    maxRotation: 0,
  },
};
