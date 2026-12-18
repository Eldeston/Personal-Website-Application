/* Dynamic typewriter animation, better than using the CSS method and works for all elements */

const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Function for typing effect
function startTyping(element) {
    if (REDUCED_MOTION) return;

    const rawDelay = Number(element.dataset.typingDelay);
    const rawSpeed = Number(element.dataset.typingSpeed);
    const startDelay = Number.isFinite(rawDelay) && rawDelay >= 0 ? rawDelay : 500;
    const charSpeed = Number.isFinite(rawSpeed) && rawSpeed > 0 ? rawSpeed : 62.5;

    // Split by Unicode code points so multi-unit emojis don't render half-formed
    const chars = Array.from(element.textContent);
    element.textContent = '';

    let iterations = 0;

    function typing() {
        if (iterations >= chars.length) return;
        element.textContent += chars[iterations];
        iterations++;
        setTimeout(typing, charSpeed);
    }

    setTimeout(typing, startDelay);
}

// Create intersection observer
// Faster than onScroll and triggers once when half of the element enters view
const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        startTyping(entry.target);
        observer.unobserve(entry.target);
    });
}, { threshold: 0.5 });

// Observe all elements with the 'typing' class
document.querySelectorAll('.typing').forEach(element => {
    observer.observe(element);
});
