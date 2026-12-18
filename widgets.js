const widgetCleanups = new Map();

function registerWidgetCleanup(widgetId, cleanupFn) {
    runWidgetCleanup(widgetId);
    if (typeof cleanupFn === 'function') {
        widgetCleanups.set(widgetId, cleanupFn);
    }
}

function runWidgetCleanup(widgetId) {
    const fn = widgetCleanups.get(widgetId);
    if (fn) {
        try { fn(); } catch (err) { console.warn('Cleanup error:', err); }
        widgetCleanups.delete(widgetId);
    }
}

function runAllWidgetCleanups() {
    for (const [id, fn] of widgetCleanups.entries()) {
        try { fn(); } catch (_) {}
    }
    widgetCleanups.clear();
}


const RICH_TEXT_ALLOWED_TAGS = new Set([
    'H2', 'H3', 'P', 'DIV', 'BR', 'UL', 'OL', 'LI', 'STRONG', 'B',
    'EM', 'I', 'U', 'SPAN', 'A', 'BLOCKQUOTE'
]);
const RICH_TEXT_ALLOWED_STYLES = new Set([
    'color', 'background-color', 'font-size', 'font-weight',
    'font-style', 'text-decoration', 'text-align'
]);

function sanitizeRichHtml(html) {
    const template = document.createElement('template');
    template.innerHTML = String(html || '');
    const walk = (node) => {
        Array.from(node.childNodes).forEach(child => {
            if (child.nodeType === Node.COMMENT_NODE) { child.remove(); return; }
            if (child.nodeType !== Node.ELEMENT_NODE) return;
            if (!RICH_TEXT_ALLOWED_TAGS.has(child.tagName)) {
                if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED',
                     'LINK', 'META', 'FORM'].includes(child.tagName)) {
                    child.remove();
                } else {
                    child.replaceWith(document.createTextNode(child.textContent || ''));
                }
                return;
            }
            Array.from(child.attributes).forEach(attr => {
                const name = attr.name.toLowerCase();
                if (name === 'style') {
                    const kept = [];
                    attr.value.split(';').forEach(decl => {
                        const idx = decl.indexOf(':');
                        if (idx < 0) return;
                        const prop = decl.slice(0, idx).trim().toLowerCase();
                        const val = decl.slice(idx + 1).trim();
                        if (RICH_TEXT_ALLOWED_STYLES.has(prop) &&
                            !/url\s*\(|expression|javascript:/i.test(val)) {
                            kept.push(prop + ': ' + val);
                        }
                    });
                    if (kept.length) child.setAttribute('style', kept.join('; '));
                    else child.removeAttribute('style');
                } else if (child.tagName === 'A' && name === 'href') {
                    if (!/^(https?:|mailto:)/i.test(attr.value.trim())) {
                        child.removeAttribute('href');
                    } else {
                        child.setAttribute('rel', 'noopener noreferrer');
                    }
                } else {
                    child.removeAttribute(attr.name);
                }
            });
            walk(child);
        });
    };
    walk(template.content);
    return template.innerHTML;
}


/* ==========================================================================
   CANVAS BACKGROUND, YOUTUBE IFRAME API & WIDGET MOUNTING
   ========================================================================== */
let ytApiReadyPromise = null;

function ensureYouTubeIframeApi() {
    if (window.YT && typeof window.YT.Player === 'function') {
        return Promise.resolve(window.YT);
    }
    if (ytApiReadyPromise) return ytApiReadyPromise;

    ytApiReadyPromise = new Promise((resolve) => {
        const prevCallback = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => {
            if (typeof prevCallback === 'function') {
                try { prevCallback(); } catch (_) {}
            }
            resolve(window.YT);
        };
        if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
            const tag = document.createElement('script');
            tag.src = 'https://www.youtube.com/iframe_api';
            tag.async = true;
            document.head.appendChild(tag);
        }
    });
    return ytApiReadyPromise;
}

function formatVideoTimestamp(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hrs > 0) {
        return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${mins}:${String(secs).padStart(2, '0')}`;
}

function stopBgVideoProgressLoop() {
    if (state.bgVideoProgressTimer) {
        clearInterval(state.bgVideoProgressTimer);
        state.bgVideoProgressTimer = null;
    }
}

function unmountBackgroundVideo() {
    stopBgVideoProgressLoop();
    if (state.bgYtPlayer) {
        try { state.bgYtPlayer.destroy(); } catch (_) {}
        state.bgYtPlayer = null;
    }
    const videoLayer = document.getElementById('bgVideoLayer');
    if (videoLayer) {
        const vid = videoLayer.querySelector('video');
        if (vid) {
            try {
                vid.pause();
                vid.removeAttribute('src');
                vid.load();
            } catch (_) {}
        }
        videoLayer.innerHTML = '';
        videoLayer.classList.add('hidden');
    }
    const muteChip = document.getElementById('bgVideoMuteChipBtn');
    if (muteChip) {
        muteChip.classList.add('hidden');
        muteChip.classList.remove('flex');
    }
    const controlsBar = document.getElementById('bgVideoControlsBar');
    if (controlsBar) {
        controlsBar.classList.add('hidden');
        controlsBar.classList.remove('flex');
    }
    state.bgVideoPaused = false;
    state.bgVideoScrubbing = false;
}

function postYouTubeBgCommand(funcName, args = []) {
    if (state.bgYtPlayer && typeof state.bgYtPlayer[funcName] === 'function') {
        try {
            state.bgYtPlayer[funcName](...args);
            return;
        } catch (_) {}
    }
    const iframe = document.querySelector('#bgVideoLayer iframe');
    if (!iframe || !iframe.contentWindow) return;
    try {
        iframe.contentWindow.postMessage(JSON.stringify({
            event: 'command',
            func: funcName,
            args
        }), '*');
    } catch (_) {}
}

function getBgVideoEffectiveVolume(screen) {
    if (!screen) return 0;
    if (screen.bgVideoMuted) return 0;
    if (typeof screen.bgVideoVolume === 'number') {
        return Math.max(0, Math.min(100, Math.round(screen.bgVideoVolume)));
    }
    return screen.bgVideoMuted === false ? 60 : 0;
}

function setBgVideoVolumeLevel(screen, nextVol, persist = false) {
    if (!screen) return;
    const clamped = Math.max(0, Math.min(100, Math.round(Number(nextVol) || 0)));
    screen.bgVideoVolume = clamped;
    screen.bgVideoMuted = clamped === 0;

    const vidEl = document.querySelector('#bgVideoLayer video');
    if (vidEl) {
        vidEl.volume = clamped / 100;
        vidEl.muted = clamped === 0;
        if (clamped > 0 && !state.bgVideoPaused) {
            vidEl.play().catch(() => {});
        }
    } else {
        if (clamped === 0) {
            postYouTubeBgCommand('setVolume', [0]);
            postYouTubeBgCommand('mute', []);
        } else {
            postYouTubeBgCommand('unMute', []);
            postYouTubeBgCommand('setVolume', [clamped]);
        }
    }

    syncBgVideoControlsUI(screen);
    if (persist) scheduleWorkspaceSave();
}

function getBgVideoPlaybackMetrics() {
    const vidEl = document.querySelector('#bgVideoLayer video');
    if (vidEl) {
        const dur = Number.isFinite(vidEl.duration) ? vidEl.duration : 0;
        const cur = Number.isFinite(vidEl.currentTime) ? vidEl.currentTime : 0;
        return { current: cur, duration: dur };
    }
    if (state.bgYtPlayer && typeof state.bgYtPlayer.getCurrentTime === 'function' && typeof state.bgYtPlayer.getDuration === 'function') {
        try {
            const cur = Number(state.bgYtPlayer.getCurrentTime()) || 0;
            const dur = Number(state.bgYtPlayer.getDuration()) || 0;
            return { current: cur, duration: dur };
        } catch (_) {}
    }
    return { current: 0, duration: 0 };
}

function seekBgVideoToSeconds(targetSeconds) {
    const sec = Math.max(0, Number(targetSeconds) || 0);
    const vidEl = document.querySelector('#bgVideoLayer video');
    if (vidEl) {
        try { vidEl.currentTime = sec; } catch (_) {}
        return;
    }
    postYouTubeBgCommand('seekTo', [sec, true]);
}

function startBgVideoProgressLoop() {
    stopBgVideoProgressLoop();
    state.bgVideoProgressTimer = setInterval(() => {
        if (state.bgVideoScrubbing || document.hidden) return;
        const screen = getActiveScreen();
        if (!screen || screen.bgType !== 'video') {
            stopBgVideoProgressLoop();
            return;
        }
        const { current, duration } = getBgVideoPlaybackMetrics();
        const curEl = document.getElementById('bgVidCurrentTime');
        const durEl = document.getElementById('bgVidDurationTime');
        const scrubEl = document.getElementById('bgVidScrubSlider');

        if (curEl) curEl.textContent = formatVideoTimestamp(current);
        if (durEl) durEl.textContent = duration > 0 ? formatVideoTimestamp(duration) : '0:00';
        if (scrubEl && duration > 0) {
            const ratio = Math.max(0, Math.min(1, current / duration));
            scrubEl.value = String(Math.round(ratio * 1000));
        }
    }, 500);
}

function syncBgVideoControlsUI(screen) {
    const controlsBar = document.getElementById('bgVideoControlsBar');
    const muteChip = document.getElementById('bgVideoMuteChipBtn');
    if (!screen) return;

    const isVideoActive = screen.bgType === 'video' && Boolean((screen.bgVideoUrl || '').trim());
    if (!isVideoActive) {
        if (controlsBar) {
            controlsBar.classList.add('hidden');
            controlsBar.classList.remove('flex');
        }
        if (muteChip) {
            muteChip.classList.add('hidden');
            muteChip.classList.remove('flex');
        }
        return;
    }

    const vol = getBgVideoEffectiveVolume(screen);
    const isMuted = vol === 0;
    const isPaused = Boolean(state.bgVideoPaused);
    const isDimmed = screen.bgVideoDim !== false;

    if (controlsBar) {
        controlsBar.classList.remove('hidden');
        controlsBar.classList.add('flex');
    }

    const playIcon = document.getElementById('bgVidPlayPauseIcon');
    if (playIcon) playIcon.setAttribute('data-lucide', isPaused ? 'play' : 'pause');

    const volIconName = isMuted ? 'volume-x' : vol < 50 ? 'volume-1' : 'volume-2';
    const vidMuteIcon = document.getElementById('bgVidMuteIcon');
    if (vidMuteIcon) vidMuteIcon.setAttribute('data-lucide', volIconName);

    const volSlider = document.getElementById('bgVidVolumeSlider');
    const volLabel = document.getElementById('bgVidVolumeLabel');
    if (volSlider) volSlider.value = String(vol);
    if (volLabel) volLabel.textContent = `${vol}%`;

    const dimBtn = document.getElementById('bgVidDimToggleBtn');
    if (dimBtn) {
        dimBtn.classList.toggle('bg-indigo-100', isDimmed);
        dimBtn.classList.toggle('text-indigo-700', isDimmed);
        dimBtn.classList.toggle('bg-slate-100', !isDimmed);
        dimBtn.classList.toggle('text-slate-700', !isDimmed);
    }

    if (muteChip) {
        muteChip.classList.remove('hidden');
        muteChip.classList.add('flex');
        const muteLabel = document.getElementById('bgVideoMuteLabel');
        const muteIcon = document.getElementById('bgVideoMuteIcon');
        if (muteLabel) muteLabel.textContent = isMuted ? 'Muted' : `${vol}%`;
        if (muteIcon) muteIcon.setAttribute('data-lucide', volIconName);
    }

    refreshIcons();
}

function syncBgVideoMuteChip(screen) {
    syncBgVideoControlsUI(screen);
}


/* ==========================================================================
   CLICK-TO-CONFIGURE WIDGET SETTINGS POPOVER
   ========================================================================== */
function closeWidgetSettingsPopover() {
    const pop = document.getElementById('widgetSettingsPopover');
    if (pop) pop.classList.add('hidden');
    if (state.selectedWidgetId) {
        document.querySelector(`[data-widget-id="${state.selectedWidgetId}"]`)?.classList.remove('is-selected');
        state.selectedWidgetId = null;
    }
}

function openWidgetSettingsPopover(widget, cardEl) {
    const pop = document.getElementById('widgetSettingsPopover');
    if (!pop || !widget || !cardEl) return;

    document.querySelectorAll('.widget-card.is-selected').forEach(c => c.classList.remove('is-selected'));
    cardEl.classList.add('is-selected');
    state.selectedWidgetId = widget.id;

    const labels = {
        calendar: 'Calendar Settings',
        timer: 'Timer Settings',
        clock: 'Clock Settings',
        volume: 'Volume Meter Settings',
        video: 'Video Player Settings',
        image: 'Image Widget Settings',
        agenda: 'Agenda Card Style',
        textbox: 'Text Box Style & Alignment',
        workmode: 'Work Mode Card Style',
        picker: 'Names & Lab Groups Style',
        qr: 'QR Code Style',
        poll: 'Quick Poll Style',
        sketch: 'Sketch Pad Style'
    };
    document.getElementById('widgetPopoverTitle').textContent = labels[widget.type] || 'Widget Settings';

    const st = widget.style || (widget.style = { bgColor: '#ffffff', opacity: 0.96, radius: 22 });

    const swatchContainer = document.getElementById('widgetColorSwatches');
    swatchContainer.innerHTML = WIDGET_SWATCHES.map(sw => {
        const active = (st.bgColor || '#ffffff').toLowerCase() === sw.hex.toLowerCase();
        return `
            <button type="button" data-swatch-hex="${sw.hex}" title="${sw.name}"
                class="w-7 h-7 rounded-full border transition ${active ? 'ring-2 ring-teal-600 border-white scale-105' : 'border-slate-300 hover:scale-105'}"
                style="background-color: ${sw.hex};"></button>
        `;
    }).join('');

    let cardVisualFrame = null;
    const updateCardVisual = () => {
        applyWidgetCardStyle(cardEl, widget);
        if (widget.type === 'calendar' && !cardVisualFrame) {
            cardVisualFrame = requestAnimationFrame(() => {
                cardVisualFrame = null;
                renderCalendarWidget(widget, cardEl.querySelector('.widget-body'));
            });
        }
        scheduleWorkspaceSave();
    };

    swatchContainer.querySelectorAll('[data-swatch-hex]').forEach(btn => {
        btn.addEventListener('click', () => {
            st.bgColor = btn.getAttribute('data-swatch-hex');
            document.getElementById('widgetCustomColorInput').value = st.bgColor;
            updateCardVisual();
            openWidgetSettingsPopover(widget, cardEl);
        });
    });

    const colorInput = document.getElementById('widgetCustomColorInput');
    colorInput.value = st.bgColor || '#ffffff';
    colorInput.oninput = (e) => {
        st.bgColor = e.target.value;
        updateCardVisual();
    };

    const opacitySlider = document.getElementById('widgetOpacitySlider');
    const opacityVal = document.getElementById('widgetOpacityVal');
    opacitySlider.value = Math.round((st.opacity ?? 0.96) * 100);
    opacityVal.textContent = `${opacitySlider.value}%`;
    opacitySlider.oninput = (e) => {
        const pct = Number(e.target.value);
        st.opacity = pct / 100;
        opacityVal.textContent = `${pct}%`;
        updateCardVisual();
    };

    const radiusSlider = document.getElementById('widgetRadiusSlider');
    const radiusVal = document.getElementById('widgetRadiusVal');
    radiusSlider.value = st.radius ?? 22;
    radiusVal.textContent = `${radiusSlider.value}px`;
    radiusSlider.oninput = (e) => {
        const px = Number(e.target.value);
        st.radius = px;
        radiusVal.textContent = `${px}px`;
        updateCardVisual();
    };

    const specEl = document.getElementById('widgetSpecificSettings');
    specEl.innerHTML = '';

    if (widget.type === 'calendar') {
        const vm = widget.data.viewMode || 'auto';
        specEl.innerHTML = `
            <div class="text-[11px] font-bold text-slate-600 mb-1">Display Layout</div>
            <div class="grid grid-cols-3 gap-1">
                ${['auto', 'date', 'month'].map(m => `
                    <button type="button" data-cal-mode="${m}" class="py-1.5 rounded-xl text-[11px] font-bold capitalize border transition ${vm === m ? 'bg-teal-600 text-white border-teal-600' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}">${m}</button>
                `).join('')}
            </div>
            <div class="mt-2.5">
                <div class="flex items-center justify-between text-[11px] font-bold text-slate-600 mb-1">
                    <span>Font Size</span>
                    <span id="popCalFontScaleVal" class="tabular-nums text-slate-500">${Math.round((widget.data.fontScale || 1) * 100)}%</span>
                </div>
                <input id="popCalFontScaleSlider" type="range" min="75" max="160" step="5" value="${Math.round((widget.data.fontScale || 1) * 100)}" class="w-full accent-teal-600 cursor-pointer" />
            </div>
        `;
        specEl.querySelectorAll('[data-cal-mode]').forEach(btn => {
            btn.addEventListener('click', () => {
                widget.data.viewMode = btn.getAttribute('data-cal-mode');
                renderCalendarWidget(widget, cardEl.querySelector('.widget-body'));
                scheduleWorkspaceSave();
                openWidgetSettingsPopover(widget, cardEl);
            });
        });
        const calScaleSlider = specEl.querySelector('#popCalFontScaleSlider');
        const calScaleVal = specEl.querySelector('#popCalFontScaleVal');
        calScaleSlider?.addEventListener('input', (e) => {
            const pct = Number(e.target.value) || 100;
            widget.data.fontScale = pct / 100;
            if (calScaleVal) calScaleVal.textContent = `${pct}%`;
            if (!calScaleSlider.dataset.renderQueued) {
                calScaleSlider.dataset.renderQueued = '1';
                requestAnimationFrame(() => {
                    delete calScaleSlider.dataset.renderQueued;
                    renderCalendarWidget(widget, cardEl.querySelector('.widget-body'));
                });
            }
        });
        calScaleSlider?.addEventListener('change', () => {
            scheduleWorkspaceSave();
        });
    } else if (widget.type === 'agenda') {
        const ownerTeacher = getActiveTeacher();
        const ownAgendas = ownerTeacher ? ensureTeacherAgendas(ownerTeacher) : [];
        const activeOwnId = (widget.data.selectedAgendaId && ownAgendas.some(a => a.id === widget.data.selectedAgendaId))
            ? widget.data.selectedAgendaId
            : (ownAgendas[0]?.id || '');

        specEl.innerHTML = `
            <div class="space-y-2">
                <div>
                    <div class="text-[11px] font-bold text-slate-600 mb-1">${escapeHtml(ownerTeacher?.name || 'Teacher')}'s Agendas (${ownAgendas.length}/${MAX_AGENDAS_PER_USER})</div>
                    <select id="popOwnAgendaSelect" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800 outline-none focus:border-teal-500">
                        ${ownAgendas.map((ag, idx) => `
                            <option value="${escapeHtml(ag.id)}" ${ag.id === activeOwnId ? 'selected' : ''}>${idx + 1}. ${escapeHtml(ag.title)}</option>
                        `).join('')}
                    </select>
                </div>
                <p class="text-[10px] text-slate-500 leading-tight">
                    Only <strong>${escapeHtml(ownerTeacher?.name || 'the owner')}</strong> can edit these agendas. Other teachers can preview and copy them into their own slots.
                </p>
            </div>
        `;

        specEl.querySelector('#popOwnAgendaSelect')?.addEventListener('change', (e) => {
            widget.data.selectedAgendaId = e.target.value;
            widget.data.previewTeacherId = '';
            widget.data.previewAgendaId = '';
            renderWidgetContent(widget, cardEl.querySelector('.widget-body'));
            scheduleWorkspaceSave();
            openWidgetSettingsPopover(widget, cardEl);
        });
    } else if (widget.type === 'clock') {
        const mode = widget.data.mode || 'auto';
        const is24h = Boolean(widget.data.is24h);
        const showSeconds = widget.data.showSeconds !== false;
        const activeSchool = getActiveTeacher()?.school || '';
        const { schedules: schoolSchedules, staffProfile } = getSchoolBellSchedules(activeSchool);
        const selScheduleId = widget.data.bellScheduleId || '';
        const bellAlertOn = Boolean(widget.data.bellAlertEnabled);
        const bellMins = Math.max(0, Math.min(15, Number(widget.data.bellAlertMinutesBefore ?? 2)));
        const bellSound = widget.data.bellAlertSound || 'school-bell';

        specEl.innerHTML = `
            <div class="text-[11px] font-bold text-slate-600 mb-1">Clock Style (Auto adapts on resize)</div>
            <div class="grid grid-cols-3 gap-1 mb-2">
                ${['auto', 'analog', 'digital'].map(m => `
                    <button type="button" data-clk-mode="${m}" class="py-1.5 rounded-xl text-[11px] font-bold capitalize border transition ${mode === m ? 'bg-teal-600 text-white border-teal-600' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}">${m}</button>
                `).join('')}
            </div>
            <div class="grid grid-cols-2 gap-1.5">
                <button type="button" id="popToggle24hBtn" class="py-1.5 px-2 rounded-xl border text-[11px] font-bold ${is24h ? 'bg-teal-600 text-white border-teal-600' : 'bg-slate-50 text-slate-700 border-slate-200'}">
                    ${is24h ? '24-Hour' : '12-Hour'}
                </button>
                <button type="button" id="popToggleSecBtn" class="py-1.5 px-2 rounded-xl border text-[11px] font-bold ${showSeconds ? 'bg-teal-600 text-white border-teal-600' : 'bg-slate-50 text-slate-700 border-slate-200'}">
                    Seconds: ${showSeconds ? 'ON' : 'OFF'}
                </button>
            </div>
            <div class="mt-2.5">
                <div class="flex items-center justify-between text-[11px] font-bold text-slate-600 mb-1">
                    <span>Font Size</span>
                    <span id="popClkFontScaleVal" class="tabular-nums text-slate-500">${Math.round((widget.data.fontScale || 1) * 100)}%</span>
                </div>
                <input id="popClkFontScaleSlider" type="range" min="75" max="160" step="5" value="${Math.round((widget.data.fontScale || 1) * 100)}" class="w-full accent-teal-600 cursor-pointer" />
            </div>
            <div class="mt-2.5 pt-2.5 border-t border-slate-100 space-y-2">
                <div class="flex items-center justify-between">
                    <span class="text-[11px] font-bold text-slate-600">Bell Schedule Alert</span>
                    <span class="text-[10px] font-semibold text-slate-400 truncate max-w-[120px]">${escapeHtml(staffProfile?.name || 'School Staff')}</span>
                </div>
                <select id="popClockBellSchedule" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800 outline-none focus:border-teal-500">
                    <option value="">Off (No Bell Schedule)</option>
                    ${schoolSchedules.map(s => `
                        <option value="${escapeHtml(s.id)}" ${s.id === selScheduleId ? 'selected' : ''}>${escapeHtml(s.name)}</option>
                    `).join('')}
                </select>
                ${selScheduleId ? `
                    <div class="grid grid-cols-2 gap-1.5">
                        <button type="button" id="popClockBellAlertToggle" class="py-1.5 px-2 rounded-xl border text-[11px] font-bold ${bellAlertOn ? 'bg-rose-600 text-white border-rose-600' : 'bg-slate-50 text-slate-700 border-slate-200'}">
                            Ring Bell: ${bellAlertOn ? 'ON' : 'OFF'}
                        </button>
                        <div class="flex items-center justify-between gap-1 px-2 py-1 rounded-xl border border-slate-200 bg-slate-50">
                            <span class="text-[10px] font-bold text-slate-500">Min before</span>
                            <input id="popClockBellMinutes" type="number" min="0" max="15" value="${bellMins}" class="w-10 bg-transparent text-xs font-extrabold text-slate-800 text-right outline-none" />
                        </div>
                    </div>
                    <div class="flex items-center gap-1.5">
                        <select id="popClockBellSound" class="flex-1 min-w-0 px-2 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-800 outline-none">
                            ${VOLUME_ALERT_SOUNDS.map(s => `
                                <option value="${s.id}" ${s.id === bellSound ? 'selected' : ''}>${escapeHtml(s.label)}</option>
                            `).join('')}
                        </select>
                        <button type="button" id="popClockBellTestBtn" class="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700 shrink-0 transition">Test</button>
                    </div>
                ` : ''}
            </div>
        `;
        specEl.querySelectorAll('[data-clk-mode]').forEach(btn => {
            btn.addEventListener('click', () => {
                widget.data.mode = btn.getAttribute('data-clk-mode');
                renderClockWidget(widget, cardEl.querySelector('.widget-body'));
                scheduleWorkspaceSave();
                openWidgetSettingsPopover(widget, cardEl);
            });
        });
        specEl.querySelector('#popToggle24hBtn')?.addEventListener('click', () => {
            widget.data.is24h = !widget.data.is24h;
            renderClockWidget(widget, cardEl.querySelector('.widget-body'));
            scheduleWorkspaceSave();
            openWidgetSettingsPopover(widget, cardEl);
        });
        specEl.querySelector('#popToggleSecBtn')?.addEventListener('click', () => {
            widget.data.showSeconds = !(widget.data.showSeconds !== false);
            renderClockWidget(widget, cardEl.querySelector('.widget-body'));
            scheduleWorkspaceSave();
            openWidgetSettingsPopover(widget, cardEl);
        });
        const clkScaleSlider = specEl.querySelector('#popClkFontScaleSlider');
        const clkScaleVal = specEl.querySelector('#popClkFontScaleVal');
        clkScaleSlider?.addEventListener('input', (e) => {
            const pct = Number(e.target.value) || 100;
            widget.data.fontScale = pct / 100;
            if (clkScaleVal) clkScaleVal.textContent = `${pct}%`;
            if (!clkScaleSlider.dataset.renderQueued) {
                clkScaleSlider.dataset.renderQueued = '1';
                requestAnimationFrame(() => {
                    delete clkScaleSlider.dataset.renderQueued;
                    renderClockWidget(widget, cardEl.querySelector('.widget-body'));
                });
            }
        });
        clkScaleSlider?.addEventListener('change', () => {
            scheduleWorkspaceSave();
        });
        specEl.querySelector('#popClockBellSchedule')?.addEventListener('change', (e) => {
            widget.data.bellScheduleId = e.target.value;
            if (widget.data.bellScheduleId && typeof widget.data.bellAlertEnabled !== 'boolean') {
                widget.data.bellAlertEnabled = true;
            }
            renderClockWidget(widget, cardEl.querySelector('.widget-body'));
            scheduleWorkspaceSave();
            openWidgetSettingsPopover(widget, cardEl);
        });
        specEl.querySelector('#popClockBellAlertToggle')?.addEventListener('click', () => {
            widget.data.bellAlertEnabled = !widget.data.bellAlertEnabled;
            renderClockWidget(widget, cardEl.querySelector('.widget-body'));
            scheduleWorkspaceSave();
            openWidgetSettingsPopover(widget, cardEl);
        });
        specEl.querySelector('#popClockBellMinutes')?.addEventListener('change', (e) => {
            widget.data.bellAlertMinutesBefore = Math.max(0, Math.min(15, Math.round(Number(e.target.value) || 0)));
            renderClockWidget(widget, cardEl.querySelector('.widget-body'));
            scheduleWorkspaceSave();
        });
        specEl.querySelector('#popClockBellSound')?.addEventListener('change', (e) => {
            widget.data.bellAlertSound = e.target.value;
            scheduleWorkspaceSave();
        });
        specEl.querySelector('#popClockBellTestBtn')?.addEventListener('click', () => {
            playVolumeAlertSound(widget.data.bellAlertSound || 'school-bell', 85);
        });
        if (staffProfile && state.isStaffUnlocked && !state.loadedTeacherIds.has(staffProfile.id)) {
            ensureSchoolBellSchedulesLoaded(activeSchool).then(() => {
                if (state.selectedWidgetId === widget.id && !pop.classList.contains('hidden')) {
                    openWidgetSettingsPopover(widget, cardEl);
                }
            });
        }
    } else if (widget.type === 'timer') {
        const timerMode = widget.data.mode === 'multi' ? 'multi' : 'single';
        const curMin = Math.max(1, Math.round((widget.data.durationSec || 300) / 60));
        specEl.innerHTML = `
            <div class="text-[11px] font-bold text-slate-600 mb-1">Timer Mode</div>
            <div class="grid grid-cols-2 gap-1 mb-2.5">
                <button type="button" data-pop-timer-mode="single" class="py-1.5 rounded-xl text-[11px] font-bold border transition ${timerMode === 'single' ? 'bg-teal-600 text-white border-teal-600' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}">Single Timer</button>
                <button type="button" data-pop-timer-mode="multi" class="py-1.5 rounded-xl text-[11px] font-bold border transition ${timerMode === 'multi' ? 'bg-teal-600 text-white border-teal-600' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}">Multi-Station</button>
            </div>
            ${timerMode === 'single' ? `
                <div class="flex items-center justify-between gap-2">
                    <span class="text-[11px] font-bold text-slate-600">Minutes</span>
                    <input id="popTimerMinInput" type="number" min="1" max="120" value="${curMin}" class="w-20 px-2 py-1 rounded-xl border border-slate-200 text-xs font-bold text-right" />
                </div>
            ` : `
                <div class="text-[11px] text-slate-500">Run up to 4 labeled lab timers simultaneously inside this card.</div>
            `}
        `;
        specEl.querySelectorAll('[data-pop-timer-mode]').forEach(btn => {
            btn.addEventListener('click', () => {
                widget.data.mode = btn.getAttribute('data-pop-timer-mode') === 'multi' ? 'multi' : 'single';
                renderWidgetContent(widget, cardEl.querySelector('.widget-body'));
                refreshIcons();
                scheduleWorkspaceSave();
                openWidgetSettingsPopover(widget, cardEl);
            });
        });
        specEl.querySelector('#popTimerMinInput')?.addEventListener('change', (e) => {
            const mins = Math.max(1, Math.min(120, Number(e.target.value) || 5));
            widget.data.durationSec = mins * 60;
            widget.data.remainingSec = mins * 60;
            renderWidgetContent(widget, cardEl.querySelector('.widget-body'));
            scheduleWorkspaceSave();
        });
    } else if (widget.type === 'bellschedule') {
        const bellAlertOn = Boolean(widget.data.alertEnabled);
        const bellMins = Math.max(0, Math.min(15, Number(widget.data.alertMinutesBefore ?? 2)));
        const bellSound = widget.data.alertSound || 'school-bell';
        const curScale = Math.max(0.55, Math.min(1.8, Number(widget.data.fontScale) || 1));
        const curPct = Math.round(curScale * 100);
        const isStaff = canEditSchoolBellSchedules();
        specEl.innerHTML = `
            <div class="space-y-2.5">
                <div class="grid grid-cols-2 gap-1.5">
                    <button type="button" id="popBellAlertToggle" class="py-1.5 px-2 rounded-xl border text-[11px] font-bold ${bellAlertOn ? 'bg-rose-600 text-white border-rose-600' : 'bg-slate-50 text-slate-700 border-slate-200'}">
                        Ring Bell: ${bellAlertOn ? 'ON' : 'OFF'}
                    </button>
                    <div class="flex items-center justify-between gap-1 px-2 py-1 rounded-xl border border-slate-200 bg-slate-50">
                        <span class="text-[10px] font-bold text-slate-500">Min before</span>
                        <input id="popBellMinutes" type="number" min="0" max="15" value="${bellMins}" class="w-10 bg-transparent text-xs font-extrabold text-slate-800 text-right outline-none" />
                    </div>
                </div>
                <div class="flex items-center gap-1.5">
                    <select id="popBellSound" class="flex-1 min-w-0 px-2 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-800 outline-none">
                        ${VOLUME_ALERT_SOUNDS.map(s => `
                            <option value="${s.id}" ${s.id === bellSound ? 'selected' : ''}>${escapeHtml(s.label)}</option>
                        `).join('')}
                    </select>
                    <button type="button" id="popBellTestBtn" class="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700 shrink-0 transition">Test</button>
                </div>
                <div>
                    <div class="flex items-center justify-between text-[11px] font-bold text-slate-600 mb-1">
                        <span>Text Size</span>
                        <span id="popBellFontPct" class="tabular-nums text-slate-500">${curPct}%</span>
                    </div>
                    <div class="grid grid-cols-3 gap-1.5">
                        <button type="button" id="popBellFontDecBtn" class="py-1 px-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-extrabold text-slate-700 disabled:opacity-40 transition" ${curScale <= 0.56 ? 'disabled' : ''}>A&#8722;</button>
                        <button type="button" id="popBellFontResetBtn" class="py-1 px-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-slate-700 transition">100%</button>
                        <button type="button" id="popBellFontIncBtn" class="py-1 px-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-extrabold text-slate-700 disabled:opacity-40 transition" ${curScale >= 1.79 ? 'disabled' : ''}>A+</button>
                    </div>
                </div>
                ${isStaff ? `
                    <button type="button" id="popBellOpenEditorBtn" class="w-full py-1.5 px-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-extrabold transition">
                        Edit School Bell Schedules...
                    </button>
                ` : `
                    <p class="text-[10px] text-slate-500 leading-tight">Bell schedules are managed by your school's <strong>Staff</strong> profile.</p>
                `}
            </div>
        `;
        specEl.querySelector('#popBellAlertToggle')?.addEventListener('click', () => {
            widget.data.alertEnabled = !widget.data.alertEnabled;
            renderBellScheduleWidget(widget, cardEl.querySelector('.widget-body'));
            refreshIcons();
            scheduleWorkspaceSave();
            openWidgetSettingsPopover(widget, cardEl);
        });
        specEl.querySelector('#popBellMinutes')?.addEventListener('change', (e) => {
            widget.data.alertMinutesBefore = Math.max(0, Math.min(15, Math.round(Number(e.target.value) || 0)));
            renderBellScheduleWidget(widget, cardEl.querySelector('.widget-body'));
            scheduleWorkspaceSave();
        });
        specEl.querySelector('#popBellSound')?.addEventListener('change', (e) => {
            widget.data.alertSound = e.target.value;
            scheduleWorkspaceSave();
        });
        specEl.querySelector('#popBellTestBtn')?.addEventListener('click', () => {
            playVolumeAlertSound(widget.data.alertSound || 'school-bell', 85);
        });
        const applyPopBellScale = (nextScale) => {
            const clamped = Math.max(0.55, Math.min(1.8, Math.round(nextScale * 100) / 100));
            widget.data.fontScale = clamped;
            if (typeof clampWidgetRect === 'function') clampWidgetRect(widget);
            cardEl.style.width = `${widget.w}px`;
            cardEl.style.height = `${widget.h}px`;
            renderBellScheduleWidget(widget, cardEl.querySelector('.widget-body'));
            refreshIcons(cardEl);
            scheduleWorkspaceSave();
            openWidgetSettingsPopover(widget, cardEl);
        };
        specEl.querySelector('#popBellFontDecBtn')?.addEventListener('click', () => {
            applyPopBellScale((Number(widget.data.fontScale) || 1) - 0.1);
        });
        specEl.querySelector('#popBellFontResetBtn')?.addEventListener('click', () => {
            applyPopBellScale(1);
        });
        specEl.querySelector('#popBellFontIncBtn')?.addEventListener('click', () => {
            applyPopBellScale((Number(widget.data.fontScale) || 1) + 0.1);
        });
        specEl.querySelector('#popBellOpenEditorBtn')?.addEventListener('click', () => {
            closeWidgetSettingsPopover();
            const activeSchool = getActiveTeacher()?.school || '';
            const { staffProfile, schedules } = getSchoolBellSchedules(activeSchool);
            openBellScheduleEditorModal(staffProfile, schedules);
        });
    } else if (widget.type === 'volume') {
        const curSound = widget.data.soundType || (widget.data.chime === false ? 'none' : 'school-bell');
        const curVol = typeof widget.data.alertVolume === 'number' ? widget.data.alertVolume : 85;
        specEl.innerHTML = `
            <div class="space-y-2.5">
                <div>
                    <div class="flex items-center justify-between mb-1">
                        <span class="text-[11px] font-bold text-slate-600">Alert Sound</span>
                        <button type="button" id="popTestVolSoundBtn" class="px-2 py-0.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[10px] font-extrabold transition">
                            Test Sound
                        </button>
                    </div>
                    <select id="popVolSoundSelect" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800 outline-none focus:border-teal-500">
                        ${VOLUME_ALERT_SOUNDS.map(s => `
                            <option value="${s.id}" ${curSound === s.id ? 'selected' : ''}>${escapeHtml(s.label)}</option>
                        `).join('')}
                    </select>
                </div>
                <div>
                    <div class="flex items-center justify-between text-[11px] font-bold text-slate-600 mb-1">
                        <span>Alert Bell Volume</span>
                        <span id="popVolAlertLevelVal" class="tabular-nums text-slate-500">${curVol}%</span>
                    </div>
                    <input id="popVolAlertSlider" type="range" min="10" max="100" value="${curVol}" class="w-full accent-rose-500 cursor-pointer" />
                </div>
            </div>
        `;
        specEl.querySelector('#popVolSoundSelect')?.addEventListener('change', (e) => {
            widget.data.soundType = e.target.value;
            widget.data.chime = e.target.value !== 'none';
            renderVolumeWidget(widget, cardEl.querySelector('.widget-body'));
            refreshIcons();
            scheduleWorkspaceSave();
            if (widget.data.soundType !== 'none') {
                playVolumeAlertSound(widget.data.soundType, widget.data.alertVolume ?? 85);
            }
        });
        const alertSlider = specEl.querySelector('#popVolAlertSlider');
        const alertValEl = specEl.querySelector('#popVolAlertLevelVal');
        alertSlider?.addEventListener('input', (e) => {
            const v = Number(e.target.value) || 85;
            widget.data.alertVolume = v;
            if (alertValEl) alertValEl.textContent = `${v}%`;
        });
        alertSlider?.addEventListener('change', () => {
            renderVolumeWidget(widget, cardEl.querySelector('.widget-body'));
            refreshIcons(cardEl);
            scheduleWorkspaceSave();
            playVolumeAlertSound(widget.data.soundType || 'school-bell', widget.data.alertVolume ?? 85);
        });
        specEl.querySelector('#popTestVolSoundBtn')?.addEventListener('click', () => {
            playVolumeAlertSound(widget.data.soundType || 'school-bell', widget.data.alertVolume ?? 85);
        });
    } else if (widget.type === 'textbox') {
        const align = widget.data.align || 'left';
        specEl.innerHTML = `
            <div class="text-[11px] font-bold text-slate-600 mb-1">Text Alignment</div>
            <div class="grid grid-cols-3 gap-1">
                ${['left', 'center', 'right'].map(a => `
                    <button type="button" data-tb-align="${a}" class="py-1.5 rounded-xl text-[11px] font-bold capitalize border transition ${align === a ? 'bg-teal-600 text-white border-teal-600' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}">${a}</button>
                `).join('')}
            </div>
        `;
        specEl.querySelectorAll('[data-tb-align]').forEach(btn => {
            btn.addEventListener('click', () => {
                widget.data.align = btn.getAttribute('data-tb-align');
                renderTextBoxWidget(widget, cardEl.querySelector('.widget-body'));
                refreshIcons();
                scheduleWorkspaceSave();
                openWidgetSettingsPopover(widget, cardEl);
            });
        });
    } else if (widget.type === 'image') {
        const hasImage = Boolean((widget.data.url || '').trim());
        const fitMode = widget.data.fit === 'cover' ? 'cover' : 'contain';
        const caption = widget.data.caption || '';
        const isFillBoard = Boolean(widget.data.fillBoard && cardEl.classList.contains('is-video-fill-board'));

        if (!hasImage) {
            specEl.innerHTML = `<div class="text-[11px] text-slate-500">Upload an image or paste a URL inside the card to unlock fit, title, and expand options.</div>`;
        } else {
            specEl.innerHTML = `
                <div class="space-y-2.5">
                    <div>
                        <div class="text-[11px] font-bold text-slate-600 mb-1">Optional Title / Caption</div>
                        <input id="popImgCaptionInput" type="text" value="${escapeHtml(caption)}" placeholder="e.g., Bell Schedule (blank = hidden)" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800 outline-none focus:bg-white focus:border-sky-500" />
                    </div>
                    <div>
                        <div class="text-[11px] font-bold text-slate-600 mb-1">Image Scaling</div>
                        <div class="grid grid-cols-2 gap-1.5">
                            <button type="button" data-pop-img-fit="contain" class="py-1.5 rounded-xl text-[11px] font-bold border transition ${fitMode === 'contain' ? 'bg-sky-600 text-white border-sky-600' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}">Fit Entire Image</button>
                            <button type="button" data-pop-img-fit="cover" class="py-1.5 rounded-xl text-[11px] font-bold border transition ${fitMode === 'cover' ? 'bg-sky-600 text-white border-sky-600' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}">Fill Frame</button>
                        </div>
                    </div>
                    <div class="grid grid-cols-2 gap-1.5 pt-0.5">
                        <button type="button" id="popImgExpandBtn" class="py-1.5 px-2 rounded-xl text-[11px] font-bold border transition inline-flex items-center justify-center gap-1 ${isFillBoard ? 'bg-amber-500 text-white border-amber-500' : 'bg-sky-50 hover:bg-sky-100 text-sky-700 border-sky-200'}">
                            <i data-lucide="${isFillBoard ? 'minimize-2' : 'maximize-2'}" class="w-3 h-3"></i>
                            <span>${isFillBoard ? 'Exit Full Board' : 'Expand Board'}</span>
                        </button>
                        <button type="button" id="popImgChangeBtn" class="py-1.5 px-2 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-700 hover:text-rose-700 border border-slate-200 text-[11px] font-bold transition">
                            Change Image
                        </button>
                    </div>
                </div>
            `;

            const capInp = specEl.querySelector('#popImgCaptionInput');
            capInp?.addEventListener('input', (e) => {
                widget.data.caption = e.target.value;
                const captionEl = cardEl.querySelector('[data-image-caption]');
                if (captionEl) {
                    captionEl.textContent = e.target.value.trim();
                    captionEl.parentElement.style.display =
                        e.target.value.trim() ? '' : 'none';
                } else if (e.target.value.trim()) {
                    renderImageWidget(widget, cardEl.querySelector('.widget-body'));
                    refreshIcons(cardEl);
                }
                scheduleWorkspaceSave();
            });

            specEl.querySelectorAll('[data-pop-img-fit]').forEach(btn => {
                btn.addEventListener('click', () => {
                    widget.data.fit = btn.getAttribute('data-pop-img-fit');
                    renderImageWidget(widget, cardEl.querySelector('.widget-body'));
                    refreshIcons();
                    scheduleWorkspaceSave();
                    openWidgetSettingsPopover(widget, cardEl);
                });
            });

            specEl.querySelector('#popImgExpandBtn')?.addEventListener('click', () => {
                const nextExpand = !cardEl.classList.contains('is-video-fill-board');
                setVideoWidgetFillBoard(widget, cardEl, nextExpand);
                renderImageWidget(widget, cardEl.querySelector('.widget-body'));
                refreshIcons();
                closeWidgetSettingsPopover();
            });

            specEl.querySelector('#popImgChangeBtn')?.addEventListener('click', () => {
                setVideoWidgetFillBoard(widget, cardEl, false);
                widget.data.url = '';
                renderImageWidget(widget, cardEl.querySelector('.widget-body'));
                refreshIcons();
                scheduleWorkspaceSave();
                closeWidgetSettingsPopover();
            });
        }
    } else if (widget.type === 'scienceref') {
        const curScale = Math.max(0.8, Math.min(1.6, Number(widget.data.fontScale) || 1));
        const curPct = Math.round(curScale * 100);
        specEl.innerHTML = `
            <div>
                <div class="flex items-center justify-between text-[11px] font-bold text-slate-600 mb-1.5">
                    <span>Text Size</span>
                    <span id="popSrefFontScaleVal" class="tabular-nums text-slate-500">${curPct}%</span>
                </div>
                <div class="grid grid-cols-3 gap-1.5 mb-2">
                    <button type="button" id="popSrefFontDecBtn" class="py-1.5 px-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-extrabold text-slate-700 disabled:opacity-40 transition" ${curPct <= 80 ? 'disabled' : ''}>A&#8722;</button>
                    <button type="button" id="popSrefFontResetBtn" class="py-1.5 px-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-slate-700 transition">100%</button>
                    <button type="button" id="popSrefFontIncBtn" class="py-1.5 px-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-extrabold text-slate-700 disabled:opacity-40 transition" ${curPct >= 160 ? 'disabled' : ''}>A+</button>
                </div>
                <input id="popSrefFontScaleSlider" type="range" min="80" max="160" step="10" value="${curPct}" class="w-full accent-indigo-600 cursor-pointer" />
            </div>
        `;

        const scaleValEl = specEl.querySelector('#popSrefFontScaleVal');
        const scaleSlider = specEl.querySelector('#popSrefFontScaleSlider');
        const decBtn = specEl.querySelector('#popSrefFontDecBtn');
        const resetBtn = specEl.querySelector('#popSrefFontResetBtn');
        const incBtn = specEl.querySelector('#popSrefFontIncBtn');

        const applySrefScale = (nextPct, saveNow) => {
            const clampedPct = Math.max(80, Math.min(160, Math.round(nextPct / 10) * 10));
            widget.data.fontScale = clampedPct / 100;
            if (scaleValEl) scaleValEl.textContent = `${clampedPct}%`;
            if (scaleSlider) scaleSlider.value = String(clampedPct);
            if (decBtn) decBtn.disabled = clampedPct <= 80;
            if (incBtn) incBtn.disabled = clampedPct >= 160;
            renderScienceRefWidget(widget, cardEl.querySelector('.widget-body'));
            refreshIcons(cardEl);
            if (saveNow) scheduleWorkspaceSave();
        };

        decBtn?.addEventListener('click', () => {
            const cur = Math.round((Number(widget.data.fontScale) || 1) * 100);
            applySrefScale(cur - 10, true);
        });
        resetBtn?.addEventListener('click', () => {
            applySrefScale(100, true);
        });
        incBtn?.addEventListener('click', () => {
            const cur = Math.round((Number(widget.data.fontScale) || 1) * 100);
            applySrefScale(cur + 10, true);
        });
        scaleSlider?.addEventListener('input', (e) => {
            const pct = Number(e.target.value) || 100;
            if (scaleValEl) scaleValEl.textContent = `${pct}%`;
            if (decBtn) decBtn.disabled = pct <= 80;
            if (incBtn) incBtn.disabled = pct >= 160;
            if (!scaleSlider.dataset.renderQueued) {
                scaleSlider.dataset.renderQueued = '1';
                requestAnimationFrame(() => {
                    delete scaleSlider.dataset.renderQueued;
                    applySrefScale(Number(scaleSlider.value) || 100, false);
                });
            }
        });
        scaleSlider?.addEventListener('change', () => {
            scheduleWorkspaceSave();
        });
    }

    pop.classList.remove('hidden');
    const scale = typeof getBoardScale === 'function' ? getBoardScale() : 1;
    const { width: vw, height: vh } = typeof getBoardViewport === 'function'
        ? getBoardViewport()
        : { width: window.innerWidth / scale, height: window.innerHeight / scale };
    const rect = cardEl.getBoundingClientRect();
    const cardLeft = rect.left / scale;
    const cardRight = rect.right / scale;
    const cardTop = rect.top / scale;
    const popW = 288;
    const popH = pop.offsetHeight || 280;
    let left = cardRight + 12;
    if (left + popW > vw - 12) {
        left = Math.max(12, cardLeft - popW - 12);
    }
    let top = Math.max(64, Math.min(vh - popH - 76, cardTop));
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    refreshIcons();
}

function renderWidgetContent(widget, bodyEl) {
    if (!widget || !bodyEl) return;
    switch (widget.type) {
        case 'calendar':
            renderCalendarWidget(widget, bodyEl);
            break;
        case 'bellschedule':
            renderBellScheduleWidget(widget, bodyEl);
            break;
        case 'timer':
            renderTimerWidget(widget, bodyEl);
            break;
        case 'clock':
            renderClockWidget(widget, bodyEl);
            break;
        case 'volume':
            renderVolumeWidget(widget, bodyEl);
            break;
        case 'video':
            renderVideoWidget(widget, bodyEl);
            break;
        case 'image':
            renderImageWidget(widget, bodyEl);
            break;
        case 'agenda':
            renderAgendaWidget(widget, bodyEl);
            break;
        case 'textbox':
            renderTextBoxWidget(widget, bodyEl);
            break;
        case 'workmode':
            renderWorkModeWidget(widget, bodyEl);
            break;
        case 'picker':
            renderPickerWidget(widget, bodyEl);
            break;
        case 'qr':
        case 'qrcode':
            renderQrWidget(widget, bodyEl);
            break;
        case 'poll':
            renderPollWidget(widget, bodyEl);
            break;
        case 'scienceref':
            renderScienceRefWidget(widget, bodyEl);
            break;
        case 'sketch':
            renderSketchWidget(widget, bodyEl);
            break;
        default:
            bodyEl.innerHTML = `<div class="p-4 text-xs text-slate-500">Widget</div>`;
    }
}

/* 1. CALENDAR / DATE WIDGET */
function renderCalendarWidget(widget, bodyEl) {
    const now = new Date();
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

    const dayName = days[now.getDay()];
    const dayNum = now.getDate();
    const monthName = months[now.getMonth()];
    const yearNum = now.getFullYear();

    const viewMode = widget.data.viewMode || 'auto';
    const showFullMonth = viewMode === 'month' || (viewMode === 'auto' && widget.w >= 310 && widget.h >= 290);

    const bgHex = (widget.style?.bgColor || '#fdba74').toLowerCase();
    const isPeach = isWarmPeachHex(bgHex);
    const textPrimary = isPeach ? 'text-red-900' : 'text-slate-900';
    const textSecondary = isPeach ? 'text-red-900/90' : 'text-slate-700';
    const fontScale = Math.max(0.75, Math.min(1.6, Number(widget.data.fontScale) || 1));

    if (!showFullMonth) {
        const subFontPx = Math.round(13 * fontScale);
        const dayNumPx = Math.max(36, Math.min(115, Math.round(widget.h * 0.31 * fontScale)));
        const monthFontPx = Math.max(Math.round(21 * fontScale), Math.round(dayNumPx * 0.42));
        bodyEl.innerHTML = `
            <div class="w-full h-full overflow-hidden flex flex-col items-center justify-between py-3.5 px-3 text-center">
                <div class="leading-tight shrink-0">
                    <div class="font-bold tracking-tight ${textSecondary}" style="font-size: ${subFontPx}px;">Today is ${dayName}</div>
                    <div class="font-extrabold tracking-tight ${textPrimary} mt-0.5" style="font-size: ${monthFontPx}px;">${monthName}</div>
                </div>
                <div class="font-black leading-none tracking-tight ${textPrimary} my-auto" style="font-size: ${dayNumPx}px;">${dayNum}</div>
                <div class="font-bold tracking-tight ${textSecondary} shrink-0" style="font-size: ${subFontPx}px;">${yearNum}</div>
            </div>
        `;
        return;
    }

    if (typeof widget.data.offsetMonths !== 'number') widget.data.offsetMonths = 0;
    const viewDate = new Date(now.getFullYear(), now.getMonth() + widget.data.offsetMonths, 1);
    const vYear = viewDate.getFullYear();
    const vMonth = viewDate.getMonth();
    const firstWeekday = new Date(vYear, vMonth, 1).getDay();
    const daysInMonth = new Date(vYear, vMonth + 1, 0).getDate();
    const headerFontPx = Math.round(14 * fontScale);
    const weekdayFontPx = Math.round(10 * fontScale);
    const cellFontPx = Math.round(12 * fontScale);

    let cellsHtml = '';
    for (let i = 0; i < firstWeekday; i++) {
        cellsHtml += `<div></div>`;
    }
    for (let d = 1; d <= daysInMonth; d++) {
        const isToday = d === now.getDate() && vMonth === now.getMonth() && vYear === now.getFullYear();
        cellsHtml += `
            <div class="flex items-center justify-center h-7 rounded-lg font-bold ${isToday ? 'bg-red-800 text-white shadow-xs' : `${textPrimary} hover:bg-black/5`}" style="font-size: ${cellFontPx}px;">
                ${d}
            </div>
        `;
    }

    bodyEl.innerHTML = `
        <div class="w-full h-full p-4 flex flex-col justify-between">
            <div class="flex items-center justify-between mb-2">
                <button type="button" data-cal-prev class="p-1.5 rounded-xl hover:bg-black/5 ${textPrimary}">
                    <i data-lucide="chevron-left" class="w-4 h-4"></i>
                </button>
                <div class="font-extrabold ${textPrimary}" style="font-size: ${headerFontPx}px;">${months[vMonth]} ${vYear}</div>
                <button type="button" data-cal-next class="p-1.5 rounded-xl hover:bg-black/5 ${textPrimary}">
                    <i data-lucide="chevron-right" class="w-4 h-4"></i>
                </button>
            </div>
            <div class="grid grid-cols-7 gap-1 text-center font-extrabold uppercase opacity-65 ${textSecondary} mb-1" style="font-size: ${weekdayFontPx}px;">
                <div>Su</div><div>Mo</div><div>Tu</div><div>We</div><div>Th</div><div>Fr</div><div>Sa</div>
            </div>
            <div class="grid grid-cols-7 gap-1 flex-1 items-center">
                ${cellsHtml}
            </div>
        </div>
    `;

    bodyEl.querySelector('[data-cal-prev]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        widget.data.offsetMonths -= 1;
        renderCalendarWidget(widget, bodyEl);
        refreshIcons();
    });
    bodyEl.querySelector('[data-cal-next]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        widget.data.offsetMonths += 1;
        renderCalendarWidget(widget, bodyEl);
        refreshIcons();
    });
}

/* 2. VISUAL TIMER WIDGET (Click/Tap Time to Customize + 5-Second Completion Alarm) */
function parseCustomTimerSeconds(rawInput) {
    const cleaned = String(rawInput || '').trim().toLowerCase();
    if (!cleaned) return null;

    if (cleaned.includes(':')) {
        const parts = cleaned.split(':').map(p => p.trim());
        if (parts.some(p => p === '' || Number.isNaN(Number(p)))) return null;
        if (parts.length === 2) {
            const mins = Math.max(0, Math.floor(Number(parts[0])));
            const secs = Math.max(0, Math.floor(Number(parts[1])));
            const total = mins * 60 + secs;
            return total > 0 ? Math.min(5999, total) : null;
        }
        if (parts.length === 3) {
            const hrs = Math.max(0, Math.floor(Number(parts[0])));
            const mins = Math.max(0, Math.floor(Number(parts[1])));
            const secs = Math.max(0, Math.floor(Number(parts[2])));
            const total = hrs * 3600 + mins * 60 + secs;
            return total > 0 ? Math.min(5999, total) : null;
        }
        return null;
    }

    if (/^\d+(\.\d+)?s$/.test(cleaned)) {
        const secs = Math.round(parseFloat(cleaned));
        return secs > 0 ? Math.min(5999, secs) : null;
    }

    if (/^\d+(\.\d+)?m$/.test(cleaned)) {
        const secs = Math.round(parseFloat(cleaned) * 60);
        return secs > 0 ? Math.min(5999, secs) : null;
    }

    const num = Number(cleaned);
    if (!Number.isFinite(num) || num <= 0) return null;
    const total = Math.round(num * 60);
    return total > 0 ? Math.min(5999, total) : null;
}

function renderMultiStationTimerWidget(widget, bodyEl) {
    if (!Array.isArray(widget.data.stations) || widget.data.stations.length === 0) {
        widget.data.stations = [
            { id: uid('st'), label: 'Station 1', durationSec: 300, remainingSec: 300 },
            { id: uid('st'), label: 'Station 2', durationSec: 600, remainingSec: 600 }
        ];
    }
    const stations = widget.data.stations;
    const runningSet = new Set();
    let intervalId = null;

    const formatTime = (sec) => {
        const s = Math.max(0, Math.floor(sec));
        const mins = Math.floor(s / 60);
        const rem = s % 60;
        return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    };

    const syncAllDisplays = () => {
        stations.forEach((st, idx) => {
            const row = bodyEl.querySelector(`[data-station-row="${idx}"]`);
            if (!row) return;
            const timeEl = row.querySelector(`[data-station-time="${idx}"]`);
            const barEl = row.querySelector(`[data-station-bar="${idx}"]`);
            const btnEl = row.querySelector(`[data-station-toggle="${idx}"]`);
            const doneBadge = row.querySelector(`[data-station-done="${idx}"]`);
            const isRun = runningSet.has(idx);
            const isDone = st.remainingSec <= 0;

            if (timeEl) timeEl.textContent = formatTime(st.remainingSec);
            if (barEl) {
                const pct = st.durationSec > 0 ? Math.max(0, Math.min(100, (st.remainingSec / st.durationSec) * 100)) : 0;
                barEl.style.width = `${pct}%`;
                barEl.className = `h-full transition-all duration-300 ${isDone ? 'bg-rose-500' : (isRun ? 'bg-teal-500' : 'bg-sky-500')}`;
            }
            if (doneBadge) doneBadge.classList.toggle('hidden', !isDone);
            row.classList.toggle('is-done', isDone);
            if (btnEl) {
                btnEl.innerHTML = isRun
                    ? '<i data-lucide="pause" class="w-3 h-3"></i>'
                    : '<i data-lucide="play" class="w-3 h-3"></i>';
                btnEl.title = isRun ? 'Pause Station' : 'Start Station';
            }
        });

        const allBtn = bodyEl.querySelector('[data-stations-toggle-all]');
        if (allBtn) {
            const anyRunning = runningSet.size > 0;
            allBtn.innerHTML = anyRunning
                ? '<i data-lucide="pause" class="w-3 h-3"></i><span>Pause All</span>'
                : '<i data-lucide="play" class="w-3 h-3"></i><span>Start All</span>';
        }
        refreshIcons(bodyEl);
    };

    const stopTickerIfIdle = () => {
        if (runningSet.size === 0 && intervalId) {
            clearInterval(intervalId);
            intervalId = null;
        }
    };

    const ensureTicker = () => {
        if (intervalId) return;
        intervalId = setInterval(() => {
            if (runningSet.size === 0) {
                stopTickerIfIdle();
                return;
            }
            const finishedLabels = [];
            for (const idx of Array.from(runningSet)) {
                const st = stations[idx];
                if (!st) {
                    runningSet.delete(idx);
                    continue;
                }
                if (st.remainingSec > 0) {
                    st.remainingSec -= 1;
                    if (st.remainingSec <= 0) {
                        st.remainingSec = 0;
                        runningSet.delete(idx);
                        finishedLabels.push(st.label || `Station ${idx + 1}`);
                    }
                } else {
                    runningSet.delete(idx);
                }
            }
            if (finishedLabels.length > 0) {
                playVolumeAlertSound('school-bell', 85);
                showToast(`Lab timer done: ${finishedLabels.join(', ')}`, 3600);
            }
            stopTickerIfIdle();
            syncAllDisplays();
        }, 1000);
    };

    bodyEl.innerHTML = `
        <div class="w-full h-full p-3 flex flex-col gap-2">
            <div class="flex items-center justify-between gap-2 shrink-0">
                <span class="text-[10px] font-extrabold uppercase tracking-wider text-teal-700">Lab Stations (${stations.length}/4)</span>
                <div class="inline-flex items-center p-0.5 rounded-xl bg-slate-100 border border-slate-200 text-[10px] font-bold">
                    <button type="button" data-timer-mode-switch="single" class="px-2 py-0.5 rounded-lg text-slate-600 hover:text-slate-900 transition">Single</button>
                    <button type="button" data-timer-mode-switch="multi" class="px-2 py-0.5 rounded-lg bg-teal-600 text-white shadow-2xs transition">Stations</button>
                </div>
            </div>

            <div class="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5">
                ${stations.map((st, idx) => `
                    <div data-station-row="${idx}" class="station-timer-row ${st.remainingSec <= 0 ? 'is-done' : ''}">
                        <div class="flex items-center justify-between gap-1.5 mb-1">
                            <input type="text" data-station-label="${idx}" value="${escapeHtml(st.label || `Station ${idx + 1}`)}" maxlength="28" class="min-w-0 flex-1 bg-transparent text-xs font-extrabold text-slate-800 outline-none focus:bg-white focus:px-1.5 rounded-md transition" />
                            <span data-station-done="${idx}" class="${st.remainingSec <= 0 ? '' : 'hidden '}text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-rose-600 text-white shrink-0">DONE</span>
                            <button type="button" data-station-time="${idx}" title="Click to set MM:SS" class="text-sm font-black text-slate-900 tabular-nums px-1.5 py-0.5 rounded-lg hover:bg-teal-50 hover:text-teal-800 shrink-0 transition">${formatTime(st.remainingSec)}</button>
                            <button type="button" data-station-toggle="${idx}" class="w-6 h-6 rounded-lg bg-teal-600 hover:bg-teal-700 text-white flex items-center justify-center shrink-0 transition" title="Start Station">
                                <i data-lucide="play" class="w-3 h-3"></i>
                            </button>
                            <button type="button" data-station-reset="${idx}" class="w-6 h-6 rounded-lg bg-white hover:bg-slate-200 border border-slate-200 text-slate-600 flex items-center justify-center shrink-0 transition" title="Reset Station">
                                <i data-lucide="rotate-ccw" class="w-3 h-3"></i>
                            </button>
                            ${stations.length > 1 ? `
                                <button type="button" data-station-remove="${idx}" class="w-6 h-6 rounded-lg hover:bg-rose-100 text-slate-400 hover:text-rose-600 flex items-center justify-center shrink-0 transition" title="Remove Station">
                                    <i data-lucide="x" class="w-3 h-3"></i>
                                </button>
                            ` : ''}
                        </div>
                        <div class="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                            <div data-station-bar="${idx}" class="h-full bg-teal-500 transition-all duration-300" style="width: ${st.durationSec > 0 ? Math.max(0, Math.min(100, (st.remainingSec / st.durationSec) * 100)) : 0}%"></div>
                        </div>
                    </div>
                `).join('')}
            </div>

            <div class="flex items-center gap-1.5 shrink-0">
                <button type="button" data-stations-toggle-all class="flex-1 py-1.5 px-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-extrabold flex items-center justify-center gap-1 transition">
                    <i data-lucide="play" class="w-3 h-3"></i>
                    <span>Start All</span>
                </button>
                <button type="button" data-stations-reset-all class="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold transition">Reset All</button>
                <button type="button" data-station-add ${stations.length >= 4 ? 'disabled' : ''} class="px-2.5 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 disabled:opacity-40 text-teal-800 border border-teal-200 text-[11px] font-extrabold transition">+ Station</button>
            </div>
        </div>
    `;

    bodyEl.querySelectorAll('[data-timer-mode-switch]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const nextMode = btn.getAttribute('data-timer-mode-switch') === 'multi' ? 'multi' : 'single';
            if (nextMode === 'single') {
                widget.data.mode = 'single';
                renderTimerWidget(widget, bodyEl);
                refreshIcons();
                scheduleWorkspaceSave();
            }
        });
    });

    bodyEl.querySelectorAll('[data-station-label]').forEach(inp => {
        inp.addEventListener('pointerdown', e => e.stopPropagation());
        inp.addEventListener('click', e => e.stopPropagation());
        inp.addEventListener('keydown', e => e.stopPropagation());
        inp.addEventListener('change', () => {
            const idx = Number(inp.getAttribute('data-station-label'));
            if (stations[idx]) {
                stations[idx].label = inp.value.trim() || `Station ${idx + 1}`;
                scheduleWorkspaceSave();
            }
        });
    });

    bodyEl.querySelectorAll('[data-station-time]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const idx = Number(btn.getAttribute('data-station-time'));
            const st = stations[idx];
            if (!st) return;
            const current = formatTime(st.remainingSec);
            openModal({
                title: `Set Duration — ${st.label || `Station ${idx + 1}`}`,
                confirmText: 'Set Time',
                bodyHtml: `
                    <div class="space-y-2 text-xs">
                        <label class="block font-bold text-slate-700">Duration (MM:SS or minutes)</label>
                        <input id="stationTimeModalInput" type="text" value="${escapeHtml(current)}" placeholder="e.g. 05:00 or 3.5" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none font-extrabold text-center text-lg tabular-nums" />
                    </div>
                `,
                onConfirm: () => {
                    const parsed = parseCustomTimerSeconds(document.getElementById('stationTimeModalInput')?.value);
                    if (!parsed) {
                        showToast('Enter MM:SS (e.g. 05:00) or minutes.');
                        return false;
                    }
                    runningSet.delete(idx);
                    stopTickerIfIdle();
                    st.durationSec = parsed;
                    st.remainingSec = parsed;
                    syncAllDisplays();
                    scheduleWorkspaceSave();
                }
            });
            setTimeout(() => {
                const inp = document.getElementById('stationTimeModalInput');
                inp?.focus();
                inp?.select();
                inp?.addEventListener('keydown', ev => {
                    if (ev.key === 'Enter') {
                        ev.preventDefault();
                        document.getElementById('modalConfirmBtn')?.click();
                    }
                });
            }, 20);
        });
    });

    bodyEl.querySelectorAll('[data-station-toggle]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const idx = Number(btn.getAttribute('data-station-toggle'));
            const st = stations[idx];
            if (!st) return;
            if (runningSet.has(idx)) {
                runningSet.delete(idx);
                stopTickerIfIdle();
            } else {
                if (st.remainingSec <= 0) st.remainingSec = st.durationSec || 300;
                runningSet.add(idx);
                ensureTicker();
            }
            syncAllDisplays();
        });
    });

    bodyEl.querySelectorAll('[data-station-reset]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const idx = Number(btn.getAttribute('data-station-reset'));
            const st = stations[idx];
            if (!st) return;
            runningSet.delete(idx);
            stopTickerIfIdle();
            st.remainingSec = st.durationSec || 300;
            syncAllDisplays();
        });
    });

    bodyEl.querySelectorAll('[data-station-remove]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (stations.length <= 1) return;
            const idx = Number(btn.getAttribute('data-station-remove'));
            stations.splice(idx, 1);
            runningSet.clear();
            stopTickerIfIdle();
            renderMultiStationTimerWidget(widget, bodyEl);
            refreshIcons();
            scheduleWorkspaceSave();
        });
    });

    bodyEl.querySelector('[data-stations-toggle-all]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (runningSet.size > 0) {
            runningSet.clear();
            stopTickerIfIdle();
        } else {
            stations.forEach((st, idx) => {
                if (st.remainingSec <= 0) st.remainingSec = st.durationSec || 300;
                runningSet.add(idx);
            });
            ensureTicker();
        }
        syncAllDisplays();
    });

    bodyEl.querySelector('[data-stations-reset-all]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        runningSet.clear();
        stopTickerIfIdle();
        stations.forEach(st => { st.remainingSec = st.durationSec || 300; });
        syncAllDisplays();
    });

    bodyEl.querySelector('[data-station-add]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (stations.length >= 4) return;
        const n = stations.length + 1;
        stations.push({ id: uid('st'), label: `Station ${n}`, durationSec: 300, remainingSec: 300 });
        runningSet.clear();
        stopTickerIfIdle();
        renderMultiStationTimerWidget(widget, bodyEl);
        refreshIcons();
        scheduleWorkspaceSave();
    });

    registerWidgetCleanup(widget.id, () => {
        runningSet.clear();
        if (intervalId) {
            clearInterval(intervalId);
            intervalId = null;
        }
    });
}

function renderTimerWidget(widget, bodyEl) {
    if (widget.data.mode === 'multi') {
        renderMultiStationTimerWidget(widget, bodyEl);
        return;
    }
    if (typeof widget.data.durationSec !== 'number') widget.data.durationSec = 300;
    if (typeof widget.data.remainingSec !== 'number') widget.data.remainingSec = widget.data.durationSec;

    let running = false;
    let intervalId = null;
    let isEditingTime = false;
    let alarmActive = false;
    let alarmPulseTimer = null;
    let alarmStopTimeout = null;
    let alarmAudioCtx = null;

    const formatTime = (sec) => {
        const s = Math.max(0, Math.floor(sec));
        const mins = Math.floor(s / 60);
        const rem = s % 60;
        return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    };

    bodyEl.innerHTML = `
        <div class="w-full h-full p-4 flex flex-col justify-between">
            <div class="flex items-center justify-between gap-1">
                <div class="flex items-center gap-0.5">
                    ${[1, 3, 5, 10, 15].map(m => `
                        <button type="button" data-preset-min="${m}" class="px-1.5 py-1 rounded-lg bg-slate-100 hover:bg-teal-100 text-[11px] font-bold text-slate-700 hover:text-teal-800 transition">${m}m</button>
                    `).join('')}
                </div>
                <div class="inline-flex items-center p-0.5 rounded-xl bg-slate-100 border border-slate-200 text-[10px] font-bold shrink-0">
                    <button type="button" data-timer-mode-switch="single" class="px-1.5 py-0.5 rounded-lg bg-teal-600 text-white shadow-2xs transition">1x</button>
                    <button type="button" data-timer-mode-switch="multi" class="px-1.5 py-0.5 rounded-lg text-slate-600 hover:text-slate-900 transition" title="Multi-Station Lab Timers">Stations</button>
                </div>
            </div>

            <div class="my-auto text-center">
                <div data-timer-display title="Click or tap to set a custom time" class="inline-block px-3 py-1 rounded-2xl text-4xl sm:text-5xl font-black tracking-tight text-slate-900 tabular-nums cursor-pointer hover:bg-teal-50/90 hover:text-teal-800 transition">${formatTime(widget.data.remainingSec)}</div>
                <div data-timer-edit-wrap class="hidden">
                    <input data-timer-custom-input type="text" placeholder="MM:SS or mins" aria-label="Custom timer duration" class="w-40 px-2.5 py-1 rounded-2xl border-2 border-teal-500 bg-white text-center text-3xl sm:text-4xl font-black tracking-tight text-slate-900 tabular-nums outline-none shadow-xs" />
                    <div class="text-[10px] font-bold text-teal-700 mt-1">Enter MM:SS (e.g. 07:30) or minutes · Enter to set</div>
                </div>
                <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden mt-2.5">
                    <div data-timer-bar class="h-full bg-teal-500 transition-all duration-300" style="width: 100%"></div>
                </div>
            </div>

            <div class="flex items-center justify-center gap-2">
                <button type="button" data-timer-toggle class="flex-1 py-2 px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-xs transition">
                    <i data-lucide="play" class="w-3.5 h-3.5"></i>
                    <span>Start</span>
                </button>
                <button type="button" data-timer-reset class="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition" title="Reset Timer">
                    <i data-lucide="rotate-ccw" class="w-4 h-4"></i>
                </button>
            </div>
        </div>
    `;

    const displayEl = bodyEl.querySelector('[data-timer-display]');
    const editWrapEl = bodyEl.querySelector('[data-timer-edit-wrap]');
    const customInputEl = bodyEl.querySelector('[data-timer-custom-input]');
    const barEl = bodyEl.querySelector('[data-timer-bar]');
    const toggleBtn = bodyEl.querySelector('[data-timer-toggle]');

    const syncToggleButtonUI = () => {
        if (!toggleBtn) return;
        if (alarmActive) {
            toggleBtn.innerHTML = `<i data-lucide="bell-off" class="w-3.5 h-3.5"></i><span>Stop Alarm</span>`;
            toggleBtn.className = 'flex-1 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-xs animate-pulse transition';
        } else if (running) {
            toggleBtn.innerHTML = `<i data-lucide="pause" class="w-3.5 h-3.5"></i><span>Pause</span>`;
            toggleBtn.className = 'flex-1 py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-xs transition';
        } else {
            toggleBtn.innerHTML = `<i data-lucide="play" class="w-3.5 h-3.5"></i><span>Start</span>`;
            toggleBtn.className = 'flex-1 py-2 px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-xs transition';
        }
        refreshIcons();
    };

    const stopCompletionAlarm = () => {
        alarmActive = false;
        if (alarmPulseTimer) {
            clearInterval(alarmPulseTimer);
            alarmPulseTimer = null;
        }
        if (alarmStopTimeout) {
            clearTimeout(alarmStopTimeout);
            alarmStopTimeout = null;
        }
        if (alarmAudioCtx) {
            try { alarmAudioCtx.close(); } catch (_) {}
            alarmAudioCtx = null;
        }
        if (displayEl) {
            displayEl.classList.remove('text-rose-600', 'bg-rose-50', 'animate-pulse');
            displayEl.classList.add('text-slate-900');
        }
        syncToggleButtonUI();
    };

    const triggerFiveSecondAlarm = () => {
        stopCompletionAlarm();
        alarmActive = true;
        if (displayEl) {
            displayEl.classList.remove('text-slate-900');
            displayEl.classList.add('text-rose-600', 'bg-rose-50', 'animate-pulse');
        }
        syncToggleButtonUI();

        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) {
                alarmAudioCtx = new AudioCtx();
                if (alarmAudioCtx.state === 'suspended') {
                    alarmAudioCtx.resume().catch(() => {});
                }

                const playBellBurst = () => {
                    if (!alarmActive || !alarmAudioCtx) return;
                    try {
                        const now = alarmAudioCtx.currentTime;
                        const notes = [783.99, 987.77, 1174.66];
                        notes.forEach((freq, idx) => {
                            const osc = alarmAudioCtx.createOscillator();
                            const gain = alarmAudioCtx.createGain();
                            const startAt = now + idx * 0.14;
                            const endAt = startAt + 0.34;
                            osc.type = 'sine';
                            osc.frequency.setValueAtTime(freq, startAt);
                            gain.gain.setValueAtTime(0.0001, startAt);
                            gain.gain.exponentialRampToValueAtTime(0.18, startAt + 0.03);
                            gain.gain.exponentialRampToValueAtTime(0.0001, endAt);
                            osc.connect(gain);
                            gain.connect(alarmAudioCtx.destination);
                            osc.start(startAt);
                            osc.stop(endAt);
                        });
                    } catch (_) {}
                };

                playBellBurst();
                alarmPulseTimer = setInterval(playBellBurst, 950);
            }
        } catch (_) {}

        alarmStopTimeout = setTimeout(() => {
            stopCompletionAlarm();
        }, 5000);
    };

    const syncDisplay = () => {
        if (displayEl) displayEl.textContent = formatTime(widget.data.remainingSec);
        const pct = widget.data.durationSec > 0 ? Math.max(0, Math.min(100, (widget.data.remainingSec / widget.data.durationSec) * 100)) : 0;
        if (barEl) {
            barEl.style.width = `${pct}%`;
            barEl.className = `h-full transition-all duration-300 ${pct <= 15 ? 'bg-rose-500' : pct <= 40 ? 'bg-amber-400' : 'bg-teal-500'}`;
        }
    };

    const stopTimer = () => {
        running = false;
        if (intervalId) {
            clearInterval(intervalId);
            intervalId = null;
        }
        syncToggleButtonUI();
    };

    const closeTimeEditor = (applyValue) => {
        if (!isEditingTime) return;
        isEditingTime = false;
        if (applyValue && customInputEl) {
            const parsedSec = parseCustomTimerSeconds(customInputEl.value);
            if (parsedSec !== null) {
                widget.data.durationSec = parsedSec;
                widget.data.remainingSec = parsedSec;
                scheduleWorkspaceSave();
            } else if (customInputEl.value.trim() !== '') {
                showToast('Enter MM:SS (like 07:30) or minutes (like 5).');
            }
        }
        editWrapEl?.classList.add('hidden');
        displayEl?.classList.remove('hidden');
        syncDisplay();
    };

    const openTimeEditor = () => {
        stopCompletionAlarm();
        if (running) stopTimer();
        isEditingTime = true;
        displayEl?.classList.add('hidden');
        editWrapEl?.classList.remove('hidden');
        if (customInputEl) {
            customInputEl.value = formatTime(widget.data.remainingSec);
            requestAnimationFrame(() => {
                customInputEl.focus();
                customInputEl.select();
            });
        }
    };

    const startTimer = () => {
        stopCompletionAlarm();
        if (isEditingTime) closeTimeEditor(true);
        if (widget.data.remainingSec <= 0) {
            widget.data.remainingSec = widget.data.durationSec || 60;
        }
        running = true;
        syncToggleButtonUI();
        intervalId = setInterval(() => {
            widget.data.remainingSec -= 1;
            syncDisplay();
            if (widget.data.remainingSec <= 0) {
                widget.data.remainingSec = 0;
                stopTimer();
                triggerFiveSecondAlarm();
                showToast('Timer finished!');
                scheduleWorkspaceSave();
            }
        }, 1000);
    };

    syncDisplay();

    displayEl?.addEventListener('click', (e) => {
        e.stopPropagation();
        openTimeEditor();
    });

    customInputEl?.addEventListener('click', (e) => e.stopPropagation());
    customInputEl?.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
            e.preventDefault();
            closeTimeEditor(true);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            closeTimeEditor(false);
        }
    });
    customInputEl?.addEventListener('blur', () => {
        closeTimeEditor(true);
    });

    toggleBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (alarmActive) {
            stopCompletionAlarm();
            return;
        }
        if (running) stopTimer();
        else startTimer();
    });

    bodyEl.querySelector('[data-timer-reset]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        stopCompletionAlarm();
        if (isEditingTime) closeTimeEditor(false);
        stopTimer();
        widget.data.remainingSec = widget.data.durationSec;
        syncDisplay();
        scheduleWorkspaceSave();
    });

    bodyEl.querySelectorAll('[data-preset-min]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            stopCompletionAlarm();
            if (isEditingTime) closeTimeEditor(false);
            stopTimer();
            const mins = Number(btn.getAttribute('data-preset-min')) || 5;
            widget.data.durationSec = mins * 60;
            widget.data.remainingSec = mins * 60;
            syncDisplay();
            scheduleWorkspaceSave();
        });
    });

    bodyEl.querySelectorAll('[data-timer-mode-switch]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (btn.getAttribute('data-timer-mode-switch') === 'multi') {
                stopCompletionAlarm();
                if (isEditingTime) closeTimeEditor(false);
                stopTimer();
                widget.data.mode = 'multi';
                renderTimerWidget(widget, bodyEl);
                refreshIcons();
                scheduleWorkspaceSave();
            }
        });
    });

    registerWidgetCleanup(widget.id, () => {
        stopCompletionAlarm();
        if (intervalId) {
            clearInterval(intervalId);
            intervalId = null;
        }
    });
}

/* 3. CLOCK WIDGET (Adaptive Aspect-Ratio Analog/Digital + Half-Height Seconds) */
function renderClockWidget(widget, bodyEl) {
    const prefMode = widget.data.mode || 'auto';
    const aspectRatio = (widget.w || 265) / Math.max(1, widget.h || 175);
    const effectiveMode = prefMode === 'auto'
        ? (aspectRatio < 1.35 ? 'analog' : 'digital')
        : prefMode;

    if (effectiveMode === 'analog') {
        const tickMarks = Array.from({ length: 12 }, (_, idx) => {
            const angle = idx * 30;
            const isMajor = idx % 3 === 0;
            return `<line x1="60" y1="${isMajor ? 9 : 10}" x2="60" y2="${isMajor ? 17 : 14.5}" stroke="${isMajor ? '#0f172a' : '#64748b'}" stroke-width="${isMajor ? 2.4 : 1.5}" stroke-linecap="round" transform="rotate(${angle} 60 60)" />`;
        }).join('');

        bodyEl.innerHTML = `
            <div class="w-full h-full p-3 flex flex-col items-center justify-center overflow-hidden gap-1">
                <svg viewBox="0 0 120 120" class="w-full flex-1 min-h-0 object-contain" style="max-width: min(100%, ${Math.max(110, widget.h - (widget.data.bellScheduleId ? 48 : 24))}px); max-height: min(100%, ${Math.max(110, widget.w - 24)}px);">
                    <circle cx="60" cy="60" r="54" fill="#ffffff" stroke="#cbd5e1" stroke-width="2.5"/>
                    ${tickMarks}
                    <line data-hand-hour x1="60" y1="60" x2="60" y2="30" stroke="#0f172a" stroke-width="4" stroke-linecap="round"/>
                    <line data-hand-min x1="60" y1="60" x2="60" y2="18" stroke="#334155" stroke-width="2.6" stroke-linecap="round"/>
                    <line data-hand-sec x1="60" y1="65" x2="60" y2="15" stroke="#0d9488" stroke-width="1.5" stroke-linecap="round"/>
                    <circle cx="60" cy="60" r="3.4" fill="#0d9488"/>
                </svg>
                <div data-clock-bell-pill class="hidden text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200/80 truncate max-w-full shrink-0"></div>
            </div>
        `;
    } else {
        const fontScale = Math.max(0.75, Math.min(1.6, Number(widget.data.fontScale) || 1));
        const baseFontPx = Math.max(26, Math.min(72, Math.round(Math.min(widget.w * 0.17, widget.h * 0.34))));
        const fontPx = Math.round(baseFontPx * fontScale);
        const subPx = Math.round(11 * fontScale);
        bodyEl.innerHTML = `
            <div class="w-full h-full p-4 flex flex-col items-center justify-center text-center overflow-hidden">
                <div class="flex items-baseline justify-center font-black tracking-wide text-slate-900 tabular-nums leading-none" style="font-size: ${fontPx}px;">
                    <span data-clock-hm>--:--</span><span data-clock-sec class="font-extrabold text-slate-700 ml-1" style="font-size: 0.5em;"></span>
                </div>
                <div class="flex items-center justify-center gap-2 mt-2.5">
                    <span data-clock-ampm class="font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-teal-50 text-teal-700" style="font-size: ${subPx}px;"></span>
                    <span data-clock-date class="font-bold text-slate-500" style="font-size: ${subPx}px;"></span>
                </div>
                <div data-clock-bell-pill class="hidden mt-2 text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200/80 truncate max-w-full"></div>
            </div>
        `;
    }

    const clockEls = {
        hour: bodyEl.querySelector('[data-hand-hour]'),
        min: bodyEl.querySelector('[data-hand-min]'),
        sec: bodyEl.querySelector('[data-hand-sec]'),
        hm: bodyEl.querySelector('[data-clock-hm]'),
        secText: bodyEl.querySelector('[data-clock-sec]'),
        ampm: bodyEl.querySelector('[data-clock-ampm]'),
        date: bodyEl.querySelector('[data-clock-date]'),
        bellPill: bodyEl.querySelector('[data-clock-bell-pill]')
    };
    const bellAlertState = { lastKey: '' };
    const activeSchool = getActiveTeacher()?.school || '';
    const staffForClock = findStaffProfileForSchool(activeSchool);
    if (widget.data.bellScheduleId && staffForClock && state.isStaffUnlocked && !state.loadedTeacherIds.has(staffForClock.id)) {
        ensureSchoolBellSchedulesLoaded(activeSchool).catch(() => {});
    }

    const updateClock = () => {
        const now = new Date();
        if (effectiveMode === 'analog') {
            const sec = now.getSeconds();
            const min = now.getMinutes() + sec / 60;
            const hr = (now.getHours() % 12) + min / 60;
            clockEls.hour?.setAttribute('transform', `rotate(${hr * 30} 60 60)`);
            clockEls.min?.setAttribute('transform', `rotate(${min * 6} 60 60)`);
            const secHand = clockEls.sec;
            if (secHand) {
                secHand.style.display = widget.data.showSeconds === false ? 'none' : 'block';
                secHand.setAttribute('transform', `rotate(${sec * 6} 60 60)`);
            }
        } else {
            let h = now.getHours();
            const m = String(now.getMinutes()).padStart(2, '0');
            const s = String(now.getSeconds()).padStart(2, '0');
            const ampm = h >= 12 ? 'PM' : 'AM';
            if (!widget.data.is24h) {
                h = h % 12 || 12;
            }
            const hStr = widget.data.is24h ? String(h).padStart(2, '0') : String(h);
            const hmEl = clockEls.hm;
            const secEl = clockEls.secText;
            const aEl = clockEls.ampm;
            const dEl = clockEls.date;
            if (hmEl) hmEl.textContent = `${hStr}:${m}`;
            if (secEl) {
                secEl.style.display = widget.data.showSeconds === false ? 'none' : 'inline';
                secEl.textContent = `:${s}`;
            }
            if (aEl) aEl.textContent = widget.data.is24h ? '24H' : ampm;
            if (dEl) {
                dEl.textContent = now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
            }
        }

        if (clockEls.bellPill) {
            if (!widget.data.bellScheduleId) {
                clockEls.bellPill.classList.add('hidden');
            } else {
                const { schedules } = getSchoolBellSchedules(getActiveTeacher()?.school || '');
                const sch = schedules.find(s => s.id === widget.data.bellScheduleId) || schedules[0];
                if (!sch) {
                    clockEls.bellPill.classList.add('hidden');
                } else {
                    const info = evaluateBellScheduleState(sch, now);
                    const minsBefore = Math.max(0, Math.min(15, Number(widget.data.bellAlertMinutesBefore ?? 2)));
                    const alertOn = Boolean(widget.data.bellAlertEnabled);
                    const alertTag = alertOn ? ` · Bell ${minsBefore}m` : '';
                    const lunchTag = (Array.isArray(info.activeLunches) && info.activeLunches.length > 0)
                        ? ` · ${info.activeLunches.map(l => `${l.label} ${formatCountdownMMSS(l.remainingSec)}`).join(' · ')}`
                        : '';
                    let txt = '';
                    if (info.status === 'in-period') {
                        txt = `${info.currentPeriod.label} · ${formatCountdownMMSS(info.remainingSec)}${lunchTag}${alertTag}`;
                    } else if (info.status === 'passing') {
                        txt = `Passing · ${formatCountdownMMSS(info.remainingSec)} to ${info.nextPeriod?.label || 'Next'}${lunchTag}`;
                    } else if (info.status === 'before') {
                        txt = `Starts ${formatCountdownMMSS(info.remainingSec)} · ${info.nextPeriod?.label || sch.name}${lunchTag}`;
                    } else {
                        txt = `${sch.name} · Done${lunchTag}`;
                    }
                    clockEls.bellPill.textContent = txt;
                    clockEls.bellPill.classList.remove('hidden');
                    if (alertOn) {
                        triggerBellAlertIfDue(bellAlertState, sch, info, {
                            enabled: true,
                            minutesBefore: minsBefore,
                            soundType: widget.data.bellAlertSound || 'school-bell',
                            dateObj: now
                        });
                    }
                }
            }
        }
    };

    let clockTimer = null;
    const tickClock = () => {
        updateClock();
        const nowMs = Date.now();
        const showSeconds = widget.data.showSeconds !== false || Boolean(widget.data.bellScheduleId && widget.data.bellAlertEnabled);
        const period = showSeconds ? 1000 : 60000;
        clockTimer = setTimeout(tickClock, period - (nowMs % period) + 20);
    };
    tickClock();
    registerWidgetCleanup(widget.id, () => clearTimeout(clockTimer));
}

/* 4. VOLUME METER WIDGET (Immediate Mic/Audio Teardown on Close) */
function renderVolumeWidget(widget, bodyEl) {
    if (typeof widget.data.threshold !== 'number') widget.data.threshold = 65;
    if (!widget.data.soundType) {
        widget.data.soundType = widget.data.chime === false ? 'none' : 'school-bell';
    }
    if (typeof widget.data.alertVolume !== 'number') {
        widget.data.alertVolume = 85;
    }

    let activeMode = 'off';
    let mediaStream = null;
    let audioCtx = null;
    let analyser = null;
    let rafId = null;
    let simIntervalId = null;
    let lastAlertAt = 0;
    let isDestroyed = false;

    const currentSoundObj = VOLUME_ALERT_SOUNDS.find(s => s.id === widget.data.soundType) || VOLUME_ALERT_SOUNDS[0];

    bodyEl.innerHTML = `
        <div class="w-full h-full p-4 flex flex-col justify-between gap-2">
            <div class="flex items-center justify-between gap-1.5">
                <button type="button" data-vol-mic-btn class="flex-1 py-1.5 px-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition">
                    <i data-lucide="mic" class="w-3.5 h-3.5"></i>
                    <span>Start Mic</span>
                </button>
                <button type="button" data-vol-test-bell title="Test Alert Bell (${escapeHtml(currentSoundObj.label)} · ${widget.data.alertVolume}%)" class="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200/80 transition shrink-0">
                    <i data-lucide="bell-ring" class="w-3.5 h-3.5"></i>
                </button>
                <span data-vol-badge class="text-[11px] font-extrabold px-2 py-1 rounded-lg bg-slate-100 text-slate-600 tabular-nums shrink-0">OFF</span>
            </div>

            <div class="my-auto py-1">
                <div class="relative w-full h-7 rounded-2xl bg-slate-100 overflow-hidden border border-slate-200/80 p-1">
                    <div data-vol-fill class="h-full rounded-xl bg-emerald-500 transition-all duration-75" style="width: 4%"></div>
                    <div data-vol-marker class="absolute top-0 bottom-0 w-0.5 bg-slate-900" style="left: ${widget.data.threshold}%"></div>
                </div>
                <div class="flex justify-between text-[10px] font-bold text-slate-400 mt-1 px-0.5">
                    <span>Quiet</span>
                    <span>Partners</span>
                    <span>Too Loud</span>
                </div>
            </div>

            <div class="space-y-1.5">
                <div class="flex items-center gap-2">
                    <span class="text-[10px] font-extrabold text-slate-500 w-9 shrink-0">Limit</span>
                    <input data-vol-slider type="range" min="20" max="95" value="${widget.data.threshold}" class="w-full accent-rose-500 cursor-pointer" />
                    <span data-vol-limit-label class="text-[10px] font-extrabold text-slate-700 w-7 text-right tabular-nums">${widget.data.threshold}%</span>
                </div>
                <div class="flex items-center gap-1.5">
                    <select data-vol-sound-select title="Choose Alert Bell Sound" class="flex-1 min-w-0 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200/80 text-[10px] font-extrabold text-slate-700 outline-none cursor-pointer transition">
                        ${VOLUME_ALERT_SOUNDS.map(s => `
                            <option value="${s.id}" ${widget.data.soundType === s.id ? 'selected' : ''}>${escapeHtml(s.label)}</option>
                        `).join('')}
                    </select>
                    <div class="flex items-center gap-1 shrink-0" title="Alert Bell Volume">
                        <i data-lucide="volume-2" class="w-3 h-3 text-slate-500"></i>
                        <input data-vol-alert-slider type="range" min="10" max="100" value="${widget.data.alertVolume}" class="w-14 accent-teal-600 cursor-pointer" />
                        <span data-vol-alert-label class="text-[10px] font-extrabold text-slate-600 w-7 text-right tabular-nums">${widget.data.alertVolume}%</span>
                    </div>
                </div>
            </div>
        </div>
    `;

    const micBtn = bodyEl.querySelector('[data-vol-mic-btn]');
    const badgeEl = bodyEl.querySelector('[data-vol-badge]');
    const fillEl = bodyEl.querySelector('[data-vol-fill]');
    const markerEl = bodyEl.querySelector('[data-vol-marker]');
    const sliderEl = bodyEl.querySelector('[data-vol-slider]');
    const limitLabelEl = bodyEl.querySelector('[data-vol-limit-label]');
    const soundSelectEl = bodyEl.querySelector('[data-vol-sound-select]');
    const alertSliderEl = bodyEl.querySelector('[data-vol-alert-slider]');
    const alertLabelEl = bodyEl.querySelector('[data-vol-alert-label]');

    const renderLevel = (levelPct) => {
        if (isDestroyed) return;
        const clamped = Math.max(0, Math.min(100, Math.round(levelPct)));
        if (fillEl) {
            fillEl.style.width = `${Math.max(4, clamped)}%`;
            if (clamped >= widget.data.threshold) {
                fillEl.className = 'h-full rounded-xl bg-rose-500 transition-all duration-75';
            } else if (clamped >= widget.data.threshold * 0.72) {
                fillEl.className = 'h-full rounded-xl bg-amber-400 transition-all duration-75';
            } else {
                fillEl.className = 'h-full rounded-xl bg-emerald-500 transition-all duration-75';
            }
        }
        if (badgeEl) {
            badgeEl.textContent = `${clamped}%`;
            badgeEl.className = clamped >= widget.data.threshold
                ? 'text-[11px] font-extrabold px-2 py-1 rounded-lg bg-rose-100 text-rose-700 tabular-nums shrink-0'
                : 'text-[11px] font-extrabold px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 tabular-nums shrink-0';
        }
        if (clamped >= widget.data.threshold && widget.data.soundType !== 'none') {
            const now = Date.now();
            if (now - lastAlertAt > 3500) {
                lastAlertAt = now;
                playVolumeAlertSound(widget.data.soundType || 'school-bell', widget.data.alertVolume ?? 85);
            }
        }
    };

    const teardownAudio = (resetUi = true) => {
        activeMode = 'off';
        if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
        if (simIntervalId) {
            clearInterval(simIntervalId);
            simIntervalId = null;
        }
        if (mediaStream) {
            try {
                mediaStream.getTracks().forEach(track => track.stop());
            } catch (_) {}
            mediaStream = null;
        }
        if (audioCtx) {
            try { audioCtx.close(); } catch (_) {}
            audioCtx = null;
        }
        analyser = null;

        if (resetUi && !isDestroyed) {
            if (micBtn) {
                micBtn.innerHTML = `<i data-lucide="mic" class="w-3.5 h-3.5"></i><span>Start Mic</span>`;
                micBtn.className = 'flex-1 py-1.5 px-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition';
                refreshIcons();
            }
            if (fillEl) {
                fillEl.style.width = '4%';
                fillEl.className = 'h-full rounded-xl bg-emerald-500 transition-all duration-75';
            }
            if (badgeEl) {
                badgeEl.textContent = 'OFF';
                badgeEl.className = 'text-[11px] font-extrabold px-2 py-1 rounded-lg bg-slate-100 text-slate-600 tabular-nums shrink-0';
            }
        }
    };

    const startSimulatedMeter = () => {
        teardownAudio(false);
        activeMode = 'sim';
        if (micBtn) {
            micBtn.innerHTML = `<i data-lucide="square" class="w-3.5 h-3.5"></i><span>Stop (Demo)</span>`;
            micBtn.className = 'flex-1 py-1.5 px-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition';
            refreshIcons();
        }
        let phase = 0;
        simIntervalId = setInterval(() => {
            if (isDestroyed || activeMode !== 'sim') return;
            phase += 0.35;
            const wave = 34 + Math.sin(phase) * 18 + (Math.random() * 14 - 7);
            renderLevel(wave);
        }, 140);
    };

    const startMicrophone = async () => {
        teardownAudio(false);
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            showToast('Microphone unavailable — running classroom demo level.');
            startSimulatedMeter();
            return;
        }
        try {
            mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            if (isDestroyed) {
                teardownAudio(false);
                return;
            }
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            audioCtx = new AudioCtx();
            const source = audioCtx.createMediaStreamSource(mediaStream);
            analyser = audioCtx.createAnalyser();
            analyser.fftSize = 256;
            source.connect(analyser);

            activeMode = 'mic';
            if (micBtn) {
                micBtn.innerHTML = `<i data-lucide="square" class="w-3.5 h-3.5"></i><span>Stop Mic</span>`;
                micBtn.className = 'flex-1 py-1.5 px-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition';
                refreshIcons();
            }

            const dataArray = new Uint8Array(analyser.frequencyBinCount);
            let lastTickAt = 0;
            const tick = (timestamp) => {
                if (isDestroyed || activeMode !== 'mic' || !analyser) return;
                if (timestamp - lastTickAt < 66) {
                    rafId = requestAnimationFrame(tick);
                    return;
                }
                lastTickAt = timestamp;
                analyser.getByteTimeDomainData(dataArray);
                let sumSquares = 0;
                for (let i = 0; i < dataArray.length; i++) {
                    const norm = (dataArray[i] - 128) / 128;
                    sumSquares += norm * norm;
                }
                const rms = Math.sqrt(sumSquares / dataArray.length);
                const pct = Math.min(100, rms * 260);
                renderLevel(pct);
                rafId = requestAnimationFrame(tick);
            };
            rafId = requestAnimationFrame(tick);
        } catch (_) {
            showToast('Mic permission blocked — using simulated room meter.');
            startSimulatedMeter();
        }
    };

    micBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (activeMode !== 'off') {
            teardownAudio(true);
        } else {
            startMicrophone();
        }
    });

    sliderEl?.addEventListener('input', (e) => {
        e.stopPropagation();
        const val = Number(e.target.value) || 65;
        widget.data.threshold = val;
        if (markerEl) markerEl.style.left = `${val}%`;
        if (limitLabelEl) limitLabelEl.textContent = `${val}%`;
    });

    sliderEl?.addEventListener('change', () => {
        scheduleWorkspaceSave();
    });

    bodyEl.querySelector('[data-vol-test-bell]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (widget.data.soundType === 'none') {
            showToast('Alert sound is set to Visual Only.');
            return;
        }
        playVolumeAlertSound(widget.data.soundType || 'school-bell', widget.data.alertVolume ?? 85);
    });

    soundSelectEl?.addEventListener('change', (e) => {
        e.stopPropagation();
        widget.data.soundType = e.target.value;
        widget.data.chime = e.target.value !== 'none';
        scheduleWorkspaceSave();
        if (widget.data.soundType !== 'none') {
            playVolumeAlertSound(widget.data.soundType, widget.data.alertVolume ?? 85);
        }
    });

    alertSliderEl?.addEventListener('input', (e) => {
        e.stopPropagation();
        const val = Number(e.target.value) || 85;
        widget.data.alertVolume = val;
        if (alertLabelEl) alertLabelEl.textContent = `${val}%`;
    });

    alertSliderEl?.addEventListener('change', (e) => {
        e.stopPropagation();
        scheduleWorkspaceSave();
        if (widget.data.soundType !== 'none') {
            playVolumeAlertSound(widget.data.soundType || 'school-bell', widget.data.alertVolume ?? 85);
        }
    });

    bodyEl.querySelectorAll('[data-timer-mode-switch]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (btn.getAttribute('data-timer-mode-switch') === 'multi') {
                stopCompletionAlarm();
                if (isEditingTime) closeTimeEditor(false);
                stopTimer();
                widget.data.mode = 'multi';
                renderTimerWidget(widget, bodyEl);
                refreshIcons();
                scheduleWorkspaceSave();
            }
        });
    });

    registerWidgetCleanup(widget.id, () => {
        isDestroyed = true;
        teardownAudio(false);
    });
}

/* 5. AD-FREE VIDEO PLAYER WIDGET (Start Timestamp, Loop & Fill-Board Theater Mode) */
function parseYouTubeId(input) {
    const raw = String(input || '').trim();
    if (!raw) return null;
    if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
    const patterns = [
        /(?:youtube\.com\/watch\?v=|youtube-nocookie\.com\/watch\?v=)([a-zA-Z0-9_-]{11})/,
        /(?:youtu\.be\/)([a-zA-Z0-9_-]{11})/,
        /(?:youtube\.com\/embed\/|youtube-nocookie\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
        /(?:youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/
    ];
    for (const re of patterns) {
        const match = raw.match(re);
        if (match && match[1]) return match[1];
    }
    return null;
}

function ensureTeacherVideoPresets(teacher) {
    if (!teacher || typeof teacher !== 'object') return [];
    if (!Array.isArray(teacher.videoPresets) || teacher.videoPresets.length !== 4) {
        const existing = Array.isArray(teacher.videoPresets) ? teacher.videoPresets : [];
        teacher.videoPresets = Array.from({ length: 4 }, (_, idx) => {
            const item = existing[idx] && typeof existing[idx] === 'object' ? existing[idx] : {};
            return {
                id: String(item.id || `vpreset_${idx + 1}`),
                title: String(item.title || '').trim(),
                url: String(item.url || '').trim()
            };
        });
    }
    return teacher.videoPresets;
}

function getVideoThumbnailInfo(url) {
    const clean = String(url || '').trim();
    if (!clean) return { type: 'empty', src: '', fallbackSrc: '' };
    const ytId = parseYouTubeId(clean);
    if (ytId) {
        return {
            type: 'youtube',
            src: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
            fallbackSrc: `https://i.ytimg.com/vi/${ytId}/mqdefault.jpg`
        };
    }
    return {
        type: 'direct',
        src: clean,
        fallbackSrc: ''
    };
}

function parseVideoStartSeconds(rawInput) {
    const raw = String(rawInput || '').trim();
    if (!raw) return 0;

    if (raw.includes('://') || raw.includes('?') || raw.includes('&') || raw.includes('#')) {
        const match = raw.match(/[?&#](?:t|start)=([0-9hmsHMS]+)/i);
        if (match && match[1]) {
            return parseVideoStartSeconds(match[1]);
        }
        return 0;
    }

    if (raw.includes(':')) {
        const parts = raw.split(':').map(p => p.trim());
        if (parts.some(p => p === '' || Number.isNaN(Number(p)))) return 0;
        if (parts.length === 2) {
            return Math.max(0, Math.floor(Number(parts[0])) * 60 + Math.floor(Number(parts[1])));
        }
        if (parts.length === 3) {
            return Math.max(0, Math.floor(Number(parts[0])) * 3600 + Math.floor(Number(parts[1])) * 60 + Math.floor(Number(parts[2])));
        }
        return 0;
    }

    const hmsMatch = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
    if (hmsMatch && (hmsMatch[1] || hmsMatch[2] || hmsMatch[3])) {
        const h = Number(hmsMatch[1] || 0);
        const m = Number(hmsMatch[2] || 0);
        const s = Number(hmsMatch[3] || 0);
        return Math.max(0, h * 3600 + m * 60 + s);
    }

    const num = Number(raw);
    if (Number.isFinite(num) && num >= 0) {
        return Math.floor(num);
    }
    return 0;
}

function formatShortDuration(sec) {
    const total = Math.max(0, Math.floor(Number(sec) || 0));
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hrs > 0) {
        return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${mins}:${String(secs).padStart(2, '0')}`;
}

function setVideoWidgetFillBoard(widget, cardEl, enable) {
    if (!widget || !cardEl) return;
    const nextState = Boolean(enable);
    widget.data.fillBoard = nextState;

    if (nextState) {
        document.querySelectorAll('.widget-card.is-video-fill-board').forEach(other => {
            if (other !== cardEl) {
                other.classList.remove('is-video-fill-board');
            }
        });
        cardEl.classList.add('is-video-fill-board');
    } else {
        cardEl.classList.remove('is-video-fill-board');
        applyWidgetCardStyle(cardEl, widget);
    }
}

function exitAllVideoFillBoards() {
    const screen = getActiveScreen();
    document.querySelectorAll('.widget-card.is-video-fill-board').forEach(cardEl => {
        const wid = cardEl.getAttribute('data-widget-id');
        const wObj = screen?.widgets?.find(w => w.id === wid);
        if (wObj) {
            setVideoWidgetFillBoard(wObj, cardEl, false);
            const bodyEl = cardEl.querySelector('.widget-body');
            if (bodyEl) {
                renderWidgetContent(wObj, bodyEl);
                refreshIcons();
            }
        } else {
            cardEl.classList.remove('is-video-fill-board');
        }
    });
}

function renderVideoWidget(widget, bodyEl) {
    const url = (widget.data.url || '').trim();
    const ytId = parseYouTubeId(url);
    const loop = Boolean(widget.data.loop);
    const startSec = Math.max(0, Math.floor(Number(widget.data.startSec) || 0));
    const cardEl = bodyEl.closest('.widget-card');
    const isFillBoard = Boolean(widget.data.fillBoard && cardEl?.classList.contains('is-video-fill-board'));

    if (!url) {
        if (cardEl && cardEl.classList.contains('is-video-fill-board')) {
            setVideoWidgetFillBoard(widget, cardEl, false);
        }
        bodyEl.innerHTML = `
            <div class="w-full h-full p-4 flex flex-col items-center justify-center text-center gap-2.5">
                <div class="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                    <i data-lucide="play-square" class="w-5 h-5"></i>
                </div>
                <div class="text-xs font-extrabold text-slate-800">Ad-Free Video Embed</div>
                <p class="text-[11px] text-slate-500 max-w-[260px]">Paste any YouTube link (including <code>?t=</code> timestamps) or direct .mp4/.webm URL.</p>
                <div class="w-full flex items-center gap-1.5 mt-1">
                    <input type="text" data-video-input placeholder="https://youtu.be/...?t=1m30s" class="flex-1 min-w-0 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs outline-none focus:bg-white focus:border-indigo-500" />
                    <button type="button" data-video-load class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0">Load</button>
                </div>
            </div>
        `;
        const inp = bodyEl.querySelector('[data-video-input]');
        const loadFn = () => {
            const val = (inp?.value || '').trim();
            if (!val) return;
            widget.data.url = val;
            const detectedStart = parseVideoStartSeconds(val);
            if (detectedStart > 0) {
                widget.data.startSec = detectedStart;
            }
            renderVideoWidget(widget, bodyEl);
            refreshIcons();
            scheduleWorkspaceSave();
        };
        bodyEl.querySelector('[data-video-load]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            loadFn();
        });
        inp?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') loadFn();
        });
        return;
    }

    let playerHtml = '';
    const ytMountId = ytId ? `yt_widget_player_${widget.id}_${uid('v')}` : '';
    if (ytId) {
        playerHtml = `
            <div class="relative w-full h-full">
                <div id="${ytMountId}" class="w-full h-full"></div>
                <div data-yt-ended-cover class="hidden absolute inset-0 bg-slate-950/90 backdrop-blur-xs flex flex-col items-center justify-center gap-2.5 text-white z-10">
                    <div class="text-xs font-extrabold tracking-tight text-slate-200">Video Finished</div>
                    <button type="button" data-yt-replay-btn class="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold shadow transition">
                        <i data-lucide="rotate-ccw" class="w-3.5 h-3.5"></i>
                        <span>Replay Video</span>
                    </button>
                </div>
            </div>
        `;
    } else {
        const baseVideoUrl = url.split('#')[0];
        const mediaSrc = startSec > 0 ? `${escapeHtml(baseVideoUrl)}#t=${startSec}` : escapeHtml(url);
        playerHtml = `<video src="${mediaSrc}" controls playsinline ${loop ? 'loop' : ''} class="w-full h-full object-contain bg-black rounded-xl"></video>`;
    }

    bodyEl.innerHTML = `
        <div class="w-full h-full p-2.5 flex flex-col gap-1.5">
            <div class="flex-1 w-full min-h-0 overflow-hidden rounded-xl bg-slate-900">
                ${playerHtml}
            </div>
            <div class="flex flex-wrap items-center justify-between gap-1.5 px-1 shrink-0">
                <div class="flex items-center gap-1.5">
                    <button type="button" data-video-loop class="px-2 py-0.5 rounded-lg text-[10px] font-bold border transition ${loop ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'}">
                        Loop: ${loop ? 'ON' : 'OFF'}
                    </button>
                    <label class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-600" title="Start time (MM:SS or seconds)">
                        <span>Start</span>
                        <input type="text" data-video-start-input value="${formatShortDuration(startSec)}" placeholder="0:00" class="w-11 bg-white px-1 py-0.2 rounded text-[10px] font-extrabold text-slate-800 text-center tabular-nums outline-none border border-slate-200 focus:border-indigo-500" />
                    </label>
                </div>
                <div class="flex items-center gap-1.5">
                    <button type="button" data-video-fill-board class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border transition ${isFillBoard ? 'bg-amber-500 text-white border-amber-500' : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'}" title="${isFillBoard ? 'Restore widget size (Esc)' : 'Expand video to fill entire board'}">
                        <i data-lucide="${isFillBoard ? 'minimize-2' : 'maximize-2'}" class="w-3 h-3"></i>
                        <span>${isFillBoard ? 'Exit Full Board' : 'Fill Board'}</span>
                    </button>
                    <button type="button" data-video-change class="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[10px] font-bold text-slate-700">
                        Change Video
                    </button>
                </div>
            </div>
        </div>
    `;

    let widgetYtPlayer = null;
    if (ytId && ytMountId) {
        const endedCover = bodyEl.querySelector('[data-yt-ended-cover]');
        const replayBtn = bodyEl.querySelector('[data-yt-replay-btn]');
        ensureYouTubeIframeApi().then((YT) => {
            const mountNode = document.getElementById(ytMountId);
            if (!mountNode) return;
            widgetYtPlayer = new YT.Player(ytMountId, {
                host: 'https://www.youtube-nocookie.com',
                videoId: ytId,
                width: '100%',
                height: '100%',
                playerVars: {
                    rel: 0,
                    modestbranding: 1,
                    iv_load_policy: 3,
                    playsinline: 1,
                    cc_load_policy: 0,
                    start: startSec > 0 ? startSec : undefined,
                    loop: widget.data.loop ? 1 : 0,
                    playlist: widget.data.loop ? ytId : undefined,
                    origin: window.location.origin
                },
                events: {
                    onReady: (ev) => {
                        const iframeEl = ev.target?.getIframe?.();
                        if (iframeEl) {
                            iframeEl.className = 'w-full h-full border-0 rounded-xl';
                        }
                    },
                    onStateChange: (ev) => {
                        if (ev.data === YT.PlayerState.PLAYING) {
                            endedCover?.classList.add('hidden');
                        } else if (ev.data === YT.PlayerState.ENDED) {
                            if (widget.data.loop) {
                                try {
                                    ev.target.seekTo(startSec > 0 ? startSec : 0, true);
                                    ev.target.playVideo();
                                } catch (_) {}
                            } else {
                                endedCover?.classList.remove('hidden');
                            }
                        }
                    }
                }
            });
        });

        replayBtn?.addEventListener('click', (e) => {
            e.stopPropagation();
            endedCover?.classList.add('hidden');
            if (widgetYtPlayer && typeof widgetYtPlayer.seekTo === 'function') {
                try {
                    widgetYtPlayer.seekTo(startSec > 0 ? startSec : 0, true);
                    widgetYtPlayer.playVideo();
                } catch (_) {}
            }
        });

        bodyEl.querySelectorAll('[data-timer-mode-switch]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (btn.getAttribute('data-timer-mode-switch') === 'multi') {
                stopCompletionAlarm();
                if (isEditingTime) closeTimeEditor(false);
                stopTimer();
                widget.data.mode = 'multi';
                renderTimerWidget(widget, bodyEl);
                refreshIcons();
                scheduleWorkspaceSave();
            }
        });
    });

    registerWidgetCleanup(widget.id, () => {
            if (widgetYtPlayer && typeof widgetYtPlayer.destroy === 'function') {
                try { widgetYtPlayer.destroy(); } catch (_) {}
                widgetYtPlayer = null;
            }
        });
    }

    bodyEl.querySelector('[data-video-loop]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        widget.data.loop = !loop;
        renderVideoWidget(widget, bodyEl);
        refreshIcons();
        scheduleWorkspaceSave();
    });

    const startInp = bodyEl.querySelector('[data-video-start-input]');
    const commitStartTime = () => {
        const parsed = parseVideoStartSeconds(startInp?.value);
        widget.data.startSec = parsed;
        renderVideoWidget(widget, bodyEl);
        refreshIcons();
        scheduleWorkspaceSave();
    };
    startInp?.addEventListener('click', (e) => e.stopPropagation());
    startInp?.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
            e.preventDefault();
            commitStartTime();
        }
    });
    startInp?.addEventListener('change', commitStartTime);

    bodyEl.querySelector('[data-video-fill-board]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const targetCard = bodyEl.closest('.widget-card');
        const nextExpand = !(targetCard && targetCard.classList.contains('is-video-fill-board'));
        setVideoWidgetFillBoard(widget, targetCard, nextExpand);
        renderVideoWidget(widget, bodyEl);
        refreshIcons();
    });

    bodyEl.querySelector('[data-video-change]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const targetCard = bodyEl.closest('.widget-card');
        if (targetCard) setVideoWidgetFillBoard(widget, targetCard, false);
        widget.data.url = '';
        widget.data.startSec = 0;
        renderVideoWidget(widget, bodyEl);
        refreshIcons();
        scheduleWorkspaceSave();
    });
}

/* 5B. IMAGE WIDGET (Bell Schedule, Diagrams, Photo Upload or Online URL) */
function compressImageFileToDataUrl(file, maxDimension = 1400, quality = 0.84, maxChars = 42000) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.onload = () => {
            const dataUrl = String(reader.result || '');
            if ((file.type === 'image/svg+xml' || file.type === 'image/gif') && dataUrl.length <= maxChars) {
                resolve(dataUrl);
                return;
            }
            const img = new Image();
            img.onerror = () => {
                if (dataUrl.length <= maxChars) {
                    resolve(dataUrl);
                } else {
                    reject(new Error('Could not decode that image file.'));
                }
            };
            img.onload = () => {
                const natW = Math.max(1, img.naturalWidth || img.width || 1);
                const natH = Math.max(1, img.naturalHeight || img.height || 1);
                if (file.type !== 'image/svg+xml' && file.type !== 'image/gif' &&
                    natW <= maxDimension && natH <= maxDimension && dataUrl.length <= maxChars) {
                    resolve(dataUrl);
                    return;
                }

                const canvas = document.createElement('canvas');
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    if (dataUrl.length <= maxChars) {
                        resolve(dataUrl);
                    } else {
                        reject(new Error('Canvas unavailable to compress image.'));
                    }
                    return;
                }

                canvas.width = 2;
                canvas.height = 2;
                const supportsWebp = canvas.toDataURL('image/webp', 0.8).startsWith('data:image/webp');
                const mime = supportsWebp ? 'image/webp' : 'image/jpeg';

                const encodeAt = (targetW, targetH, q) => {
                    canvas.width = targetW;
                    canvas.height = targetH;
                    if (mime === 'image/jpeg') {
                        ctx.fillStyle = '#ffffff';
                        ctx.fillRect(0, 0, targetW, targetH);
                    } else {
                        ctx.clearRect(0, 0, targetW, targetH);
                    }
                    ctx.drawImage(img, 0, 0, targetW, targetH);
                    return canvas.toDataURL(mime, q);
                };

                let bestUrl = '';
                let dim = Math.min(maxDimension, Math.max(natW, natH));
                const firstQualities = [Math.min(quality, 0.84), 0.72, 0.60, 0.48, 0.38];
                const stepQualities = [0.68, 0.54, 0.42, 0.32, 0.24];

                for (let step = 0; step < 9; step++) {
                    const scale = Math.min(1, dim / Math.max(natW, natH));
                    const w = Math.max(1, Math.round(natW * scale));
                    const h = Math.max(1, Math.round(natH * scale));
                    const qualities = step === 0 ? firstQualities : stepQualities;

                    for (const q of qualities) {
                        const candidate = encodeAt(w, h, q);
                        if (!bestUrl || candidate.length < bestUrl.length) {
                            bestUrl = candidate;
                        }
                        if (candidate.length <= maxChars) {
                            resolve(candidate);
                            return;
                        }
                    }
                    if (dim <= 240) break;
                    dim = Math.max(240, Math.round(dim * 0.78));
                }

                if (bestUrl && bestUrl.length <= maxChars) {
                    resolve(bestUrl);
                } else {
                    reject(new Error('Image is too detailed to fit under the 42 KB cloud limit. Try cropping it or using an image URL.'));
                }
            };
            img.src = dataUrl;
        };
        reader.readAsDataURL(file);
    });
}

function renderImageWidget(widget, bodyEl) {
    if (!widget.data || typeof widget.data !== 'object') widget.data = {};
    const url = (widget.data.url || '').trim();
    const fitMode = widget.data.fit === 'cover' ? 'cover' : 'contain';
    const caption = (widget.data.caption || '').trim();
    const cardEl = bodyEl.closest('.widget-card');
    const isFillBoard = Boolean(widget.data.fillBoard && cardEl?.classList.contains('is-video-fill-board'));

    if (!url) {
        if (cardEl && cardEl.classList.contains('is-video-fill-board')) {
            setVideoWidgetFillBoard(widget, cardEl, false);
        }
        bodyEl.innerHTML = `
            <div class="w-full h-full p-4 flex flex-col items-center justify-center text-center gap-2.5">
                <div class="w-10 h-10 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center">
                    <i data-lucide="image-plus" class="w-5 h-5"></i>
                </div>
                <div class="text-xs font-extrabold text-slate-800">Display Classroom Image</div>
                <p class="text-[11px] text-slate-500 max-w-[260px]">Upload a bell schedule, lab diagram, or paste an image link.</p>
                <div class="w-full flex items-center gap-1.5 mt-0.5">
                    <input type="text" data-img-url-input placeholder="Paste image URL (https://...)" class="flex-1 min-w-0 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs outline-none focus:bg-white focus:border-sky-500" />
                    <button type="button" data-img-load-btn class="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shrink-0 transition">Load</button>
                </div>
                <div class="w-full flex items-center justify-center pt-0.5">
                    <label data-img-upload-label class="w-full py-2 px-3 rounded-xl bg-slate-100 hover:bg-sky-50 border border-dashed border-slate-300 hover:border-sky-400 text-xs font-bold text-slate-700 hover:text-sky-800 flex items-center justify-center gap-1.5 cursor-pointer transition">
                        <i data-lucide="upload" class="w-3.5 h-3.5 text-sky-600"></i>
                        <span>Upload Image from Computer</span>
                        <input type="file" data-img-file-input accept="image/*" class="sr-only" />
                    </label>
                </div>
            </div>
        `;

        const urlInp = bodyEl.querySelector('[data-img-url-input]');
        const fileInp = bodyEl.querySelector('[data-img-file-input]');
        const uploadLabel = bodyEl.querySelector('[data-img-upload-label]');

        const loadFromUrl = () => {
            const nextUrl = (urlInp?.value || '').trim();
            if (!nextUrl) return;
            widget.data.url = nextUrl;
            renderImageWidget(widget, bodyEl);
            refreshIcons();
            scheduleWorkspaceSave();
        };

        bodyEl.querySelector('[data-img-load-btn]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            loadFromUrl();
        });

        urlInp?.addEventListener('pointerdown', (e) => e.stopPropagation());
        urlInp?.addEventListener('click', (e) => e.stopPropagation());
        urlInp?.addEventListener('keydown', (e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
                e.preventDefault();
                loadFromUrl();
            }
        });

        uploadLabel?.addEventListener('pointerdown', (e) => e.stopPropagation());
        uploadLabel?.addEventListener('click', (e) => e.stopPropagation());
        fileInp?.addEventListener('pointerdown', (e) => e.stopPropagation());
        fileInp?.addEventListener('click', (e) => e.stopPropagation());
        fileInp?.addEventListener('change', async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
                const compressedDataUrl = await compressImageFileToDataUrl(file);
                widget.data.url = compressedDataUrl;
                renderImageWidget(widget, bodyEl);
                refreshIcons();
                scheduleWorkspaceSave();
                showToast('Image loaded!');
            } catch (err) {
                showToast(err?.message || 'Could not load that image file.');
            } finally {
                e.target.value = '';
            }
        });
        return;
    }

    bodyEl.innerHTML = `
        <div class="w-full h-full ${isFillBoard ? 'p-3 bg-slate-950' : 'p-2'} flex flex-col gap-1.5 relative">
            ${caption ? `
                <div class="px-2 py-0.5 text-center shrink-0">
                    <span data-image-caption class="text-xs font-extrabold tracking-tight ${isFillBoard ? 'text-white' : 'text-slate-800'}">${escapeHtml(caption)}</span>
                </div>
            ` : ''}
            <div class="relative flex-1 w-full min-h-0 overflow-hidden ${isFillBoard ? 'rounded-xl' : 'rounded-2xl'} flex items-center justify-center">
                <img src="${escapeHtml(url)}" alt="${escapeHtml(caption || 'Classroom Image')}"
                     class="w-full h-full ${fitMode === 'cover' ? 'object-cover' : 'object-contain'} select-none pointer-events-none" />
            </div>
            ${isFillBoard ? `
                <button type="button" data-img-exit-full-board class="absolute bottom-4 right-4 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold shadow-lg transition">
                    <i data-lucide="minimize-2" class="w-3.5 h-3.5"></i>
                    <span>Exit Full Board</span>
                </button>
            ` : ''}
        </div>
    `;

    const imgEl = bodyEl.querySelector('img');
    imgEl?.addEventListener('error', () => {
        showToast("Image didn't load — check the URL or choose another.");
    }, { once: true });

    bodyEl.querySelector('[data-img-exit-full-board]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const targetCard = bodyEl.closest('.widget-card');
        if (targetCard) setVideoWidgetFillBoard(widget, targetCard, false);
        renderImageWidget(widget, bodyEl);
        refreshIcons();
    });
}

/* 6. RICH-TEXT HELPERS & PER-TEACHER AGENDAS WIDGET */
const TEXT_COLOR_SWATCHES = [
    { name: 'Slate Ink', hex: '#1e293b' },
    { name: 'Teal Topic', hex: '#0f766e' },
    { name: 'Royal Blue', hex: '#1d4ed8' },
    { name: 'Violet', hex: '#6d28d9' },
    { name: 'Crimson', hex: '#be123c' },
    { name: 'Amber', hex: '#b45309' },
    { name: 'Emerald', hex: '#047857' }
];

function hasActiveSelectionInEditor(editorEl) {
    if (!editorEl) return false;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false;
    const range = sel.getRangeAt(0);
    return editorEl.contains(range.commonAncestorContainer);
}

function adjustHighlightedTextSize(editorEl, deltaPx, baseFontPx) {
    if (!editorEl) return false;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false;
    const range = sel.getRangeAt(0);
    if (!editorEl.contains(range.commonAncestorContainer)) return false;

    const startEl = range.startContainer.nodeType === Node.TEXT_NODE
        ? range.startContainer.parentElement
        : range.startContainer;
    const computedPx = startEl
        ? parseFloat(window.getComputedStyle(startEl).fontSize)
        : (baseFontPx || 16);
    const currentPx = Number.isFinite(computedPx) && computedPx > 0 ? computedPx : (baseFontPx || 16);
    const nextPx = Math.max(10, Math.min(72, Math.round(currentPx + deltaPx)));

    const fragment = range.extractContents();
    fragment.querySelectorAll('[style*="font-size"]').forEach(el => {
        el.style.fontSize = '';
    });

    const span = document.createElement('span');
    span.style.fontSize = `${nextPx}px`;
    span.appendChild(fragment);
    range.insertNode(span);

    const newRange = document.createRange();
    newRange.selectNodeContents(span);
    sel.removeAllRanges();
    sel.addRange(newRange);
    return true;
}

function applyRichTextBlockType(editorEl, blockTag) {
    if (!editorEl) return;
    editorEl.focus();
    const cleanTag = String(blockTag || 'P').toUpperCase();
    if (cleanTag === 'UL') {
        document.execCommand('insertUnorderedList', false, null);
        return;
    }
    const tagArg = cleanTag === 'H2' ? 'H2' : cleanTag === 'H3' ? 'H3' : 'P';
    document.execCommand('formatBlock', false, `<${tagArg}>`);
}

function applyRichTextColor(editorEl, hexColor, savedRange) {
    if (!editorEl || !hexColor) return;
    editorEl.focus();
    const sel = window.getSelection();
    let range = null;
    if (savedRange && editorEl.contains(savedRange.commonAncestorContainer)) {
        range = savedRange.cloneRange();
        sel.removeAllRanges();
        sel.addRange(range);
    } else if (sel && sel.rangeCount > 0) {
        const current = sel.getRangeAt(0);
        if (editorEl.contains(current.commonAncestorContainer)) {
            range = current;
        }
    }
    if (range && !range.collapsed) {
        const fragment = range.extractContents();
        fragment.querySelectorAll('font').forEach(el => {
            el.replaceWith(document.createTextNode(el.textContent || ''));
        });
        fragment.querySelectorAll('[style]').forEach(el => {
            el.style.color = '';
        });
        const span = document.createElement('span');
        span.style.color = hexColor;
        span.appendChild(fragment);
        range.insertNode(span);
        const newRange = document.createRange();
        newRange.selectNodeContents(span);
        sel.removeAllRanges();
        sel.addRange(newRange);
        editorEl.dispatchEvent(new Event('input', { bubbles: true }));
        return;
    }
    try {
        document.execCommand('styleWithCSS', false, true);
    } catch (_) {}
    document.execCommand('foreColor', false, hexColor);
}

function buildCompactColorPickerHtml(prefix) {
    return `
        <div class="relative inline-flex items-center" data-${prefix}-color-wrap>
            <button type="button" data-${prefix}-color-trigger title="Font Color"
                class="h-5 px-1.5 rounded-md hover:bg-slate-100 inline-flex items-center gap-0.5 text-[10px] font-black text-slate-700 transition">
                <span class="flex flex-col items-center leading-none">
                    <span>A</span>
                    <span data-${prefix}-color-bar class="w-3 h-[2.5px] rounded-full mt-[1px]" style="background-color: #0f766e;"></span>
                </span>
                <i data-lucide="chevron-down" class="w-2.5 h-2.5 text-slate-400"></i>
            </button>
            <div data-${prefix}-color-menu class="rich-text-color-popover hidden">
                ${TEXT_COLOR_SWATCHES.map(sw => `
                    <button type="button" data-${prefix}-color="${sw.hex}" title="${sw.name}"
                        class="w-4 h-4 rounded-full border border-white shadow-2xs hover:scale-110 transition shrink-0"
                        style="background-color: ${sw.hex};"></button>
                `).join('')}
                <label title="Custom Font Color" class="w-4 h-4 rounded-full border border-slate-300 bg-slate-50 hover:bg-slate-100 flex items-center justify-center cursor-pointer overflow-hidden shrink-0 ml-0.5">
                    <span class="text-[9px] font-black text-slate-600 leading-none">+</span>
                    <input type="color" data-${prefix}-custom-color value="#0f766e" class="opacity-0 w-0 h-0 absolute" />
                </label>
            </div>
        </div>
    `;
}

function bindCompactColorPicker(containerEl, prefix, editorEl, onAfterColorApplied, onActivate) {
    const triggerBtn = containerEl.querySelector(`[data-${prefix}-color-trigger]`);
    const menuEl = containerEl.querySelector(`[data-${prefix}-color-menu]`);
    const barEl = containerEl.querySelector(`[data-${prefix}-color-bar]`);
    const customInp = containerEl.querySelector(`[data-${prefix}-custom-color]`);

    let savedRange = null;
    const saveSelection = () => {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && editorEl) {
            const range = sel.getRangeAt(0);
            if (editorEl.contains(range.commonAncestorContainer)) {
                savedRange = range.cloneRange();
            }
        }
    };

    const setActiveIndicator = (hex) => {
        if (barEl && hex) barEl.style.backgroundColor = hex;
        if (customInp && hex) customInp.value = hex;
    };

    triggerBtn?.addEventListener('pointerdown', (e) => {
        saveSelection();
        e.preventDefault();
        e.stopPropagation();
        if (typeof onActivate === 'function') onActivate();
        const wasHidden = menuEl?.classList.contains('hidden');
        document.querySelectorAll('.rich-text-color-popover').forEach(m => m.classList.add('hidden'));
        if (wasHidden) {
            menuEl?.classList.remove('hidden');
        }
    });

    containerEl.querySelectorAll(`[data-${prefix}-color]`).forEach(btn => {
        btn.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (typeof onActivate === 'function') onActivate();
            const hex = btn.getAttribute(`data-${prefix}-color`);
            setActiveIndicator(hex);
            applyRichTextColor(editorEl, hex, savedRange);
            menuEl?.classList.add('hidden');
            if (typeof onAfterColorApplied === 'function') onAfterColorApplied();
        });
    });

    customInp?.closest('label')?.addEventListener('pointerdown', saveSelection);
    customInp?.addEventListener('input', (e) => {
        e.stopPropagation();
        if (typeof onActivate === 'function') onActivate();
        const hex = e.target.value;
        setActiveIndicator(hex);
        applyRichTextColor(editorEl, hex, savedRange);
        if (typeof onAfterColorApplied === 'function') onAfterColorApplied();
    });

    customInp?.addEventListener('change', () => {
        menuEl?.classList.add('hidden');
    });
}

function renderAgendaWidget(widget, bodyEl) {
    if (typeof widget.data.fontSize !== 'number') widget.data.fontSize = 16;

    const activeTeacher = getActiveTeacher();
    if (!activeTeacher) return;
    const ownAgendas = ensureTeacherAgendas(activeTeacher);

    if (!widget.data.selectedAgendaId || !ownAgendas.some(a => a.id === widget.data.selectedAgendaId)) {
        widget.data.selectedAgendaId = ownAgendas[0].id;
    }

    const ownAgendaObj = ownAgendas.find(a => a.id === widget.data.selectedAgendaId) || ownAgendas[0];
    const ownIndex = Math.max(0, ownAgendas.findIndex(a => a.id === ownAgendaObj.id));

    const teammates = state.teachers.filter(t => t.id !== activeTeacher.id);
    let previewTeacher = widget.data.previewTeacherId
        ? teammates.find(t => t.id === widget.data.previewTeacherId) || null
        : null;
    let previewAgendas = previewTeacher ? ensureTeacherAgendas(previewTeacher) : [];
    let previewAgendaObj = null;

    if (previewTeacher && previewAgendas.length > 0) {
        previewAgendaObj = previewAgendas.find(a => a.id === widget.data.previewAgendaId) || previewAgendas[0];
        widget.data.previewAgendaId = previewAgendaObj.id;
    } else {
        widget.data.previewTeacherId = '';
        widget.data.previewAgendaId = '';
        previewTeacher = null;
    }

    const isReadOnlyPreview = Boolean(previewTeacher && previewAgendaObj);
    const displayedAgenda = isReadOnlyPreview ? previewAgendaObj : ownAgendaObj;
    const timeLabel = formatAgendaTimestamp(displayedAgenda?.updatedAt);
    const cardEl = bodyEl.closest('.widget-card');
    const isNearTop = (widget.y || 0) < 152;

    bodyEl.innerHTML = `
        <div class="w-full h-full p-4 flex flex-col">
            <div data-agenda-editor contenteditable="${isReadOnlyPreview ? 'false' : 'true'}"
                class="selectable-text rich-text-content flex-1 w-full overflow-y-auto outline-none max-w-none leading-snug ${isReadOnlyPreview ? 'text-slate-700 bg-slate-50/70 rounded-xl p-2.5 border border-slate-200/70 cursor-default' : 'text-slate-800'}"
                style="font-size: ${widget.data.fontSize}px;">${sanitizeRichHtml(displayedAgenda?.content || '')}</div>
        </div>
    `;

    const editor = bodyEl.querySelector('[data-agenda-editor]');

    if (cardEl) {
        cardEl.querySelectorAll('.textbox-external-toolbar').forEach(tb => tb.remove());
        cardEl.classList.toggle('is-agenda-previewing', isReadOnlyPreview);

        const toolbarEl = document.createElement('div');
        toolbarEl.className = `textbox-external-toolbar agenda-external-toolbar ${isNearTop ? 'is-below' : ''}`;

        const slotRowHtml = `
            <div class="flex items-center justify-between gap-1">
                <div class="flex items-center gap-1 min-w-0">
                    <select data-own-agenda-select title="Your Saved Agendas (${ownAgendas.length}/${MAX_AGENDAS_PER_USER})"
                        class="max-w-[155px] sm:max-w-[185px] truncate px-1.5 py-0.5 rounded-lg ${isReadOnlyPreview ? 'bg-slate-100 text-slate-600 border-slate-200' : 'bg-teal-50/95 hover:bg-teal-100/80 text-teal-900 border-teal-200/80'} border text-[10px] font-extrabold outline-none cursor-pointer transition">
                        ${ownAgendas.map((ag, idx) => `
                            <option value="${escapeHtml(ag.id)}" ${ag.id === ownAgendaObj.id ? 'selected' : ''}>${idx + 1}/${MAX_AGENDAS_PER_USER}: ${escapeHtml(ag.title)}</option>
                        `).join('')}
                    </select>

                    ${!isReadOnlyPreview ? `
                        <button type="button" data-own-agenda-rename title="Rename This Agenda" class="p-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 shrink-0 transition">
                            <i data-lucide="pencil" class="w-2.5 h-2.5"></i>
                        </button>
                        <button type="button" data-own-agenda-new ${ownAgendas.length >= MAX_AGENDAS_PER_USER ? 'disabled' : ''} title="${ownAgendas.length >= MAX_AGENDAS_PER_USER ? 'Maximum 5 agendas reached' : 'New Agenda Slot'}"
                            class="px-1.5 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-[10px] font-extrabold text-slate-700 shrink-0 transition">
                            + New
                        </button>
                        ${ownAgendas.length > 1 ? `
                            <button type="button" data-own-agenda-delete title="Delete This Agenda" class="p-0.5 rounded-md bg-slate-100 hover:bg-rose-50 text-slate-400 hover:text-rose-600 shrink-0 transition">
                                <i data-lucide="trash-2" class="w-2.5 h-2.5"></i>
                            </button>
                        ` : ''}
                    ` : ''}
                </div>

                <div class="flex items-center gap-1 shrink-0">
                    <select data-browse-teammate-select title="Preview a Teammate's Agendas (Read-Only)"
                        class="max-w-[125px] truncate px-1.5 py-0.5 rounded-lg ${isReadOnlyPreview ? 'bg-amber-100 text-amber-900 border-amber-300' : 'bg-sky-50 hover:bg-sky-100 text-sky-800 border-sky-200/80'} border text-[10px] font-extrabold outline-none cursor-pointer transition">
                        <option value="">${teammates.length ? 'Teammates...' : 'No Teammates'}</option>
                        ${teammates.map(tm => {
                            const countTag = state.loadedTeacherIds.has(tm.id) && Array.isArray(tm.agendas) && tm.agendas.length
                                ? ` (${tm.agendas.length})`
                                : '';
                            return `<option value="${escapeHtml(tm.id)}" ${previewTeacher?.id === tm.id ? 'selected' : ''}>${escapeHtml(tm.name)}${countTag}</option>`;
                        }).join('')}
                    </select>
                </div>
            </div>
        `;

        const bottomRowHtml = isReadOnlyPreview ? `
            <div class="flex flex-wrap items-center justify-between gap-1 pt-1 border-t border-slate-100 text-[10px]">
                <div class="flex items-center gap-1 min-w-0">
                    <i data-lucide="lock" class="w-3 h-3 text-amber-600 shrink-0"></i>
                    <span class="font-extrabold text-amber-900 truncate">${escapeHtml(previewTeacher.name)} (Read-Only)</span>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                    <select data-preview-agenda-slot-select class="max-w-[115px] truncate px-1.5 py-0.5 rounded-md bg-white border border-amber-200 text-[10px] font-bold text-slate-800 outline-none">
                        ${previewAgendas.map((pa, idx) => `
                            <option value="${escapeHtml(pa.id)}" ${pa.id === previewAgendaObj.id ? 'selected' : ''}>${idx + 1}. ${escapeHtml(pa.title)}</option>
                        `).join('')}
                    </select>
                    <button type="button" data-copy-teammate-agenda class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-teal-600 hover:bg-teal-700 text-white text-[10px] font-extrabold shadow-2xs transition">
                        <i data-lucide="copy-plus" class="w-2.5 h-2.5"></i>
                        <span>Copy</span>
                    </button>
                    <button type="button" data-exit-preview-agenda class="px-1.5 py-0.5 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-700 transition">
                        Back
                    </button>
                </div>
            </div>
        ` : `
            <div class="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-100">
                <div class="flex items-center gap-1 text-[10px] font-semibold text-slate-500 truncate min-w-0">
                    <i data-lucide="user-check" class="w-2.5 h-2.5 text-teal-600 shrink-0"></i>
                    <span data-agenda-owner-meta class="truncate"><strong>${escapeHtml(activeTeacher.name)}</strong> · ${ownIndex + 1}/${MAX_AGENDAS_PER_USER}${timeLabel ? ` · ${timeLabel}` : ''}</span>
                </div>
                <div class="flex items-center gap-0.5 shrink-0">
                    <select data-agenda-text-type title="Text Type (Topic Heading, Subheading, or Body)" class="px-1 h-5 rounded-md bg-slate-100 hover:bg-slate-200/80 text-[10px] font-extrabold text-slate-700 outline-none cursor-pointer transition">
                        <option value="H2">Heading</option>
                        <option value="H3">Subhead</option>
                        <option value="P" selected>Body</option>
                    </select>
                    ${buildCompactColorPickerHtml('agenda')}
                    <button type="button" data-agenda-cmd="bold" title="Bold" class="w-5 h-5 rounded-md hover:bg-slate-100 text-[10px] font-black text-slate-700 flex items-center justify-center">B</button>
                    <button type="button" data-agenda-cmd="italic" title="Italic" class="w-5 h-5 rounded-md hover:bg-slate-100 text-[10px] italic font-serif font-bold text-slate-700 flex items-center justify-center">I</button>
                    <button type="button" data-agenda-cmd="insertUnorderedList" title="Bullet List" class="w-5 h-5 rounded-md hover:bg-slate-100 text-slate-700 flex items-center justify-center">
                        <i data-lucide="list" class="w-3 h-3"></i>
                    </button>
                    <button type="button" data-font-dec title="Smaller Text (Highlighted text or entire box)" class="px-1 h-5 rounded-md hover:bg-slate-100 text-[9px] font-extrabold text-slate-700">A-</button>
                    <button type="button" data-font-inc title="Larger Text (Highlighted text or entire box)" class="px-1 h-5 rounded-md hover:bg-slate-100 text-[9px] font-extrabold text-slate-700">A+</button>
                </div>
            </div>
        `;

        toolbarEl.innerHTML = `${slotRowHtml}${bottomRowHtml}`;
        cardEl.appendChild(toolbarEl);

        const activateThisAgenda = () => {
            document.querySelectorAll('.widget-card.is-tb-active').forEach(c => {
                if (c !== cardEl) c.classList.remove('is-tb-active');
            });
            toolbarEl.classList.toggle('is-below', (widget.y || 0) < 152);
            cardEl.classList.add('is-tb-active');
        };

        const saveAgendaHtml = () => {
            if (isReadOnlyPreview) return;
            const html = editor?.innerHTML || '';
            ownAgendaObj.content = html;
            ownAgendaObj.updatedAt = new Date().toISOString();
            const metaEl = toolbarEl.querySelector('[data-agenda-owner-meta]');
            const updatedTime = formatAgendaTimestamp(ownAgendaObj.updatedAt);
            if (metaEl) {
                metaEl.innerHTML = `<strong>${escapeHtml(activeTeacher.name)}</strong> · ${ownIndex + 1}/${MAX_AGENDAS_PER_USER}${updatedTime ? ` · ${updatedTime}` : ''}`;
            }
            clearTimeout(agendaRefreshTimer);
            agendaRefreshTimer = setTimeout(() => {
                refreshTeacherAgendaWidgets(activeTeacher.id, widget.id);
            }, 250);
            scheduleWorkspaceSave();
        };

        if (!cardEl.dataset.agendaActivationBound) {
            cardEl.dataset.agendaActivationBound = '1';
            cardEl.addEventListener('pointerdown', (e) => {
                if (e.target.closest('[data-widget-close-btn]')) return;
                activateThisAgenda();
            });
        }

        editor?.addEventListener('focus', activateThisAgenda);
        toolbarEl.addEventListener('pointerdown', (e) => e.stopPropagation());

        toolbarEl.querySelector('[data-own-agenda-select]')?.addEventListener('change', (e) => {
            e.stopPropagation();
            widget.data.selectedAgendaId = e.target.value;
            widget.data.previewTeacherId = '';
            widget.data.previewAgendaId = '';
            renderAgendaWidget(widget, bodyEl);
            activateThisAgenda();
            refreshIcons();
            scheduleWorkspaceSave();
        });

        toolbarEl.querySelector('[data-browse-teammate-select]')?.addEventListener('change', async (e) => {
            e.stopPropagation();
            const chosenTeacherId = e.target.value;
            if (!chosenTeacherId) {
                widget.data.previewTeacherId = '';
                widget.data.previewAgendaId = '';
            } else {
                const tm = await ensureTeacherBoardLoaded(chosenTeacherId) || teammates.find(t => t.id === chosenTeacherId);
                const tmAgendas = tm ? ensureTeacherAgendas(tm) : [];
                widget.data.previewTeacherId = chosenTeacherId;
                widget.data.previewAgendaId = tmAgendas[0]?.id || '';
            }
            renderAgendaWidget(widget, bodyEl);
            activateThisAgenda();
            refreshIcons();
        });

        toolbarEl.querySelector('[data-preview-agenda-slot-select]')?.addEventListener('change', (e) => {
            e.stopPropagation();
            widget.data.previewAgendaId = e.target.value;
            renderAgendaWidget(widget, bodyEl);
            activateThisAgenda();
            refreshIcons();
        });

        toolbarEl.querySelector('[data-exit-preview-agenda]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            widget.data.previewTeacherId = '';
            widget.data.previewAgendaId = '';
            renderAgendaWidget(widget, bodyEl);
            activateThisAgenda();
            refreshIcons();
        });

        toolbarEl.querySelector('[data-copy-teammate-agenda]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!previewTeacher || !previewAgendaObj) return;

            const copiedTitle = `${previewAgendaObj.title} (${previewTeacher.name})`;
            const nowIso = new Date().toISOString();

            if (ownAgendas.length < MAX_AGENDAS_PER_USER) {
                const clonedAgenda = {
                    id: uid('ag'),
                    title: copiedTitle,
                    updatedAt: nowIso,
                    content: sanitizeRichHtml(previewAgendaObj.content)
                };
                ownAgendas.push(clonedAgenda);
                widget.data.selectedAgendaId = clonedAgenda.id;
                widget.data.previewTeacherId = '';
                widget.data.previewAgendaId = '';
                renderAgendaWidget(widget, bodyEl);
                activateThisAgenda();
                refreshIcons();
                scheduleWorkspaceSave();
                showToast(`Copied "${previewAgendaObj.title}" into Agenda Slot ${ownAgendas.length}/${MAX_AGENDAS_PER_USER}!`);
            } else {
                openModal({
                    title: `All ${MAX_AGENDAS_PER_USER} Agenda Slots Full`,
                    confirmText: 'Replace Selected Slot',
                    bodyHtml: `
                        <div class="space-y-3 text-xs">
                            <p class="text-slate-600">You already have <strong>${MAX_AGENDAS_PER_USER} of ${MAX_AGENDAS_PER_USER}</strong> saved agendas. Choose which of your agenda slots to replace with <strong>${escapeHtml(previewTeacher.name)}'s</strong> agenda:</p>
                            <select id="replaceOwnAgendaSlotSelect" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold text-slate-800">
                                ${ownAgendas.map((ag, idx) => `
                                    <option value="${escapeHtml(ag.id)}" ${ag.id === ownAgendaObj.id ? 'selected' : ''}>Slot ${idx + 1}: ${escapeHtml(ag.title)}</option>
                                `).join('')}
                            </select>
                        </div>
                    `,
                    onConfirm: () => {
                        const targetSlotId = document.getElementById('replaceOwnAgendaSlotSelect')?.value || ownAgendaObj.id;
                        const targetSlot = ownAgendas.find(a => a.id === targetSlotId) || ownAgendas[0];
                        if (targetSlot) {
                            targetSlot.title = copiedTitle;
                            targetSlot.content = sanitizeRichHtml(previewAgendaObj.content);
                            targetSlot.updatedAt = new Date().toISOString();
                            widget.data.selectedAgendaId = targetSlot.id;
                        }
                        widget.data.previewTeacherId = '';
                        widget.data.previewAgendaId = '';
                        renderAgendaWidget(widget, bodyEl);
                        activateThisAgenda();
                        refreshTeacherAgendaWidgets(activeTeacher.id, widget.id);
                        refreshIcons();
                        scheduleWorkspaceSave();
                        showToast(`Copied "${previewAgendaObj.title}" to your agendas!`);
                    }
                });
            }
        });

        if (!isReadOnlyPreview) {
            toolbarEl.querySelector('[data-own-agenda-new]')?.addEventListener('click', (e) => {
                e.stopPropagation();
                if (ownAgendas.length >= MAX_AGENDAS_PER_USER) {
                    showToast(`Maximum of ${MAX_AGENDAS_PER_USER} agendas per teacher reached.`);
                    return;
                }
                openModal({
                    title: `New Agenda (${ownAgendas.length + 1} of ${MAX_AGENDAS_PER_USER})`,
                    confirmText: 'Create Agenda',
                    bodyHtml: `
                        <div class="space-y-3 text-xs">
                            <div>
                                <label class="block font-bold text-slate-700 mb-1">Agenda Title</label>
                                <input id="newOwnAgendaTitleInput" type="text" value="Agenda ${ownAgendas.length + 1}" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none" />
                            </div>
                        </div>
                    `,
                    onConfirm: () => {
                        const title = document.getElementById('newOwnAgendaTitleInput')?.value.trim() || `Agenda ${ownAgendas.length + 1}`;
                        const created = {
                            id: uid('ag'),
                            title,
                            updatedAt: new Date().toISOString(),
                            content: `<h2>${escapeHtml(title)}</h2><p><strong>Objective:</strong> </p><ul><li>Warm-up: </li><li>Activity: </li><li>Exit Ticket: </li></ul>`
                        };
                        ownAgendas.push(created);
                        widget.data.selectedAgendaId = created.id;
                        renderAgendaWidget(widget, bodyEl);
                        activateThisAgenda();
                        refreshIcons();
                        scheduleWorkspaceSave();
                        showToast(`Created "${title}".`);
                    }
                });
                setTimeout(() => {
                    const inp = document.getElementById('newOwnAgendaTitleInput');
                    inp?.focus();
                    inp?.select();
                }, 20);
            });

            toolbarEl.querySelector('[data-own-agenda-rename]')?.addEventListener('click', (e) => {
                e.stopPropagation();
                openModal({
                    title: 'Rename Agenda',
                    confirmText: 'Rename',
                    bodyHtml: `
                        <div class="space-y-3 text-xs">
                            <div>
                                <label class="block font-bold text-slate-700 mb-1">Agenda Title</label>
                                <input id="renameOwnAgendaTitleInput" type="text" value="${escapeHtml(ownAgendaObj.title)}" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none" />
                            </div>
                        </div>
                    `,
                    onConfirm: () => {
                        const nextTitle = document.getElementById('renameOwnAgendaTitleInput')?.value.trim();
                        if (!nextTitle) return;
                        ownAgendaObj.title = nextTitle;
                        ownAgendaObj.updatedAt = new Date().toISOString();
                        renderAgendaWidget(widget, bodyEl);
                        activateThisAgenda();
                        refreshTeacherAgendaWidgets(activeTeacher.id, widget.id);
                        refreshIcons();
                        scheduleWorkspaceSave();
                        showToast(`Renamed agenda to "${nextTitle}".`);
                    }
                });
                setTimeout(() => {
                    const inp = document.getElementById('renameOwnAgendaTitleInput');
                    inp?.focus();
                    inp?.select();
                }, 20);
            });

            toolbarEl.querySelector('[data-own-agenda-delete]')?.addEventListener('click', (e) => {
                e.stopPropagation();
                if (ownAgendas.length <= 1) return;
                const idx = ownAgendas.findIndex(a => a.id === ownAgendaObj.id);
                if (idx !== -1) {
                    const deletedTitle = ownAgendaObj.title;
                    ownAgendas.splice(idx, 1);
                    widget.data.selectedAgendaId = ownAgendas[0].id;
                    renderAgendaWidget(widget, bodyEl);
                    activateThisAgenda();
                    refreshTeacherAgendaWidgets(activeTeacher.id, widget.id);
                    refreshIcons();
                    scheduleWorkspaceSave();
                    showToast(`Deleted "${deletedTitle}".`);
                }
            });

            toolbarEl.querySelector('[data-agenda-text-type]')?.addEventListener('change', (e) => {
                e.stopPropagation();
                activateThisAgenda();
                applyRichTextBlockType(editor, e.target.value);
                saveAgendaHtml();
            });

            bindCompactColorPicker(toolbarEl, 'agenda', editor, saveAgendaHtml, activateThisAgenda);

            toolbarEl.querySelectorAll('[data-agenda-cmd]').forEach(btn => {
                btn.addEventListener('mousedown', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    activateThisAgenda();
                    editor?.focus();
                    document.execCommand(btn.getAttribute('data-agenda-cmd'), false, null);
                    saveAgendaHtml();
                });
            });

            toolbarEl.querySelector('[data-font-dec]')?.addEventListener('mousedown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                activateThisAgenda();
                if (hasActiveSelectionInEditor(editor)) {
                    adjustHighlightedTextSize(editor, -2, widget.data.fontSize || 16);
                    saveAgendaHtml();
                } else {
                    widget.data.fontSize = Math.max(12, widget.data.fontSize - 2);
                    if (editor) editor.style.fontSize = `${widget.data.fontSize}px`;
                    scheduleWorkspaceSave();
                }
            });

            toolbarEl.querySelector('[data-font-inc]')?.addEventListener('mousedown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                activateThisAgenda();
                if (hasActiveSelectionInEditor(editor)) {
                    adjustHighlightedTextSize(editor, 2, widget.data.fontSize || 16);
                    saveAgendaHtml();
                } else {
                    widget.data.fontSize = Math.min(48, widget.data.fontSize + 2);
                    if (editor) editor.style.fontSize = `${widget.data.fontSize}px`;
                    scheduleWorkspaceSave();
                }
            });
        }
    }

    if (!isReadOnlyPreview) {
        let agendaRefreshTimer = null;
        const persistOwnAgendaEdit = () => {
            if (isReadOnlyPreview) return;
            ownAgendaObj.content = sanitizeRichHtml(editor?.innerHTML || '');
            ownAgendaObj.updatedAt = new Date().toISOString();
            const metaEl = cardEl?.querySelector('[data-agenda-owner-meta]');
            const updatedTime = formatAgendaTimestamp(ownAgendaObj.updatedAt);
            if (metaEl) {
                metaEl.innerHTML = `<strong>${escapeHtml(activeTeacher.name)}</strong> · ${ownIndex + 1}/${MAX_AGENDAS_PER_USER}${updatedTime ? ` · ${updatedTime}` : ''}`;
            }
            refreshTeacherAgendaWidgets(activeTeacher.id, widget.id);
            scheduleWorkspaceSave();
        };

        editor?.addEventListener('input', persistOwnAgendaEdit);
    }
}

/* 6B. TEXT BOX WIDGET */
function renderTextBoxWidget(widget, bodyEl) {
    if (typeof widget.data.fontSize !== 'number') widget.data.fontSize = 18;
    const align = widget.data.align || 'left';
    const cardEl = bodyEl.closest('.widget-card');
    const isNearTop = (widget.y || 0) < 108;

    bodyEl.innerHTML = `
        <div class="w-full h-full p-4 flex flex-col">
            <div data-tb-editor contenteditable="true"
                class="selectable-text rich-text-content flex-1 w-full overflow-y-auto outline-none leading-snug text-slate-800"
                style="font-size: ${widget.data.fontSize}px; text-align: ${align};">${sanitizeRichHtml(widget.data.content || '')}</div>
        </div>
    `;

    if (cardEl) {
        cardEl.querySelectorAll('.textbox-external-toolbar').forEach(tb => tb.remove());
        const toolbarEl = document.createElement('div');
        toolbarEl.className = `textbox-external-toolbar ${isNearTop ? 'is-below' : ''}`;
        toolbarEl.innerHTML = `
            <select data-tb-text-type title="Text Type (Topic Heading, Subheading, or Body)" class="px-1 h-5 rounded-md bg-slate-100 hover:bg-slate-200/80 text-[10px] font-extrabold text-slate-700 outline-none cursor-pointer transition">
                <option value="H2">Heading</option>
                <option value="H3">Subhead</option>
                <option value="P" selected>Body</option>
            </select>
            ${buildCompactColorPickerHtml('tb')}
            <div class="w-px h-3.5 bg-slate-200 mx-0.5"></div>
            <button type="button" data-tb-cmd="bold" title="Bold" class="w-5 h-5 rounded-md hover:bg-slate-100 text-[10px] font-black text-slate-700 flex items-center justify-center">B</button>
            <button type="button" data-tb-cmd="italic" title="Italic" class="w-5 h-5 rounded-md hover:bg-slate-100 text-[10px] italic font-serif font-bold text-slate-700 flex items-center justify-center">I</button>
            <button type="button" data-tb-cmd="underline" title="Underline" class="w-5 h-5 rounded-md hover:bg-slate-100 text-[10px] underline font-bold text-slate-700 flex items-center justify-center">U</button>
            <button type="button" data-tb-cmd="insertUnorderedList" title="Bullet List" class="w-5 h-5 rounded-md hover:bg-slate-100 text-slate-700 flex items-center justify-center">
                <i data-lucide="list" class="w-3 h-3"></i>
            </button>
            <div class="w-px h-3.5 bg-slate-200 mx-0.5"></div>
            <button type="button" data-tb-align-btn="left" title="Align Left" class="w-5 h-5 rounded-md ${align === 'left' ? 'bg-teal-100 text-teal-800' : 'hover:bg-slate-100 text-slate-600'} flex items-center justify-center">
                <i data-lucide="align-left" class="w-3 h-3"></i>
            </button>
            <button type="button" data-tb-align-btn="center" title="Align Center" class="w-5 h-5 rounded-md ${align === 'center' ? 'bg-teal-100 text-teal-800' : 'hover:bg-slate-100 text-slate-600'} flex items-center justify-center">
                <i data-lucide="align-center" class="w-3 h-3"></i>
            </button>
            <button type="button" data-tb-align-btn="right" title="Align Right" class="w-5 h-5 rounded-md ${align === 'right' ? 'bg-teal-100 text-teal-800' : 'hover:bg-slate-100 text-slate-600'} flex items-center justify-center">
                <i data-lucide="align-right" class="w-3 h-3"></i>
            </button>
            <div class="w-px h-3.5 bg-slate-200 mx-0.5"></div>
            <button type="button" data-tb-font="-2" title="Smaller Text (Highlighted text or entire box)" class="px-1 h-5 rounded-md hover:bg-slate-100 text-[9px] font-extrabold text-slate-700">A-</button>
            <button type="button" data-tb-font="2" title="Larger Text (Highlighted text or entire box)" class="px-1 h-5 rounded-md hover:bg-slate-100 text-[9px] font-extrabold text-slate-700">A+</button>
        `;
        cardEl.appendChild(toolbarEl);

        const activateThisTextBox = () => {
            document.querySelectorAll('.widget-card.is-tb-active').forEach(c => {
                if (c !== cardEl) c.classList.remove('is-tb-active');
            });
            toolbarEl.classList.toggle('is-below', (widget.y || 0) < 108);
            cardEl.classList.add('is-tb-active');
        };

        if (!cardEl.dataset.tbActivationBound) {
            cardEl.dataset.tbActivationBound = '1';
            cardEl.addEventListener('pointerdown', (e) => {
                if (e.target.closest('[data-widget-close-btn]')) return;
                activateThisTextBox();
            });
        }

        const editor = bodyEl.querySelector('[data-tb-editor]');
        editor?.addEventListener('focus', activateThisTextBox);
        editor?.addEventListener('input', () => {
            widget.data.content = sanitizeRichHtml(editor.innerHTML);
            scheduleWorkspaceSave();
        });

        toolbarEl.addEventListener('pointerdown', (e) => e.stopPropagation());

        toolbarEl.querySelector('[data-tb-text-type]')?.addEventListener('change', (e) => {
            e.stopPropagation();
            activateThisTextBox();
            applyRichTextBlockType(editor, e.target.value);
            widget.data.content = sanitizeRichHtml(editor?.innerHTML || '');
            scheduleWorkspaceSave();
        });

        bindCompactColorPicker(toolbarEl, 'tb', editor, () => {
            widget.data.content = sanitizeRichHtml(editor?.innerHTML || '');
            scheduleWorkspaceSave();
        }, activateThisTextBox);

        toolbarEl.querySelectorAll('[data-tb-cmd]').forEach(btn => {
            btn.addEventListener('mousedown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                activateThisTextBox();
                editor?.focus();
                document.execCommand(btn.getAttribute('data-tb-cmd'), false, null);
                widget.data.content = sanitizeRichHtml(editor?.innerHTML || '');
                scheduleWorkspaceSave();
            });
        });

        toolbarEl.querySelectorAll('[data-tb-align-btn]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                widget.data.align = btn.getAttribute('data-tb-align-btn');
                renderTextBoxWidget(widget, bodyEl);
                activateThisTextBox();
                refreshIcons();
                scheduleWorkspaceSave();
            });
        });

        toolbarEl.querySelectorAll('[data-tb-font]').forEach(btn => {
            btn.addEventListener('mousedown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                activateThisTextBox();
                const delta = Number(btn.getAttribute('data-tb-font')) || 0;
                if (hasActiveSelectionInEditor(editor)) {
                    adjustHighlightedTextSize(editor, delta, widget.data.fontSize || 18);
                    widget.data.content = sanitizeRichHtml(editor?.innerHTML || '');
                    scheduleWorkspaceSave();
                } else {
                    widget.data.fontSize = Math.max(12, Math.min(64, (widget.data.fontSize || 18) + delta));
                    if (editor) editor.style.fontSize = `${widget.data.fontSize}px`;
                    scheduleWorkspaceSave();
                }
            });
        });
    }
}

/* 7. WORK MODE & SOUND LEVEL WIDGET */
function renderWorkModeWidget(widget, bodyEl) {
    const soundLevels = [
        { id: 'red', bg: 'bg-rose-500', activeBg: 'bg-rose-500/25 text-white ring-1 ring-rose-400', label: 'Silent', icon: 'volume-x' },
        { id: 'yellow', bg: 'bg-amber-400', activeBg: 'bg-amber-400/25 text-white ring-1 ring-amber-300', label: 'Whisper', icon: 'volume-1' },
        { id: 'green', bg: 'bg-emerald-500', activeBg: 'bg-emerald-500/25 text-white ring-1 ring-emerald-400', label: 'Table Talk', icon: 'volume-2' }
    ];
    const modes = [
        { id: 'individual', label: 'Individual Work', icon: 'user' },
        { id: 'pairs', label: 'Work in Pairs', icon: 'users' },
        { id: 'group', label: 'Group Work', icon: 'messages-square' },
        { id: 'lab', label: 'Lab', icon: 'flask-conical' }
    ];

    const legacyModeMap = {
        silence: 'individual',
        whisper: 'pairs',
        partners: 'pairs',
        group: 'group'
    };

    const activeLight = soundLevels.some(s => s.id === widget.data.light) ? widget.data.light : 'green';
    const rawMode = widget.data.mode || 'pairs';
    const activeMode = modes.some(m => m.id === rawMode) ? rawMode : (legacyModeMap[rawMode] || 'pairs');

    bodyEl.innerHTML = `
        <div class="w-full h-full p-4 flex flex-col justify-between gap-2.5">
            <div class="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-900/90 shadow-inner">
                ${soundLevels.map(s => {
                    const isActive = activeLight === s.id;
                    return `
                        <button type="button" data-light-id="${s.id}" title="Sound Level: ${s.label}"
                            class="flex items-center justify-center gap-1.5 py-1.5 px-1.5 rounded-xl text-[10px] font-extrabold transition-all ${isActive ? s.activeBg : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}">
                            <span class="w-2.5 h-2.5 rounded-full shrink-0 ${s.bg} ${isActive ? 'opacity-100 scale-110' : 'opacity-40'}"></span>
                            <span class="truncate">${s.label}</span>
                        </button>
                    `;
                }).join('')}
            </div>
            <div class="grid grid-cols-2 gap-1.5 flex-1">
                ${modes.map(m => {
                    const isSel = activeMode === m.id;
                    return `
                        <button type="button" data-mode-id="${m.id}"
                            class="flex flex-col items-center justify-center gap-1 p-2 rounded-xl border text-center transition ${isSel ? 'bg-teal-600 text-white border-teal-600 shadow-xs' : 'bg-white/70 hover:bg-white text-slate-700 border-slate-200/80'}">
                            <i data-lucide="${m.icon}" class="w-4 h-4"></i>
                            <span class="text-[11px] font-extrabold leading-tight">${m.label}</span>
                        </button>
                    `;
                }).join('')}
            </div>
        </div>
    `;

    bodyEl.querySelectorAll('[data-light-id]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            widget.data.light = btn.getAttribute('data-light-id');
            renderWorkModeWidget(widget, bodyEl);
            refreshIcons();
            scheduleWorkspaceSave();
        });
    });

    bodyEl.querySelectorAll('[data-mode-id]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            widget.data.mode = btn.getAttribute('data-mode-id');
            renderWorkModeWidget(widget, bodyEl);
            refreshIcons();
            scheduleWorkspaceSave();
        });
    });
}

/* 8. STUDENT PICKER & LAB GROUP GENERATOR WIDGET */
function renderPickerWidget(widget, bodyEl) {
    const teacher = getActiveTeacher();
    const rosters = teacher?.rosters || { 'Period 1': ['Maya', 'Liam', 'Sofia', 'Noah', 'Elena', 'Marcus'] };
    const periodKeys = Object.keys(rosters).filter(k => !String(k).startsWith('__'));
    const selectedPeriod = (widget.data.period && rosters[widget.data.period] && !String(widget.data.period).startsWith('__'))
        ? widget.data.period
        : (periodKeys[0] || 'Period 1');
    const students = rosters[selectedPeriod] || [];
    const periodRules = typeof getRosterRulesForPeriod === 'function'
        ? getRosterRulesForPeriod(teacher, selectedPeriod)
        : {};
    const rulesCount = typeof countPeriodRosterRules === 'function'
        ? countPeriodRosterRules(periodRules)
        : { includePairs: 0, excludePairs: 0, total: 0 };
    const tab = widget.data.tab || 'pick';
    const groupSize = Math.max(2, Math.min(8, Number(widget.data.groupSize) || 3));
    const fontScale = Math.max(0.75, Math.min(3.2, Number(widget.data.fontScale) || 1));

    let contentHtml = '';
    if (tab === 'pick') {
        const pickedName = widget.data.pickedName || 'Ready to Pick';
        const pickedFontPx = Math.round(24 * fontScale);
        contentHtml = `
            <div class="flex-1 flex flex-col items-center justify-center text-center my-1 px-2 min-h-0">
                <div class="text-[10px] font-bold uppercase tracking-wider text-violet-600 mb-1">${students.length} Students</div>
                <div data-picked-display class="font-black text-slate-900 leading-tight break-words max-w-full" style="font-size: ${pickedFontPx}px;">${escapeHtml(pickedName)}</div>
            </div>
            <button type="button" data-pick-random class="w-full py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-xs transition shrink-0">
                <i data-lucide="sparkles" class="w-3.5 h-3.5"></i>
                <span>Pick Random Student</span>
            </button>
        `;
    } else {
        const groups = Array.isArray(widget.data.groups) ? widget.data.groups : [];
        const groupWarnings = Array.isArray(widget.data.groupWarnings) ? widget.data.groupWarnings : [];
        const groupFontPx = Math.round(13 * fontScale);
        const groupLabelFontPx = Math.round(15 * fontScale);
        const groupPadY = Math.max(6, Math.round(8 * fontScale));
        const groupPadX = Math.max(8, Math.round(10 * fontScale));
        contentHtml = `
            <div class="flex flex-wrap items-center justify-between gap-1.5 my-0.5 shrink-0">
                <span class="text-[11px] font-bold text-slate-600">Size: <strong>${groupSize}</strong></span>
                <div class="flex items-center gap-1">
                    <button type="button" data-picker-open-rules title="Edit student pairing &amp; exclusion rules" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-bold transition ${rulesCount.total > 0 ? 'bg-teal-50 hover:bg-teal-100 text-teal-800 border-teal-200' : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border-slate-200'}">
                        <i data-lucide="sliders-horizontal" class="w-3 h-3"></i>
                        <span>${rulesCount.total > 0 ? `${rulesCount.total} rule${rulesCount.total === 1 ? '' : 's'}` : 'Rules'}</span>
                    </button>
                    <button type="button" data-grp-size="-1" class="w-6 h-6 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-extrabold">-</button>
                    <button type="button" data-grp-size="1" class="w-6 h-6 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-extrabold">+</button>
                    <button type="button" data-make-groups class="px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-bold">Make</button>
                </div>
            </div>
            <div class="flex-1 overflow-y-auto space-y-1.5 pr-0.5 min-h-0">
                ${groupWarnings.length ? `
                    <div data-picker-group-warnings class="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-800 leading-snug">
                        ${groupWarnings.map(w => `<div>&#9888; ${escapeHtml(w)}</div>`).join('')}
                    </div>
                ` : ''}
                ${groups.length ? groups.map((g, idx) => `
                    <div class="rounded-xl bg-violet-50/80 border border-violet-100 leading-snug" style="font-size: ${groupFontPx}px; padding: ${groupPadY}px ${groupPadX}px;">
                        <span class="font-extrabold text-violet-800" style="font-size: ${groupLabelFontPx}px;">Lab ${idx + 1}:</span>
                        <span class="text-slate-700 font-medium" style="font-size: ${groupFontPx}px;">${escapeHtml(g.join(', '))}</span>
                    </div>
                `).join('') : `<div class="text-center text-slate-400 py-4" style="font-size: ${Math.max(12, groupFontPx)}px;">Click Make to form balanced lab groups</div>`}
            </div>
        `;
    }

    bodyEl.innerHTML = `
        <div class="w-full h-full p-4 flex flex-col justify-between gap-2">
            <div class="flex items-center justify-between gap-1 shrink-0">
                <select data-picker-period class="flex-1 min-w-0 px-2 py-1 rounded-xl bg-slate-100 text-[11px] font-bold text-slate-800 outline-none">
                    ${periodKeys.map(k => `<option value="${escapeHtml(k)}" ${k === selectedPeriod ? 'selected' : ''}>${escapeHtml(k)}</option>`).join('')}
                </select>
                <div class="flex items-center gap-0.5 rounded-xl bg-slate-100 p-0.5 shrink-0" title="Adjust Text Size (${Math.round(fontScale * 100)}%)">
                    <button type="button" data-picker-font="-0.2" class="px-1.5 py-1 rounded-lg hover:bg-white text-[10px] font-extrabold text-slate-700 transition">A-</button>
                    <button type="button" data-picker-font="0.2" class="px-1.5 py-1 rounded-lg hover:bg-white text-[10px] font-extrabold text-slate-700 transition">A+</button>
                </div>
                <div class="flex rounded-xl bg-slate-100 p-0.5 text-[10px] font-extrabold shrink-0">
                    <button type="button" data-picker-tab="pick" class="px-2 py-1 rounded-lg ${tab === 'pick' ? 'bg-white text-violet-700 shadow-2xs' : 'text-slate-600'}">Pick</button>
                    <button type="button" data-picker-tab="groups" class="px-2 py-1 rounded-lg ${tab === 'groups' ? 'bg-white text-violet-700 shadow-2xs' : 'text-slate-600'}">Groups</button>
                </div>
            </div>
            ${contentHtml}
        </div>
    `;

    bodyEl.querySelector('[data-picker-period]')?.addEventListener('change', (e) => {
        widget.data.period = e.target.value;
        widget.data.groups = [];
        widget.data.groupWarnings = [];
        renderPickerWidget(widget, bodyEl);
        refreshIcons();
        scheduleWorkspaceSave();
    });

    bodyEl.querySelector('[data-picker-open-rules]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof openRosterManagerModal === 'function') {
            openRosterManagerModal(selectedPeriod, 'students');
        }
    });

    bodyEl.querySelectorAll('[data-picker-font]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const delta = Number(btn.getAttribute('data-picker-font')) || 0;
            const currentScale = Math.max(0.75, Math.min(3.2, Number(widget.data.fontScale) || 1));
            widget.data.fontScale = Math.max(0.75, Math.min(3.2, Number((currentScale + delta).toFixed(2))));
            renderPickerWidget(widget, bodyEl);
            refreshIcons();
            scheduleWorkspaceSave();
        });
    });

    bodyEl.querySelectorAll('[data-picker-tab]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            widget.data.tab = btn.getAttribute('data-picker-tab');
            renderPickerWidget(widget, bodyEl);
            refreshIcons();
            scheduleWorkspaceSave();
        });
    });

    bodyEl.querySelector('[data-pick-random]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!students.length) {
            showToast('No students in this roster yet.');
            return;
        }
        const pool = students.length > 1 ? students.filter(s => s !== widget.data.pickedName) : students;
        const chosen = pool[Math.floor(Math.random() * pool.length)];
        widget.data.pickedName = chosen;
        playSoftChime(660, 0.25);
        renderPickerWidget(widget, bodyEl);
        refreshIcons();
        scheduleWorkspaceSave();
    });

    bodyEl.querySelectorAll('[data-grp-size]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const d = Number(btn.getAttribute('data-grp-size')) || 0;
            widget.data.groupSize = Math.max(2, Math.min(8, groupSize + d));
            renderPickerWidget(widget, bodyEl);
            refreshIcons();
            scheduleWorkspaceSave();
        });
    });

    bodyEl.querySelector('[data-make-groups]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!students.length) return;
        const result = typeof generateBalancedLabGroups === 'function'
            ? generateBalancedLabGroups(students, groupSize, periodRules)
            : { groups: [students.slice()], warnings: [] };
        widget.data.groups = result.groups;
        widget.data.groupWarnings = result.warnings || [];
        if (widget.data.groupWarnings.length > 0) {
            showToast(widget.data.groupWarnings[0], 4200);
        }
        renderPickerWidget(widget, bodyEl);
        refreshIcons();
        scheduleWorkspaceSave();
    });
}

/* 9. QR CODE WIDGET */
function renderQrWidget(widget, bodyEl) {
    const url = (widget.data.url || 'https://phet.colorado.edu').trim();
    const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=6&data=${encodeURIComponent(url)}`;

    bodyEl.innerHTML = `
        <div class="w-full h-full p-3.5 flex flex-col items-center justify-between gap-2">
            <div class="flex-1 w-full flex items-center justify-center min-h-0 bg-white rounded-2xl p-2 border border-slate-100">
                <img src="${qrSrc}" alt="QR Code" class="max-w-full max-h-full object-contain rounded-lg" />
            </div>
            <div class="w-full flex items-center gap-1">
                <input type="text" data-qr-input value="${escapeHtml(url)}" placeholder="Paste link..." class="flex-1 min-w-0 px-2.5 py-1 rounded-xl bg-slate-100 text-[11px] font-semibold text-slate-700 outline-none focus:bg-white focus:ring-1 focus:ring-cyan-500" />
                <button type="button" data-qr-update class="px-2.5 py-1 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-[11px] font-bold shrink-0">Set</button>
            </div>
        </div>
    `;

    const inp = bodyEl.querySelector('[data-qr-input]');
    const applyUrl = () => {
        const next = (inp?.value || '').trim();
        if (!next) return;
        widget.data.url = next;
        renderQrWidget(widget, bodyEl);
        scheduleWorkspaceSave();
    };

    bodyEl.querySelector('[data-qr-update]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        applyUrl();
    });
    inp?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') applyUrl();
    });
}

/* 10. QUICK CHECK POLL WIDGET */
function renderPollWidget(widget, bodyEl) {
    const options = [
        { emoji: '😄', label: 'Got It', color: 'bg-emerald-500' },
        { emoji: '🙂', label: 'Almost', color: 'bg-sky-500' },
        { emoji: '🤔', label: 'Need Help', color: 'bg-amber-400' },
        { emoji: '😵', label: 'Stuck', color: 'bg-rose-500' }
    ];
    if (!Array.isArray(widget.data.counts) || widget.data.counts.length !== 4) {
        widget.data.counts = [0, 0, 0, 0];
    }
    const total = widget.data.counts.reduce((a, b) => a + b, 0);

    bodyEl.innerHTML = `
        <div class="w-full h-full p-4 flex flex-col justify-between gap-2">
            <div class="flex items-center justify-between gap-2">
                <input type="text" data-poll-q value="${escapeHtml(widget.data.question || 'Confidence Check')}" class="flex-1 min-w-0 bg-transparent text-xs font-extrabold text-slate-900 outline-none border-b border-transparent focus:border-teal-500" />
                <button type="button" data-poll-reset class="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 shrink-0">Reset</button>
            </div>
            <div class="grid grid-cols-4 gap-1.5 flex-1 items-end pt-2">
                ${options.map((opt, idx) => {
                    const cnt = widget.data.counts[idx] || 0;
                    const pct = total > 0 ? Math.round((cnt / total) * 100) : 0;
                    return `
                        <button type="button" data-poll-vote="${idx}" class="h-full flex flex-col items-center justify-end gap-1 p-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70 transition">
                            <span class="text-[10px] font-extrabold text-slate-700 tabular-nums">${cnt}</span>
                            <div class="w-full flex-1 bg-slate-200/60 rounded-lg overflow-hidden flex items-end min-h-[36px]">
                                <div class="w-full ${opt.color} transition-all duration-300" style="height: ${Math.max(6, pct)}%"></div>
                            </div>
                            <span class="text-base leading-none">${opt.emoji}</span>
                        </button>
                    `;
                }).join('')}
            </div>
        </div>
    `;

    bodyEl.querySelector('[data-poll-q]')?.addEventListener('change', (e) => {
        widget.data.question = e.target.value.trim() || 'Confidence Check';
        scheduleWorkspaceSave();
    });
    bodyEl.querySelectorAll('[data-poll-vote]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const idx = Number(btn.getAttribute('data-poll-vote'));
            widget.data.counts[idx] = (widget.data.counts[idx] || 0) + 1;
            renderPollWidget(widget, bodyEl);
            scheduleWorkspaceSave();
        });
    });
    bodyEl.querySelector('[data-poll-reset]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        widget.data.counts = [0, 0, 0, 0];
        renderPollWidget(widget, bodyEl);
        scheduleWorkspaceSave();
    });
}

/* 11. SKETCH PAD WIDGET (Pen + Eraser Tools & Small/Medium/Large Brush Sizes) */
function renderSketchWidget(widget, bodyEl) {
    const penColors = ['#0f172a', '#0d9488', '#e11d48', '#2563eb', '#d97706'];
    const sizeOptions = [
        { id: 'sm', label: 'S', penWidth: 2.5, eraserWidth: 10, dotPx: 5 },
        { id: 'md', label: 'M', penWidth: 5, eraserWidth: 22, dotPx: 9 },
        { id: 'lg', label: 'L', penWidth: 10, eraserWidth: 40, dotPx: 14 }
    ];

    if (!widget.data || typeof widget.data !== 'object') widget.data = {};
    const activeTool = widget.data.tool === 'eraser' ? 'eraser' : 'pen';
    const activeColor = widget.data.color || '#0f172a';
    const activePenSize = sizeOptions.some(s => s.id === widget.data.penSize) ? widget.data.penSize : 'md';
    const activeEraserSize = sizeOptions.some(s => s.id === widget.data.eraserSize) ? widget.data.eraserSize : 'md';
    const activeSizeId = activeTool === 'eraser' ? activeEraserSize : activePenSize;

    const getActiveBrushWidth = () => {
        const tool = widget.data.tool === 'eraser' ? 'eraser' : 'pen';
        const sizeKey = tool === 'eraser'
            ? (widget.data.eraserSize || 'md')
            : (widget.data.penSize || 'md');
        const entry = sizeOptions.find(s => s.id === sizeKey) || sizeOptions[1];
        return tool === 'eraser' ? entry.eraserWidth : entry.penWidth;
    };

    const existingCanvas = bodyEl.querySelector('[data-sketch-canvas]');
    let preservedSnapshot = null;
    if (existingCanvas && existingCanvas.width > 0 && existingCanvas.height > 0) {
        preservedSnapshot = document.createElement('canvas');
        preservedSnapshot.width = existingCanvas.width;
        preservedSnapshot.height = existingCanvas.height;
        preservedSnapshot.getContext('2d')?.drawImage(existingCanvas, 0, 0);
    }

    bodyEl.innerHTML = `
        <div class="w-full h-full p-3 flex flex-col gap-2">
            <div class="flex-1 w-full rounded-2xl bg-white border border-slate-200/80 overflow-hidden relative">
                <canvas data-sketch-canvas class="w-full h-full block touch-none ${activeTool === 'eraser' ? 'cursor-cell' : 'cursor-crosshair'}"></canvas>
                <div data-sketch-status-pill class="pointer-events-none absolute top-2 right-2 px-2 py-0.5 rounded-full bg-slate-900/75 text-white text-[10px] font-bold tracking-tight">
                    ${activeTool === 'eraser' ? 'Eraser' : 'Pen'} · ${activeSizeId.toUpperCase()}
                </div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-1.5 px-0.5 shrink-0">
                <div class="flex items-center gap-1 rounded-xl bg-slate-100 p-0.5">
                    <button type="button" data-sketch-tool="pen" title="Pen Tool" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-extrabold transition ${activeTool === 'pen' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'}">
                        <i data-lucide="pen-tool" class="w-3 h-3"></i>
                        <span>Pen</span>
                    </button>
                    <button type="button" data-sketch-tool="eraser" title="Eraser Tool" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-extrabold transition ${activeTool === 'eraser' ? 'bg-white text-rose-600 shadow-2xs' : 'text-slate-600 hover:text-slate-900'}">
                        <i data-lucide="eraser" class="w-3 h-3"></i>
                        <span>Eraser</span>
                    </button>
                </div>

                <div class="flex items-center gap-1 rounded-xl bg-slate-100 p-0.5" title="Brush Size (Small, Medium, Large)">
                    ${sizeOptions.map(sz => {
                        const isSel = sz.id === activeSizeId;
                        return `
                            <button type="button" data-sketch-size="${sz.id}" title="${sz.id === 'sm' ? 'Small' : sz.id === 'md' ? 'Medium' : 'Large'} Brush"
                                class="w-6 h-6 rounded-lg flex items-center justify-center transition ${isSel ? 'bg-white text-teal-700 shadow-2xs ring-1 ring-teal-500/30' : 'text-slate-600 hover:bg-white/60'}">
                                <span class="rounded-full ${activeTool === 'eraser' ? 'border border-slate-500 bg-rose-100' : 'bg-slate-800'}" style="width: ${sz.dotPx}px; height: ${sz.dotPx}px;"></span>
                            </button>
                        `;
                    }).join('')}
                </div>

                <div class="flex items-center gap-1 ${activeTool === 'eraser' ? 'opacity-45' : ''}">
                    ${penColors.map(c => `
                        <button type="button" data-pen-color="${c}" title="Pen Color" class="w-4 h-4 rounded-full border transition ${activeTool === 'pen' && activeColor === c ? 'ring-2 ring-slate-400 scale-110 border-white' : 'border-white hover:scale-105'}" style="background-color: ${c}"></button>
                    `).join('')}
                </div>

                <button type="button" data-sketch-clear class="px-2 py-1 rounded-lg bg-slate-100 hover:bg-rose-50 text-[10px] font-bold text-slate-700 hover:text-rose-700 transition">Clear</button>
            </div>
        </div>
    `;

    const canvas = bodyEl.querySelector('[data-sketch-canvas]');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const applyBrushContext = () => {
        const isEraser = widget.data.tool === 'eraser';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = getActiveBrushWidth();
        if (isEraser) {
            ctx.globalCompositeOperation = 'destination-out';
            ctx.strokeStyle = 'rgba(0,0,0,1)';
            ctx.fillStyle = 'rgba(0,0,0,1)';
        } else {
            ctx.globalCompositeOperation = 'source-over';
            ctx.strokeStyle = widget.data.color || '#0f172a';
            ctx.fillStyle = widget.data.color || '#0f172a';
        }
    };

    const resizeCanvas = () => {
        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
            canvas.width = rect.width;
            canvas.height = rect.height;
            if (preservedSnapshot) {
                ctx.globalCompositeOperation = 'source-over';
                ctx.drawImage(preservedSnapshot, 0, 0);
                preservedSnapshot = null;
            }
            applyBrushContext();
        }
    };
    requestAnimationFrame(resizeCanvas);

    let drawing = false;
    let movedInStroke = false;
    let lastX = 0;
    let lastY = 0;
    let strokeRect = null;

    canvas.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        drawing = true;
        movedInStroke = false;
        canvas.setPointerCapture(e.pointerId);
        strokeRect = canvas.getBoundingClientRect();
        lastX = e.clientX - strokeRect.left;
        lastY = e.clientY - strokeRect.top;
        applyBrushContext();
        ctx.beginPath();
        ctx.moveTo(lastX, lastY);
    });

    canvas.addEventListener('pointermove', (e) => {
        if (!drawing || !strokeRect) return;
        const x = e.clientX - strokeRect.left;
        const y = e.clientY - strokeRect.top;
        movedInStroke = true;
        ctx.beginPath();
        ctx.moveTo(lastX, lastY);
        ctx.lineTo(x, y);
        ctx.stroke();
        lastX = x;
        lastY = y;
    });

    const endStroke = (e) => {
        if (!drawing) return;
        if (!movedInStroke) {
            applyBrushContext();
            ctx.beginPath();
            ctx.arc(lastX, lastY, getActiveBrushWidth() / 2, 0, Math.PI * 2);
            ctx.fill();
        }
        drawing = false;
        try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
    };

    canvas.addEventListener('pointerup', endStroke);
    canvas.addEventListener('pointercancel', endStroke);

    bodyEl.querySelectorAll('[data-sketch-tool]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            widget.data.tool = btn.getAttribute('data-sketch-tool') === 'eraser' ? 'eraser' : 'pen';
            renderSketchWidget(widget, bodyEl);
            refreshIcons();
            scheduleWorkspaceSave();
        });
    });

    bodyEl.querySelectorAll('[data-sketch-size]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const chosenSize = btn.getAttribute('data-sketch-size') || 'md';
            if (widget.data.tool === 'eraser') {
                widget.data.eraserSize = chosenSize;
            } else {
                widget.data.penSize = chosenSize;
            }
            renderSketchWidget(widget, bodyEl);
            refreshIcons();
            scheduleWorkspaceSave();
        });
    });

    bodyEl.querySelectorAll('[data-pen-color]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            widget.data.color = btn.getAttribute('data-pen-color');
            widget.data.tool = 'pen';
            renderSketchWidget(widget, bodyEl);
            refreshIcons();
            scheduleWorkspaceSave();
        });
    });

    bodyEl.querySelector('[data-sketch-clear]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.restore();
        applyBrushContext();
    });
}

/* 12. BELL SCHEDULE & PERIOD COUNTDOWN WIDGET (Staff-Managed Per School) */
function refreshAllBellAndClockWidgets() {
    const screen = getActiveScreen();
    if (!screen || !Array.isArray(screen.widgets)) return;
    screen.widgets.forEach(w => {
        if (w.type === 'bellschedule' || w.type === 'clock') {
            const body = document.querySelector(`#widgetsLayer .widget-card[data-widget-id="${w.id}"] .widget-body`);
            if (body) renderWidgetContent(w, body);
        }
    });
    refreshIcons();
}

function openBellScheduleEditorModal(staffProfile, initialSchedules) {
    if (!canEditSchoolBellSchedules()) {
        showToast('Only a Staff profile can edit school bell schedules.');
        return;
    }
    let working = sanitizeBellSchedulesList(JSON.parse(JSON.stringify(initialSchedules || cloneDefaultBellSchedules())));
    if (!working.length) working = cloneDefaultBellSchedules();
    let selectedIdx = 0;

    const nextFmtPair = (periodsList) => {
        const last = periodsList[periodsList.length - 1];
        if (last && parseHHMMToSeconds(last.end) !== null) {
            const startSec = Math.min(23 * 3600, parseHHMMToSeconds(last.end) + 5 * 60);
            const endSec = Math.min(23 * 3600 + 55 * 60, startSec + 50 * 60);
            const fmt = (sec) => `${String(Math.floor(sec / 3600)).padStart(2, '0')}:${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')}`;
            return { start: fmt(startSec), end: fmt(endSec) };
        }
        return { start: '08:00', end: '08:50' };
    };

    const renderEditor = () => {
        const cur = working[selectedIdx] || working[0];
        if (!Array.isArray(cur.lunches)) cur.lunches = [];
        const schoolLabel = staffProfile?.school || state.selectedSchool || 'Your School';

        const pVal = validateBellPeriodList(cur.periods.map((p, idx) => ({ ...p, sourceKey: idx })), { checkOverlaps: true });
        const lVal = validateBellPeriodList(cur.lunches.map((l, idx) => ({ ...l, sourceKey: idx })), { checkOverlaps: false });
        const hasAnyBadOrder = pVal.hasInvalidOrder || lVal.hasInvalidOrder;

        openModal({
            title: `Bell Schedules — ${staffProfile?.name || 'Staff'} (${schoolLabel})`,
            confirmText: 'Save Schedules',
            wide: true,
            bodyHtml: `
                <div class="space-y-3 text-xs">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex flex-wrap items-center gap-1.5">
                            ${working.map((sch, idx) => `
                                <button type="button" data-bell-ed-tab="${idx}" class="profile-filter-pill ${idx === selectedIdx ? 'is-active' : ''}">${escapeHtml(sch.name)}</button>
                            `).join('')}
                        </div>
                        <div class="flex items-center gap-1.5">
                            <button type="button" id="bellEdAddScheduleBtn" class="px-2.5 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 font-bold transition">+ Schedule</button>
                            ${working.length > 1 ? `
                                <button type="button" id="bellEdDeleteScheduleBtn" class="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold transition">Delete</button>
                            ` : ''}
                        </div>
                    </div>

                    <div class="flex items-center gap-2">
                        <label class="font-bold text-slate-700 shrink-0">Schedule Name</label>
                        <input id="bellEdScheduleNameInput" type="text" value="${escapeHtml(cur.name)}" maxlength="60" class="flex-1 px-3 py-1.5 rounded-xl border border-slate-200 focus:border-teal-500 outline-none font-bold text-slate-800" />
                    </div>

                    <div id="bellEdValidationBanner" class="${(hasAnyBadOrder || pVal.overlapWarnings.length > 0) ? '' : 'hidden '}px-3 py-2 rounded-xl border text-[11px] font-bold ${hasAnyBadOrder ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-amber-50 border-amber-200 text-amber-800'}">
                        ${hasAnyBadOrder
                            ? 'One or more periods or lunches end before they start — check AM/PM before saving.'
                            : (pVal.overlapWarnings.length > 0 ? `Overlap detected: ${escapeHtml(pVal.overlapWarnings[0])}${pVal.overlapWarnings.length > 1 ? ` (+${pVal.overlapWarnings.length - 1} more)` : ''}` : '')}
                    </div>

                    <div class="space-y-1.5">
                        <div class="flex items-center justify-between">
                            <span class="font-bold text-slate-700">Periods</span>
                            <button type="button" id="bellEdAddPeriodBtn" class="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold transition">+ Add Period</button>
                        </div>
                        <div class="space-y-1.5 overflow-y-auto pr-0.5" style="max-height: 210px;" id="bellEdPeriodsList">
                            ${cur.periods.map((p, pIdx) => {
                                const errText = pVal.invalidMap.get(pIdx) || '';
                                const isBadOrder = errText.includes('AM/PM');
                                return `
                                    <div data-bell-p-row="${pIdx}" class="p-2 rounded-xl border ${isBadOrder ? 'bg-rose-50 border-rose-300' : (errText ? 'bg-amber-50 border-amber-300' : 'bg-slate-50 border-slate-200/80')}">
                                        <div class="flex items-center gap-1.5">
                                            <input type="text" data-bell-p-label="${pIdx}" value="${escapeHtml(p.label)}" placeholder="Period name" class="flex-1 min-w-0 px-2 py-1 rounded-lg bg-white border border-slate-200 font-bold text-slate-800 outline-none focus:border-teal-500" />
                                            <input type="time" data-bell-p-start="${pIdx}" value="${escapeHtml(p.start)}" class="px-2 py-1 rounded-lg bg-white border border-slate-200 font-bold text-slate-700 outline-none" />
                                            <span class="text-slate-400 font-bold">–</span>
                                            <input type="time" data-bell-p-end="${pIdx}" value="${escapeHtml(p.end)}" class="px-2 py-1 rounded-lg bg-white border border-slate-200 font-bold text-slate-700 outline-none" />
                                            <button type="button" data-bell-p-del="${pIdx}" class="p-1 rounded-lg hover:bg-rose-100 text-slate-400 hover:text-rose-600 transition" title="Remove Period">
                                                <i data-lucide="x" class="w-3.5 h-3.5"></i>
                                            </button>
                                        </div>
                                        <div data-bell-p-err="${pIdx}" class="${errText ? '' : 'hidden '}text-[10px] font-bold mt-1 ${isBadOrder ? 'text-rose-700' : 'text-amber-800'}">${escapeHtml(errText)}</div>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    </div>

                    <div class="pt-2.5 border-t border-slate-200/80 space-y-2">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <div class="font-bold text-slate-800">Lunches (Optional — A / B / C)</div>
                                <div class="text-[10px] text-slate-500">Active lunches display automatically underneath the countdown time.</div>
                            </div>
                            ${cur.lunches.length < 6 ? `
                                <button type="button" id="bellEdAddLunchBtn" class="px-2.5 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-[11px] font-extrabold transition shrink-0">+ Add Lunch</button>
                            ` : ''}
                        </div>
                        <div class="space-y-1.5" id="bellEdLunchesList">
                            ${cur.lunches.length === 0 ? `
                                <div class="text-[11px] text-slate-400 py-2 px-3 rounded-xl bg-slate-50 border border-slate-200/70 font-semibold">No lunch labels configured — click + Add Lunch to add A, B, or C Lunch.</div>
                            ` : cur.lunches.map((l, lIdx) => {
                                const errText = lVal.invalidMap.get(lIdx) || '';
                                return `
                                    <div data-bell-l-row="${lIdx}" class="p-2 rounded-xl border ${errText ? 'bg-rose-50 border-rose-300' : 'bg-amber-50/60 border-amber-200/80'}">
                                        <div class="flex items-center gap-1.5">
                                            <input type="text" data-bell-l-label="${lIdx}" value="${escapeHtml(l.label)}" placeholder="e.g., A Lunch" class="flex-1 min-w-0 px-2 py-1 rounded-lg bg-white border border-amber-200 font-bold text-slate-800 outline-none focus:border-teal-500" />
                                            <input type="time" data-bell-l-start="${lIdx}" value="${escapeHtml(l.start)}" class="px-2 py-1 rounded-lg bg-white border border-amber-200 font-bold text-slate-700 outline-none" />
                                            <span class="text-slate-400 font-bold">–</span>
                                            <input type="time" data-bell-l-end="${lIdx}" value="${escapeHtml(l.end)}" class="px-2 py-1 rounded-lg bg-white border border-amber-200 font-bold text-slate-700 outline-none" />
                                            <button type="button" data-bell-l-del="${lIdx}" class="p-1 rounded-lg hover:bg-rose-100 text-slate-400 hover:text-rose-600 transition" title="Remove Lunch">
                                                <i data-lucide="x" class="w-3.5 h-3.5"></i>
                                            </button>
                                        </div>
                                        <div data-bell-l-err="${lIdx}" class="${errText ? '' : 'hidden '}text-[10px] font-bold mt-1 text-rose-700">${escapeHtml(errText)}</div>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    </div>

                    <div class="flex items-center justify-between pt-1">
                        <span class="text-[11px] text-slate-500">All teachers in <strong>${escapeHtml(schoolLabel)}</strong> can load these schedules.</span>
                    </div>
                </div>
            `,
            onConfirm: () => {
                syncCurrentInputs();
                for (const sch of working) {
                    const baseInvalid = validateBellPeriodList(sch.periods.map((p, idx) => ({ ...p, sourceKey: idx })), { checkOverlaps: true });
                    if (baseInvalid.hasInvalidOrder) {
                        showToast(`Fix invalid AM/PM time range in "${sch.name}" before saving.`);
                        return false;
                    }
                    const lunchInvalid = validateBellPeriodList((sch.lunches || []).map((l, idx) => ({ ...l, sourceKey: idx })), { checkOverlaps: false });
                    if (lunchInvalid.hasInvalidOrder) {
                        showToast(`Fix invalid AM/PM lunch time in "${sch.name}" before saving.`);
                        return false;
                    }
                    if (!sch.periods || sch.periods.length === 0) {
                        showToast(`"${sch.name}" needs at least one valid period.`);
                        return false;
                    }
                }
                const saved = saveSchoolBellSchedules(working, staffProfile);
                if (saved) {
                    refreshAllBellAndClockWidgets();
                    showToast(`Saved ${working.length} bell schedule${working.length === 1 ? '' : 's'} for ${schoolLabel}!`);
                }
            }
        });

        const syncCurrentInputs = () => {
            const nameInp = document.getElementById('bellEdScheduleNameInput');
            if (nameInp) cur.name = nameInp.value.trim() || cur.name;
            cur.periods.forEach((p, pIdx) => {
                const l = document.querySelector(`[data-bell-p-label="${pIdx}"]`)?.value;
                const s = document.querySelector(`[data-bell-p-start="${pIdx}"]`)?.value;
                const e = document.querySelector(`[data-bell-p-end="${pIdx}"]`)?.value;
                if (l !== undefined) p.label = l.trim() || `Period ${pIdx + 1}`;
                if (s) p.start = s;
                if (e) p.end = e;
            });
            cur.lunches.forEach((lItem, lIdx) => {
                const lbl = document.querySelector(`[data-bell-l-label="${lIdx}"]`)?.value;
                const s = document.querySelector(`[data-bell-l-start="${lIdx}"]`)?.value;
                const e = document.querySelector(`[data-bell-l-end="${lIdx}"]`)?.value;
                if (lbl !== undefined) lItem.label = lbl.trim() || `${String.fromCharCode(65 + lIdx)} Lunch`;
                if (s) lItem.start = s;
                if (e) lItem.end = e;
            });
        };

        const updateEditorValidationUI = () => {
            syncCurrentInputs();
            const nextPVal = validateBellPeriodList(cur.periods.map((p, idx) => ({ ...p, sourceKey: idx })), { checkOverlaps: true });
            const nextLVal = validateBellPeriodList(cur.lunches.map((l, idx) => ({ ...l, sourceKey: idx })), { checkOverlaps: false });
            const badOrder = nextPVal.hasInvalidOrder || nextLVal.hasInvalidOrder;
            const showBanner = badOrder || nextPVal.overlapWarnings.length > 0;

            const banner = document.getElementById('bellEdValidationBanner');
            if (banner) {
                banner.className = `${showBanner ? '' : 'hidden '}px-3 py-2 rounded-xl border text-[11px] font-bold ${badOrder ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-amber-50 border-amber-200 text-amber-800'}`;
                banner.textContent = badOrder
                    ? 'One or more periods or lunches end before they start — check AM/PM before saving.'
                    : (nextPVal.overlapWarnings.length > 0 ? `Overlap detected: ${nextPVal.overlapWarnings[0]}${nextPVal.overlapWarnings.length > 1 ? ` (+${nextPVal.overlapWarnings.length - 1} more)` : ''}` : '');
            }

            cur.periods.forEach((_, pIdx) => {
                const errText = nextPVal.invalidMap.get(pIdx) || '';
                const isBadOrder = errText.includes('AM/PM');
                const row = document.querySelector(`[data-bell-p-row="${pIdx}"]`);
                if (row) {
                    row.className = `p-2 rounded-xl border ${isBadOrder ? 'bg-rose-50 border-rose-300' : (errText ? 'bg-amber-50 border-amber-300' : 'bg-slate-50 border-slate-200/80')}`;
                }
                const errEl = document.querySelector(`[data-bell-p-err="${pIdx}"]`);
                if (errEl) {
                    errEl.className = `${errText ? '' : 'hidden '}text-[10px] font-bold mt-1 ${isBadOrder ? 'text-rose-700' : 'text-amber-800'}`;
                    errEl.textContent = errText;
                }
            });

            cur.lunches.forEach((_, lIdx) => {
                const errText = nextLVal.invalidMap.get(lIdx) || '';
                const row = document.querySelector(`[data-bell-l-row="${lIdx}"]`);
                if (row) {
                    row.className = `p-2 rounded-xl border ${errText ? 'bg-rose-50 border-rose-300' : 'bg-amber-50/60 border-amber-200/80'}`;
                }
                const errEl = document.querySelector(`[data-bell-l-err="${lIdx}"]`);
                if (errEl) {
                    errEl.className = `${errText ? '' : 'hidden '}text-[10px] font-bold mt-1 text-rose-700`;
                    errEl.textContent = errText;
                }
            });
        };

        setTimeout(() => {
            document.querySelectorAll('[data-bell-ed-tab]').forEach(btn => {
                btn.addEventListener('click', () => {
                    syncCurrentInputs();
                    selectedIdx = Number(btn.getAttribute('data-bell-ed-tab')) || 0;
                    renderEditor();
                });
            });
            document.getElementById('bellEdAddScheduleBtn')?.addEventListener('click', () => {
                syncCurrentInputs();
                working.push({
                    id: uid('sch'),
                    name: `Schedule ${working.length + 1}`,
                    periods: [{ label: 'Period 1', start: '08:00', end: '08:50' }],
                    lunches: []
                });
                selectedIdx = working.length - 1;
                renderEditor();
            });
            document.getElementById('bellEdDeleteScheduleBtn')?.addEventListener('click', () => {
                if (working.length <= 1) return;
                working.splice(selectedIdx, 1);
                selectedIdx = Math.max(0, selectedIdx - 1);
                renderEditor();
            });
            document.getElementById('bellEdAddPeriodBtn')?.addEventListener('click', () => {
                syncCurrentInputs();
                const { start, end } = nextFmtPair(cur.periods);
                cur.periods.push({ label: `Period ${cur.periods.length + 1}`, start, end });
                renderEditor();
            });
            document.querySelectorAll('[data-bell-p-del]').forEach(btn => {
                btn.addEventListener('click', () => {
                    syncCurrentInputs();
                    if (cur.periods.length <= 1) {
                        showToast('Keep at least one period in a schedule.');
                        return;
                    }
                    const pIdx = Number(btn.getAttribute('data-bell-p-del'));
                    cur.periods.splice(pIdx, 1);
                    renderEditor();
                });
            });
            document.getElementById('bellEdAddLunchBtn')?.addEventListener('click', () => {
                syncCurrentInputs();
                if (cur.lunches.length >= 6) return;
                const letter = String.fromCharCode(65 + cur.lunches.length);
                const preset = cur.lunches.length === 0
                    ? { start: '11:21', end: '11:51' }
                    : (cur.lunches.length === 1 ? { start: '12:26', end: '12:56' } : { start: '12:00', end: '12:30' });
                cur.lunches.push({ label: `${letter} Lunch`, start: preset.start, end: preset.end });
                renderEditor();
            });
            document.querySelectorAll('[data-bell-l-del]').forEach(btn => {
                btn.addEventListener('click', () => {
                    syncCurrentInputs();
                    const lIdx = Number(btn.getAttribute('data-bell-l-del'));
                    cur.lunches.splice(lIdx, 1);
                    renderEditor();
                });
            });
            document.querySelectorAll('[data-bell-p-start], [data-bell-p-end], [data-bell-l-start], [data-bell-l-end]').forEach(inp => {
                inp.addEventListener('input', updateEditorValidationUI);
                inp.addEventListener('change', updateEditorValidationUI);
            });
        }, 20);
    };

    renderEditor();
}

function renderBellScheduleWidget(widget, bodyEl) {
    if (!widget.data || typeof widget.data !== 'object') widget.data = {};
    if (typeof widget.data.alertEnabled !== 'boolean') widget.data.alertEnabled = false;
    if (typeof widget.data.alertMinutesBefore !== 'number') widget.data.alertMinutesBefore = 2;
    if (!widget.data.alertSound) widget.data.alertSound = 'school-bell';

    const fontScale = Math.max(0.55, Math.min(1.8, Number(widget.data.fontScale) || 1));
    const fontPct = Math.round(fontScale * 100);

    const activeTeacher = getActiveTeacher();
    const activeSchool = activeTeacher?.school || '';
    const { staffProfile, schedules } = getSchoolBellSchedules(activeSchool);
    const activeSchedule = schedules.find(s => s.id === widget.data.scheduleId) || schedules[0];
    if (activeSchedule && widget.data.scheduleId !== activeSchedule.id) {
        widget.data.scheduleId = activeSchedule.id;
    }

    const canEdit = canEditSchoolBellSchedules();
    const alertOn = Boolean(widget.data.alertEnabled);
    const minsBefore = Math.max(0, Math.min(15, Math.round(Number(widget.data.alertMinutesBefore) || 0)));
    const sourceLabel = !state.isStaffUnlocked
        ? 'Local Preview'
        : `${staffProfile?.school || activeSchool || 'School'} · ${staffProfile?.name || 'Staff'}`;

    bodyEl.innerHTML = `
        <div class="bell-display-root w-full h-full flex flex-col items-center justify-center overflow-hidden" style="--bell-scale: ${fontScale}; padding: clamp(5px, 3%, 14px);">
            <div data-bell-status-card class="w-full text-center px-2 py-1.5 rounded-2xl border border-transparent transition">
                <div data-bell-period-label class="bell-period-label font-extrabold uppercase tracking-wider text-rose-600 truncate">Loading...</div>
                <div data-bell-countdown class="bell-countdown font-black tracking-tight text-slate-900 tabular-nums">--:--</div>
                <div data-bell-lunch-badge class="bell-lunch-badge hidden"></div>
                <div class="bell-progress-track w-full bg-slate-100 rounded-full overflow-hidden mx-auto">
                    <div data-bell-progress class="h-full bg-rose-500 transition-all duration-300" style="width: 0%"></div>
                </div>
                <div data-bell-next-label class="bell-next-label font-semibold text-slate-500 truncate"></div>
            </div>
        </div>
    `;

    const cardEl = bodyEl.closest('.widget-card');
    if (cardEl) {
        cardEl.querySelectorAll('.textbox-external-toolbar').forEach(tb => tb.remove());
        const isNearTop = (widget.y || 0) < 152;
        const { width: vpW } = typeof getBoardViewport === 'function'
            ? getBoardViewport()
            : { width: window.innerWidth || 1280 };
        const isNearRight = (widget.x || 0) + 360 > vpW;

        const toolbarEl = document.createElement('div');
        toolbarEl.className = `textbox-external-toolbar agenda-external-toolbar bell-external-toolbar ${isNearTop ? 'is-below' : ''} ${isNearRight ? 'is-right-aligned' : ''}`;

        const infoRowHtml = `
            <div data-bell-info-bar class="flex items-center justify-between gap-2 text-[10px]">
                <div class="flex items-center gap-1 text-slate-600 min-w-0">
                    <i data-lucide="bell" class="w-3 h-3 text-rose-500 shrink-0"></i>
                    <span class="truncate font-bold">${escapeHtml(sourceLabel)}</span>
                    <span class="text-slate-300 shrink-0">·</span>
                    <span class="truncate font-semibold text-slate-500">${escapeHtml(activeSchedule?.name || 'Schedule')}</span>
                </div>
                <span data-bell-info-status class="px-1.5 py-0.5 rounded-md font-extrabold shrink-0 ${alertOn ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-slate-100 text-slate-500'}">
                    ${alertOn ? `Alert ${minsBefore}m before` : 'Alert off'}
                </span>
            </div>
        `;

        const controlsRowHtml = `
            <div data-bell-controls-bar class="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-100">
                <div class="flex items-center gap-1 min-w-0">
                    <select data-bell-schedule-select title="Select Bell Schedule" class="max-w-[140px] truncate px-1.5 py-0.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[10px] font-extrabold text-slate-800 outline-none focus:border-teal-500 cursor-pointer">
                        ${schedules.map(s => `
                            <option value="${escapeHtml(s.id)}" ${s.id === activeSchedule?.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>
                        `).join('')}
                    </select>
                    <button type="button" data-bell-alert-toggle title="Toggle ring before bell" class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg border text-[10px] font-extrabold shrink-0 transition ${alertOn ? 'bg-rose-600 text-white border-rose-600' : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'}">
                        <i data-lucide="${alertOn ? 'bell' : 'bell-off'}" class="w-3 h-3"></i>
                        <span>${alertOn ? `${minsBefore}m` : 'Off'}</span>
                    </button>
                    ${alertOn ? `
                        <div class="flex items-center gap-0.5 shrink-0">
                            <button type="button" data-bell-lead-dec title="Decrease alert lead minutes" class="w-5 h-5 rounded-md bg-slate-100 hover:bg-slate-200 text-[10px] font-extrabold text-slate-700 flex items-center justify-center">&#8722;</button>
                            <button type="button" data-bell-lead-inc title="Increase alert lead minutes" class="w-5 h-5 rounded-md bg-slate-100 hover:bg-slate-200 text-[10px] font-extrabold text-slate-700 flex items-center justify-center">+</button>
                        </div>
                    ` : ''}
                    ${canEdit ? `
                        <button type="button" data-bell-edit title="Edit School Bell Schedules (Staff)" class="px-1.5 py-0.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-[10px] font-extrabold shrink-0 transition">Edit</button>
                    ` : `
                        <button type="button" data-bell-refresh title="Reload School Bell Schedules" class="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 shrink-0 transition">
                            <i data-lucide="refresh-cw" class="w-3 h-3"></i>
                        </button>
                    `}
                </div>
                <div class="flex items-center gap-0.5 pl-1 border-l border-slate-200 shrink-0">
                    <button type="button" data-bell-font-dec title="Smaller Text (${fontPct}%)" class="px-1.5 h-5 rounded-md hover:bg-slate-100 disabled:opacity-35 text-[10px] font-extrabold text-slate-700 transition" ${fontScale <= 0.56 ? 'disabled' : ''}>A&#8722;</button>
                    <span data-bell-font-pct class="text-[9px] font-bold text-slate-400 tabular-nums px-0.5">${fontPct}%</span>
                    <button type="button" data-bell-font-inc title="Larger Text (${fontPct}%)" class="px-1.5 h-5 rounded-md hover:bg-slate-100 disabled:opacity-35 text-[10px] font-extrabold text-slate-700 transition" ${fontScale >= 1.79 ? 'disabled' : ''}>A+</button>
                </div>
            </div>
        `;

        toolbarEl.innerHTML = `${infoRowHtml}${controlsRowHtml}`;
        cardEl.appendChild(toolbarEl);

        const activateThisBell = () => {
            document.querySelectorAll('.widget-card.is-tb-active').forEach(c => {
                if (c !== cardEl) c.classList.remove('is-tb-active');
            });
            const { width: curVw } = typeof getBoardViewport === 'function'
                ? getBoardViewport()
                : { width: window.innerWidth || 1280 };
            toolbarEl.classList.toggle('is-below', (widget.y || 0) < 152);
            toolbarEl.classList.toggle('is-right-aligned', (widget.x || 0) + 360 > curVw);
            cardEl.classList.add('is-tb-active');
        };

        if (!cardEl.dataset.bellActivationBound) {
            cardEl.dataset.bellActivationBound = '1';
            cardEl.addEventListener('pointerdown', (e) => {
                if (e.target.closest('[data-widget-close-btn]')) return;
                activateThisBell();
            });
        }
        toolbarEl.addEventListener('pointerdown', (e) => e.stopPropagation());

        const changeBellFontScale = (delta) => {
            const nextScale = Math.max(0.55, Math.min(1.8, Math.round((fontScale + delta) * 100) / 100));
            widget.data.fontScale = nextScale;
            if (typeof clampWidgetRect === 'function') clampWidgetRect(widget);
            cardEl.style.width = `${widget.w}px`;
            cardEl.style.height = `${widget.h}px`;
            renderBellScheduleWidget(widget, bodyEl);
            refreshIcons(cardEl);
            scheduleWorkspaceSave();
        };

        toolbarEl.querySelector('[data-bell-schedule-select]')?.addEventListener('change', (e) => {
            e.stopPropagation();
            widget.data.scheduleId = e.target.value;
            renderBellScheduleWidget(widget, bodyEl);
            refreshIcons(cardEl);
            scheduleWorkspaceSave();
        });

        toolbarEl.querySelector('[data-bell-alert-toggle]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            widget.data.alertEnabled = !widget.data.alertEnabled;
            renderBellScheduleWidget(widget, bodyEl);
            refreshIcons(cardEl);
            scheduleWorkspaceSave();
        });

        toolbarEl.querySelector('[data-bell-lead-dec]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            widget.data.alertMinutesBefore = Math.max(0, minsBefore - 1);
            renderBellScheduleWidget(widget, bodyEl);
            refreshIcons(cardEl);
            scheduleWorkspaceSave();
        });

        toolbarEl.querySelector('[data-bell-lead-inc]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            widget.data.alertMinutesBefore = Math.min(15, minsBefore + 1);
            renderBellScheduleWidget(widget, bodyEl);
            refreshIcons(cardEl);
            scheduleWorkspaceSave();
        });

        toolbarEl.querySelector('[data-bell-edit]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            const cur = getSchoolBellSchedules(getActiveTeacher()?.school || '');
            openBellScheduleEditorModal(cur.staffProfile, cur.schedules);
        });

        toolbarEl.querySelector('[data-bell-refresh]')?.addEventListener('click', async (e) => {
            e.stopPropagation();
            await ensureSchoolBellSchedulesLoaded(getActiveTeacher()?.school || '', true);
            renderBellScheduleWidget(widget, bodyEl);
            refreshIcons(cardEl);
            showToast('Refreshed school bell schedules.');
        });

        toolbarEl.querySelector('[data-bell-font-dec]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            changeBellFontScale(-0.1);
        });

        toolbarEl.querySelector('[data-bell-font-inc]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            changeBellFontScale(0.1);
        });

        if (cardEl.classList.contains('is-tb-active')) {
            activateThisBell();
        }
    }

    const statusCardEl = bodyEl.querySelector('[data-bell-status-card]');
    const periodLabelEl = bodyEl.querySelector('[data-bell-period-label]');
    const countdownEl = bodyEl.querySelector('[data-bell-countdown]');
    const lunchBadgeEl = bodyEl.querySelector('[data-bell-lunch-badge]');
    const progressEl = bodyEl.querySelector('[data-bell-progress]');
    const nextLabelEl = bodyEl.querySelector('[data-bell-next-label]');
    const alertState = { lastKey: '' };

    const updateBellDisplay = () => {
        const now = new Date();
        const { schedules: latestSchedules } = getSchoolBellSchedules(getActiveTeacher()?.school || '');
        const sch = latestSchedules.find(s => s.id === widget.data.scheduleId) || latestSchedules[0];
        if (!sch) return;

        const info = evaluateBellScheduleState(sch, now);
        if (lunchBadgeEl) {
            if (Array.isArray(info.activeLunches) && info.activeLunches.length > 0) {
                lunchBadgeEl.textContent = info.activeLunches
                    .map(l => `${l.label} · ${formatCountdownMMSS(l.remainingSec)} left`)
                    .join(' · ');
                lunchBadgeEl.classList.remove('hidden');
            } else {
                lunchBadgeEl.textContent = '';
                lunchBadgeEl.classList.add('hidden');
            }
        }
        const leadSec = minsBefore * 60;
        const isWarn = alertOn && info.status === 'in-period' && info.remainingSec <= Math.max(60, leadSec);

        if (statusCardEl) statusCardEl.classList.toggle('bell-warning-box', isWarn);

        if (info.status === 'in-period') {
            if (periodLabelEl) periodLabelEl.textContent = info.currentPeriod.label;
            if (countdownEl) countdownEl.textContent = formatCountdownMMSS(info.remainingSec);
            if (progressEl) {
                progressEl.style.width = `${info.progressPct.toFixed(1)}%`;
                progressEl.className = `h-full transition-all duration-300 ${isWarn ? 'bg-amber-500' : 'bg-rose-500'}`;
            }
            if (nextLabelEl) {
                nextLabelEl.textContent = info.nextPeriod
                    ? `Up Next: ${info.nextPeriod.label} (${formatHHMM12h(info.nextPeriod.start)})`
                    : `Ends at ${formatHHMM12h(info.currentPeriod.end)}`;
            }
        } else if (info.status === 'passing') {
            if (periodLabelEl) periodLabelEl.textContent = 'Passing Period';
            if (countdownEl) countdownEl.textContent = formatCountdownMMSS(info.remainingSec);
            if (progressEl) {
                progressEl.style.width = `${info.progressPct.toFixed(1)}%`;
                progressEl.className = 'h-full bg-sky-500 transition-all duration-300';
            }
            if (nextLabelEl) {
                nextLabelEl.textContent = `Next: ${info.nextPeriod.label} at ${formatHHMM12h(info.nextPeriod.start)}`;
            }
        } else if (info.status === 'before') {
            if (periodLabelEl) periodLabelEl.textContent = 'Before School';
            if (countdownEl) countdownEl.textContent = formatCountdownMMSS(info.remainingSec);
            if (progressEl) progressEl.style.width = '0%';
            if (nextLabelEl) {
                nextLabelEl.textContent = `Starts: ${info.nextPeriod.label} at ${formatHHMM12h(info.nextPeriod.start)}`;
            }
        } else if (info.status === 'after') {
            if (periodLabelEl) periodLabelEl.textContent = 'After School';
            if (countdownEl) countdownEl.textContent = 'Done';
            if (progressEl) progressEl.style.width = '100%';
            if (nextLabelEl) nextLabelEl.textContent = `${sch.name} complete for today`;
        } else {
            if (periodLabelEl) periodLabelEl.textContent = sch.name;
            if (countdownEl) countdownEl.textContent = '--:--';
            if (progressEl) progressEl.style.width = '0%';
            if (nextLabelEl) nextLabelEl.textContent = 'No periods configured';
        }

        if (alertOn) {
            triggerBellAlertIfDue(alertState, sch, info, {
                enabled: true,
                minutesBefore: minsBefore,
                soundType: widget.data.alertSound || 'school-bell',
                dateObj: now
            });
        }
    };

    updateBellDisplay();
    const timerId = setInterval(updateBellDisplay, 1000);
    registerWidgetCleanup(widget.id, () => clearInterval(timerId));

    if (staffProfile && state.isStaffUnlocked && !state.loadedTeacherIds.has(staffProfile.id)) {
        ensureSchoolBellSchedulesLoaded(activeSchool).then(() => {
            if (bodyEl.isConnected) {
                renderBellScheduleWidget(widget, bodyEl);
                refreshIcons(cardEl || bodyEl);
            }
        });
    }
}

/* 13. SCIENCE QUICK-REFERENCE CARD (Periodic Table, Polyatomic Ions, Physics Constants) */
function renderScienceRefWidget(widget, bodyEl) {
    if (!widget.data || typeof widget.data !== 'object') widget.data = {};
    const tab = ['periodic', 'ions', 'constants'].includes(widget.data.tab) ? widget.data.tab : 'periodic';
    const collapsed = Boolean(widget.data.collapsed);
    const searchQ = String(widget.data.search || '');
    const selectedNum = Number(widget.data.selectedElement) || 6;
    const fontScale = Math.max(0.8, Math.min(1.6, Number(widget.data.fontScale) || 1));

    let tabBodyHtml = '';
    if (!collapsed) {
        if (tab === 'periodic') {
            const q = searchQ.trim().toLowerCase();
            const selEl = PERIODIC_TABLE_ELEMENTS.find(e => e[0] === selectedNum) || PERIODIC_TABLE_ELEMENTS[5];
            const catLabel = PERIODIC_CATEGORY_LABELS[selEl[4]] || selEl[4];

            tabBodyHtml = `
                <div class="flex flex-wrap items-center gap-2 shrink-0">
                    <input type="text" data-sref-search value="${escapeHtml(searchQ)}" placeholder="Search symbol, name, or #..." style="min-width: 150px;" class="sref-search flex-1 min-w-0 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 font-semibold outline-none" />
                    <div data-sref-spotlight class="flex items-center gap-2.5 px-3 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 shrink-0">
                        <span class="sref-spot-sym text-indigo-700">${selEl[1]}</span>
                        <div class="leading-tight">
                            <div class="sref-spot-name text-slate-900">#${selEl[0]} ${escapeHtml(selEl[2])}</div>
                            <div class="sref-spot-meta">
                                <span data-sref-mass class="sref-spot-mass">${escapeHtml(selEl[3])} u</span>
                                <span class="sref-spot-cat">&#183; ${escapeHtml(catLabel)}</span>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="flex-1 min-h-0 overflow-auto pt-1">
                    <div class="ptable-grid">
                        ${PERIODIC_TABLE_ELEMENTS.map(el => {
                            const [num, sym, name, _mass, cat, col, row] = el;
                            const isMatch = !q || sym.toLowerCase().includes(q) || name.toLowerCase().includes(q) || String(num) === q;
                            const isSel = num === selEl[0];
                            return `
                                <button type="button" data-sref-el="${num}" title="#${num} ${escapeHtml(name)}"
                                    class="ptable-cell pt-${cat} ${isSel ? 'is-selected' : ''} ${isMatch ? '' : 'opacity-40'}"
                                    style="grid-column: ${col}; grid-row: ${row};">
                                    <span class="ptable-num">${num}</span>
                                    <span class="ptable-sym">${escapeHtml(sym)}</span>
                                </button>
                            `;
                        }).join('')}
                    </div>
                </div>
            `;
        } else if (tab === 'ions') {
            const q = searchQ.trim().toLowerCase();
            const ions = POLYATOMIC_IONS_CATALOG.filter(ion =>
                !q || ion.name.toLowerCase().includes(q) || ion.formulaText.toLowerCase().includes(q) || ion.charge.includes(q)
            );
            tabBodyHtml = `
                <input type="text" data-sref-search value="${escapeHtml(searchQ)}" placeholder="Filter polyatomic ions (e.g., Sulfate, NO3, -2)..." class="sref-search w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 font-semibold outline-none shrink-0" />
                <div class="flex-1 min-h-0 overflow-y-auto space-y-2 pr-0.5">
                    <div class="grid grid-cols-2 gap-1.5">
                        ${ions.map(ion => `
                            <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200/80">
                                <span class="sref-ion-name text-slate-800 truncate">${escapeHtml(ion.name)}</span>
                                <span class="sref-ion-formula text-indigo-700 shrink-0">${ion.formulaHtml}</span>
                            </div>
                        `).join('')}
                    </div>
                    <div class="p-2.5 rounded-xl bg-sky-50 border border-sky-200/80">
                        <div class="sref-section-title text-sky-800 mb-1">Solubility Quick Rules</div>
                        <ul class="sref-rule-list text-slate-700 space-y-0.5">
                            ${SOLUBILITY_RULES_CATALOG.map(rule => `<li>&#8226; ${escapeHtml(rule)}</li>`).join('')}
                        </ul>
                    </div>
                    <div class="flex flex-wrap gap-1">
                        ${METRIC_PREFIXES_CATALOG.map(mp => `
                            <span class="sref-chip px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-700">${escapeHtml(mp.sym)} (${escapeHtml(mp.prefix)}) = ${escapeHtml(mp.factor)}</span>
                        `).join('')}
                    </div>
                </div>
            `;
        } else {
            tabBodyHtml = `
                <div class="flex-1 min-h-0 overflow-y-auto space-y-2 pr-0.5">
                    <div class="grid grid-cols-2 gap-1.5">
                        ${PHYSICS_CONSTANTS_CATALOG.map(c => `
                            <div class="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200/80">
                                <div class="flex items-baseline justify-between gap-1">
                                    <span class="sref-const-sym text-indigo-700">${escapeHtml(c.symbol)}</span>
                                    <span class="sref-const-val text-slate-900">${escapeHtml(c.value)} <span class="sref-const-unit text-slate-500">${escapeHtml(c.unit)}</span></span>
                                </div>
                                <div class="sref-const-name text-slate-500 truncate">${escapeHtml(c.name)}</div>
                            </div>
                        `).join('')}
                    </div>
                    <div class="p-2.5 rounded-xl bg-indigo-50 border border-indigo-200/80">
                        <div class="sref-section-title text-indigo-800 mb-1">Core Lab Formulas</div>
                        <div class="grid grid-cols-2 gap-1">
                            ${SCIENCE_FORMULAS_CATALOG.map(f => `
                                <div class="sref-formula-row flex items-center justify-between gap-1 px-2 py-1 rounded-lg bg-white border border-indigo-100">
                                    <span class="font-semibold text-slate-600 truncate">${escapeHtml(f.label)}</span>
                                    <span class="font-extrabold text-indigo-800 shrink-0">${escapeHtml(f.formula)}</span>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </div>
            `;
        }
    }

    bodyEl.innerHTML = `
        <div class="sref-root w-full h-full p-3 flex flex-col gap-2" style="--sref-scale: ${fontScale};">
            <div class="flex items-center justify-between gap-2 shrink-0">
                <div class="flex items-center gap-1">
                    <button type="button" data-sref-tab="periodic" class="scienceref-tab-btn ${tab === 'periodic' ? 'is-active' : ''}">Periodic</button>
                    <button type="button" data-sref-tab="ions" class="scienceref-tab-btn ${tab === 'ions' ? 'is-active' : ''}">Ions/Chem</button>
                    <button type="button" data-sref-tab="constants" class="scienceref-tab-btn ${tab === 'constants' ? 'is-active' : ''}">Constants</button>
                </div>
                <button type="button" data-sref-collapse title="${collapsed ? 'Expand Reference' : 'Collapse Reference'}" class="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 transition shrink-0">
                    <i data-lucide="${collapsed ? 'chevron-down' : 'chevron-up'}" class="w-3.5 h-3.5"></i>
                </button>
            </div>
            ${collapsed ? `
                <div class="sref-collapsed-msg font-semibold text-slate-500 text-center my-auto">Science Reference collapsed &#8212; click chevron to expand.</div>
            ` : tabBodyHtml}
        </div>
    `;

    bodyEl.querySelectorAll('[data-sref-tab]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            widget.data.tab = btn.getAttribute('data-sref-tab');
            widget.data.collapsed = false;
            widget.data.search = '';
            renderScienceRefWidget(widget, bodyEl);
            refreshIcons(bodyEl);
            scheduleWorkspaceSave();
        });
    });

    bodyEl.querySelector('[data-sref-collapse]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        widget.data.collapsed = !widget.data.collapsed;
        renderScienceRefWidget(widget, bodyEl);
        refreshIcons(bodyEl);
        scheduleWorkspaceSave();
    });

    const searchInp = bodyEl.querySelector('[data-sref-search]');
    if (searchInp) {
        searchInp.addEventListener('pointerdown', e => e.stopPropagation());
        searchInp.addEventListener('click', e => e.stopPropagation());
        searchInp.addEventListener('keydown', e => e.stopPropagation());
        searchInp.addEventListener('input', (e) => {
            widget.data.search = e.target.value;
            renderScienceRefWidget(widget, bodyEl);
            refreshIcons(bodyEl);
            const nextInp = bodyEl.querySelector('[data-sref-search]');
            if (nextInp) {
                nextInp.focus();
                const len = nextInp.value.length;
                nextInp.setSelectionRange(len, len);
            }
        });
    }

    bodyEl.querySelectorAll('[data-sref-el]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            widget.data.selectedElement = Number(btn.getAttribute('data-sref-el')) || 6;
            renderScienceRefWidget(widget, bodyEl);
            refreshIcons(bodyEl);
            scheduleWorkspaceSave();
        });
    });
}

