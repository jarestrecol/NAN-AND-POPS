(() => {
    'use strict';

    const game = document.getElementById('scoop-game');
    if (!game) return;

    // The gallery owns the menu names and photos. Card IDs also identify shared challenges.
    const rounds = new Map();
    for (const item of document.querySelectorAll('#gallery [data-scoop-id]')) {
        const id = item.dataset.scoopId;
        const label = item.querySelector('p');
        rounds.set(id, {
            id, name: label.textContent.trim(), lang: label.lang || 'en',
            photo: item.querySelector('img').getAttribute('src'), decoy: item.dataset.decoy
        });
    }
    const ids = [...rounds.keys()];
    if (!ids.length) return;

    const stage = game.querySelector('.scoop-stage');
    const play = game.querySelector('.scoop-play');
    const foil = game.querySelector('.scoop-foil');
    const ink = foil.getContext('2d');
    const portrait = game.querySelector('.scoop-portrait');
    const photoFallback = game.querySelector('.scoop-photo-fallback');
    const choices = [...game.querySelectorAll('.scoop-choice')];
    const revealButton = game.querySelector('[data-reveal]');
    const nextButton = game.querySelector('[data-next]');
    const shareButton = game.querySelector('[data-share]');
    const shareStatus = game.querySelector('.scoop-share-status');
    const shareLink = game.querySelector('.scoop-link');
    const burst = game.querySelector('.scoop-streamers');
    const missedGuess = game.querySelector('.scoop-miss');
    const caption = game.querySelector('[data-caption]');
    const mysteryCaption = caption.textContent;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const rubbed = new Set();
    let pointer = null;
    let previousPoint = null;
    let round;
    let drawn = [];
    let correctSide = 0;
    let guessedCorrectly = false;
    let animation = 0;
    const deckKey = 'nanpops.game.drawn';
    function readSetting(key) {
        try { return localStorage.getItem(key); } catch { return null; }
    }
    function saveSetting(key, value) {
        try { localStorage.setItem(key, value); } catch { /* Play still works in memory. */ }
    }
    function selectCard(sharedId) {
        const saved = readSetting(deckKey);
        if (saved) {
            try {
                const list = JSON.parse(saved);
                if (Array.isArray(list)) drawn = [...new Set(list.filter(id => rounds.has(id)))];
            } catch { /* Ignore an unreadable history. */ }
        }
        let id = sharedId;
        if (!rounds.has(id)) {
            const last = drawn[drawn.length - 1];
            if (drawn.length === ids.length) drawn = [];
            const available = ids.filter(id => !drawn.includes(id) && (ids.length === 1 || id !== last));
            id = available[Math.floor(Math.random() * available.length)];
        }
        if (!drawn.includes(id)) drawn.push(id);
        saveSetting(deckKey, JSON.stringify(drawn));
        round = rounds.get(id);
        correctSide = Math.random() < .5 ? 0 : 1;
    }

    function setStep(step) {
        game.dataset.step = step;
        play.querySelectorAll('[data-step]').forEach(panel => {
            panel.hidden = panel.dataset.step !== step;
        });
        play.querySelector('[data-result-actions]').hidden = step !== 'result';
    }

    // Fixed drawing coordinates keep the scratch mask intact through screen rotation.
    function printFoil() {
        if (!ink) {
            foil.classList.add('scoop-foil-fallback');
            return;
        }
        foil.width = 560;
        foil.height = 500;
        const palette = getComputedStyle(game);
        ink.fillStyle = palette.getPropertyValue('--foil');
        ink.fillRect(0, 0, 560, 500);
        ink.save();
        ink.translate(280, 250);
        ink.strokeStyle = palette.getPropertyValue('--rim');
        ink.globalAlpha = .85;
        // Engraved waves fan out around the center like the foil on a raffle ticket.
        for (let band = 0; band < 52; band++) {
            ink.beginPath();
            for (let i = 0; i <= 240; i++) {
                const a = i * Math.PI / 120;
                const radius = 36 + band * 8 + Math.sin(a * 6 + band * .13) * (9 + band * .35);
                const x = Math.cos(a) * radius * 1.12;
                const y = Math.sin(a) * radius;
                if (i === 0) ink.moveTo(x, y);
                else ink.lineTo(x, y);
            }
            ink.closePath();
            ink.stroke();
        }
        ink.globalAlpha = 1;
        ink.rotate(-.12);
        ink.beginPath();
        ink.ellipse(0, 0, 104, 126, 0, 0, 2 * Math.PI);
        ink.fillStyle = palette.getPropertyValue('--foil');
        ink.fill();
        ink.lineWidth = 3;
        ink.stroke();
        ink.beginPath();
        ink.ellipse(0, 0, 96, 118, 0, 0, 2 * Math.PI);
        ink.lineWidth = 1;
        ink.stroke();
        ink.textAlign = 'center';
        ink.fillStyle = palette.getPropertyValue('--ink');
        ink.font = 'bold italic 189px Georgia, serif';
        ink.fillText('?', -4, 62);
        ink.font = '26px Georgia, serif';
        ink.fillText('✦', 0, -76);
        ink.fillText('✦', 0, 99);
        ink.restore();
    }

    function stopBurst() {
        cancelAnimationFrame(animation);
        burst.getContext('2d')?.clearRect(0, 0, burst.width, burst.height);
    }

    function celebrate() {
        const pen = burst.getContext('2d');
        if (!pen || reducedMotion.matches) return;
        const width = burst.clientWidth;
        const height = burst.clientHeight;
        const scale = Math.min(devicePixelRatio || 1, 2);
        burst.width = width * scale;
        burst.height = height * scale;
        pen.scale(scale, scale);
        const palette = getComputedStyle(game);
        const colors = ['--dark-pink', '--pastel-blue', '--soft-pink', '--vintage-pink', '--creamy-vanilla']
            .map(token => palette.getPropertyValue(token));
        const pieces = Array.from({ length: 44 }, (_, i) => {
            const side = i % 2 ? 1 : -1;
            return {
                startX: width * (.50 + side * .12),
                vx: side * (.08 + Math.random() * .32) * width,
                vy: -(.37 + Math.random() * .55) * height,
                spin: (Math.random() - .5) * 13,
                phase: Math.random() * 6,
                color: colors[i % colors.length],
                ribbon: i % 3 === 0
            };
        });
        const started = performance.now();
        const draw = now => {
            const t = (now - started) / 1000;
            pen.clearRect(0, 0, width, height);
            if (t > 1.45 || reducedMotion.matches) return;
            for (const p of pieces) {
                pen.save();
                pen.translate(p.startX + p.vx * t, height * .58 + p.vy * t + height * .58 * t * t);
                pen.rotate(p.phase + p.spin * t);
                pen.globalAlpha = Math.min(1, (1.45 - t) * 3);
                pen.fillStyle = pen.strokeStyle = p.color;
                if (p.ribbon) {
                    pen.lineWidth = 3.5;
                    pen.beginPath();
                    pen.moveTo(0, 0);
                    for (let k = 1; k <= 30; k++) {
                        pen.lineTo(Math.sin(k * .32 + t * 8 + p.phase) * 4.5, k * 1.2);
                    }
                    pen.stroke();
                } else {
                    pen.fillRect(-3.5, -2.5, 8, 5);
                }
                pen.restore();
            }
            animation = requestAnimationFrame(draw);
        };
        animation = requestAnimationFrame(draw);
    }

    function endStroke() {
        if (pointer !== null && foil.hasPointerCapture(pointer)) foil.releasePointerCapture(pointer);
        pointer = null;
        previousPoint = null;
    }

    function loadCard(sharedId) {
        endStroke();
        stopBurst();
        rubbed.clear();
        selectCard(sharedId);
        game.dataset.theme = ['pink', 'blue', 'rose'][(Number(round.id) - 1) % 3];
        choices.forEach((button, i) => {
            const name = button.querySelector('b');
            name.textContent = i === correctSide ? round.name : round.decoy;
            name.lang = i === correctSide ? round.lang : 'en';
        });
        setStep('guess');
        missedGuess.hidden = true;
        printFoil();
        portrait.hidden = false;
        photoFallback.hidden = true;
        portrait.src = round.photo;
        game.querySelector('[data-caption-size]').textContent = round.name;
        shareLink.hidden = true;
        shareStatus.textContent = '';
        caption.removeAttribute('lang');
        caption.textContent = mysteryCaption;
    }

    function reveal() {
        if (game.dataset.step !== 'scratch') return;
        endStroke();
        if (!guessedCorrectly) {
            missedGuess.querySelector('.scoop-strike').textContent = round.decoy;
            missedGuess.hidden = false;
        }
        setStep('result');
        caption.lang = round.lang;
        caption.textContent = round.name;
        const name = document.createElement('span');
        name.lang = round.lang;
        name.textContent = round.name;
        const feedback = guessedCorrectly ? 'You got it! The flavor is ' : 'Not quite! Our flavor is ';
        game.querySelector('[data-answer-text]').replaceChildren(feedback, name, '.');
        game.querySelector('[data-answer]').focus({ preventScroll: true });
        if (guessedCorrectly) celebrate();
    }

    // Erase the actual cover and track traversed cells. Retracing a spot adds no progress.
    function scratch(event) {
        if (pointer !== event.pointerId || !ink) return;
        const rect = foil.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width * foil.width;
        const y = (event.clientY - rect.top) / rect.height * foil.height;
        const from = previousPoint || { x, y };
        ink.save();
        ink.globalCompositeOperation = 'destination-out';
        ink.lineCap = 'round';
        ink.lineWidth = 76;
        ink.beginPath();
        ink.moveTo(from.x, from.y);
        ink.lineTo(x + .01, y);
        ink.stroke();
        ink.restore();
        const steps = Math.max(1, Math.ceil(Math.hypot(x - from.x, y - from.y) / 20));
        for (let i = 1; i <= steps; i++) {
            const col = Math.floor((from.x + (x - from.x) * i / steps) / 35);
            const row = Math.floor((from.y + (y - from.y) * i / steps) / 35);
            if (col >= 0 && col < 16 && row >= 0 && row < 15) rubbed.add(row * 16 + col);
        }
        previousPoint = { x, y };
    }

    choices.forEach((button, index) => button.addEventListener('click', async () => {
        if (game.dataset.step !== 'guess') return;
        guessedCorrectly = index === correctSide;
        setStep('loading');
        // Keep the foil intact until the selected round's image is ready to paint.
        portrait.loading = 'eager';
        try {
            await portrait.decode();
        } catch {
            portrait.hidden = true;
            photoFallback.hidden = false;
        }
        setStep('scratch');
        if (document.activeElement === document.body || document.activeElement === button) {
            revealButton.focus({ preventScroll: true });
        }
    }));
    foil.addEventListener('pointerdown', event => {
        if (game.dataset.step !== 'scratch' || pointer !== null || event.button !== 0 || !ink) return;
        pointer = event.pointerId;
        foil.setPointerCapture(pointer);
        scratch(event);
    });
    foil.addEventListener('pointermove', scratch);
    foil.addEventListener('pointerup', event => {
        if (event.pointerId !== pointer) return;
        endStroke();
        if (rubbed.size >= 20) reveal();
    });
    for (const type of ['pointercancel', 'lostpointercapture']) {
        foil.addEventListener(type, event => { if (event.pointerId === pointer) endStroke(); });
    }
    revealButton.addEventListener('click', reveal);
    nextButton.addEventListener('click', () => {
        if (game.dataset.step !== 'result') return;
        loadCard();
        game.querySelector('#scoop-guess-title').focus({ preventScroll: true });
    });

    shareButton.addEventListener('click', async () => {
        const sharedRound = round;
        const url = new URL(location.pathname, location.origin);
        url.searchParams.set('scoop', sharedRound.id);
        url.hash = 'scoop-game';
        try {
            if (navigator.share) {
                await navigator.share({
                    title: game.querySelector('#scoop-title').textContent,
                    text: 'Which flavor is on the Nan & Pops menu? Take a guess!',
                    url: url.href
                });
                return;
            }
        } catch (error) {
            if (error.name === 'AbortError') return;
        }
        if (sharedRound !== round || game.dataset.step !== 'result') return;
        try {
            await navigator.clipboard.writeText(url.href);
            if (sharedRound !== round || game.dataset.step !== 'result') return;
            shareStatus.textContent = 'Link copied!';
        } catch {
            if (sharedRound !== round || game.dataset.step !== 'result') return;
            shareLink.value = url.href;
            shareLink.hidden = false;
            shareLink.select();
            shareStatus.textContent = 'Copy this link to share the challenge.';
        }
    });
    shareButton.hidden = !['https:', 'http:'].includes(location.protocol);

    stage.hidden = false;
    play.hidden = false;
    loadCard(new URLSearchParams(location.search).get('scoop'));
    if ('IntersectionObserver' in window) {
        new IntersectionObserver(([entry]) => {
            document.body.classList.toggle('scoop-game-in-view', entry.isIntersecting);
        }).observe(game);
    }
})();
