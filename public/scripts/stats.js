/* ---------------- FORMATTING & CLIENT CACHE HELPERS ---------------- */

function saveClientCache(key, data) {
    try {
        localStorage.setItem(`eldeston_stats:${key}`, JSON.stringify({
            data,
            savedAt: Date.now()
        }));
    } catch {
        // Ignore storage quota or private-browsing restrictions
    }
}

function readClientCache(key) {
    try {
        const raw = localStorage.getItem(`eldeston_stats:${key}`);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && parsed.data ? parsed : null;
    } catch {
        return null;
    }
}

function formatDate(iso) {
    if (!iso) return 'Unavailable';
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return 'Unavailable';
    return parsed.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function formatNumber(n, compact = false) {
    if (typeof n !== 'number' || Number.isNaN(n)) return 'Unavailable';
    if (compact) {
        return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
    }
    return n.toLocaleString('en-US');
}

/* ---------------- GITHUB API ---------------- */

function displayGithubStats(data) {
    const githubPfp = document.getElementById('githubPfp');
    if (githubPfp && data.avatar_url) {
        githubPfp.src = data.avatar_url;
    }

    const userFollows = document.getElementById('userFollows');
    const userStars = document.getElementById('userStars');
    const userForks = document.getElementById('userForks');
    const userJoin = document.getElementById('userJoin');
    const userRepos = document.getElementById('userRepos');
    const userGists = document.getElementById('userGists');

    if (userFollows) userFollows.textContent = formatNumber(data.followers);
    if (userStars) userStars.textContent = formatNumber(data.total_stars);
    if (userForks) userForks.textContent = formatNumber(data.total_forks);
    if (userJoin) userJoin.textContent = formatDate(data.created_at);
    if (userRepos) userRepos.textContent = formatNumber(data.public_repos);
    if (userGists) userGists.textContent = formatNumber(data.public_gists);

    displayTopLanguages(data.languages || []);
}

function displayTopLanguages(languages = []) {
    function applyLangOthers() {
        const textOthers = document.getElementById('others');
        const barOthers = document.getElementById('othersBar');

        const languagePercentTotal = languages.reduce((sum, lang) => sum + lang.percentage, 0);
        const otherLangPercentage = Math.max(0, Math.round(100 - languagePercentTotal));

        if (textOthers) {
            textOthers.textContent = `Other — ${otherLangPercentage <= 0 ? '<1' : otherLangPercentage}%`;
            textOthers.style.borderLeft = '6px solid gray';
            textOthers.style.paddingLeft = '10px';
        }

        if (barOthers) {
            barOthers.style.width = `${otherLangPercentage}%`;
            barOthers.style.backgroundColor = 'gray';
            barOthers.setAttribute('title', `Other: ${otherLangPercentage <= 0 ? '<1' : otherLangPercentage}%`);
        }
    }

    setTimeout(applyLangOthers, 2500);

    // Language color map based from Github
    const colorMap = {
        'JavaScript': '#f1e05a',
        'TypeScript': '#3178c6',
        'HTML': '#e34c26',
        'CSS': '#563d7c',
        'SCSS': '#c6538c',
        'Python': '#3572A5',
        'Jupyter Notebook': '#DA5B0B',
        'Java': '#b07219',
        'C++': '#f34b7d',
        'C#': '#178600',
        'Go': '#00ADD8',
        'PHP': '#4F5D95',
        'Shell': '#89e051',
        'Rust': '#dea584',
        'Kotlin': '#A97BFF',
        'Swift': '#F05138',
        'Dart': '#00B4AB',
        'Scala': '#c22d40',
        'Elixir': '#6e4a7e',
        'Haskell': '#5e5086',
        'Lua': '#000080',
        'R': '#198CE7',
        'GLSL': '#6BB2FF',
        'HLSL': '#9FC6FF',
        'WGSL': '#FF9A3C',
        'Metal': '#8FA3FF',
        'ShaderLab': '#D28CFF',
        'OpenCL': '#2EC4B6',
        'CUDA': '#8CD600',
        'mcfunction': '#E22837'
    };

    const textIDs = ['language1', 'language2', 'language3', 'language4', 'language5'];
    const barIDs = ['languageBar1', 'languageBar2', 'languageBar3', 'languageBar4', 'languageBar5'];

    languages.slice(0, 5).forEach((lang, i) => {
        function applyLangData() {
            const textLang = document.getElementById(textIDs[i]);
            const barLang = document.getElementById(barIDs[i]);

            const hasBytes = typeof lang.bytes === 'number' && lang.bytes > 0;
            const barWidth = (lang.percentage === 0 && hasBytes) ? '1' : `${lang.percentage}`;
            const displayPct = barWidth === '1' ? '<1' : lang.percentage;

            if (textLang) {
                textLang.textContent = `${lang.name} — ${displayPct}%`;
                textLang.style.borderLeft = `6px solid ${colorMap[lang.name] || 'gray'}`;
                textLang.style.paddingLeft = '10px';
            }

            if (barLang) {
                barLang.style.width = barWidth + '%';
                barLang.style.backgroundColor = colorMap[lang.name] || 'gray';
                barLang.setAttribute('title', `${lang.name}: ${displayPct}%`);
            }
        }

        setTimeout(applyLangData, i * 500);
    });
}

async function fetchGithubStats(username) {
    const cacheKey = `github:${username.toLowerCase()}`;
    try {
        console.log('Fetching GitHub stats for:', username);
        const response = await fetch(`/github?username=${encodeURIComponent(username)}`);

        if (!response.ok) throw new Error(`HTTP error! Status: ${response.status}`);

        const data = await response.json();
        console.log('GitHub data:', data);

        saveClientCache(cacheKey, data);
        displayGithubStats(data);
        return data;
    } catch (error) {
        console.error('Error fetching GitHub stats:', error);
        const cached = readClientCache(cacheKey);
        if (cached) {
            console.warn('Using browser-cached GitHub stats fallback');
            displayGithubStats(cached.data);
            return cached.data;
        }
        ['userFollows', 'userStars', 'userForks', 'userJoin', 'userRepos', 'userGists'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.textContent = 'Unavailable';
        });
        ['language1', 'language2', 'language3', 'language4', 'language5', 'others'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.textContent = 'Unavailable';
        });
        return null;
    }
}

/* ---------------- DISCORD API ---------------- */

function displayDiscordStats(data) {
    const guildTitle = document.getElementById('discordGuildTitle');
    const botCreation = document.getElementById('botCreation');
    const botStatus = document.getElementById('botStatus');
    const serverCount = document.getElementById('serverCount');
    const serverOnline = document.getElementById('serverOnline');

    if (guildTitle && data.guildname) guildTitle.textContent = `🌐 ${data.guildname}`;
    if (botCreation) botCreation.textContent = data.created_at ? formatDate(data.created_at) : 'N/A';
    if (botStatus) {
        const isOnline = data.status === 'online';
        botStatus.textContent = isOnline ? '● Online' : '● Offline';
        botStatus.classList.remove('statusOnline', 'statusOffline');
        botStatus.classList.add(isOnline ? 'statusOnline' : 'statusOffline');
    }
    if (serverCount) serverCount.textContent = formatNumber(data.memberCount);
    if (serverOnline) serverOnline.textContent = formatNumber(data.onlineCount);
}

async function fetchDiscordStats(guildId) {
    const cacheKey = `discord:${guildId}`;
    try {
        console.log(`Fetching Discord stats for ${guildId}`);
        const response = await fetch(`/discord?guildId=${encodeURIComponent(guildId)}`);

        if (!response.ok) throw new Error(`HTTP error! Status: ${response.status}`);

        const data = await response.json();
        console.log('Discord data:', data);

        saveClientCache(cacheKey, data);
        displayDiscordStats(data);
        return data;
    } catch (error) {
        console.error('Error fetching Discord stats:', error);
        const cached = readClientCache(cacheKey);
        if (cached) {
            console.warn('Using browser-cached Discord stats fallback');
            displayDiscordStats(cached.data);
            return cached.data;
        }
        ['botCreation', 'botStatus', 'serverCount', 'serverOnline'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.textContent = 'Unavailable';
        });
        return null;
    }
}

/* ---------------- SUPER DUPER VANILLA (MODRINTH + CURSEFORGE) ---------------- */

function displaySdvStats(data) {
    const cfDownloads = data.curseforge?.downloads ?? null;
    const mrDownloads = data.modrinth?.downloads ?? null;
    const combinedDownloads = typeof data.combined_downloads === 'number' ? data.combined_downloads : null;

    // Inline summary spans & SDV redirect card counts
    const cfInline = document.getElementById('sdvCurseforgeDownloads');
    const mrInline = document.getElementById('sdvModrinthDownloads');
    const cfBadgeCount = document.getElementById('sdvCurseforgeBadgeCount');
    const mrBadgeCount = document.getElementById('sdvModrinthBadgeCount');
    if (cfInline && cfDownloads != null) {
        cfInline.textContent = formatNumber(cfDownloads, true);
        cfInline.title = `${formatNumber(cfDownloads)} downloads`;
    }
    if (mrInline && mrDownloads != null) {
        mrInline.textContent = formatNumber(mrDownloads, true);
        mrInline.title = `${formatNumber(mrDownloads)} downloads`;
    }
    if (cfBadgeCount && cfDownloads != null) {
        cfBadgeCount.textContent = `${formatNumber(cfDownloads)} downloads`;
        cfBadgeCount.title = `${formatNumber(cfDownloads)} downloads`;
    }
    if (mrBadgeCount && mrDownloads != null) {
        mrBadgeCount.textContent = `${formatNumber(mrDownloads)} downloads`;
        mrBadgeCount.title = `${formatNumber(mrDownloads)} downloads`;
    }

    // Console widget hero & breakdown tiles
    const combinedEl = document.getElementById('sdvCombinedDownloads');
    const combinedExactEl = document.getElementById('sdvCombinedExact');
    const followersEl = document.getElementById('sdvModrinthFollowers');
    const starsEl = document.getElementById('sdvGithubStars');
    const versionEl = document.getElementById('sdvLatestVersion');
    const updatedEl = document.getElementById('sdvUpdated');
    const cfBarEl = document.getElementById('sdvCurseforgeBar');
    const mrBarEl = document.getElementById('sdvModrinthBar');

    if (combinedEl && combinedDownloads != null) {
        combinedEl.textContent = formatNumber(combinedDownloads);
        combinedEl.title = `${formatNumber(combinedDownloads)} combined downloads`;
    }
    if (combinedExactEl && combinedDownloads != null) {
        if (cfDownloads != null && mrDownloads != null && combinedDownloads > 0) {
            const cfPct = ((cfDownloads / combinedDownloads) * 100).toFixed(1);
            const mrPct = ((mrDownloads / combinedDownloads) * 100).toFixed(1);
            combinedExactEl.textContent = `${cfPct}% CurseForge · ${mrPct}% Modrinth`;
        } else {
            combinedExactEl.textContent = 'Combined CurseForge & Modrinth downloads';
        }
    }
    if (followersEl) followersEl.textContent = formatNumber(data.modrinth?.followers);
    if (starsEl) starsEl.textContent = formatNumber(data.github?.stars);

    if (versionEl) {
        const versionNum = data.modrinth?.latest_version?.version_number || data.curseforge?.latest_version?.name;
        const mcVersion = data.modrinth?.latest_game_version;
        if (versionNum && mcVersion) {
            versionEl.textContent = `v${versionNum} (MC ${mcVersion})`;
        } else if (versionNum) {
            versionEl.textContent = versionNum;
        } else {
            versionEl.textContent = 'Unavailable';
        }
    }

    if (updatedEl) {
        const latestDate = data.modrinth?.updated || data.curseforge?.updated;
        updatedEl.textContent = formatDate(latestDate);
    }

    if (cfBarEl && mrBarEl && combinedDownloads && cfDownloads != null && mrDownloads != null) {
        const cfShare = (cfDownloads / combinedDownloads) * 100;
        const mrShare = (mrDownloads / combinedDownloads) * 100;
        cfBarEl.style.width = `${cfShare.toFixed(1)}%`;
        mrBarEl.style.width = `${mrShare.toFixed(1)}%`;
        cfBarEl.setAttribute('title', `CurseForge: ${cfShare.toFixed(1)}% (${formatNumber(cfDownloads)})`);
        mrBarEl.setAttribute('title', `Modrinth: ${mrShare.toFixed(1)}% (${formatNumber(mrDownloads)})`);
    }

    if (Array.isArray(data.modrinth?.gallery) && data.modrinth.gallery.length > 0 && typeof window.updateGallerySlides === 'function') {
        const liveSlides = data.modrinth.gallery.map(item => ({
            src: item.raw_url || item.thumb_url,
            thumb: item.thumb_url || item.raw_url,
            caption: item.title || 'Super Duper Vanilla Screenshot'
        }));
        window.updateGallerySlides(liveSlides);
    }
}

async function fetchSdvStats() {
    const cacheKey = 'sdv:super-duper-vanilla:v2';
    try {
        console.log('Fetching Super Duper Vanilla stats');
        const response = await fetch('/api/sdv');

        if (!response.ok) throw new Error(`HTTP error! Status: ${response.status}`);

        const data = await response.json();
        console.log('SDV data:', data);

        saveClientCache(cacheKey, data);
        displaySdvStats(data);
        return data;
    } catch (error) {
        console.error('Error fetching SDV stats:', error);
        const cached = readClientCache(cacheKey);
        if (cached) {
            console.warn('Using browser-cached SDV stats fallback');
            displaySdvStats(cached.data);
            return cached.data;
        }
        const combinedExactEl = document.getElementById('sdvCombinedExact');
        if (combinedExactEl) combinedExactEl.textContent = 'Live stats temporarily unavailable';

        [
            'sdvModrinthFollowers',
            'sdvGithubStars',
            'sdvLatestVersion',
            'sdvUpdated'
        ].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.textContent = 'Unavailable';
        });
        return null;
    }
}

/* ---------------- YOUTUBE API ---------------- */

function displayYouTubeStats(data) {
    const heroSubsEl = document.getElementById('ytHeroSubs');
    const subsEl = document.getElementById('ytSubscribers');
    const viewsEl = document.getElementById('ytViews');
    const videosEl = document.getElementById('ytVideos');
    const secondaryLabelEl = document.getElementById('ytSecondaryLabel');
    const latestLinkEl = document.getElementById('ytLatestLink');

    if (heroSubsEl) {
        if (typeof data.subscribers === 'number') {
            heroSubsEl.textContent = `${formatNumber(data.subscribers, true)} subs`;
        } else if (data.subscriber_text) {
            heroSubsEl.textContent = data.subscriber_text.replace(/subscribers?/i, 'subs');
        }
    }

    if (subsEl) {
        if (typeof data.subscribers === 'number') {
            subsEl.textContent = formatNumber(data.subscribers);
        } else {
            subsEl.textContent = data.subscriber_text ? data.subscriber_text.replace(/\s*subscribers?/i, '') : 'Unavailable';
        }
    }

    if (viewsEl) {
        viewsEl.textContent = typeof data.views === 'number' ? formatNumber(data.views) : 'N/A';
    }

    if (videosEl) {
        videosEl.textContent = typeof data.videos === 'number' ? formatNumber(data.videos) : 'Unavailable';
    }

    if (latestLinkEl) {
        if (data.latest_video?.title && data.latest_video?.url) {
            if (secondaryLabelEl) secondaryLabelEl.textContent = '📺 Latest';
            latestLinkEl.textContent = data.latest_video.title;
            latestLinkEl.href = data.latest_video.url;
            latestLinkEl.title = data.latest_video.title;
        } else if (typeof data.views === 'number') {
            if (secondaryLabelEl) secondaryLabelEl.textContent = '👀 Total Views';
            latestLinkEl.textContent = formatNumber(data.views);
            latestLinkEl.href = data.url || 'https://www.youtube.com/@eldeston';
        } else {
            latestLinkEl.textContent = 'Visit channel ↗';
        }
    }
}

async function fetchYouTubeStats() {
    const cacheKey = 'youtube:eldeston';
    try {
        console.log('Fetching YouTube channel stats');
        const response = await fetch('/api/channel-stats');

        if (!response.ok) throw new Error(`HTTP error! Status: ${response.status}`);

        const data = await response.json();
        console.log('YouTube data:', data);

        saveClientCache(cacheKey, data);
        displayYouTubeStats(data);
        return data;
    } catch (error) {
        console.error('Error fetching YouTube stats:', error);
        const cached = readClientCache(cacheKey);
        if (cached) {
            console.warn('Using browser-cached YouTube stats fallback');
            displayYouTubeStats(cached.data);
            return cached.data;
        }
        ['ytSubscribers', 'ytViews', 'ytVideos'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.textContent = 'Unavailable';
        });
        const latestLinkEl = document.getElementById('ytLatestLink');
        if (latestLinkEl) latestLinkEl.textContent = 'Visit channel ↗';
        return null;
    }
}
