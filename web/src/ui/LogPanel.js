import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { clearLog, downloadLog, formatEntry, logText, toggleLog, useLog } from '../log/sessionLog';
import { toast } from '../model/store';
/** Bottom drawer listing the session log. Lines are plain selectable text: drag to select, Ctrl+C to copy. */
export function LogPanel() {
    const open = useLog((s) => s.open);
    const entries = useLog((s) => s.entries);
    const [filter, setFilter] = useState('');
    const listRef = useRef(null);
    const atBottom = useRef(true);
    const shown = useMemo(() => {
        const f = filter.trim().toLowerCase();
        return f ? entries.filter((e) => formatEntry(e).toLowerCase().includes(f)) : entries;
    }, [entries, filter]);
    // follow new lines only while scrolled to the end, so reading back isn't interrupted
    useLayoutEffect(() => {
        const el = listRef.current;
        if (el && atBottom.current)
            el.scrollTop = el.scrollHeight;
    }, [shown, open]);
    useEffect(() => {
        if (open)
            atBottom.current = true;
    }, [open]);
    if (!open)
        return null;
    const copy = async (text, what) => {
        try {
            await navigator.clipboard.writeText(text);
            toast(`Copied ${what}`);
        }
        catch {
            toast('Copy failed: select the lines and press Ctrl+C');
        }
    };
    const selectAll = () => {
        const el = listRef.current;
        if (!el)
            return;
        const r = document.createRange();
        r.selectNodeContents(el);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(r);
    };
    return (_jsxs("div", { className: "log-panel", 
        // keep tool shortcuts (V, C, B, Delete…) from firing while reading or selecting here
        onKeyDown: (e) => {
            if (e.key === 'Escape' || e.key === '`')
                return;
            if (e.ctrlKey && e.key.toLowerCase() === 'a' && e.target === listRef.current) {
                e.preventDefault();
                selectAll();
            }
            e.stopPropagation();
        }, children: [_jsxs("div", { className: "log-head", children: [_jsx("b", { children: "Session log" }), _jsxs("span", { className: "muted", children: [filter ? `${shown.length} of ${entries.length}` : entries.length, " lines"] }), _jsx("input", { type: "text", placeholder: "Filter\u2026", value: filter, onChange: (e) => setFilter(e.target.value) }), _jsx("span", { style: { flex: 1 } }), _jsx("button", { onClick: () => copy(logText(shown), filter ? 'filtered lines' : 'log'), title: "Copy every shown line", children: "Copy all" }), _jsx("button", { onClick: downloadLog, title: "Save the whole log as a .txt file", children: "Save\u2026" }), _jsx("button", { className: "danger", onClick: () => confirm('Clear the session log?') && clearLog(), children: "Clear" }), _jsx("button", { onClick: toggleLog, title: "Close (`)", children: "\u2715" })] }), _jsxs("div", { ref: listRef, className: "log-list", tabIndex: 0, onScroll: (e) => {
                    const el = e.currentTarget;
                    atBottom.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
                }, children: [shown.map((e, i) => (_jsx("div", { className: 'log-line ' + e.level, children: formatEntry(e) }, i))), !shown.length && _jsx("div", { className: "muted", children: entries.length ? 'No lines match the filter.' : 'Nothing logged yet.' })] })] }));
}
