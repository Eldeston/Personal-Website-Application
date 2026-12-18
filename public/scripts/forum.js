// GET highlighted posts
async function fetchHighlightedPosts() {
    try {
        const response = await fetch('/forum');

        if (!response.ok) {
            throw new Error('Failed to load highlighted posts.');
        }

        const posts = await response.json();
        return posts; // array of { _id, name, message, date }
    } catch (error) {
        console.error(error);
        return [];
    }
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

    const fragment = document.createDocumentFragment();
    posts.forEach(post => {
        const card = document.createElement('div');
        card.className = 'guestbookPost';

        const messageEl = document.createElement('p');
        messageEl.className = 'guestbookMessage';
        messageEl.textContent = post.message || '';

        const metaEl = document.createElement('span');
        metaEl.className = 'guestbookAuthor';
        const dateText = post.date ? new Date(post.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
        metaEl.textContent = `— ${post.name || 'Anonymous'}${dateText ? ` · ${dateText}` : ''}`;

        card.append(messageEl, metaEl);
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