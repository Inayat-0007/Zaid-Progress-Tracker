class NotificationManager {
    constructor(appState) {
        this.appState = appState;
        this.scheduledTimers = new Map();
        this.permission = 'default';
        
        // Setup state listeners
        this.appState.on('state-saved', () => this.syncReminders());
        
        // Handle visibility changes to resync timers if the page was backgrounded
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                this.scheduleAllReminders();
                this.checkExamCountdown();
            }
        });

        // Initial setup
        this.requestPermission();
        this.scheduleAllReminders();
    }

    async requestPermission() {
        if (!('Notification' in window)) {
            console.warn('This browser does not support desktop notification');
            return;
        }

        if (Notification.permission === 'granted') {
            this.permission = 'granted';
        } else if (Notification.permission !== 'denied') {
            try {
                const permission = await Notification.requestPermission();
                this.permission = permission;
            } catch (error) {
                console.error('Error requesting notification permission:', error);
            }
        } else {
            this.permission = 'denied';
        }
    }

    syncReminders() {
        // Find deleted reminders
        const currentIds = new Set(this.appState.state.reminders.map(r => r.id));
        for (const id of this.scheduledTimers.keys()) {
            if (!currentIds.has(id)) {
                this.removeReminder(id);
            }
        }
        
        // Schedule all enabled reminders
        this.scheduleAllReminders();
    }

    addReminder(reminder) {
        // reminder: { id, time: 'HH:MM', label, days: [0-6], enabled: true }
        if (!reminder.id) {
            reminder.id = 'rem_' + Date.now();
        }
        
        this.appState.state.reminders.push(reminder);
        this.appState.saveState();
        
        if (reminder.enabled) {
            this.scheduleReminder(reminder);
        }
        
        return reminder.id;
    }

    removeReminder(id) {
        const index = this.appState.state.reminders.findIndex(r => r.id === id);
        if (index > -1) {
            this.appState.state.reminders.splice(index, 1);
            this.appState.saveState();
        }

        if (this.scheduledTimers.has(id)) {
            clearTimeout(this.scheduledTimers.get(id));
            this.scheduledTimers.delete(id);
        }
    }

    toggleReminder(id) {
        const reminder = this.appState.state.reminders.find(r => r.id === id);
        if (reminder) {
            reminder.enabled = !reminder.enabled;
            this.appState.saveState();
            
            if (reminder.enabled) {
                this.scheduleReminder(reminder);
            } else if (this.scheduledTimers.has(id)) {
                clearTimeout(this.scheduledTimers.get(id));
                this.scheduledTimers.delete(id);
            }
        }
    }

    scheduleAllReminders() {
        // Clear existing timers
        for (const timer of this.scheduledTimers.values()) {
            clearTimeout(timer);
        }
        this.scheduledTimers.clear();

        // Schedule enabled reminders
        const reminders = this.appState.state.reminders || [];
        reminders.forEach(reminder => {
            if (reminder.enabled) {
                this.scheduleReminder(reminder);
            }
        });
    }

    scheduleReminder(reminder) {
        if (!reminder.time) return;

        // Clear existing timer if any
        if (this.scheduledTimers.has(reminder.id)) {
            clearTimeout(this.scheduledTimers.get(reminder.id));
        }

        const [hours, minutes] = reminder.time.split(':').map(Number);
        
        const now = new Date();
        const target = new Date();
        target.setHours(hours, minutes, 0, 0);

        // If time has passed today, move to tomorrow
        if (now > target) {
            target.setDate(target.getDate() + 1);
        }

        // If specific days are set, find the next matching day
        if (reminder.days && reminder.days.length > 0) {
            let daysAdded = 0;
            while (!reminder.days.includes(target.getDay()) && daysAdded < 8) {
                target.setDate(target.getDate() + 1);
                daysAdded++;
            }
        }

        const msUntilTrigger = target.getTime() - now.getTime();

        const timerId = setTimeout(() => {
            this.triggerReminder(reminder);
        }, msUntilTrigger);

        this.scheduledTimers.set(reminder.id, timerId);
    }

    triggerReminder(reminder) {
        this.showNotification('Study Reminder', reminder.label || 'Time to study!', {
            icon: '/assets/icon.png', // Assuming an icon exists, change if needed
            tag: reminder.id
        });

        // Play a sound if we had audio context or an audio element
        
        // Reschedule for next time
        this.scheduleReminder(reminder);
    }

    showNotification(title, body, options = {}) {
        if (!this.appState.state.userSettings.notifications) return;

        if (this.permission === 'granted') {
            try {
                new Notification(title, { body, ...options });
            } catch (e) {
                console.error('Error showing Notification', e);
                this.showInAppNotification(`${title}: ${body}`, 'info');
            }
        } else {
            // Fallback to in-app toast
            this.showInAppNotification(`${title}: ${body}`, 'info');
        }
    }

    showInAppNotification(message, type = 'info') {
        // Emit event for UI to catch and show toast
        this.appState.emit('show-toast', { message, type });
        
        // Also log it
        console.log(`[Notification ${type}] ${message}`);
    }

    // --- Exam Countdown Logic ---

    checkExamCountdown() {
        const examCountdown = this.getExamCountdown();
        if (!examCountdown) return;

        const { days } = examCountdown;
        
        // Warn at specific milestones if not already warned today
        const lastWarnDate = localStorage.getItem('lastExamWarningDate');
        const todayStr = new Date().toISOString().split('T')[0];
        
        if (lastWarnDate === todayStr) return; // already warned today

        if (days === 30 || days === 14 || days === 7 || days === 3 || days === 1) {
            this.showNotification('Exam Approaching', `Your exam is in ${days} days! Pace yourself to finish remaining topics.`);
            localStorage.setItem('lastExamWarningDate', todayStr);
        }
    }

    getExamCountdown() {
        const examDateStr = this.appState.state.examDate;
        if (!examDateStr) return null;

        const examDate = new Date(examDateStr);
        const now = new Date();
        
        // Ensure exam is in future
        if (examDate <= now) return null;

        const diffTime = examDate.getTime() - now.getTime();
        const days = Math.floor(diffTime / (1000 * 60 * 60 * 24));
        const hours = Math.floor((diffTime % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
        const minutes = Math.floor((diffTime % (1000 * 60 * 60)) / (1000 * 60));

        // Calculate pace: remaining topics / days left
        let topicsNeeded = 0;
        const progress = this.appState.getOverallProgress();
        if (progress.total > 0 && days > 0) {
            const remaining = progress.total - progress.completed;
            topicsNeeded = Math.ceil(remaining / days);
        }

        return { days, hours, minutes, pacePerDay: topicsNeeded };
    }

    destroy() {
        for (const timer of this.scheduledTimers.values()) {
            clearTimeout(timer);
        }
        this.scheduledTimers.clear();
    }
}

window.NotificationManager = NotificationManager;
