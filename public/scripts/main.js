// Main function

const backgroundToggle = document.getElementById("mainCanvas");
const themeButton = document.getElementById("themeButton")
const header = document.querySelector("header");
const footer = document.querySelector("footer");
const main = document.querySelector("main");

themeButton.addEventListener("click", () => {
    document.documentElement.classList.toggle("themeToggle");
    themeButton.textContent = document.documentElement.classList.contains("themeToggle") ? "☀️ Light" : "🌙 Dark";
});

backgroundToggle.addEventListener("click", () => {
    header.classList.toggle("show");
    main.classList.toggle("show");
    footer.classList.toggle("show");
});

// Interactive showcase gallery + lightbox
function initGallery() {
    const thumbsContainer = document.getElementById('galleryThumbs');
    const activeImg = document.getElementById('galleryActiveImg');
    const captionEl = document.getElementById('galleryCaption');
    const prevBtn = document.querySelector('.galleryNav.prev');
    const nextBtn = document.querySelector('.galleryNav.next');
    const lightbox = document.getElementById('galleryLightbox');
    const lightboxImg = document.getElementById('lightboxImg');
    const lightboxClose = document.getElementById('lightboxClose');

    if (!thumbsContainer || !activeImg) return;

    let slides = Array.from(thumbsContainer.querySelectorAll('.galleryThumb')).map(btn => ({
        src: btn.dataset.src || '',
        thumb: btn.querySelector('img')?.src || btn.dataset.src || '',
        caption: btn.dataset.caption || ''
    })).filter(s => s.src);

    let currentIndex = 0;
    let hasInitialized = false;

    function selectSlide(index) {
        if (!slides.length) return;
        currentIndex = (index + slides.length) % slides.length;
        const slide = slides[currentIndex];

        if (hasInitialized) {
            activeImg.classList.remove('gallerySwap');
            requestAnimationFrame(() => activeImg.classList.add('gallerySwap'));
        }
        hasInitialized = true;

        activeImg.src = slide.src;
        activeImg.alt = slide.caption;
        if (captionEl) {
            captionEl.textContent = `${currentIndex + 1} / ${slides.length} · ${slide.caption}`;
        }

        Array.from(thumbsContainer.children).forEach((thumb, i) => {
            thumb.classList.toggle('active', i === currentIndex);
        });
    }

    function renderThumbs() {
        const fragment = document.createDocumentFragment();
        slides.forEach((slide, index) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `galleryThumb${index === 0 ? ' active' : ''}`;
            btn.dataset.src = slide.src;
            btn.dataset.caption = slide.caption;

            const img = document.createElement('img');
            img.src = slide.thumb || slide.src;
            img.alt = slide.caption;
            img.loading = 'lazy';

            btn.appendChild(img);
            btn.addEventListener('click', () => selectSlide(index));
            fragment.appendChild(btn);
        });

        thumbsContainer.replaceChildren(fragment);
        selectSlide(0);
    }

    renderThumbs();

    if (prevBtn) prevBtn.addEventListener('click', () => selectSlide(currentIndex - 1));
    if (nextBtn) nextBtn.addEventListener('click', () => selectSlide(currentIndex + 1));

    if (lightbox && lightboxImg) {
        activeImg.addEventListener('click', () => {
            lightboxImg.src = activeImg.src;
            lightboxImg.alt = activeImg.alt;
            lightbox.showModal();
        });

        if (lightboxClose) {
            lightboxClose.addEventListener('click', () => lightbox.close());
        }

        lightbox.addEventListener('click', event => {
            if (event.target === lightbox) lightbox.close();
        });
    }

    window.updateGallerySlides = function (newSlides) {
        if (!Array.isArray(newSlides)) return;
        const validSlides = newSlides.filter(s => s && s.src);
        if (!validSlides.length) return;
        slides = validSlides;
        renderThumbs();
    };
}

// Subtle scroll-reveal for portfolio articles
function initScrollReveal() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const articles = document.querySelectorAll('main article');
    if (!articles.length) return;

    const revealObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            entry.target.classList.add('isVisible');
            revealObserver.unobserve(entry.target);
        });
    }, {
        threshold: 0.06,
        rootMargin: '0px 0px -24px 0px'
    });

    articles.forEach(article => {
        article.classList.add('revealReady');
        revealObserver.observe(article);
    });
}

function initAutoHideScrollbars() {
    const timers = new WeakMap();

    document.addEventListener('scroll', event => {
        const target = event.target === document ? document.documentElement : event.target;
        if (!target || !target.classList) return;

        target.classList.add('isScrolling');
        const prevTimer = timers.get(target);
        if (prevTimer) clearTimeout(prevTimer);

        timers.set(target, setTimeout(() => {
            target.classList.remove('isScrolling');
            timers.delete(target);
        }, 900));
    }, { capture: true, passive: true });
}

// Call on page load
document.addEventListener('DOMContentLoaded', () => {
    themeButton.classList.toggle("show");
    header.classList.toggle("show");
    main.classList.toggle("show");
    footer.classList.toggle("show");

    initScrollReveal();
    initAutoHideScrollbars();
    initGallery();

    const waveHand = document.querySelector('.waveHand.waveLoad');
    if (waveHand) {
        waveHand.addEventListener('animationend', () => waveHand.classList.remove('waveLoad'), { once: true });
    }

    // Replace with dynamic username if needed
    fetchGithubStats('eldeston');
    // Replace with dynamic guild id if needed
    fetchDiscordStats('604061216779796492');
    // Fetch live Super Duper Vanilla stats
    fetchSdvStats();
    // Fetch live YouTube stats
    fetchYouTubeStats();

    const copyrightYear = document.getElementById('copyrightYear');
    if (copyrightYear) copyrightYear.textContent = new Date().getFullYear();
});