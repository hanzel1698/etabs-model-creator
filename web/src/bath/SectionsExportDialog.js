import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
// File > Export Bathroom Sections: tick the saved section cuts and get them all in one PDF (one A4, else A3 sheets).
import { useState } from 'react';
import { Modal } from '../ui/Dialogs';
import { closeDialog } from '../ui/dialogState';
import { useApp, toast } from '../model/store';
import { log } from '../log/sessionLog';
import { pickExportFolder, writeToFolder } from '../model/persist';
import { sectionsPdf, sheetFor } from './sectionPdf';
export function SectionsExportDialog() {
    const model = useApp((s) => s.model);
    const cuts = model.sectionLines ?? [];
    // start with the sections ticked in the right panel's Bath sections list
    const [picked, setPicked] = useState(() => cuts.map((c) => !c.hidden));
    const [ex, setEx] = useState(1);
    const [busy, setBusy] = useState(false);
    const chosen = cuts.filter((_, i) => picked[i] ?? true);
    const run = async () => {
        setBusy(true);
        try {
            // pick before building the PDF: the picker needs the click's user activation
            const dir = await pickExportFolder();
            if (dir === undefined)
                return;
            const { doc, paper, pages } = await sectionsPdf(chosen.map((c) => sheetFor(model, c, ex)));
            const name = 'bathroom-sections.pdf';
            const saved = dir ? await writeToFolder(dir, name, doc.output('blob')) : (doc.save(name), name);
            const what = `${chosen.length} section${chosen.length === 1 ? '' : 's'} on ${pages} ${paper} page${pages === 1 ? '' : 's'}`;
            log('file', `Exported ${saved}${dir ? ` to ${dir.name}` : ''} (${what})`);
            toast(`Saved ${saved}: ${what}${saved !== name ? ` (${name} is open elsewhere)` : ''}`);
            closeDialog();
        }
        catch (e) {
            toast(`PDF export failed: ${e.message}`);
        }
        finally {
            setBusy(false);
        }
    };
    return (_jsxs(Modal, { title: "Export bathroom sections (PDF)", footer: _jsxs(_Fragment, { children: [_jsx("button", { onClick: closeDialog, children: "Cancel" }), _jsx("button", { className: "primary", disabled: busy || !chosen.length, onClick: run, children: busy ? 'Exporting…' : `Export ${chosen.length} section${chosen.length === 1 ? '' : 's'}` })] }), children: [_jsx("div", { className: "small muted", children: "All ticked sections go on one sheet: an A4 if they fit, otherwise an A3, otherwise as many A3 sheets as needed." }), cuts.length ? (_jsxs(_Fragment, { children: [_jsxs("div", { className: "row", children: [_jsx("button", { onClick: () => setPicked(cuts.map(() => true)), children: "Select all" }), _jsx("button", { onClick: () => setPicked(cuts.map(() => false)), children: "None" }), _jsx("button", { onClick: () => setPicked(cuts.map((_, i) => !(picked[i] ?? true))), children: "Invert" }), _jsxs("span", { className: "small muted", children: [chosen.length, " of ", cuts.length, " selected"] })] }), _jsx("div", { className: "bath-export-list", children: cuts.map((c, i) => (_jsxs("label", { children: [_jsx("input", { type: "checkbox", checked: picked[i] ?? true, onChange: (e) => setPicked(cuts.map((_, j) => (j === i ? e.target.checked : picked[j] ?? true))) }), " ", c.label, " ", _jsxs("span", { className: "muted", children: ["\u00B7 ", c.story] })] }, c.id))) }), _jsxs("label", { className: "sheet-orient", children: ["Level exaggeration", _jsx("select", { value: ex, onChange: (e) => setEx(Number(e.target.value)), children: [1, 2, 5].map((x) => (_jsxs("option", { value: x, children: [x, "\u00D7"] }, x))) })] })] })) : (_jsx("div", { className: "muted small", children: "No bathroom sections yet. Pick the Cut section tool (X) and click the two ends of a cut on a story plan." }))] }));
}
