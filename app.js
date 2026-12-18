function getBoardScale() {
    const raw = Number(state.boardScale);
    if (!Number.isFinite(raw)) return 1;
    return Math.max(BOARD_SCALE_MIN, Math.min(BOARD_SCALE_MAX, raw));
}

function getBoardViewport() {
    const scale = getBoardScale();
    return {
        width: window.innerWidth / scale,
        height: window.innerHeight / scale
    };
}

function loadSavedBoardScale() {
    try {
        const raw = localStorage.getItem(BOARD_SCALE_STORAGE_KEY);
        if (!raw) return 1;
        const parsed = Number(raw);
        if (!Number.isFinite(parsed)) return 1;
        return Math.max(BOARD_SCALE_MIN, Math.min(BOARD_SCALE_MAX, Math.round(parsed * 100) / 100));
    } catch (_) {
        return 1;
    }
}

function clampActiveScreenWidgets(persistLocal = false) {
    const screen = getActiveScreen();
    if (!screen || !Array.isArray(screen.widgets)) return;
    screen.widgets.forEach(widget => {
        const el = document.querySelector(`#widgetsLayer .widget-card[data-widget-id="${widget.id}"]`);
        if (el && el.classList.contains('is-video-fill-board')) return;
        clampWidgetRect(widget);
        if (el) {
            el.style.left = `${widget.x}px`;
            el.style.top = `${widget.y}px`;
            el.style.width = `${widget.w}px`;
            el.style.height = `${widget.h}px`;
            if (widget.type === 'textbox' || widget.type === 'agenda') {
                const thresholdY = widget.type === 'agenda' ? 152 : 108;
                el.querySelector('.textbox-external-toolbar')?.classList.toggle('is-below', widget.y < thresholdY);
            }
        }
    });
    clearSnapGuides();
    closeWidgetSettingsPopover();
    document.getElementById('extraWidgetsPopover')?.classList.add('hidden');
    if (persistLocal) {
        if (state.isStaffUnlocked) {
            scheduleLocalCacheSave();
        } else {
            scheduleGuestCacheSave();
        }
    }
}

function applyBoardScale(nextScale, { persist = true, showFeedback = false, clampWidgets = true } = {}) {
    const clamped = Math.max(
        BOARD_SCALE_MIN,
        Math.min(BOARD_SCALE_MAX, Math.round((Number(nextScale) || 1) * 100) / 100)
    );
    state.boardScale = clamped;
    document.documentElement.style.setProperty('--board-scale', String(clamped));

    const stage = document.getElementById('boardScaleStage');
    if (stage) {
        if (Math.abs(clamped - 1) < 0.001) {
            stage.style.transform = '';
            stage.style.width = '100vw';
            stage.style.height = '100vh';
        } else {
            stage.style.transform = `scale(${clamped})`;
            stage.style.width = `${100 / clamped}vw`;
            stage.style.height = `${100 / clamped}vh`;
        }
    }

    const pct = Math.round(clamped * 100);
    const resetBtn = document.getElementById('boardScaleResetBtn');
    const downBtn = document.getElementById('boardScaleDownBtn');
    const upBtn = document.getElementById('boardScaleUpBtn');
    if (resetBtn) resetBtn.textContent = `${pct}%`;
    if (downBtn) downBtn.disabled = clamped <= BOARD_SCALE_MIN + 0.001;
    if (upBtn) upBtn.disabled = clamped >= BOARD_SCALE_MAX - 0.001;

    if (persist) {
        try {
            localStorage.setItem(BOARD_SCALE_STORAGE_KEY, String(clamped));
        } catch (_) {}
    }

    clearSnapGuides();
    closeWidgetSettingsPopover();
    document.getElementById('extraWidgetsPopover')?.classList.add('hidden');
    if (clampWidgets) {
        clampActiveScreenWidgets(false);
    }
    if (showFeedback) {
        showToast(`Board scale: ${pct}% (saved on this computer)`);
    }
}

function isScrollableTextWidget(type) {
    return type === 'agenda' || type === 'textbox';
}

function getMinWidgetSize(type, widget = null) {
    const key = String(type || '').toLowerCase();
    if (key === 'bellschedule' && widget) {
        const fs = Math.max(0.55, Math.min(1.8, Number(widget.data?.fontScale) || 1));
        return {
            w: Math.max(120, Math.round(170 * fs)),
            h: Math.max(76, Math.round(115 * fs))
        };
    }
    return MIN_WIDGET_SIZES[key] || { w: 200, h: 160 };
}

function clampWidgetRect(widget) {
    if (!widget) return;
    const minSz = getMinWidgetSize(widget.type, widget);
    const { width: vw, height: vh } = getBoardViewport();
    const maxW = Math.max(minSz.w, vw - 16);
    const maxH = Math.max(minSz.h, vh - 76);

    widget.w = Math.max(minSz.w, Math.min(maxW, Number(widget.w) || minSz.w));
    widget.h = Math.max(minSz.h, Math.min(maxH, Number(widget.h) || minSz.h));

    const maxX = Math.max(8, vw - widget.w - 8);
    const maxY = Math.max(56, vh - widget.h - 12);

    widget.x = Math.max(8, Math.min(maxX, Number(widget.x) || 24));
    widget.y = Math.max(56, Math.min(maxY, Number(widget.y) || 72));
}

/* ==========================================================================
   SMART ALIGNMENT SNAP GUIDES (POWERPOINT / CANVA STYLE)
   ========================================================================== */
const SNAP_THRESHOLD_PX = 7;

function clearSnapGuides() {
    const overlay = document.getElementById('snapGuidesOverlay');
    if (overlay && overlay.dataset.guideKey !== '') {
        overlay.innerHTML = '';
        overlay.dataset.guideKey = '';
    }
    state.cachedSnapTargets = null;
}

function renderSnapGuides(vPositions = [], hPositions = []) {
    const overlay = document.getElementById('snapGuidesOverlay');
    if (!overlay) return;
    const uniqueV = [...new Set(vPositions.map(v => Math.round(v)))];
    const uniqueH = [...new Set(hPositions.map(h => Math.round(h)))];
    const guideKey = uniqueV.join(',') + '|' + uniqueH.join(',');
    if (overlay.dataset.guideKey === guideKey) return;
    overlay.dataset.guideKey = guideKey;
    overlay.innerHTML =
        uniqueV.map(x => `<div class="snap-guide-line-v" style="left: ${x}px;"></div>`).join('') +
        uniqueH.map(y => `<div class="snap-guide-line-h" style="top: ${y}px;"></div>`).join('');
}

function getSnapTargets(excludeWidgetId) {
    if (state.cachedSnapTargets &&
        state.cachedSnapTargets.excludeWidgetId === excludeWidgetId) {
        return state.cachedSnapTargets;
    }
    const screen = getActiveScreen();
    const others = (screen?.widgets || []).filter(w => w.id !== excludeWidgetId);
    const { width: vw, height: vh } = getBoardViewport();
    const xTargets = [vw / 2];
    const yTargets = [vh / 2];

    others.forEach(w => {
        xTargets.push(w.x, w.x + w.w / 2, w.x + w.w);
        yTargets.push(w.y, w.y + w.h / 2, w.y + w.h);
    });
    state.cachedSnapTargets = { excludeWidgetId, xTargets, yTargets };
    return state.cachedSnapTargets;
}

function computeDragSnap(rawX, rawY, w, h, excludeWidgetId, disableSnap = false) {
    if (disableSnap) {
        clearSnapGuides();
        return { x: rawX, y: rawY };
    }
    const { xTargets, yTargets } = getSnapTargets(excludeWidgetId);

    const xCandidates = [
        { offset: 0, pos: rawX },
        { offset: w / 2, pos: rawX + w / 2 },
        { offset: w, pos: rawX + w }
    ];
    let bestDx = null;
    let bestXDist = SNAP_THRESHOLD_PX + 1;
    for (const cand of xCandidates) {
        for (const target of xTargets) {
            const dist = Math.abs(cand.pos - target);
            if (dist < bestXDist) {
                bestXDist = dist;
                bestDx = target - cand.pos;
            }
        }
    }

    const yCandidates = [
        { offset: 0, pos: rawY },
        { offset: h / 2, pos: rawY + h / 2 },
        { offset: h, pos: rawY + h }
    ];
    let bestDy = null;
    let bestYDist = SNAP_THRESHOLD_PX + 1;
    for (const cand of yCandidates) {
        for (const target of yTargets) {
            const dist = Math.abs(cand.pos - target);
            if (dist < bestYDist) {
                bestYDist = dist;
                bestDy = target - cand.pos;
            }
        }
    }

    const snappedX = bestDx !== null ? rawX + bestDx : rawX;
    const snappedY = bestDy !== null ? rawY + bestDy : rawY;

    const matchedV = [];
    if (bestDx !== null) {
        [snappedX, snappedX + w / 2, snappedX + w].forEach(edge => {
            xTargets.forEach(t => {
                if (Math.abs(edge - t) <= 0.6) matchedV.push(t);
            });
        });
    }

    const matchedH = [];
    if (bestDy !== null) {
        [snappedY, snappedY + h / 2, snappedY + h].forEach(edge => {
            yTargets.forEach(t => {
                if (Math.abs(edge - t) <= 0.6) matchedH.push(t);
            });
        });
    }

    renderSnapGuides(matchedV, matchedH);
    return { x: snappedX, y: snappedY };
}

function computeResizeSnap(x, y, rawW, rawH, minSz, maxW, maxH, excludeWidgetId, disableSnap = false) {
    if (disableSnap) {
        clearSnapGuides();
        return { w: rawW, h: rawH };
    }
    const { xTargets, yTargets } = getSnapTargets(excludeWidgetId);

    let snappedW = rawW;
    let bestXDist = SNAP_THRESHOLD_PX + 1;
    let bestTargetX = null;
    const rightEdge = x + rawW;
    for (const target of xTargets) {
        const dist = Math.abs(rightEdge - target);
        if (dist < bestXDist) {
            const candidateW = target - x;
            if (candidateW >= minSz.w && candidateW <= maxW) {
                bestXDist = dist;
                bestTargetX = target;
                snappedW = candidateW;
            }
        }
    }

    let snappedH = rawH;
    let bestYDist = SNAP_THRESHOLD_PX + 1;
    let bestTargetY = null;
    const bottomEdge = y + rawH;
    for (const target of yTargets) {
        const dist = Math.abs(bottomEdge - target);
        if (dist < bestYDist) {
            const candidateH = target - y;
            if (candidateH >= minSz.h && candidateH <= maxH) {
                bestYDist = dist;
                bestTargetY = target;
                snappedH = candidateH;
            }
        }
    }

    renderSnapGuides(
        bestTargetX !== null ? [bestTargetX] : [],
        bestTargetY !== null ? [bestTargetY] : []
    );
    return { w: snappedW, h: snappedH };
}


/* ==========================================================================
   UTILITIES
   ========================================================================== */
function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}


function getInitials(name) {
    const parts = String(name || 'T').trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function hexToRgba(hex, alpha = 0.95) {
    const clean = String(hex || '#ffffff').replace('#', '');
    let r = 255, g = 255, b = 255;
    if (clean.length === 3) {
        r = parseInt(clean[0] + clean[0], 16);
        g = parseInt(clean[1] + clean[1], 16);
        b = parseInt(clean[2] + clean[2], 16);
    } else if (clean.length === 6) {
        r = parseInt(clean.slice(0, 2), 16);
        g = parseInt(clean.slice(2, 4), 16);
        b = parseInt(clean.slice(4, 6), 16);
    }
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function isWarmPeachHex(hex) {
    const h = String(hex || '').toLowerCase();
    return h === '#fdba74' || h === '#fed7aa' || h === '#fb923c';
}


function renderIconElement(el) {
    const name = el.getAttribute('data-lucide');
    const inner = ICON_PATHS[name];
    if (!inner) return;
    if (el.tagName.toLowerCase() === 'svg' &&
        el.getAttribute('data-icon-rendered') === name) return;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const attr of Array.from(el.attributes)) {
        svg.setAttribute(attr.name, attr.value);
    }
    const cls = (el.getAttribute('class') || '').trim();
    svg.setAttribute('class', (cls ? cls + ' ' : '') + 'lucide lucide-' + name);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('data-icon-rendered', name);
    svg.innerHTML = inner;
    el.replaceWith(svg);
}

function refreshIcons(root) {
    const scope = root && root.querySelectorAll ? root : document;
    if (scope !== document && scope.getAttribute &&
        scope.getAttribute('data-lucide')) renderIconElement(scope);
    scope.querySelectorAll('i[data-lucide], svg[data-lucide]').forEach(renderIconElement);
}

let iconObserverStarted = false;
function startIconObserver() {
    if (iconObserverStarted || typeof MutationObserver === 'undefined') return;
    iconObserverStarted = true;
    let queued = false;
    const pending = new Set();
    const flush = () => {
        queued = false;
        pending.forEach(el => { if (el.isConnected) renderIconElement(el); });
        pending.clear();
    };
    const queue = (el) => {
        if (!el || el.nodeType !== 1) return;
        if (el.matches && el.matches('i[data-lucide], svg[data-lucide]')) pending.add(el);
        if (el.querySelectorAll) {
            el.querySelectorAll('i[data-lucide], svg[data-lucide]')
                .forEach(node => pending.add(node));
        }
        if (!queued && pending.size) {
            queued = true;
            requestAnimationFrame(flush);
        }
    };
    new MutationObserver(mutations => {
        mutations.forEach(m => {
            if (m.type === 'attributes') queue(m.target);
            m.addedNodes.forEach(queue);
        });
    }).observe(document.documentElement, {
        childList: true, subtree: true,
        attributes: true, attributeFilter: ['data-lucide']
    });
}

function showToast(message, duration = 2800) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = 'px-3.5 py-2 rounded-2xl bg-slate-900/95 text-white text-xs font-semibold shadow-lg border border-white/10 transition-all duration-200';
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(6px)';
        setTimeout(() => toast.remove(), 220);
    }, duration);
}

function dismissConflictRecoveryBanner() {
    document.getElementById('conflictRecoveryBanner')?.remove();
}

function showConflictRecoveryBanner(conflictInfo) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    dismissConflictRecoveryBanner();

    const teacherName = state.teachers.find(t => t.id === conflictInfo?.conflictTeacherId)?.name || 'This profile';
    const banner = document.createElement('div');
    banner.id = 'conflictRecoveryBanner';
    banner.className = 'conflict-recovery-banner text-xs';
    banner.innerHTML = `
        <div class="flex items-start justify-between gap-2 mb-1.5">
            <div class="flex items-center gap-1.5 text-rose-700 font-extrabold">
                <i data-lucide="alert-triangle" class="w-4 h-4 shrink-0"></i>
                <span>Sync Conflict Detected</span>
            </div>
            <button type="button" id="conflictDismissBtn" class="p-0.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition" title="Dismiss">
                <i data-lucide="x" class="w-3.5 h-3.5"></i>
            </button>
        </div>
        <p class="text-[11px] text-slate-600 leading-snug mb-2.5">
            <strong>${escapeHtml(teacherName)}</strong> was updated on another computer. Your edits are still safe in this browser.
        </p>
        <div class="grid grid-cols-2 gap-1.5">
            <button type="button" id="conflictReloadCloudBtn" class="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold transition">
                Reload Cloud
            </button>
            <button type="button" id="conflictKeepLocalBtn" class="px-2.5 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-extrabold transition shadow-xs">
                Keep My Changes
            </button>
        </div>
    `;
    container.appendChild(banner);
    refreshIcons(banner);

    const reloadBtn = banner.querySelector('#conflictReloadCloudBtn');
    const keepBtn = banner.querySelector('#conflictKeepLocalBtn');
    const dismissBtn = banner.querySelector('#conflictDismissBtn');

    dismissBtn?.addEventListener('click', () => {
        dismissConflictRecoveryBanner();
    });

    reloadBtn?.addEventListener('click', async () => {
        reloadBtn.disabled = true;
        if (keepBtn) keepBtn.disabled = true;
        reloadBtn.textContent = 'Reloading...';
        const ok = await resolveConflictReloadCloud(conflictInfo);
        if (!ok && banner.isConnected) {
            reloadBtn.disabled = false;
            if (keepBtn) keepBtn.disabled = false;
            reloadBtn.textContent = 'Reload Cloud';
        }
    });

    keepBtn?.addEventListener('click', async () => {
        keepBtn.disabled = true;
        if (reloadBtn) reloadBtn.disabled = true;
        keepBtn.textContent = 'Saving...';
        const ok = await resolveConflictKeepLocal(conflictInfo);
        if (!ok && banner.isConnected) {
            keepBtn.disabled = false;
            if (reloadBtn) reloadBtn.disabled = false;
            keepBtn.textContent = 'Keep My Changes';
        }
    });
}


function getRequestedTeacherIdFromUrl() {
    try {
        const params = new URLSearchParams(window.location.search || '');
        const raw = (params.get('teacher') || '').trim();
        return /^[A-Za-z0-9_-]{1,80}$/.test(raw) ? raw : '';
    } catch (_) {
        return '';
    }
}

async function openStaffUnlockModal(postUnlockOrOptions = null) {
    const opts = (typeof postUnlockOrOptions === 'function')
        ? { postUnlockCallback: postUnlockOrOptions }
        : (postUnlockOrOptions && typeof postUnlockOrOptions === 'object' ? postUnlockOrOptions : {});
    const preferredTeacherId = opts.preferredTeacherId || '';
    const postUnlockCallback = typeof opts.postUnlockCallback === 'function' ? opts.postUnlockCallback : null;
    const keepModalOpen = Boolean(opts.keepModalOpen);
    const alreadyUnlockedBoard = Boolean(state.isStaffUnlocked);

    if (hasValidAuthToken() && hasSessionStaffLogin()) {
        if (alreadyUnlockedBoard) {
            if (postUnlockCallback) {
                postUnlockCallback();
                return;
            }
            if (preferredTeacherId) {
                const target = state.teachers.find(t => t.id === preferredTeacherId);
                if (target) {
                    if (target.hasPin && target.id !== state.activeTeacherId) {
                        openProfilePickerModal({ fromUnlock: true, preselectTeacherId: target.id });
                    } else {
                        await performTeacherProfileSwitch(target);
                        showToast(`Unlocked ${target.name}'s board!`);
                    }
                    return;
                }
            }
            openProfilePickerModal({ fromUnlock: true, step: 'school' });
            return;
        }
        if (preferredTeacherId) {
            await unlockStaffMode(null, false, { openPickerAfterIndex: true });
            const target = state.teachers.find(t => t.id === preferredTeacherId);
            if (target) {
                if (target.hasPin) {
                    openProfilePickerModal({ fromUnlock: true, preselectTeacherId: target.id });
                } else {
                    await performTeacherProfileSwitch(target);
                    showToast(`Unlocked ${target.name}'s board!`);
                }
            } else {
                openProfilePickerModal({ fromUnlock: true });
            }
            if (postUnlockCallback) postUnlockCallback();
            return;
        }
        await unlockStaffMode(null, false, { openPickerAfterIndex: true });
        openProfilePickerModal({ fromUnlock: true, step: 'school' });
        if (postUnlockCallback) postUnlockCallback();
        return;
    }

    const modalTitle = opts.title || (alreadyUnlockedBoard ? 'Verify Department Password' : 'Staff Unlock — Teacher Profiles');
    const modalConfirmText = opts.confirmText || (alreadyUnlockedBoard ? 'Verify & Continue' : 'Unlock Profiles');
    const modalMessage = opts.message || (alreadyUnlockedBoard
        ? 'Enter the science department password once to unlock profile switching, editing, and adding profiles for this session.'
        : 'You are currently viewing the <strong>Local Board</strong> (saved only on this device). Enter the science department password to access shared teacher profiles, cloud sync, and set a default startup profile for this computer.');

    openModal({
        title: modalTitle,
        confirmText: modalConfirmText,
        bodyHtml: `
            <div class="space-y-3 text-xs">
                <p class="text-slate-600">${modalMessage}</p>
                <div>
                    <label for="staffUnlockPwdInput" class="block font-bold text-slate-700 mb-1">Department Password</label>
                    <input id="staffUnlockPwdInput" type="password" placeholder="Enter department password" autocomplete="off" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none" />
                    <p id="staffUnlockPwdError" class="hidden text-[11px] font-bold text-rose-600 mt-1">Incorrect department password.</p>
                </div>
                ${alreadyUnlockedBoard ? '' : `
                    <div class="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                        <span class="text-[11px] text-slate-500">Need a clean local guest canvas?</span>
                        <button type="button" id="resetGuestBoardBtn" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700 transition">Reset Local Board</button>
                    </div>
                `}
            </div>
        `,
        onConfirm: async () => {
            const pwdInp = document.getElementById('staffUnlockPwdInput');
            const errEl = document.getElementById('staffUnlockPwdError');
            const confirmBtn = document.getElementById('modalConfirmBtn');
            const pwd = (pwdInp?.value || '').trim();
            if (confirmBtn) {
                confirmBtn.disabled = true;
                confirmBtn.textContent = 'Unlocking...';
            }
            const verified = await verifyDepartmentPassword(pwd);
            if (!verified) {
                if (confirmBtn) {
                    confirmBtn.disabled = false;
                    confirmBtn.textContent = modalConfirmText;
                }
                errEl?.classList.remove('hidden');
                pwdInp?.classList.add('border-rose-500', 'ring-2', 'ring-rose-500/20');
                pwdInp?.focus();
                pwdInp?.select();
                return false;
            }
            if (!alreadyUnlockedBoard) {
                await unlockStaffMode(null, false, { openPickerAfterIndex: true });
            }
            if (postUnlockCallback) {
                postUnlockCallback();
                return keepModalOpen ? false : true;
            }
            if (preferredTeacherId) {
                const target = state.teachers.find(t => t.id === preferredTeacherId);
                if (target && !target.hasPin) {
                    await performTeacherProfileSwitch(target);
                    showToast(`Unlocked ${target.name}'s board!`);
                    return true;
                }
                openProfilePickerModal({ fromUnlock: true, preselectTeacherId: preferredTeacherId });
                return false;
            }
            openProfilePickerModal({ fromUnlock: true, step: 'school' });
            return false;
        }
    });

    setTimeout(() => {
        const pwdInp = document.getElementById('staffUnlockPwdInput');
        pwdInp?.focus();
        pwdInp?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                document.getElementById('modalConfirmBtn')?.click();
            }
        });
        document.getElementById('resetGuestBoardBtn')?.addEventListener('click', () => {
            const seed = buildGuestLocalSeedData();
            state.teachers = seed.teachers;
            state.screens = seed.screens;
            state.activeTeacherId = 'local_guest';
            state.activeScreenId = seed.screens[0].id;
            saveGuestLocalCache();
            renderTeacherUI();
            renderScreenDropdown();
            loadActiveScreenToCanvas();
            closeModal();
            showToast('Local Board reset to default starter widgets.');
        });
    }, 20);
}


/* ==========================================================================
   ACTIVE TEACHER & SCREEN HELPERS
   ========================================================================== */
function getActiveTeacher() {
    return state.teachers.find(t => t.id === state.activeTeacherId) || state.teachers[0] || null;
}

function getTeacherScreens(teacherId) {
    return state.screens.filter(s => s.teacherId === teacherId);
}

function getActiveScreen() {
    const teacher = getActiveTeacher();
    if (!teacher) return null;
    const list = getTeacherScreens(teacher.id);
    return list.find(s => s.id === state.activeScreenId) || list[0] || null;
}

async function performTeacherProfileSwitch(target, { skipLoad = false } = {}) {
    if (!target) return;
    exitAllVideoFillBoards();
    closeWidgetSettingsPopover();
    if (!skipLoad && state.isStaffUnlocked) {
        await ensureTeacherBoardLoaded(target.id);
    }
    const freshTarget = state.teachers.find(t => t.id === target.id) || target;
    ensureTeacherAgendas(freshTarget);
    recordRecentTeacherId(freshTarget.id);
    state.activeTeacherId = freshTarget.id;
    const screens = getTeacherScreens(freshTarget.id);
    let createdMissing = false;
    if (screens.length === 0) {
        const created = createBoardScreen({
            teacherId: freshTarget.id,
            name: 'Daily Agenda Board',
            initialAgendaId: freshTarget.agendas[0]?.id
        });
        state.screens.push(created);
        state.activeScreenId = created.id;
        createdMissing = true;
    } else {
        state.activeScreenId = screens[0].id;
    }
    renderTeacherUI();
    renderScreenDropdown();
    loadActiveScreenToCanvas();
    if (createdMissing) {
        scheduleWorkspaceSave(false, [freshTarget.id]);
    } else if (state.isStaffUnlocked) {
        saveToLocalCache();
    }
}

function buildSchoolSelectFieldHtml(prefix, initialSchool = '') {
    const cleanInit = String(initialSchool || '').replace(/[\[\]]/g, '').trim();
    const known = getKnownSchools();
    if (cleanInit && !known.some(s => s.toLowerCase() === cleanInit.toLowerCase())) {
        known.push(cleanInit);
        known.sort((a, b) => a.localeCompare(b));
    }
    const startAsNew = known.length === 0;
    return `
        <div>
            <label for="${prefix}SchoolSelect" class="block font-bold text-slate-700 mb-1">School <span class="text-rose-600">*</span></label>
            <select id="${prefix}SchoolSelect" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none font-semibold text-slate-800 bg-white">
                <option value="">-- Select a school --</option>
                ${known.map(s => `<option value="${escapeHtml(s)}" ${cleanInit && cleanInit.toLowerCase() === s.toLowerCase() ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
                <option value="__new__" ${startAsNew ? 'selected' : ''}>+ Add a new school...</option>
            </select>
            <input id="${prefix}NewSchoolInput" type="text" placeholder="Enter new school name (e.g., Oakridge High)" autocomplete="off" class="${startAsNew ? '' : 'hidden '}w-full mt-1.5 px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none font-semibold text-slate-800" />
            <p id="${prefix}SchoolError" class="hidden text-[11px] font-bold text-rose-600 mt-1">Please select a school or enter a new school name.</p>
        </div>
    `;
}

function bindSchoolSelectField(prefix) {
    const sel = document.getElementById(`${prefix}SchoolSelect`);
    const newInp = document.getElementById(`${prefix}NewSchoolInput`);
    const errEl = document.getElementById(`${prefix}SchoolError`);
    if (!sel || !newInp) return;

    const syncVisibility = (focusNew = false) => {
        const isNew = sel.value === '__new__';
        newInp.classList.toggle('hidden', !isNew);
        errEl?.classList.add('hidden');
        if (isNew && focusNew) {
            newInp.focus();
        }
    };
    sel.addEventListener('change', () => syncVisibility(true));
    newInp.addEventListener('input', () => errEl?.classList.add('hidden'));
    syncVisibility(false);
}

function readSchoolFieldValue(prefix) {
    const sel = document.getElementById(`${prefix}SchoolSelect`);
    const newInp = document.getElementById(`${prefix}NewSchoolInput`);
    if (!sel) return '';
    const raw = sel.value === '__new__' ? (newInp?.value || '') : sel.value;
    return String(raw || '').replace(/[\[\]]/g, '').trim();
}

function openAddTeacherModal(defaultSchool = '') {
    document.getElementById('userDropdownMenu')?.classList.add('hidden');
    if (!state.isStaffUnlocked) {
        openStaffUnlockModal({
            keepModalOpen: true,
            postUnlockCallback: () => openAddTeacherModal(defaultSchool)
        });
        return;
    }

    const sessionUnlocked = hasSessionStaffLogin();
    const badgeColors = ['#0d9488', '#0284c7', '#7c3aed', '#d97706', '#e11d48', '#059669'];
    const initialSchool = (defaultSchool && defaultSchool !== '__ALL__' && defaultSchool !== UNASSIGNED_SCHOOL_LABEL)
        ? defaultSchool
        : (state.selectedSchool && state.selectedSchool !== '__ALL__' && state.selectedSchool !== UNASSIGNED_SCHOOL_LABEL ? state.selectedSchool : '');

    openModal({
        title: 'Add Teacher Profile',
        confirmText: 'Create Profile',
        bodyHtml: `
            <div class="space-y-3 text-xs">
                ${buildSchoolSelectFieldHtml('newTeacher', initialSchool)}
                <div>
                    <label for="newTeacherNameInput" class="block font-bold text-slate-700 mb-1">Teacher Name <span class="text-rose-600">*</span></label>
                    <input id="newTeacherNameInput" type="text" placeholder="e.g., Ms. Alvarez" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none font-semibold text-slate-800" />
                </div>
                <div>
                    <label for="newTeacherSubjectInput" class="block font-bold text-slate-700 mb-1">Subject / Course</label>
                    <input id="newTeacherSubjectInput" type="text" placeholder="e.g., Chemistry, Physics, AP Bio" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none font-semibold text-slate-800" />
                </div>
                <div>
                    <div class="flex items-center justify-between mb-1">
                        <label for="newTeacherPinInput" class="font-bold text-slate-700">Profile PIN (Optional)</label>
                        <span class="text-[10px] font-semibold text-slate-400">4–12 digits to protect profile</span>
                    </div>
                    <input id="newTeacherPinInput" type="password" inputmode="numeric" maxlength="12" placeholder="Leave blank for no PIN" autocomplete="new-password" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none font-bold tracking-widest" />
                </div>
                <div class="pt-2 border-t border-slate-100">
                    ${sessionUnlocked ? `
                        <div id="newTeacherSessionUnlockedBadge" class="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800">
                            <i data-lucide="check" class="w-3.5 h-3.5 text-emerald-600 shrink-0"></i>
                            <span>Department session unlocked — no password re-entry needed.</span>
                        </div>
                    ` : `
                        <label for="newTeacherPwdInput" class="block font-bold text-slate-700 mb-1">Department Password</label>
                        <input id="newTeacherPwdInput" type="password" placeholder="Enter department password" autocomplete="off" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none" />
                        <p class="text-[10px] text-slate-500 mt-1">Enter once to unlock profile-adding features for this session.</p>
                    `}
                    <p id="newTeacherFormError" class="hidden text-[11px] font-bold text-rose-600 mt-1"></p>
                </div>
            </div>
        `,
        onConfirm: async () => {
            const nameInp = document.getElementById('newTeacherNameInput');
            const pinInp = document.getElementById('newTeacherPinInput');
            const pwdInp = document.getElementById('newTeacherPwdInput');
            const errEl = document.getElementById('newTeacherFormError');
            const schoolErr = document.getElementById('newTeacherSchoolError');

            const chosenSchool = readSchoolFieldValue('newTeacher');
            if (!chosenSchool) {
                schoolErr?.classList.remove('hidden');
                const sel = document.getElementById('newTeacherSchoolSelect');
                if (sel?.value === '__new__') {
                    document.getElementById('newTeacherNewSchoolInput')?.focus();
                } else {
                    sel?.focus();
                }
                return false;
            }

            const name = (nameInp?.value || '').trim();
            const pin = (pinInp?.value || '').trim();
            const pwd = (pwdInp?.value || '').trim();

            if (!name) {
                if (errEl) {
                    errEl.textContent = 'Please enter a teacher name.';
                    errEl.classList.remove('hidden');
                }
                nameInp?.focus();
                return false;
            }

            if (pin && !/^\d{4,12}$/.test(pin)) {
                if (errEl) {
                    errEl.textContent = 'Profile PIN must be 4–12 digits (numbers only).';
                    errEl.classList.remove('hidden');
                }
                pinInp?.focus();
                pinInp?.select();
                return false;
            }

            if (!hasSessionStaffLogin() && !(await verifyDepartmentPassword(pwd))) {
                if (errEl) {
                    errEl.textContent = 'Incorrect department password.';
                    errEl.classList.remove('hidden');
                }
                pwdInp?.classList.add('border-rose-500', 'ring-2', 'ring-rose-500/20');
                pwdInp?.focus();
                pwdInp?.select();
                return false;
            }

            const subject = document.getElementById('newTeacherSubjectInput')?.value.trim() || 'Science';
            const color = badgeColors[state.teachers.length % badgeColors.length];
            const newTeacherId = uid('prof');
            const initialAgendas = buildDefaultTeacherAgendas(name, subject);
            const newScreenId = uid('screen');

            if (pin) state.pinChanges[newTeacherId] = pin;
            state.teachers.push({
                id: newTeacherId,
                name,
                school: chosenSchool,
                subject,
                hasPin: Boolean(pin),
                revision: 0,
                historyCount: 0,
                agendaHistory: [],
                color,
                rosters: {
                    '1st Period': ['Student 1', 'Student 2', 'Student 3', 'Student 4']
                },
                agendas: initialAgendas
            });

            state.screens.push(createBoardScreen({
                id: newScreenId,
                teacherId: newTeacherId,
                name: `${name}'s Board`,
                initialAgendaId: initialAgendas[0]?.id
            }));

            saveSelectedSchool(chosenSchool);
            state.activeTeacherId = newTeacherId;
            state.activeScreenId = newScreenId;
            state.loadedTeacherIds.add(newTeacherId);
            recordRecentTeacherId(newTeacherId);
            renderTeacherUI();
            renderScreenDropdown();
            loadActiveScreenToCanvas();
            scheduleWorkspaceSave(false, [newTeacherId]);
            showToast(`Created profile for ${name} (${chosenSchool})${pin ? ' — PIN protected' : ''}!`);
        }
    });
    setTimeout(() => {
        bindSchoolSelectField('newTeacher');
        const sel = document.getElementById('newTeacherSchoolSelect');
        if (sel?.value === '__new__') {
            document.getElementById('newTeacherNewSchoolInput')?.focus();
        } else if (sel && !sel.value) {
            sel.focus();
        } else {
            document.getElementById('newTeacherNameInput')?.focus();
        }
    }, 20);
}

function openEditTeacherModal(targetId) {
    if (!state.isStaffUnlocked) {
        openStaffUnlockModal();
        return;
    }
    if (!hasSessionStaffLogin()) {
        openStaffUnlockModal({
            title: 'Verify Department Password',
            confirmText: 'Verify & Edit',
            keepModalOpen: true,
            message: 'Enter the science department password once to unlock profile editing and management for this session.',
            postUnlockCallback: () => openEditTeacherModal(targetId)
        });
        return;
    }
    const targetTeacher = state.teachers.find(t => t.id === targetId);
    if (!targetTeacher) return;

    document.getElementById('userDropdownMenu')?.classList.add('hidden');
    const canDeleteProfiles = state.teachers.length > 1;
    const currentPin = targetTeacher.hasPin ? 'set' : '';
    openModal({
        title: `Edit Profile — ${targetTeacher.name}`,
        confirmText: 'Save Changes',
        bodyHtml: `
            <div class="space-y-3.5 text-xs">
                ${buildSchoolSelectFieldHtml('editTeacher', targetTeacher.school || '')}
                <div>
                    <label for="editTeacherNameInput" class="block font-bold text-slate-700 mb-1">Profile Name</label>
                    <input id="editTeacherNameInput" type="text" value="${escapeHtml(targetTeacher.name)}" placeholder="e.g., Mr. Huang" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none font-semibold text-slate-800" />
                    <p id="editTeacherNameError" class="hidden text-[11px] font-bold text-rose-600 mt-1">Please enter a profile name.</p>
                </div>
                <div>
                    <label for="editTeacherSubjectInput" class="block font-bold text-slate-700 mb-1">Subject / Course</label>
                    <input id="editTeacherSubjectInput" type="text" value="${escapeHtml(targetTeacher.subject || '')}" placeholder="e.g., Biology, Chemistry, Physics" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none font-semibold text-slate-800" />
                </div>
                <div>
                    <div class="flex items-center justify-between mb-1">
                        <label for="editTeacherPinInput" class="font-bold text-slate-700">Profile PIN (Optional)</label>
                        <span class="text-[10px] font-semibold text-slate-400">${currentPin ? 'PIN active — leave blank to keep it' : '4–12 digits to lock switching'}</span>
                    </div>
                    <input id="editTeacherPinInput" type="password" inputmode="numeric" maxlength="12" value="" placeholder="${currentPin ? 'Enter a new PIN to change it' : 'Leave blank for no PIN'}" autocomplete="new-password" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none font-bold tracking-widest text-slate-800" />
                    ${currentPin ? `
                        <label class="flex items-center gap-1.5 mt-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer"><input id="removeTeacherPinCheckbox" type="checkbox" class="accent-rose-600" /> Remove PIN</label>
                        <div id="editTeacherPinAuthWrap" class="hidden mt-2 p-2.5 rounded-xl bg-amber-50/80 border border-amber-200 space-y-1.5">
                            <label for="editTeacherPinAuthInput" class="block text-[11px] font-bold text-amber-900">Current PIN or Admin Password (required to change/remove PIN)</label>
                            <input id="editTeacherPinAuthInput" type="password" placeholder="Enter current PIN or admin password" autocomplete="off" class="w-full px-2.5 py-1.5 rounded-lg bg-white border border-amber-200 focus:border-teal-500 outline-none text-xs font-bold text-slate-800" />
                            <p id="editTeacherPinAuthError" class="hidden text-[11px] font-bold text-rose-600">Incorrect current PIN or admin password.</p>
                        </div>
                    ` : ''}
                    <p id="editTeacherPinError" class="hidden text-[11px] font-bold text-rose-600 mt-1">PIN must be 4–12 digits (numbers only).</p>
                </div>
                ${canDeleteProfiles ? `
                    <div class="pt-3 border-t border-slate-100">
                        <div class="flex items-center justify-between gap-2">
                            <div>
                                <div class="font-bold text-rose-700">Delete Profile</div>
                                <div class="text-[10px] text-slate-500">Requires admin deletion password</div>
                            </div>
                            <button type="button" id="revealDeleteTeacherBoxBtn" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold transition">
                                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                                <span>Delete...</span>
                            </button>
                        </div>
                        <div id="deleteTeacherConfirmBox" class="hidden mt-2.5 p-3 rounded-xl bg-rose-50/70 border border-rose-200 space-y-2">
                            <p class="text-[11px] text-rose-900">Enter the <strong>admin deletion password</strong> to permanently remove <strong>${escapeHtml(targetTeacher.name)}</strong> and all saved screens:</p>
                            <div class="flex items-center gap-1.5">
                                <input id="deleteTeacherPwdInput" type="password" placeholder="Admin deletion password" autocomplete="off" class="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white border border-rose-200 focus:border-rose-500 outline-none text-xs" />
                                <button type="button" id="confirmDeleteTeacherBtn" class="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-extrabold shrink-0 transition">Remove</button>
                            </div>
                            <p id="deleteTeacherPwdError" class="hidden text-[11px] font-bold text-rose-600">Incorrect admin password. Profile was not removed.</p>
                        </div>
                    </div>
                ` : ''}
            </div>
        `,
        onConfirm: async () => {
            const nameInp = document.getElementById('editTeacherNameInput');
            const subjInp = document.getElementById('editTeacherSubjectInput');
            const pinInp = document.getElementById('editTeacherPinInput');
            const schoolErr = document.getElementById('editTeacherSchoolError');
            const nameErr = document.getElementById('editTeacherNameError');
            const pinErr = document.getElementById('editTeacherPinError');

            const nextSchool = readSchoolFieldValue('editTeacher');
            if (!nextSchool) {
                schoolErr?.classList.remove('hidden');
                const sel = document.getElementById('editTeacherSchoolSelect');
                if (sel?.value === '__new__') {
                    document.getElementById('editTeacherNewSchoolInput')?.focus();
                } else {
                    sel?.focus();
                }
                return false;
            }

            const nextName = (nameInp?.value || '').trim();
            if (!nextName) {
                nameErr?.classList.remove('hidden');
                nameInp?.focus();
                return false;
            }
            const nextPin = (pinInp?.value || '').trim();
            if (nextPin && !/^\d{4,12}$/.test(nextPin)) {
                pinErr?.classList.remove('hidden');
                pinInp?.focus();
                pinInp?.select();
                return false;
            }
            const nextSubject = (subjInp?.value || '').trim() || 'Science';
            const removePin = Boolean(
                document.getElementById('removeTeacherPinCheckbox')?.checked);

            let verifiedPinAuth = '';
            if (targetTeacher.hasPin && (removePin || nextPin)) {
                const pinAuthInp = document.getElementById('editTeacherPinAuthInput');
                const pinAuthErr = document.getElementById('editTeacherPinAuthError');
                verifiedPinAuth = (pinAuthInp?.value || '').trim();
                if (!verifiedPinAuth) {
                    if (pinAuthErr) {
                        pinAuthErr.textContent = 'Enter the current PIN or admin password to change/remove PIN.';
                        pinAuthErr.classList.remove('hidden');
                    }
                    pinAuthInp?.classList.add('border-rose-500', 'ring-2', 'ring-rose-500/20');
                    pinAuthInp?.focus();
                    return false;
                }
                let pinAuthOk = false;
                try {
                    const res = await apiRequest('verifyPin', {
                        teacherId: targetId,
                        pin: verifiedPinAuth
                    });
                    pinAuthOk = res.ok === true;
                } catch (err) {
                    if (err && err.data && err.data.ok === false && !err.data.code) {
                        pinAuthOk = false;
                    } else {
                        if (pinAuthErr) {
                            pinAuthErr.textContent = err.message || 'Could not verify current PIN.';
                            pinAuthErr.classList.remove('hidden');
                        }
                        pinAuthInp?.classList.add('border-rose-500', 'ring-2', 'ring-rose-500/20');
                        pinAuthInp?.focus();
                        return false;
                    }
                }
                if (!pinAuthOk) {
                    if (pinAuthErr) {
                        pinAuthErr.textContent = 'Incorrect current PIN or admin password.';
                        pinAuthErr.classList.remove('hidden');
                    }
                    pinAuthInp?.classList.add('border-rose-500', 'ring-2', 'ring-rose-500/20');
                    pinAuthInp?.focus();
                    pinAuthInp?.select();
                    return false;
                }
            }

            await ensureTeacherBoardLoaded(targetId);
            const liveTeacher = state.teachers.find(t => t.id === targetId) || targetTeacher;
            liveTeacher.school = nextSchool;
            liveTeacher.name = nextName;
            liveTeacher.subject = nextSubject;
            if (removePin) {
                state.pinChanges[targetId] = '';
                if (verifiedPinAuth) state.pinAuths[targetId] = verifiedPinAuth;
                liveTeacher.hasPin = false;
            } else if (nextPin) {
                state.pinChanges[targetId] = nextPin;
                if (verifiedPinAuth) state.pinAuths[targetId] = verifiedPinAuth;
                liveTeacher.hasPin = true;
            }
            if (state.activeTeacherId === targetId) {
                saveSelectedSchool(nextSchool);
            }
            markTeachersDirty([targetId]);
            saveToLocalCache();
            renderTeacherUI();
            renderScreenDropdown();
            if (state.activeTeacherId === targetId) {
                refreshTeacherAgendaWidgets(targetId);
            }
            await pushToAppsScript(false);
            showToast(`Updated profile for ${nextName} (${nextSchool})${liveTeacher.hasPin ? ' — PIN set' : ''}.`);
        }
    });

    setTimeout(() => {
        bindSchoolSelectField('editTeacher');
        const nameInp = document.getElementById('editTeacherNameInput');
        nameInp?.focus();
        nameInp?.select();

        const handleEnterSave = (ev) => {
            if (ev.key === 'Enter') {
                ev.preventDefault();
                document.getElementById('modalConfirmBtn')?.click();
            }
        };
        nameInp?.addEventListener('keydown', handleEnterSave);
        document.getElementById('editTeacherSubjectInput')?.addEventListener('keydown', handleEnterSave);

        const editPinInp = document.getElementById('editTeacherPinInput');
        const removePinChk = document.getElementById('removeTeacherPinCheckbox');
        const pinAuthWrap = document.getElementById('editTeacherPinAuthWrap');
        const pinAuthInp = document.getElementById('editTeacherPinAuthInput');
        const pinAuthErr = document.getElementById('editTeacherPinAuthError');
        const syncPinAuthVisibility = () => {
            if (!pinAuthWrap) return;
            const changingPin = Boolean((editPinInp?.value || '').trim() || removePinChk?.checked);
            pinAuthWrap.classList.toggle('hidden', !changingPin);
            if (!changingPin) {
                pinAuthErr?.classList.add('hidden');
                pinAuthInp?.classList.remove('border-rose-500', 'ring-2', 'ring-rose-500/20');
            }
        };
        editPinInp?.addEventListener('input', syncPinAuthVisibility);
        removePinChk?.addEventListener('change', syncPinAuthVisibility);
        pinAuthInp?.addEventListener('input', () => {
            pinAuthErr?.classList.add('hidden');
            pinAuthInp.classList.remove('border-rose-500', 'ring-2', 'ring-rose-500/20');
        });
        pinAuthInp?.addEventListener('keydown', handleEnterSave);

        const revealBtn = document.getElementById('revealDeleteTeacherBoxBtn');
        const deleteBox = document.getElementById('deleteTeacherConfirmBox');
        const delInp = document.getElementById('deleteTeacherPwdInput');
        const confirmDelBtn = document.getElementById('confirmDeleteTeacherBtn');

        revealBtn?.addEventListener('click', () => {
            deleteBox?.classList.toggle('hidden');
            if (deleteBox && !deleteBox.classList.contains('hidden')) {
                delInp?.focus();
            }
        });

        const executeProfileDelete = async () => {
            const pwdVal = (delInp?.value || '').trim();
            try {
                await apiRequest('deleteTeacher', {
                    teacherId: targetId, adminPassword: pwdVal
                });
            } catch (err) {
                const errEl = document.getElementById('deleteTeacherPwdError');
                if (errEl) {
                    errEl.textContent = err.code === 'BAD_PASSWORD'
                        ? 'Incorrect admin password. Profile was not removed.'
                        : (err.message || 'Could not delete profile while offline.');
                    errEl.classList.remove('hidden');
                }
                delInp?.classList.add('border-rose-500', 'ring-2', 'ring-rose-500/20');
                delInp?.focus();
                delInp?.select();
                return;
            }
            state.dirtyTeacherIds.delete(targetId);
            state.loadedTeacherIds.delete(targetId);
            state.recentTeacherIds = (state.recentTeacherIds || []).filter(id => id !== targetId);
            try { localStorage.setItem(RECENT_TEACHERS_KEY, JSON.stringify(state.recentTeacherIds)); } catch (_) {}
            delete state.pinChanges[targetId];
            delete state.pinAuths[targetId];

            state.teachers = state.teachers.filter(t => t.id !== targetId);
            state.screens = state.screens.filter(s => s.teacherId !== targetId);
            if (state.defaultStartupTeacherId === targetId) {
                setDefaultStartupTeacherId('');
            }
            if (state.activeTeacherId === targetId) {
                state.activeTeacherId = state.teachers[0]?.id || null;
                if (state.activeTeacherId) {
                    await ensureTeacherBoardLoaded(state.activeTeacherId);
                }
                const nextScreens = getTeacherScreens(state.activeTeacherId);
                state.activeScreenId = nextScreens[0]?.id || null;
            }
            closeModal();
            saveToLocalCache();
            renderTeacherUI();
            renderScreenDropdown();
            loadActiveScreenToCanvas();
            showToast(`Removed ${targetTeacher.name}.`);
        };

        confirmDelBtn?.addEventListener('click', executeProfileDelete);
        delInp?.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') {
                ev.preventDefault();
                executeProfileDelete();
            }
        });
    }, 20);
}

function openProfilePickerModal({ fromUnlock = false, preselectTeacherId = null, step = null, initialSchool = null } = {}) {
    if (!state.isStaffUnlocked) {
        openStaffUnlockModal({ preferredTeacherId: preselectTeacherId || '' });
        return;
    }

    let schoolSearchQuery = '';
    let searchQuery = '';
    let selectedSubject = 'All';
    let currentSchool = initialSchool !== null
        ? initialSchool
        : (state.selectedSchool || getActiveTeacher()?.school || '');

    const renderPinStep = (target) => {
        if (!target) return;
        const needsSessionPwd = !hasSessionStaffLogin();
        const needsPin = Boolean(target.hasPin && target.id !== state.activeTeacherId);
        const defaultChecked = state.defaultStartupTeacherId === target.id ||
            (fromUnlock && !state.defaultStartupTeacherId);

        const stepTitle = needsSessionPwd && needsPin
            ? `Verify Password & PIN — ${target.name}`
            : (needsSessionPwd
                ? `Department Login — ${target.name}`
                : (needsPin ? `Enter PIN — ${target.name}` : `Open Profile — ${target.name}`));
        const stepSubtitle = needsSessionPwd
            ? 'Enter department password once to unlock profile loading & adding for this session'
            : (needsPin ? 'PIN required to unlock this profile' : 'Ready to open classroom board');

        openModal({
            title: stepTitle,
            showFooter: false,
            wide: false,
            bodyHtml: `
                <div class="space-y-3.5 text-xs">
                    <div class="flex items-center justify-between gap-2">
                        <button type="button" id="pickerBackToGridBtn" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold transition">
                            <i data-lucide="arrow-left" class="w-3.5 h-3.5"></i>
                            <span>All Profiles</span>
                        </button>
                        <span class="text-[11px] font-bold text-slate-500 truncate">${escapeHtml(target.school ? `${target.school} · ${target.subject || 'Science'}` : (target.subject || 'Science'))}</span>
                    </div>

                    <div class="flex items-center gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                        <span class="w-10 h-10 rounded-full text-white font-extrabold text-sm flex items-center justify-center shrink-0" style="background-color: ${target.color || '#0d9488'}">${getInitials(target.name)}</span>
                        <div class="min-w-0 flex-1">
                            <div class="text-sm font-extrabold text-slate-900 truncate">${escapeHtml(target.name)}</div>
                            <div class="text-[11px] text-slate-500 truncate">${stepSubtitle}</div>
                        </div>
                    </div>

                    ${needsSessionPwd ? `
                        <div id="pickerDeptPwdBox" class="space-y-1.5">
                            <label for="pickerDeptPwdInput" class="block font-bold text-slate-700">Department Password</label>
                            <input id="pickerDeptPwdInput" type="password" placeholder="Enter department password" autocomplete="off" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none text-slate-900" />
                            <p id="pickerDeptPwdError" class="hidden text-[11px] font-bold text-rose-600">Incorrect department password.</p>
                        </div>
                    ` : ''}

                    ${needsPin ? `
                        <div class="space-y-2.5">
                            <input id="pickerPinInput" type="password" inputmode="numeric" maxlength="12" placeholder="Enter PIN" autocomplete="off" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 outline-none tracking-widest font-extrabold text-center text-base text-slate-900" />
                            <p id="pickerPinError" class="hidden text-[11px] font-bold text-rose-600 text-center">Incorrect PIN. Try again or ask an admin to reset.</p>
                            <div class="pin-keypad-grid">
                                ${['1','2','3','4','5','6','7','8','9','Clear','0','⌫'].map(k => `
                                    <button type="button" data-pin-key="${k}" class="pin-keypad-btn">${k}</button>
                                `).join('')}
                            </div>
                        </div>
                    ` : ''}

                    <label class="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-teal-50/90 border border-teal-200/80 cursor-pointer text-xs font-bold text-teal-900">
                        <input id="pickerSetDefaultCheckbox" type="checkbox" ${defaultChecked ? 'checked' : ''} class="accent-teal-600" />
                        <span>Set as Default Startup Profile on this computer</span>
                    </label>

                    <div class="flex items-center justify-end gap-2 pt-1">
                        <button type="button" id="pickerCancelBtn" class="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 font-bold text-slate-700 transition">Cancel</button>
                        <button type="button" id="pickerConfirmOpenBtn" class="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-extrabold shadow-xs transition">Open Board</button>
                    </div>
                </div>
            `
        });

        setTimeout(() => {
            const deptPwdInp = document.getElementById('pickerDeptPwdInput');
            const deptErrEl = document.getElementById('pickerDeptPwdError');
            const pinInp = document.getElementById('pickerPinInput');
            const errEl = document.getElementById('pickerPinError');
            const openBtn = document.getElementById('pickerConfirmOpenBtn');
            const defaultChk = document.getElementById('pickerSetDefaultCheckbox');

            document.getElementById('pickerBackToGridBtn')?.addEventListener('click', renderGridStep);
            document.getElementById('pickerCancelBtn')?.addEventListener('click', closeModal);

            if (deptPwdInp) {
                deptPwdInp.focus();
                deptPwdInp.addEventListener('input', () => {
                    deptErrEl?.classList.add('hidden');
                    deptPwdInp.classList.remove('border-rose-500', 'ring-2', 'ring-rose-500/20');
                });
                deptPwdInp.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        if (pinInp && !pinInp.value.trim()) {
                            pinInp.focus();
                        } else {
                            openBtn?.click();
                        }
                    }
                });
            }

            if (pinInp) {
                if (!deptPwdInp) pinInp.focus();
                document.querySelectorAll('[data-pin-key]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const key = btn.getAttribute('data-pin-key');
                        errEl?.classList.add('hidden');
                        pinInp.classList.remove('border-rose-500', 'ring-2', 'ring-rose-500/20');
                        if (key === 'Clear') {
                            pinInp.value = '';
                        } else if (key === '⌫') {
                            pinInp.value = pinInp.value.slice(0, -1);
                        } else if (pinInp.value.length < 12) {
                            pinInp.value += key;
                        }
                        pinInp.focus();
                    });
                });
                pinInp.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        openBtn?.click();
                    }
                });
            }

            openBtn?.addEventListener('click', async () => {
                if (!hasSessionStaffLogin() && deptPwdInp) {
                    const pwd = (deptPwdInp.value || '').trim();
                    openBtn.disabled = true;
                    openBtn.textContent = 'Checking...';
                    const okPwd = await verifyDepartmentPassword(pwd);
                    if (!okPwd) {
                        openBtn.disabled = false;
                        openBtn.textContent = 'Open Board';
                        deptErrEl?.classList.remove('hidden');
                        deptPwdInp.classList.add('border-rose-500', 'ring-2', 'ring-rose-500/20');
                        deptPwdInp.focus();
                        deptPwdInp.select();
                        return;
                    }
                    document.getElementById('pickerDeptPwdBox')?.classList.add('hidden');
                }

                if (needsPin && pinInp) {
                    const entered = (pinInp.value || '').trim();
                    openBtn.disabled = true;
                    openBtn.textContent = 'Checking...';
                    let isValid = false;
                    try {
                        const result = await apiRequest('verifyPin', {
                            teacherId: target.id, pin: entered
                        });
                        isValid = result.ok === true;
                    } catch (err) {
                        if (err && err.data && err.data.ok === false && !err.data.code) {
                            isValid = false;
                        } else {
                            openBtn.disabled = false;
                            openBtn.textContent = 'Open Board';
                            showToast(err?.code === 'RATE_LIMITED' ? err.message : 'Could not verify PIN while offline. Try again when connected.');
                            return;
                        }
                    }
                    if (!isValid) {
                        openBtn.disabled = false;
                        openBtn.textContent = 'Open Board';
                        errEl?.classList.remove('hidden');
                        pinInp.classList.add('border-rose-500', 'ring-2', 'ring-rose-500/20');
                        pinInp.focus();
                        pinInp.select();
                        return;
                    }
                }

                if (openBtn) {
                    openBtn.disabled = true;
                    openBtn.textContent = 'Loading Board...';
                }
                if (target.school) {
                    saveSelectedSchool(target.school);
                }
                if (defaultChk?.checked) {
                    setDefaultStartupTeacherId(target.id);
                } else if (state.defaultStartupTeacherId === target.id) {
                    setDefaultStartupTeacherId('');
                }
                await performTeacherProfileSwitch(target);
                closeModal();
                showToast(`Switched to ${target.name}${defaultChk?.checked ? ' (Default Startup)' : ''}`);
            });
        }, 20);
    };

    const renderSchoolStep = () => {
        const schools = getSelectableSchools();
        const sq = schoolSearchQuery.trim().toLowerCase();
        const filteredSchools = schools.filter(s => !sq || s.toLowerCase().includes(sq));

        const sessionLockedBanner = !hasSessionStaffLogin() ? `
            <div class="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                Session locked — select a profile or click Add Teacher and enter the department password once to unlock for this session.
            </div>
        ` : '';

        openModal({
            title: 'Select Your School',
            showFooter: false,
            wide: true,
            bodyHtml: `
                <div class="space-y-3 text-xs">
                    ${sessionLockedBanner}
                    <div class="flex flex-wrap items-center gap-2">
                        <div class="relative flex-1 min-w-[180px]">
                            <input id="schoolPickerSearchInput" type="text" value="${escapeHtml(schoolSearchQuery)}" placeholder="Search school name..." autocomplete="off" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none text-xs font-semibold text-slate-800" />
                        </div>
                        <button type="button" id="pickerAllSchoolsBtn" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 text-xs font-bold transition">
                            All Schools (${state.teachers.length})
                        </button>
                        <button type="button" id="pickerSchoolAddTeacherBtn" class="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-extrabold transition shadow-xs">
                            <i data-lucide="user-plus" class="w-3.5 h-3.5"></i>
                            <span>Add Teacher</span>
                        </button>
                    </div>

                    <div id="schoolPickerGrid" class="profile-picker-grid">
                        ${filteredSchools.length === 0 ? `
                            <div class="p-4 text-center text-slate-400 font-semibold">No matching schools found. Click "+ Add Teacher" to add a new school.</div>
                        ` : filteredSchools.map(schoolName => {
                            const count = state.teachers.filter(t => isTeacherInSchool(t, schoolName)).length;
                            const isCurrent = state.selectedSchool && state.selectedSchool.toLowerCase() === schoolName.toLowerCase();
                            return `
                                <button type="button" data-select-school="${escapeHtml(schoolName)}" class="school-picker-card ${isCurrent ? 'is-active' : ''}">
                                    <div class="flex items-center gap-2.5 min-w-0 flex-1">
                                        <span class="w-9 h-9 rounded-xl ${isCurrent ? 'bg-teal-600 text-white' : 'bg-sky-50 text-sky-700 border border-sky-200/80'} flex items-center justify-center shrink-0">
                                            <i data-lucide="building-2" class="w-4 h-4"></i>
                                        </span>
                                        <div class="min-w-0">
                                            <div class="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 truncate">
                                                <span class="truncate">${escapeHtml(schoolName)}</span>
                                                ${isCurrent ? '<span class="text-[9px] font-extrabold px-1.5 py-0.2 rounded-full bg-teal-100 text-teal-800 shrink-0">THIS ROOM</span>' : ''}
                                            </div>
                                            <div class="text-[11px] text-slate-500">${count} ${count === 1 ? 'profile' : 'profiles'}</div>
                                        </div>
                                    </div>
                                    <i data-lucide="chevron-right" class="w-4 h-4 text-slate-400 shrink-0"></i>
                                </button>
                            `;
                        }).join('')}
                    </div>
                </div>
            `
        });

        setTimeout(() => {
            const searchInp = document.getElementById('schoolPickerSearchInput');
            if (searchInp && window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
                searchInp.focus();
                const len = searchInp.value.length;
                searchInp.setSelectionRange(len, len);
            }
            searchInp?.addEventListener('input', (e) => {
                schoolSearchQuery = e.target.value;
                renderSchoolStep();
            });
            document.getElementById('pickerAllSchoolsBtn')?.addEventListener('click', () => {
                currentSchool = '__ALL__';
                searchQuery = '';
                selectedSubject = 'All';
                renderGridStep();
            });
            document.getElementById('pickerSchoolAddTeacherBtn')?.addEventListener('click', () => {
                openAddTeacherModal('');
            });
            document.querySelectorAll('[data-select-school]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const chosen = btn.getAttribute('data-select-school') || '';
                    currentSchool = chosen;
                    if (chosen && chosen !== UNASSIGNED_SCHOOL_LABEL) {
                        saveSelectedSchool(chosen);
                    }
                    searchQuery = '';
                    selectedSubject = 'All';
                    renderGridStep();
                });
            });
        }, 20);
    };

    const renderGridStep = () => {
        const schoolTeachers = state.teachers.filter(t => isTeacherInSchool(t, currentSchool));

        const subjectSet = new Set();
        schoolTeachers.forEach(t => {
            if (!isStaffProfile(t)) {
                const subj = String(t.subject || 'Science').split(',')[0].trim() || 'Science';
                subjectSet.add(subj);
            }
        });
        const subjects = ['All', ...Array.from(subjectSet).sort((a, b) => a.localeCompare(b))];
        if (!subjects.includes(selectedSubject)) selectedSubject = 'All';

        const recentList = (state.recentTeacherIds || [])
            .map(id => state.teachers.find(t => t.id === id))
            .filter(rt => rt && isTeacherInSchool(rt, currentSchool))
            .slice(0, 4);

        const q = searchQuery.trim().toLowerCase();
        const filtered = schoolTeachers
            .filter(t => {
                const subj = String(t.subject || 'Science');
                if (selectedSubject !== 'All') {
                    const primarySubj = subj.split(',')[0].trim();
                    if (primarySubj !== selectedSubject) return false;
                }
                if (q) {
                    const haystack = `${t.name} ${t.school || ''} ${subj}`.toLowerCase();
                    if (!haystack.includes(q)) return false;
                }
                return true;
            })
            .slice()
            .sort((a, b) => {
                const sa = isStaffProfile(a) ? 0 : 1;
                const sb = isStaffProfile(b) ? 0 : 1;
                if (sa !== sb) return sa - sb;
                return String(a.name || '').localeCompare(String(b.name || ''));
            });

        const modalHeading = currentSchool === '__ALL__' || !currentSchool
            ? `All Teacher Profiles (${schoolTeachers.length})`
            : `Teacher Profiles — ${currentSchool}`;

        const sessionLockedBanner = !hasSessionStaffLogin() ? `
            <div class="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                Session locked — select a profile or click Add Teacher and enter the department password once to unlock for this session.
            </div>
        ` : '';

        openModal({
            title: modalHeading,
            showFooter: false,
            wide: true,
            bodyHtml: `
                <div class="space-y-3 text-xs">
                    ${sessionLockedBanner}
                    <div class="flex flex-wrap items-center gap-2">
                        <button type="button" id="profilePickerChangeSchoolBtn" class="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 text-xs font-bold transition shrink-0" title="Switch School">
                            <i data-lucide="arrow-left" class="w-3.5 h-3.5"></i>
                            <span>Schools</span>
                        </button>
                        <div class="relative flex-1 min-w-[160px]">
                            <input id="profilePickerSearchInput" type="text" value="${escapeHtml(searchQuery)}" placeholder="Search teacher name or subject..." autocomplete="off" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none text-xs font-semibold text-slate-800" />
                        </div>
                        <button type="button" id="profilePickerAddBtn" class="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-extrabold transition shadow-xs shrink-0">
                            <i data-lucide="user-plus" class="w-3.5 h-3.5"></i>
                            <span>Add Teacher</span>
                        </button>
                    </div>

                    ${subjects.length > 2 ? `
                        <div class="profile-filter-strip">
                            ${subjects.map(subj => `
                                <button type="button" data-picker-subject="${escapeHtml(subj)}" class="profile-filter-pill ${selectedSubject === subj ? 'is-active' : ''}">${escapeHtml(subj)}</button>
                            `).join('')}
                        </div>
                    ` : ''}

                    ${(!q && selectedSubject === 'All' && recentList.length > 0) ? `
                        <div class="space-y-1.5">
                            <div class="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Recently Used on This Computer</div>
                            <div class="flex flex-wrap items-center gap-1.5">
                                ${recentList.map(rt => `
                                    <button type="button" data-picker-select="${escapeHtml(rt.id)}" class="profile-recent-chip">
                                        <span class="w-5 h-5 rounded-full text-white font-bold text-[10px] flex items-center justify-center shrink-0" style="background-color: ${rt.color || '#0d9488'}">${getInitials(rt.name)}</span>
                                        <span>${escapeHtml(rt.name)}</span>
                                        ${rt.hasPin ? '<i data-lucide="lock" class="w-3 h-3 text-amber-600"></i>' : ''}
                                    </button>
                                `).join('')}
                            </div>
                        </div>
                    ` : ''}

                    <div id="profilePickerGrid" class="profile-picker-grid">
                        ${filtered.length === 0 ? `
                            <div class="p-4 text-center text-slate-400 font-semibold">No matching teacher profiles in this school.</div>
                        ` : filtered.map(t => {
                            const isActive = t.id === state.activeTeacherId;
                            const isPinned = t.id === state.defaultStartupTeacherId;
                            const subLine = (currentSchool === '__ALL__' || !currentSchool) && t.school
                                ? `${t.school} · ${t.subject || 'Science'}`
                                : (t.subject || 'Science');
                            return `
                                <div data-picker-select="${escapeHtml(t.id)}" class="profile-picker-card ${isActive ? 'is-active' : ''}">
                                    <div class="flex items-center gap-2.5 min-w-0 flex-1">
                                        <span class="w-9 h-9 rounded-full text-white font-extrabold text-xs flex items-center justify-center shrink-0" style="background-color: ${t.color || '#0d9488'}">${getInitials(t.name)}</span>
                                        <div class="min-w-0">
                                            <div class="flex items-center gap-1 text-xs font-extrabold text-slate-900 truncate">
                                                <span class="truncate">${escapeHtml(t.name)}</span>
                                                ${t.hasPin ? '<i data-lucide="lock" class="w-3 h-3 text-amber-600 shrink-0" title="PIN Protected"></i>' : ''}
                                                ${isPinned ? '<span class="text-[9px] font-extrabold px-1.5 py-0.2 rounded-full bg-emerald-100 text-emerald-800 shrink-0">DEFAULT</span>' : ''}
                                            </div>
                                            <div class="text-[11px] text-slate-500 truncate">${escapeHtml(subLine)}</div>
                                        </div>
                                    </div>
                                    <div class="flex items-center gap-1 shrink-0">
                                        ${isActive ? '<i data-lucide="check" class="w-4 h-4 text-teal-600 shrink-0"></i>' : ''}
                                        <button type="button" data-picker-edit="${escapeHtml(t.id)}" title="Edit ${escapeHtml(t.name)}" class="p-1.5 rounded-lg bg-slate-100 hover:bg-teal-50 text-slate-600 hover:text-teal-700 transition">
                                            <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
                                        </button>
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>
            `
        });

        setTimeout(() => {
            const searchInp = document.getElementById('profilePickerSearchInput');
            if (searchInp && window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
                searchInp.focus();
                const len = searchInp.value.length;
                searchInp.setSelectionRange(len, len);
            }

            document.getElementById('profilePickerChangeSchoolBtn')?.addEventListener('click', () => {
                renderSchoolStep();
            });

            searchInp?.addEventListener('input', (e) => {
                searchQuery = e.target.value;
                renderGridStep();
            });

            document.getElementById('profilePickerAddBtn')?.addEventListener('click', () => {
                openAddTeacherModal(currentSchool);
            });

            document.querySelectorAll('[data-picker-subject]').forEach(pill => {
                pill.addEventListener('click', () => {
                    selectedSubject = pill.getAttribute('data-picker-subject') || 'All';
                    renderGridStep();
                });
            });

            document.querySelectorAll('[data-picker-edit]').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const tid = btn.getAttribute('data-picker-edit');
                    if (tid) openEditTeacherModal(tid);
                });
            });

            document.querySelectorAll('[data-picker-select]').forEach(card => {
                card.addEventListener('click', async (e) => {
                    if (e.target.closest('[data-picker-edit]')) return;
                    const tid = card.getAttribute('data-picker-select');
                    const target = state.teachers.find(t => t.id === tid);
                    if (!target) return;
                    if (target.hasPin || fromUnlock || (!hasSessionStaffLogin() && target.id !== state.activeTeacherId)) {
                        renderPinStep(target);
                    } else {
                        if (target.school) saveSelectedSchool(target.school);
                        await performTeacherProfileSwitch(target);
                        closeModal();
                        showToast(`Switched to ${target.name}`);
                    }
                });
            });
        }, 20);
    };

    if (preselectTeacherId) {
        const target = state.teachers.find(t => t.id === preselectTeacherId);
        if (target) {
            if (target.school) currentSchool = target.school;
            renderPinStep(target);
            return;
        }
    }
    const desiredStep = step || (fromUnlock || !currentSchool ? 'school' : 'profiles');
    if (desiredStep === 'school') {
        renderSchoolStep();
    } else {
        renderGridStep();
    }
}

function switchTeacherProfile(teacherId, skipPinCheck = false) {
    const target = state.teachers.find(t => t.id === teacherId);
    if (!target) return;

    if (!skipPinCheck && target.id !== state.activeTeacherId && (target.hasPin || !hasSessionStaffLogin())) {
        openProfilePickerModal({ fromUnlock: false, preselectTeacherId: target.id });
        return;
    }

    performTeacherProfileSwitch(target);
}

function switchScreen(screenId) {
    const target = state.screens.find(s => s.id === screenId);
    if (!target) return;
    exitAllVideoFillBoards();
    closeWidgetSettingsPopover();
    state.activeScreenId = target.id;
    renderScreenDropdown();
    loadActiveScreenToCanvas();
    scheduleWorkspaceSave();
}

/* ==========================================================================
   TOP BAR RENDERING (TEACHERS & SCREENS)
   ========================================================================== */
function renderTeacherUI() {
    const teacher = getActiveTeacher();
    if (!teacher) return;

    const avatarEl = document.getElementById('activeUserAvatar');
    const nameEl = document.getElementById('activeUserName');
    const subjEl = document.getElementById('activeUserSubject');
    updateAgendaHistoryBadge();
    if (avatarEl) {
        avatarEl.textContent = state.isStaffUnlocked ? getInitials(teacher.name) : 'LB';
        avatarEl.style.backgroundColor = state.isStaffUnlocked ? (teacher.color || '#0d9488') : '#475569';
    }
    if (nameEl) nameEl.textContent = state.isStaffUnlocked ? teacher.name : 'Local Board';
    if (subjEl) {
        const subText = teacher.school
            ? `${teacher.school} · ${teacher.subject || 'Science'}`
            : (teacher.subject || 'Science');
        subjEl.textContent = state.isStaffUnlocked ? subText : 'Local Guest · Click to Unlock';
    }

    const defaultBoxEl = document.getElementById('defaultStartupProfileBox');
    if (defaultBoxEl) {
        if (!state.isStaffUnlocked) {
            defaultBoxEl.innerHTML = '';
        } else {
            const isDefaultForBrowser = state.defaultStartupTeacherId === teacher.id;
            if (isDefaultForBrowser) {
                defaultBoxEl.innerHTML = `
                    <div class="flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200/80">
                        <div class="flex items-center gap-1.5 min-w-0">
                            <i data-lucide="pin" class="w-3.5 h-3.5 text-emerald-600 shrink-0"></i>
                            <span class="text-[11px] font-extrabold text-emerald-900 truncate">Default Startup Profile</span>
                        </div>
                        <button type="button" id="clearDefaultStartupTeacherBtn" class="px-2 py-0.5 rounded-lg bg-white hover:bg-rose-50 border border-slate-200 text-[10px] font-bold text-slate-600 hover:text-rose-700 shrink-0 transition">
                            Clear
                        </button>
                    </div>
                `;
            } else {
                defaultBoxEl.innerHTML = `
                    <button type="button" id="setDefaultStartupTeacherBtn" class="w-full flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200/80 text-[11px] font-extrabold transition">
                        <i data-lucide="pin" class="w-3.5 h-3.5"></i>
                        <span class="truncate">Set ${escapeHtml(teacher.name)} as Default Startup</span>
                    </button>
                `;
            }

            defaultBoxEl.querySelector('#setDefaultStartupTeacherBtn')?.addEventListener('click', (e) => {
                e.stopPropagation();
                setDefaultStartupTeacherId(teacher.id);
                renderTeacherUI();
                showToast(`${teacher.name} set as default startup page on this browser!`);
            });

            defaultBoxEl.querySelector('#clearDefaultStartupTeacherBtn')?.addEventListener('click', (e) => {
                e.stopPropagation();
                setDefaultStartupTeacherId('');
                renderTeacherUI();
                showToast('Cleared default startup profile. Next visit starts on Local Board.');
            });
        }
    }

    const countBadge = document.getElementById('teacherCountBadge');
    if (countBadge) {
        countBadge.textContent = `${state.teachers.length} ${state.teachers.length === 1 ? 'profile' : 'profiles'}`;
    }
    const pickerLabel = document.getElementById('openProfilePickerLabel');
    if (pickerLabel) {
        pickerLabel.textContent = `Browse All Teachers (${state.teachers.length})...`;
    }

    const listEl = document.getElementById('teacherListContainer');
    if (!listEl) return;
    const defaultTeacherId = state.defaultStartupTeacherId;

    const quickIds = [];
    const addQuickId = (id) => {
        if (id && !quickIds.includes(id) && state.teachers.some(t => t.id === id)) {
            quickIds.push(id);
        }
    };
    addQuickId(teacher.id);
    addQuickId(defaultTeacherId);
    const activeSchool = teacher.school || state.selectedSchool || '';
    (state.recentTeacherIds || []).forEach(id => {
        const rt = state.teachers.find(t => t.id === id);
        if (rt && (!activeSchool || isTeacherInSchool(rt, activeSchool))) addQuickId(id);
    });
    (state.recentTeacherIds || []).forEach(addQuickId);
    addQuickId('prof_staff');
    if (quickIds.length < 4) {
        state.teachers.forEach(t => {
            if (quickIds.length < 4 && (!activeSchool || isTeacherInSchool(t, activeSchool))) addQuickId(t.id);
        });
    }
    if (quickIds.length < 4) {
        state.teachers.forEach(t => {
            if (quickIds.length < 4) addQuickId(t.id);
        });
    }
    const quickList = quickIds.slice(0, 5)
        .map(id => state.teachers.find(t => t.id === id))
        .filter(Boolean);

    listEl.innerHTML = quickList.map(t => {
        const isSelected = t.id === teacher.id;
        const isPinnedDefault = defaultTeacherId === t.id;
        const hasPin = Boolean(t.hasPin);
        const subLine = t.school ? `${t.school} · ${t.subject || 'Science'}` : (t.subject || 'Science');
        return `
            <div class="flex items-center justify-between gap-1 px-2.5 py-2 rounded-xl cursor-pointer transition ${isSelected ? 'bg-teal-50 border border-teal-300' : 'hover:bg-slate-100'}" data-select-teacher="${t.id}">
                <div class="flex items-center gap-2.5 min-w-0 flex-1">
                    <span class="w-7 h-7 rounded-full text-white font-bold text-xs flex items-center justify-center shrink-0" style="background-color: ${t.color || '#0d9488'}">${getInitials(t.name)}</span>
                    <div class="truncate">
                        <div class="flex items-center gap-1 text-xs font-bold text-slate-900 truncate">
                            <span class="truncate">${escapeHtml(t.name)}</span>
                            ${hasPin ? '<i data-lucide="lock" class="w-3 h-3 text-amber-600 shrink-0" title="PIN Protected"></i>' : ''}
                            ${isPinnedDefault ? '<span class="text-[9px] font-extrabold px-1.5 py-0.2 rounded-full bg-emerald-100 text-emerald-800 shrink-0">DEFAULT</span>' : ''}
                        </div>
                        <div class="text-[10px] text-slate-500 truncate">${escapeHtml(subLine)}</div>
                    </div>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                    ${isSelected ? '<i data-lucide="check" class="w-4 h-4 text-teal-600 shrink-0"></i>' : ''}
                </div>
            </div>
        `;
    }).join('');

    listEl.querySelectorAll('[data-select-teacher]').forEach(el => {
        el.addEventListener('click', () => {
            const id = el.getAttribute('data-select-teacher');
            switchTeacherProfile(id);
            document.getElementById('userDropdownMenu')?.classList.add('hidden');
        });
    });

    refreshIcons();
}

function renderScreenDropdown() {
    const teacher = getActiveTeacher();
    const activeScreen = getActiveScreen();
    if (!teacher || !activeScreen) return;

    const screens = getTeacherScreens(teacher.id);
    const nameEl = document.getElementById('activeScreenName');
    const badgeEl = document.getElementById('screenCountBadge');
    const slotsEl = document.getElementById('screenSlotsInfo');
    const newBtn = document.getElementById('newScreenBtn');

    if (nameEl) nameEl.textContent = activeScreen.name;
    if (badgeEl) badgeEl.textContent = `${screens.length}/${MAX_SCREENS_PER_USER}`;
    if (slotsEl) slotsEl.textContent = `${screens.length} of ${MAX_SCREENS_PER_USER} used`;
    if (newBtn) newBtn.disabled = screens.length >= MAX_SCREENS_PER_USER;

    const listEl = document.getElementById('screenListContainer');
    if (!listEl) return;

    listEl.innerHTML = screens.map((scr, idx) => {
        const isSelected = scr.id === activeScreen.id;
        const canDelete = screens.length > 1;
        return `
            <div class="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl cursor-pointer transition ${isSelected ? 'bg-teal-50 border border-teal-300' : 'hover:bg-slate-100'}" data-select-screen="${scr.id}">
                <div class="flex items-center gap-2 min-w-0 flex-1">
                    <span class="w-5 h-5 rounded-md ${isSelected ? 'bg-teal-600 text-white' : 'bg-slate-200 text-slate-600'} text-[10px] font-extrabold flex items-center justify-center shrink-0">${idx + 1}</span>
                    <span class="text-xs font-bold text-slate-800 truncate">${escapeHtml(scr.name)}</span>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                    ${isSelected ? '<i data-lucide="check" class="w-3.5 h-3.5 text-teal-600"></i>' : ''}
                    ${canDelete ? `
                        <button type="button" data-delete-screen="${scr.id}" title="Delete screen" class="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition">
                            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                        </button>
                    ` : ''}
                </div>
            </div>
        `;
    }).join('');

    listEl.querySelectorAll('[data-select-screen]').forEach(el => {
        el.addEventListener('click', (e) => {
            if (e.target.closest('[data-delete-screen]')) return;
            const id = el.getAttribute('data-select-screen');
            switchScreen(id);
            document.getElementById('screenDropdownMenu')?.classList.add('hidden');
        });
    });

    listEl.querySelectorAll('[data-delete-screen]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const id = btn.getAttribute('data-delete-screen');
            const target = state.screens.find(s => s.id === id);
            if (!target || screens.length <= 1) return;
            state.screens = state.screens.filter(s => s.id !== id);
            if (state.activeScreenId === id) {
                const remaining = getTeacherScreens(teacher.id);
                state.activeScreenId = remaining[0]?.id || null;
            }
            renderTeacherUI();
            renderScreenDropdown();
            loadActiveScreenToCanvas();
            scheduleWorkspaceSave();
            showToast(`Deleted "${target.name}".`);
        });
    });

    refreshIcons();
}


function applyScreenBackground(screen) {
    const canvas = document.getElementById('boardCanvas');
    const videoLayer = document.getElementById('bgVideoLayer');
    if (!canvas || !screen) return;

    DAYLIGHT_THEMES.forEach(t => canvas.classList.remove(t.id));
    canvas.style.backgroundImage = '';
    canvas.style.backgroundColor = '';

    const videoUrl = (screen.bgVideoUrl || '').trim();
    const isVideoMode = screen.bgType === 'video' && Boolean(videoUrl);

    if (isVideoMode && videoLayer) {
        unmountBackgroundVideo();
        state.bgVideoPaused = false;
        if (typeof screen.bgVideoVolume !== 'number') {
            screen.bgVideoVolume = screen.bgVideoMuted === false ? 60 : 0;
        }
        const initialVol = getBgVideoEffectiveVolume(screen);
        const isMuted = initialVol === 0;
        const dimEnabled = screen.bgVideoDim !== false;
        const ytId = parseYouTubeId(videoUrl);

        canvas.style.backgroundColor = '#0f172a';
        videoLayer.classList.remove('hidden');

        if (ytId) {
            const playerMountId = `yt_bg_player_${uid('v')}`;
            videoLayer.innerHTML = `
                <div id="${playerMountId}"></div>
                <div id="bgVideoDimOverlay" style="opacity: ${dimEnabled ? '1' : '0'};"></div>
            `;
            ensureYouTubeIframeApi().then((YT) => {
                if (getActiveScreen()?.id !== screen.id || screen.bgType !== 'video') return;
                if (!document.getElementById(playerMountId)) return;
                state.bgYtPlayer = new YT.Player(playerMountId, {
                    host: 'https://www.youtube-nocookie.com',
                    videoId: ytId,
                    playerVars: {
                        autoplay: 1,
                        mute: isMuted ? 1 : 0,
                        loop: 1,
                        playlist: ytId,
                        controls: 0,
                        modestbranding: 1,
                        rel: 0,
                        fs: 0,
                        cc_load_policy: 0,
                        playsinline: 1,
                        iv_load_policy: 3,
                        disablekb: 1,
                        enablejsapi: 1,
                        origin: window.location.origin
                    },
                    events: {
                        onReady: (ev) => {
                            try {
                                const curVol = getBgVideoEffectiveVolume(screen);
                                if (curVol === 0) {
                                    ev.target.mute();
                                    ev.target.setVolume(0);
                                } else {
                                    ev.target.unMute();
                                    ev.target.setVolume(curVol);
                                }
                                ev.target.playVideo();
                            } catch (_) {}
                            startBgVideoProgressLoop();
                        },
                        onStateChange: (ev) => {
                            if (ev.data === YT.PlayerState.ENDED) {
                                try {
                                    ev.target.seekTo(0, true);
                                    ev.target.playVideo();
                                } catch (_) {}
                            }
                        }
                    }
                });
            });
        } else {
            const safeUrl = escapeHtml(videoUrl);
            videoLayer.innerHTML = `
                <video src="${safeUrl}" autoplay loop playsinline ${isMuted ? 'muted' : ''}></video>
                <div id="bgVideoDimOverlay" style="opacity: ${dimEnabled ? '1' : '0'};"></div>
            `;
            const vidEl = videoLayer.querySelector('video');
            if (vidEl) {
                vidEl.volume = initialVol / 100;
                vidEl.muted = isMuted;
                vidEl.play().catch(() => {});
                vidEl.addEventListener('loadedmetadata', () => {
                    const durEl = document.getElementById('bgVidDurationTime');
                    if (durEl && Number.isFinite(vidEl.duration)) {
                        durEl.textContent = formatVideoTimestamp(vidEl.duration);
                    }
                });
                vidEl.addEventListener('error', () => {
                    showToast("Background video didn't load — check the URL or choose another.");
                    screen.bgType = 'theme';
                    applyScreenBackground(screen);
                    scheduleWorkspaceSave();
                }, { once: true });
            }
            startBgVideoProgressLoop();
        }

        syncBgVideoControlsUI(screen);
        return;
    }

    unmountBackgroundVideo();

    if (screen.customBgUrl && screen.customBgUrl.trim()) {
        const rawUrl = screen.customBgUrl.trim();
        const cleanUrl = rawUrl.replace(/"/g, '%22');
        canvas.style.backgroundImage = `linear-gradient(rgba(255,255,255,0.08), rgba(255,255,255,0.08)), url("${cleanUrl}")`;
        canvas.style.backgroundSize = 'cover';
        canvas.style.backgroundPosition = 'center';
        canvas.style.backgroundRepeat = 'no-repeat';

        if (!rawUrl.startsWith('data:')) {
            const probe = new Image();
            probe.onerror = () => {
                if (getActiveScreen()?.id !== screen.id || screen.bgType === 'video') return;
                showToast("Background image didn't load — check the link or choose another.");
            };
            probe.src = rawUrl;
        }
    } else if (screen.customBgColor && screen.customBgColor.trim()) {
        canvas.style.backgroundColor = screen.customBgColor.trim();
    } else {
        canvas.classList.add(screen.theme || 'theme-daylight-sky');
    }
}

function loadActiveScreenToCanvas() {
    exitAllVideoFillBoards();
    runAllWidgetCleanups();
    closeWidgetSettingsPopover();

    const layer = document.getElementById('widgetsLayer');
    if (!layer) return;
    layer.innerHTML = '';

    const screen = getActiveScreen();
    if (!screen) return;

    applyScreenBackground(screen);
    (screen.widgets || []).forEach(w => mountWidgetElement(w));
    refreshIcons();
}

function addWidgetToActiveScreen(type) {
    const screen = getActiveScreen();
    if (!screen) return;
    const teacher = getActiveTeacher();
    const teacherAgendas = teacher ? ensureTeacherAgendas(teacher) : [];

    const defaults = {
        bellschedule: { w: 245, h: 155, style: { bgColor: '#ffffff', opacity: 0.96, radius: 22 }, data: { scheduleId: '', alertEnabled: false, alertMinutesBefore: 2, alertSound: 'school-bell', fontScale: 1 } },
        calendar: { w: 220, h: 235, style: { bgColor: '#fdba74', opacity: 0.98, radius: 22 }, data: { viewMode: 'auto' } },
        timer: { w: 280, h: 235, style: { bgColor: '#ffffff', opacity: 0.96, radius: 22 }, data: { durationSec: 300, remainingSec: 300, chime: true } },
        clock: { w: 265, h: 175, style: { bgColor: '#ffffff', opacity: 0.96, radius: 22 }, data: { mode: 'auto', is24h: false, showSeconds: true, bellScheduleId: '', bellAlertEnabled: false, bellAlertMinutesBefore: 2, bellAlertSound: 'school-bell' } },
        volume: { w: 280, h: 235, style: { bgColor: '#ffffff', opacity: 0.96, radius: 22 }, data: { threshold: 65, soundType: 'school-bell', alertVolume: 85 } },
        video: { w: 420, h: 280, style: { bgColor: '#ffffff', opacity: 0.98, radius: 22 }, data: { url: '', loop: false, startSec: 0, fillBoard: false } },
        image: { w: 340, h: 300, style: { bgColor: '#ffffff', opacity: 0.98, radius: 22 }, data: { url: '', caption: '', fit: 'contain', fillBoard: false } },
        agenda: {
            w: 440,
            h: 295,
            style: { bgColor: '#ffffff', opacity: 0.96, radius: 22 },
            data: {
                fontSize: 16,
                selectedAgendaId: teacherAgendas[0]?.id || '',
                previewTeacherId: '',
                previewAgendaId: ''
            }
        },
        textbox: { w: 320, h: 210, style: { bgColor: '#ffffff', opacity: 0.96, radius: 22 }, data: { fontSize: 18, align: 'left', content: '<p>Type instructions, prompts, or reminders here...</p>' } },
        workmode: { w: 220, h: 245, style: { bgColor: '#ffffff', opacity: 0.96, radius: 22 }, data: { light: 'green', mode: 'partners' } },
        picker: { w: 290, h: 270, style: { bgColor: '#ffffff', opacity: 0.96, radius: 22 }, data: { tab: 'pick', groupSize: 3, fontScale: 1 } },
        qr: { w: 240, h: 265, style: { bgColor: '#ffffff', opacity: 0.96, radius: 22 }, data: { url: 'https://phet.colorado.edu' } },
        poll: { w: 290, h: 230, style: { bgColor: '#ffffff', opacity: 0.96, radius: 22 }, data: { question: 'Confidence Check', counts: [0, 0, 0, 0] } },
        scienceref: { w: 620, h: 455, style: { bgColor: '#ffffff', opacity: 0.98, radius: 22 }, data: { tab: 'periodic', collapsed: false, selectedElement: 6, search: '', fontScale: 1 } },
        sketch: { w: 360, h: 270, style: { bgColor: '#ffffff', opacity: 0.98, radius: 22 }, data: { tool: 'pen', color: '#0f172a', penSize: 'md', eraserSize: 'md' } }
    };

    const cfg = defaults[type] || defaults.agenda;
    const offset = ((screen.widgets?.length || 0) % 6) * 24;
    const { width: vw, height: vh } = getBoardViewport();
    const widget = {
        id: uid('w'),
        type,
        x: Math.min(vw - cfg.w - 30, 110 + offset),
        y: Math.min(vh - cfg.h - 90, 95 + offset),
        w: cfg.w,
        h: cfg.h,
        style: { ...cfg.style },
        data: JSON.parse(JSON.stringify(cfg.data))
    };

    if (!Array.isArray(screen.widgets)) screen.widgets = [];
    screen.widgets.push(widget);
    mountWidgetElement(widget);
    refreshIcons();
    scheduleWorkspaceSave();
}

function removeWidgetFromActiveScreen(widgetId) {
    runWidgetCleanup(widgetId);
    if (state.selectedWidgetId === widgetId) {
        closeWidgetSettingsPopover();
    }
    const screen = getActiveScreen();
    if (!screen) return;
    screen.widgets = (screen.widgets || []).filter(w => w.id !== widgetId);
    const el = document.querySelector(`[data-widget-id="${widgetId}"]`);
    if (el) el.remove();
    scheduleWorkspaceSave();
}

function applyWidgetCardStyle(el, widget) {
    if (!el || !widget) return;
    const st = widget.style || { bgColor: '#ffffff', opacity: 0.96, radius: 22 };
    el.style.left = `${widget.x}px`;
    el.style.top = `${widget.y}px`;
    el.style.width = `${widget.w}px`;
    el.style.height = `${widget.h}px`;
    el.style.backgroundColor = hexToRgba(st.bgColor || '#ffffff', st.opacity ?? 0.96);
    el.style.borderRadius = `${st.radius ?? 22}px`;
}

function mountWidgetElement(widget) {
    const layer = document.getElementById('widgetsLayer');
    if (!layer || !widget) return;

    clampWidgetRect(widget);

    const el = document.createElement('div');
    el.className = 'widget-card cursor-grab active:cursor-grabbing';
    el.setAttribute('data-widget-id', widget.id);
    el.style.zIndex = String(++state.topZIndex);
    applyWidgetCardStyle(el, widget);

    const bodyOverflowClass = isScrollableTextWidget(widget.type) ? 'overflow-y-auto' : 'overflow-hidden';

    el.innerHTML = `
        <div class="widget-floating-controls">
            <button type="button" data-widget-settings-btn title="Customize Widget" class="w-7 h-7 rounded-full bg-white hover:bg-teal-50 text-slate-600 hover:text-teal-700 border border-slate-200 shadow-md flex items-center justify-center transition">
                <i data-lucide="palette" class="w-3.5 h-3.5"></i>
            </button>
            <button type="button" data-widget-close-btn title="Close Widget" class="w-7 h-7 rounded-full bg-white hover:bg-rose-500 text-slate-600 hover:text-white border border-slate-200 shadow-md flex items-center justify-center transition">
                <i data-lucide="x" class="w-3.5 h-3.5"></i>
            </button>
        </div>
        <div class="widget-body w-full h-full ${bodyOverflowClass} flex flex-col" style="border-radius: inherit;"></div>
        <div class="widget-resize-handle" title="Drag to resize">
            <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                <path d="M9.5 1.5L1.5 9.5M9.5 5.5L5.5 9.5" stroke="#64748b" stroke-width="1.6" stroke-linecap="round"/>
            </svg>
        </div>
    `;

    layer.appendChild(el);

    const bodyEl = el.querySelector('.widget-body');
    renderWidgetContent(widget, bodyEl);

    el.addEventListener('pointerdown', () => {
        if (!el.classList.contains('is-video-fill-board')) {
            el.style.zIndex = String(++state.topZIndex);
        }
    });

    el.querySelector('[data-widget-close-btn]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        removeWidgetFromActiveScreen(widget.id);
    });

    el.querySelector('[data-widget-settings-btn]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        openWidgetSettingsPopover(widget, el);
    });

    let isDragging = false;
    let didMove = false;
    let startX = 0;
    let startY = 0;
    let origX = widget.x;
    let origY = widget.y;
    let dragPointerId = null;
    let dragFrame = null;
    let pendingDragEvent = null;

    const applyDragMove = (e) => {
        if (!isDragging) return;
        if (dragPointerId !== null && e.pointerId !== dragPointerId) return;
        const scale = getBoardScale();
        const { width: vw, height: vh } = getBoardViewport();
        const dx = (e.clientX - startX) / scale;
        const dy = (e.clientY - startY) / scale;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
            didMove = true;
        }
        if (!didMove) return;

        const maxX = Math.max(0, vw - widget.w);
        const maxY = Math.max(0, vh - widget.h);
        const clampedX = Math.max(0, Math.min(maxX, origX + dx));
        const clampedY = Math.max(0, Math.min(maxY, origY + dy));

        const disableSnap = !state.snapEnabled || e.altKey;
        const snapped = computeDragSnap(clampedX, clampedY, widget.w, widget.h, widget.id, disableSnap);
        widget.x = Math.max(0, Math.min(maxX, snapped.x));
        widget.y = Math.max(0, Math.min(maxY, snapped.y));
        el.style.left = `${widget.x}px`;
        el.style.top = `${widget.y}px`;
        if (widget.type === 'textbox' || widget.type === 'agenda' || widget.type === 'bellschedule') {
            const thresholdY = widget.type === 'textbox' ? 108 : 152;
            const tb = el.querySelector('.textbox-external-toolbar');
            tb?.classList.toggle('is-below', widget.y < thresholdY);
            if (widget.type === 'bellschedule') {
                const { width: vw } = getBoardViewport();
                tb?.classList.toggle('is-right-aligned', widget.x + 360 > vw);
            }
        }
    };

    const onDragMove = (e) => {
        pendingDragEvent = {
            clientX: e.clientX, clientY: e.clientY,
            pointerId: e.pointerId, altKey: e.altKey
        };
        if (dragFrame) return;
        dragFrame = requestAnimationFrame(() => {
            dragFrame = null;
            if (pendingDragEvent) applyDragMove(pendingDragEvent);
            pendingDragEvent = null;
        });
    };

    const onDragEnd = (e) => {
        if (dragFrame) cancelAnimationFrame(dragFrame);
        dragFrame = null;
        if (pendingDragEvent) applyDragMove(pendingDragEvent);
        pendingDragEvent = null;
        if (!isDragging) return;
        if (e && dragPointerId !== null && e.pointerId !== dragPointerId) return;
        isDragging = false;
        if (dragPointerId !== null) {
            try { el.releasePointerCapture(dragPointerId); } catch (_) {}
            dragPointerId = null;
        }
        clearSnapGuides();
        document.body.classList.remove('is-interacting-widget');
        window.removeEventListener('pointermove', onDragMove);
        window.removeEventListener('pointerup', onDragEnd);
        window.removeEventListener('pointercancel', onDragEnd);
        if (didMove) {
            scheduleWorkspaceSave();
        }
    };

    el.addEventListener('contextmenu', (e) => {
        if (isDragging) e.preventDefault();
    });
    el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if (el.classList.contains('is-video-fill-board')) return;
        if (e.target.closest('button, input, label, textarea, select, iframe, canvas, [data-timer-display], .widget-resize-handle')) {
            return;
        }
        if (e.target.closest('[contenteditable="true"]')) {
            const rect = el.getBoundingClientRect();
            const edge = 22 * getBoardScale();
            const nearEdge =
                e.clientX - rect.left <= edge ||
                rect.right - e.clientX <= edge ||
                e.clientY - rect.top <= edge ||
                rect.bottom - e.clientY <= edge;
            if (!nearEdge) return;
            e.preventDefault();
            if (document.activeElement &&
                document.activeElement !== document.body) {
                document.activeElement.blur();
            }
        }
        if (e.pointerType === 'touch' || e.pointerType === 'pen') {
            e.preventDefault();
        }
        isDragging = true;
        didMove = false;
        dragPointerId = e.pointerId;
        startX = e.clientX;
        startY = e.clientY;
        origX = widget.x;
        origY = widget.y;
        try { el.setPointerCapture(e.pointerId); } catch (_) {}
        document.body.classList.add('is-interacting-widget');
        window.addEventListener('pointermove', onDragMove);
        window.addEventListener('pointerup', onDragEnd);
        window.addEventListener('pointercancel', onDragEnd);
    });

    const resizeHandle = el.querySelector('.widget-resize-handle');
    let isResizing = false;
    let rStartX = 0;
    let rStartY = 0;
    let origW = widget.w;
    let origH = widget.h;
    let resizeFrame = null;
    let pendingResizeEvent = null;
    let lastResizeRenderAt = 0;

    const applyResizeMove = (e) => {
        if (!isResizing) return;
        const scale = getBoardScale();
        const { width: vw, height: vh } = getBoardViewport();
        const dx = (e.clientX - rStartX) / scale;
        const dy = (e.clientY - rStartY) / scale;
        const minSz = getMinWidgetSize(widget.type, widget);
        const maxW = Math.max(minSz.w, vw - widget.x - 10);
        const maxH = Math.max(minSz.h, vh - widget.y - 10);

        const rawW = Math.max(minSz.w, Math.min(maxW, origW + dx));
        const rawH = Math.max(minSz.h, Math.min(maxH, origH + dy));
        const disableSnap = !state.snapEnabled || e.altKey;
        const snapped = computeResizeSnap(widget.x, widget.y, rawW, rawH, minSz, maxW, maxH, widget.id, disableSnap);

        widget.w = snapped.w;
        widget.h = snapped.h;
        el.style.width = `${widget.w}px`;
        el.style.height = `${widget.h}px`;

        const nowMs = performance.now();
        if (nowMs - lastResizeRenderAt > 90) {
            lastResizeRenderAt = nowMs;
            if (widget.type === 'calendar') {
                renderCalendarWidget(widget, bodyEl);
            } else if (widget.type === 'clock') {
                renderClockWidget(widget, bodyEl);
            }
        }
    };

    const onResizeMove = (e) => {
        pendingResizeEvent = {
            clientX: e.clientX, clientY: e.clientY, altKey: e.altKey
        };
        if (resizeFrame) return;
        resizeFrame = requestAnimationFrame(() => {
            resizeFrame = null;
            if (pendingResizeEvent) applyResizeMove(pendingResizeEvent);
            pendingResizeEvent = null;
        });
    };

    const onResizeEnd = () => {
        if (resizeFrame) cancelAnimationFrame(resizeFrame);
        resizeFrame = null;
        if (pendingResizeEvent) applyResizeMove(pendingResizeEvent);
        pendingResizeEvent = null;
        if (!isResizing) return;
        isResizing = false;
        clearSnapGuides();
        document.body.classList.remove('is-interacting-widget', 'is-resizing-widget');
        window.removeEventListener('pointermove', onResizeMove);
        window.removeEventListener('pointerup', onResizeEnd);
        window.removeEventListener('pointercancel', onResizeEnd);
        if (widget.type === 'sketch' || widget.type === 'calendar' ||
            widget.type === 'clock') {
            renderWidgetContent(widget, bodyEl);
            refreshIcons(bodyEl);
        }
        scheduleWorkspaceSave();
    };

    resizeHandle?.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        e.preventDefault();
        isResizing = true;
        rStartX = e.clientX;
        rStartY = e.clientY;
        origW = widget.w;
        origH = widget.h;
        el.style.zIndex = String(++state.topZIndex);
        document.body.classList.add('is-interacting-widget', 'is-resizing-widget');
        window.addEventListener('pointermove', onResizeMove);
        window.addEventListener('pointerup', onResizeEnd);
        window.addEventListener('pointercancel', onResizeEnd);
    });
}


/* ==========================================================================
   MODAL SYSTEM & ACTION HANDLERS
   ========================================================================== */
let activeModalConfirm = null;

function openModal({ title, bodyHtml, confirmText = 'Save', showFooter = true, onConfirm = null, wide = false }) {
    const overlay = document.getElementById('appModalOverlay');
    const card = document.getElementById('appModalCard');
    const titleEl = document.getElementById('modalTitle');
    const bodyEl = document.getElementById('modalBody');
    const footerEl = document.getElementById('modalFooter');
    const confirmBtn = document.getElementById('modalConfirmBtn');

    if (!overlay || !titleEl || !bodyEl) return;
    if (card) card.classList.toggle('modal-card-wide', Boolean(wide));
    titleEl.textContent = title;
    bodyEl.innerHTML = bodyHtml;
    footerEl.style.display = showFooter ? 'flex' : 'none';
    confirmBtn.textContent = confirmText;
    confirmBtn.disabled = false;
    activeModalConfirm = onConfirm;

    overlay.classList.remove('hidden');
    refreshIcons();
}

function closeModal() {
    const overlay = document.getElementById('appModalOverlay');
    const card = document.getElementById('appModalCard');
    if (overlay) overlay.classList.add('hidden');
    if (card) card.classList.remove('modal-card-wide');
    activeModalConfirm = null;
}

function setBarsHidden(hidden) {
    state.barsHidden = Boolean(hidden);
    document.body.classList.toggle('bars-hidden', state.barsHidden);
    const showBtn = document.getElementById('showBarsFloatingBtn');
    if (showBtn) {
        showBtn.classList.toggle('hidden', !state.barsHidden);
        showBtn.classList.toggle('flex', state.barsHidden);
    }
    refreshIcons();
}

function setWidgetsHidden(hidden, showFeedback = false) {
    state.widgetsHidden = Boolean(hidden);
    document.body.classList.toggle('widgets-hidden', state.widgetsHidden);
    if (state.widgetsHidden) {
        closeWidgetSettingsPopover();
        document.querySelectorAll('.widget-card.is-tb-active').forEach(c => c.classList.remove('is-tb-active'));
    }
    const btn = document.getElementById('toggleWidgetsVisibilityBtn');
    const iconEl = document.getElementById('toggleWidgetsVisibilityIcon');
    if (btn) {
        btn.title = state.widgetsHidden
            ? 'Show All Widgets (Shortcut: H)'
            : 'Hide All Widgets (Shortcut: H)';
        btn.classList.toggle('text-teal-700', state.widgetsHidden);
        btn.classList.toggle('ring-2', state.widgetsHidden);
        btn.classList.toggle('ring-teal-500/45', state.widgetsHidden);
        btn.classList.toggle('text-slate-700', !state.widgetsHidden);
    }
    if (iconEl) {
        iconEl.setAttribute('data-lucide', state.widgetsHidden ? 'square-dashed' : 'panels-top-left');
        iconEl.classList.toggle('text-teal-600', state.widgetsHidden);
    }
    refreshIcons();
    if (showFeedback) {
        showToast(state.widgetsHidden ? 'Widgets hidden — showing background.' : 'Widgets visible.');
    }
}

function syncFullscreenButtonUI() {
    const isFs = Boolean(
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.mozFullScreenElement ||
        document.msFullscreenElement
    );
    const iconEl = document.getElementById('fullscreenIcon');
    const labelEl = document.getElementById('fullscreenLabel');
    if (iconEl) iconEl.setAttribute('data-lucide', isFs ? 'minimize-2' : 'maximize-2');
    if (labelEl) labelEl.textContent = isFs ? 'Exit Fullscreen' : 'Fullscreen';
    refreshIcons();
}

function syncSnapModeButtonUI() {
    const btn = document.getElementById('snapModeToggleBtn');
    const iconEl = document.getElementById('snapModeIcon');
    if (!btn) return;
    const on = Boolean(state.snapEnabled);
    btn.title = on ? 'Snap Mode: ON (Click to turn off)' : 'Snap Mode: OFF (Click to turn on)';
    btn.classList.toggle('text-teal-700', on);
    btn.classList.toggle('ring-2', on);
    btn.classList.toggle('ring-teal-500/45', on);
    btn.classList.toggle('text-slate-400', !on);
    if (iconEl) {
        iconEl.classList.toggle('text-teal-600', on);
        iconEl.classList.toggle('text-slate-400', !on);
    }
    if (!on) clearSnapGuides();
}

function setSnapModeEnabled(enabled, showFeedback = false) {
    state.snapEnabled = Boolean(enabled);
    try {
        localStorage.setItem(SNAP_MODE_STORAGE_KEY, state.snapEnabled ? '1' : '0');
    } catch (_) {}
    syncSnapModeButtonUI();
    if (showFeedback) {
        showToast(state.snapEnabled ? 'Snap Mode ON — widgets snap to align.' : 'Snap Mode OFF — free placement.');
    }
}

function bindGlobalEvents() {
    const userBtn = document.getElementById('userDropdownBtn');
    const userMenu = document.getElementById('userDropdownMenu');
    const screenBtn = document.getElementById('screenDropdownBtn');
    const screenMenu = document.getElementById('screenDropdownMenu');
    const saveExportBtn = document.getElementById('saveExportMenuBtn');
    const saveExportMenu = document.getElementById('saveExportDropdownMenu');
    const topBarEl = document.getElementById('topBar');
    const widgetDockEl = document.getElementById('widgetDock');
    const bottomRightEl = document.getElementById('bottomRightControls');
    const bottomLeftEl = document.getElementById('bottomLeftControls');

    let topBarSolidTimer = null;
    let dockSolidTimer = null;
    let bottomRightSolidTimer = null;
    let bottomLeftSolidTimer = null;

    const activateSolidBar = (barEl, timerType) => {
        if (!barEl) return;
        barEl.classList.add('is-solid-bar', 'is-bar-solid');
        if (timerType === 'top') {
            clearTimeout(topBarSolidTimer);
            topBarSolidTimer = setTimeout(() => {
                if (!barEl.matches(':hover') && !barEl.contains(document.activeElement)) {
                    barEl.classList.remove('is-solid-bar', 'is-bar-solid');
                }
            }, 4500);
        } else if (timerType === 'bottomRight') {
            clearTimeout(bottomRightSolidTimer);
            bottomRightSolidTimer = setTimeout(() => {
                if (!barEl.matches(':hover') && !barEl.contains(document.activeElement)) {
                    barEl.classList.remove('is-solid-bar', 'is-bar-solid');
                }
            }, 4500);
        } else if (timerType === 'bottomLeft') {
            clearTimeout(bottomLeftSolidTimer);
            bottomLeftSolidTimer = setTimeout(() => {
                if (!barEl.matches(':hover') && !barEl.contains(document.activeElement)) {
                    barEl.classList.remove('is-solid-bar', 'is-bar-solid');
                }
            }, 4500);
        } else {
            clearTimeout(dockSolidTimer);
            dockSolidTimer = setTimeout(() => {
                if (!barEl.matches(':hover') && !barEl.contains(document.activeElement)) {
                    barEl.classList.remove('is-solid-bar', 'is-bar-solid');
                }
            }, 4500);
        }
    };

    document.getElementById('boardScaleDownBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        applyBoardScale(getBoardScale() - BOARD_SCALE_STEP, { persist: true, showFeedback: true, clampWidgets: true });
    });

    document.getElementById('boardScaleUpBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        applyBoardScale(getBoardScale() + BOARD_SCALE_STEP, { persist: true, showFeedback: true, clampWidgets: true });
    });

    document.getElementById('boardScaleResetBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        applyBoardScale(1, { persist: true, showFeedback: true, clampWidgets: true });
    });

    let resizeClampTimer = null;
    window.addEventListener('resize', () => {
        clearTimeout(resizeClampTimer);
        resizeClampTimer = setTimeout(() => {
            clampActiveScreenWidgets(false);
        }, 150);
    });

    topBarEl?.addEventListener('pointerdown', () => activateSolidBar(topBarEl, 'top'));
    widgetDockEl?.addEventListener('pointerdown', () => activateSolidBar(widgetDockEl, 'dock'));
    bottomRightEl?.addEventListener('pointerdown', () => activateSolidBar(bottomRightEl, 'bottomRight'));
    bottomLeftEl?.addEventListener('pointerdown', () => activateSolidBar(bottomLeftEl, 'bottomLeft'));

    userBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        screenMenu?.classList.add('hidden');
        saveExportMenu?.classList.add('hidden');
        if (!state.isStaffUnlocked) {
            openStaffUnlockModal();
            return;
        }
        userMenu?.classList.toggle('hidden');
    });

    document.getElementById('lockToLocalBoardBtn')?.addEventListener('click', () => {
        userMenu?.classList.add('hidden');
        enterLocalGuestMode(true);
    });

    document.getElementById('openProfilePickerBtn')?.addEventListener('click', () => {
        userMenu?.classList.add('hidden');
        const activeTeacher = getActiveTeacher();
        const initialSchool = activeTeacher?.school || state.selectedSchool || '';
        openProfilePickerModal({
            step: initialSchool ? 'profiles' : 'school',
            initialSchool
        });
    });

    document.getElementById('manageMyProfileBtn')?.addEventListener('click', () => {
        userMenu?.classList.add('hidden');
        if (state.activeTeacherId) {
            openEditTeacherModal(state.activeTeacherId);
        }
    });

    screenBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        userMenu?.classList.add('hidden');
        saveExportMenu?.classList.add('hidden');
        screenMenu?.classList.toggle('hidden');
    });

    saveExportBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        userMenu?.classList.add('hidden');
        screenMenu?.classList.add('hidden');
        updateAgendaHistoryBadge();
        saveExportMenu?.classList.toggle('hidden');
    });

    document.getElementById('quickSaveBoardNowBtn')?.addEventListener('click', async () => {
        saveExportMenu?.classList.add('hidden');
        const teacher = getActiveTeacher();
        const entries = logTodayAgendaSnapshot(teacher, true);
        if (state.isStaffUnlocked) {
            markTeachersDirty([teacher?.id]);
            saveToLocalCache();
            await pushToAppsScript(false);
            await syncLoggedHistory(teacher, entries);
        } else {
            saveGuestLocalCache();
        }
    });

    document.getElementById('exportAgendaTxtBtn')?.addEventListener('click', () => {
        saveExportMenu?.classList.add('hidden');
        exportTeacherAgendasFile('txt');
    });

    document.getElementById('exportAgendaHtmlBtn')?.addEventListener('click', () => {
        saveExportMenu?.classList.add('hidden');
        exportTeacherAgendasFile('html');
    });

    document.getElementById('openAgendaHistoryBtn')?.addEventListener('click', async () => {
        saveExportMenu?.classList.add('hidden');
        const teacher = getActiveTeacher();
        if (!teacher) return;
        ensureTeacherAgendas(teacher);
        if (state.isStaffUnlocked &&
            !state.historyLoadedTeacherIds.has(teacher.id)) {
            try {
                await ensureAgendaHistoryLoaded(teacher);
            } catch (err) {
                showToast('Could not load agenda history while offline.');
            }
        }
        const plainTextCache = new Map();
        const plainTextFor = (item) => {
            const key = item.id + ':' + String(item.content || '').length;
            if (!plainTextCache.has(key)) {
                plainTextCache.set(key,
                    htmlToPlainAgendaText(item.content).toLowerCase());
            }
            return plainTextCache.get(key);
        };

        const renderHistoryModalContent = (filterQuery = '') => {
            const q = filterQuery.trim().toLowerCase();
            const entries = teacher.agendaHistory.filter(item => {
                if (!q) return true;
                return (
                    String(item.dateLabel || '').toLowerCase().includes(q) ||
                    String(item.dateKey || '').toLowerCase().includes(q) ||
                    String(item.title || '').toLowerCase().includes(q) ||
                    plainTextFor(item).includes(q)
                );
            });

            if (entries.length === 0) {
                return `
                    <div class="py-8 text-center text-slate-500">
                        <p class="font-bold text-slate-700 mb-1">No logged daily agendas yet</p>
                        <p class="text-[11px]">Click <strong>Log Today's Agendas</strong> above (or <strong>Save Board &amp; Log Today</strong> in the top bar) at the end of class to record what you covered each day.</p>
                    </div>
                `;
            }

            return entries.slice(0, 60).map(entry => {
                const timeStr = formatAgendaTimestamp(entry.savedAt);
                return `
                    <div class="p-3 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2">
                        <div class="flex items-start justify-between gap-2">
                            <div class="min-w-0">
                                <div class="flex items-center gap-1.5 flex-wrap">
                                    <span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-extrabold">${escapeHtml(entry.dateLabel || entry.dateKey)}</span>
                                    ${timeStr ? `<span class="text-[10px] font-semibold text-slate-400">Saved ${escapeHtml(timeStr)}</span>` : ''}
                                </div>
                                <div class="text-xs font-extrabold text-slate-900 mt-1 truncate">${escapeHtml(entry.title)}</div>
                            </div>
                            <div class="flex items-center gap-1 shrink-0">
                                <button type="button" data-copy-history-id="${escapeHtml(entry.id)}" title="Copy plain text" class="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-700 transition">Copy</button>
                                <button type="button" data-restore-history-id="${escapeHtml(entry.id)}" title="Load into current Agenda widget" class="px-2 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[10px] font-extrabold transition">Restore</button>
                                <button type="button" data-delete-history-id="${escapeHtml(entry.id)}" title="Delete log entry" class="p-1 rounded-lg bg-white hover:bg-rose-50 border border-slate-200 text-slate-400 hover:text-rose-600 transition">
                                    <i data-lucide="trash-2" class="w-3 h-3"></i>
                                </button>
                            </div>
                        </div>
                        <div class="rich-text-content text-xs text-slate-700 bg-white rounded-xl p-2.5 border border-slate-200/70 max-h-36 overflow-y-auto">${entry.content ? sanitizeRichHtml(entry.content) : '<em class="text-slate-400">Empty agenda</em>'}</div>
                    </div>
                `;
            }).join('') + (entries.length > 60
                ? `<div class="text-center text-[11px] font-semibold text-slate-500 py-1">Showing newest 60 of ${entries.length} matches — search to narrow the list.</div>`
                : '');
        };

        openModal({
            title: `${teacher.name} — Daily Agenda History Log`,
            showFooter: false,
            bodyHtml: `
                <div class="space-y-3 text-xs">
                    <div class="flex items-center gap-2">
                        <input id="agendaHistorySearchInput" type="text" placeholder="Search by date, topic, or keyword..." class="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none" />
                        <button type="button" id="logTodayInsideHistoryBtn" class="px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-extrabold shrink-0 transition">+ Log Today</button>
                    </div>
                    <div id="agendaHistoryListContainer" class="space-y-2.5 max-h-[52vh] overflow-y-auto pr-0.5">
                        ${renderHistoryModalContent('')}
                    </div>
                    <div class="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                        <span class="text-[11px] text-slate-500">Download full history log:</span>
                        <button type="button" id="exportFullHistoryTxtBtn" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold transition">Download Full Log (.TXT)</button>
                    </div>
                </div>
            `
        });

        setTimeout(() => {
            const searchInp = document.getElementById('agendaHistorySearchInput');
            const listContainer = document.getElementById('agendaHistoryListContainer');

            const bindHistoryItemActions = () => {
                if (!listContainer) return;
                listContainer.querySelectorAll('[data-copy-history-id]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const id = btn.getAttribute('data-copy-history-id');
                        const item = teacher.agendaHistory.find(h => h.id === id);
                        if (!item) return;
                        const plain = `${item.dateLabel} — ${item.title}\n${htmlToPlainAgendaText(item.content)}`;
                        const ta = document.createElement('textarea');
                        ta.value = plain;
                        document.body.appendChild(ta);
                        ta.select();
                        document.execCommand('copy');
                        ta.remove();
                        showToast('Copied agenda text to clipboard!');
                    });
                });

                listContainer.querySelectorAll('[data-restore-history-id]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const id = btn.getAttribute('data-restore-history-id');
                        const item = teacher.agendaHistory.find(h => h.id === id);
                        if (!item) return;
                        const ownAgendas = ensureTeacherAgendas(teacher);
                        const screen = getActiveScreen();
                        const agendaWidget = (screen?.widgets || []).find(w => w.type === 'agenda');
                        const targetAgenda = (agendaWidget && ownAgendas.find(a => a.id === agendaWidget.data.selectedAgendaId)) || ownAgendas[0];
                        if (targetAgenda) {
                            targetAgenda.content = sanitizeRichHtml(item.content);
                            targetAgenda.updatedAt = new Date().toISOString();
                        }
                        refreshTeacherAgendaWidgets(teacher.id);
                        scheduleWorkspaceSave();
                        closeModal();
                        showToast(`Restored "${item.title}" (${item.dateLabel}) into your agenda!`);
                    });
                });

                listContainer.querySelectorAll('[data-delete-history-id]').forEach(btn => {
                    btn.addEventListener('click', async () => {
                        const id = btn.getAttribute('data-delete-history-id');
                        if (state.isStaffUnlocked) {
                            try {
                                const result = await apiRequest('deleteHistory', {
                                    teacherId: teacher.id, entryId: id
                                });
                                teacher.historyCount = Number(result.historyCount) || 0;
                            } catch (err) {
                                showToast('Could not delete history entry while offline.');
                                return;
                            }
                        }
                        teacher.agendaHistory = teacher.agendaHistory.filter(h => h.id !== id);
                        if (!state.isStaffUnlocked) {
                            teacher.historyCount = teacher.agendaHistory.length;
                            scheduleWorkspaceSave();
                        }
                        updateAgendaHistoryBadge();
                        listContainer.innerHTML = renderHistoryModalContent(searchInp?.value || '');
                        bindHistoryItemActions();
                        refreshIcons(listContainer);
                    });
                });
                refreshIcons(listContainer);
            };

            bindHistoryItemActions();

            let historySearchTimer = null;
            searchInp?.addEventListener('input', () => {
                clearTimeout(historySearchTimer);
                historySearchTimer = setTimeout(() => {
                    if (listContainer) {
                        listContainer.innerHTML = renderHistoryModalContent(searchInp.value);
                        bindHistoryItemActions();
                    }
                }, 120);
            });

            document.getElementById('logTodayInsideHistoryBtn')?.addEventListener('click', async () => {
                const entries = logTodayAgendaSnapshot(teacher, true);
                if (state.isStaffUnlocked) {
                    markTeachersDirty([teacher.id]);
                    await pushToAppsScript(false);
                    await syncLoggedHistory(teacher, entries);
                } else {
                    scheduleWorkspaceSave();
                }
                if (listContainer) {
                    listContainer.innerHTML = renderHistoryModalContent(searchInp?.value || '');
                    bindHistoryItemActions();
                }
            });

            document.getElementById('exportFullHistoryTxtBtn')?.addEventListener('click', () => {
                if (!teacher.agendaHistory.length) {
                    showToast('No logged entries to export yet.');
                    return;
                }
                const safeTeacher = String(teacher.name || 'Teacher').replace(/[^a-z0-9_-]+/gi, '_');
                const lines = [
                    `${teacher.name} — Daily Agenda History Log`,
                    '='.repeat(48),
                    ''
                ];
                teacher.agendaHistory.forEach(item => {
                    lines.push(`${item.dateLabel} | ${item.title}`);
                    lines.push('-'.repeat(40));
                    lines.push(htmlToPlainAgendaText(item.content));
                    lines.push('', '');
                });
                triggerFileDownload(`${safeTeacher}_Agenda_History_${getDateKey()}.txt`, lines.join('\n'), 'text/plain;charset=utf-8');
                showToast('Downloaded full agenda history log!');
            });
        }, 20);
    });

    document.getElementById('addTeacherBtn')?.addEventListener('click', () => {
        userMenu?.classList.add('hidden');
        openAddTeacherModal('');
    });

    document.getElementById('widgetSettingsPopover')?.addEventListener('click', (e) => {
        if (!e.target.closest('#closeWidgetPopoverBtn')) e.stopPropagation();
    });

    document.addEventListener('click', (e) => {
        if (!e.target.closest('#topBar')) {
            topBarEl?.classList.remove('is-solid-bar', 'is-bar-solid');
            clearTimeout(topBarSolidTimer);
        }
        if (!e.target.closest('#widgetDock') && !e.target.closest('#extraWidgetsPopover')) {
            widgetDockEl?.classList.remove('is-solid-bar', 'is-bar-solid');
            clearTimeout(dockSolidTimer);
        }
        if (!e.target.closest('#bottomRightControls')) {
            bottomRightEl?.classList.remove('is-solid-bar', 'is-bar-solid');
            clearTimeout(bottomRightSolidTimer);
        }
        if (!e.target.closest('#bottomLeftControls')) {
            bottomLeftEl?.classList.remove('is-solid-bar', 'is-bar-solid');
            clearTimeout(bottomLeftSolidTimer);
        }
        if (!e.target.closest('#userDropdownBtn') && !e.target.closest('#userDropdownMenu')) {
            userMenu?.classList.add('hidden');
        }
        if (!e.target.closest('#screenDropdownBtn') && !e.target.closest('#screenDropdownMenu')) {
            screenMenu?.classList.add('hidden');
        }
        if (!e.target.closest('#saveExportMenuBtn') && !e.target.closest('#saveExportDropdownMenu')) {
            saveExportMenu?.classList.add('hidden');
        }
        if (!e.target.closest('#extraWidgetsMenuBtn') && !e.target.closest('#extraWidgetsPopover')) {
            document.getElementById('extraWidgetsPopover')?.classList.add('hidden');
        }
        if (!e.target.closest('#widgetSettingsPopover') && !e.target.closest('[data-widget-settings-btn]')) {
            closeWidgetSettingsPopover();
        }
        if (!e.target.closest('[data-agenda-color-wrap]') && !e.target.closest('[data-tb-color-wrap]')) {
            document.querySelectorAll('.rich-text-color-popover').forEach(m => m.classList.add('hidden'));
        }
        if (!e.target.closest('.widget-card.is-tb-active')) {
            document.querySelectorAll('.widget-card.is-tb-active').forEach(c => c.classList.remove('is-tb-active'));
        }
    });

    document.getElementById('extraWidgetsMenuBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        userMenu?.classList.add('hidden');
        screenMenu?.classList.add('hidden');
        saveExportMenu?.classList.add('hidden');
        closeWidgetSettingsPopover();

        const pop = document.getElementById('extraWidgetsPopover');
        const btn = document.getElementById('extraWidgetsMenuBtn');
        if (!pop || !btn) return;

        const isCurrentlyHidden = pop.classList.contains('hidden');
        if (!isCurrentlyHidden) {
            pop.classList.add('hidden');
            return;
        }

        pop.classList.remove('hidden');
        const scale = getBoardScale();
        const { width: vw } = getBoardViewport();
        const btnRect = btn.getBoundingClientRect();
        const popW = pop.offsetWidth || 208;
        const popH = pop.offsetHeight || 135;
        const left = Math.max(12, Math.min(vw - popW - 12, (btnRect.right / scale) - popW));
        const top = Math.max(12, (btnRect.top / scale) - popH - 10);
        pop.style.left = `${left}px`;
        pop.style.top = `${top}px`;
        refreshIcons();
    });

    document.getElementById('closeWidgetPopoverBtn')?.addEventListener('click', () => {
        closeWidgetSettingsPopover();
    });

    document.getElementById('modalCloseBtn')?.addEventListener('click', closeModal);
    document.getElementById('modalCancelBtn')?.addEventListener('click', closeModal);
    document.getElementById('appModalOverlay')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) closeModal();
    });
    document.getElementById('modalConfirmBtn')?.addEventListener('click', async () => {
        const fn = activeModalConfirm;
        if (typeof fn === 'function') {
            const result = await fn();
            if (result === false) return;
        }
        closeModal();
    });

    document.querySelectorAll('[data-add-widget]').forEach(btn => {
        btn.addEventListener('click', () => {
            const type = btn.getAttribute('data-add-widget');
            document.getElementById('extraWidgetsPopover')?.classList.add('hidden');
            if (type) addWidgetToActiveScreen(type);
        });
    });

    document.getElementById('hideBarsBtn')?.addEventListener('click', () => setBarsHidden(true));
    document.getElementById('showBarsFloatingBtn')?.addEventListener('click', () => setBarsHidden(false));
    document.getElementById('toggleWidgetsVisibilityBtn')?.addEventListener('click', () => {
        setWidgetsHidden(!state.widgetsHidden, false);
    });
    document.getElementById('snapModeToggleBtn')?.addEventListener('click', () => {
        setSnapModeEnabled(!state.snapEnabled, true);
    });

    const toggleBgVideoPlayPause = () => {
        const screen = getActiveScreen();
        if (!screen || screen.bgType !== 'video') return;
        state.bgVideoPaused = !state.bgVideoPaused;
        const vidEl = document.querySelector('#bgVideoLayer video');
        if (vidEl) {
            if (state.bgVideoPaused) vidEl.pause();
            else vidEl.play().catch(() => {});
        } else {
            postYouTubeBgCommand(state.bgVideoPaused ? 'pauseVideo' : 'playVideo');
        }
        syncBgVideoControlsUI(screen);
    };

    const toggleBoardFullscreen = async () => {
        const isFs = Boolean(
            document.fullscreenElement ||
            document.webkitFullscreenElement ||
            document.mozFullScreenElement ||
            document.msFullscreenElement
        );
        try {
            if (!isFs) {
                const docEl = document.documentElement;
                if (docEl.requestFullscreen) await docEl.requestFullscreen();
                else if (docEl.webkitRequestFullscreen) await docEl.webkitRequestFullscreen();
            } else {
                if (document.exitFullscreen) await document.exitFullscreen();
                else if (document.webkitExitFullscreen) await document.webkitExitFullscreen();
            }
        } catch (_) {
            showToast('Fullscreen is restricted by the parent frame.');
        }
        syncFullscreenButtonUI();
    };

    document.addEventListener('keydown', (e) => {
        const modalOverlay = document.getElementById('appModalOverlay');
        const isModalOpen = modalOverlay && !modalOverlay.classList.contains('hidden');
        if (isModalOpen) {
            if (e.key === 'Escape') {
                e.preventDefault();
                closeModal();
            }
            return;
        }

        if (e.key === 'Escape' && document.querySelector('.widget-card.is-video-fill-board')) {
            e.preventDefault();
            exitAllVideoFillBoards();
            return;
        }

        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const active = document.activeElement;
        if (active && (
            active.tagName === 'INPUT' ||
            active.tagName === 'TEXTAREA' ||
            active.tagName === 'SELECT' ||
            active.isContentEditable
        )) {
            return;
        }

        if (e.key === 'b' || e.key === 'B') {
            e.preventDefault();
            setBarsHidden(!state.barsHidden);
        } else if (e.key === 'h' || e.key === 'H') {
            e.preventDefault();
            setWidgetsHidden(!state.widgetsHidden, false);
        } else if (e.key === 'f' || e.key === 'F') {
            e.preventDefault();
            toggleBoardFullscreen();
        } else if (e.key === 't' || e.key === 'T') {
            e.preventDefault();
            addWidgetToActiveScreen('textbox');
        } else if (e.key === 'c' || e.key === 'C') {
            e.preventDefault();
            addWidgetToActiveScreen('timer');
        } else if (e.key === 'k' || e.key === 'K') {
            const screen = getActiveScreen();
            if (screen && screen.bgType === 'video' && (screen.bgVideoUrl || '').trim()) {
                e.preventDefault();
                toggleBgVideoPlayPause();
            }
        }
    });

    document.getElementById('fullscreenToggleBtn')?.addEventListener('click', toggleBoardFullscreen);
    ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange'].forEach(evtName => {
        document.addEventListener(evtName, syncFullscreenButtonUI);
    });
    syncFullscreenButtonUI();

    let lastNonZeroBgVol = 60;
    const toggleBgVideoMute = () => {
        const screen = getActiveScreen();
        if (!screen || screen.bgType !== 'video') return;
        const curVol = getBgVideoEffectiveVolume(screen);
        if (curVol > 0) {
            lastNonZeroBgVol = curVol;
            setBgVideoVolumeLevel(screen, 0, true);
        } else {
            setBgVideoVolumeLevel(screen, lastNonZeroBgVol || 60, true);
        }
    };

    document.getElementById('bgVideoMuteChipBtn')?.addEventListener('click', toggleBgVideoMute);
    document.getElementById('bgVidMuteBtn')?.addEventListener('click', toggleBgVideoMute);

    const bgVidVolumeSlider = document.getElementById('bgVidVolumeSlider');
    bgVidVolumeSlider?.addEventListener('input', (e) => {
        const screen = getActiveScreen();
        if (!screen || screen.bgType !== 'video') return;
        const val = Number(e.target.value) || 0;
        if (val > 0) lastNonZeroBgVol = val;
        setBgVideoVolumeLevel(screen, val, false);
    });
    bgVidVolumeSlider?.addEventListener('change', () => {
        scheduleWorkspaceSave();
    });

    const bgVidScrubSlider = document.getElementById('bgVidScrubSlider');
    bgVidScrubSlider?.addEventListener('pointerdown', () => {
        state.bgVideoScrubbing = true;
    });
    bgVidScrubSlider?.addEventListener('input', (e) => {
        const screen = getActiveScreen();
        if (!screen || screen.bgType !== 'video') return;
        const { duration } = getBgVideoPlaybackMetrics();
        if (duration > 0) {
            const ratio = Math.max(0, Math.min(1, (Number(e.target.value) || 0) / 1000));
            const targetSec = ratio * duration;
            const curEl = document.getElementById('bgVidCurrentTime');
            if (curEl) curEl.textContent = formatVideoTimestamp(targetSec);
            seekBgVideoToSeconds(targetSec);
        }
    });
    const endBgVideoScrub = () => {
        state.bgVideoScrubbing = false;
    };
    bgVidScrubSlider?.addEventListener('pointerup', endBgVideoScrub);
    bgVidScrubSlider?.addEventListener('change', endBgVideoScrub);

    document.getElementById('bgVidPlayPauseBtn')?.addEventListener('click', toggleBgVideoPlayPause);

    document.getElementById('bgVidRestartBtn')?.addEventListener('click', () => {
        const screen = getActiveScreen();
        if (!screen || screen.bgType !== 'video') return;
        state.bgVideoPaused = false;
        const vidEl = document.querySelector('#bgVideoLayer video');
        if (vidEl) {
            vidEl.currentTime = 0;
            vidEl.play().catch(() => {});
        } else {
            seekBgVideoToSeconds(0);
            postYouTubeBgCommand('playVideo');
        }
        const scrubEl = document.getElementById('bgVidScrubSlider');
        const curEl = document.getElementById('bgVidCurrentTime');
        if (scrubEl) scrubEl.value = '0';
        if (curEl) curEl.textContent = '0:00';
        syncBgVideoControlsUI(screen);
    });

    document.getElementById('bgVidDimToggleBtn')?.addEventListener('click', () => {
        const screen = getActiveScreen();
        if (!screen || screen.bgType !== 'video') return;
        screen.bgVideoDim = !(screen.bgVideoDim !== false);
        const dimOverlay = document.getElementById('bgVideoDimOverlay');
        if (dimOverlay) dimOverlay.style.opacity = screen.bgVideoDim ? '1' : '0';
        syncBgVideoControlsUI(screen);
        scheduleWorkspaceSave();
    });

    document.getElementById('bgVidChangeBtn')?.addEventListener('click', () => {
        document.getElementById('openBgModalBtn')?.click();
    });

window.openRosterManagerModal = function openRosterManagerModal(initialPeriodName = '', initialTab = 'students') {
    const teacher = getActiveTeacher();
    if (!teacher) return;
    if (!teacher.rosters || typeof teacher.rosters !== 'object') {
        teacher.rosters = {};
    }
    const visibleRosterEntries = Object.entries(teacher.rosters).filter(([name]) => !String(name).startsWith('__'));
    if (visibleRosterEntries.length === 0) {
        teacher.rosters['1st Period Bio'] = ['Maya', 'Liam', 'Sofia', 'Noah', 'Elena', 'Marcus'];
    }

    const dedupeStudents = (arr) => {
        const out = [];
        const seen = new Set();
        (Array.isArray(arr) ? arr : []).forEach(s => {
            const name = String(s || '').trim();
            if (name && !seen.has(name)) {
                seen.add(name);
                out.push(name);
            }
        });
        return out;
    };
    const parseNames = (raw) => dedupeStudents(
        String(raw || '').split(/[\n,]+/).map(s => s.trim()).filter(Boolean)
    );

    const rawAllRules = (teacher.rosters.__rosterRules && typeof teacher.rosters.__rosterRules === 'object' && !Array.isArray(teacher.rosters.__rosterRules))
        ? teacher.rosters.__rosterRules
        : {};

    let workingEntries = Object.entries(teacher.rosters)
        .filter(([name]) => !String(name).startsWith('__'))
        .map(([name, students]) => {
            const cleanStudents = dedupeStudents(students);
            return {
                originalName: name,
                name,
                students: cleanStudents,
                rules: sanitizePeriodRosterRules(cleanStudents, rawAllRules[name])
            };
        });

    let selectedIdx = 0;
    if (initialPeriodName) {
        const matchIdx = workingEntries.findIndex(e => e.name === initialPeriodName);
        if (matchIdx >= 0) selectedIdx = matchIdx;
    }
    let activeTab = ['students', 'bulk', 'periods'].includes(initialTab) ? initialTab : 'students';
    let selectedStudent = workingEntries[selectedIdx]?.students[0] || '';
    let studentSearchQuery = '';
    const renameMap = new Map();

    openModal({
        title: `${teacher.name} — Class Rosters & Grouping Rules`,
        confirmText: 'Save Rosters',
        wide: true,
        bodyHtml: `
            <div class="space-y-3 text-xs">
                <div class="flex flex-wrap items-center gap-1.5">
                    <select id="rosterModalSelect" class="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-800 outline-none focus:border-teal-500"></select>
                    <button type="button" id="focusRenameRosterBtn" title="Edit Roster Name" class="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 font-bold text-slate-700 shrink-0 transition">
                        <i data-lucide="pencil" class="w-3.5 h-3.5 text-teal-700"></i>
                        <span>Rename</span>
                    </button>
                    <button type="button" id="addNewRosterPeriodBtn" class="px-2.5 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 font-bold text-teal-800 shrink-0 transition">+ Period</button>
                </div>

                <div id="rosterRenameBox" class="p-2 rounded-xl bg-slate-50 border border-slate-200/80 transition">
                    <div class="flex items-center justify-between mb-1">
                        <label for="rosterRenameInput" class="font-bold text-slate-700 flex items-center gap-1">
                            <i data-lucide="tag" class="w-3 h-3 text-teal-600"></i>
                            <span>Roster / Period Name</span>
                        </label>
                        <span class="text-[10px] font-semibold text-slate-400">Type to rename active roster</span>
                    </div>
                    <input id="rosterRenameInput" type="text" placeholder="e.g., 1st Period Bio" class="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-bold text-slate-800 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none" />
                </div>

                <div class="roster-modal-tabs">
                    <button type="button" data-roster-tab="students" class="roster-tab-btn">Students &amp; Rules</button>
                    <button type="button" data-roster-tab="bulk" class="roster-tab-btn">Bulk Paste</button>
                    <button type="button" data-roster-tab="periods" class="roster-tab-btn">Manage Periods</button>
                </div>

                <div id="rosterTabStudents" class="space-y-2.5">
                    <div class="flex flex-wrap items-center gap-1.5">
                        <input id="rosterAddStudentInput" type="text" placeholder="Add student name (or comma-separated)..." autocomplete="off" style="min-width: 180px;" class="flex-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white focus:border-teal-500 outline-none font-semibold text-slate-800" />
                        <button type="button" id="rosterAddStudentBtn" class="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-extrabold shrink-0 transition">
                            <i data-lucide="plus" class="w-3.5 h-3.5"></i>
                            <span>Add Student</span>
                        </button>
                        <input id="rosterStudentSearchInput" type="text" placeholder="Filter students..." autocomplete="off" style="width: 150px;" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-teal-500 outline-none font-semibold text-slate-700" />
                        <span id="rosterRulesSummaryBadge" class="text-[10px] font-extrabold px-2 py-1 rounded-full bg-slate-100 text-slate-600 shrink-0">0 rules</span>
                    </div>
                    <div class="roster-split-layout">
                        <div class="roster-pane">
                            <div class="px-2.5 py-2 border-b border-slate-200/80 flex items-center justify-between bg-white">
                                <span class="text-[11px] font-extrabold text-slate-700">Students</span>
                                <span id="rosterListCountLabel" class="text-[10px] font-bold text-slate-400">0</span>
                            </div>
                            <div id="rosterStudentList" class="roster-student-list"></div>
                        </div>
                        <div class="roster-pane">
                            <div id="rosterStudentInspector" class="p-3 flex flex-col gap-3 h-full overflow-y-auto" style="max-height: 315px;"></div>
                        </div>
                    </div>
                </div>

                <div id="rosterTabBulk" class="hidden space-y-1.5">
                    <div class="flex items-center justify-between">
                        <label class="font-bold text-slate-700">Student Names (one per line or comma-separated)</label>
                        <span id="rosterStudentCountBadge" class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">0 students</span>
                    </div>
                    <textarea id="rosterStudentsTextarea" rows="8" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none"></textarea>
                    <p class="text-[10px] text-slate-500">Existing pairing &amp; exclusion rules are kept automatically for students whose names stay on the list.</p>
                </div>

                <div id="rosterTabPeriods" class="hidden space-y-1.5">
                    <div class="flex items-center justify-between">
                        <span class="font-bold text-slate-700">Saved Rosters Order</span>
                        <span class="text-[10px] font-semibold text-slate-400">Drag or use arrows to reorder</span>
                    </div>
                    <div id="rosterOrderList" class="space-y-1.5 overflow-y-auto pr-0.5" style="max-height: 260px;"></div>
                </div>
            </div>
        `,
        onConfirm: () => {
            const renameInp = document.getElementById('rosterRenameInput');
            const txt = document.getElementById('rosterStudentsTextarea');

            if (workingEntries[selectedIdx]) {
                const typedName = (renameInp?.value || '').trim();
                if (typedName) {
                    const oldName = workingEntries[selectedIdx].name;
                    if (oldName !== typedName) {
                        const duplicateIdx = workingEntries.findIndex((item, i) => i !== selectedIdx && item.name.toLowerCase() === typedName.toLowerCase());
                        if (duplicateIdx === -1) {
                            renameMap.set(oldName, typedName);
                            workingEntries[selectedIdx].name = typedName;
                        } else {
                            showToast(`"${typedName}" already exists — keeping "${oldName}".`);
                        }
                    }
                }
                if (activeTab === 'bulk' && txt) {
                    workingEntries[selectedIdx].students = parseNames(txt.value);
                }
                workingEntries[selectedIdx].rules = sanitizePeriodRosterRules(
                    workingEntries[selectedIdx].students,
                    workingEntries[selectedIdx].rules
                );
            }

            const orderedRosters = {};
            Object.entries(teacher.rosters || {}).forEach(([k, v]) => {
                if (String(k).startsWith('__') && k !== '__rosterRules') {
                    orderedRosters[k] = v;
                }
            });
            const nextRulesByPeriod = {};
            let totalRulePairs = 0;
            workingEntries.forEach(entry => {
                const finalKey = entry.name.trim() || 'Period';
                const cleanStudents = dedupeStudents(entry.students);
                const cleanRules = sanitizePeriodRosterRules(cleanStudents, entry.rules);
                orderedRosters[finalKey] = cleanStudents;
                const rCount = countPeriodRosterRules(cleanRules).total;
                if (rCount > 0) {
                    nextRulesByPeriod[finalKey] = cleanRules;
                    totalRulePairs += rCount;
                }
            });
            if (Object.keys(nextRulesByPeriod).length > 0) {
                orderedRosters.__rosterRules = nextRulesByPeriod;
            }
            teacher.rosters = orderedRosters;

            if (renameMap.size > 0) {
                const resolveFinalName = (initial) => {
                    let cur = initial;
                    const visited = new Set();
                    while (renameMap.has(cur) && !visited.has(cur)) {
                        visited.add(cur);
                        cur = renameMap.get(cur);
                    }
                    return cur;
                };

                state.screens.forEach(scr => {
                    if (scr.teacherId !== teacher.id || !Array.isArray(scr.widgets)) return;
                    scr.widgets.forEach(w => {
                        if (w.type === 'picker' && w.data && w.data.period) {
                            w.data.period = resolveFinalName(w.data.period);
                        }
                    });
                });
            }

            loadActiveScreenToCanvas();
            scheduleWorkspaceSave();
            const activeEntry = workingEntries[selectedIdx] || workingEntries[0];
            showToast(`Saved ${workingEntries.length} roster${workingEntries.length === 1 ? '' : 's'} (${activeEntry?.students.length || 0} students${totalRulePairs ? `, ${totalRulePairs} rule${totalRulePairs === 1 ? '' : 's'}` : ''}).`);
        }
    });

    setTimeout(() => {
        const sel = document.getElementById('rosterModalSelect');
        const renameBox = document.getElementById('rosterRenameBox');
        const renameInp = document.getElementById('rosterRenameInput');
        const txt = document.getElementById('rosterStudentsTextarea');
        const countBadge = document.getElementById('rosterStudentCountBadge');
        const orderList = document.getElementById('rosterOrderList');
        const tabStudentsEl = document.getElementById('rosterTabStudents');
        const tabBulkEl = document.getElementById('rosterTabBulk');
        const tabPeriodsEl = document.getElementById('rosterTabPeriods');
        const studentListEl = document.getElementById('rosterStudentList');
        const inspectorEl = document.getElementById('rosterStudentInspector');
        const listCountEl = document.getElementById('rosterListCountLabel');
        const rulesSummaryEl = document.getElementById('rosterRulesSummaryBadge');
        const addStudentInp = document.getElementById('rosterAddStudentInput');
        const addStudentBtn = document.getElementById('rosterAddStudentBtn');
        const searchStudentInp = document.getElementById('rosterStudentSearchInput');

        const highlightAndFocusRename = () => {
            if (!renameInp) return;
            renameBox?.classList.add('ring-2', 'ring-teal-500/40', 'bg-teal-50/40');
            renameInp.focus();
            renameInp.select();
            setTimeout(() => {
                renameBox?.classList.remove('ring-2', 'ring-teal-500/40', 'bg-teal-50/40');
            }, 1100);
        };

        const updateCountBadge = () => {
            if (!countBadge || !txt) return;
            const cnt = parseNames(txt.value).length;
            countBadge.textContent = `${cnt} student${cnt === 1 ? '' : 's'}`;
        };

        const commitCurrentEditorToWorking = () => {
            const entry = workingEntries[selectedIdx];
            if (!entry) return;
            if (activeTab === 'bulk' && txt) {
                entry.students = parseNames(txt.value);
                entry.rules = sanitizePeriodRosterRules(entry.students, entry.rules);
            }
            if (renameInp) {
                const nextName = renameInp.value.trim();
                if (nextName && nextName !== entry.name) {
                    const collision = workingEntries.some((it, idx) => idx !== selectedIdx && it.name.toLowerCase() === nextName.toLowerCase());
                    if (!collision) {
                        renameMap.set(entry.name, nextName);
                        entry.name = nextName;
                    }
                }
            }
        };

        const renderStudentRulesPane = () => {
            const current = workingEntries[selectedIdx];
            if (!current || !studentListEl || !inspectorEl) return;
            current.rules = sanitizePeriodRosterRules(current.students, current.rules);
            if (!current.students.includes(selectedStudent)) {
                selectedStudent = current.students[0] || '';
            }

            const counts = countPeriodRosterRules(current.rules);
            if (rulesSummaryEl) {
                rulesSummaryEl.textContent = counts.total === 0
                    ? '0 rules'
                    : `${counts.includePairs} pair · ${counts.excludePairs} excl`;
                rulesSummaryEl.className = counts.total > 0
                    ? 'text-[10px] font-extrabold px-2 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200 shrink-0'
                    : 'text-[10px] font-extrabold px-2 py-1 rounded-full bg-slate-100 text-slate-600 shrink-0';
            }
            if (listCountEl) listCountEl.textContent = String(current.students.length);

            const q = studentSearchQuery.trim().toLowerCase();
            const filteredStudents = current.students.filter(s => !q || s.toLowerCase().includes(q));

            if (filteredStudents.length === 0) {
                studentListEl.innerHTML = `<div class="p-3 text-center text-[11px] text-slate-400 font-semibold">${current.students.length ? 'No students match filter.' : 'Add students above to configure rules.'}</div>`;
            } else {
                studentListEl.innerHTML = filteredStudents.map(name => {
                    const entryRules = current.rules[name] || { include: [], exclude: [] };
                    const incCnt = entryRules.include.length;
                    const excCnt = entryRules.exclude.length;
                    const isActive = name === selectedStudent;
                    return `
                        <div data-select-student="${escapeHtml(name)}" class="roster-student-row ${isActive ? 'is-active' : ''}">
                            <div class="min-w-0 flex-1">
                                <div class="text-xs font-bold text-slate-800 truncate">${escapeHtml(name)}</div>
                                ${(incCnt || excCnt) ? `
                                    <div class="flex flex-wrap items-center gap-1 mt-0.5">
                                        ${incCnt ? `<span class="text-[9px] font-extrabold px-1.5 rounded-full bg-emerald-100 text-emerald-800">Pair: ${incCnt}</span>` : ''}
                                        ${excCnt ? `<span class="text-[9px] font-extrabold px-1.5 rounded-full bg-rose-100 text-rose-800">Excl: ${excCnt}</span>` : ''}
                                    </div>
                                ` : ''}
                            </div>
                            <button type="button" data-remove-student="${escapeHtml(name)}" title="Remove ${escapeHtml(name)}" class="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0 transition">
                                <i data-lucide="x" class="w-3 h-3"></i>
                            </button>
                        </div>
                    `;
                }).join('');
            }

            if (!selectedStudent) {
                inspectorEl.innerHTML = `<div class="my-auto text-center text-slate-400 text-xs font-semibold">Select a student on the left to set pairing &amp; exclusion rules.</div>`;
            } else {
                const others = current.students.filter(s => s !== selectedStudent);
                const myRules = current.rules[selectedStudent] || { include: [], exclude: [] };
                const incSet = new Set(myRules.include);
                const excSet = new Set(myRules.exclude);
                const hasAnyRule = myRules.include.length > 0 || myRules.exclude.length > 0;

                inspectorEl.innerHTML = `
                    <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
                        <div class="min-w-0">
                            <div class="text-xs font-extrabold text-slate-900 truncate">${escapeHtml(selectedStudent)} — Student Options</div>
                            <div class="text-[10px] text-slate-500">Rules apply automatically when forming lab groups.</div>
                        </div>
                        <button type="button" id="rosterClearStudentRulesBtn" ${hasAnyRule ? '' : 'disabled'} class="px-2 py-1 rounded-lg bg-white hover:bg-rose-50 disabled:opacity-35 border border-slate-200 text-[10px] font-bold text-slate-600 hover:text-rose-700 shrink-0 transition">
                            Clear Rules
                        </button>
                    </div>

                    ${others.length === 0 ? `
                        <div class="text-[11px] text-slate-400 font-semibold py-4 text-center">Add at least one more student to create pairing or exclusion rules.</div>
                    ` : `
                        <div class="space-y-1.5">
                            <div class="flex items-center justify-between gap-2">
                                <span class="text-[11px] font-extrabold text-emerald-800">Pairing Inclusion List (Must Pair With)</span>
                                <span class="text-[10px] font-bold text-emerald-700">${myRules.include.length} selected</span>
                            </div>
                            <p class="text-[10px] text-slate-500">Selected classmates will always be placed in the same lab group.</p>
                            <div class="flex flex-wrap gap-1.5">
                                ${others.map(other => {
                                    const on = incSet.has(other);
                                    const isExc = excSet.has(other);
                                    return `<button type="button" data-toggle-include="${escapeHtml(other)}" class="roster-rule-pill ${on ? 'is-include' : ''} ${isExc ? 'is-conflict-hint' : ''}">${on ? '&#10003; ' : '+ '}${escapeHtml(other)}</button>`;
                                }).join('')}
                            </div>
                        </div>

                        <div class="space-y-1.5 pt-2 border-t border-slate-200/70">
                            <div class="flex items-center justify-between gap-2">
                                <span class="text-[11px] font-extrabold text-rose-800">Exclusion List (Keep Apart From)</span>
                                <span class="text-[10px] font-bold text-rose-700">${myRules.exclude.length} selected</span>
                            </div>
                            <p class="text-[10px] text-slate-500">Selected classmates will not be matched into the same lab group.</p>
                            <div class="flex flex-wrap gap-1.5">
                                ${others.map(other => {
                                    const on = excSet.has(other);
                                    const isInc = incSet.has(other);
                                    return `<button type="button" data-toggle-exclude="${escapeHtml(other)}" class="roster-rule-pill ${on ? 'is-exclude' : ''} ${isInc ? 'is-conflict-hint' : ''}">${on ? '&#215; ' : '+ '}${escapeHtml(other)}</button>`;
                                }).join('')}
                            </div>
                        </div>

                        <p class="text-[10px] text-slate-400 pt-1">Rules sync mutually for both students automatically. Setting Pair removes Exclude for that classmate and vice versa.</p>
                    `}
                `;

                inspectorEl.querySelector('#rosterClearStudentRulesBtn')?.addEventListener('click', (e) => {
                    e.stopPropagation();
                    current.rules = clearAllRulesForStudent(current.rules, current.students, selectedStudent);
                    renderStudentRulesPane();
                    renderPeriodsList();
                });

                inspectorEl.querySelectorAll('[data-toggle-include]').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const other = btn.getAttribute('data-toggle-include');
                        const enabled = !incSet.has(other);
                        current.rules = setStudentRosterRule(current.rules, current.students, selectedStudent, other, 'include', enabled);
                        renderStudentRulesPane();
                        renderPeriodsList();
                    });
                });

                inspectorEl.querySelectorAll('[data-toggle-exclude]').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const other = btn.getAttribute('data-toggle-exclude');
                        const enabled = !excSet.has(other);
                        current.rules = setStudentRosterRule(current.rules, current.students, selectedStudent, other, 'exclude', enabled);
                        renderStudentRulesPane();
                        renderPeriodsList();
                    });
                });
            }

            studentListEl.querySelectorAll('[data-select-student]').forEach(row => {
                row.addEventListener('click', (e) => {
                    if (e.target.closest('[data-remove-student]')) return;
                    selectedStudent = row.getAttribute('data-select-student') || '';
                    renderStudentRulesPane();
                });
            });

            studentListEl.querySelectorAll('[data-remove-student]').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const victim = btn.getAttribute('data-remove-student');
                    current.students = current.students.filter(s => s !== victim);
                    current.rules = clearAllRulesForStudent(current.rules, current.students, victim);
                    if (selectedStudent === victim) selectedStudent = current.students[0] || '';
                    if (txt) txt.value = current.students.join('\n');
                    updateCountBadge();
                    renderStudentRulesPane();
                    renderPeriodsList();
                });
            });

            refreshIcons(studentListEl);
        };

        const renderPeriodsList = () => {
            if (!orderList) return;
            const canDelete = workingEntries.length > 1;
            orderList.innerHTML = workingEntries.map((entry, idx) => {
                const isSelected = idx === selectedIdx;
                const rCnt = countPeriodRosterRules(entry.rules).total;
                return `
                    <div draggable="true" data-roster-row="${idx}"
                         class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border transition cursor-pointer ${isSelected ? 'bg-teal-50/90 border-teal-300' : 'bg-slate-50 hover:bg-slate-100 border-slate-200/80'}">
                        <div class="flex items-center gap-2 min-w-0 flex-1">
                            <span class="text-slate-400 cursor-grab active:cursor-grabbing shrink-0" title="Drag to reorder">
                                <i data-lucide="grip-vertical" class="w-3.5 h-3.5"></i>
                            </span>
                            <span class="w-4 h-4 rounded-md ${isSelected ? 'bg-teal-600 text-white' : 'bg-slate-200 text-slate-600'} text-[10px] font-extrabold flex items-center justify-center shrink-0">${idx + 1}</span>
                            <span class="text-xs font-bold text-slate-800 truncate">${escapeHtml(entry.name)}</span>
                            <span class="text-[10px] font-semibold text-slate-400 shrink-0">(${entry.students.length}${rCnt ? ` · ${rCnt} rule${rCnt === 1 ? '' : 's'}` : ''})</span>
                        </div>
                        <div class="flex items-center gap-1 shrink-0">
                            <button type="button" data-quick-rename-roster="${idx}" title="Rename Roster"
                                class="p-1 rounded-lg bg-white hover:bg-teal-50 border border-slate-200 text-slate-600 hover:text-teal-700 transition">
                                <i data-lucide="pencil" class="w-3 h-3"></i>
                            </button>
                            <button type="button" data-move-roster-up="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move Up"
                                class="p-1 rounded-lg bg-white hover:bg-slate-200 disabled:opacity-30 border border-slate-200 text-slate-700 transition">
                                <i data-lucide="arrow-up" class="w-3 h-3"></i>
                            </button>
                            <button type="button" data-move-roster-down="${idx}" ${idx === workingEntries.length - 1 ? 'disabled' : ''} title="Move Down"
                                class="p-1 rounded-lg bg-white hover:bg-slate-200 disabled:opacity-30 border border-slate-200 text-slate-700 transition">
                                <i data-lucide="arrow-down" class="w-3 h-3"></i>
                            </button>
                            ${canDelete ? `
                                <button type="button" data-delete-roster="${idx}" title="Delete Roster"
                                    class="p-1 rounded-lg bg-white hover:bg-rose-50 border border-slate-200 text-slate-400 hover:text-rose-600 transition">
                                    <i data-lucide="trash-2" class="w-3 h-3"></i>
                                </button>
                            ` : ''}
                        </div>
                    </div>
                `;
            }).join('');

            let dragSrcIdx = null;
            orderList.querySelectorAll('[data-roster-row]').forEach(row => {
                row.addEventListener('click', (e) => {
                    if (e.target.closest('button')) return;
                    const nextIdx = Number(row.getAttribute('data-roster-row'));
                    if (nextIdx === selectedIdx) return;
                    commitCurrentEditorToWorking();
                    selectedIdx = nextIdx;
                    selectedStudent = workingEntries[selectedIdx]?.students[0] || '';
                    syncRosterModalUI();
                });

                row.addEventListener('dragstart', (e) => {
                    dragSrcIdx = Number(row.getAttribute('data-roster-row'));
                    row.classList.add('opacity-50');
                    if (e.dataTransfer) {
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', String(dragSrcIdx));
                    }
                });

                row.addEventListener('dragover', (e) => {
                    e.preventDefault();
                    row.classList.add('ring-2', 'ring-teal-500/50');
                });

                row.addEventListener('dragleave', () => {
                    row.classList.remove('ring-2', 'ring-teal-500/50');
                });

                row.addEventListener('drop', (e) => {
                    e.preventDefault();
                    row.classList.remove('ring-2', 'ring-teal-500/50');
                    const targetIdx = Number(row.getAttribute('data-roster-row'));
                    if (dragSrcIdx === null || dragSrcIdx === targetIdx) return;
                    commitCurrentEditorToWorking();
                    const activeObj = workingEntries[selectedIdx];
                    const [moved] = workingEntries.splice(dragSrcIdx, 1);
                    workingEntries.splice(targetIdx, 0, moved);
                    selectedIdx = workingEntries.indexOf(activeObj);
                    syncRosterModalUI();
                });

                row.addEventListener('dragend', () => {
                    row.classList.remove('opacity-50', 'ring-2', 'ring-teal-500/50');
                });
            });

            orderList.querySelectorAll('[data-quick-rename-roster]').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const idx = Number(btn.getAttribute('data-quick-rename-roster'));
                    if (idx !== selectedIdx) {
                        commitCurrentEditorToWorking();
                        selectedIdx = idx;
                        selectedStudent = workingEntries[selectedIdx]?.students[0] || '';
                        syncRosterModalUI();
                    }
                    highlightAndFocusRename();
                });
            });

            orderList.querySelectorAll('[data-move-roster-up]').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const idx = Number(btn.getAttribute('data-move-roster-up'));
                    if (idx <= 0) return;
                    commitCurrentEditorToWorking();
                    const activeObj = workingEntries[selectedIdx];
                    [workingEntries[idx - 1], workingEntries[idx]] = [workingEntries[idx], workingEntries[idx - 1]];
                    selectedIdx = workingEntries.indexOf(activeObj);
                    syncRosterModalUI();
                });
            });

            orderList.querySelectorAll('[data-move-roster-down]').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const idx = Number(btn.getAttribute('data-move-roster-down'));
                    if (idx < 0 || idx >= workingEntries.length - 1) return;
                    commitCurrentEditorToWorking();
                    const activeObj = workingEntries[selectedIdx];
                    [workingEntries[idx], workingEntries[idx + 1]] = [workingEntries[idx + 1], workingEntries[idx]];
                    selectedIdx = workingEntries.indexOf(activeObj);
                    syncRosterModalUI();
                });
            });

            orderList.querySelectorAll('[data-delete-roster]').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const idx = Number(btn.getAttribute('data-delete-roster'));
                    if (workingEntries.length <= 1) return;
                    commitCurrentEditorToWorking();
                    const activeObj = workingEntries[selectedIdx];
                    workingEntries.splice(idx, 1);
                    const nextIdx = workingEntries.indexOf(activeObj);
                    selectedIdx = nextIdx !== -1 ? nextIdx : Math.min(idx, workingEntries.length - 1);
                    selectedStudent = workingEntries[selectedIdx]?.students[0] || '';
                    syncRosterModalUI();
                });
            });

            refreshIcons(orderList);
        };

        const syncRosterModalUI = () => {
            if (!sel || !renameInp || !txt) return;
            if (selectedIdx >= workingEntries.length) selectedIdx = Math.max(0, workingEntries.length - 1);
            const current = workingEntries[selectedIdx];

            sel.innerHTML = workingEntries.map((entry, idx) => {
                const rCnt = countPeriodRosterRules(entry.rules).total;
                return `<option value="${idx}" ${idx === selectedIdx ? 'selected' : ''}>${escapeHtml(entry.name)} (${entry.students.length}${rCnt ? ` · ${rCnt} rule${rCnt === 1 ? '' : 's'}` : ''})</option>`;
            }).join('');

            renameInp.value = current ? current.name : '';
            txt.value = current ? current.students.join('\n') : '';
            updateCountBadge();

            document.querySelectorAll('[data-roster-tab]').forEach(btn => {
                btn.classList.toggle('is-active', btn.getAttribute('data-roster-tab') === activeTab);
            });
            tabStudentsEl?.classList.toggle('hidden', activeTab !== 'students');
            tabBulkEl?.classList.toggle('hidden', activeTab !== 'bulk');
            tabPeriodsEl?.classList.toggle('hidden', activeTab !== 'periods');

            renderStudentRulesPane();
            renderPeriodsList();
            refreshIcons();
        };

        const addStudentsFromInput = () => {
            const current = workingEntries[selectedIdx];
            if (!current || !addStudentInp) return;
            const incoming = parseNames(addStudentInp.value);
            if (!incoming.length) {
                addStudentInp.focus();
                return;
            }
            const existingSet = new Set(current.students.map(s => s.toLowerCase()));
            let lastAdded = '';
            let addedCount = 0;
            incoming.forEach(name => {
                if (!existingSet.has(name.toLowerCase())) {
                    existingSet.add(name.toLowerCase());
                    current.students.push(name);
                    lastAdded = name;
                    addedCount++;
                }
            });
            addStudentInp.value = '';
            if (lastAdded) selectedStudent = lastAdded;
            if (txt) txt.value = current.students.join('\n');
            updateCountBadge();
            syncRosterModalUI();
            if (addedCount === 0) {
                showToast('Those student names are already on this roster.');
            }
            addStudentInp.focus();
        };

        syncRosterModalUI();

        document.querySelectorAll('[data-roster-tab]').forEach(btn => {
            btn.addEventListener('click', () => {
                const nextTab = btn.getAttribute('data-roster-tab');
                if (!nextTab || nextTab === activeTab) return;
                commitCurrentEditorToWorking();
                activeTab = nextTab;
                syncRosterModalUI();
            });
        });

        addStudentBtn?.addEventListener('click', addStudentsFromInput);
        addStudentInp?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                addStudentsFromInput();
            }
        });
        searchStudentInp?.addEventListener('input', (e) => {
            studentSearchQuery = e.target.value;
            renderStudentRulesPane();
        });

        sel?.addEventListener('change', (e) => {
            commitCurrentEditorToWorking();
            selectedIdx = Number(e.target.value) || 0;
            selectedStudent = workingEntries[selectedIdx]?.students[0] || '';
            syncRosterModalUI();
        });

        renameInp?.addEventListener('input', () => {
            const current = workingEntries[selectedIdx];
            if (!current || !sel) return;
            const typed = renameInp.value.trim();
            if (typed && sel.options[selectedIdx]) {
                const rCnt = countPeriodRosterRules(current.rules).total;
                sel.options[selectedIdx].textContent = `${typed} (${current.students.length}${rCnt ? ` · ${rCnt} rule${rCnt === 1 ? '' : 's'}` : ''})`;
            }
        });

        renameInp?.addEventListener('blur', () => {
            commitCurrentEditorToWorking();
            syncRosterModalUI();
        });

        txt?.addEventListener('input', () => {
            updateCountBadge();
        });

        document.getElementById('focusRenameRosterBtn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            highlightAndFocusRename();
        });

        document.getElementById('addNewRosterPeriodBtn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            commitCurrentEditorToWorking();
            let nextNum = workingEntries.length + 1;
            let candidate = `Period ${nextNum}`;
            while (workingEntries.some(it => it.name.toLowerCase() === candidate.toLowerCase())) {
                nextNum += 1;
                candidate = `Period ${nextNum}`;
            }
            const defaultStudents = ['Student 1', 'Student 2', 'Student 3', 'Student 4'];
            workingEntries.push({
                originalName: candidate,
                name: candidate,
                students: defaultStudents,
                rules: {}
            });
            selectedIdx = workingEntries.length - 1;
            selectedStudent = defaultStudents[0];
            syncRosterModalUI();
            highlightAndFocusRename();
        });
    }, 20);
};

    document.getElementById('manageRostersBtn')?.addEventListener('click', () => {
        userMenu?.classList.add('hidden');
        window.openRosterManagerModal();
    });

    document.getElementById('newScreenBtn')?.addEventListener('click', () => {
        screenMenu?.classList.add('hidden');
        const teacher = getActiveTeacher();
        if (!teacher) return;
        const existing = getTeacherScreens(teacher.id);
        if (existing.length >= MAX_SCREENS_PER_USER) {
            showToast(`Maximum of ${MAX_SCREENS_PER_USER} screens per teacher reached.`);
            return;
        }
        const agendas = ensureTeacherAgendas(teacher);
        openModal({
            title: `New Screen (${existing.length + 1} of ${MAX_SCREENS_PER_USER})`,
            confirmText: 'Create Screen',
            bodyHtml: `
                <div class="space-y-3 text-xs">
                    <div>
                        <label class="block font-bold text-slate-700 mb-1">Screen Name</label>
                        <input id="newScreenNameInput" type="text" value="Period ${existing.length + 1} Board" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none" />
                    </div>
                </div>
            `,
            onConfirm: () => {
                const screenName = document.getElementById('newScreenNameInput')?.value.trim() || `Screen ${existing.length + 1}`;
                const created = createBoardScreen({
                    teacherId: teacher.id,
                    name: screenName,
                    initialAgendaId: agendas[0]?.id
                });
                state.screens.push(created);
                state.activeScreenId = created.id;
                renderTeacherUI();
                renderScreenDropdown();
                loadActiveScreenToCanvas();
                scheduleWorkspaceSave();
                showToast(`Created "${screenName}".`);
            }
        });
        setTimeout(() => {
            const inp = document.getElementById('newScreenNameInput');
            inp?.focus();
            inp?.select();
        }, 20);
    });

    document.getElementById('renameScreenBtn')?.addEventListener('click', () => {
        screenMenu?.classList.add('hidden');
        const screen = getActiveScreen();
        if (!screen) return;
        openModal({
            title: 'Rename Screen',
            confirmText: 'Rename',
            bodyHtml: `
                <div class="space-y-3 text-xs">
                    <div>
                        <label class="block font-bold text-slate-700 mb-1">Screen Name</label>
                        <input id="renameScreenInput" type="text" value="${escapeHtml(screen.name)}" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none" />
                    </div>
                </div>
            `,
            onConfirm: () => {
                const nextName = document.getElementById('renameScreenInput')?.value.trim();
                if (!nextName) return;
                screen.name = nextName;
                renderScreenDropdown();
                scheduleWorkspaceSave();
                showToast(`Renamed screen to "${nextName}".`);
            }
        });
        setTimeout(() => {
            const inp = document.getElementById('renameScreenInput');
            inp?.focus();
            inp?.select();
        }, 20);
    });

    document.getElementById('shareScreenBtn')?.addEventListener('click', () => {
        screenMenu?.classList.add('hidden');
        const activeTeacher = getActiveTeacher();
        const activeScreen = getActiveScreen();
        if (!activeTeacher || !activeScreen) return;
        const others = state.teachers.filter(t => t.id !== activeTeacher.id);
        if (!others.length) {
            showToast('Add another teacher profile first to clone screens.');
            return;
        }
        openModal({
            title: 'Clone Screen to Teammate',
            confirmText: 'Clone Screen',
            bodyHtml: `
                <div class="space-y-3 text-xs">
                    <p class="text-slate-600">Send a copy of <strong>${escapeHtml(activeScreen.name)}</strong> to another teacher's profile:</p>
                    <select id="cloneTargetTeacherSelect" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold text-slate-800">
                        ${others.map(t => {
                            const countText = state.loadedTeacherIds.has(t.id)
                                ? `${getTeacherScreens(t.id).length}/${MAX_SCREENS_PER_USER} screens`
                                : (t.subject || 'Science');
                            return `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)} (${escapeHtml(countText)})</option>`;
                        }).join('')}
                    </select>
                </div>
            `,
            onConfirm: async () => {
                const targetId = document.getElementById('cloneTargetTeacherSelect')?.value;
                const targetTeacher = await ensureTeacherBoardLoaded(targetId) || state.teachers.find(t => t.id === targetId);
                if (!targetTeacher) return;
                const targetScreens = getTeacherScreens(targetTeacher.id);
                if (targetScreens.length >= MAX_SCREENS_PER_USER) {
                    showToast(`${targetTeacher.name} already has ${MAX_SCREENS_PER_USER} screens.`);
                    return false;
                }
                const cloned = JSON.parse(JSON.stringify(activeScreen));
                cloned.id = uid('screen');
                cloned.teacherId = targetTeacher.id;
                cloned.name = `${activeScreen.name} (Copy)`;
                cloned.widgets = (cloned.widgets || []).map(w => ({ ...w, id: uid('w') }));
                state.screens.push(cloned);
                renderTeacherUI();
                scheduleWorkspaceSave(false, [targetTeacher.id]);
                showToast(`Cloned "${activeScreen.name}" to ${targetTeacher.name}!`);
            }
        });
    });

    document.getElementById('openBgModalBtn')?.addEventListener('click', () => {
        const screen = getActiveScreen();
        const teacher = getActiveTeacher();
        if (!screen || !teacher) return;
        const presets = ensureTeacherVideoPresets(teacher);
        let dailyOffset = 0;

        const renderPresetGridHtml = () => {
            return presets.map((slot, idx) => {
                const hasUrl = Boolean(slot.url);
                const thumb = getVideoThumbnailInfo(slot.url);
                const displayTitle = slot.title || (hasUrl ? `Saved Video ${idx + 1}` : `Empty Slot ${idx + 1}`);
                let previewHtml = '';
                if (!hasUrl) {
                    previewHtml = `
                        <div class="w-full h-full flex flex-col items-center justify-center bg-slate-100 text-slate-400 gap-1">
                            <i data-lucide="plus-circle" class="w-5 h-5"></i>
                            <span class="text-[10px] font-bold">Add Video</span>
                        </div>
                    `;
                } else if (thumb.type === 'youtube') {
                    previewHtml = `
                        <img src="${escapeHtml(thumb.src)}" data-fallback-src="${escapeHtml(thumb.fallbackSrc)}" alt="${escapeHtml(displayTitle)}" class="w-full h-full object-cover" />
                        <div class="absolute inset-0 bg-black/25 flex items-center justify-center">
                            <span class="w-7 h-7 rounded-full bg-white/95 text-indigo-600 flex items-center justify-center shadow">
                                <i data-lucide="play" class="w-3.5 h-3.5 fill-current"></i>
                            </span>
                        </div>
                    `;
                } else {
                    previewHtml = `
                        <video src="${escapeHtml(thumb.src)}#t=1" muted preload="metadata" class="w-full h-full object-cover bg-slate-900"></video>
                        <div class="absolute inset-0 bg-black/25 flex items-center justify-center">
                            <span class="w-7 h-7 rounded-full bg-white/95 text-indigo-600 flex items-center justify-center shadow">
                                <i data-lucide="play" class="w-3.5 h-3.5 fill-current"></i>
                            </span>
                        </div>
                    `;
                }

                return `
                    <div class="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-2xs flex flex-col">
                        <button type="button" data-vpreset-card="${idx}" class="group text-left w-full flex flex-col focus:outline-none">
                            <div class="relative w-full h-20 bg-slate-900 overflow-hidden">
                                ${previewHtml}
                            </div>
                            <div class="px-2.5 py-1.5 flex items-center justify-between gap-1 bg-white">
                                <span class="text-[11px] font-extrabold text-slate-800 truncate">${escapeHtml(displayTitle)}</span>
                                <i data-lucide="more-vertical" class="w-3.5 h-3.5 text-slate-400 shrink-0"></i>
                            </div>
                        </button>
                        <div data-vpreset-actions="${idx}" class="hidden px-2.5 pb-2.5 pt-1 border-t border-slate-100 bg-slate-50 space-y-1.5">
                            ${hasUrl ? `
                                <button type="button" data-vpreset-play="${idx}" class="w-full py-1 px-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-extrabold">Play as Background</button>
                            ` : ''}
                            <button type="button" data-vpreset-edit="${idx}" class="w-full py-1 px-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-bold">${hasUrl ? 'Edit Link / Label' : 'Input Video Link'}</button>
                            ${hasUrl ? `
                                <button type="button" data-vpreset-remove="${idx}" class="w-full py-1 px-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10px] font-bold">Remove Video Link</button>
                            ` : ''}
                        </div>
                    </div>
                `;
            }).join('');
        };

        openModal({
            title: 'Screen Background & Daily Wallpapers',
            showFooter: false,
            bodyHtml: `
                <div class="space-y-4 text-xs">
                    <div>
                        <div class="flex items-center justify-between mb-1.5">
                            <span class="font-extrabold text-slate-800">Daily Recommended Wallpapers</span>
                            <button type="button" id="shuffleDailyWallpapersBtn" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-bold transition">
                                <i data-lucide="refresh-cw" class="w-3 h-3"></i>
                                <span>Shuffle</span>
                            </button>
                        </div>
                        <div id="dailyWallpapersContainer" class="daily-wallpapers-grid">
                            ${renderWallpaperCardsHtml(getDailyWallpapersForDate(getDateKey(), 6, 0), screen)}
                        </div>
                    </div>

                    <div>
                        <div class="font-extrabold text-slate-800 mb-1.5">Science Topic Collections</div>
                        <div class="topic-banner-list">
                            ${WALLPAPER_TOPIC_COLLECTIONS.map(topic => `
                                <button type="button" data-open-topic="${topic.id}" class="topic-banner-card">
                                    <div class="topic-banner-visual">
                                        <img src="${escapeHtml(topic.bannerThumbUrl || topic.bannerUrl)}" alt="${escapeHtml(topic.title)}" loading="lazy" decoding="async" />
                                        <div class="topic-banner-scrim">
                                            <div>
                                                <div class="text-xs font-extrabold">${escapeHtml(topic.title)}</div>
                                                <div class="text-[10px] text-white/85 line-clamp-1">${escapeHtml(topic.description)}</div>
                                            </div>
                                            <span class="px-2 py-1 rounded-lg bg-white/20 backdrop-blur-xs text-[10px] font-extrabold shrink-0">${topic.wallpapers.length} photos</span>
                                        </div>
                                    </div>
                                </button>
                            `).join('')}
                        </div>
                    </div>

                    <div class="pt-3 border-t border-slate-100">
                        <div class="font-extrabold text-slate-800 mb-1.5">Daylight Classroom Themes</div>
                        <div class="grid grid-cols-3 gap-1.5">
                            ${DAYLIGHT_THEMES.map(th => `
                                <button type="button" data-select-theme="${th.id}" class="flex items-center gap-2 p-1.5 rounded-xl border text-left transition ${screen.bgType !== 'video' && !screen.customBgUrl && !screen.customBgColor && screen.theme === th.id ? 'border-teal-600 bg-teal-50 font-extrabold text-teal-900' : 'border-slate-200 hover:bg-slate-50 font-semibold text-slate-700'}">
                                    <span class="w-5 h-5 rounded-lg border border-black/10 shrink-0 ${th.id}"></span>
                                    <span class="text-[11px] truncate">${escapeHtml(th.label)}</span>
                                </button>
                            `).join('')}
                        </div>
                    </div>

                    <div class="pt-3 border-t border-slate-100 space-y-2">
                        <div class="font-extrabold text-slate-800">Solid Color, Custom URL, or Local Photo</div>
                        <div class="flex items-center gap-2">
                            <input id="customBgColorPicker" type="color" value="${escapeHtml(screen.customBgColor || '#e0f2fe')}" class="w-9 h-9 rounded-xl border border-slate-200 cursor-pointer shrink-0" title="Pick Solid Background Color" />
                            <input id="customBgUrlInput" type="text" value="${escapeHtml(screen.customBgUrl && !screen.customBgUrl.startsWith('data:') ? screen.customBgUrl : '')}" placeholder="https://example.com/wallpaper.jpg" class="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 focus:border-teal-500 outline-none" />
                            <button type="button" id="applyCustomBgUrlBtn" class="px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold shrink-0">Apply</button>
                        </div>
                        <label class="w-full py-2 px-3 rounded-xl bg-slate-100 hover:bg-teal-50 border border-dashed border-slate-300 hover:border-teal-400 text-xs font-bold text-slate-700 hover:text-teal-800 flex items-center justify-center gap-1.5 cursor-pointer transition">
                            <i data-lucide="upload" class="w-3.5 h-3.5 text-teal-600"></i>
                            <span>Upload Wallpaper Image from Computer</span>
                            <input id="customBgFileInput" type="file" accept="image/*" class="sr-only" />
                        </label>
                    </div>
                    </div>

                    <div class="pt-3 border-t border-slate-100 space-y-2.5">
                        <div class="flex items-center justify-between">
                            <div class="flex items-center gap-1.5">
                                <i data-lucide="film" class="w-4 h-4 text-indigo-600"></i>
                                <span class="font-extrabold text-slate-800">Ad-Free Video Background</span>
                                <span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-600 text-[10px] font-extrabold">No Ads</span>
                            </div>
                            ${screen.bgType === 'video' ? `<button type="button" id="clearBgVideoBtn" class="text-[11px] font-bold text-rose-600 hover:underline">Stop Video</button>` : ''}
                        </div>
                        <div class="flex items-center gap-2">
                            <input id="bgVideoUrlInput" type="text" value="${escapeHtml(screen.bgVideoUrl || '')}" placeholder="YouTube URL/ID or direct .mp4 / .webm link" class="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 focus:border-indigo-500 outline-none" />
                            <button type="button" id="applyBgVideoBtn" class="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold shrink-0">Set Video</button>
                        </div>
                        <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80">
                            <label class="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-700">
                                <input id="bgVideoDimCheckbox" type="checkbox" ${screen.bgVideoDim !== false ? 'checked' : ''} class="accent-indigo-600 rounded" />
                                <span>Subtle dim overlay for widget readability</span>
                            </label>
                            <label class="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700 shrink-0">
                                <input id="bgVideoMuteCheckbox" type="checkbox" ${screen.bgVideoMuted !== false ? 'checked' : ''} class="accent-indigo-600 rounded" />
                                <span>Mute audio</span>
                            </label>
                        </div>

                        <div>
                            <div class="text-[11px] font-bold text-slate-500 mb-1.5">Saved Video Presets (Tap a card to play, edit, or clear)</div>
                            <div id="videoPresetsGridContainer" class="grid grid-cols-2 gap-2">
                                ${renderPresetGridHtml()}
                            </div>
                        </div>
                    </div>
                </div>
            `
        });

        setTimeout(() => {
            const bindWallpaperCardClicks = (containerEl) => {
                if (!containerEl) return;
                containerEl.querySelectorAll('.daily-wallpaper-thumb-wrap img').forEach(img => {
                    const overlay = img.parentElement?.querySelector('.daily-wallpaper-retry-overlay');
                    const retryBtn = overlay?.querySelector('[data-retry-wp]');
                    img.addEventListener('error', () => {
                        overlay?.classList.add('is-visible');
                    });
                    img.addEventListener('load', () => {
                        overlay?.classList.remove('is-visible');
                    });
                    retryBtn?.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const primary = img.getAttribute('data-primary-url') || img.src;
                        const sep = primary.includes('?') ? '&' : '?';
                        img.src = `${primary}${sep}_r=${Date.now()}`;
                    });
                });
                containerEl.querySelectorAll('[data-daily-wp-url]').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        if (e.target.closest('[data-retry-wp]')) return;
                        const url = btn.getAttribute('data-daily-wp-url');
                        if (!url) return;
                        screen.bgType = 'image';
                        screen.customBgUrl = url;
                        screen.customBgColor = '';
                        applyScreenBackground(screen);
                        scheduleWorkspaceSave();
                        closeModal();
                        showToast('Wallpaper applied!');
                    });
                });
            };

            const dailyContainer = document.getElementById('dailyWallpapersContainer');
            bindWallpaperCardClicks(dailyContainer);

            document.getElementById('shuffleDailyWallpapersBtn')?.addEventListener('click', () => {
                dailyOffset += 1;
                if (dailyContainer) {
                    dailyContainer.innerHTML = renderWallpaperCardsHtml(getDailyWallpapersForDate(getDateKey(), 6, dailyOffset), screen);
                    bindWallpaperCardClicks(dailyContainer);
                    refreshIcons();
                }
            });

            document.querySelectorAll('[data-open-topic]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const topicId = btn.getAttribute('data-open-topic');
                    const topic = WALLPAPER_TOPIC_COLLECTIONS.find(t => t.id === topicId);
                    if (!topic) return;
                    openModal({
                        title: `${topic.title} Wallpapers`,
                        showFooter: false,
                        bodyHtml: `
                            <div class="space-y-3 text-xs">
                                <div class="flex items-center justify-between gap-2">
                                    <button type="button" id="backToBgMainMenuBtn" class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-extrabold shrink-0 transition">
                                        <i data-lucide="arrow-left" class="w-3.5 h-3.5"></i>
                                        <span>Back</span>
                                    </button>
                                    <span class="text-[11px] font-bold text-slate-500">${topic.wallpapers.length} wallpapers</span>
                                </div>
                                <p class="text-slate-600">${escapeHtml(topic.description)}</p>
                                <div id="topicWallpapersGrid" class="daily-wallpapers-grid">
                                    ${renderWallpaperCardsHtml(topic.wallpapers, screen)}
                                </div>
                            </div>
                        `
                    });
                    setTimeout(() => {
                        document.getElementById('backToBgMainMenuBtn')?.addEventListener('click', () => {
                            document.getElementById('openBgModalBtn')?.click();
                        });
                        bindWallpaperCardClicks(document.getElementById('topicWallpapersGrid'));
                        refreshIcons();
                    }, 20);
                });
            });

            document.querySelectorAll('[data-select-theme]').forEach(btn => {
                btn.addEventListener('click', () => {
                    screen.bgType = 'theme';
                    screen.theme = btn.getAttribute('data-select-theme');
                    screen.customBgUrl = '';
                    screen.customBgColor = '';
                    applyScreenBackground(screen);
                    scheduleWorkspaceSave();
                    closeModal();
                });
            });

            document.getElementById('customBgColorPicker')?.addEventListener('input', (e) => {
                screen.bgType = 'color';
                screen.customBgColor = e.target.value;
                screen.customBgUrl = '';
                applyScreenBackground(screen);
                scheduleWorkspaceSave();
            });

            document.getElementById('applyCustomBgUrlBtn')?.addEventListener('click', () => {
                const val = (document.getElementById('customBgUrlInput')?.value || '').trim();
                if (!val) return;
                screen.bgType = 'image';
                screen.customBgUrl = val;
                screen.customBgColor = '';
                applyScreenBackground(screen);
                scheduleWorkspaceSave();
                closeModal();
            });

            document.getElementById('customBgFileInput')?.addEventListener('change', async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                    const compressed = await compressImageFileToDataUrl(file, 1600, 0.85, 42000);
                    screen.bgType = 'image';
                    screen.customBgUrl = compressed;
                    screen.customBgColor = '';
                    applyScreenBackground(screen);
                    scheduleWorkspaceSave();
                    closeModal();
                    showToast('Custom wallpaper uploaded!');
                } catch (err) {
                    showToast(err?.message || "That image couldn't be loaded.");
                }
            });

            const activateVideoBg = (rawUrl) => {
                const clean = String(rawUrl || '').trim();
                if (!clean) return;
                const dimChecked = document.getElementById('bgVideoDimCheckbox')?.checked !== false;
                const muteChecked = document.getElementById('bgVideoMuteCheckbox')?.checked !== false;
                screen.bgType = 'video';
                screen.bgVideoUrl = clean;
                screen.bgVideoDim = dimChecked;
                screen.bgVideoMuted = muteChecked;
                screen.bgVideoVolume = muteChecked ? 0 : (screen.bgVideoVolume > 0 ? screen.bgVideoVolume : 60);
                applyScreenBackground(screen);
                scheduleWorkspaceSave();
                closeModal();
                showToast('Ad-free video background active!');
            };

            document.getElementById('applyBgVideoBtn')?.addEventListener('click', () => {
                const val = document.getElementById('bgVideoUrlInput')?.value || '';
                activateVideoBg(val);
            });

            document.getElementById('clearBgVideoBtn')?.addEventListener('click', () => {
                screen.bgType = 'theme';
                applyScreenBackground(screen);
                scheduleWorkspaceSave();
                closeModal();
            });

            const bindVideoPresetGrid = () => {
                const gridEl = document.getElementById('videoPresetsGridContainer');
                if (!gridEl) return;
                gridEl.querySelectorAll('img[data-fallback-src]').forEach(img => {
                    img.addEventListener('error', () => {
                        const fb = img.getAttribute('data-fallback-src');
                        if (fb && img.src !== fb) img.src = fb;
                    }, { once: true });
                });

                gridEl.querySelectorAll('[data-vpreset-card]').forEach(cardBtn => {
                    cardBtn.addEventListener('click', () => {
                        const idx = cardBtn.getAttribute('data-vpreset-card');
                        gridEl.querySelectorAll('[data-vpreset-actions]').forEach(panel => {
                            if (panel.getAttribute('data-vpreset-actions') === idx) {
                                panel.classList.toggle('hidden');
                            } else {
                                panel.classList.add('hidden');
                            }
                        });
                    });
                });

                gridEl.querySelectorAll('[data-vpreset-play]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const idx = Number(btn.getAttribute('data-vpreset-play'));
                        const slot = presets[idx];
                        if (slot?.url) activateVideoBg(slot.url);
                    });
                });

                gridEl.querySelectorAll('[data-vpreset-remove]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const idx = Number(btn.getAttribute('data-vpreset-remove'));
                        presets[idx] = { id: `vpreset_${idx + 1}`, title: '', url: '' };
                        gridEl.innerHTML = renderPresetGridHtml();
                        bindVideoPresetGrid();
                        refreshIcons();
                        scheduleWorkspaceSave();
                    });
                });

                gridEl.querySelectorAll('[data-vpreset-edit]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const idx = Number(btn.getAttribute('data-vpreset-edit'));
                        const slot = presets[idx] || { id: `vpreset_${idx + 1}`, title: '', url: '' };
                        openModal({
                            title: `Edit Video Preset Slot ${idx + 1}`,
                            confirmText: 'Save Preset',
                            bodyHtml: `
                                <div class="space-y-3 text-xs">
                                    <div>
                                        <label class="block font-bold text-slate-700 mb-1">Preset Label (Optional)</label>
                                        <input id="presetTitleInput" type="text" value="${escapeHtml(slot.title)}" placeholder="e.g., Cozy Rain, Coral Reef, Space" class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-indigo-500 outline-none" />
                                    </div>
                                    <div>
                                        <label class="block font-bold text-slate-700 mb-1">YouTube URL/ID or Direct .mp4 Link</label>
                                        <input id="presetUrlInput" type="text" value="${escapeHtml(slot.url)}" placeholder="https://www.youtube.com/watch?v=..." class="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-indigo-500 outline-none" />
                                    </div>
                                </div>
                            `,
                            onConfirm: () => {
                                const nextTitle = (document.getElementById('presetTitleInput')?.value || '').trim();
                                const nextUrl = (document.getElementById('presetUrlInput')?.value || '').trim();
                                presets[idx] = {
                                    id: slot.id || `vpreset_${idx + 1}`,
                                    title: nextTitle,
                                    url: nextUrl
                                };
                                scheduleWorkspaceSave();
                                setTimeout(() => document.getElementById('openBgModalBtn')?.click(), 30);
                            }
                        });
                    });
                });
            };

            bindVideoPresetGrid();
            refreshIcons();
        }, 20);
    });

    document.getElementById('openSyncModalBtn')?.addEventListener('click', () => {
        if (!state.isStaffUnlocked) {
            openStaffUnlockModal();
            return;
        }
        const currentUrl = getAppsScriptUrl();
        openModal({
            title: 'Google Apps Script Cloud Sync',
            confirmText: 'Save & Sync',
            bodyHtml: `
                <div class="space-y-3 text-xs">
                    <p class="text-slate-600">Your screens, profiles, and rosters automatically sync with your Google Sheet Web App endpoint.</p>
                    <div>
                        <label class="block font-bold text-slate-700 mb-1">Apps Script Web App URL (/exec)</label>
                        <input id="appsScriptUrlInput" type="text" value="${escapeHtml(currentUrl)}" class="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono text-[11px] focus:border-teal-500 outline-none" />
                    </div>
                    <div class="flex flex-wrap gap-2 pt-1">
                        <button type="button" id="testSyncBtn" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold">Test Connection</button>
                        <button type="button" id="forcePullBtn" class="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-300 text-sky-800 font-bold">Force Pull (GET)</button>
                        <button type="button" id="forcePushBtn" class="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 font-bold">Force Push (POST)</button>
                    </div>
                    <div id="syncDiagMessage" class="text-[11px] text-slate-600 min-h-[18px]"></div>
                </div>
            `,
            onConfirm: async () => {
                const nextUrl = (document.getElementById('appsScriptUrlInput')?.value || '').trim();
                setAppsScriptUrl(nextUrl);
                await pushToAppsScript(true);
            }
        });

        setTimeout(() => {
            const urlInput = document.getElementById('appsScriptUrlInput');
            const diagEl = document.getElementById('syncDiagMessage');

            document.getElementById('testSyncBtn')?.addEventListener('click', async () => {
                const targetUrl = (urlInput?.value || '').trim();
                if (!targetUrl) {
                    if (diagEl) diagEl.textContent = 'Enter an Apps Script Web App URL first.';
                    return;
                }
                setAppsScriptUrl(targetUrl);
                if (diagEl) diagEl.textContent = 'Testing connection...';
                const res = await fetchFromAppsScript();
                if (diagEl) {
                    diagEl.innerHTML = res.ok
                        ? '<span class="text-emerald-700 font-bold">✓ Connected to Google Apps Script!</span>'
                        : '<span class="text-rose-600 font-bold">Could not reach endpoint. Check Web App deployment permissions.</span>';
                }
            });

            document.getElementById('forcePullBtn')?.addEventListener('click', async () => {
                const targetUrl = (urlInput?.value || '').trim();
                if (targetUrl) setAppsScriptUrl(targetUrl);
                if (diagEl) diagEl.textContent = 'Pulling latest workspace from cloud...';
                const ok = await syncInitialFromCloud(false, state.activeTeacherId);
                if (diagEl) {
                    diagEl.innerHTML = ok
                        ? '<span class="text-emerald-700 font-bold">✓ Pulled latest state from Google Sheet!</span>'
                        : '<span class="text-amber-700 font-semibold">Pull unsuccessful; keeping local workspace.</span>';
                }
            });

            document.getElementById('forcePushBtn')?.addEventListener('click', async () => {
                const targetUrl = (urlInput?.value || '').trim();
                if (targetUrl) setAppsScriptUrl(targetUrl);
                if (diagEl) diagEl.textContent = 'Pushing loaded boards to cloud...';
                const loadedIds = Array.from(state.loadedTeacherIds);
                markTeachersDirty(loadedIds.length ? loadedIds : [state.activeTeacherId]);
                const pushed = await pushToAppsScript(true);
                if (diagEl) {
                    diagEl.innerHTML = pushed
                        ? '<span class="text-emerald-700 font-bold">✓ Pushed workspace to Google Sheet!</span>'
                        : '<span class="text-amber-700 font-semibold">Push saved locally.</span>';
                }
            });
        }, 20);
    });
}

/* ==========================================================================
   INSTANT SYNCHRONOUS BOOT + DEFAULT STARTUP PROFILE CHECK
   ========================================================================== */
function bootImmediateWorkspace() {
    try {
        const savedSnap = localStorage.getItem(SNAP_MODE_STORAGE_KEY);
        state.snapEnabled = savedSnap === null ? true : savedSnap === '1';
    } catch (_) {
        state.snapEnabled = true;
    }
    syncSnapModeButtonUI();
    applyBoardScale(loadSavedBoardScale(), { persist: false, showFeedback: false, clampWidgets: false });

    const defaultTeacherId = getDefaultStartupTeacherId();
    state.defaultStartupTeacherId = defaultTeacherId;
    state.selectedSchool = loadSelectedSchool();
    state.recentTeacherIds = loadRecentTeacherIds();
    const urlTeacherId = getRequestedTeacherIdFromUrl();
    const startupTargetId = urlTeacherId || defaultTeacherId;

    startIconObserver();
    window.addEventListener('beforeunload', flushPendingLocalSaves);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flushPendingLocalSaves();
    });
    if (urlTeacherId && urlTeacherId !== defaultTeacherId && hasValidAuthToken()) {
        enterLocalGuestMode(false);
        openStaffUnlockModal({ preferredTeacherId: urlTeacherId });
    } else if (startupTargetId && hasValidAuthToken()) {
        unlockStaffMode(startupTargetId, false);
    } else if (startupTargetId) {
        enterLocalGuestMode(false);
        openStaffUnlockModal({ preferredTeacherId: startupTargetId });
    } else {
        enterLocalGuestMode(false);
    }
    refreshIcons();
}

window.addEventListener('DOMContentLoaded', () => {
    bindGlobalEvents();
    bootImmediateWorkspace();
});
