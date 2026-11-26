import { useState } from "react";
import { Button, Form, InputGroup } from "react-bootstrap";
import { useTranslation } from "react-i18next";
import HttpApi from "../api/http";
import DeviceEvent from "../api/types/device";

type Props = {
    device: DeviceEvent;
    api: HttpApi;
};

/**
 * Identify for a Matter sensor: the sensor blinks/beeps for the given seconds (0 stops). It sleeps,
 * so the bridge's answer can take 16 s or more; one command at a time.
 */
export default function IdentifyButton({ device, api }: Props) {
    const { t } = useTranslation();
    const [seconds, setSeconds] = useState(10);
    const [pending, setPending] = useState(false);
    const [result, setResult] = useState<string | null>(null);

    const identify = async (s: number) => {
        setPending(true);
        setResult(null);
        try {
            setResult(await api.identify(device.id, s));
        } catch {
            setResult("Failed");
        } finally {
            setPending(false);
        }
    };

    return (
        <Form.Group className="mb-3" controlId="cfgIdentify">
            <Form.Label>{t('configPanel.identify')}</Form.Label>
            <InputGroup size="sm" style={{ maxWidth: 360 }}>
                <Form.Control type="number" min={1} max={65535} value={seconds} disabled={pending}
                    onChange={(e) => setSeconds(Math.min(65535, Math.max(1, Math.floor(+e.target.value || 1))))} />
                <InputGroup.Text>{t('configPanel.identifySeconds')}</InputGroup.Text>
                <Button variant="primary" disabled={pending} onClick={() => identify(seconds)}>
                    {pending ? <i className="fa fa-spinner fa-spin"></i> : <i className="fa fa-bullseye"></i>} {t('configPanel.identifyStart')}
                </Button>
                <Button variant="outline-secondary" disabled={pending} onClick={() => identify(0)}>
                    {t('configPanel.identifyStop')}
                </Button>
            </InputGroup>
            <Form.Text className="text-muted">{t('configPanel.identifyHelp')}</Form.Text>
            {result && (
                <div className={"mt-2 small " + (result === "Done" ? "text-success" : "text-danger")}>
                    {t('configPanel.identifyResult_' + result, { defaultValue: result })}
                </div>
            )}
        </Form.Group>
    );
}
