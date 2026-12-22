const LIKED_POSTS_STORAGE_KEY = 'eldeston_liked_posts';
const pendingLikeRequests = new Set();

function getLikedPostIds() {
    try {
        const raw = localStorage.getItem(LIKED_POSTS_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
    } catch {
        return new Set();
    }
}

function saveLikedPostIds(likedIds) {
    try {
        localStorage.setItem(LIKED_POSTS_STORAGE_KEY, JSON.stringify([...likedIds]));
    } catch {
        // Ignore storage quota or private-browsing errors
    }
}

// GET highlighted posts
async function fetchHighlightedPosts() {
    try {
        const response = await fetch('/forum', { cache: 'no-store' });

        if (!response.ok) {
            throw new Error('Failed to load highlighted posts.');
        }

        const posts = await response.json();
        return posts; // array of { _id, name, message, date, likes }
    } catch (error) {
        console.error(error);
        return [];
    }
}

// POST a like or unlike toggle for a highlighted post
async function togglePostLike(postId, action) {
    const response = await fetch(`/api/forum/${encodeURIComponent(postId)}/like`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ action })
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error(result.error || 'Failed to update like.');
    }

    return result;
}

// POST a new forum message
async function submitPost(name, email, message) {
    try {
        const response = await fetch('/forum', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ name, email, message })
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.error || 'Failed to submit post.');
        }

        return result.insertedId;
    } catch (error) {
        console.error(error);
        return null;
    }
}

// Render highlighted guestbook notes
async function renderHighlightedPosts() {
    const container = document.getElementById('highlighted-posts');
    const countEl = document.getElementById('guestbookCount');
    if (!container) return;

    const loadingEl = document.createElement('p');
    loadingEl.textContent = 'Loading...';
    container.replaceChildren(loadingEl);

    const posts = await fetchHighlightedPosts();

    if (countEl) {
        countEl.textContent = posts.length === 0
            ? 'No notes yet'
            : `${posts.length} ${posts.length === 1 ? 'note' : 'notes'}`;
    }

    if (posts.length === 0) {
        const emptyEl = document.createElement('p');
        emptyEl.textContent = 'No highlighted notes yet. Be the first to sign!';
        container.replaceChildren(emptyEl);
        return;
    }

    const likedIds = getLikedPostIds();
    const fragment = document.createDocumentFragment();
    posts.forEach(post => {
        const postId = String(post._id || '');
        const authorName = post.name || 'Anonymous';
        let currentLikes = Number.isFinite(Number(post.likes)) && Number(post.likes) > 0
            ? Math.floor(Number(post.likes))
            : 0;
        let isLiked = Boolean(postId && likedIds.has(postId));

        const card = document.createElement('div');
        card.className = 'guestbookPost';

        const messageEl = document.createElement('p');
        messageEl.className = 'guestbookMessage';
        messageEl.textContent = post.message || '';

        const footerEl = document.createElement('div');
        footerEl.className = 'guestbookFooter';

        const metaEl = document.createElement('span');
        metaEl.className = 'guestbookAuthor';
        const dateText = post.date ? new Date(post.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
        metaEl.textContent = `— ${authorName}${dateText ? ` · ${dateText}` : ''}`;

        const likeBtn = document.createElement('button');
        likeBtn.type = 'button';
        likeBtn.className = 'guestbookLikeBtn';

        const iconEl = document.createElement('span');
        iconEl.className = 'guestbookLikeIcon';
        iconEl.setAttribute('aria-hidden', 'true');

        const likeCountEl = document.createElement('span');
        likeCountEl.className = 'guestbookLikeCount';

        const updateLikeButton = (liked, likesCount) => {
            likeBtn.classList.toggle('liked', liked);
            likeBtn.setAttribute('aria-pressed', String(liked));
            likeBtn.setAttribute('aria-label', `${liked ? 'Unlike' : 'Like'} note by ${authorName} (${likesCount} ${likesCount === 1 ? 'like' : 'likes'})`);
            iconEl.textContent = liked ? '♥' : '♡';
            likeCountEl.textContent = likesCount.toLocaleString();
        };

        updateLikeButton(isLiked, currentLikes);
        likeBtn.append(iconEl, likeCountEl);

        if (postId) {
            likeBtn.addEventListener('click', async () => {
                if (pendingLikeRequests.has(postId)) return;

                const prevLiked = isLiked;
                const prevLikes = currentLikes;
                const nextLiked = !prevLiked;
                const action = nextLiked ? 'like' : 'unlike';

                pendingLikeRequests.add(postId);
                likeBtn.disabled = true;

                isLiked = nextLiked;
                currentLikes = Math.max(0, prevLikes + (nextLiked ? 1 : -1));
                if (nextLiked) {
                    likedIds.add(postId);
                } else {
                    likedIds.delete(postId);
                }
                saveLikedPostIds(likedIds);
                updateLikeButton(isLiked, currentLikes);

                try {
                    const result = await togglePostLike(postId, action);
                    isLiked = Boolean(result.liked);
                    currentLikes = Number.isFinite(Number(result.likes)) ? Math.max(0, Math.floor(Number(result.likes))) : currentLikes;
                    if (isLiked) {
                        likedIds.add(postId);
                    } else {
                        likedIds.delete(postId);
                    }
                    saveLikedPostIds(likedIds);
                    updateLikeButton(isLiked, currentLikes);
                } catch (error) {
                    console.error(error);
                    isLiked = prevLiked;
                    currentLikes = prevLikes;
                    if (prevLiked) {
                        likedIds.add(postId);
                    } else {
                        likedIds.delete(postId);
                    }
                    saveLikedPostIds(likedIds);
                    updateLikeButton(isLiked, currentLikes);
                } finally {
                    pendingLikeRequests.delete(postId);
                    likeBtn.disabled = false;
                }
            });
        } else {
            likeBtn.disabled = true;
        }

        footerEl.append(metaEl, likeBtn);
        card.append(messageEl, footerEl);
        fragment.appendChild(card);
    });

    container.replaceChildren(fragment);
}

// Example: Handle form submission
async function handleFormSubmit(event) {
    event.preventDefault();

    const name = document.getElementById('name').value.trim();
    const email = document.getElementById('email').value.trim();
    const message = document.getElementById('message').value.trim();

    const insertedId = await submitPost(name, email, message);

    if (insertedId) {
        alert('Message submitted!');
        event.target.reset();
    } else {
        alert('Failed to submit message.');
    }
}

renderHighlightedPosts();