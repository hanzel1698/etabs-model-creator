import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
// The Section view: one bathroom section cut, drawn, with its two-face catch check beside it.
import { useMemo, useState } from 'react';
import { useApp } from '../model/store';
import { openDialog } from '../ui/dialogState';
import { cutSection, mirrorRun, shouldMirrorForDisplay } from './engine/cut';
import { checkRun } from './engine/checks';
import { toPlanModel, toSectionLine } from './toPlan';
import { patchSection, removeSection, useBath } from './sections';
import { SectionView } from './SectionView';
import { ResultsPanel } from './ResultsPanel';
import { sectionPdf } from './sectionPdf';
import { pickExportFolder, writeToFolder } from '../model/persist';
import { toast } from '../model/store';
import { log } from '../log/sessionLog';
const EXAGGERATIONS = [1, 2, 5];
export function SectionPane() {
    const model = useApp((s) => s.model);
    // what the plan shows: sections on the active story that are ticked in the right panel's Bath sections list
    const activeStory = useApp((s) => s.activeStory);
    const all = model.sectionLines ?? [];
    const here = all.filter((c) => c.story === activeStory);
    const cuts = here.filter((c) => !c.hidden);
    const activeId = useBath((s) => s.active);
    const cut = cuts.find((c) => c.id === activeId) ?? cuts[cuts.length - 1] ?? null;
    const [ex, setEx] = useState(1);
    const [busy, setBusy] = useState(false);
    const story = cut?.story;
    const sp = useMemo(() => (story ? toPlanModel(model, story) : null), [model, story]);
    const run = useMemo(() => {
        if (!cut || !sp)
            return null;
        const line = toSectionLine(cut, sp.origin);
        const r = cutSection(sp.plan, line);
        return shouldMirrorForDisplay(line) ? mirrorRun(r) : r;
    }, [cut, sp]);
    const checks = useMemo(() => (sp && run ? checkRun(sp.plan, run) : []), [sp, run]);
    if (!cut || !sp || !run)
        return (_jsx("div", { className: "bath-pane", children: _jsx("p", { className: "muted bath-empty", children: here.length ? (_jsxs(_Fragment, { children: [here.length === 1 ? 'The bathroom section' : `All ${here.length} bathroom sections`, " on ", activeStory, " ", here.length === 1 ? 'is' : 'are', " hidden. Tick the ones to see in ", _jsx("b", { children: "Bath sections" }), " in the right panel."] })) : all.length ? (_jsxs(_Fragment, { children: ["No bathroom sections on ", activeStory, ". Pick a story that has one (", [...new Set(all.map((c) => c.story))].join(', '), ") from the story list in the toolbar."] })) : (_jsxs(_Fragment, { children: ["No bathroom sections yet. Pick the ", _jsx("b", { children: "Cut section" }), " tool (X) and click the two ends of a cut on a story plan."] })) }) }));
    const commit = useApp.getState().commit;
    const remove = () => {
        const i = cuts.indexOf(cut);
        commit((m) => removeSection(m, cut.id));
        useBath.getState().setActive(cuts[i + 1]?.id ?? cuts[i - 1]?.id ?? null);
    };
    const exportPdf = async () => {
        setBusy(true);
        try {
            // pick before building the PDF: the folder picker needs the click's user activation
            const dir = await pickExportFolder();
            if (dir === undefined)
                return;
            const doc = await sectionPdf({ plan: sp.plan, run, checks, label: cut.label, story: cut.story, exaggeration: ex });
            const name = `section-${cut.label}-${cut.story}.pdf`.replace(/[\/:*?"<>|\s]+/g, '_');
            const saved = dir ? await writeToFolder(dir, name, doc.output('blob')) : (doc.save(name), name);
            log('file', `Exported ${saved}${dir ? ` to ${dir.name}` : ''}`);
            toast(`Saved ${saved}${dir ? ` in ${dir.name}` : ''}${saved !== name ? ` (${name} is open elsewhere)` : ''}`);
        }
        catch (e) {
            toast(`PDF export failed: ${e.message}`);
        }
        finally {
            setBusy(false);
        }
    };
    return (_jsxs("div", { className: "bath-pane", children: [_jsxs("div", { className: "bath-drawing", children: [_jsxs("div", { className: "bar", children: [_jsxs("label", { children: [_jsx("span", { className: "muted", children: "Section " }), _jsx("select", { value: cut.id, onChange: (e) => useBath.getState().setActive(e.target.value), children: cuts.map((c) => (_jsx("option", { value: c.id, children: c.label }, c.id))) })] }), [-1, 1].map((d) => (_jsx("button", { title: d < 0 ? 'Previous section' : 'Next section', disabled: cuts.length < 2, onClick: () => {
                                    const i = cuts.findIndex((c) => c.id === cut.id);
                                    useBath.getState().setActive(cuts[(i + d + cuts.length) % cuts.length].id);
                                }, children: d < 0 ? '◀' : '▶' }, d))), _jsxs("span", { className: "muted", children: [" \u00B7 ", activeStory] }), _jsx("span", { className: "seg", role: "group", "aria-label": "Level exaggeration", children: EXAGGERATIONS.map((x) => (_jsxs("button", { className: ex === x ? 'on' : '', onClick: () => setEx(x), title: "Exaggerate levels (the drawing only; numbers are untouched)", children: [x, "\u00D7"] }, x))) }), _jsx("button", { title: "Flip which way the section is viewed", onClick: () => commit((m) => patchSection(m, cut.id, { reversed: !cut.reversed || undefined })), children: "Flip view \u21C6" }), _jsx("button", { disabled: busy, title: "Export this section and its catch check as an A3 PDF (vector)", onClick: exportPdf, children: busy ? 'Exporting…' : 'Export PDF' }), _jsx("button", { className: "danger", onClick: remove, children: "Delete" }), _jsx("button", { className: "danger", disabled: cuts.length < 2, title: `Delete all ${cuts.length} sections in the list (${activeStory})`, onClick: () => {
                                    if (!confirm(`Delete all ${cuts.length} bathroom sections in the list on ${activeStory}?`))
                                        return;
                                    commit((m) => cuts.reduce((acc, c) => removeSection(acc, c.id), m));
                                    useBath.getState().setActive(null);
                                }, children: "Delete all" }), _jsx("span", { className: "muted small", children: "Right-click a beam to set its sink" })] }), _jsx(SectionView, { model: sp.plan, run: run, checks: checks, exaggeration: ex, onEditBeamSink: (id) => openDialog({ kind: 'bathSink', target: 'beam', ids: [id] }) })] }), _jsx(ResultsPanel, { checks: checks, run: run })] }));
}
