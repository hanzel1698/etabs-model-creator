export const DEFAULT_BRIDGE = 'http://127.0.0.1:8765';
export function bridgeUrl() {
    try {
        return localStorage.getItem('bridgeUrl') || DEFAULT_BRIDGE;
    }
    catch {
        return DEFAULT_BRIDGE;
    }
}
async function call(path, body, timeoutMs = 600000) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
        const r = await fetch(bridgeUrl() + path, {
            method: body === undefined ? 'GET' : 'POST',
            headers: body === undefined || body instanceof Blob ? undefined : { 'Content-Type': 'application/json' },
            body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
            signal: ctl.signal,
        });
        const j = await r.json();
        if (!r.ok || j.error)
            throw new Error(j.error || r.statusText);
        return j;
    }
    catch (e) {
        if (e?.name === 'AbortError')
            throw new Error('Bridge timed out');
        if (e instanceof TypeError)
            throw new Error(`Cannot reach the bridge at ${bridgeUrl()}. Is “python bridge.py” running?`);
        throw e;
    }
    finally {
        clearTimeout(t);
    }
}
export const bridge = {
    status: () => call('/status', undefined, 15000),
    attach: () => call('/attach', {}, 30000),
    import: () => call('/import'),
    push: (p) => call('/push', p),
    /** AutoCAD on the bridge PC converts a DWG to DXF text */
    dwg2dxf: (f) => call('/dwg2dxf', f, 300000),
    /** read a DWG/DXF by path (DWG converted as above); no path: the bridge PC shows a file dialog */
    underlay: (path) => call('/underlay', { path }, 900000),
    verify: (p) => call('/verify', p),
    /** ids: app beam ids; demand comes back keyed by them */
    beamDesign: (ids) => call('/beam-design', { ids }),
    /** keepGuids: ids the app owns; the bridge skips any named object that has one of them */
    remove: (b) => call('/delete', b),
};
