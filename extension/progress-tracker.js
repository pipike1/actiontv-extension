(function() {
    console.log('ActionTV Progress Tracker: Loaded on', window.location.href);
    
    let progressTrackingEnabled = false;
    let currentProgressKey = null;
    let saveInterval = null;
    let restoreAttempted = false;
    let videoElement = null;
    
    chrome.storage.local.get(['progressTrackingEnabled'], (data) => {
        progressTrackingEnabled = data.progressTrackingEnabled || false;
        console.log('Progress Tracking:', progressTrackingEnabled ? 'ENABLED' : 'DISABLED');
        
        if (progressTrackingEnabled) {
            initProgressTracking();
        }
    });
    
    chrome.storage.onChanged.addListener((changes, namespace) => {
        if (changes.progressTrackingEnabled) {
            progressTrackingEnabled = changes.progressTrackingEnabled.newValue;
            console.log('Progress Tracking setting changed:', progressTrackingEnabled);
            
            if (progressTrackingEnabled) {
                initProgressTracking();
            } else {
                stopProgressTracking();
            }
        }
    });
    
    function initProgressTracking() {
        console.log('Initializing progress tracking...');
        
        let playerId = null;
        
        let match = window.location.pathname.match(/embed-([a-zA-Z0-9]+)/);
        if (match) {
            playerId = match[1];
        }
        
        if (!playerId) {
            match = window.location.pathname.match(/\/e\/([a-zA-Z0-9]+)/);
            if (match) {
                playerId = match[1];
            }
        }
        
        if (!playerId) {
            const urlParams = new URLSearchParams(window.location.search);
            playerId = urlParams.get('id');
        }
        
        if (!playerId) {
            console.log('No player ID found in URL');
            return;
        }
        
        currentProgressKey = `watch_progress_${playerId}`;
        console.log('Progress Key:', currentProgressKey);
        console.log('Using website localStorage');
        
        waitForVideo();
    }
    
    function waitForVideo() {
        let attempts = 0;
        const maxAttempts = 60;
        
        const checkVideo = setInterval(() => {
            attempts++;
            
            videoElement = document.querySelector('video');
            
            if (videoElement) {
                console.log('Video element found!');
                clearInterval(checkVideo);
                setupProgressTracking();
                return;
            }
            
            if (window.jwplayer) {
                try {
                    const player = window.jwplayer();
                    if (player && player.getContainer) {
                        console.log('JW Player found!');
                        clearInterval(checkVideo);
                        
                        setTimeout(() => {
                            videoElement = document.querySelector('video');
                            if (videoElement) {
                                setupProgressTracking();
                            }
                        }, 1000);
                        return;
                    }
                } catch (e) {
                }
            }
            
            if (attempts >= maxAttempts) {
                console.log('Video element not found after 30 seconds');
                clearInterval(checkVideo);
            }
        }, 500);
    }
    
    function setupProgressTracking() {
        console.log('Setting up progress tracking for video element');
        
        if (!videoElement) {
            console.error('No video element available');
            return;
        }

        if (videoElement.readyState < 1) {
            console.log('Waiting for video metadata...');
            videoElement.addEventListener('loadedmetadata', () => {
                console.log('Video metadata loaded');
                startTracking();
            }, { once: true });
        } else {
            startTracking();
        }
    }
    
    function startTracking() {
        console.log('Starting progress tracking');
        console.log('Video duration:', videoElement.duration);
        
        if (!restoreAttempted) {
            restoreAttempted = true;
            const savedProgress = getProgressFromLocalStorage();
            if (savedProgress) {
                console.log('Found saved progress in localStorage:', savedProgress);
                restoreProgress(savedProgress);
            } else {
                console.log('No saved progress found in localStorage');
            }
        }
        
        if (saveInterval) {
            clearInterval(saveInterval);
        }
        
        saveInterval = setInterval(() => {
            saveProgress();
        }, 2000);
        
        videoElement.addEventListener('pause', () => {
            console.log('Video paused, saving progress');
            saveProgress();
        });
        
        window.addEventListener('beforeunload', () => {
            saveProgress();
        });
        
        console.log('Progress tracking active (saving every 2 seconds to website localStorage)');
    }
    
    function saveProgress() {
        if (!videoElement || !currentProgressKey) return;
        
        try {
            const currentTime = Math.floor(videoElement.currentTime);
            const duration = Math.floor(videoElement.duration);
            
            if (duration > 0 && currentTime > 0 && currentTime < duration - 10) {
                const progressValue = `${duration}.${currentTime}`;
                
                const progressData = {
                    value: progressValue,
                    updated: Date.now(),
                    title: document.title,
                    url: window.location.href
                };
                
                try {
                    localStorage.setItem(currentProgressKey, JSON.stringify(progressData));
                    console.log(`Progress saved to localStorage: ${formatTime(currentTime)} / ${formatTime(duration)} (${progressValue})`);
                } catch (e) {
                    console.error('Failed to save to localStorage:', e);
                }
            }
        } catch (error) {
            console.error('Failed to save progress:', error);
        }
    }
    
    function getProgressFromLocalStorage() {
        try {
            const savedData = localStorage.getItem(currentProgressKey);
            if (savedData) {
                const parsed = JSON.parse(savedData);
                return parsed.value;
            }
        } catch (e) {
            console.error('Failed to read from localStorage:', e);
        }
        return null;
    }
    
    function restoreProgress(progressValue) {
        try {
            console.log('Restoring progress from localStorage:', progressValue);
            
            const [totalStr, currentStr] = progressValue.split('.');
            const savedDuration = parseInt(totalStr);
            const savedTime = parseInt(currentStr);
            
            console.log(`Saved: ${formatTime(savedTime)} / ${formatTime(savedDuration)}`);
            
            const attemptRestore = () => {
                if (!videoElement) {
                    console.log('Video element lost');
                    return;
                }
                
                const currentDuration = Math.floor(videoElement.duration);
                
                if (Math.abs(currentDuration - savedDuration) > 10) {
                    console.log('Duration mismatch - different video');
                    console.log('Current duration:', currentDuration, 'Saved duration:', savedDuration);
                    return;
                }
                
                if (savedTime > savedDuration - 30) {
                    console.log('Saved progress is near the end, starting from beginning');
                    return;
                }
                
                if (videoElement.currentTime > savedTime + 5) {
                    console.log('Already past saved time, not restoring');
                    return;
                }
                
                console.log(`Seeking to ${formatTime(savedTime)}`);
                
                try {
                    videoElement.currentTime = savedTime;
                    console.log('Seek successful!');
                    
                    showNotification(`Resumed from ${formatTime(savedTime)}`);
                } catch (e) {
                    console.error('Seek failed:', e);
                }
            };
            
            if (videoElement.readyState >= 2) {
                setTimeout(attemptRestore, 1000);
            } else {
                videoElement.addEventListener('canplay', () => {
                    setTimeout(attemptRestore, 1000);
                }, { once: true });
            }
            
        } catch (error) {
            console.error('Failed to restore progress:', error);
        }
    }
    
    function showNotification(message) {
        const notification = document.createElement('div');
        notification.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            background: rgba(0, 0, 0, 0.9);
            color: white;
            padding: 12px 20px;
            border-radius: 6px;
            font-size: 14px;
            font-family: Arial, sans-serif;
            z-index: 999999;
            box-shadow: 0 4px 12px rgba(0,0,0,0.3);
        `;
        notification.textContent = `🎬 ${message}`;
        document.body.appendChild(notification);
        
        setTimeout(() => {
            notification.style.transition = 'opacity 0.3s';
            notification.style.opacity = '0';
            setTimeout(() => {
                if (notification.parentNode) {
                    notification.parentNode.removeChild(notification);
                }
            }, 300);
        }, 3000);
    }
    
    function formatTime(seconds) {
        if (!seconds || isNaN(seconds)) return '0:00';
        
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = Math.floor(seconds % 60);
        
        if (h > 0) {
            return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
        }
        return `${m}:${s.toString().padStart(2, '0')}`;
    }
    
    function stopProgressTracking() {
        if (saveInterval) {
            clearInterval(saveInterval);
            saveInterval = null;
        }
        console.log('Progress tracking stopped');
    }
    
    window.addEventListener('beforeunload', () => {
        if (progressTrackingEnabled && videoElement) {
            saveProgress();
        }
        stopProgressTracking();
    });
    
    console.log('Progress tracker initialized (using website localStorage)');
})();