import { useState } from "react";
import { useTranslation } from "react-i18next";
import HttpApi from "../api/http";
import DeviceEvent from "../api/types/device";

type Props = {
    device: DeviceEvent;
    api: HttpApi;
    /** Compact: inline pills (dashboard block) instead of a row per relay with a big toggle. */
    compact?: boolean;
};

/**
 * On/off switches of a device: one per relay for multi-relay devices, else the single POWER.
 * The new state arrives over the WebSocket (`state` event).
 */
export default function RelaySwitches({ device, api, compact }: Props) {
    const { t } = useTranslation();
    const [busy, setBusy] = useState<number | null>(null);

    const relays: (boolean | null)[] = device.isMultiRelay() ? device.state.relays! : [device.state.on];

    const toggle = async (index: number, on: boolean | null) => {
        setBusy(index);
        try {
            await api.control(device.id, "on-off", on ? "OFF" : "ON", relays.length > 1 ? index : undefined);
        } finally {
            setBusy(null);
        }
    };

    const label = (index: number) => relays.length > 1 ? t('configPanel.relay', { n: index }) : t('configPanel.on');

    if (compact) {
        return (
            <div className="d-flex flex-wrap gap-2 justify-content-end">
                {relays.map((on, i) => (
                    <button key={i} type="button" disabled={busy !== null || on === null}
                        className={"btn btn-sm " + (on ? "btn-success" : "btn-outline-secondary")}
                        style={{ cursor: busy === i + 1 ? "wait" : undefined }}
                        title={label(i + 1) + " " + (on === null ? "?" : on ? "ON" : "OFF")}
                        onClick={() => toggle(i + 1, on)}>
                        <i className={"fa " + (busy === i + 1 ? "fa-spinner fa-spin" : "fa-power-off") + " me-1"} />
                        {i + 1}
                    </button>
                ))}
            </div>
        );
    }

    return (
        <>
            {relays.map((on, i) => (
                <div key={i} className="d-flex align-items-center gap-3 mb-2">
                    <span style={{ minWidth: 80 }}>{label(i + 1)}</span>
                    <button onClick={() => toggle(i + 1, on)} disabled={busy !== null}
                        style={{ background: "none", border: "none", padding: 0, cursor: busy === i + 1 ? "wait" : "pointer" }}>
                        <i className={"fa " + (on ? "fa-toggle-on text-success" : "fa-toggle-off text-danger")}
                            style={{ fontSize: 32, opacity: on === null ? 0.4 : 1 }} />
                    </button>
                </div>
            ))}
        </>
    );
}
