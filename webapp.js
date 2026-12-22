import dotenv from 'dotenv';

dotenv.config();

import crypto from 'crypto';
import express from 'express';
import { MongoClient, ServerApiVersion, ObjectId } from 'mongodb';
import { Octokit } from '@octokit/rest';
import path from 'path';
import { fileURLToPath } from 'url';

// Recreate __dirname in ESM
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = process.env.PORT || 3000;

const USER_AGENT = 'Eldeston-Portfolio/1.0 (https://eldeston.vercel.app)';
const CACHE_HEADER = 'public, s-maxage=3600, stale-while-revalidate=86400';
const DEFAULT_SDV_MODRINTH_ID = 'LMIZZNxZ';
const DEFAULT_SDV_CURSEFORGE_ID = '534748';
const DEFAULT_DISCORD_INVITE = process.env.DISCORD_INVITE_CODE || 'UE85W5ynCg';
const DEFAULT_YOUTUBE_CHANNEL_ID = process.env.YOUTUBE_CHANNEL_ID || 'UCQCkkFh25ydxZwCqpBhJJlg';
const DEFAULT_YOUTUBE_HANDLE = '@eldeston';
const ADMIN_COOKIE_NAME = 'eldeston_admin';
const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const ADMIN_LOGIN_WINDOW_MS = 15 * 60 * 1000;
const ADMIN_LOGIN_MAX_ATTEMPTS = 5;
const adminLoginAttempts = new Map();
const FORUM_LIKE_WINDOW_MS = 60 * 1000;
const FORUM_LIKE_MAX_ACTIONS = 30;
const forumLikeAttempts = new Map();

// Standard security headers across all responses
app.use((request, result, next) => {
    result.setHeader('X-Content-Type-Options', 'nosniff');
    result.setHeader('X-Frame-Options', 'SAMEORIGIN');
    result.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    result.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
});

// Ensure admin routes and static admin HTML are never indexed or cached
app.use(['/admin', '/admin.html', '/api/admin'], (request, result, next) => {
    setAdminNoIndexHeaders(result);
    next();
});

// Serves frontend static files and parses JSON bodies
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

/* ---------------- SHARED HELPERS ---------------- */

/**
 * Fetch JSON from an upstream API with timeout and portfolio User-Agent headers.
 * @param {string} url
 * @param {RequestInit} [options]
 * @returns {Promise<any>}
 */
async function fetchJson(url, options = {}) {
    const res = await fetch(url, {
        ...options,
        headers: {
            'User-Agent': USER_AGENT,
            'Accept': 'application/json',
            ...(options.headers || {})
        },
        signal: options.signal || AbortSignal.timeout(8000)
    });

    if (!res.ok) {
        throw new Error(`Upstream HTTP ${res.status} from ${new URL(url).hostname}`);
    }

    return res.json();
}

/**
 * Decode a Discord snowflake ID into an ISO-8601 creation timestamp.
 * @param {string} id
 * @returns {string | null}
 */
function decodeDiscordSnowflake(id) {
    try {
        const ms = (BigInt(id) >> 22n) + 1420070400000n;
        return new Date(Number(ms)).toISOString();
    } catch {
        return null;
    }
}

const CACHE_TTL_DEFAULT = 3600;
const CACHE_TTL_DISCORD = 300;
const memoryCache = globalThis.__apiCache || (globalThis.__apiCache = new Map());

/* ---------------- RESILIENT CACHE LAYER ---------------- */

/**
 * Lazily connect and cache the MongoDB database handle across serverless invocations.
 * @returns {Promise<import('mongodb').Db | null>}
 */
async function getDatabase() {
    if (!process.env.MONGODB_URI) {
        return null;
    }

    if (!globalThis.__mongoClientPromise) {
        const client = new MongoClient(process.env.MONGODB_URI, {
            serverApi: {
                version: ServerApiVersion.v1,
                strict: true,
                deprecationErrors: true
            },
            serverSelectionTimeoutMS: 5000,
            connectTimeoutMS: 5000
        });
        globalThis.__mongoClientPromise = client.connect();
    }

    try {
        const connectedClient = await globalThis.__mongoClientPromise;
        return connectedClient.db('forumDatabase');
    } catch (error) {
        globalThis.__mongoClientPromise = null;
        console.warn('MongoDB unavailable:', error.message);
        return null;
    }
}

async function getForumCollection() {
    const db = await getDatabase();
    return db ? db.collection('forumPosts') : null;
}

async function getCacheCollection() {
    const db = await getDatabase();
    return db ? db.collection('apiCache') : null;
}

/**
 * Read a cached entry from fast memory first, falling back to persistent MongoDB cache.
 * @param {string} key
 */
async function readCacheEntry(key) {
    const memEntry = memoryCache.get(key);
    if (memEntry) {
        return { ...memEntry, tier: 'MEMORY' };
    }

    try {
        const cacheCol = await getCacheCollection();
        if (!cacheCol) return null;

        const doc = await cacheCol.findOne({ _id: key });
        if (!doc || !doc.data) return null;

        const entry = {
            data: doc.data,
            cachedAt: doc.cachedAt ? new Date(doc.cachedAt).getTime() : Date.now(),
            expiresAt: doc.expiresAt ? new Date(doc.expiresAt).getTime() : 0
        };
        memoryCache.set(key, entry);
        return { ...entry, tier: 'DB' };
    } catch (error) {
        console.warn(`Cache DB read failed for "${key}":`, error.message);
        return null;
    }
}

/**
 * Write a fresh entry to both in-memory cache and MongoDB persistent cache.
 * @param {string} key
 * @param {any} data
 * @param {number} ttlSeconds
 */
async function writeCacheEntry(key, data, ttlSeconds) {
    const now = Date.now();
    const expiresAt = now + ttlSeconds * 1000;
    const entry = { data, cachedAt: now, expiresAt };
    memoryCache.set(key, entry);

    try {
        const cacheCol = await getCacheCollection();
        if (!cacheCol) return;

        await cacheCol.updateOne(
            { _id: key },
            {
                $set: {
                    data,
                    cachedAt: new Date(now),
                    expiresAt: new Date(expiresAt)
                }
            },
            { upsert: true }
        );
    } catch (error) {
        console.warn(`Cache DB write failed for "${key}":`, error.message);
    }
}

/**
 * Execute fetcher with TTL caching and automatic stale-on-error fallback if tokens or upstreams fail.
 * @template T
 * @param {string} key
 * @param {number} ttlSeconds
 * @param {() => Promise<T>} fetcher
 */
async function withResilientCache(key, ttlSeconds, fetcher) {
    const cached = await readCacheEntry(key);
    if (cached && Date.now() < cached.expiresAt) {
        return {
            data: cached.data,
            cacheStatus: cached.tier === 'DB' ? 'HIT-DB' : 'HIT-MEMORY',
            cachedAt: cached.cachedAt,
            stale: false
        };
    }

    try {
        const freshData = await fetcher();
        await writeCacheEntry(key, freshData, ttlSeconds);
        return {
            data: freshData,
            cacheStatus: 'MISS',
            cachedAt: Date.now(),
            stale: false
        };
    } catch (error) {
        console.warn(`Upstream fetch failed for "${key}": ${error.message}`);
        if (cached && cached.data !== undefined) {
            return {
                data: cached.data,
                cacheStatus: 'STALE-FALLBACK',
                cachedAt: cached.cachedAt,
                stale: true,
                staleReason: error.message
            };
        }
        throw error;
    }
}

/**
 * Send JSON response with cache diagnostics and adaptive Cache-Control headers.
 * @param {import('express').Response} result
 * @param {{ data: any, cacheStatus: string, cachedAt: number, stale: boolean }} cacheResult
 * @param {number} ttlSeconds
 */
function sendCachedJson(result, cacheResult, ttlSeconds = CACHE_TTL_DEFAULT) {
    const ageSeconds = Math.max(0, Math.floor((Date.now() - cacheResult.cachedAt) / 1000));
    result.set('X-Cache', cacheResult.cacheStatus);
    result.set('X-Cache-Age', String(ageSeconds));

    if (cacheResult.stale) {
        result.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');
        const payload = cacheResult.data && typeof cacheResult.data === 'object' && !Array.isArray(cacheResult.data)
            ? {
                ...cacheResult.data,
                _cache: {
                    status: 'stale',
                    cached_at: new Date(cacheResult.cachedAt).toISOString()
                }
            }
            : cacheResult.data;
        return result.json(payload);
    }

    result.set('Cache-Control', `public, s-maxage=${ttlSeconds}, stale-while-revalidate=86400`);
    return result.json(cacheResult.data);
}

/* ---------------- GITHUB API ---------------- */

// Authenticate when token is present to avoid low unauthenticated rate limits
const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN || undefined });

/**
 * Aggregate top languages across owned repositories.
 * @param {Array<any>} repositoryData
 * @param {Octokit} [client]
 * @param {number} [limit]
 */
async function getTopLanguages(repositoryData, client = octokit, limit = 5) {
    const languageResponses = await Promise.allSettled(
        repositoryData.map(r => client.repos.listLanguages({ owner: r.owner.login, repo: r.name }))
    );

    const languageTotals = {};
    for (const res of languageResponses) {
        if (res.status === 'fulfilled' && res.value && res.value.data) {
            for (const [lang, bytes] of Object.entries(res.value.data)) {
                languageTotals[lang] = (languageTotals[lang] || 0) + bytes;
            }
        }
    }

    const totalBytes = Object.values(languageTotals).reduce((s, v) => s + v, 0);
    const languagesArray = Object.entries(languageTotals)
        .map(([name, bytes]) => ({ name, bytes }))
        .sort((a, b) => b.bytes - a.bytes);

    return languagesArray.slice(0, limit).map(({ name, bytes }) => ({
        name,
        bytes,
        percentage: totalBytes ? Math.round((bytes / totalBytes) * 100) : 0
    }));
}

async function fetchGitHubProfile(username, client = octokit) {
    const [userData, repositoryData] = await Promise.all([
        client.users.getByUsername({ username }),
        client.paginate(client.repos.listForUser, { username, per_page: 100 })
    ]);

    // Exclude forks so third-party repos do not skew personal language percentages
    const ownedRepos = repositoryData.filter(r => !r.fork);
    const totalForks = ownedRepos.reduce((sum, r) => sum + (r.forks_count || 0), 0);
    const totalStars = ownedRepos.reduce((sum, r) => sum + (r.stargazers_count || 0), 0);
    const topLanguages = await getTopLanguages(ownedRepos, client, 5);

    return {
        avatar_url: userData.data.avatar_url,
        followers: userData.data.followers,
        public_repos: userData.data.public_repos,
        public_gists: userData.data.public_gists,
        created_at: userData.data.created_at,
        total_stars: totalStars,
        total_forks: totalForks,
        languages: topLanguages
    };
}

app.get('/github', async (request, result) => {
    const username = (typeof request.query.username === 'string' && request.query.username.trim()) || 'Eldeston';

    try {
        const cachedResult = await withResilientCache(`github:${username.toLowerCase()}`, CACHE_TTL_DEFAULT, async () => {
            try {
                return await fetchGitHubProfile(username, octokit);
            } catch (error) {
                if (process.env.GITHUB_TOKEN && (error.status === 401 || error.status === 403)) {
                    console.warn('GitHub token rejected, retrying unauthenticated:', error.message);
                    return fetchGitHubProfile(username, new Octokit());
                }
                throw error;
            }
        });

        sendCachedJson(result, cachedResult, CACHE_TTL_DEFAULT);
    } catch (error) {
        console.error('GitHub API error:', error.message);
        result.status(502).json({ error: error.message });
    }
});

/* ---------------- DISCORD REST API ---------------- */

async function fetchDiscordCommunity(inviteCode) {
    const invitePromise = fetchJson(
        `https://discord.com/api/v10/invites/${encodeURIComponent(inviteCode)}?with_counts=true`
    );

    const botPromise = process.env.DISCORD_TOKEN
        ? fetchJson('https://discord.com/api/v10/users/@me', {
            headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}` }
        })
        : Promise.resolve(null);

    const [inviteRes, botRes] = await Promise.allSettled([invitePromise, botPromise]);

    if (inviteRes.status !== 'fulfilled') {
        throw inviteRes.reason;
    }

    const invite = inviteRes.value;
    const bot = botRes.status === 'fulfilled' && botRes.value ? botRes.value : null;

    return {
        username: bot?.username || 'FlameBot',
        created_at: bot?.id ? decodeDiscordSnowflake(bot.id) : null,
        status: bot ? 'online' : 'offline',
        guildname: invite.guild?.name || 'FlameRender Studios™',
        memberCount: invite.approximate_member_count ?? null,
        onlineCount: invite.approximate_presence_count ?? null,
        invite_url: `https://discord.gg/${inviteCode}`
    };
}

app.get('/discord', async (request, result) => {
    const inviteCode = (typeof request.query.invite === 'string' && request.query.invite.trim()) || DEFAULT_DISCORD_INVITE;

    try {
        const cachedResult = await withResilientCache(`discord:${inviteCode}`, CACHE_TTL_DISCORD, () => fetchDiscordCommunity(inviteCode));
        sendCachedJson(result, cachedResult, CACHE_TTL_DISCORD);
    } catch (error) {
        console.error('Discord REST API error:', error.message);
        result.status(502).json({ error: error.message });
    }
});

/* ---------------- MODRINTH & CURSEFORGE APIS ---------------- */

/**
 * Fetch normalized project and latest-release metadata from Modrinth API v2.
 * @param {string} [projectId]
 */
async function fetchModrinthProject(projectId = DEFAULT_SDV_MODRINTH_ID) {
    const encoded = encodeURIComponent(projectId);
    const [project, versions] = await Promise.all([
        fetchJson(`https://api.modrinth.com/v2/project/${encoded}`),
        fetchJson(`https://api.modrinth.com/v2/project/${encoded}/version`)
    ]);

    const latestVersion = Array.isArray(versions) && versions.length > 0 ? versions[0] : null;
    const gallery = Array.isArray(project.gallery)
        ? [...project.gallery]
            .sort((a, b) => ((b.featured ? 1 : 0) - (a.featured ? 1 : 0)) || ((a.ordering ?? 0) - (b.ordering ?? 0)))
            .map(item => ({
                title: item.title || 'Super Duper Vanilla Screenshot',
                description: item.description || null,
                thumb_url: item.url || item.raw_url,
                raw_url: item.raw_url || item.url,
                featured: Boolean(item.featured),
                ordering: item.ordering ?? 0
            }))
        : [];

    return {
        id: project.id,
        slug: project.slug,
        title: project.title,
        description: project.description,
        downloads: project.downloads ?? 0,
        followers: project.followers ?? 0,
        updated: project.updated ?? null,
        published: project.published ?? null,
        game_versions: Array.isArray(project.game_versions) ? project.game_versions : [],
        latest_game_version:
            latestVersion?.game_versions?.[0] ||
            (Array.isArray(project.game_versions) ? project.game_versions[project.game_versions.length - 1] : null) ||
            null,
        loaders: Array.isArray(project.loaders) ? project.loaders : [],
        latest_version: latestVersion
            ? {
                name: latestVersion.name,
                version_number: latestVersion.version_number,
                date_published: latestVersion.date_published,
                downloads: latestVersion.downloads,
                version_type: latestVersion.version_type
            }
            : null,
        gallery,
        url: `https://modrinth.com/${project.project_type || 'shader'}/${project.slug}`,
        source: 'modrinth-api'
    };
}

/**
 * Fetch normalized CurseForge project metadata via official API (with CFWidget keyless fallback).
 * @param {string} [modId]
 */
async function fetchCurseForgeProject(modId = DEFAULT_SDV_CURSEFORGE_ID) {
    const encoded = encodeURIComponent(modId);

    if (process.env.CURSEFORGE_API_KEY) {
        try {
            const payload = await fetchJson(`https://api.curseforge.com/v1/mods/${encoded}`, {
                headers: { 'x-api-key': process.env.CURSEFORGE_API_KEY }
            });
            const mod = payload?.data;
            if (mod) {
                const latestFile = Array.isArray(mod.latestFiles) && mod.latestFiles.length > 0 ? mod.latestFiles[0] : null;
                return {
                    id: mod.id,
                    title: mod.name,
                    summary: mod.summary,
                    downloads: mod.downloadCount ?? 0,
                    thumbs_up: mod.thumbsUpCount ?? null,
                    updated: mod.dateModified ?? null,
                    published: mod.dateCreated ?? null,
                    latest_version: latestFile
                        ? {
                            name: latestFile.displayName,
                            date_published: latestFile.fileDate,
                            downloads: latestFile.downloadCount
                        }
                        : null,
                    url: mod.links?.websiteUrl || `https://www.curseforge.com/projects/${mod.id}`,
                    source: 'curseforge-api'
                };
            }
        } catch (error) {
            console.warn('Official CurseForge API failed, falling back to CFWidget:', error.message);
        }
    }

    const data = await fetchJson(`https://api.cfwidget.com/${encoded}`);
    return {
        id: data.id,
        title: data.title,
        summary: data.summary,
        downloads: data.downloads?.total ?? null,
        thumbs_up: null,
        updated: data.updated_at ?? null,
        published: data.created_at ?? null,
        latest_version: data.download
            ? {
                name: data.download.display,
                date_published: data.download.uploaded_at,
                downloads: data.download.downloads
            }
            : null,
        url: data.urls?.curseforge || `https://www.curseforge.com/projects/${modId}`,
        source: 'cfwidget'
    };
}

async function handleModrinthRequest(request, result) {
    const projectId = (typeof request.query.id === 'string' && request.query.id.trim()) || DEFAULT_SDV_MODRINTH_ID;

    try {
        const cachedResult = await withResilientCache(`modrinth:${projectId}:v2`, CACHE_TTL_DEFAULT, () => fetchModrinthProject(projectId));
        sendCachedJson(result, cachedResult, CACHE_TTL_DEFAULT);
    } catch (error) {
        console.error('Modrinth API error:', error.message);
        result.status(502).json({ error: error.message });
    }
}

async function handleCurseForgeRequest(request, result) {
    const modId = (typeof request.query.id === 'string' && request.query.id.trim()) || DEFAULT_SDV_CURSEFORGE_ID;

    try {
        const cachedResult = await withResilientCache(`curseforge:${modId}`, CACHE_TTL_DEFAULT, () => fetchCurseForgeProject(modId));
        sendCachedJson(result, cachedResult, CACHE_TTL_DEFAULT);
    } catch (error) {
        console.error('CurseForge API error:', error.message);
        result.status(502).json({ error: error.message });
    }
}

async function handleSdvRequest(request, result) {
    const cacheKey = 'sdv:super-duper-vanilla:v2';

    try {
        const cachedResult = await withResilientCache(cacheKey, CACHE_TTL_DEFAULT, async () => {
            const [modrinthRes, curseforgeRes, githubRes] = await Promise.allSettled([
                fetchModrinthProject(DEFAULT_SDV_MODRINTH_ID),
                fetchCurseForgeProject(DEFAULT_SDV_CURSEFORGE_ID),
                octokit.repos.get({ owner: 'Eldeston', repo: 'Super-Duper-Vanilla' })
            ]);

            const previous = await readCacheEntry(cacheKey);
            const prevData = previous?.data || null;

            const errors = {};
            let modrinth = modrinthRes.status === 'fulfilled'
                ? modrinthRes.value
                : ((errors.modrinth = modrinthRes.reason?.message || 'Failed'), null);

            let curseforge = curseforgeRes.status === 'fulfilled'
                ? curseforgeRes.value
                : ((errors.curseforge = curseforgeRes.reason?.message || 'Failed'), null);

            let gh = githubRes.status === 'fulfilled'
                ? githubRes.value?.data
                : ((errors.github = githubRes.reason?.message || 'Failed'), null);

            if (!modrinth && !curseforge && !gh) {
                throw new Error('All upstream SDV sources failed');
            }

            // Preserve partial cached platform values if one upstream fails so combined downloads never drop
            if (!modrinth && prevData?.modrinth) {
                modrinth = prevData.modrinth;
                errors.modrinth = `${errors.modrinth} (served cached)`;
            }
            if (!curseforge && prevData?.curseforge) {
                curseforge = prevData.curseforge;
                errors.curseforge = `${errors.curseforge} (served cached)`;
            }
            const githubData = gh
                ? {
                    stars: gh.stargazers_count,
                    forks: gh.forks_count,
                    open_issues: gh.open_issues_count,
                    pushed_at: gh.pushed_at,
                    html_url: gh.html_url
                }
                : (prevData?.github || null);

            const combinedDownloads = (modrinth?.downloads || 0) + (curseforge?.downloads || 0);

            return {
                project: 'Super Duper Vanilla',
                combined_downloads: combinedDownloads,
                modrinth,
                curseforge,
                github: githubData,
                errors,
                fetched_at: new Date().toISOString()
            };
        });

        sendCachedJson(result, cachedResult, CACHE_TTL_DEFAULT);
    } catch (error) {
        console.error('SDV aggregate API error:', error.message);
        result.status(502).json({
            project: 'Super Duper Vanilla',
            error: error.message
        });
    }
}

app.get('/api/modrinth', handleModrinthRequest);
app.get('/modrinth', handleModrinthRequest);

app.get('/api/curseforge', handleCurseForgeRequest);
app.get('/curseforge', handleCurseForgeRequest);

app.get('/api/sdv', handleSdvRequest);
app.get('/sdv', handleSdvRequest);

/* ---------------- YOUTUBE API ---------------- */

/**
 * Parse compact count strings such as "791 subscribers", "1.2K subscribers", or "26".
 * @param {string | null | undefined} text
 * @returns {number | null}
 */
function parseCompactCount(text) {
    if (typeof text !== 'string') return null;
    const match = text.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([KMB])?/i);
    if (!match) return null;

    const num = Number.parseFloat(match[1]);
    if (Number.isNaN(num)) return null;

    const suffix = (match[2] || '').toUpperCase();
    const multiplier = suffix === 'B' ? 1e9 : suffix === 'M' ? 1e6 : suffix === 'K' ? 1e3 : 1;
    return Math.round(num * multiplier);
}

/**
 * Decode basic XML/HTML entities in RSS strings.
 * @param {string | null | undefined} text
 */
function decodeXmlEntities(text) {
    if (typeof text !== 'string') return '';
    return text
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'");
}

/**
 * Fetch latest upload and channel metadata from YouTube's public Atom RSS feed.
 * @param {string} channelId
 */
async function fetchYouTubeRss(channelId) {
    const res = await fetch(
        `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`,
        {
            headers: { 'User-Agent': USER_AGENT },
            signal: AbortSignal.timeout(8000)
        }
    );

    if (!res.ok) {
        throw new Error(`YouTube RSS HTTP ${res.status}`);
    }

    const xml = await res.text();
    const head = xml.split('<entry>')[0] || '';
    const firstEntry = (xml.match(/<entry>[\s\S]*?<\/entry>/) || [])[0] || '';

    const channelTitle = decodeXmlEntities((head.match(/<title>([^<]+)<\/title>/) || [])[1]);
    const channelPublished = (head.match(/<published>([^<]+)<\/published>/) || [])[1] || null;

    const videoId = (firstEntry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1] || null;
    const videoTitle = decodeXmlEntities((firstEntry.match(/<title>([^<]+)<\/title>/) || [])[1]);
    const videoPublished = (firstEntry.match(/<published>([^<]+)<\/published>/) || [])[1] || null;

    return {
        title: channelTitle || null,
        published_at: channelPublished,
        latest_video: videoId
            ? {
                title: videoTitle || 'Latest Upload',
                url: `https://www.youtube.com/watch?v=${videoId}`,
                published: videoPublished
            }
            : null
    };
}

/**
 * Fetch YouTube channel stats via Data API v3 (when YOUTUBE_API_KEY is set) with keyless public fallback.
 * @param {string} [channelId]
 */
async function fetchYouTubeChannel(channelId = DEFAULT_YOUTUBE_CHANNEL_ID) {
    const encodedId = encodeURIComponent(channelId);
    const rssPromise = fetchYouTubeRss(channelId);

    if (process.env.YOUTUBE_API_KEY) {
        try {
            const apiPromise = fetchJson(
                `https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&id=${encodedId}&key=${encodeURIComponent(process.env.YOUTUBE_API_KEY)}`
            );
            const [apiRes, rssRes] = await Promise.allSettled([apiPromise, rssPromise]);

            if (apiRes.status === 'fulfilled') {
                const item = apiRes.value?.items?.[0];
                if (item) {
                    const rss = rssRes.status === 'fulfilled' ? rssRes.value : null;
                    const customUrl = item.snippet?.customUrl || DEFAULT_YOUTUBE_HANDLE;
                    return {
                        id: item.id,
                        title: item.snippet?.title || rss?.title || 'Frem Patalinghug',
                        handle: customUrl,
                        subscribers: Number(item.statistics?.subscriberCount) || 0,
                        subscriber_text: null,
                        views: Number(item.statistics?.viewCount) || 0,
                        videos: Number(item.statistics?.videoCount) || 0,
                        published_at: item.snippet?.publishedAt || rss?.published_at || null,
                        latest_video: rss?.latest_video || null,
                        url: `https://www.youtube.com/${customUrl}`,
                        source: 'youtube-api'
                    };
                }
            } else {
                console.warn('Official YouTube API failed, falling back to public feed:', apiRes.reason?.message);
            }
        } catch (error) {
            console.warn('Official YouTube API failed, falling back to public feed:', error.message);
        }
    }

    const htmlPromise = fetch(`https://www.youtube.com/channel/${encodedId}`, {
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9'
        },
        signal: AbortSignal.timeout(8000)
    }).then(async res => {
        if (!res.ok) throw new Error(`YouTube channel HTTP ${res.status}`);
        return res.text();
    });

    const [htmlRes, rssRes] = await Promise.allSettled([htmlPromise, rssPromise]);
    if (htmlRes.status !== 'fulfilled' && rssRes.status !== 'fulfilled') {
        throw htmlRes.reason || rssRes.reason || new Error('Failed to fetch YouTube data');
    }

    const html = htmlRes.status === 'fulfilled' ? htmlRes.value : '';
    const rss = rssRes.status === 'fulfilled' ? rssRes.value : null;

    const metaPair = html.match(
        /"accessibilityLabel"\s*:\s*"([0-9.,]+(?:\.[0-9]+)?[KMB]?\s+subscribers?)\s*,\s*([0-9.,]+(?:\.[0-9]+)?[KMB]?\s+videos?)"/i
    );

    const subText =
        metaPair?.[1] ||
        (html.match(/"subscriberCountText"\s*:\s*\{[^}]*"simpleText"\s*:\s*"([^"]+)"/) || [])[1] ||
        (html.match(/"([0-9.,]+(?:\.[0-9]+)?[KMB]?\s+subscribers?)"/i) || [])[1] ||
        null;

    const vidText =
        metaPair?.[2] ||
        (html.match(/"videosCountText"\s*:\s*\{[^}]*"runs"\s*:\s*\[\{"text"\s*:\s*"([^"]+)"/) || [])[1] ||
        (html.match(/"([0-9.,]+(?:\.[0-9]+)?[KMB]?\s+videos?)"/i) || [])[1] ||
        null;

    return {
        id: channelId,
        title: rss?.title || 'Frem Patalinghug',
        handle: DEFAULT_YOUTUBE_HANDLE,
        subscribers: parseCompactCount(subText),
        subscriber_text: subText,
        views: null,
        videos: parseCompactCount(vidText),
        published_at: rss?.published_at || null,
        latest_video: rss?.latest_video || null,
        url: `https://www.youtube.com/${DEFAULT_YOUTUBE_HANDLE}`,
        source: 'youtube-public'
    };
}

async function handleYouTubeRequest(request, result) {
    const channelId = (typeof request.query.id === 'string' && request.query.id.trim()) || DEFAULT_YOUTUBE_CHANNEL_ID;

    try {
        const cachedResult = await withResilientCache(`youtube:${channelId}`, CACHE_TTL_DEFAULT, () => fetchYouTubeChannel(channelId));
        sendCachedJson(result, cachedResult, CACHE_TTL_DEFAULT);
    } catch (error) {
        console.error('YouTube API error:', error.message);
        result.status(502).json({ error: error.message });
    }
}

app.get('/api/channel-stats', handleYouTubeRequest);
app.get('/api/youtube', handleYouTubeRequest);
app.get('/youtube', handleYouTubeRequest);

/* ---------------- ADMIN AUTH & GUESTBOOK MODERATION ---------------- */

function getAdminSecret() {
    return typeof process.env.ADMIN_SECRET === 'string' && process.env.ADMIN_SECRET.trim()
        ? process.env.ADMIN_SECRET.trim()
        : null;
}

function sha256Buffer(value) {
    return crypto.createHash('sha256').update(String(value)).digest();
}

function safeEqualStrings(a, b) {
    return crypto.timingSafeEqual(sha256Buffer(a), sha256Buffer(b));
}

function parseCookies(cookieHeader) {
    const cookies = {};
    if (typeof cookieHeader !== 'string' || !cookieHeader.trim()) {
        return cookies;
    }

    for (const part of cookieHeader.split(';')) {
        const eqIdx = part.indexOf('=');
        if (eqIdx === -1) continue;
        const key = part.slice(0, eqIdx).trim();
        const rawVal = part.slice(eqIdx + 1).trim();
        if (!key) continue;
        try {
            cookies[key] = decodeURIComponent(rawVal);
        } catch {
            cookies[key] = rawVal;
        }
    }
    return cookies;
}

function signAdminToken(secret) {
    const payload = {
        exp: Date.now() + ADMIN_SESSION_TTL_MS,
        nonce: crypto.randomBytes(8).toString('hex')
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sigB64 = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
    return `${payloadB64}.${sigB64}`;
}

function verifyAdminToken(token, secret) {
    if (typeof token !== 'string' || !token) return false;
    const parts = token.split('.');
    if (parts.length !== 2) return false;

    const [payloadB64, sigB64] = parts;
    if (!payloadB64 || !sigB64) return false;

    const expectedSig = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
    if (!safeEqualStrings(sigB64, expectedSig)) return false;

    try {
        const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
        return Boolean(payload && Number.isFinite(payload.exp) && payload.exp > Date.now());
    } catch {
        return false;
    }
}

function setAdminNoIndexHeaders(result) {
    result.setHeader('X-Robots-Tag', 'noindex, nofollow');
    result.setHeader('Cache-Control', 'no-store');
}

function buildAdminCookie(value, maxAgeSeconds, request) {
    const isHttps = Boolean(
        process.env.VERCEL
        || request.secure
        || request.headers['x-forwarded-proto'] === 'https'
    );
    const parts = [
        `${ADMIN_COOKIE_NAME}=${encodeURIComponent(value)}`,
        'HttpOnly',
        'Path=/',
        'SameSite=Strict',
        `Max-Age=${maxAgeSeconds}`
    ];
    if (isHttps) {
        parts.push('Secure');
    }
    return parts.join('; ');
}

function getClientIp(request) {
    const forwarded = request.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
        return forwarded.split(',')[0].trim();
    }
    return request.socket?.remoteAddress || 'unknown';
}

function checkLoginRateLimit(ip) {
    const now = Date.now();
    for (const [key, entry] of adminLoginAttempts.entries()) {
        if (entry.resetAt <= now) {
            adminLoginAttempts.delete(key);
        }
    }

    const record = adminLoginAttempts.get(ip);
    if (!record) {
        return { allowed: true, retryAfterSeconds: 0 };
    }
    if (record.count >= ADMIN_LOGIN_MAX_ATTEMPTS && record.resetAt > now) {
        return {
            allowed: false,
            retryAfterSeconds: Math.max(1, Math.ceil((record.resetAt - now) / 1000))
        };
    }
    return { allowed: true, retryAfterSeconds: 0 };
}

function recordFailedLogin(ip) {
    const now = Date.now();
    const existing = adminLoginAttempts.get(ip);
    if (!existing || existing.resetAt <= now) {
        adminLoginAttempts.set(ip, { count: 1, resetAt: now + ADMIN_LOGIN_WINDOW_MS });
    } else {
        existing.count += 1;
    }
}

function requireAdmin(request, result, next) {
    setAdminNoIndexHeaders(result);
    const secret = getAdminSecret();
    if (!secret) {
        return result.status(503).json({ error: 'Admin panel is not configured. Set ADMIN_SECRET.' });
    }

    const cookies = parseCookies(request.headers.cookie);
    if (!verifyAdminToken(cookies[ADMIN_COOKIE_NAME], secret)) {
        return result.status(401).json({ error: 'Authentication required.' });
    }

    next();
}

app.get('/admin', (request, result) => {
    setAdminNoIndexHeaders(result);
    result.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.get('/api/admin/session', (request, result) => {
    setAdminNoIndexHeaders(result);
    const secret = getAdminSecret();
    if (!secret) {
        return result.json({ configured: false, authenticated: false });
    }

    const cookies = parseCookies(request.headers.cookie);
    const authenticated = verifyAdminToken(cookies[ADMIN_COOKIE_NAME], secret);
    result.json({ configured: true, authenticated });
});

app.post('/api/admin/login', (request, result) => {
    setAdminNoIndexHeaders(result);
    const secret = getAdminSecret();
    if (!secret) {
        return result.status(503).json({ error: 'ADMIN_SECRET is not configured on the server.' });
    }

    const ip = getClientIp(request);
    const limit = checkLoginRateLimit(ip);
    if (!limit.allowed) {
        result.setHeader('Retry-After', String(limit.retryAfterSeconds));
        return result.status(429).json({
            error: `Too many failed login attempts. Try again in ${limit.retryAfterSeconds}s.`,
            retryAfterSeconds: limit.retryAfterSeconds
        });
    }

    const password = typeof request.body?.password === 'string' ? request.body.password : '';
    if (!password || !safeEqualStrings(password, secret)) {
        recordFailedLogin(ip);
        return result.status(401).json({ error: 'Invalid admin secret.' });
    }

    adminLoginAttempts.delete(ip);
    const token = signAdminToken(secret);
    result.setHeader('Set-Cookie', buildAdminCookie(token, Math.floor(ADMIN_SESSION_TTL_MS / 1000), request));
    result.json({ ok: true, authenticated: true });
});

app.post('/api/admin/logout', (request, result) => {
    setAdminNoIndexHeaders(result);
    result.setHeader('Set-Cookie', buildAdminCookie('', 0, request));
    result.json({ ok: true });
});

app.get('/api/admin/guestbook', requireAdmin, async (request, result) => {
    const forumPosts = await getForumCollection();
    if (!forumPosts) {
        return result.status(503).json({ error: 'Guestbook database unavailable.' });
    }

    try {
        const allPosts = await forumPosts
            .find({})
            .sort({ date: -1 })
            .toArray();

        const highlightedCount = allPosts.filter((post) => Boolean(post.isHighlighted)).length;
        const totalCount = allPosts.length;
        const pendingCount = totalCount - highlightedCount;

        const filter = typeof request.query.filter === 'string' ? request.query.filter.trim().toLowerCase() : 'all';
        let filteredPosts = allPosts;
        if (filter === 'highlighted') {
            filteredPosts = allPosts.filter((post) => Boolean(post.isHighlighted));
        } else if (filter === 'pending') {
            filteredPosts = allPosts.filter((post) => !post.isHighlighted);
        }

        const query = typeof request.query.q === 'string' ? request.query.q.trim().toLowerCase() : '';
        if (query) {
            filteredPosts = filteredPosts.filter((post) =>
                String(post.name || '').toLowerCase().includes(query)
                || String(post.email || '').toLowerCase().includes(query)
                || String(post.message || '').toLowerCase().includes(query)
            );
        }

        result.json({
            posts: filteredPosts,
            counts: {
                total: totalCount,
                highlighted: highlightedCount,
                pending: pendingCount
            }
        });
    } catch (error) {
        console.error('GET /api/admin/guestbook error:', error.message);
        result.status(503).json({ error: 'Failed to load guestbook entries.' });
    }
});

app.patch('/api/admin/guestbook/:id', requireAdmin, async (request, result) => {
    const forumPosts = await getForumCollection();
    if (!forumPosts) {
        return result.status(503).json({ error: 'Guestbook database unavailable.' });
    }

    const { id } = request.params;
    if (!ObjectId.isValid(id)) {
        return result.status(400).json({ error: 'Invalid entry ID.' });
    }

    if (typeof request.body?.isHighlighted !== 'boolean') {
        return result.status(400).json({ error: 'isHighlighted boolean is required.' });
    }

    try {
        const objectId = new ObjectId(id);
        const updateResult = await forumPosts.updateOne(
            { _id: objectId },
            { $set: { isHighlighted: request.body.isHighlighted } }
        );

        if (updateResult.matchedCount === 0) {
            return result.status(404).json({ error: 'Guestbook entry not found.' });
        }

        const updatedPost = await forumPosts.findOne({ _id: objectId });
        result.json({ ok: true, post: updatedPost });
    } catch (error) {
        console.error('PATCH /api/admin/guestbook error:', error.message);
        result.status(503).json({ error: 'Failed to update guestbook entry.' });
    }
});

app.delete('/api/admin/guestbook/:id', requireAdmin, async (request, result) => {
    const forumPosts = await getForumCollection();
    if (!forumPosts) {
        return result.status(503).json({ error: 'Guestbook database unavailable.' });
    }

    const { id } = request.params;
    if (!ObjectId.isValid(id)) {
        return result.status(400).json({ error: 'Invalid entry ID.' });
    }

    try {
        const deleteResult = await forumPosts.deleteOne({ _id: new ObjectId(id) });
        if (deleteResult.deletedCount === 0) {
            return result.status(404).json({ error: 'Guestbook entry not found.' });
        }

        result.json({ ok: true, deletedId: id });
    } catch (error) {
        console.error('DELETE /api/admin/guestbook error:', error.message);
        result.status(503).json({ error: 'Failed to delete guestbook entry.' });
    }
});

/* ---------------- FORUM (MONGO DB) ---------------- */

function checkForumLikeRateLimit(ip) {
    const now = Date.now();
    for (const [key, entry] of forumLikeAttempts.entries()) {
        if (entry.resetAt <= now) {
            forumLikeAttempts.delete(key);
        }
    }

    const record = forumLikeAttempts.get(ip);
    if (!record) {
        forumLikeAttempts.set(ip, { count: 1, resetAt: now + FORUM_LIKE_WINDOW_MS });
        return { allowed: true, retryAfterSeconds: 0 };
    }

    if (record.count >= FORUM_LIKE_MAX_ACTIONS && record.resetAt > now) {
        return {
            allowed: false,
            retryAfterSeconds: Math.max(1, Math.ceil((record.resetAt - now) / 1000))
        };
    }

    record.count += 1;
    return { allowed: true, retryAfterSeconds: 0 };
}

app.get('/forum', async (request, result) => {
    const forumPosts = await getForumCollection();
    if (!forumPosts) {
        return result.status(503).json({ error: 'Forum service unavailable.' });
    }

    try {
        const posts = await forumPosts
            .find({ isHighlighted: true }, {
                projection: {
                    _id: 1,
                    name: 1,
                    message: 1,
                    date: 1,
                    likes: 1
                }
            })
            .sort({ date: -1 })
            .toArray();

        const normalizedPosts = posts.map((post) => ({
            ...post,
            likes: Number.isFinite(Number(post.likes)) && Number(post.likes) > 0 ? Math.floor(Number(post.likes)) : 0
        }));

        result.setHeader('Cache-Control', 'no-store');
        result.json(normalizedPosts);
    } catch (error) {
        console.error('GET /forum error:', error.message);
        result.status(503).json({ error: 'Forum service unavailable.' });
    }
});

app.post('/forum', async (request, result) => {
    const forumPosts = await getForumCollection();
    if (!forumPosts) {
        return result.status(503).json({ error: 'Forum service unavailable.' });
    }

    const rawName = request.body?.name;
    const rawEmail = request.body?.email;
    const rawMessage = request.body?.message;

    if (typeof rawName !== 'string' || typeof rawMessage !== 'string') {
        return result.status(400).json({ error: 'Name and message must be strings.' });
    }

    const name = rawName.trim();
    const message = rawMessage.trim();
    const email = typeof rawEmail === 'string' && rawEmail.trim() ? rawEmail.trim() : null;

    if (!name || !message) {
        return result.status(400).json({ error: 'Missing name or message.' });
    }
    if (name.length > 80) {
        return result.status(400).json({ error: 'Name must be 80 characters or fewer.' });
    }
    if (email && email.length > 120) {
        return result.status(400).json({ error: 'Email must be 120 characters or fewer.' });
    }
    if (message.length > 1000) {
        return result.status(400).json({ error: 'Message must be 1000 characters or fewer.' });
    }

    try {
        const insertResult = await forumPosts.insertOne({
            name,
            email,
            message,
            date: new Date(),
            isHighlighted: false,
            likes: 0
        });

        result.status(201).json({ insertedId: insertResult.insertedId });
    } catch (error) {
        console.error('POST /forum error:', error.message);
        result.status(503).json({ error: 'Forum service unavailable.' });
    }
});

async function handleForumLike(request, result) {
    result.setHeader('Cache-Control', 'no-store');

    const { id } = request.params;
    if (!ObjectId.isValid(id)) {
        return result.status(400).json({ error: 'Invalid guestbook entry ID.' });
    }

    const rawAction = request.body?.action;
    const action = rawAction === undefined ? 'like' : rawAction;
    if (action !== 'like' && action !== 'unlike') {
        return result.status(400).json({ error: 'Action must be "like" or "unlike".' });
    }

    const forumPosts = await getForumCollection();
    if (!forumPosts) {
        return result.status(503).json({ error: 'Forum service unavailable.' });
    }

    const ip = getClientIp(request);
    const limit = checkForumLikeRateLimit(ip);
    if (!limit.allowed) {
        result.setHeader('Retry-After', String(limit.retryAfterSeconds));
        return result.status(429).json({
            error: `Too many like actions. Try again in ${limit.retryAfterSeconds}s.`,
            retryAfterSeconds: limit.retryAfterSeconds
        });
    }

    try {
        const objectId = new ObjectId(id);

        if (action === 'like') {
            const updated = await forumPosts.findOneAndUpdate(
                { _id: objectId, isHighlighted: true },
                { $inc: { likes: 1 } },
                { returnDocument: 'after', projection: { _id: 1, likes: 1 } }
            );

            if (!updated) {
                return result.status(404).json({ error: 'Highlighted guestbook entry not found.' });
            }

            return result.json({
                ok: true,
                id,
                likes: Math.max(0, Number(updated.likes) || 0),
                liked: true
            });
        }

        const decremented = await forumPosts.findOneAndUpdate(
            { _id: objectId, isHighlighted: true, likes: { $gt: 0 } },
            { $inc: { likes: -1 } },
            { returnDocument: 'after', projection: { _id: 1, likes: 1 } }
        );

        if (decremented) {
            return result.json({
                ok: true,
                id,
                likes: Math.max(0, Number(decremented.likes) || 0),
                liked: false
            });
        }

        const existing = await forumPosts.findOne(
            { _id: objectId, isHighlighted: true },
            { projection: { _id: 1, likes: 1 } }
        );

        if (!existing) {
            return result.status(404).json({ error: 'Highlighted guestbook entry not found.' });
        }

        return result.json({
            ok: true,
            id,
            likes: Math.max(0, Number(existing.likes) || 0),
            liked: false
        });
    } catch (error) {
        console.error('POST /api/forum/:id/like error:', error.message);
        result.status(503).json({ error: 'Forum service unavailable.' });
    }
}

app.post('/api/forum/:id/like', handleForumLike);
app.post('/forum/:id/like', handleForumLike);

/* ---------------- HEALTH CHECK ---------------- */

app.get('/api/health', (request, result) => {
    result.json({
        ok: true,
        services: {
            githubTokenConfigured: Boolean(process.env.GITHUB_TOKEN),
            curseforgeKeyConfigured: Boolean(process.env.CURSEFORGE_API_KEY),
            discordTokenConfigured: Boolean(process.env.DISCORD_TOKEN),
            youtubeKeyConfigured: Boolean(process.env.YOUTUBE_API_KEY),
            mongoConfigured: Boolean(process.env.MONGODB_URI),
            adminConfigured: Boolean(getAdminSecret())
        },
        cache: {
            memoryEntries: memoryCache.size,
            persistentMongoCache: Boolean(process.env.MONGODB_URI)
        },
        timestamp: new Date().toISOString()
    });
});

/* ---------------- START SERVER ---------------- */

if (!process.env.VERCEL) {
    app.listen(port, () => console.log(`Server running at http://localhost:${port}`));
}

export { withResilientCache };
export default app;
