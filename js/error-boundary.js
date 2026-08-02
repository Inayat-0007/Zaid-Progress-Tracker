// error-boundary.js — Global crash prevention layer
// Catches uncaught errors, prevents blank screens, auto-saves state before showing errors.
// Must be loaded AFTER app-state.js for state rescue.

(function () {
    'use strict';

    let errorCount = 0;
    let errorResetTimer = null;
    const MAX_ERRORS_PER_MINUTE = 5;

    function resetErrorCount() {
        errorCount = 0;
    }

    function showFriendlyError(message, source) {
        errorCount++;

        // Reset counter after 60 seconds
        if (!errorResetTimer) {
            errorResetTimer = setTimeout(() => { errorCount = 0; errorResetTimer = null; }, 60000);
        }

        // Too many errors — app is unstable
        if (errorCount >= MAX_ERRORS_PER_MINUTE) {
            const banner = document.createElement('div');
            banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:hsl(0,85%,25%);color:white;padding:16px 24px;font-family:Inter,sans-serif;font-size:14px;display:flex;align-items:center;justify-content:space-between;';
            banner.innerHTML = '<span>⚠️ The app encountered multiple errors. Please <strong>refresh the page</strong>. Your data is saved.</span><button onclick="location.reload()" style="background:white;color:hsl(0,85%,25%);border:none;padding:8px 16px;border-radius:8px;cursor:pointer;font-weight:600;">Refresh</button>';
            document.body?.prepend(banner);
            return;
        }

        // Try showing a toast if the system is available
        try {
            if (window.appState) {
                window.appState.emit('show-toast', { message: `Something went wrong. ${source || ''}`, type: 'error' });
            }
        } catch { /* toast system itself might be broken */ }

        console.warn(`[ErrorBoundary] Error #${errorCount}: ${message} (${source})`);
    }

    function rescueState() {
        try {
            if (window.appState && window.appState.state) {
                // Force immediate save (bypass debounce)
                localStorage.setItem('zaid_daily_tracker_state', JSON.stringify(window.appState.state));
            }
        } catch (e) {
            console.error('[ErrorBoundary] Failed to rescue state:', e);
        }
    }

    // === GLOBAL ERROR HANDLER ===
    window.onerror = function (message, source, lineno, colno, error) {
        rescueState();
        const src = source ? source.split('/').pop() + ':' + lineno : '';
        showFriendlyError(String(message), src);
        return true; // Prevent default browser error handling (blank screen)
    };

    // === UNHANDLED PROMISE REJECTION ===
    window.onunhandledrejection = function (event) {
        rescueState();
        const reason = event.reason?.message || String(event.reason || 'Unknown async error');
        showFriendlyError(reason, 'async');
        event.preventDefault();
    };

    // === SAFE FUNCTION WRAPPER ===
    // Wraps a function so it never throws — returns null on error
    window.safeFn = function (fn, fallback = null) {
        return function (...args) {
            try {
                return fn.apply(this, args);
            } catch (e) {
                console.error('[safeFn] Error in', fn.name || 'anonymous', ':', e);
                rescueState();
                return fallback;
            }
        };
    };

    // === SAFE RENDER WRAPPER ===
    // Wraps a render function — on error, shows fallback HTML instead of blank container
    window.safeRender = function (renderFn, containerId) {
        try {
            renderFn();
        } catch (e) {
            console.error('[safeRender] Render error for #' + containerId + ':', e);
            rescueState();
            const container = document.getElementById(containerId);
            if (container) {
                container.innerHTML = `
                    <div style="padding:2rem; text-align:center; color:rgba(255,255,255,0.5);">
                        <div style="font-size:2rem; margin-bottom:0.5rem;">⚠️</div>
                        <div style="font-weight:600; margin-bottom:0.25rem;">Something went wrong</div>
                        <div style="font-size:0.85rem;">This section couldn't render. Try refreshing the page.</div>
                    </div>
                `;
            }
            showFriendlyError('Render failed for: ' + containerId, 'render');
        }
    };

    // === SAFE STORAGE CHECK ===
    // Check if localStorage is available and has space
    window.checkStorageHealth = function () {
        try {
            const testKey = '__storage_test__';
            localStorage.setItem(testKey, 'x');
            localStorage.removeItem(testKey);

            // Estimate usage
            let totalBytes = 0;
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                totalBytes += (key.length + (localStorage.getItem(key) || '').length) * 2; // UTF-16
            }
            const usedKB = Math.round(totalBytes / 1024);
            const limitKB = 5120; // ~5MB
            const usagePercent = Math.round((usedKB / limitKB) * 100);

            return { available: true, usedKB, limitKB, usagePercent, healthy: usagePercent < 80 };
        } catch (e) {
            return { available: false, usedKB: 0, limitKB: 0, usagePercent: 0, healthy: false };
        }
    };

    console.log('[ErrorBoundary] Global crash prevention active');
})();
