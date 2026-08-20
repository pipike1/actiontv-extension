let currentFilmId = null;
let isUpdating = false;
let storageWatcherInterval = null;

chrome.storage.local.remove(['currentFilmData'], () => {
    console.log('Popup: Cleared old film data');
});

document.addEventListener('DOMContentLoaded', async () => {
    console.log('='.repeat(60));
    console.log('POPUP OPENED - FORCING FRESH DATA FETCH');
    console.log('='.repeat(60));
    
    setupNavigation();
    setupEventListeners();
    setupFilmUpdateListener();
    
    await loadStats();
    
    await forceFetchCurrentFilm();
    
    startStorageWatcher();
});

async function forceFetchCurrentFilm() {
    console.log('Popup: FORCE FETCHING current film...');
    
    try {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const tab = tabs[0];
        
        if (!tab || !tab.url) {
            console.log('Popup: No active tab found');
            showContentNotFound();
            return;
        }
        
        console.log('Popup: Current tab URL:', tab.url);
        
        const url = new URL(tab.url);
        
        if (url.hostname !== 'actiontv.hu' && url.hostname !== 'localhost') {
            console.log('Popup: Not on ActionTV domain, hostname:', url.hostname);
            showContentNotFound();
            return;
        }
        
        let match = url.pathname.match(/\/player\/([a-f0-9]+)/i);
        
        if (!match) {
            match = url.pathname.match(/\/info\/([a-f0-9]+)/i);
            console.log('Popup: Checking /info/ page format');
        }
        
        if (!match || !match[1]) {
            console.log('Popup: No film ID found in URL:', url.pathname);
            showContentNotFound();
            return;
        }
        
        const filmId = match[1];
        console.log('='.repeat(60));
        console.log('FILM ID FOUND:', filmId);
        console.log('Page Type:', url.pathname.includes('/player/') ? 'PLAYER' : 'INFO');
        console.log('='.repeat(60));
        
        const apiUrl = `${url.origin}/api/films/data?filmId=${filmId}`;
        console.log('Popup: Fetching from API:', apiUrl);
        
        document.getElementById('content-loading').classList.remove('hidden');
        document.getElementById('content-not-found').classList.add('hidden');
        document.getElementById('content-info').classList.add('hidden');
        
        const response = await fetch(apiUrl);
        
        if (!response.ok) {
            throw new Error(`API returned ${response.status}`);
        }
        
        const filmData = await response.json();
        
        console.log('='.repeat(60));
        console.log('FILM DATA RECEIVED:');
        console.log('Title:', filmData.title);
        console.log('ID:', filmData._id);
        console.log('Banner:', filmData.banner);
        console.log('Year:', filmData.releaseYear);
        console.log('Rating:', filmData.rating);
        console.log('='.repeat(60));
        
        await chrome.storage.local.set({
            currentFilmData: filmData,
            lastFilmUpdate: Date.now(),
            filmChangeFlag: Date.now()
        });
        
        console.log('Popup: Film data saved to storage');
        
        currentFilmId = filmData._id;
        forceRefreshUI(filmData);
        
    } catch (error) {
        console.error('='.repeat(60));
        console.error('FETCH FAILED:', error);
        console.error('='.repeat(60));
        showContentNotFound();
    }
}

function startStorageWatcher() {
    console.log('Popup: Storage watcher started');
    
    if (storageWatcherInterval) {
        clearInterval(storageWatcherInterval);
    }
    
    storageWatcherInterval = setInterval(() => {
        chrome.storage.local.get(['filmChangeFlag', 'currentFilmData'], (data) => {
            if (data.currentFilmData && data.currentFilmData._id !== currentFilmId) {
                console.log('Popup: Storage change detected!');
                console.log('Popup: New film:', data.currentFilmData.title);
                
                currentFilmId = data.currentFilmData._id;
                forceRefreshUI(data.currentFilmData);
            }
        });
    }, 500);
}

function forceRefreshUI(film) {
    if (isUpdating) {
        console.log('Popup: Already updating, skipping...');
        return;
    }
    
    isUpdating = true;
    
    console.log('='.repeat(60));
    console.log('UPDATING UI FOR:', film.title);
    console.log('='.repeat(60));
    
    const backdrop = document.getElementById('dashboard-backdrop');
    const title = document.getElementById('dashboard-film-title');
    const meta = document.getElementById('dashboard-film-meta');
    
    backdrop.style.backgroundImage = 'none';
    void backdrop.offsetWidth; 
    
    if (film.banner) {
        const cacheBust = `?v=${Date.now()}`;
        const bannerUrl = film.banner + cacheBust;
        console.log('Popup: Dashboard banner URL:', bannerUrl);
        backdrop.style.backgroundImage = `url("${bannerUrl}")`;
    }
    
    title.textContent = film.title;
    meta.textContent = `${film.releaseYear || 'N/A'} • ${film.episodeLength || 'N/A'}`;
    
    const poster = document.getElementById('content-poster');
    poster.style.backgroundImage = 'none';
    void poster.offsetWidth; 
    
    if (film.banner) {
        const cacheBust = `?v=${Date.now()}`;
        const bannerUrl = film.banner + cacheBust;
        console.log('Popup: Content banner URL:', bannerUrl);
        poster.style.backgroundImage = `url("${bannerUrl}")`;
    }
    
    document.getElementById('content-rating').textContent = film.rating || 'N/A';
    document.getElementById('content-title').textContent = film.title || 'Unknown';
    document.getElementById('content-year').textContent = film.releaseYear || 'N/A';
    document.getElementById('content-duration').textContent = film.episodeLength || 'N/A';
    document.getElementById('content-country').textContent = film.country || 'N/A';
    
    const genresContainer = document.getElementById('content-genres');
    genresContainer.innerHTML = '';
    if (film.genres && film.genres.length > 0) {
        film.genres.forEach(genre => {
            const tag = document.createElement('span');
            tag.className = 'genre-tag';
            tag.textContent = genre;
            genresContainer.appendChild(tag);
        });
    }
    
    document.getElementById('content-desc').textContent = 
        film.description || 'No description available.';
    
    const episodesCount = film.episodes ? film.episodes.length :
        (film.film_parts ? film.film_parts.length : 0);
    document.getElementById('content-episodes').textContent = episodesCount;
    
    document.getElementById('content-indicator').classList.add('active');
    
    document.getElementById('content-loading').classList.add('hidden');
    document.getElementById('content-not-found').classList.add('hidden');
    document.getElementById('content-info').classList.remove('hidden');
    
    console.log('='.repeat(60));
    console.log('UI UPDATE COMPLETE');
    console.log('='.repeat(60));
    
    setTimeout(() => {
        isUpdating = false;
    }, 100);
}

function setupFilmUpdateListener() {
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.action === "filmDataUpdated") {
            console.log('Popup: Background sent update:', request.data.title);
            currentFilmId = request.data._id;
            forceRefreshUI(request.data);
            sendResponse({ received: true });
        }
    });
}

async function loadStats() {
    const manifest = chrome.runtime.getManifest();
    const currentVersion = manifest.version;
    document.getElementById('about-version').textContent = currentVersion;

    chrome.storage.local.get([
        'blockedDomainsCount', 
        'refererRulesCount',
        'lastUpdated', 
        'newVersion', 
        'github_url',
        'adBlockEnabled',
        'progressTrackingEnabled'
    ], async (data) => {
        console.log('Popup: Loading stats');
        
        updateStats(data);
        updateProtectionSettings(data);
        updateAboutPage(data);

        if (data.newVersion) {
            const isNewer = isNewerVersion(data.newVersion, currentVersion);
            console.log('Popup: Version check - Current:', currentVersion, 'Remote:', data.newVersion, 'Is newer:', isNewer);
            
            if (isNewer) {
                showUpdateNotice(data.newVersion, data.github_url);
            } else {
                document.getElementById('update-notice-overview').classList.add('hidden');
            }
        }
    });

    try {
        const rules = await chrome.declarativeNetRequest.getDynamicRules();
        document.getElementById('stat-rules').textContent = rules.length;
    } catch (error) {
        console.error('Failed to get rules:', error);
    }
}

function isNewerVersion(remote, current) {
    const v1 = remote.split('.').map(Number);
    const v2 = current.split('.').map(Number);
    
    for (let i = 0; i < 3; i++) {
        if (v1[i] > v2[i]) return true;
        if (v1[i] < v2[i]) return false;
    }
    return false;
}

function updateStats(data) {
    if (data.blockedDomainsCount !== undefined) {
        document.getElementById('stat-blocked').textContent = data.blockedDomainsCount;
    }

    if (data.refererRulesCount !== undefined) {
        document.getElementById('stat-referer').textContent = data.refererRulesCount;
    }

    if (data.lastUpdated) {
        const syncText = getTimeAgo(data.lastUpdated);
        document.getElementById('stat-sync').textContent = syncText;
    }
}

function updateProtectionSettings(data) {
    const adBlockToggle = document.getElementById('protection-adblock-toggle');
    adBlockToggle.checked = data.adBlockEnabled !== false;

    const progressToggle = document.getElementById('progress-tracking-toggle');
    progressToggle.checked = data.progressTrackingEnabled || false;

    if (data.blockedDomainsCount !== undefined) {
        document.getElementById('protection-blocked-count').textContent = data.blockedDomainsCount;
    }

    if (data.refererRulesCount !== undefined) {
        document.getElementById('protection-referer-count').textContent = data.refererRulesCount;
    }
}

function updateAboutPage(data) {
    if (data.lastUpdated) {
        const date = new Date(data.lastUpdated);
        document.getElementById('about-last-update').textContent = 
            date.toLocaleString('en-US', { 
                month: 'short', 
                day: 'numeric', 
                hour: '2-digit', 
                minute: '2-digit' 
            });
    }
}

function getTimeAgo(timestamp) {
    const now = new Date();
    const date = new Date(timestamp);
    const diffMinutes = Math.floor((now - date) / 60000);
    
    if (diffMinutes < 1) return 'Just now';
    if (diffMinutes < 60) return `${diffMinutes}m ago`;
    
    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    
    const diffDays = Math.floor(diffHours / 24);
    return `${diffDays}d ago`;
}

function setupNavigation() {
    const navItems = document.querySelectorAll('.nav-item');
    const views = document.querySelectorAll('.view');

    navItems.forEach(item => {
        item.addEventListener('click', () => {
            const targetView = item.dataset.view;
            if (!targetView) return;

            navItems.forEach(nav => nav.classList.remove('active'));
            views.forEach(view => view.classList.remove('active'));

            item.classList.add('active');
            document.getElementById(`${targetView}-view`).classList.add('active');
        });
    });
}

function setupEventListeners() {
    document.getElementById('quick-sync').addEventListener('click', handleSync);

    document.getElementById('protection-adblock-toggle').addEventListener('change', async (e) => {
        const enabled = e.target.checked;

        try {
            const response = await chrome.runtime.sendMessage({
                action: "toggleAdBlock",
                enabled: enabled
            });

            if (response && response.success) {
                setTimeout(() => loadStats(), 500);
            } else {
                throw new Error(response?.error || 'Failed');
            }
        } catch (error) {
            console.error('Toggle error:', error);
            e.target.checked = !enabled;
        }
    });

    document.getElementById('progress-tracking-toggle').addEventListener('change', (e) => {
        const enabled = e.target.checked;
        console.log('Progress tracking toggled:', enabled);
        
        chrome.storage.local.set({ progressTrackingEnabled: enabled }, () => {
            console.log('Progress tracking setting saved:', enabled);
        });
    });
}

async function handleSync() {
    const btn = document.getElementById('quick-sync');
    const btnText = btn.querySelector('span');
    const originalText = btnText.textContent;

    btnText.textContent = 'Syncing...';
    btn.disabled = true;

    try {
        const response = await chrome.runtime.sendMessage({ action: "forceSync" });

        if (response && response.success) {
            btnText.textContent = 'Synced!';
            setTimeout(async () => {
                btnText.textContent = originalText;
                btn.disabled = false;
                await loadStats();
            }, 1500);
        } else {
            throw new Error(response?.error || 'Unknown error');
        }
    } catch (error) {
        btnText.textContent = 'Failed';
        setTimeout(() => {
            btnText.textContent = originalText;
            btn.disabled = false;
        }, 2000);
    }
}

function showContentNotFound() {
    console.log('Popup: Showing "no content" state');
    
    document.getElementById('content-loading').classList.add('hidden');
    document.getElementById('content-not-found').classList.remove('hidden');
    document.getElementById('content-info').classList.add('hidden');
    document.getElementById('content-indicator').classList.remove('active');
    
    const backdrop = document.getElementById('dashboard-backdrop');
    backdrop.style.backgroundImage = 'none';
    document.getElementById('dashboard-film-title').textContent = 'No Content Playing';
    document.getElementById('dashboard-film-meta').textContent = 'Start watching to see details';
}

function showUpdateNotice(version, githubUrl) {
    console.log('Popup: Showing update notice for version:', version);
    const notice = document.getElementById('update-notice-overview');
    notice.classList.remove('hidden');
    document.getElementById('update-message-overview').textContent = 
        `Version ${version} ready`;

    document.getElementById('update-btn-overview').addEventListener('click', () => {
        if (githubUrl) chrome.tabs.create({ url: githubUrl });
    });
}

window.addEventListener('beforeunload', () => {
    if (storageWatcherInterval) {
        clearInterval(storageWatcherInterval);
    }
});