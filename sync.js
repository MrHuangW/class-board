/* ==========================================================================
   CONSTANTS & CONFIGURATION
   ========================================================================== */
const MAX_SCREENS_PER_USER = 7;
const MAX_AGENDAS_PER_USER = 5;
const LOCAL_STORAGE_KEY = 'science_classroom_board_v3';
const GUEST_LOCAL_STORAGE_KEY = 'science_classroom_guest_board_v1';
const DEFAULT_STARTUP_TEACHER_KEY = 'science_classroom_default_teacher_v1';
const APPS_SCRIPT_URL_KEY = 'science_classroom_apps_script_url_v1';
const SNAP_MODE_STORAGE_KEY = 'science_classroom_snap_mode_v1';
const RECENT_TEACHERS_KEY = 'science_classroom_recent_teachers_v1';
const SELECTED_SCHOOL_STORAGE_KEY = 'science_classroom_selected_school_v1';
const UNASSIGNED_SCHOOL_LABEL = 'Unassigned School';
const MAX_RECENT_TEACHERS = 5;
const MAX_CACHED_FULL_BOARDS = 6;
const BOARD_SCALE_STORAGE_KEY = 'science_classroom_board_scale_v1';
const BOARD_SCALE_MIN = 0.6;
const BOARD_SCALE_MAX = 1.25;
const BOARD_SCALE_STEP = 0.05;
const AUTH_TOKEN_KEY = 'science_classroom_auth_token_v6';
const SESSION_STAFF_UNLOCK_KEY = 'science_classroom_session_staff_unlock_v1';
const DEFAULT_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbwBVwcMgKHP1CfpLlcTBVFJyDOnOLZLU4bhSBBBb4CVqGV4hMWtLtW0LKOlwosvJBWZyQ/exec';

/* Passwords are verified by the Apps Script backend (v6).
   The board only stores the signed token returned by login. */
function loadAuthToken() {
    try {
        let raw = localStorage.getItem(AUTH_TOKEN_KEY);
        if (!raw) {
            const match = document.cookie.match(
                new RegExp('(?:^|; )' + AUTH_TOKEN_KEY + '=([^;]*)'));
            if (match) raw = decodeURIComponent(match[1]);
        }
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed.token || !parsed.expiresAt ||
            new Date(parsed.expiresAt).getTime() < Date.now()) return null;
        return parsed;
    } catch (_) { return null; }
}

function storeAuthToken(token, expiresAt) {
    state.authToken = token || '';
    state.authExpiresAt = expiresAt || '';
    try {
        if (token) {
            const value = JSON.stringify({ token, expiresAt });
            localStorage.setItem(AUTH_TOKEN_KEY, value);
            document.cookie = AUTH_TOKEN_KEY + '=' +
                encodeURIComponent(value) +
                '; max-age=' + (180 * 24 * 60 * 60) +
                '; path=/; SameSite=Lax' +
                (location.protocol === 'https:' ? '; Secure' : '');
        } else {
            setSessionStaffLogin(false);
            localStorage.removeItem(AUTH_TOKEN_KEY);
            document.cookie = AUTH_TOKEN_KEY +
                '=; max-age=0; path=/; SameSite=Lax';
        }
    } catch (_) {}
}

function setSessionStaffLogin(verified) {
    state.sessionPasswordVerified = Boolean(verified);
    try {
        if (state.sessionPasswordVerified) {
            sessionStorage.setItem(SESSION_STAFF_UNLOCK_KEY, '1');
        } else {
            sessionStorage.removeItem(SESSION_STAFF_UNLOCK_KEY);
        }
    } catch (_) {}
}

function hasSessionStaffLogin() {
    if (!hasValidAuthToken()) {
        state.sessionPasswordVerified = false;
        return false;
    }
    if (state.sessionPasswordVerified) return true;
    try {
        if (sessionStorage.getItem(SESSION_STAFF_UNLOCK_KEY) === '1') {
            state.sessionPasswordVerified = true;
            return true;
        }
    } catch (_) {}
    return false;
}

function hasValidAuthToken() {
    if (!state.authToken) {
        const saved = loadAuthToken();
        if (saved) { state.authToken = saved.token; state.authExpiresAt = saved.expiresAt; }
    }
    return Boolean(state.authToken &&
        (!state.authExpiresAt || new Date(state.authExpiresAt).getTime() > Date.now()));
}

async function apiRequest(action, payload = {}) {
    const url = getAppsScriptUrl();
    if (!url) {
        const err = new Error('No Apps Script URL is configured.');
        err.code = 'NO_URL';
        throw err;
    }
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, token: state.authToken || '', ...payload })
    });
    let data = null;
    try { data = await response.json(); } catch (_) {}
    if (!response.ok || !data || data.ok !== true) {
        const err = new Error((data && data.error) ||
            `Cloud request failed (${response.status}).`);
        err.code = (data && data.code) || 'HTTP_' + response.status;
        err.data = data;
        if (err.code === 'UNAUTHORIZED') storeAuthToken('', '');
        throw err;
    }
    return data;
}

async function verifyDepartmentPassword(candidate) {
    const clean = String(candidate || '').trim();
    if (!clean) return false;
    try {
        const result = await apiRequest('login', { password: clean, token: '' });
        if (!result.token) {
            showToast('Backend did not return a login token. Deploy the new Apps Script version, then unlock again.');
            return false;
        }
        storeAuthToken(result.token, result.expiresAt);
        setSessionStaffLogin(true);
        return true;
    } catch (err) {
        if (err.code !== 'BAD_PASSWORD') {
            showToast(err.message || 'Could not reach the cloud backend.');
        }
        return false;
    }
}

async function verifyAdminDeletePassword(candidate) {
    const clean = String(candidate || '').trim();
    if (!clean) return false;
    try {
        const result = await apiRequest('verifyAdmin', { password: clean });
        return result.ok === true;
    } catch (err) {
        if (err.code === 'UNAUTHORIZED') {
            showToast('Staff unlock expired. Unlock profiles again, then retry.');
        }
        return false;
    }
}

const LEGACY_SAMPLE_IDS = new Set(['prof_rivera', 'prof_chen', 'prof_patel', 'teacher_rivera', 'teacher_chen', 'teacher_patel']);
const LEGACY_SAMPLE_NAMES = new Set(['ms. rivera', 'mr. chen', 'dr. patel']);


/* ==========================================================================
   GLOBAL APPLICATION STATE & LIFECYCLE CLEANUP REGISTRY
   ========================================================================== */
const state = {
    isStaffUnlocked: false,
    sessionPasswordVerified: false,
    defaultStartupTeacherId: '',
    selectedSchool: '',
    teachers: [],
    screens: [],
    activeTeacherId: 'prof_huang',
    activeScreenId: null,
    topZIndex: 10,
    syncTimer: null,
    lastSyncedAt: null,
    selectedWidgetId: null,
    snapEnabled: true,
    boardScale: 1,
    conflictState: null,
    barsHidden: false,
    widgetsHidden: false,
    bgVideoPaused: false,
    authToken: '',
    authExpiresAt: '',
    dirtyTeacherIds: new Set(),
    loadedTeacherIds: new Set(),
    recentTeacherIds: [],
    pinChanges: {},
    pinAuths: {},
    historyLoadedTeacherIds: new Set(),
    localSaveTimer: null,
    guestSaveTimer: null,
    saveInFlight: null,
    cachedSnapTargets: null,
    bgYtPlayer: null,
    bgVideoProgressTimer: null,
    bgVideoScrubbing: false
};


/* ==========================================================================
   DEFAULT DATA & PROFILE SANITIZATION
   ========================================================================== */
function buildDefaultTeacherAgendas(teacherName = 'Mr. Huang', subject = 'Biology') {
    const nowIso = new Date().toISOString();
    const lowerName = String(teacherName || '').trim().toLowerCase();
    const isHuang = lowerName === 'mr. huang';
    const isStaff = lowerName === 'staff';
    if (isStaff) {
        return [
            {
                id: uid('ag'),
                title: 'Science Department — Shared Announcements',
                updatedAt: nowIso,
                content: '<h2>Science Department Hub</h2><p><strong>Welcome!</strong> Use this shared Staff profile for department meetings, shared bell schedules, and substitute plans, or switch to your personal teacher profile in the top-left menu.</p><ul><li>Check shared lab prep &amp; safety reminders</li><li>Clone or preview teammate agendas anytime</li><li>Pin your own profile as Default Startup on your classroom computer</li></ul>'
            }
        ];
    }
    return [
        {
            id: uid('ag'),
            title: isHuang ? '1st Period Bio — Warm-Up & Goals' : `${subject || 'Science'} — Agenda 1`,
            updatedAt: nowIso,
            content: isHuang
                ? '<h2>Today\'s Biology Agenda</h2><p><strong>Essential Question:</strong> How do enzymes speed up biochemical reactions in living cells?</p><ul><li><strong>Warm-Up (5 min):</strong> Complete Bell Ringer #14 in your lab notebook</li><li><strong>Lab Investigation:</strong> Catalase &amp; Hydrogen Peroxide Reaction Rates</li><li><strong>Exit Ticket:</strong> Sketch substrate-enzyme binding before dismissal</li></ul>'
                : `<h2>${escapeHtml(subject || 'Science')} Daily Agenda</h2><p><strong>Learning Target:</strong> Analyze experimental evidence and record observations.</p><ul><li>Warm-up &amp; attendance check</li><li>Guided lab activity</li><li>Wrap-up &amp; exit ticket</li></ul>`
        }
    ];
}

function ensureTeacherAgendas(teacher) {
    if (!teacher || typeof teacher !== 'object') return [];
    if (!Array.isArray(teacher.agendas) || teacher.agendas.length === 0) {
        teacher.agendas = buildDefaultTeacherAgendas(teacher.name, teacher.subject);
    }
    if (!Array.isArray(teacher.agendaHistory)) {
        teacher.agendaHistory = [];
    }
    if (typeof teacher.historyCount !== 'number') {
        teacher.historyCount = teacher.agendaHistory.length;
    }
    if (typeof teacher.hasPin !== 'boolean') {
        teacher.hasPin = Boolean(String(teacher.pin || '').trim());
    }
    delete teacher.pin;
    return teacher.agendas;
}

function formatAgendaTimestamp(isoStr) {
    if (!isoStr) return '';
    try {
        const d = new Date(isoStr);
        if (Number.isNaN(d.getTime())) return '';
        return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    } catch (_) {
        return '';
    }
}

function htmlToPlainAgendaText(html) {
    const tmp = document.createElement('div');
    tmp.innerHTML = String(html || '')
        .replace(/<\/(p|div|h1|h2|h3|h4|li|br)>/gi, '</$1>\n')
        .replace(/<li[^>]*>/gi, '• ');
    return (tmp.textContent || tmp.innerText || '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function logTodayAgendaSnapshot(teacher, notify = true) {
    if (!teacher) return 0;
    const agendas = ensureTeacherAgendas(teacher);
    const dateKey = getDateKey();
    const niceDate = new Date().toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric'
    });
    const nowIso = new Date().toISOString();

    const loggedEntries = [];
    agendas.forEach(ag => {
        const existingIdx = teacher.agendaHistory.findIndex(
            h => h.dateKey === dateKey && h.sourceAgendaId === ag.id
        );
        const entry = {
            id: existingIdx >= 0 ? teacher.agendaHistory[existingIdx].id : uid('log'),
            dateKey,
            dateLabel: niceDate,
            savedAt: nowIso,
            sourceAgendaId: ag.id,
            title: ag.title || 'Daily Agenda',
            content: sanitizeRichHtml(ag.content || '')
        };
        loggedEntries.push(entry);
        if (existingIdx >= 0) {
            teacher.agendaHistory[existingIdx] = entry;
        } else {
            teacher.agendaHistory.unshift(entry);
        }
    });

    if (teacher.agendaHistory.length > 180) {
        teacher.agendaHistory = teacher.agendaHistory.slice(0, 180);
    }
    teacher.historyCount = Math.max(teacher.historyCount || 0,
        teacher.agendaHistory.length);
    updateAgendaHistoryBadge();
    if (notify) {
        showToast(`Saved board & logged ${agendas.length} agenda${agendas.length === 1 ? '' : 's'} for ${niceDate}!`);
    }
    return loggedEntries;
}

function updateAgendaHistoryBadge() {
    const badge = document.getElementById('agendaHistoryCountBadge');
    const teacher = getActiveTeacher();
    if (!badge || !teacher) return;
    ensureTeacherAgendas(teacher);
    badge.textContent = String(teacher.historyCount ?? teacher.agendaHistory.length);
}

function triggerFileDownload(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
        a.remove();
        URL.revokeObjectURL(url);
    }, 150);
}

function exportTeacherAgendasFile(format = 'txt') {
    const teacher = getActiveTeacher();
    if (!teacher) return;
    const agendas = ensureTeacherAgendas(teacher);
    const dateKey = getDateKey();
    const niceDate = new Date().toLocaleDateString(undefined, {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric'
    });
    const safeTeacher = String(teacher.name || 'Teacher').replace(/[^a-z0-9_-]+/gi, '_');

    if (format === 'html') {
        const sections = agendas.map((ag, idx) => `
            <section style="margin-bottom: 24px; padding: 18px 20px; border: 1px solid #cbd5e1; border-radius: 14px; background: #ffffff;">
                <div style="font-size: 12px; font-weight: 700; color: #0f766e; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 4px;">Agenda ${idx + 1}</div>
                <h1 style="margin: 0 0 12px 0; font-size: 20px; color: #0f172a;">${escapeHtml(ag.title)}</h1>
                <div style="font-size: 15px; line-height: 1.55; color: #1e293b;">${sanitizeRichHtml(ag.content || '')}</div>
            </section>
        `).join('');
        const doc = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>${escapeHtml(teacher.name)} - Agendas (${dateKey})</title></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 780px; margin: 32px auto; padding: 0 16px; background: #f8fafc; color: #0f172a;">
    <header style="margin-bottom: 20px;">
<h2 style="margin: 0; font-size: 22px;">${escapeHtml(teacher.name)} — ${escapeHtml(teacher.subject || 'Science')}</h2>
<p style="margin: 4px 0 0 0; color: #475569; font-size: 14px;">Exported on ${escapeHtml(niceDate)}</p>
    </header>
    ${sections}
</body>
</html>`;
        triggerFileDownload(`${safeTeacher}_Agendas_${dateKey}.html`, doc, 'text/html;charset=utf-8');
        showToast(`Exported ${safeTeacher}_Agendas_${dateKey}.html`);
    } else {
        const lines = [
            `${teacher.name} (${teacher.subject || 'Science'})`,
            `Date: ${niceDate}`,
            '='.repeat(48),
            ''
        ];
        agendas.forEach((ag, idx) => {
            lines.push(`[${idx + 1}] ${ag.title}`);
            lines.push('-'.repeat(36));
            lines.push(htmlToPlainAgendaText(ag.content));
            lines.push('', '');
        });
        triggerFileDownload(`${safeTeacher}_Agendas_${dateKey}.txt`, lines.join('\n'), 'text/plain;charset=utf-8');
        showToast(`Exported ${safeTeacher}_Agendas_${dateKey}.txt`);
    }
}

function refreshTeacherAgendaWidgets(teacherId, excludeWidgetId = null) {
    const screen = getActiveScreen();
    if (!screen || !Array.isArray(screen.widgets)) return;
    screen.widgets.forEach(w => {
        if (w.type !== 'agenda' || w.id === excludeWidgetId) return;
        const cardEl = document.querySelector(`[data-widget-id="${w.id}"]`);
        const bodyEl = cardEl?.querySelector('.widget-body');
        if (bodyEl) {
            renderAgendaWidget(w, bodyEl);
            refreshIcons();
        }
    });
}

function createStarterWidgets(initialAgendaId) {
    return [
        {
            id: uid('w'),
            type: 'calendar',
            x: 28,
            y: 78,
            w: 220,
            h: 235,
            style: { bgColor: '#fdba74', opacity: 0.98, radius: 22 },
            data: { viewMode: 'auto' }
        },
        {
            id: uid('w'),
            type: 'agenda',
            x: 268,
            y: 78,
            w: 440,
            h: 295,
            style: { bgColor: '#ffffff', opacity: 0.96, radius: 22 },
            data: {
                fontSize: 16,
                selectedAgendaId: initialAgendaId || '',
                previewTeacherId: '',
                previewAgendaId: ''
            }
        },
        {
            id: uid('w'),
            type: 'timer',
            x: 728,
            y: 78,
            w: 270,
            h: 235,
            style: { bgColor: '#ffffff', opacity: 0.96, radius: 22 },
            data: { durationSec: 300, remainingSec: 300, chime: true }
        }
    ];
}

function createBoardScreen({ id = uid('screen'), teacherId, name, initialAgendaId }) {
    return {
        id,
        teacherId,
        name,
        theme: 'theme-daylight-sky',
        customBgUrl: '',
        customBgColor: '',
        bgType: 'theme',
        bgVideoUrl: '',
        bgVideoDim: true,
        bgVideoMuted: true,
        bgVideoVolume: 0,
        widgets: createStarterWidgets(initialAgendaId)
    };
}

function buildDefaultSeedData() {
    const staffAgendas = buildDefaultTeacherAgendas('Staff', 'Science Department');
    const huangAgendas = buildDefaultTeacherAgendas('Mr. Huang', 'Biology');
    const teachers = [
        {
            id: 'prof_staff',
            name: 'Staff',
            subject: 'Science Department',
            color: '#0284c7',
            rosters: {
                'Department Roster': ['Teacher 1', 'Teacher 2', 'Teacher 3', 'Teacher 4']
            },
            agendas: staffAgendas
        },
        {
            id: 'prof_huang',
            name: 'Mr. Huang',
            subject: 'Biology',
            color: '#0d9488',
            rosters: {
                '1st Period Bio': ['Maya', 'Liam', 'Sofia', 'Noah', 'Elena', 'Marcus', 'Chloe', 'Ethan', 'Zoe', 'Aiden', 'Nora', 'Caleb']
            },
            agendas: huangAgendas
        }
    ];

    const screens = [
        createBoardScreen({
            id: 'screen_staff_main',
            teacherId: 'prof_staff',
            name: 'Department Main Board',
            initialAgendaId: staffAgendas[0].id
        }),
        createBoardScreen({
            id: 'screen_huang_daily',
            teacherId: 'prof_huang',
            name: '1st Period - Daily Warm-Up',
            initialAgendaId: huangAgendas[0].id
        })
    ];

    return { teachers, screens };
}

function buildGuestLocalSeedData() {
    const localAgenda = {
        id: 'ag_local_guest_1',
        title: 'Science Department Hub',
        updatedAt: new Date().toISOString(),
        content: '<h2>Science Department Hub</h2><p>Welcome to my <strong><u>FREE</u></strong>, yet <strong><u>PREMIUM</u></strong> class screen.</p><p>Please click on the profile in the upper left then hit &quot;Add Teacher&quot; to create your own profile.</p><p><br></p><p>Use this shared Staff profile for shared bell schedules, and substitute plans, or switch to your personal teacher profile in the top-left menu.</p><ul><li>Check shared lab prep &amp; safety reminders</li><li>Clone or preview teammate agendas anytime</li><li>Pin your own profile as Default Startup on your classroom computer</li></ul>'
    };
    const localScreen = createBoardScreen({
        id: 'screen_local_guest_1',
        teacherId: 'local_guest',
        name: 'Local Classroom Board',
        initialAgendaId: localAgenda.id
    });
    const agendaWidget = localScreen.widgets.find(w => w.type === 'agenda');
    if (agendaWidget) agendaWidget.h = 380;
    return {
        teachers: [
            {
                id: 'local_guest',
                name: 'Local Board',
                subject: 'Classroom Guest',
                color: '#475569',
                rosters: {
                    'Class Roster': ['Student 1', 'Student 2', 'Student 3', 'Student 4', 'Student 5', 'Student 6']
                },
                agendas: [localAgenda]
            }
        ],
        screens: [localScreen]
    };
}

function getDefaultStartupTeacherId() {
    try {
        return (localStorage.getItem(DEFAULT_STARTUP_TEACHER_KEY) || '').trim();
    } catch (_) {
        return '';
    }
}

function setDefaultStartupTeacherId(teacherId) {
    const clean = String(teacherId || '').trim();
    state.defaultStartupTeacherId = clean;
    try {
        if (clean) {
            localStorage.setItem(DEFAULT_STARTUP_TEACHER_KEY, clean);
        } else {
            localStorage.removeItem(DEFAULT_STARTUP_TEACHER_KEY);
        }
    } catch (_) {}
}

function loadRecentTeacherIds() {
    try {
        const raw = localStorage.getItem(RECENT_TEACHERS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
            .map(id => String(id || '').trim())
            .filter(id => id && id !== 'local_guest')
            .slice(0, MAX_RECENT_TEACHERS);
    } catch (_) {
        return [];
    }
}

function recordRecentTeacherId(teacherId) {
    const clean = String(teacherId || '').trim();
    if (!clean || clean === 'local_guest') return;
    const next = [clean, ...(state.recentTeacherIds || []).filter(id => id !== clean)]
        .slice(0, MAX_RECENT_TEACHERS);
    state.recentTeacherIds = next;
    try {
        localStorage.setItem(RECENT_TEACHERS_KEY, JSON.stringify(next));
    } catch (_) {}
}

function parseSchoolAndSubject(rawSubject, explicitSchool = '') {
    const raw = String(rawSubject || '').trim();
    const match = raw.match(/^\[([^\]]+)\]\s*(.*)$/);
    if (match) {
        return {
            school: match[1].trim(),
            subject: (match[2] || '').trim() || 'Science'
        };
    }
    return {
        school: String(explicitSchool || '').replace(/[\[\]]/g, '').trim(),
        subject: raw || 'Science'
    };
}

function formatSchoolSubjectForBackend(school, subject) {
    const cleanSchool = String(school || '').replace(/[\[\]]/g, '').trim().slice(0, 60);
    const cleanSubj = String(subject || 'Science').trim().slice(0, 55) || 'Science';
    return cleanSchool ? `[${cleanSchool}] ${cleanSubj}` : cleanSubj;
}

function normalizeTeacherSchoolFields(teacher) {
    if (!teacher || typeof teacher !== 'object') return teacher;
    const parsed = parseSchoolAndSubject(teacher.subject, teacher.school);
    teacher.school = parsed.school;
    teacher.subject = parsed.subject;
    return teacher;
}

function loadSelectedSchool() {
    try {
        return String(localStorage.getItem(SELECTED_SCHOOL_STORAGE_KEY) || '').trim();
    } catch (_) {
        return '';
    }
}

function saveSelectedSchool(schoolName) {
    const clean = String(schoolName || '').trim();
    state.selectedSchool = clean;
    try {
        if (clean) {
            localStorage.setItem(SELECTED_SCHOOL_STORAGE_KEY, clean);
        } else {
            localStorage.removeItem(SELECTED_SCHOOL_STORAGE_KEY);
        }
    } catch (_) {}
}

function getKnownSchools() {
    const seen = new Map();
    (state.teachers || []).forEach(t => {
        const s = String(t?.school || '').trim();
        if (s && !seen.has(s.toLowerCase())) {
            seen.set(s.toLowerCase(), s);
        }
    });
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

function getSelectableSchools() {
    const schools = getKnownSchools();
    const hasUnassigned = (state.teachers || []).some(t => {
        const isStaff = t && (t.id === 'prof_staff' || String(t.name || '').trim().toLowerCase() === 'staff');
        return !isStaff && !String(t?.school || '').trim();
    });
    if (hasUnassigned || (schools.length === 0 && (state.teachers || []).length > 0)) {
        schools.push(UNASSIGNED_SCHOOL_LABEL);
    }
    return schools;
}

function isStaffProfile(teacher) {
    if (!teacher) return false;
    if (teacher.id === 'prof_staff') return true;
    const name = String(teacher.name || '').trim();
    return /^staff(\b|\s|-)/i.test(name) || /\bstaff$/i.test(name);
}

function isTeacherInSchool(teacher, schoolSelection) {
    if (!teacher) return false;
    if (!schoolSelection || schoolSelection === '__ALL__') return true;
    const staffFlag = isStaffProfile(teacher);
    const teacherSchool = String(teacher.school || '').trim();
    if (staffFlag && !teacherSchool) return true;
    if (schoolSelection === UNASSIGNED_SCHOOL_LABEL) return !teacherSchool;
    return teacherSchool.toLowerCase() === String(schoolSelection).trim().toLowerCase();
}

function canEditSchoolBellSchedules() {
    if (!state.isStaffUnlocked) return true;
    return isStaffProfile(getActiveTeacher());
}

function findStaffProfileForSchool(schoolName = '') {
    const active = typeof getActiveTeacher === 'function' ? getActiveTeacher() : null;
    if (!state.isStaffUnlocked) return active;
    const cleanSchool = String(schoolName || active?.school || '').trim().toLowerCase();
    if (active && isStaffProfile(active)) {
        const activeSchool = String(active.school || '').trim().toLowerCase();
        if (!cleanSchool || !activeSchool || activeSchool === cleanSchool) {
            return active;
        }
    }
    if (cleanSchool) {
        const schoolStaff = (state.teachers || []).find(t =>
            isStaffProfile(t) && String(t.school || '').trim().toLowerCase() === cleanSchool
        );
        if (schoolStaff) return schoolStaff;
    }
    const sharedStaff = (state.teachers || []).find(t =>
        isStaffProfile(t) && !String(t.school || '').trim()
    );
    if (sharedStaff) return sharedStaff;
    return (state.teachers || []).find(t => isStaffProfile(t)) || null;
}

function cloneDefaultBellSchedules() {
    return JSON.parse(JSON.stringify(DEFAULT_BELL_SCHEDULES || []));
}

function sanitizeBellPeriods(rawPeriods) {
    return (Array.isArray(rawPeriods) ? rawPeriods : [])
        .filter(p => p && /^\d{2}:\d{2}$/.test(String(p.start || '')) && /^\d{2}:\d{2}$/.test(String(p.end || '')))
        .map((p, pIdx) => ({
            label: String(p.label || `Period ${pIdx + 1}`).trim().slice(0, 48) || `Period ${pIdx + 1}`,
            start: String(p.start),
            end: String(p.end)
        }));
}

function sanitizeBellSchedulesList(rawList) {
    const list = Array.isArray(rawList) ? rawList : [];
    return list
        .filter(sch => sch && typeof sch === 'object')
        .map((sch, idx) => ({
            id: String(sch.id || `sch_${idx + 1}`).slice(0, 60),
            name: String(sch.name || `Schedule ${idx + 1}`).trim().slice(0, 60) || `Schedule ${idx + 1}`,
            periods: sanitizeBellPeriods(sch.periods),
            lunches: sanitizeBellPeriods(sch.lunches).slice(0, 6)
        }));
}

function getSchoolBellSchedules(schoolName = '') {
    const staff = findStaffProfileForSchool(schoolName);
    const saved = staff?.rosters?.__bellSchedules;
    if (Array.isArray(saved) && saved.length > 0) {
        return {
            staffProfile: staff,
            schedules: sanitizeBellSchedulesList(saved),
            isDefaultFallback: false
        };
    }
    return {
        staffProfile: staff,
        schedules: cloneDefaultBellSchedules(),
        isDefaultFallback: true
    };
}

async function ensureSchoolBellSchedulesLoaded(schoolName = '', forceReload = false) {
    const staff = findStaffProfileForSchool(schoolName);
    if (staff && state.isStaffUnlocked && hasValidAuthToken()) {
        await ensureTeacherBoardLoaded(staff.id, forceReload);
    }
    return getSchoolBellSchedules(schoolName);
}

function saveSchoolBellSchedules(schedules, targetStaffProfile = null) {
    if (!canEditSchoolBellSchedules()) {
        showToast('Only a Staff profile can edit school bell schedules.');
        return false;
    }
    const active = typeof getActiveTeacher === 'function' ? getActiveTeacher() : null;
    const staff = targetStaffProfile || findStaffProfileForSchool(active?.school || '') || active;
    if (!staff) return false;
    if (!staff.rosters || typeof staff.rosters !== 'object') {
        staff.rosters = {};
    }
    const clean = sanitizeBellSchedulesList(schedules);
    staff.rosters.__bellSchedules = clean.length ? clean : cloneDefaultBellSchedules();
    if (state.isStaffUnlocked) {
        scheduleWorkspaceSave(false, [staff.id]);
    } else {
        saveGuestLocalCache();
    }
    return true;
}

function parseHHMMToSeconds(hhmm) {
    const m = String(hhmm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const hh = Number(m[1]);
    const mm = Number(m[2]);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
    return hh * 3600 + mm * 60;
}

function formatHHMM12h(hhmm) {
    const sec = parseHHMMToSeconds(hhmm);
    if (sec === null) return String(hhmm || '');
    const hh24 = Math.floor(sec / 3600);
    const mm = Math.floor((sec % 3600) / 60);
    const ampm = hh24 >= 12 ? 'PM' : 'AM';
    const hh12 = hh24 % 12 || 12;
    return `${hh12}:${String(mm).padStart(2, '0')} ${ampm}`;
}

function formatCountdownMMSS(totalSec) {
    const s = Math.max(0, Math.floor(Number(totalSec) || 0));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    if (hrs > 0) {
        return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getActiveLunches(schedule, nowDate = new Date()) {
    const rawLunches = Array.isArray(schedule?.lunches) ? schedule.lunches : [];
    if (!rawLunches.length) return [];
    const nowSec = nowDate.getHours() * 3600 + nowDate.getMinutes() * 60 + nowDate.getSeconds();
    return rawLunches
        .map((l) => {
            const startSec = parseHHMMToSeconds(l?.start);
            const endSec = parseHHMMToSeconds(l?.end);
            if (startSec === null || endSec === null || endSec <= startSec) return null;
            if (nowSec < startSec || nowSec >= endSec) return null;
            const totalSec = endSec - startSec;
            const remainingSec = endSec - nowSec;
            const elapsedSec = nowSec - startSec;
            return {
                label: String(l.label || 'Lunch').trim() || 'Lunch',
                start: l.start,
                end: l.end,
                startSec,
                endSec,
                remainingSec,
                totalSec,
                progressPct: Math.max(0, Math.min(100, (elapsedSec / Math.max(1, totalSec)) * 100))
            };
        })
        .filter(Boolean)
        .sort((a, b) => a.startSec - b.startSec);
}

function validateBellPeriodList(periods, { checkOverlaps = true } = {}) {
    const invalidMap = new Map();
    const overlapWarnings = [];
    const valid = [];
    let hasInvalidOrder = false;

    (Array.isArray(periods) ? periods : []).forEach((p, idx) => {
        const key = p && p.sourceKey !== undefined ? p.sourceKey : idx;
        const startSec = parseHHMMToSeconds(p?.start);
        const endSec = parseHHMMToSeconds(p?.end);
        if (startSec === null || endSec === null || endSec <= startSec) {
            invalidMap.set(key, 'End time must be after start time (check AM/PM)');
            hasInvalidOrder = true;
            return;
        }
        valid.push({
            key,
            label: String(p?.label || `Period ${idx + 1}`).trim() || `Period ${idx + 1}`,
            start: p.start,
            end: p.end,
            startSec,
            endSec
        });
    });

    if (checkOverlaps) {
        valid.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
        for (let i = 1; i < valid.length; i++) {
            const prev = valid[i - 1];
            const cur = valid[i];
            if (cur.startSec < prev.endSec) {
                const msg = `${cur.label} (${formatHHMM12h(cur.start)}–${formatHHMM12h(cur.end)}) overlaps with ${prev.label} (${formatHHMM12h(prev.start)}–${formatHHMM12h(prev.end)})`;
                overlapWarnings.push(msg);
                if (!invalidMap.has(cur.key)) {
                    invalidMap.set(cur.key, `Overlaps with ${prev.label}`);
                }
            }
        }
    }

    return { invalidMap, invalidIndices: invalidMap, overlapWarnings, hasInvalidOrder };
}

function evaluateBellScheduleState(schedule, nowDate = new Date()) {
    const rawPeriods = Array.isArray(schedule?.periods) ? schedule.periods : [];
    const periods = rawPeriods
        .map((p, idx) => {
            const startSec = parseHHMMToSeconds(p.start);
            const endSec = parseHHMMToSeconds(p.end);
            if (startSec === null || endSec === null || endSec <= startSec) return null;
            return { ...p, startSec, endSec, origIndex: idx };
        })
        .filter(Boolean)
        .sort((a, b) => a.startSec - b.startSec);

    const activeLunches = getActiveLunches(schedule, nowDate);

    if (periods.length === 0) {
        return {
            status: 'empty',
            activeLunches,
            currentPeriod: null,
            nextPeriod: null,
            periodIndex: -1,
            remainingSec: 0,
            totalSec: 0,
            progressPct: 0
        };
    }

    const nowSec = nowDate.getHours() * 3600 + nowDate.getMinutes() * 60 + nowDate.getSeconds();

    for (let i = 0; i < periods.length; i++) {
        const p = periods[i];
        if (nowSec >= p.startSec && nowSec < p.endSec) {
            const totalSec = p.endSec - p.startSec;
            const remainingSec = p.endSec - nowSec;
            const elapsedSec = nowSec - p.startSec;
            return {
                status: 'in-period',
                activeLunches,
                currentPeriod: p,
                nextPeriod: periods[i + 1] || null,
                periodIndex: i,
                remainingSec,
                totalSec,
                progressPct: Math.max(0, Math.min(100, (elapsedSec / Math.max(1, totalSec)) * 100))
            };
        }
        if (nowSec < p.startSec) {
            const prev = periods[i - 1] || null;
            const isPassing = Boolean(prev);
            const totalSec = isPassing ? Math.max(1, p.startSec - prev.endSec) : 0;
            const remainingSec = p.startSec - nowSec;
            const elapsedSec = isPassing ? (nowSec - prev.endSec) : 0;
            return {
                status: isPassing ? 'passing' : 'before',
                activeLunches,
                currentPeriod: null,
                nextPeriod: p,
                periodIndex: i,
                remainingSec,
                totalSec,
                progressPct: isPassing ? Math.max(0, Math.min(100, (elapsedSec / totalSec) * 100)) : 0
            };
        }
    }

    return {
        status: 'after',
        activeLunches,
        currentPeriod: null,
        nextPeriod: null,
        periodIndex: -1,
        remainingSec: 0,
        totalSec: 0,
        progressPct: 100
    };
}

function triggerBellAlertIfDue(alertState, schedule, evalInfo, { enabled, minutesBefore, soundType, dateObj = new Date() }) {
    if (!enabled || !schedule || !evalInfo || evalInfo.status !== 'in-period' || !evalInfo.currentPeriod) {
        return false;
    }
    const mins = Math.max(0, Math.min(15, Math.round(Number(minutesBefore) || 0)));
    const leadSec = mins * 60;
    if (evalInfo.remainingSec <= leadSec && evalInfo.remainingSec > leadSec - 3) {
        const key = `${getDateKey(dateObj)}|${schedule.id}|${evalInfo.periodIndex}|${leadSec}`;
        if (alertState.lastKey === key) return false;
        alertState.lastKey = key;
        if (soundType && soundType !== 'none') {
            playVolumeAlertSound(soundType, 85);
        }
        const label = evalInfo.currentPeriod.label || 'Class';
        const msg = mins === 0
            ? `Bell alert: ${label} is ending now!`
            : `Bell alert: ${mins} min left in ${label}!`;
        showToast(msg, 4500);
        return true;
    }
    return false;
}

/* ==========================================================================
   ROSTER STUDENT RULES (EXCLUSION & PAIRING INCLUSION) + LAB GROUP GENERATOR
   ========================================================================== */
function sanitizePeriodRosterRules(students, rawRules) {
    const cleanStudents = [];
    const seen = new Set();
    (Array.isArray(students) ? students : []).forEach(s => {
        const name = String(s || '').trim();
        if (name && !seen.has(name)) {
            seen.add(name);
            cleanStudents.push(name);
        }
    });
    const validSet = new Set(cleanStudents);
    const includeMap = {};
    const excludeMap = {};
    const ensureSet = (map, k) => {
        if (!map[k]) map[k] = new Set();
        return map[k];
    };

    if (rawRules && typeof rawRules === 'object' && !Array.isArray(rawRules)) {
        Object.entries(rawRules).forEach(([student, entry]) => {
            const a = String(student || '').trim();
            if (!validSet.has(a) || !entry || typeof entry !== 'object') return;
            const rawInc = Array.isArray(entry.include) ? entry.include : [];
            const rawExc = Array.isArray(entry.exclude) ? entry.exclude : [];
            rawInc.forEach(other => {
                const b = String(other || '').trim();
                if (!validSet.has(b) || b === a) return;
                ensureSet(includeMap, a).add(b);
                ensureSet(includeMap, b).add(a);
            });
            rawExc.forEach(other => {
                const b = String(other || '').trim();
                if (!validSet.has(b) || b === a) return;
                ensureSet(excludeMap, a).add(b);
                ensureSet(excludeMap, b).add(a);
            });
        });
    }

    // Keep include and exclude strictly disjoint (if malformed input has both, exclude wins for safety)
    Object.keys(excludeMap).forEach(a => {
        excludeMap[a].forEach(b => {
            if (includeMap[a]) includeMap[a].delete(b);
            if (includeMap[b]) includeMap[b].delete(a);
        });
    });

    const out = {};
    cleanStudents.forEach(name => {
        const inc = includeMap[name] ? Array.from(includeMap[name]).sort((x, y) => x.localeCompare(y)) : [];
        const exc = excludeMap[name] ? Array.from(excludeMap[name]).sort((x, y) => x.localeCompare(y)) : [];
        if (inc.length || exc.length) {
            out[name] = { include: inc, exclude: exc };
        }
    });
    return out;
}

function getRosterRulesForPeriod(teacher, periodName) {
    if (!teacher || !teacher.rosters || !periodName) return {};
    const students = Array.isArray(teacher.rosters[periodName]) ? teacher.rosters[periodName] : [];
    const allRules = teacher.rosters.__rosterRules;
    const raw = (allRules && typeof allRules === 'object' && !Array.isArray(allRules)) ? allRules[periodName] : null;
    return sanitizePeriodRosterRules(students, raw);
}

function setStudentRosterRule(periodRules, students, studentA, studentB, kind, enabled) {
    const a = String(studentA || '').trim();
    const b = String(studentB || '').trim();
    if (!a || !b || a === b || (kind !== 'include' && kind !== 'exclude')) {
        return sanitizePeriodRosterRules(students, periodRules);
    }
    const clean = sanitizePeriodRosterRules(students, periodRules);
    const otherKind = kind === 'include' ? 'exclude' : 'include';
    const ensureEntry = (name) => {
        if (!clean[name]) clean[name] = { include: [], exclude: [] };
        return clean[name];
    };
    const eA = ensureEntry(a);
    const eB = ensureEntry(b);

    if (enabled) {
        if (!eA[kind].includes(b)) eA[kind].push(b);
        if (!eB[kind].includes(a)) eB[kind].push(a);
        eA[otherKind] = eA[otherKind].filter(x => x !== b);
        eB[otherKind] = eB[otherKind].filter(x => x !== a);
    } else {
        eA[kind] = eA[kind].filter(x => x !== b);
        eB[kind] = eB[kind].filter(x => x !== a);
    }
    return sanitizePeriodRosterRules(students, clean);
}

function clearAllRulesForStudent(periodRules, students, studentName) {
    const target = String(studentName || '').trim();
    const clean = sanitizePeriodRosterRules(students, periodRules);
    if (!target) return clean;
    delete clean[target];
    Object.keys(clean).forEach(k => {
        clean[k].include = clean[k].include.filter(x => x !== target);
        clean[k].exclude = clean[k].exclude.filter(x => x !== target);
    });
    return sanitizePeriodRosterRules(students, clean);
}

function countPeriodRosterRules(periodRules) {
    let includePairs = 0;
    let excludePairs = 0;
    if (!periodRules || typeof periodRules !== 'object') {
        return { includePairs: 0, excludePairs: 0, total: 0 };
    }
    const incSeen = new Set();
    const excSeen = new Set();
    Object.entries(periodRules).forEach(([a, entry]) => {
        if (!entry || typeof entry !== 'object') return;
        (entry.include || []).forEach(b => {
            const key = a < b ? `${a}\0${b}` : `${b}\0${a}`;
            if (!incSeen.has(key)) { incSeen.add(key); includePairs++; }
        });
        (entry.exclude || []).forEach(b => {
            const key = a < b ? `${a}\0${b}` : `${b}\0${a}`;
            if (!excSeen.has(key)) { excSeen.add(key); excludePairs++; }
        });
    });
    return { includePairs, excludePairs, total: includePairs + excludePairs };
}

function generateBalancedLabGroups(students, groupSize = 3, periodRules = null) {
    const uniqueStudents = [];
    const seen = new Set();
    (Array.isArray(students) ? students : []).forEach(s => {
        const name = String(s || '').trim();
        if (name && !seen.has(name)) {
            seen.add(name);
            uniqueStudents.push(name);
        }
    });
    const n = uniqueStudents.length;
    if (n === 0) {
        return { groups: [], numGroups: 0, warnings: [], unmetExcludes: [], rulesCount: { includePairs: 0, excludePairs: 0, total: 0 } };
    }

    const targetSize = Math.max(2, Math.min(8, Number(groupSize) || 3));
    const numGroups = Math.max(1, Math.ceil(n / targetSize));
    const cleanRules = sanitizePeriodRosterRules(uniqueStudents, periodRules);
    const rulesCount = countPeriodRosterRules(cleanRules);
    const warnings = [];

    const shuffleArr = (arr) => {
        const copy = arr.slice();
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    };

    // Fast path when no rules exist
    if (rulesCount.total === 0) {
        const shuffled = shuffleArr(uniqueStudents);
        const buckets = Array.from({ length: numGroups }, () => []);
        shuffled.forEach((student, idx) => buckets[idx % numGroups].push(student));
        return { groups: buckets, numGroups, warnings: [], unmetExcludes: [], rulesCount };
    }

    // 1. Build atomic inclusion clusters (connected components on include edges)
    const visited = new Set();
    const clusters = [];
    uniqueStudents.forEach(student => {
        if (visited.has(student)) return;
        const comp = [];
        const queue = [student];
        visited.add(student);
        while (queue.length) {
            const cur = queue.shift();
            comp.push(cur);
            const neighbors = cleanRules[cur]?.include || [];
            neighbors.forEach(nb => {
                if (!visited.has(nb)) {
                    visited.add(nb);
                    queue.push(nb);
                }
            });
        }
        clusters.push(comp);
    });

    // Check internal conflicts within a paired cluster (e.g. A paired B, B paired C, A excludes C)
    const studentClusterIdx = {};
    clusters.forEach((comp, cIdx) => {
        comp.forEach(s => { studentClusterIdx[s] = cIdx; });
    });
    const internalConflictSeen = new Set();
    const clusterExcludes = clusters.map(() => new Set());
    Object.entries(cleanRules).forEach(([a, entry]) => {
        const cA = studentClusterIdx[a];
        (entry.exclude || []).forEach(b => {
            const cB = studentClusterIdx[b];
            if (cA === undefined || cB === undefined) return;
            if (cA === cB) {
                const pairKey = a < b ? `${a}\0${b}` : `${b}\0${a}`;
                if (!internalConflictSeen.has(pairKey)) {
                    internalConflictSeen.add(pairKey);
                    warnings.push(`Conflicting rules: ${a} and ${b} are linked through pairing rules while also excluding each other.`);
                }
            } else {
                clusterExcludes[cA].add(cB);
                clusterExcludes[cB].add(cA);
            }
        });
    });

    // 2. Compute balanced bucket capacities (expanding if any paired cluster exceeds targetSize)
    const base = Math.floor(n / numGroups);
    const extra = n % numGroups;
    const baseCaps = Array.from({ length: numGroups }, (_, idx) => base + (idx < extra ? 1 : 0));
    const sortedClusterSizes = clusters.map(c => c.length).sort((a, b) => b - a);
    const caps = baseCaps.slice();
    sortedClusterSizes.forEach((sz, idx) => {
        if (idx < caps.length && sz > caps[idx]) {
            caps[idx] = sz;
        }
    });
    clusters.forEach(comp => {
        if (comp.length > targetSize) {
            warnings.push(`Paired group (${comp.join(', ')}) has ${comp.length} students and was kept together.`);
        }
    });

    const countConflictsInBucket = (cIdx, bucketClusterIds) => {
        let count = 0;
        const excSet = clusterExcludes[cIdx];
        for (let i = 0; i < bucketClusterIds.length; i++) {
            if (excSet.has(bucketClusterIds[i])) count++;
        }
        return count;
    };

    // 3. Multi-restart randomized constraint solver (bounded backtracking + greedy fallback)
    const TRIALS = 48;
    let bestSolution = null;
    let bestScore = Infinity;

    for (let t = 0; t < TRIALS; t++) {
        const randOrder = shuffleArr(clusters.map((_, idx) => idx));
        const rankMap = new Map(randOrder.map((cIdx, pos) => [cIdx, pos]));
        const orderedClusters = clusters.map((_, idx) => idx).sort((a, b) => {
            if (clusters[b].length !== clusters[a].length) return clusters[b].length - clusters[a].length;
            if (clusterExcludes[b].size !== clusterExcludes[a].size) return clusterExcludes[b].size - clusterExcludes[a].size;
            return rankMap.get(a) - rankMap.get(b);
        });

        const bucketClusters = Array.from({ length: numGroups }, () => []);
        const bucketSizes = new Array(numGroups).fill(0);
        const trialCaps = shuffleArr(caps);
        let nodesVisited = 0;
        const NODE_LIMIT = 300;

        const backtrack = (pos) => {
            if (pos === orderedClusters.length) return true;
            if (++nodesVisited > NODE_LIMIT) return false;
            const cIdx = orderedClusters[pos];
            const cSize = clusters[cIdx].length;

            const candidates = shuffleArr(Array.from({ length: numGroups }, (_, b) => b))
                .filter(b => bucketSizes[b] + cSize <= trialCaps[b] && countConflictsInBucket(cIdx, bucketClusters[b]) === 0)
                .sort((b1, b2) => bucketSizes[b1] - bucketSizes[b2]);

            for (let i = 0; i < candidates.length; i++) {
                const b = candidates[i];
                bucketClusters[b].push(cIdx);
                bucketSizes[b] += cSize;
                if (backtrack(pos + 1)) return true;
                bucketClusters[b].pop();
                bucketSizes[b] -= cSize;
            }
            return false;
        };

        if (backtrack(0)) {
            bestSolution = bucketClusters.map(b => b.slice());
            bestScore = 0;
            break;
        }

        const gBuckets = Array.from({ length: numGroups }, () => []);
        const gSizes = new Array(numGroups).fill(0);
        let totalConflicts = 0;
        let totalOverflow = 0;

        orderedClusters.forEach(cIdx => {
            const cSize = clusters[cIdx].length;
            let chosenB = 0;
            let chosenCost = Infinity;
            const bOrder = shuffleArr(Array.from({ length: numGroups }, (_, b) => b));
            bOrder.forEach(b => {
                const conf = countConflictsInBucket(cIdx, gBuckets[b]);
                const overflow = Math.max(0, gSizes[b] + cSize - trialCaps[b]);
                const cost = conf * 10000 + overflow * 200 + gSizes[b];
                if (cost < chosenCost) {
                    chosenCost = cost;
                    chosenB = b;
                }
            });
            totalConflicts += countConflictsInBucket(cIdx, gBuckets[chosenB]);
            gBuckets[chosenB].push(cIdx);
            gSizes[chosenB] += cSize;
        });

        gSizes.forEach((sz, b) => {
            totalOverflow += Math.max(0, sz - trialCaps[b]);
        });
        const score = totalConflicts * 10000 + totalOverflow * 200;
        if (score < bestScore) {
            bestScore = score;
            bestSolution = gBuckets;
            if (score === 0) break;
        }
    }

    const finalBuckets = shuffleArr(bestSolution || Array.from({ length: numGroups }, () => []))
        .map(clusterIds => {
            const members = [];
            clusterIds.forEach(cIdx => {
                clusters[cIdx].forEach(s => members.push(s));
            });
            return members;
        })
        .filter(g => g.length > 0);

    const unmetExcludes = [];
    const unmetSeen = new Set();
    finalBuckets.forEach(group => {
        for (let i = 0; i < group.length; i++) {
            const a = group[i];
            const excList = cleanRules[a]?.exclude || [];
            for (let j = i + 1; j < group.length; j++) {
                const b = group[j];
                if (excList.includes(b)) {
                    const key = a < b ? `${a}\0${b}` : `${b}\0${a}`;
                    if (!unmetSeen.has(key)) {
                        unmetSeen.add(key);
                        unmetExcludes.push([a, b]);
                    }
                }
            }
        }
    });
    if (unmetExcludes.length > 0) {
        const pairLabels = unmetExcludes.slice(0, 3).map(([a, b]) => `${a} & ${b}`).join(', ');
        warnings.push(`Could not separate ${pairLabels}${unmetExcludes.length > 3 ? ` (+${unmetExcludes.length - 3} more)` : ''} with ${numGroups} group${numGroups === 1 ? '' : 's'}.`);
    }

    return {
        groups: finalBuckets,
        numGroups: finalBuckets.length,
        warnings,
        unmetExcludes,
        rulesCount
    };
}

function readStorageCache(storageKey, requireNonEmptyTeachers = false) {
    try {
        const raw = localStorage.getItem(storageKey);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (requireNonEmptyTeachers && (!parsed || !Array.isArray(parsed.teachers) || parsed.teachers.length === 0)) {
            return null;
        }
        return parsed;
    } catch (_) {
        return null;
    }
}

function writeStorageCache(storageKey, payload) {
    try {
        localStorage.setItem(storageKey, JSON.stringify(payload));
    } catch (err) {
        console.warn('LocalStorage write skipped:', err);
    }
}

const loadGuestLocalCache = () => readStorageCache(GUEST_LOCAL_STORAGE_KEY, true);
const saveGuestLocalCache = () => writeStorageCache(GUEST_LOCAL_STORAGE_KEY, {
    version: 1,
    updatedAt: new Date().toISOString(),
    activeTeacherId: 'local_guest',
    activeScreenId: state.activeScreenId,
    teachers: state.teachers,
    screens: state.screens
});

function enterLocalGuestMode(showFeedback = false) {
    clearTimeout(state.syncTimer);
    closeWidgetSettingsPopover();
    state.isStaffUnlocked = false;
    setSessionStaffLogin(false);
    state.loadedTeacherIds.clear();

    const guestCached = loadGuestLocalCache();
    if (guestCached && Array.isArray(guestCached.screens) && guestCached.screens.length > 0) {
        state.teachers = guestCached.teachers;
        state.screens = guestCached.screens;
        state.teachers.forEach(t => ensureTeacherAgendas(t));
        state.activeTeacherId = state.teachers[0].id;
        state.activeScreenId = state.screens.some(s => s.id === guestCached.activeScreenId)
            ? guestCached.activeScreenId
            : state.screens[0].id;
    } else {
        const seed = buildGuestLocalSeedData();
        state.teachers = seed.teachers;
        state.screens = seed.screens;
        state.activeTeacherId = 'local_guest';
        state.activeScreenId = seed.screens[0].id;
        saveGuestLocalCache();
    }

    renderTeacherUI();
    renderScreenDropdown();
    loadActiveScreenToCanvas();
    setSaveStatus('local-guest');
    if (showFeedback) {
        showToast('Locked to Local Board (saved on this device only).');
    }
}

async function unlockStaffMode(preferredTeacherId = null, showFeedback = true, options = {}) {
    const openPickerAfterIndex = Boolean(options && options.openPickerAfterIndex);
    state.isStaffUnlocked = true;
    state.loadedTeacherIds.clear();
    state.recentTeacherIds = loadRecentTeacherIds();

    const cached = loadFromLocalCache();
    if (cached) {
        const sanitized = sanitizeWorkspaceProfiles(cached.teachers, cached.screens);
        state.teachers = sanitized.teachers;
        state.screens = sanitized.screens;
        const cachedLoaded = Array.isArray(cached.loadedTeacherIds)
            ? cached.loadedTeacherIds
            : Array.from(new Set(state.screens.map(s => s.teacherId)));
        cachedLoaded.forEach(id => {
            if (state.teachers.some(t => t.id === id)) {
                state.loadedTeacherIds.add(id);
            }
        });
        const desiredId = preferredTeacherId || state.defaultStartupTeacherId || sanitized.staffId;
        state.activeTeacherId = state.teachers.some(t => t.id === desiredId)
            ? desiredId
            : sanitized.staffId;
        const activeScreens = getTeacherScreens(state.activeTeacherId);
        state.activeScreenId = activeScreens.some(s => s.id === cached.activeScreenId)
            ? cached.activeScreenId
            : (activeScreens[0]?.id || state.screens[0]?.id);
        if (sanitized.changed) {
            saveToLocalCache();
        }
    } else {
        const seed = buildDefaultSeedData();
        state.teachers = seed.teachers;
        state.screens = seed.screens;
        state.teachers.forEach(t => state.loadedTeacherIds.add(t.id));
        state.activeTeacherId = preferredTeacherId && state.teachers.some(t => t.id === preferredTeacherId)
            ? preferredTeacherId
            : state.teachers[0].id;
        state.activeScreenId = getTeacherScreens(state.activeTeacherId)[0]?.id || state.screens[0].id;
        saveToLocalCache();
    }

    renderTeacherUI();
    renderScreenDropdown();
    loadActiveScreenToCanvas();
    setSaveStatus(hasValidAuthToken() ? 'syncing' : 'error');
    if (showFeedback) {
        showToast('Staff profiles unlocked!');
    }

    if (openPickerAfterIndex) {
        await fetchTeacherIndexFromCloud();
        renderTeacherUI();
        return true;
    }

    const syncPreferredId = preferredTeacherId ||
        state.defaultStartupTeacherId || sanitizedDefaultStaffId();
    requestAnimationFrame(() => {
        setTimeout(async () => {
            try {
                const idxRes = await fetchTeacherIndexFromCloud();
                if (!idxRes.ok) {
                    setSaveStatus('error');
                    return;
                }
                const targetId = (syncPreferredId && state.teachers.some(t => t.id === syncPreferredId))
                    ? syncPreferredId
                    : sanitizedDefaultStaffId();
                if (targetId) {
                    state.activeTeacherId = targetId;
                    const beforeScreens = JSON.stringify(getTeacherScreens(targetId));
                    await ensureTeacherBoardLoaded(targetId);
                    const afterScreensList = getTeacherScreens(targetId);
                    if (!afterScreensList.some(s => s.id === state.activeScreenId)) {
                        state.activeScreenId = afterScreensList[0]?.id || null;
                    }
                    if (beforeScreens !== JSON.stringify(afterScreensList)) {
                        renderTeacherUI();
                        renderScreenDropdown();
                        loadActiveScreenToCanvas();
                    } else {
                        renderTeacherUI();
                    }
                }
                state.lastSyncedAt = Date.now();
                setSaveStatus(state.dirtyTeacherIds.size ? 'syncing' : 'synced');
            } catch (_) {
                setSaveStatus('error');
            }
        }, 0);
    });
    return true;
}

function sanitizedDefaultStaffId() {
    const staffProfile = state.teachers.find(t =>
        t.id === 'prof_staff' || String(t.name || '').trim().toLowerCase() === 'staff'
    );
    return staffProfile ? staffProfile.id : (state.teachers[0]?.id || null);
}


function sanitizeWorkspaceProfiles(teachersList, screensList) {
    let changed = false;
    const rawTeachers = Array.isArray(teachersList) ? teachersList : [];
    const rawScreens = Array.isArray(screensList) ? screensList : [];

    const filteredTeachers = rawTeachers.filter(t => {
        if (!t) return false;
        const isLegacyId = LEGACY_SAMPLE_IDS.has(String(t.id || '').toLowerCase());
        const isLegacyName = LEGACY_SAMPLE_NAMES.has(String(t.name || '').trim().toLowerCase());
        if (isLegacyId || isLegacyName) {
            changed = true;
            return false;
        }
        return true;
    });

    const keptIds = new Set(filteredTeachers.map(t => t.id));
    const filteredScreens = rawScreens.filter(s => {
        if (!s) return false;
        if (!keptIds.has(s.teacherId)) {
            changed = true;
            return false;
        }
        return true;
    });

    filteredTeachers.forEach(t => {
        if (t.id === 'teacher_huang') {
            t.id = 'prof_huang';
            changed = true;
        }
        if (typeof t.hasPin !== 'boolean') {
            t.hasPin = Boolean(String(t.pin || '').trim());
        }
        delete t.pin;
        normalizeTeacherSchoolFields(t);
        if (!t.rosters || typeof t.rosters !== 'object') {
            t.rosters = { '1st Period Bio': ['Maya', 'Liam', 'Sofia', 'Noah', 'Elena', 'Marcus'] };
        }
        const beforeLen = Array.isArray(t.agendas) ? t.agendas.length : 0;
        ensureTeacherAgendas(t);
        if (beforeLen === 0) changed = true;
        ensureTeacherVideoPresets(t);
    });

    filteredScreens.forEach(s => {
        if (s.teacherId === 'teacher_huang') {
            s.teacherId = 'prof_huang';
            changed = true;
        }
        if (typeof s.bgVideoVolume !== 'number') {
            s.bgVideoVolume = s.bgVideoMuted === false ? 60 : 0;
        }
        if (!Array.isArray(s.widgets)) {
            s.widgets = [];
        }
    });

    let huang = filteredTeachers.find(t =>
        t.id === 'prof_huang' || String(t.name || '').trim().toLowerCase() === 'mr. huang'
    );

    if (!huang) {
        const seed = buildDefaultSeedData();
        huang = seed.teachers.find(t => t.id === 'prof_huang') || seed.teachers[0];
        filteredTeachers.push(huang);
        const huangSeedScreen = seed.screens.find(s => s.teacherId === huang.id);
        if (huangSeedScreen) filteredScreens.push(huangSeedScreen);
        changed = true;
    } else {
        ensureTeacherAgendas(huang);
        const huangScreens = filteredScreens.filter(s => s.teacherId === huang.id);
        if (huangScreens.length === 0) {
            filteredScreens.push(createBoardScreen({
                id: 'screen_huang_daily',
                teacherId: huang.id,
                name: '1st Period - Daily Warm-Up',
                initialAgendaId: huang.agendas[0]?.id
            }));
            changed = true;
        }
    }

    let staff = filteredTeachers.find(t =>
        t.id === 'prof_staff' || String(t.name || '').trim().toLowerCase() === 'staff'
    );

    if (!staff) {
        const staffAgendas = buildDefaultTeacherAgendas('Staff', 'Science Department');
        staff = {
            id: 'prof_staff',
            name: 'Staff',
            subject: 'Science Department',
            color: '#0284c7',
            rosters: {
                'Department Roster': ['Teacher 1', 'Teacher 2', 'Teacher 3', 'Teacher 4']
            },
            agendas: staffAgendas
        };
        filteredTeachers.unshift(staff);
        filteredScreens.unshift(createBoardScreen({
            id: 'screen_staff_main',
            teacherId: staff.id,
            name: 'Department Main Board',
            initialAgendaId: staffAgendas[0]?.id
        }));
        changed = true;
    } else {
        ensureTeacherAgendas(staff);
        const staffIdx = filteredTeachers.indexOf(staff);
        if (staffIdx > 0) {
            filteredTeachers.splice(staffIdx, 1);
            filteredTeachers.unshift(staff);
            changed = true;
        }
        const staffScreens = filteredScreens.filter(s => s.teacherId === staff.id);
        if (staffScreens.length === 0) {
            filteredScreens.unshift(createBoardScreen({
                id: 'screen_staff_main',
                teacherId: staff.id,
                name: 'Department Main Board',
                initialAgendaId: staff.agendas[0]?.id
            }));
            changed = true;
        }
    }

    return {
        teachers: filteredTeachers,
        screens: filteredScreens,
        staffId: staff.id,
        huangId: huang.id,
        changed
    };
}

/* ==========================================================================
   LOCAL & CLOUD PERSISTENCE (GOOGLE APPS SCRIPT)
   ========================================================================== */
function getAppsScriptUrl() {
    try {
        return localStorage.getItem(APPS_SCRIPT_URL_KEY) || DEFAULT_APPS_SCRIPT_URL;
    } catch (_) {
        return DEFAULT_APPS_SCRIPT_URL;
    }
}

function setAppsScriptUrl(url) {
    try {
        if (url && url.trim()) {
            localStorage.setItem(APPS_SCRIPT_URL_KEY, url.trim());
        } else {
            localStorage.removeItem(APPS_SCRIPT_URL_KEY);
        }
    } catch (_) {}
}

function setSaveStatus(status) {
    const dot = document.getElementById('syncStatusDot');
    const text = document.getElementById('syncStatusText');
    const icon = document.getElementById('syncStatusIcon');
    if (!dot || !text) return;

    dot.className = 'w-2 h-2 rounded-full';
    const setIcon = (name, cls) => {
        if (!icon) return;
        if (icon.getAttribute('data-lucide') !== name) {
            icon.setAttribute('data-lucide', name);
        }
        icon.setAttribute('class', cls);
        refreshIcons(icon.parentElement || icon);
    };
    if (status === 'local-guest' || !state.isStaffUnlocked) {
        dot.classList.add('bg-amber-500');
        text.textContent = 'Staff Unlock';
        setIcon('lock', 'w-3.5 h-3.5 text-amber-600');
        return;
    }
    setIcon('cloud', 'w-3.5 h-3.5 text-sky-600');
    if (status === 'synced') {
        dot.classList.add('bg-emerald-500');
        text.textContent = 'Synced';
    } else if (status === 'syncing') {
        dot.classList.add('bg-amber-400', 'animate-pulse');
        text.textContent = 'Syncing...';
    } else if (status === 'error') {
        dot.classList.add('bg-rose-500');
        text.textContent = 'Local Cache';
    } else {
        dot.classList.add('bg-sky-500');
        text.textContent = 'Saved';
    }
}

/* Local cache: staff history lives on the backend and is loaded
   on demand, so it is kept out of the hot local save. */
function serializeWorkspace(targetTeacherId = null) {
    const keepFullSet = new Set();
    if (state.activeTeacherId && state.activeTeacherId !== 'local_guest') {
        keepFullSet.add(state.activeTeacherId);
    }
    if (state.defaultStartupTeacherId) keepFullSet.add(state.defaultStartupTeacherId);
    const activeTeacherObj = typeof getActiveTeacher === 'function' ? getActiveTeacher() : null;
    const schoolStaff = findStaffProfileForSchool(activeTeacherObj?.school || '');
    if (schoolStaff) keepFullSet.add(schoolStaff.id);
    if (state.teachers.some(t => t.id === 'prof_staff')) keepFullSet.add('prof_staff');
    state.dirtyTeacherIds.forEach(id => keepFullSet.add(id));

    (state.recentTeacherIds || []).forEach(id => {
        if (keepFullSet.size < MAX_CACHED_FULL_BOARDS && state.loadedTeacherIds.has(id)) {
            keepFullSet.add(id);
        }
    });
    state.loadedTeacherIds.forEach(id => {
        if (keepFullSet.size < MAX_CACHED_FULL_BOARDS) {
            keepFullSet.add(id);
        }
    });

    return {
        version: 6,
        updatedAt: new Date().toISOString(),
        targetTeacherId: targetTeacherId || null,
        activeTeacherId: state.activeTeacherId,
        activeScreenId: state.activeScreenId,
        loadedTeacherIds: Array.from(keepFullSet).filter(id => state.loadedTeacherIds.has(id)),
        teachers: state.teachers.map(teacher => {
            const copy = { ...teacher };
            delete copy.pin;
            if (state.isStaffUnlocked) copy.agendaHistory = [];
            if (state.isStaffUnlocked && !keepFullSet.has(teacher.id)) {
                copy.rosters = {};
                copy.agendas = [];
                copy.videoPresets = [];
            }
            return copy;
        }),
        screens: state.isStaffUnlocked
            ? state.screens.filter(s => keepFullSet.has(s.teacherId))
            : state.screens
    };
}

function saveToLocalCache() {
    clearTimeout(state.localSaveTimer);
    state.localSaveTimer = null;
    writeStorageCache(LOCAL_STORAGE_KEY, serializeWorkspace());
}

function scheduleLocalCacheSave() {
    clearTimeout(state.localSaveTimer);
    state.localSaveTimer = setTimeout(saveToLocalCache, 350);
}

function scheduleGuestCacheSave() {
    clearTimeout(state.guestSaveTimer);
    state.guestSaveTimer = setTimeout(() => {
        state.guestSaveTimer = null;
        saveGuestLocalCache();
    }, 350);
}

function flushPendingLocalSaves() {
    if (state.localSaveTimer) saveToLocalCache();
    if (state.guestSaveTimer) {
        clearTimeout(state.guestSaveTimer);
        state.guestSaveTimer = null;
        saveGuestLocalCache();
    }
}

const loadFromLocalCache = () => readStorageCache(LOCAL_STORAGE_KEY, false);

function markTeachersDirty(teacherIds) {
    (teacherIds || []).forEach(id => {
        if (id) state.dirtyTeacherIds.add(id);
    });
}

function scheduleWorkspaceSave(fullWorkspaceSync = false, teacherIds = null) {
    if (!state.isStaffUnlocked) {
        scheduleGuestCacheSave();
        setSaveStatus('local-guest');
        return;
    }
    if (fullWorkspaceSync) {
        markTeachersDirty(state.teachers.map(teacher => teacher.id));
    } else if (teacherIds && teacherIds.length) {
        markTeachersDirty(teacherIds);
    } else {
        markTeachersDirty([state.activeTeacherId]);
    }
    scheduleLocalCacheSave();
    if (!hasValidAuthToken()) {
        setSaveStatus('error');
        return;
    }
    setSaveStatus('syncing');
    clearTimeout(state.syncTimer);
    state.syncTimer = setTimeout(() => { pushToAppsScript(false); }, 900);
}

function teacherSyncItem(teacher) {
    const copy = JSON.parse(JSON.stringify(teacher));
    copy.subject = formatSchoolSubjectForBackend(teacher.school, teacher.subject);
    delete copy.school;
    delete copy.pin;
    delete copy.agendaHistory;
    const item = {
        teacher: copy,
        screens: JSON.parse(JSON.stringify(
            state.screens.filter(s => s.teacherId === teacher.id))),
        baseRevision: Number(teacher.revision) || 0
    };
    if (Object.prototype.hasOwnProperty.call(state.pinChanges, teacher.id)) {
        item.pinChange = state.pinChanges[teacher.id];
        if (Object.prototype.hasOwnProperty.call(state.pinAuths, teacher.id)) {
            item.pinAuth = state.pinAuths[teacher.id];
        }
    }
    return item;
}

async function ensureKnownRevisions() {
    const unknown = state.teachers.filter(teacher =>
        state.dirtyTeacherIds.has(teacher.id) &&
        (teacher.revision === undefined || teacher.revision === null));
    if (!unknown.length) return;
    const data = await apiRequest('getIndex');
    const revisions = {};
    (data.teachers || []).forEach(teacher => {
        revisions[teacher.id] = Number(teacher.revision) || 0;
    });
    unknown.forEach(teacher => {
        teacher.revision = revisions[teacher.id] || 0;
    });
}

function mergeRemoteTeacherIndex(remoteTeachers) {
    const rawList = Array.isArray(remoteTeachers) ? remoteTeachers : [];
    const localById = {};
    state.teachers.forEach(t => { localById[t.id] = t; });

    const seenIds = new Set();
    const nextTeachers = [];

    rawList.forEach(raw => {
        if (!raw || !raw.id) return;
        const rawId = raw.id === 'teacher_huang' ? 'prof_huang' : String(raw.id);
        if (LEGACY_SAMPLE_IDS.has(rawId.toLowerCase()) ||
            LEGACY_SAMPLE_NAMES.has(String(raw.name || '').trim().toLowerCase())) {
            return;
        }
        if (seenIds.has(rawId)) return;
        seenIds.add(rawId);

        const local = localById[rawId];
        const remoteRev = Number(raw.revision) || 1;
        const isDirty = state.dirtyTeacherIds.has(rawId);
        const isLoaded = state.loadedTeacherIds.has(rawId);

        if (local && isLoaded && (isDirty || Number(local.revision || 0) === remoteRev)) {
            if (!isDirty) {
                const parsed = parseSchoolAndSubject(raw.subject, raw.school);
                local.name = raw.name || local.name;
                local.school = parsed.school;
                local.subject = parsed.subject;
                local.color = raw.color || local.color;
                local.hasPin = Boolean(raw.hasPin);
                local.revision = remoteRev;
                local.historyCount = Number(raw.historyCount) || 0;
            }
            nextTeachers.push(local);
        } else {
            state.loadedTeacherIds.delete(rawId);
            state.screens = state.screens.filter(s => s.teacherId !== rawId);
            const parsed = parseSchoolAndSubject(raw.subject, raw.school);
            nextTeachers.push({
                id: rawId,
                name: raw.name || 'Teacher',
                school: parsed.school,
                subject: parsed.subject,
                hasPin: Boolean(raw.hasPin),
                color: raw.color || '#0d9488',
                revision: remoteRev,
                historyCount: Number(raw.historyCount) || 0,
                rosters: {},
                agendas: [],
                agendaHistory: (local && state.historyLoadedTeacherIds.has(rawId)) ? local.agendaHistory : [],
                videoPresets: []
            });
        }
    });

    // Preserve unsaved local teachers (explicitly dirty/user-created) not yet on the server
    state.teachers.forEach(local => {
        if (!seenIds.has(local.id) && state.dirtyTeacherIds.has(local.id)) {
            seenIds.add(local.id);
            nextTeachers.push(local);
        }
    });

    if (nextTeachers.length === 0) {
        const seed = buildDefaultSeedData();
        state.teachers = seed.teachers;
        state.screens = seed.screens;
        state.teachers.forEach(t => state.loadedTeacherIds.add(t.id));
        return state.teachers;
    }

    state.teachers = nextTeachers;
    state.screens = state.screens.filter(s => seenIds.has(s.teacherId));
    for (const id of Array.from(state.loadedTeacherIds)) {
        if (!seenIds.has(id)) state.loadedTeacherIds.delete(id);
    }
    return state.teachers;
}

async function fetchTeacherIndexFromCloud() {
    if (!state.isStaffUnlocked || !hasValidAuthToken()) {
        return { ok: false, teachers: state.teachers };
    }
    try {
        const data = await apiRequest('getIndex');
        mergeRemoteTeacherIndex(data.teachers || []);
        saveToLocalCache();
        return { ok: true, teachers: state.teachers };
    } catch (err) {
        return { ok: false, error: err, teachers: state.teachers };
    }
}

async function ensureTeacherBoardLoaded(teacherId, forceReload = false, options = {}) {
    const id = String(teacherId || '').trim();
    if (!id || id === 'local_guest') return null;
    const skipRevisionCheck = Boolean(options && options.skipRevisionCheck);
    let teacher = state.teachers.find(t => t.id === id) || null;
    if (!state.isStaffUnlocked || !hasValidAuthToken()) {
        if (teacher) {
            ensureTeacherAgendas(teacher);
            ensureTeacherVideoPresets(teacher);
        }
        return teacher;
    }
    if (!forceReload && state.loadedTeacherIds.has(id)) {
        if (teacher) {
            ensureTeacherAgendas(teacher);
            ensureTeacherVideoPresets(teacher);
        }
        return teacher;
    }
    if (!forceReload && teacher && Number(teacher.revision) === 0) {
        ensureTeacherAgendas(teacher);
        ensureTeacherVideoPresets(teacher);
        state.loadedTeacherIds.add(id);
        return teacher;
    }
    try {
        const reqPayload = { teacherId: id };
        if (forceReload && !skipRevisionCheck && state.loadedTeacherIds.has(id) && teacher && Number(teacher.revision) > 0) {
            reqPayload.knownRevision = Number(teacher.revision);
        }
        const data = await apiRequest('getTeacher', reqPayload);
        if (data && data.unchanged === true && teacher) {
            if (typeof data.historyCount === 'number') {
                teacher.historyCount = Number(data.historyCount) || teacher.historyCount || 0;
            }
            return teacher;
        }
        if (!data || !data.teacher) return teacher;
        const remote = data.teacher;
        const prev = state.teachers.find(t => t.id === id);
        const merged = {
            ...remote,
            id: remote.id || id,
            pin: '',
            hasPin: Boolean(remote.hasPin),
            revision: Number(remote.revision) || 1,
            historyCount: Number(remote.historyCount) || 0,
            rosters: (remote.rosters && typeof remote.rosters === 'object') ? remote.rosters : {},
            agendas: Array.isArray(remote.agendas) ? remote.agendas : [],
            videoPresets: Array.isArray(remote.videoPresets) ? remote.videoPresets : [],
            agendaHistory: (prev && state.historyLoadedTeacherIds.has(id)) ? prev.agendaHistory : []
        };
        normalizeTeacherSchoolFields(merged);
        ensureTeacherAgendas(merged);
        ensureTeacherVideoPresets(merged);

        const idx = state.teachers.findIndex(t => t.id === id);
        if (idx >= 0) {
            state.teachers[idx] = merged;
        } else {
            state.teachers.push(merged);
        }

        const incomingScreens = (Array.isArray(data.screens) ? data.screens : []).map(s => ({
            ...s,
            teacherId: id,
            bgVideoVolume: typeof s.bgVideoVolume === 'number' ? s.bgVideoVolume : (s.bgVideoMuted === false ? 60 : 0),
            widgets: Array.isArray(s.widgets) ? s.widgets : []
        }));
        state.screens = state.screens.filter(s => s.teacherId !== id).concat(incomingScreens);
        state.loadedTeacherIds.add(id);
        saveToLocalCache();
        return merged;
    } catch (err) {
        if (teacher) {
            ensureTeacherAgendas(teacher);
            ensureTeacherVideoPresets(teacher);
        }
        return teacher;
    }
}

async function pushToAppsScript(showFeedback = false, targetTeacherId = null) {
    if (!state.isStaffUnlocked) return false;
    if (targetTeacherId) markTeachersDirty([targetTeacherId]);
    if (!hasValidAuthToken()) {
        setSaveStatus('error');
        if (showFeedback) showToast('Saved locally. Unlock staff profiles to sync.');
        return false;
    }
    if (state.saveInFlight) {
        return state.saveInFlight.then(() => pushToAppsScript(showFeedback));
    }
    clearTimeout(state.syncTimer);
    flushPendingLocalSaves();
    if (!state.dirtyTeacherIds.size) {
        setSaveStatus('synced');
        if (showFeedback) showToast('Already synced to Google Sheet cloud!');
        return true;
    }

    const run = async () => {
        setSaveStatus('syncing');
        let submittedIds = [];
        try {
            await ensureKnownRevisions();
            const dirtyIds = Array.from(state.dirtyTeacherIds);
            const items = dirtyIds
                .map(id => state.teachers.find(teacher => teacher.id === id))
                .filter(teacher => teacher && (state.loadedTeacherIds.has(teacher.id) || Number(teacher.revision) === 0))
                .map(teacherSyncItem);
            submittedIds = items.map(item => item.teacher.id);
            submittedIds.forEach(id => state.dirtyTeacherIds.delete(id));
            if (!items.length) {
                setSaveStatus('synced');
                return true;
            }
            const result = await apiRequest(
                items.length === 1 ? 'saveTeacher' : 'saveTeachers',
                items.length === 1 ? items[0] : { items });
            Object.entries(result.revisions || {}).forEach(([id, revision]) => {
                const teacher = state.teachers.find(t => t.id === id);
                if (teacher) teacher.revision = Number(revision) || teacher.revision;
                delete state.pinChanges[id];
                delete state.pinAuths[id];
            });
            state.conflictState = null;
            if (typeof dismissConflictRecoveryBanner === 'function') {
                dismissConflictRecoveryBanner();
            }
            state.lastSyncedAt = Date.now();
            scheduleLocalCacheSave();
            if (state.dirtyTeacherIds.size) {
                clearTimeout(state.syncTimer);
                state.syncTimer = setTimeout(() => { pushToAppsScript(false); }, 250);
                setSaveStatus('syncing');
            } else {
                setSaveStatus('synced');
            }
            if (showFeedback) showToast('Saved to Google Sheet cloud!');
            return true;
        } catch (err) {
            submittedIds.forEach(id => state.dirtyTeacherIds.add(id));
            setSaveStatus('error');
            if (err.code === 'CONFLICT') {
                state.conflictState = {
                    teacherIds: submittedIds.slice(),
                    conflictTeacherId: (err.data && err.data.teacherId) || submittedIds[0] || state.activeTeacherId,
                    currentRevision: Number(err.data && err.data.currentRevision) || 0,
                    message: err.message || 'This profile was changed on another computer.'
                };
                if (typeof showConflictRecoveryBanner === 'function') {
                    showConflictRecoveryBanner(state.conflictState);
                } else {
                    showToast('This profile changed on another computer. Reload to get the newest version; your local copy is kept in this browser.');
                }
            } else if (err.code === 'UNAUTHORIZED') {
                showToast('Saved locally. Staff unlock expired — unlock profiles again to sync.');
            } else if (err.code === 'PIN_AUTH_REQUIRED' || err.code === 'RATE_LIMITED') {
                showToast(err.message || 'PIN verification required to save changes.');
            } else if (showFeedback) {
                showToast('Saved locally (cloud offline).');
            }
            return false;
        } finally {
            state.saveInFlight = null;
        }
    };
    state.saveInFlight = run();
    return state.saveInFlight;
}

async function fetchFromAppsScript(forceFullFetch = false) {
    try {
        if (forceFullFetch) {
            const data = await apiRequest('getWorkspace');
            return { ok: true, data };
        }
        const knownRevisions = {};
        const knownHistoryCounts = {};
        state.teachers.forEach(teacher => {
            if (Number(teacher.revision) > 0) {
                knownRevisions[teacher.id] = Number(teacher.revision);
                knownHistoryCounts[teacher.id] =
                    Number(teacher.historyCount) || 0;
            }
        });
        const data = await apiRequest('getWorkspace', {
            knownRevisions, knownHistoryCounts
        });
        return { ok: true, data };
    } catch (err) {
        return { ok: false, data: null, error: err };
    }
}

async function ensureAgendaHistoryLoaded(teacher) {
    if (!teacher || !state.isStaffUnlocked) return teacher?.agendaHistory || [];
    if (state.historyLoadedTeacherIds.has(teacher.id)) return teacher.agendaHistory;
    const result = await apiRequest('getHistory', { teacherId: teacher.id });
    teacher.agendaHistory = Array.isArray(result.entries) ? result.entries : [];
    teacher.historyCount = teacher.agendaHistory.length;
    state.historyLoadedTeacherIds.add(teacher.id);
    updateAgendaHistoryBadge();
    return teacher.agendaHistory;
}

async function syncLoggedHistory(teacher, entries) {
    if (!teacher || !state.isStaffUnlocked || !entries?.length) return true;
    try {
        const result = await apiRequest('logHistory', {
            teacherId: teacher.id, entries
        });
        teacher.agendaHistory = Array.isArray(result.entries)
            ? result.entries : teacher.agendaHistory;
        teacher.historyCount = Number(result.historyCount) ??
            teacher.agendaHistory.length;
        state.historyLoadedTeacherIds.add(teacher.id);
        updateAgendaHistoryBadge();
        return true;
    } catch (err) {
        showToast('Board saved locally, but agenda history could not sync yet.');
        return false;
    }
}

function applyRemoteWorkspaceData(data, preferredTeacherId = null, overwriteTeacherIds = null) {
    if (!data || !Array.isArray(data.teachers) || data.teachers.length === 0) {
        return { applied: false, cleaned: false };
    }
    const overwriteSet = overwriteTeacherIds instanceof Set
        ? overwriteTeacherIds
        : (Array.isArray(overwriteTeacherIds) ? new Set(overwriteTeacherIds) : null);
    if (overwriteSet) {
        overwriteSet.forEach(id => {
            state.dirtyTeacherIds.delete(id);
            delete state.pinChanges[id];
            delete state.pinAuths[id];
        });
    }
    const sanitized = sanitizeWorkspaceProfiles(data.teachers, data.screens);
    const localById = {};
    state.teachers.forEach(teacher => { localById[teacher.id] = teacher; });

    const nextTeachers = sanitized.teachers.map(remote => {
        const local = localById[remote.id];
        if (local && state.dirtyTeacherIds.has(remote.id) && !(overwriteSet && overwriteSet.has(remote.id))) {
            return local;
        }
        if (local && state.historyLoadedTeacherIds.has(remote.id)) {
            remote.agendaHistory = local.agendaHistory;
        }
        return remote;
    });
    const dirtyScreens = state.screens.filter(screen =>
        state.dirtyTeacherIds.has(screen.teacherId) && !(overwriteSet && overwriteSet.has(screen.teacherId)));
    const nextScreens = sanitized.screens
        .filter(screen => !state.dirtyTeacherIds.has(screen.teacherId) || (overwriteSet && overwriteSet.has(screen.teacherId)))
        .concat(dirtyScreens);

    const unchanged =
        JSON.stringify(state.teachers.map(t => ({ ...t, agendaHistory: [] }))) ===
            JSON.stringify(nextTeachers.map(t => ({ ...t, agendaHistory: [] }))) &&
        JSON.stringify(state.screens) === JSON.stringify(nextScreens);
    state.teachers = nextTeachers;
    state.screens = nextScreens;
    nextTeachers.forEach(t => state.loadedTeacherIds.add(t.id));

    const desiredId = preferredTeacherId || state.defaultStartupTeacherId || sanitized.staffId;
    if (desiredId && state.teachers.some(t => t.id === desiredId)) {
        state.activeTeacherId = desiredId;
    } else if (!state.teachers.some(t => t.id === state.activeTeacherId)) {
        state.activeTeacherId = sanitized.staffId;
    }

    const teacherScreens = state.screens.filter(s => s.teacherId === state.activeTeacherId);
    if (!teacherScreens.some(s => s.id === state.activeScreenId)) {
        state.activeScreenId = (data.activeScreenId && teacherScreens.some(s => s.id === data.activeScreenId))
            ? data.activeScreenId
            : (teacherScreens[0]?.id || state.screens[0]?.id || null);
    }

    saveToLocalCache();
    if (!unchanged) {
        renderTeacherUI();
        renderScreenDropdown();
        loadActiveScreenToCanvas();
    }
    return { applied: true, cleaned: sanitized.changed, unchanged };
}

async function resolveConflictReloadCloud(conflictInfo = state.conflictState) {
    if (!state.isStaffUnlocked || !hasValidAuthToken()) {
        showToast('Unlock staff profiles first to reload from cloud.');
        return false;
    }
    setSaveStatus('syncing');
    const idxRes = await fetchTeacherIndexFromCloud();
    if (!idxRes.ok) {
        setSaveStatus('error');
        showToast('Could not reach Google Sheet to reload.');
        return false;
    }
    const targetIds = (conflictInfo && Array.isArray(conflictInfo.teacherIds) && conflictInfo.teacherIds.length)
        ? conflictInfo.teacherIds
        : [conflictInfo?.conflictTeacherId || state.activeTeacherId].filter(Boolean);

    for (const id of targetIds) {
        state.dirtyTeacherIds.delete(id);
        delete state.pinChanges[id];
        delete state.pinAuths[id];
        await ensureTeacherBoardLoaded(id, true, { skipRevisionCheck: true });
    }
    const activeScreens = getTeacherScreens(state.activeTeacherId);
    if (!activeScreens.some(s => s.id === state.activeScreenId)) {
        state.activeScreenId = activeScreens[0]?.id || null;
    }
    state.conflictState = null;
    if (typeof dismissConflictRecoveryBanner === 'function') {
        dismissConflictRecoveryBanner();
    }
    state.lastSyncedAt = Date.now();
    saveToLocalCache();
    renderTeacherUI();
    renderScreenDropdown();
    loadActiveScreenToCanvas();
    setSaveStatus(state.dirtyTeacherIds.size ? 'syncing' : 'synced');
    showToast('Reloaded latest version from Google Sheet.');
    return true;
}

async function resolveConflictKeepLocal(conflictInfo = state.conflictState) {
    if (!state.isStaffUnlocked || !hasValidAuthToken()) {
        showToast('Unlock staff profiles first to save changes.');
        return false;
    }
    const targetIds = (conflictInfo && Array.isArray(conflictInfo.teacherIds) && conflictInfo.teacherIds.length)
        ? conflictInfo.teacherIds
        : [conflictInfo?.conflictTeacherId || state.activeTeacherId].filter(Boolean);
    if (!targetIds.length) return false;
    setSaveStatus('syncing');
    try {
        const indexData = await apiRequest('getIndex');
        const remoteRevs = {};
        (indexData.teachers || []).forEach(teacher => {
            remoteRevs[teacher.id] = Number(teacher.revision) || 0;
        });
        targetIds.forEach(id => {
            const teacher = state.teachers.find(t => t.id === id);
            if (teacher) {
                teacher.revision = Object.prototype.hasOwnProperty.call(remoteRevs, id) ? remoteRevs[id] : 0;
            }
        });
        state.conflictState = null;
        if (typeof dismissConflictRecoveryBanner === 'function') {
            dismissConflictRecoveryBanner();
        }
        markTeachersDirty(targetIds);
        return await pushToAppsScript(true);
    } catch (err) {
        setSaveStatus('error');
        showToast(err?.message || 'Could not resolve conflict right now.');
        return false;
    }
}

async function syncInitialFromCloud(notifyIfEmpty = false, preferredTeacherId = null, forceFullFetch = false) {
    if (!state.isStaffUnlocked) return false;
    if (!hasValidAuthToken()) {
        setSaveStatus('error');
        return false;
    }
    setSaveStatus('syncing');
    const result = await fetchFromAppsScript(forceFullFetch);
    if (!result.ok) {
        setSaveStatus('error');
        return false;
    }
    if (result.data && result.data.unchanged) {
        state.lastSyncedAt = Date.now();
        setSaveStatus(state.dirtyTeacherIds.size ? 'syncing' : 'synced');
        if (state.dirtyTeacherIds.size) {
            clearTimeout(state.syncTimer);
            state.syncTimer = setTimeout(() => { pushToAppsScript(false); }, 250);
        } else {
            state.conflictState = null;
            if (typeof dismissConflictRecoveryBanner === 'function') dismissConflictRecoveryBanner();
        }
        return true;
    }
    const hasRemoteTeachers = result.data && Array.isArray(result.data.teachers) &&
        result.data.teachers.length > 0;
    if (hasRemoteTeachers) {
        const { cleaned } = applyRemoteWorkspaceData(result.data, preferredTeacherId);
        if (cleaned) {
            markTeachersDirty(state.teachers
                .filter(teacher => !result.data.teachers.some(t => t.id === teacher.id))
                .map(teacher => teacher.id));
            if (state.dirtyTeacherIds.size) return await pushToAppsScript(false);
        }
        state.lastSyncedAt = Date.now();
        setSaveStatus(state.dirtyTeacherIds.size ? 'syncing' : 'synced');
        if (state.dirtyTeacherIds.size) {
            clearTimeout(state.syncTimer);
            state.syncTimer = setTimeout(() => { pushToAppsScript(false); }, 250);
        } else {
            state.conflictState = null;
            if (typeof dismissConflictRecoveryBanner === 'function') dismissConflictRecoveryBanner();
        }
        return true;
    }
    if (notifyIfEmpty) {
        showToast('Cloud sheet initialized with Mr. Huang.');
    }
    markTeachersDirty(state.teachers.map(teacher => teacher.id));
    return await pushToAppsScript(false);
}

