import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useState } from 'react';
import { toast, useApp } from '../model/store';
import { issueKey, modelIssues } from '../model/checks';
import { log } from '../log/sessionLog';
import { viewport } from '../plan/viewport';
const LABEL = { duplicate: 'Duplicate', overlap: 'Overlap', degenerate: 'Zero size', section: 'Section', story: 'Story', load: 'Load' };
export const useIssues = () => useApp((s) => modelIssues(s.model));
/** Warn (toast + session log) whenever an edit, undo or file open brings in issues that weren't there before. */
export function watchIssues() {
    let known = new Set(modelIssues(useApp.getState().model).map(issueKey));
    return useApp.subscribe((s, prev) => {
        if (s.model === prev.model)
            return;
        const issues = modelIssues(s.model);
        const fresh = issues.filter((i) => !known.has(issueKey(i)));
        known = new Set(issues.map(issueKey));
        if (!fresh.length)
            return;
        fresh.forEach((i) => log('check', (i.story ? i.story + ': ' : '') + i.text, 'warn'));
        const first = fresh[0];
        toast(`⚠ ${first.story ? first.story + ': ' : ''}${first.text}${fresh.length > 1 ? ` (+${fresh.length - 1} more, see Model check)` : ''}`);
    });
}
function elementPts(m, ids) {
    return [
        ...m.columns.filter((c) => ids.has(c.id)),
        ...m.beams.filter((b) => ids.has(b.id)).flatMap((b) => [{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 }]),
        ...m.slabs.filter((s) => ids.has(s.id)).flatMap((s) => s.pts),
    ];
}
/** Show an issue: go to its story, select the elements involved (unhiding them) and zoom to them. */
export function goToIssue(i) {
    const st = useApp.getState();
    if (i.story && i.story !== st.activeStory && st.model.stories.some((s) => s.name === i.story))
        st.setActiveStory(i.story);
    const ids = new Set(i.ids);
    useApp.setState((s) => ({ hidden: s.hidden.filter((id) => !ids.has(id)), selection: i.ids }));
    if (st.panel === '3d' || st.panel === 'elev')
        st.setPanel('split');
    const pts = elementPts(st.model, ids);
    if (!pts.length)
        pts.push(i.at);
    const pad = 2000;
    requestAnimationFrame(() => {
        const el = document.getElementById('plan-host');
        viewport.fit(Math.min(...pts.map((p) => p.x)) - pad, Math.min(...pts.map((p) => p.y)) - pad, Math.max(...pts.map((p) => p.x)) + pad, Math.max(...pts.map((p) => p.y)) + pad, el?.clientWidth ?? 800, el?.clientHeight ?? 600);
    });
}
/** Right-panel list of everything the model check found. */
export function ChecksSection() {
    const issues = useIssues();
    const story = useApp((s) => s.activeStory);
    const [onlyStory, setOnlyStory] = useState(false);
    const shown = onlyStory ? issues.filter((i) => i.story === story || !i.story) : issues;
    return (_jsxs("div", { className: "section", children: [_jsxs("h4", { children: ["Model check ", _jsx("span", { className: issues.length ? 'warn-count' : 'muted', children: issues.length || 'OK' })] }), !issues.length ? (_jsx("div", { className: "muted small", children: "No duplicate, overlapping or zero-size elements, and every section and story exists." })) : (_jsxs(_Fragment, { children: [_jsxs("label", { className: "small", children: [_jsx("input", { type: "checkbox", checked: onlyStory, onChange: () => setOnlyStory(!onlyStory) }), " Only ", story] }), _jsxs("div", { className: "issues", children: [shown.map((i) => (_jsxs("button", { className: "issue", onClick: () => goToIssue(i), title: "Go to it and select the elements involved", children: [_jsx("span", { className: 'issue-kind ' + i.kind, children: LABEL[i.kind] }), i.story && _jsx("b", { children: i.story }), " ", i.text] }, issueKey(i)))), !shown.length && _jsxs("div", { className: "muted small", children: ["Nothing on ", story, "."] })] })] }))] }));
}
/** Status-bar count; each click jumps to the next issue. */
export function IssueBadge() {
    const issues = useIssues();
    const [n, setN] = useState(0);
    if (!issues.length)
        return null;
    return (_jsxs("button", { className: "issue-badge", title: `${issues.length} model check warning${issues.length === 1 ? '' : 's'}: click to step through them`, onClick: () => {
            goToIssue(issues[n % issues.length]);
            setN(n + 1);
        }, children: ["\u26A0 ", issues.length] }));
}
