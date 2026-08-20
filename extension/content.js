(function() {
    console.log('ActionTV Shield Content: Script loading...');
    
    // ===== DETECTION MARKERS =====
    // Let the website know the extension is installed
    window.__ACTIONTV_SHIELD__ = true;
    document.documentElement.setAttribute('data-actiontv-shield', 'true');
    try {
        document.cookie = "actiontv_shield=active; path=/; max-age=3600";
    } catch(e) {}
    console.log('ActionTV Shield: Detection markers injected');
    // ==============================
    
    let lastProcessedFilmId = null;
    
    function sendFilmData(data) {
        if (!data || !data._id) return;
        
        if (data._id === lastProcessedFilmId) {
            console.log('ActionTV Shield Content: Same film, skipping:', data._id);
            return;
        }
        
        lastProcessedFilmId = data._id;
        console.log('ActionTV Shield Content: NEW FILM DETECTED:', data.title);
        console.log('ActionTV Shield Content: Banner URL:', data.banner);
        
        chrome.storage.local.remove(['currentFilmData'], () => {
            chrome.storage.local.set({ 
                currentFilmData: data,
                lastFilmUpdate: Date.now(),
                filmChangeFlag: Date.now() 
            }, () => {
                console.log('ActionTV Shield Content: Film data saved to storage');
                
                chrome.runtime.sendMessage({
                    action: 'filmDataCaptured',
                    data: data
                }).then(() => {
                    console.log('ActionTV Shield Content: Message sent to background');
                }).catch(err => {
                    console.log('ActionTV Shield Content: Background not ready (normal):', err.message);
                });
            });
        });
    }
    
    // Intercept XHR
    const originalOpen = XMLHttpRequest.prototype.open;
    const originalSend = XMLHttpRequest.prototype.send;
    
    XMLHttpRequest.prototype.open = function(method, url) {
        this._url = url;
        return originalOpen.apply(this, arguments);
    };
    
    XMLHttpRequest.prototype.send = function() {
        this.addEventListener('load', function() {
            if (this._url && this._url.includes('/api/films/data?filmId=')) {
                console.log('ActionTV Shield Content: XHR intercepted:', this._url);
                try {
                    const data = JSON.parse(this.responseText);
                    sendFilmData(data);
                } catch (e) {
                    console.error('ActionTV Shield Content: Parse error:', e);
                }
            }
        });
        return originalSend.apply(this, arguments);
    };
    
    // Intercept fetch
    const originalFetch = window.fetch;
    window.fetch = async function(...args) {
        const url = args[0];
        
        if (typeof url === 'string' && url.includes('/api/films/data?filmId=')) {
            console.log('ActionTV Shield Content: Fetch intercepted:', url);
            
            const response = await originalFetch.apply(this, args);
            const clonedResponse = response.clone();
            
            clonedResponse.json().then(data => {
                sendFilmData(data);
            }).catch(err => {
                console.error('ActionTV Shield Content: Parse error:', err);
            });
            
            return response;
        }
        
        return originalFetch.apply(this, args);
    };
    
    // Poll for URL changes – supports /player/ and /info/ pages
    let lastFilmId = null;
    let pollAttempts = 0;
    
    setInterval(() => {
        const url = window.location.href;
        
        // Check for /player/{filmId}/{season}/{part} or /player/{filmId}
        let match = url.match(/\/player\/([a-f0-9]+)/i);
        
        // If not player, check /info/{filmId}
        if (!match) {
            match = url.match(/\/info\/([a-f0-9]+)/i);
        }
        
        if (match && match[1] !== lastFilmId) {
            const newFilmId = match[1];
            console.log('ActionTV Shield Content: URL changed, new film ID:', newFilmId);
            lastFilmId = newFilmId;
            pollAttempts = 0;
            
            setTimeout(() => {
                const apiUrl = `${window.location.origin}/api/films/data?filmId=${newFilmId}`;
                console.log('ActionTV Shield Content: Polling API:', apiUrl);
                
                fetch(apiUrl)
                    .then(res => {
                        console.log('ActionTV Shield Content: API response status:', res.status);
                        return res.json();
                    })
                    .then(data => {
                        console.log('ActionTV Shield Content: API data received:', data.title);
                        sendFilmData(data);
                    })
                    .catch(err => {
                        pollAttempts++;
                        if (pollAttempts <= 3) {
                            console.log('ActionTV Shield Content: Poll failed, attempt', pollAttempts, ':', err.message);
                        }
                    });
            }, 500);
        }
    }, 1500);
    
    console.log('ActionTV Shield Content: All interceptors active');
})();
