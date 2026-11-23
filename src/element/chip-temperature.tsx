import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Line } from "react-chartjs-2";
import HttpApi from "../api/http.ts";
import DeviceEvent from "../api/types/device.ts";
import { SensorEvent } from "../api/types/ws-event.ts";
import { CHART_COLORS, indexTooltip, lineChartBase, timeAxis } from "../chart-setup.ts";

const BUCKET_S = 300;

type ChipTemperatureProperties = {
  api: HttpApi;
  device: DeviceEvent;
  latestSensorEvent: SensorEvent | null;
};

type Point = { time: number; value: number | null; count: number };

function fmtTime(unix: number): string {
  return new Date(unix * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** Adds a live reading to the last 5-minute bucket (or opens a new one). */
function upsert(points: Point[], time: number, value: number): Point[] {
  const bucket = Math.floor(time / BUCKET_S) * BUCKET_S;
  const last = points.at(-1);
  if (last && last.time === bucket) {
    const count = last.count + 1;
    const avg = last.value == null || last.count === 0 ? value : (last.value * last.count + value) / count;
    return [...points.slice(0, -1), { time: bucket, value: avg, count }];
  }
  if (!last || bucket > last.time) {
    return [...points, { time: bucket, value, count: 1 }];
  }
  return points;
}

/**
 * ESP32 chip temperature (Tasmota SetOption146 1) for the last 24 h. Mounted by the device
 * page while the chart toggle in the config button line is on (devices reporting it; mount
 * with key={device.id}). Reads the device's chip_temperature series (kept 24 h). The current
 * value lives in the hardware popup.
 */
export default function ChipTemperature({ api, device, latestSensorEvent }: ChipTemperatureProperties) {
  const { t } = useTranslation();
  const chip = device.series.find(s => s.kind === "chip_temperature");
  const [points, setPoints] = useState<Point[] | undefined>(chip ? undefined : []);

  useEffect(() => {
    if (!chip) return;
    api.seriesChart(device.id, "24h", "5m", undefined, [chip.id]).then(chart => {
      // every step of the range (empty ones break the line), labelled with its start
      const byTime = new Map((chart.series[chip.id] ?? []).map(p => [p.time, p]));
      const points: Point[] = [];
      for (let time = chart.from; time < chart.to; time += chart.step || BUCKET_S) {
        const p = byTime.get(time);
        points.push({ time, value: p?.avg ?? null, count: p?.count ?? 0 });
      }
      setPoints(points);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chip?.id]);

  useEffect(() => {
    const e = latestSensorEvent;
    const value = chip ? e?.values[chip.id] : undefined;
    if (!e || e.deviceId !== device.id || value == null) return;
    setPoints(prev => prev ? upsert(prev, e.time, value) : prev);
  }, [latestSensorEvent]);

  return (
    <div className="row mb-3">
      <h5 className="text-secondary">
        <i className="fa fa-microchip me-2"></i>{t("devicePage.chipTemperatureChart")}
      </h5>
      {points === undefined
        ? <div className="text-center py-4"><div className="spinner-border spinner-border-sm" role="status"></div></div>
        : <ChartChipTemperature points={points} label={t("devicePage.chipTemperature")} />}
    </div>
  );
}

function ChartChipTemperature({ points, label }: { points: Point[]; label: string }) {
  const data = {
    labels: points.map(p => fmtTime(p.time)),
    datasets: [
      {
        label: `${label}, °C`,
        borderColor: CHART_COLORS.chip.border,
        backgroundColor: CHART_COLORS.chip.background,
        fill: true,
        tension: 0.3,
        pointRadius: 0,
        spanGaps: false,
        data: points.map(p => (p.value != null ? +p.value.toFixed(1) : null)),
      },
    ],
  };
  const options = {
    ...lineChartBase,
    plugins: { tooltip: indexTooltip },
    scales: {
      x: timeAxis,
      y: { title: { display: true, text: "°C" } },
    },
  };

  return <Line data={data} options={options} />;
}
