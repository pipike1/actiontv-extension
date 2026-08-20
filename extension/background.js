const CONFIG_URL = "https://dev.actiontv.hu/extension/config.json";
const ALARM_NAME = "fetch_config_alarm";
const CHECK_INTERVAL = 60;

let currentConfig = null;
let appliedRules = false;

chrome.runtime.onInstalled.addListener(() => {
    console.log("ActionTV Shield: Extension installed");
    chrome.alarms.create(ALARM_NAME, { periodInMinutes: CHECK_INTERVAL });
    
    chrome.storage.local.get(['adBlockEnabled'], (data) => {
        if (data.adBlockEnabled === undefined) {
            chrome.storage.local.set({ adBlockEnabled: true });
        }
    });
    
    chrome.storage.local.get(['currentConfig'], (data) => {
        if (data.currentConfig) {
            currentConfig = data.currentConfig;
            applyRulesFromConfig(currentConfig);
        }
    });
    
    fetchConfigAndUpdateRules();
});

chrome.runtime.onStartup.addListener(() => {
    chrome.alarms.create(ALARM_NAME, { periodInMinutes: CHECK_INTERVAL });
    chrome.storage.local.get(['currentConfig'], (data) => {
        if (data.currentConfig) {
            currentConfig = data.currentConfig;
            applyRulesFromConfig(currentConfig);
        }
    });
    
    fetchConfigAndUpdateRules();
});

chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM_NAME || alarm.name === "fetch_config_alarm_manual") {
        fetchConfigAndUpdateRules();
    }
});

chrome.webNavigation.onCommitted.addListener((details) => {
    if (details.frameId === 0) {
        const url = new URL(details.url);
        const hostname = url.hostname;
        
        if (hostname === 'actiontv.hu' || hostname === 'localhost' || hostname.includes('actiontv.hu')) {
            console.log("ActionTV Shield: Detected visit to", hostname);
            
            const isPlayerOrInfo = url.pathname.match(/\/(player|info)\/([a-f0-9]+)/i);
            
            if (isPlayerOrInfo) {
                console.log("ActionTV Shield: Player/Info page detected - AUTO SYNCING");
                fetchConfigAndUpdateRules();
            }
        }
    }
}, {
    url: [
        { hostContains: 'actiontv.hu' },
        { hostEquals: 'localhost' }
    ]
});

chrome.notifications.onClicked.addListener((notificationId) => {
    if (notificationId === "update_available") {
        chrome.storage.local.get(['github_url'], (data) => {
            if (data.github_url) {
                chrome.tabs.create({ url: data.github_url });
            }
        });
    }
});

async function fetchConfigAndUpdateRules() {
    try {
        console.log("ActionTV Shield: Fetching config from", CONFIG_URL);
        const response = await fetch(CONFIG_URL + "?t=" + Date.now());
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        
        const config = await response.json();
        console.log("ActionTV Shield: Config loaded", config);

        currentConfig = config;
        checkForUpdates(config.version, config.github_url);
        await applyRulesFromConfig(config);

        chrome.storage.local.set({ 
            lastUpdated: Date.now(), 
            configUrl: CONFIG_URL,
            blockedDomainsCount: config.provider_block ? config.provider_block.length : 0,
            refererRulesCount: config.referer_rules ? Object.keys(config.referer_rules).length : 1,
            currentConfig: config,
            lastError: null,
            lastErrorTime: null
        });

        console.log("ActionTV Shield: Configuration updated successfully");

    } catch (error) {
        console.error("ActionTV Shield: Failed to fetch config", error);
        chrome.storage.local.set({ 
            lastError: error.message,
            lastErrorTime: Date.now()
        });
    }
}

async function applyRulesFromConfig(config) {
    const rules = [];
    let ruleId = 1;

    console.log("ActionTV Shield: Building rules...");

    const { adBlockEnabled } = await chrome.storage.local.get(['adBlockEnabled']);
    const blockAds = adBlockEnabled !== false;

    if (blockAds && config.provider_block && config.provider_block.length > 0) {
        config.provider_block.forEach(pattern => {
            let domain = pattern
                .replace(/^\*:\/\/\*?\./g, '')
                .replace(/^\*:\/\//g, '')
                .replace(/\/\*$/g, '')
                .replace(/\*/g, '');

            rules.push({
                id: ruleId++,
                priority: 1,
                action: { type: "block" },
                condition: {
                    urlFilter: `||${domain}`,
                    resourceTypes: [
                        "script",
                        "xmlhttprequest", 
                        "sub_frame",
                        "image",
                        "media",
                        "stylesheet",
                        "font",
                        "object",
                        "ping"
                    ]
                }
            });

            console.log(`ActionTV Shield: Blocking domain: ${domain}`);
        });
    }

    const refererRules = config.referer_rules || {
        "*speedostream*": config.referer_value || "https://speedostream1.com/"
    };

    Object.entries(refererRules).forEach(([domainPattern, refererValue]) => {
        rules.push({
            id: ruleId++,
            priority: 2,
            action: {
                type: "modifyHeaders",
                requestHeaders: [
                    { 
                        header: "Referer", 
                        operation: "set", 
                        value: refererValue
                    }
                ]
            },
            condition: {
                urlFilter: domainPattern,
                resourceTypes: ["main_frame", "sub_frame", "xmlhttprequest", "script", "media"]
            }
        });

        console.log(`ActionTV Shield: Referer "${refererValue}" for pattern "${domainPattern}"`);
    });

    rules.push({
        id: ruleId++,
        priority: 3,
        action: {
            type: "modifyHeaders",
            requestHeaders: [
                { 
                    header: "Referer", 
                    operation: "remove"
                }
            ]
        },
        condition: {
            urlFilter: "*vidsrcme.su*",
            resourceTypes: ["main_frame", "sub_frame", "xmlhttprequest"]
        }
    });

    console.log("ActionTV Shield: Referer removal for vidsrcme.su");

    try {
        const oldRules = await chrome.declarativeNetRequest.getDynamicRules();
        const oldRuleIds = oldRules.map(rule => rule.id);

        await chrome.declarativeNetRequest.updateDynamicRules({
            removeRuleIds: oldRuleIds,
            addRules: rules
        });

        appliedRules = true;
        console.log(`ActionTV Shield: Successfully applied ${rules.length} rules`);

    } catch (error) {
        console.error("ActionTV Shield: Failed to apply rules", error);
        throw error;
    }
}

function checkForUpdates(remoteVersion, githubUrl) {
    const currentVersion = chrome.runtime.getManifest().version;
    
    console.log(`ActionTV Shield: Version check - Current: ${currentVersion}, Remote: ${remoteVersion}`);
    
    if (isNewerVersion(remoteVersion, currentVersion)) {
        console.log('ActionTV Shield: UPDATE AVAILABLE');
        chrome.storage.local.set({ 
            github_url: githubUrl,
            newVersion: remoteVersion
        });
        
        chrome.notifications.create("update_available", {
            type: "basic",
            iconUrl: "icon128.png",
            title: "ActionTV Shield Update Available",
            message: `Version ${remoteVersion} is ready!`,
            requireInteraction: true,
            priority: 2
        });
    } else {
        console.log('ActionTV Shield: Extension is up to date');
        chrome.storage.local.remove(['newVersion', 'github_url']);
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

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "forceSync") {
        fetchConfigAndUpdateRules()
            .then(() => sendResponse({ success: true }))
            .catch(error => sendResponse({ success: false, error: error.message }));
        return true;
    }
    
    if (request.action === "toggleAdBlock") {
        chrome.storage.local.set({ adBlockEnabled: request.enabled }, () => {
            if (currentConfig) {
                applyRulesFromConfig(currentConfig)
                    .then(() => sendResponse({ success: true }))
                    .catch(error => sendResponse({ success: false, error: error.message }));
            } else {
                sendResponse({ success: true });
            }
        });
        return true;
    }
    
    if (request.action === "filmDataCaptured") {
        console.log('='.repeat(50));
        console.log('ActionTV Shield Background: NEW FILM DATA RECEIVED');
        console.log('Title:', request.data.title);
        console.log('ID:', request.data._id);
        console.log('Banner:', request.data.banner);
        console.log('='.repeat(50));
        
        chrome.storage.local.set({ 
            currentFilmData: request.data,
            lastFilmUpdate: Date.now(),
            filmChangeFlag: Date.now()
        }, () => {
            console.log('ActionTV Shield Background: Film data SAVED to storage');
            
            chrome.action.setBadgeBackgroundColor({ color: '#dc2626' });
            chrome.action.setBadgeText({ text: '●' });
            
            chrome.runtime.sendMessage({ 
                action: "filmDataUpdated", 
                data: request.data 
            }).then(() => {
                console.log('ActionTV Shield Background: Update message sent to popup');
            }).catch((err) => {
                console.log('ActionTV Shield Background: No popup open (normal)');
            });
        });
        
        sendResponse({ success: true });
        return true;
    }
    
    if (request.action === "getStatus") {
        sendResponse({
            appliedRules: appliedRules,
            currentConfig: currentConfig
        });
        return true;
    }
});