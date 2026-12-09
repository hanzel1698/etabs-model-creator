import { jsxs as _jsxs, jsx as _jsx, Fragment as _Fragment } from "react/jsx-runtime";
import { useMemo, useState } from 'react';
import { Modal } from './Dialogs';
import { closeDialog } from './dialogState';
import { useApp, toast } from '../model/store';
import { useUnderlay } from '../underlay/store';
import { log } from '../log/sessionLog';
import { buildDrawings, paginate, suggestOrient } from '../export/sheets';
import { plansPdf } from '../export/pdf';
import { pickExportFolder, writeToFolder } from '../model/persist';
/** Export framing, column layout, line-load and shell-load plans of every story region as an A2 (or A3) PDF. */
export function PlanSheetsDialog() {
    const model = useApp((s) => s.model);
    const u = useUnderlay();
    const drawings = useMemo(() => buildDrawings(model, { dxf: u.kind === 'dxf' ? u.dxf : null, regions: u.regions, showText: u.showText }), [model, u.dxf, u.kind, u.regions, u.showText]);
    // '' = per-drawing suggestion (the orientation that gives the larger plan)
    const [orient, setOrient] = useState('');
    // A2 = two A3 drawings per A2 page, A3 = one drawing per A3 page
    const [paper, setPaper] = useState('A2');
    const [picked, setPicked] = useState(() => drawings.map(() => true));
    const [busy, setBusy] = useState(false);
    const items = drawings.map((item) => ({ item, o: orient || suggestOrient(item) })).filter((_, i) => picked[i] ?? true);
    const titles = [...new Set(drawings.map((d) => d.title))];
    const regions = [...new Set(drawings.map((d) => d.region))];
    const pages = paper === 'A3' ? items.length : paginate(items).length;
    // apply f to every drawing, or only to drawings with title t
    const pick = (f, t) => setPicked(drawings.map((d, i) => (t === undefined || d.title === t ? f(picked[i] ?? true) : picked[i] ?? true)));
    const run = async () => {
        setBusy(true);
        try {
            // pick before building the PDF: the picker needs the click's user activation
            const dir = await pickExportFolder();
            if (dir === undefined)
                return;
            const doc = await plansPdf(items, paper);
            const saved = dir ? await writeToFolder(dir, 'plan-sheets.pdf', doc.output('blob')) : (doc.save('plan-sheets.pdf'), 'plan-sheets.pdf');
            log('file', `Exported ${saved}${dir ? ` to ${dir.name}` : ''} (${items.length} drawings on ${pages} ${paper} pages)`);
            if (saved !== 'plan-sheets.pdf')
                toast(`Saved as ${saved} (plan-sheets.pdf is open elsewhere)`);
            closeDialog();
        }
        catch (e) {
            toast(`PDF export failed: ${e.message}`);
        }
        finally {
            setBusy(false);
        }
    };
    return (_jsxs(Modal, { title: `Export plan sheets (${paper} PDF)`, wide: true, footer: _jsxs(_Fragment, { children: [_jsx("button", { onClick: closeDialog, children: "Cancel" }), _jsx("button", { className: "primary", disabled: busy || !items.length, onClick: run, children: busy ? 'Exporting…' : `Export ${pages} page${pages === 1 ? '' : 's'}` })] }), children: [_jsxs("div", { className: "small muted", children: [paper === 'A2' ? 'Two A3 drawings per A2 page: landscape A3s stacked on a portrait A2, portrait A3s side by side on a landscape A2.' : 'One drawing per A3 page.', " Auto picks, per drawing, the orientation that gives the larger plan.", u.kind === 'pdf' && ' The PDF underlay is not exported; only a DXF underlay is drawn.'] }), drawings.length ? (_jsxs(_Fragment, { children: [_jsxs("div", { className: "row", children: [_jsx("button", { onClick: () => pick(() => true), children: "Select all" }), _jsx("button", { onClick: () => pick(() => false), children: "None" }), _jsx("button", { onClick: () => pick((v) => !v), children: "Invert" }), _jsxs("span", { className: "small muted", children: [items.length, " of ", drawings.length, " selected"] })] }), _jsxs("table", { className: "grid sheet-matrix", children: [_jsx("thead", { children: _jsx("tr", { children: titles.map((t) => (_jsxs("th", { children: [t, _jsxs("div", { className: "sheet-col-btns", children: [_jsx("button", { onClick: () => pick(() => true, t), children: "All" }), _jsx("button", { onClick: () => pick(() => false, t), children: "None" }), _jsx("button", { onClick: () => pick((v) => !v, t), children: "Invert" })] })] }, t))) }) }), _jsx("tbody", { children: regions.map((r) => (_jsx("tr", { children: titles.map((t) => {
                                        const i = drawings.findIndex((d) => d.title === t && d.region === r);
                                        return (_jsx("td", { children: i >= 0 && (_jsxs("label", { children: [_jsx("input", { type: "checkbox", checked: picked[i] ?? true, onChange: (e) => setPicked(drawings.map((_, j) => (j === i ? e.target.checked : picked[j] ?? true))) }), " ", r] })) }, t));
                                    }) }, r))) })] }), _jsxs("label", { className: "sheet-orient", children: ["Paper", _jsxs("select", { value: paper, onChange: (e) => setPaper(e.target.value), children: [_jsx("option", { value: "A2", children: "2 A3 on one A2" }), _jsx("option", { value: "A3", children: "Single A3 sheets" })] })] }), _jsxs("label", { className: "sheet-orient", children: ["A3 orientation", _jsxs("select", { value: orient, onChange: (e) => setOrient(e.target.value), children: [_jsx("option", { value: "", children: "Auto (per drawing)" }), _jsx("option", { value: "L", children: "Landscape" }), _jsx("option", { value: "P", children: "Portrait" })] })] })] })) : (_jsx("div", { className: "muted small", children: "No beams or slabs to draw yet." }))] }));
}
