import DeviceEvent from "../api/types/device";

const zeroPad = (num: number): string => String(num).padStart(2, '0')

export default function PowerIcon({device}: {device: DeviceEvent}) {
    if (device.state.on === null) {
        let lastSeen;
        if (device.state.last !== null) {
            const parsed = new Date(device.state.last * 1000)
            lastSeen = (
                parsed.getFullYear() + "-" + zeroPad(parsed.getMonth()+1) + "-" + zeroPad(parsed.getDate()) + 
                " " + zeroPad(parsed.getHours()) + ":" + zeroPad(parsed.getMinutes())
            )
        } else {
            lastSeen = "?"
        }
        return <i className="fa fa-warning text-warning" title={"Last seen: " + lastSeen }></i>
    }

    // several relays (power strip): one icon per relay, each in its own state
    if (device.isMultiRelay()) {
        return (
            <span className="d-inline-flex gap-1">
                {device.state.relays!.map((on, i) => (
                    <i key={i} className={"fa fa-power-off " + (on === null ? "text-secondary" : on ? "text-success" : "text-danger")}
                        title={`${i + 1}: ${on === null ? "?" : on ? "ON" : "OFF"}`}></i>
                ))}
            </span>
        );
    }

    const color = device.supportsToggle ? (device.state.on ? "text-success" : "text-danger") : 'text-success';

    if (device.isEnergySensor()) {
        return <i className={"fa fa-plug " + color}></i> 
    }

    if (device.isThSensor()) {
        return <i className={"fa fa-temperature-low " + color}></i> 
    }

    if (device.isCo2Sensor()) {
        return <i className={"fa fa-smog " + color}></i> 
    }

    if (device.isLeakSensor()) {
        const leak = device.series.some(s => s.kind === "leak" && (device.state.values[s.id] ?? 0) >= 0.5);
        return <i className={"fa fa-droplet " + (leak ? "text-danger" : color)} title={leak ? "Leak!" : undefined}></i>
    }

    if (device.isContactSensor()) {
        const closed = device.series.some(s => s.kind === "contact" && (device.state.values[s.id] ?? 0) >= 0.5);
        return <i className={"fa " + (closed ? "fa-door-closed " : "fa-door-open ") + color}></i>
    }

    if (device.isMultiSensor()) {
        return <i className={"fa fa-layer-group " + color}></i>
    }

    if (device.isLight()) {
        return <i className={"fa fa-lightbulb " + color}></i>
    }

    if (device.isIrRemote()) {
        return <i className={"fa fa-tower-broadcast " + color}></i> 
    }

    if (device.profile.features.relays > 0) {
        return <i className={"fa fa-power-off " + color}></i>
    }

    return <i className={"fa fa-circle-question " + color}></i> 
}