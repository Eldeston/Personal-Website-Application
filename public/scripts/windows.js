/*

Foundational window factory and DOM-to-simulation registry.
Opt-in module for future dynamic windows and the ASCII factory mode:
no DOM elements are mutated or registered unless explicitly called.

*/

(function initPortalWindows(global) {
    'use strict';

    /**
     * Build a reusable `.window` element from a plain config object.
     * Avoids creating per-window SCSS classes/IDs by using data-* attributes
     * and CSS custom properties (`--accent`, `--progress`, `--colSpan`).
     *
     * @param {object} config
     * @param {string} config.id
     * @param {string} config.title
     * @param {'1'|'2'|'full'} [config.span]
     * @param {'compact'|'feature'|'media'} [config.variant]
     * @param {'source'|'processor'|'sink'} [config.node]
     * @param {'idle'|'active'|'boosted'|'stalled'} [config.state]
     * @param {string} [config.accent]
     * @param {boolean} [config.showProgress]
     * @param {Array<'in'|'out'>} [config.ports]
     * @param {string|Node|Array<Node>} [config.body]
     * @returns {HTMLElement}
     */
    function createWindow(config) {
        const el = document.createElement('section');
        el.className = 'window';
        el.dataset.windowId = config.id;

        if (config.span) el.dataset.span = config.span;
        if (config.variant) el.dataset.variant = config.variant;
        if (config.node) el.dataset.node = config.node;
        if (config.state) el.dataset.state = config.state;
        if (config.accent) el.style.setProperty('--accent', config.accent);

        if (config.title) {
            const header = document.createElement('div');
            header.className = 'windowHeader';

            const title = document.createElement('h3');
            title.className = 'windowTitle';
            title.textContent = config.title;

            header.appendChild(title);
            el.appendChild(header);
        }

        const body = document.createElement('div');
        body.className = 'windowBody';

        if (typeof config.body === 'string') {
            const p = document.createElement('p');
            p.textContent = config.body;
            body.appendChild(p);
        } else if (Array.isArray(config.body)) {
            config.body.forEach((child) => body.appendChild(child));
        } else if (config.body instanceof Node) {
            body.appendChild(config.body);
        }

        el.appendChild(body);

        if (config.showProgress) {
            const track = document.createElement('div');
            track.className = 'windowProgressTrack';

            const bar = document.createElement('div');
            bar.className = 'windowProgress';

            track.appendChild(bar);
            el.appendChild(track);
        }

        if (Array.isArray(config.ports)) {
            config.ports.forEach((direction) => {
                const port = document.createElement('span');
                port.className = 'windowPort';
                port.dataset.port = direction;
                port.setAttribute('aria-hidden', 'true');
                el.appendChild(port);
            });
        }

        return el;
    }

    /**
     * Create a lightweight registry that tracks window bounding boxes for a
     * background simulation without measuring the DOM on every frame.
     */
    function createWindowRegistry() {
        const nodes = new Map();
        const listeners = new Set();

        let rafScheduled = false;

        function measureNode(entry) {
            const rect = entry.el.getBoundingClientRect();
            entry.rect = {
                x: rect.left,
                y: rect.top,
                width: rect.width,
                height: rect.height
            };
        }

        function emitChange() {
            if (rafScheduled) return;
            rafScheduled = true;

            requestAnimationFrame(() => {
                rafScheduled = false;
                nodes.forEach(measureNode);
                const snapshot = getSnapshot();
                listeners.forEach((fn) => fn(snapshot));
            });
        }

        const resizeObserver = typeof ResizeObserver !== 'undefined'
            ? new ResizeObserver(emitChange)
            : null;

        function register(id, el, meta = {}) {
            const entry = {
                id,
                el,
                node: meta.node || el.dataset.node || 'processor',
                state: meta.state || el.dataset.state || 'idle',
                ports: meta.ports || [],
                rect: { x: 0, y: 0, width: 0, height: 0 }
            };

            nodes.set(id, entry);
            measureNode(entry);
            if (resizeObserver) resizeObserver.observe(el);
            emitChange();

            return entry;
        }

        function unregister(id) {
            const entry = nodes.get(id);
            if (!entry) return;
            if (resizeObserver) resizeObserver.unobserve(entry.el);
            nodes.delete(id);
            emitChange();
        }

        function setState(id, state, progress) {
            const entry = nodes.get(id);
            if (!entry) return;

            if (state) {
                entry.state = state;
                entry.el.dataset.state = state;
            }

            if (typeof progress === 'number' && Number.isFinite(progress)) {
                const clamped = Math.max(0, Math.min(1, progress));
                entry.el.style.setProperty('--progress', clamped.toFixed(3));
            }
        }

        function getSnapshot() {
            return Array.from(nodes.values()).map((entry) => ({
                id: entry.id,
                node: entry.node,
                state: entry.state,
                ports: entry.ports.slice(),
                rect: { ...entry.rect }
            }));
        }

        function subscribe(fn) {
            listeners.add(fn);
            return () => listeners.delete(fn);
        }

        function destroy() {
            if (resizeObserver) resizeObserver.disconnect();
            nodes.clear();
            listeners.clear();
        }

        window.addEventListener('resize', emitChange, { passive: true });
        window.addEventListener('scroll', emitChange, { passive: true });

        return {
            register,
            unregister,
            setState,
            getSnapshot,
            subscribe,
            refresh: emitChange,
            destroy
        };
    }

    global.PortalWindows = {
        createWindow,
        createWindowRegistry
    };
})(window);
