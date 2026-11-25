import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { SensorEvent, SeriesEvent, StateEvent } from "./api/types/ws-event.ts";
import DeviceEvent from "./api/types/device.ts";
import HttpApi, { HttpError } from "./api/http.ts";
import {DevicePage} from "./page/device-page.tsx"
import { useWebSocket } from "react-use-websocket/dist/lib/use-websocket"
import {BrowserRouter, Routes, Route, } from "react-router-dom";
import { Alert, Button, Container, Row, Spinner } from 'react-bootstrap';
import { useToasts } from "./element/use-toasts.tsx";
import { sortSeries } from "./kinds.ts";
import { SeriesChart, SeriesValues } from "./api/types/series.ts";

import Menu from "./page/menu.tsx";
import { DashboardPage } from "./page/dashboard.tsx";
import DevicesAdminPage from "./page/devices-admin-page.tsx";
import ReportPage from "./page/report-page.tsx";

/** Recent readings for the dashboard sparklines; all series, so the chart series can change. */
export type HistoryPoint = { time: number; values: SeriesValues };
export type HistoryMap = Record<number, HistoryPoint[] | undefined>;

const FIVE_MIN_S = 300;

/** A chart's points regrouped by time: one history point per time with every series' average. */
function historyPoints(chart: SeriesChart | undefined): HistoryPoint[] {
  const byTime = new Map<number, SeriesValues>();
  for (const [id, points] of Object.entries(chart?.series ?? {})) {
    for (const p of points) {
      const values = byTime.get(p.time) ?? {};
      values[Number(id)] = p.avg;
      byTime.set(p.time, values);
    }
  }
  return [...byTime.entries()].map(([time, values]) => ({ time, values })).sort((a, b) => a.time - b.time);
}

type AuthorizedUserAppProperties = {
  api: HttpApi;
};

export function AuthorizedUserApp({api}: AuthorizedUserAppProperties ) {
  const { t } = useTranslation();
  const [devices, setDevices] = useState<DeviceEvent[]>([]);
  const [historyMap, setHistoryMap] = useState<HistoryMap>({});
  const [isLoading, setLoading] = useState(true); // Loading state
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const { toast, toastNode } = useToasts();
  const [latestSensorEvent, setLatestSensorEvent] = useState<SensorEvent | null>(null);
  const [socketUrl] = useState(import.meta.env.VITE_API_URL +'/api/ws?jwt=' + api.token);
  const { lastMessage } = useWebSocket(
    socketUrl,
  );

  useEffect(() => {
    if (lastMessage !== null) {
      const parsed = JSON.parse(lastMessage.data);

      if (parsed.channel === 'sensor') {
        const exact = new SensorEvent(parsed.body);
        const device = devices[exact.deviceId];
        // Events can arrive before the device list has loaded, or for a device we don't know about.
        if (!device) return;

        device.state.values = exact.values;
        device.state.last = exact.time;
        device.state.deviceTime = exact.deviceTime;

        setLatestSensorEvent(exact);

        if (!device.hasSeriesData()) return;

        const now = exact.time;
        const point: HistoryPoint = { time: now, values: exact.values };
        setHistoryMap(prev => {
          const cutoff = now - FIVE_MIN_S;
          const existing = (prev[exact.deviceId] ?? []).filter(p => p.time >= cutoff);
          return { ...prev, [exact.deviceId]: [...existing, point] };
        });

        return;
      }

      if (parsed.channel === 'series') {
        const exact = new SeriesEvent(parsed.body);
        const device = devices[exact.deviceId];
        if (!device) return;
        const copy = device.clone();
        copy.series = sortSeries(exact.series);
        setDevices(prev => ({ ...prev, [copy.id]: copy }) as unknown as DeviceEvent[]);
        return;
      }

      if (parsed.channel === 'state') {
        const exact = new StateEvent(parsed.body);
        const device = devices[exact.deviceId];
        if (!device) return;
        device.state.on = exact.on;
        device.state.relays = exact.relays;
        return;
      } 

      console.warn("unknown type", parsed)
    }
  }, [lastMessage]);

  // Surface API errors that a caller didn't handle itself (4xx/5xx never end the session).
  useEffect(() => {
    const onUnhandled = (e: PromiseRejectionEvent) => {
      if (e.reason instanceof HttpError) {
        toast(t('app.requestFailed', { status: e.reason.status }), "danger");
      }
    };
    window.addEventListener('unhandledrejection', onUnhandled);
    return () => window.removeEventListener('unhandledrejection', onUnhandled);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- toast only closes over a state setter
  }, []);

  useEffect(() => {
    api.devices().then(async (devices) => {
      setDevices(devices);
      setLoading(false);

      const enabledDevices = Object.values(devices).filter(d => d.enabled && d.hasSeriesData());
      const allRecords = await api.sensorsMulti(enabledDevices.map(d => d.id));
      const newHistoryMap: HistoryMap = {};
      for (const device of enabledDevices) {
        newHistoryMap[device.id] = historyPoints(allRecords[device.id]);
      }
      setHistoryMap(prev => ({ ...prev, ...newHistoryMap }));
    }).catch((e) => {
      setLoadError(e instanceof HttpError ? t('app.requestFailed', { status: e.status }) : (e as Error).message);
    });
  }, [loadAttempt]);

  if (loadError !== null) {
    return (
      <Container className="pt-4">
        <Alert variant="danger">{t('app.loadFailed')}: {loadError}</Alert>
        <Button variant="outline-secondary" onClick={() => { setLoadError(null); setLoadAttempt(n => n + 1); }}>{t('app.retry')}</Button>
      </Container>
    );
  }

  if (isLoading) {
    return (
      <Spinner animation="border" role="status">
        <span className="visually-hidden">{t('app.loading')}</span>
      </Spinner>
    );
  }

  return <BrowserRouter>
        <Container fluid>
            <Row>
                <Menu devices={devices} />

                <main className="col-md-9 ml-sm-auto col-lg-10 pt-3 px-4" role="main">
                  <div className="justify-content-between align-items-center border-bottom" style={{paddingBottom: 20}}>
                    <Routes>
                      <Route index path="/" element={<DashboardPage devices={devices} historyMap={historyMap} api={api} onDeviceChange={d => setDevices(prev => ({ ...prev, [d.id]: d }) as unknown as DeviceEvent[])}/>} />
                      <Route path="/device/:idStr" element={<DevicePage api={api} devices={devices} latestSensorEvent={latestSensorEvent} onDeviceChange={d => setDevices(prev => ({ ...prev, [d.id]: d }) as unknown as DeviceEvent[])} />}/>
                      <Route path="/devices" element={<DevicesAdminPage api={api} devices={devices} onDevicesChange={setDevices} />}/>
                      <Route path="/report" element={<ReportPage api={api} devices={devices} />}/>
                    </Routes>
                  </div>
                </main>
            </Row>
        </Container>
        {toastNode}
    </BrowserRouter>;
}
