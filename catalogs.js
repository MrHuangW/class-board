const WIDGET_SWATCHES = [
    { name: 'Frosted White', hex: '#ffffff' },
    { name: 'Warm Peach', hex: '#fdba74' },
    { name: 'Soft Butter', hex: '#fef08a' },
    { name: 'Mint Leaf', hex: '#bbf7d0' },
    { name: 'Sky Mist', hex: '#bae6fd' },
    { name: 'Lavender', hex: '#e9d5ff' },
    { name: 'Blush Rose', hex: '#fecdd3' }
];

const DAYLIGHT_THEMES = [
    { id: 'theme-daylight-sky', label: 'Daylight Sky' },
    { id: 'theme-morning-mint', label: 'Morning Mint' },
    { id: 'theme-warm-sand', label: 'Warm Sand' },
    { id: 'theme-soft-lavender', label: 'Soft Lavender' },
    { id: 'theme-botanical-grid', label: 'Botanical Grid' },
    { id: 'theme-science-dots', label: 'Lab Dot Grid' },
    { id: 'theme-coral-breeze', label: 'Coral Breeze' },
    { id: 'theme-clean-chalk', label: 'Clean Slate' },
    { id: 'theme-scenic-forest', label: 'Forest Canopy' },
    { id: 'theme-scenic-ocean', label: 'Ocean Horizon' },
    { id: 'theme-scenic-meadow', label: 'Sunny Meadow' },
    { id: 'theme-scenic-sunset', label: 'Pastel Sunset' }
];

const MIN_WIDGET_SIZES = {
    calendar: { w: 215, h: 235 },
    timer: { w: 250, h: 210 },
    clock: { w: 185, h: 170 },
    volume: { w: 230, h: 210 },
    video: { w: 300, h: 220 },
    image: { w: 240, h: 200 },
    agenda: { w: 240, h: 170 },
    textbox: { w: 220, h: 150 },
    workmode: { w: 230, h: 185 },
    picker: { w: 260, h: 220 },
    qrcode: { w: 210, h: 230 },
    qr: { w: 210, h: 230 },
    poll: { w: 260, h: 220 },
    sketch: { w: 260, h: 220 },
    bellschedule: { w: 250, h: 220 },
    scienceref: { w: 340, h: 250 }
};

/* ==========================================================================
   WALLPAPER CATALOGS (URL-BASED, COMPACT PHOTO-ID CATALOG)
   ========================================================================== */
const unsplashUrl = (photoId, q = 80, width = 1600) =>
    `https://images.unsplash.com/photo-${photoId}?auto=format&fit=crop&w=${width}&q=${q}`;

const RAW_WALLPAPER_TOPICS = [
    {
        id: 'topic_ecology',
        title: 'Ecology & Forests',
        tag: 'Ecology',
        description: 'Temperate rainforests, old-growth canopies, mosses, and woodland ecosystems.',
        bannerPhotoId: '1448375240586-882707db888b',
        items: [
            ['eco_1', 'Morning Forest Mist', 'Ecology', '1448375240586-882707db888b'],
            ['eco_2', 'Sunlit Woodland Canopy', 'Forest', '1441974231531-c6227db76b6e'],
            ['eco_3', 'Temperate Fern Floor', 'Understory', '1518531933037-91b2f5f229cc'],
            ['eco_4', 'Autumn Deciduous Woods', 'Biome', '1476820865390-c52aeebb9891'],
            ['eco_5', 'Mossy Forest Stream', 'Watershed', '1432405972618-c60b0225b8f9'],
            ['eco_6', 'Boreal Conifer Ridge', 'Taiga', '1511497584788-876760111969'],
            ['eco_7', 'Giant Redwood Grove', 'Old Growth', '1425913397330-cf8af2ff40a1'],
            ['eco_8', 'Bamboo Forest Trail', 'Canopy', '1440581572325-0bea30075d9d'],
            ['eco_9', 'Birch Trees in Sunlight', 'Woodland', '1473448912268-2022ce9509d8'],
            ['eco_10', 'Rainforest Waterfall', 'Hydrology', '1433086966358-54859d0ed716'],
            ['eco_11', 'Misty Evergreen Valley', 'Ecosystem', '1502082553048-f009c37129b9'],
            ['eco_12', 'Emerald Moss Forest', 'Bryophytes', '1542273917363-3b1817f69a2d']
        ]
    },
    {
        id: 'topic_marine',
        title: 'Marine & Oceans',
        tag: 'Marine',
        description: 'Coral reefs, pelagic currents, coastal tides, and marine biodiversity.',
        bannerPhotoId: '1546026423-cc4642628d2b',
        items: [
            ['mar_1', 'Vibrant Coral Reef', 'Reef', '1546026423-cc4642628d2b'],
            ['mar_2', 'Open Ocean Horizon', 'Pelagic', '1507525428034-b723cf961d3e'],
            ['mar_3', 'Pacific Coastal Surf', 'Tidal', '1505118380757-91f5f5632de0'],
            ['mar_4', 'Underwater Sunbeams', 'Photic Zone', '1518837695005-2083093ee35b'],
            ['mar_5', 'Turquoise Atoll Lagoon', 'Atoll', '1506929562872-bb421503ef21'],
            ['mar_6', 'Sea Turtle Reef', 'Fauna', '1437622368342-7a3d73a34c8f'],
            ['mar_7', 'Bioluminescent Jellyfish', 'Cnidaria', '1545671913-b89ac1b4ac10'],
            ['mar_8', 'Kelp Forest Canopy', 'Algae', '1582967788606-a171c1080cb0'],
            ['mar_9', 'Deep Blue Wave Crest', 'Currents', '1500375592092-40eb2168fd21'],
            ['mar_10', 'Tropical Reef Fish School', 'Biodiversity', '1544551763-46a013bb70d5'],
            ['mar_11', 'Rocky Tide Pool Coast', 'Intertidal', '1519046904884-53103b34b206'],
            ['mar_12', 'Aerial Coral Shoals', 'Bathymetry', '1507525428034-b723cf961d3e', 85]
        ]
    },
    {
        id: 'topic_wilderness',
        title: 'Wilderness & Scenery',
        tag: 'Wilderness',
        description: 'Alpine lakes, mountain peaks, river valleys, and untouched national parks.',
        bannerPhotoId: '1506744038136-46273834b3fb',
        items: [
            ['wild_1', 'Yosemite Valley Dawn', 'Valley', '1506744038136-46273834b3fb'],
            ['wild_2', 'Glacial Mountain Lake', 'Alpine', '1464822759023-fed622ff2c3b'],
            ['wild_3', 'Emerald Fjord Peaks', 'Fjord', '1469474968028-56623f02e42e'],
            ['wild_4', 'Alpine Ridge Reflection', 'Peaks', '1434725039720-aaad6dd32dfe'],
            ['wild_5', 'Highland River Gorge', 'Scenery', '1470071459604-3b5ec3a7fe05'],
            ['wild_6', 'Misty Pine Horizon', 'Wilderness', '1426604966848-d7adac402bff'],
            ['wild_7', 'Snow-Capped Summit', 'Glacial', '1454496522488-7a8e488e8606'],
            ['wild_8', 'Golden Alpine Meadow', 'Tundra', '1472214103451-9374bd1c798e'],
            ['wild_9', 'Winding Canyon River', 'Watershed', '1501785888041-af3ef285b470'],
            ['wild_10', 'Sunburst Mountain Pass', 'Elevation', '1483728642387-6c3bdd6c93e5'],
            ['wild_11', 'Mirror Lake Twilight', 'Dusk', '1439853949127-fa647821eba0'],
            ['wild_12', 'Granite Cliffs & Pines', 'Sierra', '1493246507139-91e8fad9978e']
        ]
    },
    {
        id: 'topic_astronomy',
        title: 'Astronomy & Space',
        tag: 'Astronomy',
        description: 'Milky Way core, nebulae, solar corona, and polar aurora phenomena.',
        bannerPhotoId: '1419242902214-272b3f66ee7a',
        items: [
            ['ast_1', 'Milky Way Starfield', 'Galaxy', '1419242902214-272b3f66ee7a'],
            ['ast_2', 'Polar Aurora Borealis', 'Aurora', '1531366936337-7c912a4589a7'],
            ['ast_3', 'Deep Space Nebula', 'Nebula', '1462331940025-496dfbfc7564'],
            ['ast_4', 'Earth From Orbit', 'Orbital', '1451187580459-43490279c0fa'],
            ['ast_5', 'Lunar Crater Horizon', 'Lunar', '1522030299830-16b8d3d049fe'],
            ['ast_6', 'Solar Eclipse Corona', 'Solar', '1506443432602-ac2fcd6f54e0'],
            ['ast_7', 'Orion Star Cluster', 'Constellation', '1444703686981-a3abbc4d4fe3'],
            ['ast_8', 'Spiral Galaxy Core', 'Cosmos', '1543722530-d2c3201371e7'],
            ['ast_9', 'Saturn & Ring System', 'Planetary', '1614732414444-096e5f1122d5'],
            ['ast_10', 'Red Planet Surface', 'Mars', '1614728894747-a83421e2b9c9'],
            ['ast_11', 'Arctic Green Aurora', 'Ionosphere', '1483347756197-71ef80e95f73'],
            ['ast_12', 'Desert Night Milky Way', 'Observatory', '1506318137071-a8e063b4bec0']
        ]
    },
    {
        id: 'topic_geology',
        title: 'Earth & Geology',
        tag: 'Geology',
        description: 'Sedimentary canyons, volcanic formations, minerals, and atmospheric clouds.',
        bannerPhotoId: '1474044159687-1ee9f3a51722',
        items: [
            ['geo_1', 'Grand Canyon Strata', 'Stratigraphy', '1474044159687-1ee9f3a51722'],
            ['geo_2', 'Slot Canyon Sandstone', 'Erosion', '1469854523086-cc02fe5d8800'],
            ['geo_3', 'Crystal Mineral Lattice', 'Mineralogy', '1518709268805-4e9042af9f23'],
            ['geo_4', 'Volcanic Basalt Coast', 'Igneous', '1476610182048-b716b8518aae'],
            ['geo_5', 'Cumulus Fair Weather Sky', 'Atmosphere', '1513002749550-c59d786b8e6c'],
            ['geo_6', 'Desert Mesa Buttes', 'Sedimentary', '1509316785289-025f5b846b35'],
            ['geo_7', 'Active Lava Fissure', 'Volcanism', '1462332420958-a05d1e002413'],
            ['geo_8', 'Geothermal Hot Spring', 'Hydrothermal', '1527489377706-5bf97e608852'],
            ['geo_9', 'Glacial Ice Cave', 'Cryosphere', '1478827536114-da961b7f86d2'],
            ['geo_10', 'Red Rock Arch', 'Weathering', '1444080748397-f442aa95c3e5'],
            ['geo_11', 'Salt Flat Hexagons', 'Evaporite', '1518182170546-07661fd94144'],
            ['geo_12', 'Amethyst Geode Quartz', 'Crystals', '1567225557594-88d73e55f2cb']
        ]
    },
    {
        id: 'topic_biology',
        title: 'Biology & Botany',
        tag: 'Biology',
        description: 'Plant structures, chloroplasts, pollinators, wildflowers, and botanical life.',
        bannerPhotoId: '1490750967868-88aa4486c946',
        items: [
            ['bio_1', 'Emerald Fern Fronds', 'Botany', '1518531933037-91b2f5f229cc'],
            ['bio_2', 'Sunlit Wildflower Bloom', 'Angiosperm', '1490750967868-88aa4486c946'],
            ['bio_3', 'Chlorophyll Leaf Venation', 'Cell Bio', '1501004318641-b39e6451bec6'],
            ['bio_4', 'Dewdrops on Foliage', 'Plant Phys', '1470058869958-2a77ade41c02'],
            ['bio_5', 'Pollinator & Blossom', 'Symbiosis', '1558642452-9d2a7deb7f62'],
            ['bio_6', 'Alpine Wildflower Meadow', 'Flora', '1465146344425-f00d5f5c8f07'],
            ['bio_7', 'Honeybee on Lavender', 'Pollination', '1471943311424-646960669fbc'],
            ['bio_8', 'Fibonacci Succulent', 'Phyllotaxy', '1459411552884-841db9b3cc2a'],
            ['bio_9', 'Woodland Fungi & Spores', 'Mycology', '1504198266287-1659872e6590'],
            ['bio_10', 'Sunlit Maple Canopy', 'Photosynthesis', '1477414348463-c0eb7f1359b6'],
            ['bio_11', 'Lotus Pond Blossoms', 'Hydrophyte', '1474557157379-8aa74a6ef541'],
            ['bio_12', 'Monstera Leaf Fenestration', 'Morphology', '1545241047-6083a3684587']
        ]
    }
];

const WALLPAPER_TOPIC_COLLECTIONS = RAW_WALLPAPER_TOPICS.map(topic => ({
    id: topic.id,
    title: topic.title,
    tag: topic.tag,
    description: topic.description,
    bannerUrl: unsplashUrl(topic.bannerPhotoId),
    bannerThumbUrl: unsplashUrl(topic.bannerPhotoId, 65, 800),
    wallpapers: topic.items.map(([id, title, tag, photoId, q]) => ({
        id,
        title,
        tag,
        url: unsplashUrl(photoId, q || 80),
        thumbUrl: unsplashUrl(photoId, 60, 480)
    }))
}));

const ONLINE_WALLPAPER_POOL = [
    ['wp_botanical_leaves', 'Botanical Fern Canopy', 'Biology', '1518531933037-91b2f5f229cc'],
    ['wp_botany_wildflowers', 'Wildflower Meadow', 'Botany', '1490750967868-88aa4486c946'],
    ['wp_canyon_strata', 'Sedimentary Canyon', 'Stratigraphy', '1474044159687-1ee9f3a51722'],
    ['wp_starry_night', 'Deep Night Sky', 'Astronomy', '1419242902214-272b3f66ee7a'],
    ['wp_alpine_ridge', 'Sunlit Mountain Lake', 'Earth Sci', '1506744038136-46273834b3fb'],
    ['wp_aurora_sky', 'Polar Aurora Glow', 'Magnetosphere', '1531366936337-7c912a4589a7'],
    ['wp_pacific_waves', 'Coral Reef Lagoon', 'Marine', '1546026423-cc4642628d2b'],
    ['wp_chemistry_crystal', 'Crystal Mineral Lattice', 'Chemistry', '1518709268805-4e9042af9f23'],
    ['wp_monarch_pollination', 'Monarch Butterfly', 'Symbiosis', '1558642452-9d2a7deb7f62'],
    ['wp_redwood_mist', 'Morning Forest Mist', 'Ecology', '1448375240586-882707db888b'],
    ['wp_microbiology_cells', 'Botanical Leaf Veins', 'Microbiology', '1501004318641-b39e6451bec6'],
    ['wp_meteorology_clouds', 'Cumulus Sky Dynamics', 'Meteorology', '1513002749550-c59d786b8e6c']
].map(([id, title, tag, photoId]) => ({
    id,
    title,
    tag,
    url: unsplashUrl(photoId),
    thumbUrl: unsplashUrl(photoId, 60, 480)
}));

function getDateKey(dateObj = new Date()) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function getDailyWallpapersForDate(dateKey = getDateKey(), count = 9, offset = 0) {
    let hash = 2166136261;
    const seedStr = `${dateKey}#${offset}`;
    for (let i = 0; i < seedStr.length; i++) {
        hash ^= seedStr.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    const pool = [...ONLINE_WALLPAPER_POOL];
    let seed = Math.abs(hash) || 1;
    for (let i = pool.length - 1; i > 0; i--) {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        const j = seed % (i + 1);
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, Math.min(count, pool.length));
}

function renderWallpaperCardsHtml(wallpapersList, activeScreen = null) {
    const scr = activeScreen || getActiveScreen();
    const activeUrl = scr && scr.bgType !== 'video' ? (scr.customBgUrl || '').trim() : '';
    return (wallpapersList || []).map(wp => {
        const isActive = Boolean(activeUrl && activeUrl === wp.url);
        return `
            <div class="daily-wallpaper-card ${isActive ? 'is-active' : ''}">
                <div class="daily-wallpaper-thumb-wrap cursor-pointer" data-daily-wp-url="${escapeHtml(wp.url)}">
                    <img src="${escapeHtml(wp.thumbUrl || wp.url)}"
                         data-primary-url="${escapeHtml(wp.url)}"
                         alt="${escapeHtml(wp.title)}"
                         loading="lazy" decoding="async" />
                    <div class="daily-wallpaper-retry-overlay">
                        <i data-lucide="image-off" class="w-4 h-4"></i>
                        <span class="text-[10px] font-extrabold">Didn't load</span>
                        <button type="button" data-retry-wp="${escapeHtml(wp.url)}" class="px-2 py-0.5 rounded-md bg-white text-slate-900 text-[10px] font-extrabold shadow-2xs">Retry</button>
                    </div>
                </div>
                <button type="button" data-daily-wp-url="${escapeHtml(wp.url)}" class="daily-wallpaper-footer w-full text-left focus:outline-none">
                    <span class="text-[10px] font-extrabold text-slate-800 truncate">${escapeHtml(wp.title)}</span>
                    <span class="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-slate-100 text-slate-600 shrink-0">${escapeHtml(wp.tag || 'Science')}</span>
                </button>
            </div>
        `;
    }).join('');
}


const ICON_PATHS = {"align-center":"<path d=\"M21 5H3\" /> <path d=\"M17 12H7\" /> <path d=\"M19 19H5\" />","align-left":"<path d=\"M21 5H3\" /> <path d=\"M15 12H3\" /> <path d=\"M17 19H3\" />","align-right":"<path d=\"M21 5H3\" /> <path d=\"M21 12H9\" /> <path d=\"M21 19H7\" />","alert-triangle":"<path d=\"m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3\" /><path d=\"M12 9v4\" /><path d=\"M12 17h.01\" />","arrow-down":"<path d=\"M12 5v14\" /> <path d=\"m19 12-7 7-7-7\" />","arrow-left":"<path d=\"m12 19-7-7 7-7\" /> <path d=\"M19 12H5\" />","arrow-up":"<path d=\"m5 12 7-7 7 7\" /> <path d=\"M12 19V5\" />","atom":"<circle cx=\"12\" cy=\"12\" r=\"1\" /> <path d=\"M20.2 20.2c2.04-2.03.02-7.36-4.5-11.9-4.54-4.52-9.87-6.54-11.9-4.5-2.04 2.03-.02 7.36 4.5 11.9 4.54 4.52 9.87 6.54 11.9 4.5Z\" /> <path d=\"M15.7 15.7c4.52-4.54 6.54-9.87 4.5-11.9-2.03-2.04-7.36-.02-11.9 4.5-4.52 4.54-6.54 9.87-4.5 11.9 2.03 2.04 7.36.02 11.9-4.5Z\" />","bar-chart-2":"<path d=\"M5 21v-6\" /> <path d=\"M12 21V3\" /> <path d=\"M19 21V9\" />","bell":"<path d=\"M10.268 21a2 2 0 0 0 3.464 0\" /> <path d=\"M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326\" />","bell-off":"<path d=\"M10.268 21a2 2 0 0 0 3.464 0\" /> <path d=\"M17 17H4a1 1 0 0 1-.74-1.673C4.59 13.956 6 12.499 6 8a6 6 0 0 1 .258-1.742\" /> <path d=\"m2 2 20 20\" /> <path d=\"M8.668 3.01A6 6 0 0 1 18 8c0 2.687.77 4.653 1.707 6.05\" />","bell-ring":"<path d=\"M10.268 21a2 2 0 0 0 3.464 0\" /> <path d=\"M22 8c0-2.3-.8-4.3-2-6\" /> <path d=\"M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326\" /> <path d=\"M4 2C2.8 3.7 2 5.7 2 8\" />","bookmark-check":"<path d=\"M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z\" /> <path d=\"m9 10 2 2 4-4\" />","building-2":"<path d=\"M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z\" /> <path d=\"M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2\" /> <path d=\"M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2\" /> <path d=\"M10 6h4\" /> <path d=\"M10 10h4\" /> <path d=\"M10 14h4\" /> <path d=\"M10 18h4\" />","calendar":"<path d=\"M8 2v3\" /> <path d=\"M16 2v3\" /> <rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"2\" /> <path d=\"M3 9h18\" />","check":"<path d=\"M20 6 9 17l-5-5\" />","chevron-down":"<path d=\"m6 9 6 6 6-6\" />","chevron-left":"<path d=\"m15 18-6-6 6-6\" />","chevron-right":"<path d=\"m9 18 6-6-6-6\" />","chevron-up":"<path d=\"m18 15-6-6-6 6\" />","chevrons-up-down":"<path d=\"m7 15 5 5 5-5\" /> <path d=\"m7 9 5-5 5 5\" />","clock":"<circle cx=\"12\" cy=\"12\" r=\"10\" /> <path d=\"M12 6v6l4 2\" />","cloud":"<path d=\"M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9\" />","copy-plus":"<line x1=\"15\" x2=\"15\" y1=\"12\" y2=\"18\" /> <line x1=\"12\" x2=\"18\" y1=\"15\" y2=\"15\" /> <rect width=\"14\" height=\"14\" x=\"8\" y=\"8\" rx=\"2\" ry=\"2\" /> <path d=\"M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2\" />","delete":"<path d=\"M10 5a2 2 0 0 0-1.344.519l-6.328 5.74a1 1 0 0 0 0 1.481l6.328 5.741A2 2 0 0 0 10 19h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2z\" /><path d=\"m12 9 6 6\" /><path d=\"m18 9-6 6\" />","eraser":"<path d=\"M21 21H8a2 2 0 0 1-1.42-.587l-3.994-3.999a2 2 0 0 1 0-2.828l10-10a2 2 0 0 1 2.829 0l5.999 6a2 2 0 0 1 0 2.828L12.834 21\" /> <path d=\"m5.082 11.09 8.828 8.828\" />","eye":"<path d=\"M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0\" /> <circle cx=\"12\" cy=\"12\" r=\"3\" />","eye-off":"<path d=\"M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.8 10.8 0 0 1-1.444 2.49\" /> <path d=\"M14.084 14.158a3 3 0 0 1-4.242-4.242\" /> <path d=\"M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143\" /> <path d=\"m2 2 20 20\" />","file-code":"<path d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\" /> <path d=\"M14 2v5a1 1 0 0 0 1 1h5\" /> <path d=\"M10 12.5 8 15l2 2.5\" /> <path d=\"m14 12.5 2 2.5-2 2.5\" />","file-text":"<path d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\" /> <path d=\"M14 2v5a1 1 0 0 0 1 1h5\" /> <path d=\"M10 9H8\" /> <path d=\"M16 13H8\" /> <path d=\"M16 17H8\" />","film":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\" /> <path d=\"M7 3v18\" /> <path d=\"M3 7.5h4\" /> <path d=\"M3 12h18\" /> <path d=\"M3 16.5h4\" /> <path d=\"M17 3v18\" /> <path d=\"M17 7.5h4\" /> <path d=\"M17 16.5h4\" />","flask-conical":"<path d=\"M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2\" /> <path d=\"M6.453 15h11.094\" /> <path d=\"M8.5 2h7\" />","grip-vertical":"<circle cx=\"9\" cy=\"12\" r=\"1\" /> <circle cx=\"9\" cy=\"5\" r=\"1\" /> <circle cx=\"9\" cy=\"19\" r=\"1\" /> <circle cx=\"15\" cy=\"12\" r=\"1\" /> <circle cx=\"15\" cy=\"5\" r=\"1\" /> <circle cx=\"15\" cy=\"19\" r=\"1\" />","history":"<path d=\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\" /> <path d=\"M3 3v5h5\" /> <path d=\"M12 7v5l4 2\" />","image":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\" ry=\"2\" /> <circle cx=\"9\" cy=\"9\" r=\"2\" /> <path d=\"m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21\" />","image-off":"<line x1=\"2\" x2=\"22\" y1=\"2\" y2=\"22\" /> <path d=\"M10.41 10.41a2 2 0 1 1-2.83-2.83\" /> <line x1=\"13.5\" x2=\"6\" y1=\"13.5\" y2=\"21\" /> <line x1=\"18\" x2=\"21\" y1=\"12\" y2=\"15\" /> <path d=\"M3.59 3.59A2 2 0 0 0 3 5v14a2 2 0 0 0 2 2h14c.55 0 1.052-.22 1.41-.59\" /> <path d=\"M21 15V5a2 2 0 0 0-2-2H9\" />","image-plus":"<path d=\"M16 5h6\" /> <path d=\"M19 2v6\" /> <path d=\"M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5\" /> <path d=\"m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21\" /> <circle cx=\"9\" cy=\"9\" r=\"2\" />","layout-grid":"<rect width=\"7\" height=\"7\" x=\"3\" y=\"3\" rx=\"1\" /> <rect width=\"7\" height=\"7\" x=\"14\" y=\"3\" rx=\"1\" /> <rect width=\"7\" height=\"7\" x=\"14\" y=\"14\" rx=\"1\" /> <rect width=\"7\" height=\"7\" x=\"3\" y=\"14\" rx=\"1\" />","list":"<path d=\"M3 5h.01\" /> <path d=\"M3 12h.01\" /> <path d=\"M3 19h.01\" /> <path d=\"M8 5h13\" /> <path d=\"M8 12h13\" /> <path d=\"M8 19h13\" />","lock":"<rect width=\"18\" height=\"11\" x=\"3\" y=\"11\" rx=\"2\" ry=\"2\" /> <path d=\"M7 11V7a5 5 0 0 1 10 0v4\" />","magnet":"<path d=\"m12 15 4 4\" /> <path d=\"M2.352 10.648a1.205 1.205 0 0 0 0 1.704l2.296 2.296a1.205 1.205 0 0 0 1.704 0l6.029-6.029a1 1 0 1 1 3 3l-6.029 6.029a1.205 1.205 0 0 0 0 1.704l2.296 2.296a1.205 1.205 0 0 0 1.704 0l6.365-6.367A1 1 0 0 0 8.716 4.282z\" /> <path d=\"m5 8 4 4\" />","maximize-2":"<path d=\"M15 3h6v6\" /> <path d=\"m21 3-7 7\" /> <path d=\"m3 21 7-7\" /> <path d=\"M9 21H3v-6\" />","messages-square":"<path d=\"M16 10a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 14.286V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z\" /> <path d=\"M20 9a2 2 0 0 1 2 2v10.286a.71.71 0 0 1-1.212.502l-2.202-2.202A2 2 0 0 0 17.172 19H10a2 2 0 0 1-2-2v-1\" />","mic":"<path d=\"M12 19v3\" /> <path d=\"M19 10v2a7 7 0 0 1-14 0v-2\" /> <rect x=\"9\" y=\"2\" width=\"6\" height=\"13\" rx=\"3\" />","minimize-2":"<path d=\"m14 10 7-7\" /> <path d=\"M20 10h-6V4\" /> <path d=\"m3 21 7-7\" /> <path d=\"M4 14h6v6\" />","minus":"<path d=\"M5 12h14\" />","more-horizontal":"<circle cx=\"12\" cy=\"12\" r=\"1\" /> <circle cx=\"19\" cy=\"12\" r=\"1\" /> <circle cx=\"5\" cy=\"12\" r=\"1\" />","more-vertical":"<circle cx=\"12\" cy=\"12\" r=\"1\" /> <circle cx=\"12\" cy=\"5\" r=\"1\" /> <circle cx=\"12\" cy=\"19\" r=\"1\" />","palette":"<path d=\"M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z\" /> <circle cx=\"13.5\" cy=\"6.5\" r=\".5\" fill=\"currentColor\" /> <circle cx=\"17.5\" cy=\"10.5\" r=\".5\" fill=\"currentColor\" /> <circle cx=\"6.5\" cy=\"12.5\" r=\".5\" fill=\"currentColor\" /> <circle cx=\"8.5\" cy=\"7.5\" r=\".5\" fill=\"currentColor\" />","panels-top-left":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\" /> <path d=\"M3 9h18\" /> <path d=\"M9 21V9\" />","pause":"<rect x=\"14\" y=\"3\" width=\"5\" height=\"18\" rx=\"1\" /> <rect x=\"5\" y=\"3\" width=\"5\" height=\"18\" rx=\"1\" />","pen-tool":"<path d=\"m18 13-.654-4.736a4 4 0 0 0-2.756-3.266l-9.163-2.9a2 2 0 0 0-2.017.493l-.82.819a2 2 0 0 0-.492 2.017l2.9 9.163a4 4 0 0 0 3.266 2.756L13 18\" /> <path d=\"M18.648 12.352a1.205 1.205 0 0 1 1.704 0l1.296 1.296a1.205 1.205 0 0 1 0 1.704l-6.296 6.296a1.205 1.205 0 0 1-1.704 0l-1.296-1.296a1.205 1.205 0 0 1 0-1.704z\" /> <path d=\"m3 3 6.586 6.586\" /> <circle cx=\"11\" cy=\"11\" r=\"2\" />","pencil":"<path d=\"M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z\" /> <path d=\"m15 5 4 4\" />","pin":"<path d=\"M12 17v5\" /> <path d=\"M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z\" />","play":"<path d=\"M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z\" />","play-square":"<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"2\" /> <path d=\"M9 9.003a1 1 0 0 1 1.517-.859l4.997 2.997a1 1 0 0 1 0 1.718l-4.997 2.997A1 1 0 0 1 9 14.996z\" />","plus":"<path d=\"M5 12h14\" /> <path d=\"M12 5v14\" />","plus-circle":"<circle cx=\"12\" cy=\"12\" r=\"10\" /> <path d=\"M8 12h8\" /> <path d=\"M12 8v8\" />","qr-code":"<rect width=\"5\" height=\"5\" x=\"3\" y=\"3\" rx=\"1\" /> <rect width=\"5\" height=\"5\" x=\"16\" y=\"3\" rx=\"1\" /> <rect width=\"5\" height=\"5\" x=\"3\" y=\"16\" rx=\"1\" /> <path d=\"M21 16h-3a2 2 0 0 0-2 2v3\" /> <path d=\"M21 21v.01\" /> <path d=\"M12 7v3a2 2 0 0 1-2 2H7\" /> <path d=\"M3 12h.01\" /> <path d=\"M12 3h.01\" /> <path d=\"M12 16v.01\" /> <path d=\"M16 12h1\" /> <path d=\"M21 12v.01\" /> <path d=\"M12 21v-1\" />","refresh-cw":"<path d=\"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8\" /> <path d=\"M21 3v5h-5\" /> <path d=\"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16\" /> <path d=\"M8 16H3v5\" />","rotate-ccw":"<path d=\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\" /> <path d=\"M3 3v5h5\" />","save":"<path d=\"M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z\" /> <path d=\"M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7\" /> <path d=\"M7 3v4a1 1 0 0 0 1 1h7\" />","search":"<circle cx=\"11\" cy=\"11\" r=\"8\" /><path d=\"m21 21-4.3-4.3\" />","shuffle":"<path d=\"m18 14 4 4-4 4\" /> <path d=\"m18 2 4 4-4 4\" /> <path d=\"M2 18h1.973a4 4 0 0 0 3.3-1.7l5.454-8.6a4 4 0 0 1 3.3-1.7H22\" /> <path d=\"M2 6h1.972a4 4 0 0 1 3.6 2.2\" /> <path d=\"M22 18h-6.041a4 4 0 0 1-3.3-1.8l-.359-.45\" />","sliders-horizontal":"<path d=\"M10 5H3\" /> <path d=\"M12 19H3\" /> <path d=\"M14 3v4\" /> <path d=\"M16 17v4\" /> <path d=\"M21 12h-9\" /> <path d=\"M21 19h-5\" /> <path d=\"M21 5h-7\" /> <path d=\"M8 10v4\" /> <path d=\"M8 12H3\" />","sparkles":"<path d=\"M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z\" /> <path d=\"M20 2v4\" /> <path d=\"M22 4h-4\" /> <circle cx=\"4\" cy=\"20\" r=\"2\" />","square":"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\" />","sun-dim":"<circle cx=\"12\" cy=\"12\" r=\"4\" /> <path d=\"M12 4h.01\" /> <path d=\"M20 12h.01\" /> <path d=\"M12 20h.01\" /> <path d=\"M4 12h.01\" /> <path d=\"M17.657 6.343h.01\" /> <path d=\"M17.657 17.657h.01\" /> <path d=\"M6.343 17.657h.01\" /> <path d=\"M6.343 6.343h.01\" />","tag":"<path d=\"M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z\" /> <circle cx=\"7.5\" cy=\"7.5\" r=\".5\" fill=\"currentColor\" />","timer":"<line x1=\"10\" x2=\"14\" y1=\"2\" y2=\"2\" /> <line x1=\"12\" x2=\"15\" y1=\"14\" y2=\"11\" /> <circle cx=\"12\" cy=\"14\" r=\"8\" />","traffic-cone":"<path d=\"M16.05 10.966a5 2.5 0 0 1-8.1 0\" /> <path d=\"m16.923 14.049 4.48 2.04a1 1 0 0 1 .001 1.831l-8.574 3.9a2 2 0 0 1-1.66 0l-8.574-3.91a1 1 0 0 1 0-1.83l4.484-2.04\" /> <path d=\"M16.949 14.14a5 2.5 0 1 1-9.9 0L10.063 3.5a2 2 0 0 1 3.874 0z\" /> <path d=\"M9.194 6.57a5 2.5 0 0 0 5.61 0\" />","trash-2":"<path d=\"M10 11v6\" /> <path d=\"M14 11v6\" /> <path d=\"M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6\" /> <path d=\"M3 6h18\" /> <path d=\"M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2\" />","type":"<path d=\"M12 4v16\" /> <path d=\"M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2\" /> <path d=\"M9 20h6\" />","upload":"<path d=\"M12 3v12\" /> <path d=\"m17 8-5-5-5 5\" /> <path d=\"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\" />","user":"<path d=\"M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2\" /> <circle cx=\"12\" cy=\"7\" r=\"4\" />","user-check":"<path d=\"m16 11 2 2 4-4\" /> <path d=\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\" /> <circle cx=\"9\" cy=\"7\" r=\"4\" />","user-plus":"<path d=\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\" /> <circle cx=\"9\" cy=\"7\" r=\"4\" /> <line x1=\"19\" x2=\"19\" y1=\"8\" y2=\"14\" /> <line x1=\"22\" x2=\"16\" y1=\"11\" y2=\"11\" />","users":"<path d=\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\" /> <path d=\"M16 3.128a4 4 0 0 1 0 7.744\" /> <path d=\"M22 21v-2a4 4 0 0 0-3-3.87\" /> <circle cx=\"9\" cy=\"7\" r=\"4\" />","volume-1":"<path d=\"M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z\" /> <path d=\"M16 9a5 5 0 0 1 0 6\" />","volume-2":"<path d=\"M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z\" /> <path d=\"M16 9a5 5 0 0 1 0 6\" /> <path d=\"M19.364 18.364a9 9 0 0 0 0-12.728\" />","volume-x":"<path d=\"M11 4.702a.7.7 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.7.7 0 0 0 11 19.298z\" /> <path d=\"m16.5 14.5 5-5\" /> <path d=\"m16.5 9.5 5 5\" />","x":"<path d=\"M18 6 6 18\" /> <path d=\"m6 6 12 12\" />"};


function playSoftChime(freq = 660, duration = 0.35) {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.25, ctx.currentTime + duration * 0.6);
        gain.gain.setValueAtTime(0.14, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + duration);
        setTimeout(() => { try { ctx.close(); } catch (_) {} }, (duration + 0.1) * 1000);
    } catch (_) {}
}

const VOLUME_ALERT_SOUNDS = [
    { id: 'school-bell', label: 'Loud School Bell' },
    { id: 'desk-bell', label: 'Service Desk Bell' },
    { id: 'triple-chime', label: 'Triple Chime' },
    { id: 'gong', label: 'Deep Gong' },
    { id: 'soft-chime', label: 'Gentle Chime' },
    { id: 'none', label: 'Visual Only (Silent)' }
];

function playVolumeAlertSound(soundType = 'school-bell', volumePct = 85) {
    if (!soundType || soundType === 'none' || soundType === 'off') return;
    const vol = Math.max(0.05, Math.min(1, (Number(volumePct) || 85) / 100));

    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
        }
        const now = ctx.currentTime;

        if (soundType === 'school-bell') {
            const totalDur = 1.25;
            const hitTimes = [0, 0.075, 0.15, 0.225, 0.30, 0.375, 0.45, 0.525, 0.60, 0.675];
            const partials = [987.77, 1479.98, 2217.46, 2959.96];
            hitTimes.forEach((offset, hIdx) => {
                partials.forEach((freq, pIdx) => {
                    const osc = ctx.createOscillator();
                    const gain = ctx.createGain();
                    osc.type = pIdx === 0 ? 'triangle' : 'sine';
                    osc.frequency.setValueAtTime(freq, now + offset);
                    const amp = (vol * (hIdx === hitTimes.length - 1 ? 0.34 : 0.24)) / (pIdx + 1);
                    const ringDur = hIdx === hitTimes.length - 1 ? 0.55 : 0.09;
                    gain.gain.setValueAtTime(0.0001, now + offset);
                    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, amp), now + offset + 0.008);
                    gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + ringDur);
                    osc.connect(gain);
                    gain.connect(ctx.destination);
                    osc.start(now + offset);
                    osc.stop(now + offset + ringDur + 0.02);
                });
            });
            setTimeout(() => { try { ctx.close(); } catch (_) {} }, (totalDur + 0.2) * 1000);
        } else if (soundType === 'desk-bell') {
            const dur = 1.3;
            const harmonics = [
                { freq: 1318.51, weight: 0.42 },
                { freq: 2637.02, weight: 0.28 },
                { freq: 3951.07, weight: 0.16 },
                { freq: 5274.04, weight: 0.09 }
            ];
            harmonics.forEach(h => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(h.freq, now);
                gain.gain.setValueAtTime(0.0001, now);
                gain.gain.exponentialRampToValueAtTime(Math.max(0.001, vol * h.weight), now + 0.01);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(now);
                osc.stop(now + dur + 0.02);
            });
            setTimeout(() => { try { ctx.close(); } catch (_) {} }, (dur + 0.15) * 1000);
        } else if (soundType === 'triple-chime') {
            const notes = [659.25, 830.61, 987.77];
            notes.forEach((freq, idx) => {
                const startAt = now + idx * 0.14;
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(freq, startAt);
                gain.gain.setValueAtTime(0.0001, startAt);
                gain.gain.exponentialRampToValueAtTime(Math.max(0.001, vol * 0.34), startAt + 0.015);
                gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.48);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(startAt);
                osc.stop(startAt + 0.5);
            });
            setTimeout(() => { try { ctx.close(); } catch (_) {} }, 1050);
        } else if (soundType === 'gong') {
            const dur = 1.5;
            [196.0, 293.66, 440.0].forEach((freq, idx) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = idx === 0 ? 'sine' : 'triangle';
                osc.frequency.setValueAtTime(freq, now);
                gain.gain.setValueAtTime(0.0001, now);
                gain.gain.exponentialRampToValueAtTime(Math.max(0.001, (vol * 0.4) / (idx + 1)), now + 0.025);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(now);
                osc.stop(now + dur + 0.02);
            });
            setTimeout(() => { try { ctx.close(); } catch (_) {} }, (dur + 0.15) * 1000);
        } else {
            const dur = 0.45;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(587.33, now);
            osc.frequency.exponentialRampToValueAtTime(783.99, now + dur * 0.6);
            gain.gain.setValueAtTime(0.0001, now);
            gain.gain.exponentialRampToValueAtTime(Math.max(0.001, vol * 0.32), now + 0.015);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + dur + 0.02);
            setTimeout(() => { try { ctx.close(); } catch (_) {} }, (dur + 0.15) * 1000);
        }
    } catch (_) {}
}

/* ==========================================================================
   BELL SCHEDULE TEMPLATES & SCIENCE QUICK-REFERENCE CATALOGS
   ========================================================================== */
const DEFAULT_BELL_SCHEDULES = [
    {
        id: 'regular',
        name: 'Regular Day',
        periods: [
            { label: 'Period 1', start: '08:00', end: '08:50' },
            { label: 'Period 2', start: '08:55', end: '09:45' },
            { label: 'Period 3', start: '09:50', end: '10:40' },
            { label: 'Period 4', start: '10:45', end: '11:35' },
            { label: 'Lunch', start: '11:35', end: '12:10' },
            { label: 'Period 5', start: '12:15', end: '13:05' },
            { label: 'Period 6', start: '13:10', end: '14:00' },
            { label: 'Period 7', start: '14:05', end: '14:55' }
        ]
    },
    {
        id: 'advisory',
        name: 'Advisory Day',
        periods: [
            { label: 'Period 1', start: '08:00', end: '08:42' },
            { label: 'Period 2', start: '08:47', end: '09:29' },
            { label: 'Advisory', start: '09:34', end: '10:09' },
            { label: 'Period 3', start: '10:14', end: '10:56' },
            { label: 'Period 4', start: '11:01', end: '11:43' },
            { label: 'Lunch', start: '11:43', end: '12:18' },
            { label: 'Period 5', start: '12:23', end: '13:05' },
            { label: 'Period 6', start: '13:10', end: '13:52' },
            { label: 'Period 7', start: '13:57', end: '14:40' }
        ]
    },
    {
        id: 'early',
        name: 'Early Dismissal',
        periods: [
            { label: 'Period 1', start: '08:00', end: '08:35' },
            { label: 'Period 2', start: '08:40', end: '09:15' },
            { label: 'Period 3', start: '09:20', end: '09:55' },
            { label: 'Period 4', start: '10:00', end: '10:35' },
            { label: 'Period 5', start: '10:40', end: '11:15' },
            { label: 'Period 6', start: '11:20', end: '11:55' },
            { label: 'Period 7', start: '12:00', end: '12:35' }
        ]
    }
];

const PERIODIC_CATEGORY_LABELS = {
    alkali: 'Alkali Metal',
    alkaline: 'Alkaline Earth',
    transition: 'Transition Metal',
    post: 'Post-Transition',
    metalloid: 'Metalloid',
    nonmetal: 'Reactive Nonmetal',
    halogen: 'Halogen',
    noble: 'Noble Gas',
    lanthanide: 'Lanthanide',
    actinide: 'Actinide'
};

// [atomicNumber, symbol, name, atomicMass, category, gridCol, gridRow]
const PERIODIC_TABLE_ELEMENTS = [
    [1,'H','Hydrogen','1.008','nonmetal',1,1],[2,'He','Helium','4.0026','noble',18,1],
    [3,'Li','Lithium','6.94','alkali',1,2],[4,'Be','Beryllium','9.0122','alkaline',2,2],[5,'B','Boron','10.81','metalloid',13,2],[6,'C','Carbon','12.011','nonmetal',14,2],[7,'N','Nitrogen','14.007','nonmetal',15,2],[8,'O','Oxygen','15.999','nonmetal',16,2],[9,'F','Fluorine','18.998','halogen',17,2],[10,'Ne','Neon','20.180','noble',18,2],
    [11,'Na','Sodium','22.990','alkali',1,3],[12,'Mg','Magnesium','24.305','alkaline',2,3],[13,'Al','Aluminum','26.982','post',13,3],[14,'Si','Silicon','28.085','metalloid',14,3],[15,'P','Phosphorus','30.974','nonmetal',15,3],[16,'S','Sulfur','32.06','nonmetal',16,3],[17,'Cl','Chlorine','35.45','halogen',17,3],[18,'Ar','Argon','39.948','noble',18,3],
    [19,'K','Potassium','39.098','alkali',1,4],[20,'Ca','Calcium','40.078','alkaline',2,4],[21,'Sc','Scandium','44.956','transition',3,4],[22,'Ti','Titanium','47.867','transition',4,4],[23,'V','Vanadium','50.942','transition',5,4],[24,'Cr','Chromium','51.996','transition',6,4],[25,'Mn','Manganese','54.938','transition',7,4],[26,'Fe','Iron','55.845','transition',8,4],[27,'Co','Cobalt','58.933','transition',9,4],[28,'Ni','Nickel','58.693','transition',10,4],[29,'Cu','Copper','63.546','transition',11,4],[30,'Zn','Zinc','65.38','transition',12,4],[31,'Ga','Gallium','69.723','post',13,4],[32,'Ge','Germanium','72.630','metalloid',14,4],[33,'As','Arsenic','74.922','metalloid',15,4],[34,'Se','Selenium','78.971','nonmetal',16,4],[35,'Br','Bromine','79.904','halogen',17,4],[36,'Kr','Krypton','83.798','noble',18,4],
    [37,'Rb','Rubidium','85.468','alkali',1,5],[38,'Sr','Strontium','87.62','alkaline',2,5],[39,'Y','Yttrium','88.906','transition',3,5],[40,'Zr','Zirconium','91.224','transition',4,5],[41,'Nb','Niobium','92.906','transition',5,5],[42,'Mo','Molybdenum','95.95','transition',6,5],[43,'Tc','Technetium','(98)','transition',7,5],[44,'Ru','Ruthenium','101.07','transition',8,5],[45,'Rh','Rhodium','102.91','transition',9,5],[46,'Pd','Palladium','106.42','transition',10,5],[47,'Ag','Silver','107.87','transition',11,5],[48,'Cd','Cadmium','112.41','transition',12,5],[49,'In','Indium','114.82','post',13,5],[50,'Sn','Tin','118.71','post',14,5],[51,'Sb','Antimony','121.76','metalloid',15,5],[52,'Te','Tellurium','127.60','metalloid',16,5],[53,'I','Iodine','126.90','halogen',17,5],[54,'Xe','Xenon','131.29','noble',18,5],
    [55,'Cs','Cesium','132.91','alkali',1,6],[56,'Ba','Barium','137.33','alkaline',2,6],
    [57,'La','Lanthanum','138.91','lanthanide',4,8],[58,'Ce','Cerium','140.12','lanthanide',5,8],[59,'Pr','Praseodymium','140.91','lanthanide',6,8],[60,'Nd','Neodymium','144.24','lanthanide',7,8],[61,'Pm','Promethium','(145)','lanthanide',8,8],[62,'Sm','Samarium','150.36','lanthanide',9,8],[63,'Eu','Europium','151.96','lanthanide',10,8],[64,'Gd','Gadolinium','157.25','lanthanide',11,8],[65,'Tb','Terbium','158.93','lanthanide',12,8],[66,'Dy','Dysprosium','162.50','lanthanide',13,8],[67,'Ho','Holmium','164.93','lanthanide',14,8],[68,'Er','Erbium','167.26','lanthanide',15,8],[69,'Tm','Thulium','168.93','lanthanide',16,8],[70,'Yb','Ytterbium','173.05','lanthanide',17,8],[71,'Lu','Lutetium','174.97','lanthanide',18,8],
    [72,'Hf','Hafnium','178.49','transition',4,6],[73,'Ta','Tantalum','180.95','transition',5,6],[74,'W','Tungsten','183.84','transition',6,6],[75,'Re','Rhenium','186.21','transition',7,6],[76,'Os','Osmium','190.23','transition',8,6],[77,'Ir','Iridium','192.22','transition',9,6],[78,'Pt','Platinum','195.08','transition',10,6],[79,'Au','Gold','196.97','transition',11,6],[80,'Hg','Mercury','200.59','transition',12,6],[81,'Tl','Thallium','204.38','post',13,6],[82,'Pb','Lead','207.2','post',14,6],[83,'Bi','Bismuth','208.98','post',15,6],[84,'Po','Polonium','(209)','post',16,6],[85,'At','Astatine','(210)','halogen',17,6],[86,'Rn','Radon','(222)','noble',18,6],
    [87,'Fr','Francium','(223)','alkali',1,7],[88,'Ra','Radium','(226)','alkaline',2,7],
    [89,'Ac','Actinium','(227)','actinide',4,9],[90,'Th','Thorium','232.04','actinide',5,9],[91,'Pa','Protactinium','231.04','actinide',6,9],[92,'U','Uranium','238.03','actinide',7,9],[93,'Np','Neptunium','(237)','actinide',8,9],[94,'Pu','Plutonium','(244)','actinide',9,9],[95,'Am','Americium','(243)','actinide',10,9],[96,'Cm','Curium','(247)','actinide',11,9],[97,'Bk','Berkelium','(247)','actinide',12,9],[98,'Cf','Californium','(251)','actinide',13,9],[99,'Es','Einsteinium','(252)','actinide',14,9],[100,'Fm','Fermium','(257)','actinide',15,9],[101,'Md','Mendelevium','(258)','actinide',16,9],[102,'No','Nobelium','(259)','actinide',17,9],[103,'Lr','Lawrencium','(266)','actinide',18,9],
    [104,'Rf','Rutherfordium','(267)','transition',4,7],[105,'Db','Dubnium','(268)','transition',5,7],[106,'Sg','Seaborgium','(269)','transition',6,7],[107,'Bh','Bohrium','(270)','transition',7,7],[108,'Hs','Hassium','(277)','transition',8,7],[109,'Mt','Meitnerium','(278)','transition',9,7],[110,'Ds','Darmstadtium','(281)','transition',10,7],[111,'Rg','Roentgenium','(282)','transition',11,7],[112,'Cn','Copernicium','(285)','transition',12,7],[113,'Nh','Nihonium','(286)','post',13,7],[114,'Fl','Flerovium','(289)','post',14,7],[115,'Mc','Moscovium','(290)','post',15,7],[116,'Lv','Livermorium','(293)','post',16,7],[117,'Ts','Tennessine','(294)','halogen',17,7],[118,'Og','Oganesson','(294)','noble',18,7]
];

const POLYATOMIC_IONS_CATALOG = [
    { name: 'Ammonium', formulaHtml: 'NH<sub>4</sub><sup>+</sup>', formulaText: 'NH4+', charge: '+1' },
    { name: 'Hydronium', formulaHtml: 'H<sub>3</sub>O<sup>+</sup>', formulaText: 'H3O+', charge: '+1' },
    { name: 'Hydroxide', formulaHtml: 'OH<sup>&minus;</sup>', formulaText: 'OH-', charge: '-1' },
    { name: 'Nitrate', formulaHtml: 'NO<sub>3</sub><sup>&minus;</sup>', formulaText: 'NO3-', charge: '-1' },
    { name: 'Nitrite', formulaHtml: 'NO<sub>2</sub><sup>&minus;</sup>', formulaText: 'NO2-', charge: '-1' },
    { name: 'Acetate', formulaHtml: 'C<sub>2</sub>H<sub>3</sub>O<sub>2</sub><sup>&minus;</sup>', formulaText: 'C2H3O2-', charge: '-1' },
    { name: 'Bicarbonate', formulaHtml: 'HCO<sub>3</sub><sup>&minus;</sup>', formulaText: 'HCO3-', charge: '-1' },
    { name: 'Permanganate', formulaHtml: 'MnO<sub>4</sub><sup>&minus;</sup>', formulaText: 'MnO4-', charge: '-1' },
    { name: 'Chlorate', formulaHtml: 'ClO<sub>3</sub><sup>&minus;</sup>', formulaText: 'ClO3-', charge: '-1' },
    { name: 'Chlorite', formulaHtml: 'ClO<sub>2</sub><sup>&minus;</sup>', formulaText: 'ClO2-', charge: '-1' },
    { name: 'Hypochlorite', formulaHtml: 'ClO<sup>&minus;</sup>', formulaText: 'ClO-', charge: '-1' },
    { name: 'Perchlorate', formulaHtml: 'ClO<sub>4</sub><sup>&minus;</sup>', formulaText: 'ClO4-', charge: '-1' },
    { name: 'Cyanide', formulaHtml: 'CN<sup>&minus;</sup>', formulaText: 'CN-', charge: '-1' },
    { name: 'Thiocyanate', formulaHtml: 'SCN<sup>&minus;</sup>', formulaText: 'SCN-', charge: '-1' },
    { name: 'Sulfate', formulaHtml: 'SO<sub>4</sub><sup>2&minus;</sup>', formulaText: 'SO4 2-', charge: '-2' },
    { name: 'Sulfite', formulaHtml: 'SO<sub>3</sub><sup>2&minus;</sup>', formulaText: 'SO3 2-', charge: '-2' },
    { name: 'Carbonate', formulaHtml: 'CO<sub>3</sub><sup>2&minus;</sup>', formulaText: 'CO3 2-', charge: '-2' },
    { name: 'Chromate', formulaHtml: 'CrO<sub>4</sub><sup>2&minus;</sup>', formulaText: 'CrO4 2-', charge: '-2' },
    { name: 'Dichromate', formulaHtml: 'Cr<sub>2</sub>O<sub>7</sub><sup>2&minus;</sup>', formulaText: 'Cr2O7 2-', charge: '-2' },
    { name: 'Oxalate', formulaHtml: 'C<sub>2</sub>O<sub>4</sub><sup>2&minus;</sup>', formulaText: 'C2O4 2-', charge: '-2' },
    { name: 'Peroxide', formulaHtml: 'O<sub>2</sub><sup>2&minus;</sup>', formulaText: 'O2 2-', charge: '-2' },
    { name: 'Phosphate', formulaHtml: 'PO<sub>4</sub><sup>3&minus;</sup>', formulaText: 'PO4 3-', charge: '-3' },
    { name: 'Phosphite', formulaHtml: 'PO<sub>3</sub><sup>3&minus;</sup>', formulaText: 'PO3 3-', charge: '-3' }
];

const SOLUBILITY_RULES_CATALOG = [
    'Always soluble: Group 1 (Li⁺, Na⁺, K⁺), NH₄⁺, NO₃⁻, C₂H₃O₂⁻, ClO₄⁻',
    'Soluble Halides (Cl⁻, Br⁻, I⁻): except Ag⁺, Pb²⁺, Hg₂²⁺',
    'Soluble Sulfates (SO₄²⁻): except Ba²⁺, Pb²⁺, Sr²⁺, Ca²⁺ (slightly)',
    'Mostly insoluble: CO₃²⁻, PO₄³⁻, OH⁻, S²⁻ (except Group 1 & NH₄⁺)'
];

const METRIC_PREFIXES_CATALOG = [
    { prefix: 'Giga', sym: 'G', factor: '10⁹' },
    { prefix: 'Mega', sym: 'M', factor: '10⁶' },
    { prefix: 'kilo', sym: 'k', factor: '10³' },
    { prefix: 'centi', sym: 'c', factor: '10⁻²' },
    { prefix: 'milli', sym: 'm', factor: '10⁻³' },
    { prefix: 'micro', sym: 'μ', factor: '10⁻⁶' },
    { prefix: 'nano', sym: 'n', factor: '10⁻⁹' }
];

const PHYSICS_CONSTANTS_CATALOG = [
    { symbol: 'g', name: 'Earth Surface Gravity', value: '9.81', unit: 'm/s²' },
    { symbol: 'c', name: 'Speed of Light (vacuum)', value: '3.00 × 10⁸', unit: 'm/s' },
    { symbol: 'Nₐ', name: "Avogadro's Number", value: '6.022 × 10²³', unit: 'mol⁻¹' },
    { symbol: 'R', name: 'Ideal Gas Constant', value: '0.0821', unit: 'L·atm/(mol·K)' },
    { symbol: 'R', name: 'Gas Constant (SI)', value: '8.314', unit: 'J/(mol·K)' },
    { symbol: 'h', name: "Planck's Constant", value: '6.626 × 10⁻³⁴', unit: 'J·s' },
    { symbol: 'G', name: 'Gravitational Constant', value: '6.674 × 10⁻¹¹', unit: 'N·m²/kg²' },
    { symbol: 'e', name: 'Elementary Charge', value: '1.602 × 10⁻¹⁹', unit: 'C' },
    { symbol: 'STP', name: 'Molar Gas Volume (0°C, 1 atm)', value: '22.4', unit: 'L/mol' },
    { symbol: 'K', name: 'Kelvin Conversion', value: '°C + 273.15', unit: 'K' }
];

const SCIENCE_FORMULAS_CATALOG = [
    { label: 'Newton 2nd Law', formula: 'F = ma' },
    { label: 'Kinetic Energy', formula: 'KE = ½mv²' },
    { label: 'Gravitational PE', formula: 'PE = mgh' },
    { label: 'Momentum', formula: 'p = mv' },
    { label: 'Wave Equation', formula: 'v = fλ' },
    { label: "Ohm's Law", formula: 'V = IR' },
    { label: 'Ideal Gas Law', formula: 'PV = nRT' },
    { label: 'Density', formula: 'ρ = m / V' },
    { label: 'Molarity', formula: 'M = mol / L' },
    { label: 'Dilution', formula: 'M₁V₁ = M₂V₂' }
];

