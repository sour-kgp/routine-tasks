// Header clock (the same design as the Windows and Android apps): the figures reach from the top of the day name's
// capitals to the week line's baseline, a small am/pm sits level with the top of the figures, and the divider spans
// the same height. Sizes come from the fonts actually used, so any system font lines up.
(() => {
    const ctx = document.createElement("canvas").getContext("2d");
    const fontOf = (el, size) => {
        const cs = getComputedStyle(el);
        return `${cs.fontStyle} ${cs.fontWeight} ${size ?? cs.fontSize} ${cs.fontFamily}`;
    };
    const ascent = (el, text, size) => { ctx.font = fontOf(el, size); return ctx.measureText(text).actualBoundingBoxAscent; };
    const baseline = el => {
        const probe = document.createElement("span");
        probe.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
        el.appendChild(probe);
        const y = probe.getBoundingClientRect().top;
        probe.remove();
        return y;
    };

    function fit() {
        const g = document.getElementById("clock-group");
        if (!g) return;
        const clock = g.querySelector(".clock"), digits = g.querySelector(".clock-digits");
        const ampm = g.querySelector(".clock-ampm"), sep = g.querySelector(".clock-sep");
        const day = g.querySelector(".dow"), week = g.querySelector(".week-line");
        for (const el of [clock, digits, ampm, sep]) el?.removeAttribute("style");
        // Narrow windows show the clock and day only (see app.css, which centres them): the am/pm still sits level
        // with the top of the figures.
        if (!week || getComputedStyle(week).display === "none") {
            if (ampm) {
                const figuresTop = baseline(digits) - ascent(digits, "0");
                const letters = /[a-z]/.test(ampm.textContent) ? "x" : "H";
                ampm.style.cssText = `position:relative;top:${figuresTop - (baseline(ampm) - ascent(ampm, letters))}px`;
            }
            return;
        }

        const top = baseline(day) - ascent(day, "H");
        const bottom = baseline(week);
        const span = bottom - top;
        const capRatio = ascent(digits, "0123456789", "100px") / 100;
        if (!(span > 0 && capRatio > 0)) return;
        const size = span / capRatio;
        const groupTop = g.getBoundingClientRect().top;
        clock.style.cssText = "position:relative;align-self:stretch";
        digits.style.cssText = `position:absolute;top:0;font-size:${size}px;line-height:1`;
        // Stand the figures on the week line's baseline.
        digits.style.top = `${bottom - baseline(digits)}px`;
        const figuresTop = bottom - ascent(digits, "0", `${size}px`);
        const gap = 4;
        let x = 0;
        const ampmFirst = !!ampm && ampm.nextElementSibling === digits;
        if (ampm) {
            ampm.style.cssText = "position:absolute;top:0;line-height:1";
            const letters = /[a-z]/.test(ampm.textContent) ? "x" : "H";
            ampm.style.top = `${figuresTop - (baseline(ampm) - ascent(ampm, letters))}px`;
            if (ampmFirst) { ampm.style.left = "0px"; x = ampm.offsetWidth + gap; }
        }
        digits.style.left = `${x}px`;
        x += digits.offsetWidth;
        if (ampm && !ampmFirst) { ampm.style.left = `${x + gap}px`; x += gap + ampm.offsetWidth; }
        clock.style.width = `${Math.ceil(x)}px`;
        sep.style.cssText = `align-self:flex-start;margin:${top - groupTop}px 0 0;height:${span}px`;
    }

    let queued = false;
    const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; fitQuietly(); }); } };
    // Blazor re-renders the header each minute; the probes fit() adds and removes are its own, so they're dropped.
    const watch = new MutationObserver(later);
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    const fitQuietly = () => { fit(); watch.takeRecords(); };
    addEventListener("resize", later);
    document.fonts?.ready.then(later);
})();
