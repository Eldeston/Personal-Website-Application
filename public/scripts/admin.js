(() => {
    const themeButton = document.getElementById('themeButton');
    const loginSection = document.getElementById('loginSection');
    const dashboardSection = document.getElementById('dashboardSection');
    const setupNotice = document.getElementById('setupNotice');
    const loginForm = document.getElementById('loginForm');
    const adminPasswordInput = document.getElementById('adminPasswordInput');
    const loginError = document.getElementById('loginError');
    const loginSubmitBtn = document.getElementById('loginSubmitBtn');
    const navRefreshItem = document.getElementById('navRefreshItem');
    const navLogoutItem = document.getElementById('navLogoutItem');
    const refreshBtn = document.getElementById('refreshBtn');
    const logoutBtn = document.getElementById('logoutBtn');
    const toastBar = document.getElementById('toastBar');

    const countTotalEl = document.getElementById('countTotal');
    const countHighlightedEl = document.getElementById('countHighlighted');
    const countPendingEl = document.getElementById('countPending');
    const searchInput = document.getElementById('searchInput');
    const filterButtons = Array.from(document.querySelectorAll('.filterPill'));
    const adminPostsList = document.getElementById('adminPostsList');

    let allPosts = [];
    let activeFilter = 'all';
    let searchQuery = '';
    let toastTimer = null;
    let isRefreshing = false;
    let isLoggingOut = false;

    if (themeButton) {
        themeButton.addEventListener('click', () => {
            document.documentElement.classList.toggle('themeToggle');
            themeButton.textContent = document.documentElement.classList.contains('themeToggle')
                ? '☀️ Light'
                : '🌙 Dark';
        });
    }

    function showToast(message, isError = false) {
        if (toastTimer) {
            clearTimeout(toastTimer);
            toastTimer = null;
        }
        toastBar.textContent = message;
        toastBar.classList.remove('hidden', 'adminToastError');
        if (isError) {
            toastBar.classList.add('adminToastError');
        }
        toastTimer = setTimeout(() => {
            toastBar.classList.add('hidden');
        }, 4500);
    }

    function showLoginGate(configured = true) {
        loginSection.classList.remove('hidden');
        dashboardSection.classList.add('hidden');
        navRefreshItem.classList.add('hidden');
        navLogoutItem.classList.add('hidden');

        if (!configured) {
            setupNotice.classList.remove('hidden');
            adminPasswordInput.disabled = true;
            loginSubmitBtn.disabled = true;
        } else {
            setupNotice.classList.add('hidden');
            adminPasswordInput.disabled = false;
            loginSubmitBtn.disabled = false;
        }
    }

    function showDashboard() {
        loginSection.classList.add('hidden');
        dashboardSection.classList.remove('hidden');
        navRefreshItem.classList.remove('hidden');
        navLogoutItem.classList.remove('hidden');
        loginError.textContent = '';
    }

    function formatDate(dateValue) {
        if (!dateValue) return 'Unknown date';
        const parsed = new Date(dateValue);
        if (Number.isNaN(parsed.getTime())) return String(dateValue);
        return parsed.toLocaleString(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    }

    function updateSummaryCounts() {
        const total = allPosts.length;
        const highlighted = allPosts.filter((post) => Boolean(post.isHighlighted)).length;
        const pending = total - highlighted;

        countTotalEl.textContent = total.toLocaleString();
        countHighlightedEl.textContent = highlighted.toLocaleString();
        countPendingEl.textContent = pending.toLocaleString();
    }

    function getFilteredPosts() {
        let filtered = allPosts;
        if (activeFilter === 'highlighted') {
            filtered = filtered.filter((post) => Boolean(post.isHighlighted));
        } else if (activeFilter === 'pending') {
            filtered = filtered.filter((post) => !post.isHighlighted);
        }

        const q = searchQuery.trim().toLowerCase();
        if (q) {
            filtered = filtered.filter((post) =>
                String(post.name || '').toLowerCase().includes(q)
                || String(post.email || '').toLowerCase().includes(q)
                || String(post.message || '').toLowerCase().includes(q)
            );
        }
        return filtered;
    }

    function buildPostCard(post) {
        const isHighlighted = Boolean(post.isHighlighted);

        const card = document.createElement('div');
        card.className = `guestbookPost adminPostCard${isHighlighted ? ' isHighlighted' : ''}`;

        const header = document.createElement('div');
        header.className = 'adminPostHeader';

        const authorBlock = document.createElement('div');
        authorBlock.className = 'adminAuthorBlock';

        const authorName = document.createElement('span');
        authorName.className = 'adminAuthorName';
        authorName.textContent = post.name || 'Anonymous';
        authorBlock.appendChild(authorName);

        if (post.email) {
            const authorEmail = document.createElement('span');
            authorEmail.className = 'adminAuthorEmail';
            authorEmail.textContent = `<${post.email}>`;
            authorBlock.appendChild(authorEmail);
        }

        const metaRight = document.createElement('div');
        metaRight.className = 'adminMetaRight';

        const statusBadge = document.createElement('span');
        statusBadge.className = `statusBadge ${isHighlighted ? 'statusBadgeHighlighted' : 'statusBadgePending'}`;
        statusBadge.textContent = isHighlighted ? 'Highlighted' : 'Pending';

        const likesCount = Number.isFinite(Number(post.likes)) && Number(post.likes) > 0
            ? Math.floor(Number(post.likes))
            : 0;

        const dateEl = document.createElement('span');
        dateEl.className = 'adminPostDate';
        dateEl.textContent = formatDate(post.date);

        metaRight.appendChild(statusBadge);
        if (isHighlighted || likesCount > 0) {
            const likesEl = document.createElement('span');
            likesEl.className = 'adminPostDate';
            likesEl.textContent = `♥ ${likesCount.toLocaleString()}`;
            likesEl.title = `${likesCount} ${likesCount === 1 ? 'like' : 'likes'}`;
            metaRight.appendChild(likesEl);
        }
        metaRight.appendChild(dateEl);

        header.appendChild(authorBlock);
        header.appendChild(metaRight);

        const messageEl = document.createElement('p');
        messageEl.className = 'guestbookMessage';
        messageEl.textContent = post.message || '';

        const actionsRow = document.createElement('div');
        actionsRow.className = 'adminPostActions';

        const actionButtons = document.createElement('div');
        actionButtons.className = 'adminActionButtons';

        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = `adminActionBtn${isHighlighted ? ' adminBtnSecondary' : ''}`;
        toggleBtn.textContent = isHighlighted ? 'Remove Highlight' : 'Highlight on Portfolio';
        toggleBtn.addEventListener('click', () => toggleHighlight(post, toggleBtn));

        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'adminActionBtn adminBtnDanger';
        deleteBtn.textContent = 'Delete';
        deleteBtn.addEventListener('click', () => deleteEntry(post, deleteBtn));

        actionButtons.appendChild(toggleBtn);
        actionButtons.appendChild(deleteBtn);

        const idLabel = document.createElement('span');
        idLabel.className = 'adminPostId';
        idLabel.textContent = `ID: ${String(post._id || '')}`;

        actionsRow.appendChild(actionButtons);
        actionsRow.appendChild(idLabel);

        card.appendChild(header);
        card.appendChild(messageEl);
        card.appendChild(actionsRow);

        return card;
    }

    function renderPosts() {
        updateSummaryCounts();
        const filtered = getFilteredPosts();
        adminPostsList.innerHTML = '';

        if (filtered.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'emptyState';
            empty.textContent = allPosts.length === 0
                ? 'No guestbook entries in MongoDB yet.'
                : 'No entries match your current filter or search.';
            adminPostsList.appendChild(empty);
            return;
        }

        const fragment = document.createDocumentFragment();
        for (const post of filtered) {
            fragment.appendChild(buildPostCard(post));
        }
        adminPostsList.appendChild(fragment);
    }

    async function handleUnauthorized() {
        allPosts = [];
        showLoginGate(true);
        showToast('Session expired or unauthorized. Please sign in again.', true);
    }

    async function loadGuestbook() {
        if (isRefreshing) return;
        isRefreshing = true;

        try {
            const response = await fetch('/api/admin/guestbook', { cache: 'no-store' });
            if (response.status === 401) {
                await handleUnauthorized();
                return;
            }
            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(data.error || `HTTP ${response.status}`);
            }

            allPosts = Array.isArray(data.posts) ? data.posts : [];
            renderPosts();
        } catch (error) {
            adminPostsList.innerHTML = '';
            const errBox = document.createElement('div');
            errBox.className = 'emptyState';
            errBox.textContent = `Failed to load guestbook entries: ${error.message}`;
            adminPostsList.appendChild(errBox);
            showToast(error.message, true);
        } finally {
            isRefreshing = false;
        }
    }

    async function toggleHighlight(post, button) {
        const nextState = !Boolean(post.isHighlighted);
        button.disabled = true;

        try {
            const response = await fetch(`/api/admin/guestbook/${encodeURIComponent(post._id)}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ isHighlighted: nextState })
            });

            if (response.status === 401) {
                await handleUnauthorized();
                return;
            }

            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(data.error || `HTTP ${response.status}`);
            }

            post.isHighlighted = nextState;
            renderPosts();
            showToast(
                nextState
                    ? `Highlighted "${post.name || 'Anonymous'}" on the portfolio.`
                    : `Moved "${post.name || 'Anonymous'}" back to pending.`
            );
        } catch (error) {
            button.disabled = false;
            showToast(`Could not update entry: ${error.message}`, true);
        }
    }

    async function deleteEntry(post, button) {
        const displayName = post.name || 'Anonymous';
        if (!window.confirm(`Delete guestbook entry by "${displayName}"? This cannot be undone.`)) {
            return;
        }

        button.disabled = true;
        try {
            const response = await fetch(`/api/admin/guestbook/${encodeURIComponent(post._id)}`, {
                method: 'DELETE'
            });

            if (response.status === 401) {
                await handleUnauthorized();
                return;
            }

            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(data.error || `HTTP ${response.status}`);
            }

            allPosts = allPosts.filter((item) => String(item._id) !== String(post._id));
            renderPosts();
            showToast(`Deleted guestbook entry by "${displayName}".`);
        } catch (error) {
            button.disabled = false;
            showToast(`Could not delete entry: ${error.message}`, true);
        }
    }

    async function checkSession() {
        try {
            const response = await fetch('/api/admin/session', { cache: 'no-store' });
            const data = await response.json();
            if (!data.configured) {
                showLoginGate(false);
                return;
            }
            if (data.authenticated) {
                showDashboard();
                await loadGuestbook();
                return;
            }
            showLoginGate(true);
        } catch {
            showLoginGate(true);
            loginError.textContent = 'Could not reach admin session endpoint.';
        }
    }

    loginForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        loginError.textContent = '';
        loginSubmitBtn.disabled = true;

        try {
            const response = await fetch('/api/admin/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password: adminPasswordInput.value })
            });

            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(data.error || `Login failed (${response.status})`);
            }

            adminPasswordInput.value = '';
            showDashboard();
            showToast('Signed in to Guestbook Admin.');
            await loadGuestbook();
        } catch (error) {
            loginError.textContent = error.message;
        } finally {
            loginSubmitBtn.disabled = false;
        }
    });

    logoutBtn.addEventListener('click', async (event) => {
        event.preventDefault();
        if (isLoggingOut) return;
        isLoggingOut = true;

        try {
            await fetch('/api/admin/logout', { method: 'POST' });
        } finally {
            isLoggingOut = false;
            allPosts = [];
            showLoginGate(true);
            showToast('Signed out.');
        }
    });

    refreshBtn.addEventListener('click', (event) => {
        event.preventDefault();
        loadGuestbook();
    });

    for (const btn of filterButtons) {
        btn.addEventListener('click', () => {
            activeFilter = btn.dataset.filter || 'all';
            for (const other of filterButtons) {
                other.classList.toggle('active', other === btn);
            }
            renderPosts();
        });
    }

    searchInput.addEventListener('input', () => {
        searchQuery = searchInput.value || '';
        renderPosts();
    });

    checkSession();
})();
