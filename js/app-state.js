// app-state.js — Core state management with v2 migration, content storage, hierarchy, revisions
// Singleton: window.appState

const STORAGE_KEY = 'zaid_daily_tracker_state';
const CONTENT_KEY = 'zaid_tracker_content';
const STATE_VERSION = 2;

const ACHIEVEMENTS = {
    'first-topic': { title: 'First Steps', description: 'Complete your first topic' },
    'five-streak': { title: 'On a Roll', description: 'Achieve a 5-day study streak' },
    'ten-streak': { title: 'Unstoppable', description: 'Achieve a 10-day study streak' },
    'thirty-streak': { title: 'Consistency is Key', description: 'Achieve a 30-day study streak' },
    'half-way': { title: 'Halfway There', description: 'Reach 50% overall completion' },
    'all-done': { title: 'Master of All', description: 'Reach 100% overall completion' },
    'ten-hours': { title: 'Dedication', description: 'Log 10 total study hours' },
    'fifty-hours': { title: 'Hard Worker', description: 'Log 50 total study hours' },
    'hundred-hours': { title: 'Scholar', description: 'Log 100 total study hours' },
    'night-owl': { title: 'Night Owl', description: 'Study after midnight' },
    'early-bird': { title: 'Early Bird', description: 'Study before 6 AM' },
    'perfect-focus': { title: 'Perfect Focus', description: 'Log a 10/10 focus score' }
};

// Spaced repetition intervals in days
const REVISION_INTERVALS = [1, 3, 7, 14, 30, 60];

class AppState {
    constructor() {
        this.listeners = new Map();
        this.saveTimeout = null;
        this._contentCache = null;
        this._contentDirty = false;
        this.state = this.loadState();
        this.checkAchievements();
    }

    getDefaultState() {
        return {
            _version: STATE_VERSION,
            topicProgress: {},
            dailyLogs: [],
            streak: { current: 0, longest: 0, lastStudyDate: null },
            dailyGoals: { targetHours: 4, targetTopics: 5 },
            timerSettings: { studyDuration: 25, breakDuration: 5, longBreakDuration: 15, longBreakInterval: 4 },
            reminders: [],
            aiSettings: { apiKey: '', provider: 'gemini', enabled: false },
            examDate: null,
            userSettings: { name: 'Zaid', theme: 'dark', notifications: true },
            achievements: [],
            totalTimerMinutes: 0,
            // v2 additions
            syllabusOverlay: { customNodes: {}, renamedNodes: {}, deletedNodes: [], nodeOrder: {} },
            trash: []
        };
    }

    // ==================== PERSISTENCE ====================

    loadState() {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            if (saved) {
                let parsed = JSON.parse(saved);
                parsed = this.migrateState(parsed);
                const merged = this.mergeDeep(this.getDefaultState(), parsed);
                // Run validation if Validator is available
                if (window.Validator) {
                    const result = window.Validator.validateState(merged);
                    if (result.warnings.length > 0) {
                        console.warn('[AppState] Validation warnings:', result.warnings);
                    }
                    return result.state;
                }
                return merged;
            }
        } catch (e) {
            console.error('[AppState] Failed to load state:', e);
        }
        return this.getDefaultState();
    }

    migrateState(state) {
        const version = state._version || 1;
        if (version < 2) {
            console.log('[AppState] Migrating state from v1 to v2...');
            // Migrate confidence 0-5 → 0-100
            for (const [id, tp] of Object.entries(state.topicProgress || {})) {
                if (typeof tp.confidence === 'number' && tp.confidence <= 5) {
                    tp.confidence = tp.confidence * 20;
                }
                // Migrate 'in-progress' status to 'learning'
                if (tp.status === 'in-progress') tp.status = 'learning';
            }
            // Add missing v2 fields
            if (!state.syllabusOverlay) state.syllabusOverlay = { customNodes: {}, renamedNodes: {}, deletedNodes: [], nodeOrder: {} };
            if (!state.trash) state.trash = [];
            state._version = 2;
            console.log('[AppState] Migration complete.');
        }
        return state;
    }

    saveState() {
        if (this.saveTimeout) clearTimeout(this.saveTimeout);
        this.saveTimeout = setTimeout(() => {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
                this.emit('state-saved', this.state);
            } catch (e) {
                if (e.name === 'QuotaExceededError') {
                    this.emit('show-toast', { message: 'Storage full! Export and clear old data.', type: 'error' });
                }
                console.error('[AppState] Save failed:', e);
            }
        }, 500);
    }

    // Force immediate save (bypass debounce) — used by error boundary
    saveImmediate() {
        if (this.saveTimeout) clearTimeout(this.saveTimeout);
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
        } catch (e) { console.error('[AppState] Immediate save failed:', e); }
    }

    mergeDeep(target, source) {
        if (typeof target !== 'object' || target === null) return source;
        if (typeof source !== 'object' || source === null) return target;
        const output = Object.assign({}, target);
        Object.keys(source).forEach(key => {
            if (source[key] instanceof Array) {
                output[key] = source[key];
            } else if (typeof source[key] === 'object' && source[key] !== null) {
                output[key] = this.mergeDeep(target[key], source[key]);
            } else {
                output[key] = source[key];
            }
        });
        return output;
    }

    // ==================== CONTENT STORAGE (separate localStorage key) ====================

    loadContent() {
        if (this._contentCache) return this._contentCache;
        try {
            const raw = localStorage.getItem(CONTENT_KEY);
            this._contentCache = raw ? JSON.parse(raw) : {};
        } catch (e) {
            console.error('[AppState] Failed to load content:', e);
            this._contentCache = {};
        }
        return this._contentCache;
    }

    saveContent() {
        if (this._contentDirty) {
            try {
                localStorage.setItem(CONTENT_KEY, JSON.stringify(this._contentCache || {}));
                this._contentDirty = false;
            } catch (e) {
                if (e.name === 'QuotaExceededError') {
                    this.emit('show-toast', { message: 'Content storage full! Remove old notes.', type: 'error' });
                }
                console.error('[AppState] Content save failed:', e);
            }
        }
    }

    getTopicContent(topicId) {
        const content = this.loadContent();
        return content[topicId] || { notes: '', memory: '', feedback: '', comments: [] };
    }

    setTopicContent(topicId, field, value) {
        const content = this.loadContent();
        if (!content[topicId]) content[topicId] = { notes: '', memory: '', feedback: '', comments: [] };

        const oldValue = content[topicId][field];
        if (field === 'notes' || field === 'memory' || field === 'feedback') {
            content[topicId][field] = window.Validator ? window.Validator.sanitizeString(value, 50000) : String(value || '').substring(0, 50000);
        }
        this._contentDirty = true;
        this.saveContent();

        // Push undo command
        if (window.undoManager && oldValue !== value) {
            window.undoManager.push({
                id: (window.Validator ? window.Validator.generateId('undo') : 'undo_' + Date.now()),
                type: 'content-edit',
                description: `Edit ${field} for topic`,
                timestamp: Date.now(),
                undoFn: () => { this.setTopicContent(topicId, field, oldValue); },
                redoFn: () => { this.setTopicContent(topicId, field, value); }
            });
        }

        this.emit('content-changed', { topicId, field });
    }

    addComment(topicId, text) {
        if (!text || !text.trim()) return null;
        const content = this.loadContent();
        if (!content[topicId]) content[topicId] = { notes: '', memory: '', feedback: '', comments: [] };

        const comment = {
            id: window.Validator ? window.Validator.generateId('cmt') : 'cmt_' + Date.now(),
            text: (window.Validator ? window.Validator.sanitizeString(text, 5000) : text.trim().substring(0, 5000)),
            createdAt: Date.now()
        };
        content[topicId].comments.push(comment);
        this._contentDirty = true;
        this.saveContent();
        this.emit('content-changed', { topicId, field: 'comments' });

        // Undo
        if (window.undoManager) {
            window.undoManager.push({
                id: comment.id, type: 'comment-add', description: 'Add comment',
                timestamp: Date.now(),
                undoFn: () => { this.deleteComment(topicId, comment.id); },
                redoFn: () => { this.addComment(topicId, text); }
            });
        }
        return comment;
    }

    deleteComment(topicId, commentId) {
        const content = this.loadContent();
        if (!content[topicId]) return false;
        const idx = content[topicId].comments.findIndex(c => c.id === commentId);
        if (idx === -1) return false;
        content[topicId].comments.splice(idx, 1);
        this._contentDirty = true;
        this.saveContent();
        this.emit('content-changed', { topicId, field: 'comments' });
        return true;
    }

    // ==================== TOPIC PROGRESS ====================

    getTopicData(topicId) {
        const tp = this.state.topicProgress[topicId];
        const defaults = window.Validator ? window.Validator.getDefaultTopicProgress() : {
            completed: false, confidence: 0, status: 'not-started', lastUpdated: Date.now(),
            completionPct: 0, understanding: 0, difficulty: null, priority: null,
            estimatedMin: 0, actualMin: 0, revisionCount: 0, lastRevision: null, nextRevision: null
        };
        if (!tp) return { ...defaults };
        return window.Validator ? window.Validator.ensureTopicFields(tp) : { ...defaults, ...tp };
    }

    setTopicField(topicId, field, value) {
        // Validate
        const validated = window.Validator ? window.Validator.validateTopicField(field, value) : value;

        if (!this.state.topicProgress[topicId]) {
            this.state.topicProgress[topicId] = this.getTopicData(topicId);
        }

        const oldValue = this.state.topicProgress[topicId][field];
        this.state.topicProgress[topicId][field] = validated;
        this.state.topicProgress[topicId].lastUpdated = Date.now();

        // Auto-derive status from completion
        if (field === 'completed') {
            if (validated && this.state.topicProgress[topicId].status === 'not-started') {
                this.state.topicProgress[topicId].status = 'completed';
            }
        }
        if (field === 'confidence' && validated >= 80) {
            this.state.topicProgress[topicId].status = 'mastered';
            this.state.topicProgress[topicId].completed = true;
        }

        this.saveState();
        this.emit('topic-updated', { topicId, field, value: validated });
        this.emit('progress-changed');

        // Undo
        if (window.undoManager && oldValue !== validated) {
            window.undoManager.push({
                id: (window.Validator ? window.Validator.generateId('undo') : 'undo_' + Date.now()),
                type: 'topic-field',
                description: `Change ${field} for topic`,
                timestamp: Date.now(),
                undoFn: () => { this.setTopicField(topicId, field, oldValue); },
                redoFn: () => { this.setTopicField(topicId, field, value); }
            });
        }
    }

    toggleTopicComplete(topicId) {
        if (!this.state.topicProgress[topicId]) {
            this.state.topicProgress[topicId] = this.getTopicData(topicId);
        }

        const oldCompleted = this.state.topicProgress[topicId].completed;
        const isComplete = !oldCompleted;
        this.state.topicProgress[topicId].completed = isComplete;
        this.state.topicProgress[topicId].status = isComplete ? 'completed' : 'learning';
        this.state.topicProgress[topicId].lastUpdated = Date.now();
        if (isComplete) {
            this.state.topicProgress[topicId].completionPct = 100;
        }

        this.updateStreak();
        this.checkAchievements();
        this.saveState();
        this.emit('topic-updated', { topicId, data: this.state.topicProgress[topicId] });
        this.emit('progress-changed');

        // Undo
        if (window.undoManager) {
            window.undoManager.push({
                id: (window.Validator ? window.Validator.generateId('undo') : 'undo_' + Date.now()),
                type: 'topic-toggle',
                description: `${isComplete ? 'Complete' : 'Uncomplete'} topic`,
                timestamp: Date.now(),
                undoFn: () => { this.toggleTopicComplete(topicId); },
                redoFn: () => { this.toggleTopicComplete(topicId); }
            });
        }
    }

    setTopicConfidence(topicId, level) {
        // Accept both 0-5 (star clicks) and 0-100
        const normalized = level <= 5 ? level * 20 : Math.min(100, Math.max(0, level));
        this.setTopicField(topicId, 'confidence', normalized);
    }

    setTopicStatus(topicId, status) {
        this.setTopicField(topicId, 'status', status);
        const isCompleted = status === 'completed' || status === 'mastered';
        if (isCompleted !== (this.state.topicProgress[topicId]?.completed || false)) {
            this.state.topicProgress[topicId].completed = isCompleted;
            this.saveState();
        }
    }

    batchUpdateTopics(updates) {
        // [{id, field, value}, ...] — single save at end
        updates.forEach(({ id, field, value }) => {
            if (!this.state.topicProgress[id]) {
                this.state.topicProgress[id] = this.getTopicData(id);
            }
            const validated = window.Validator ? window.Validator.validateTopicField(field, value) : value;
            this.state.topicProgress[id][field] = validated;
            this.state.topicProgress[id].lastUpdated = Date.now();
        });
        this.saveState();
        this.emit('progress-changed');
    }

    // ==================== PROGRESS CALCULATION ====================

    getOverallProgress() {
        const topics = this.state.topicProgress;
        let completed = 0, total = 0;
        const deleted = new Set(this.state.syllabusOverlay?.deletedNodes || []);

        if (window.syllabus) {
            window.syllabus.courses.forEach(course => {
                course.units.forEach(unit => {
                    unit.topics.forEach(topic => {
                        if (deleted.has(topic.id)) return;
                        total++;
                        if (topics[topic.id] && topics[topic.id].completed) completed++;
                    });
                });
            });
        }
        // Count custom topic nodes
        const customNodes = this.state.syllabusOverlay?.customNodes || {};
        Object.values(customNodes).forEach(node => {
            if (node.type === 'topic' && !deleted.has(node.id)) {
                total++;
                if (topics[node.id] && topics[node.id].completed) completed++;
            }
        });

        if (total === 0) {
            const keys = Object.keys(topics);
            total = keys.length || 1;
            completed = keys.filter(k => topics[k].completed).length;
        }

        return { completed, total, percentage: total === 0 ? 0 : Math.round((completed / total) * 100) };
    }

    getCourseProgress(courseId) {
        const topics = this.state.topicProgress;
        const deleted = new Set(this.state.syllabusOverlay?.deletedNodes || []);
        let completed = 0, total = 0;

        if (window.syllabus) {
            const course = window.syllabus.courses.find(c => c.id === courseId);
            if (course) {
                course.units.forEach(unit => {
                    unit.topics.forEach(topic => {
                        if (deleted.has(topic.id)) return;
                        total++;
                        if (topics[topic.id] && topics[topic.id].completed) completed++;
                    });
                });
            }
        }
        return { completed, total, percentage: total === 0 ? 0 : Math.round((completed / total) * 100) };
    }

    getUnitProgress(courseId, unitId) {
        const topics = this.state.topicProgress;
        const deleted = new Set(this.state.syllabusOverlay?.deletedNodes || []);
        let completed = 0, total = 0;

        if (window.syllabus) {
            const course = window.syllabus.courses.find(c => c.id === courseId);
            if (course) {
                const unit = course.units.find(u => u.id === unitId);
                if (unit) {
                    unit.topics.forEach(topic => {
                        if (deleted.has(topic.id)) return;
                        total++;
                        if (topics[topic.id] && topics[topic.id].completed) completed++;
                    });
                }
            }
        }
        return { completed, total, percentage: total === 0 ? 0 : Math.round((completed / total) * 100) };
    }

    // ==================== HIERARCHY / SYLLABUS OVERLAY ====================

    addCustomNode(parentId, name, type = 'topic') {
        const id = window.Validator ? window.Validator.generateId('node') : 'node_' + Date.now();
        const node = { id, parentId, name, type, createdAt: Date.now() };
        this.state.syllabusOverlay.customNodes[id] = node;
        this.saveState();
        this.emit('hierarchy-changed', { action: 'add', node });

        if (window.undoManager) {
            window.undoManager.push({
                id, type: 'node-add', description: `Add ${type}: ${name}`,
                timestamp: Date.now(),
                undoFn: () => { this.deleteNode(id); },
                redoFn: () => { this.addCustomNode(parentId, name, type); }
            });
        }
        return node;
    }

    renameNode(nodeId, newName) {
        const overlay = this.state.syllabusOverlay;
        const oldName = overlay.renamedNodes[nodeId]?.name || null;
        overlay.renamedNodes[nodeId] = { name: newName };
        this.saveState();
        this.emit('hierarchy-changed', { action: 'rename', nodeId, newName });

        if (window.undoManager) {
            window.undoManager.push({
                id: nodeId, type: 'node-rename', description: `Rename to "${newName}"`,
                timestamp: Date.now(),
                undoFn: () => { if (oldName) this.renameNode(nodeId, oldName); else delete overlay.renamedNodes[nodeId]; this.saveState(); },
                redoFn: () => { this.renameNode(nodeId, newName); }
            });
        }
    }

    deleteNode(nodeId) {
        const overlay = this.state.syllabusOverlay;
        // Find node data for trash
        const customNode = overlay.customNodes[nodeId];
        const name = customNode?.name || overlay.renamedNodes[nodeId]?.name || nodeId;
        const data = customNode || { id: nodeId };

        // Move to trash via TrashManager if available
        if (window.trashManager) {
            window.trashManager.moveToTrash(customNode ? 'node' : 'topic', nodeId, name, data, customNode?.parentId);
        }

        // Remove from custom nodes
        if (customNode) {
            delete overlay.customNodes[nodeId];
        }
        // Add to deleted list (hides from view)
        if (!overlay.deletedNodes.includes(nodeId)) {
            overlay.deletedNodes.push(nodeId);
        }
        // Remove from topic progress
        const progressData = this.state.topicProgress[nodeId];

        this.saveState();
        this.emit('hierarchy-changed', { action: 'delete', nodeId });
        this.emit('progress-changed');

        if (window.undoManager) {
            window.undoManager.push({
                id: nodeId, type: 'node-delete', description: `Delete: ${name}`,
                timestamp: Date.now(),
                undoFn: () => {
                    overlay.deletedNodes = overlay.deletedNodes.filter(id => id !== nodeId);
                    if (customNode) overlay.customNodes[nodeId] = customNode;
                    if (progressData) this.state.topicProgress[nodeId] = progressData;
                    this.saveState();
                    this.emit('hierarchy-changed', { action: 'restore', nodeId });
                    this.emit('progress-changed');
                },
                redoFn: () => { this.deleteNode(nodeId); }
            });
        }
    }

    restoreNode(nodeId) {
        const overlay = this.state.syllabusOverlay;
        overlay.deletedNodes = overlay.deletedNodes.filter(id => id !== nodeId);
        this.saveState();
        this.emit('hierarchy-changed', { action: 'restore', nodeId });
        this.emit('progress-changed');
    }

    moveNode(nodeId, newParentId) {
        const node = this.state.syllabusOverlay.customNodes[nodeId];
        if (!node) return;
        const oldParentId = node.parentId;
        node.parentId = newParentId;
        this.saveState();
        this.emit('hierarchy-changed', { action: 'move', nodeId, newParentId });

        if (window.undoManager) {
            window.undoManager.push({
                id: nodeId, type: 'node-move', description: `Move node`,
                timestamp: Date.now(),
                undoFn: () => { this.moveNode(nodeId, oldParentId); },
                redoFn: () => { this.moveNode(nodeId, newParentId); }
            });
        }
    }

    reorderChildren(parentId, orderedIds) {
        this.state.syllabusOverlay.nodeOrder[parentId] = orderedIds;
        this.saveState();
        this.emit('hierarchy-changed', { action: 'reorder', parentId });
    }

    getEffectiveSyllabus() {
        const base = JSON.parse(JSON.stringify(window.SYLLABUS_DATA || []));
        const overlay = this.state.syllabusOverlay || {};
        const deleted = new Set(overlay.deletedNodes || []);

        base.forEach(course => {
            // Apply renames
            if (overlay.renamedNodes[course.id]) {
                course.name = overlay.renamedNodes[course.id].name;
            }
            course.units = (course.units || []).filter(u => !deleted.has(u.id));
            course.units.forEach(unit => {
                if (overlay.renamedNodes[unit.id]) {
                    unit.title = overlay.renamedNodes[unit.id].name;
                }
                unit.topics = (unit.topics || []).filter(t => !deleted.has(t.id));
                unit.topics.forEach(topic => {
                    if (overlay.renamedNodes[topic.id]) {
                        topic.name = overlay.renamedNodes[topic.id].name;
                    }
                });
                // Add custom child topics
                Object.values(overlay.customNodes || {}).forEach(node => {
                    if (node.parentId === unit.id && node.type === 'topic' && !deleted.has(node.id)) {
                        unit.topics.push({ id: node.id, name: node.name, completed: false, confidence: 0, isCustom: true });
                    }
                });
                // Apply custom order
                if (overlay.nodeOrder[unit.id]) {
                    const order = overlay.nodeOrder[unit.id];
                    unit.topics.sort((a, b) => {
                        const ai = order.indexOf(a.id);
                        const bi = order.indexOf(b.id);
                        if (ai === -1 && bi === -1) return 0;
                        if (ai === -1) return 1;
                        if (bi === -1) return -1;
                        return ai - bi;
                    });
                }
            });
        });

        return base;
    }

    // ==================== REVISION SYSTEM ====================

    markRevised(topicId) {
        const tp = this.getTopicData(topicId);
        if (!this.state.topicProgress[topicId]) {
            this.state.topicProgress[topicId] = tp;
        }
        this.state.topicProgress[topicId].revisionCount = (tp.revisionCount || 0) + 1;
        this.state.topicProgress[topicId].lastRevision = Date.now();

        // Calculate next revision using spaced intervals
        const count = this.state.topicProgress[topicId].revisionCount;
        const intervalIdx = Math.min(count - 1, REVISION_INTERVALS.length - 1);
        const daysUntilNext = REVISION_INTERVALS[intervalIdx];
        this.state.topicProgress[topicId].nextRevision = Date.now() + (daysUntilNext * 24 * 60 * 60 * 1000);

        if (this.state.topicProgress[topicId].status === 'needs-revision') {
            this.state.topicProgress[topicId].status = 'completed';
        }

        this.saveState();
        this.emit('topic-updated', { topicId, data: this.state.topicProgress[topicId] });
    }

    scheduleRevision(topicId, date) {
        if (!this.state.topicProgress[topicId]) {
            this.state.topicProgress[topicId] = this.getTopicData(topicId);
        }
        this.state.topicProgress[topicId].nextRevision = new Date(date).getTime();
        this.saveState();
        this.emit('topic-updated', { topicId, data: this.state.topicProgress[topicId] });
    }

    getRevisionsDue() {
        const now = Date.now();
        const due = [];
        Object.entries(this.state.topicProgress).forEach(([id, tp]) => {
            if (tp.nextRevision && tp.nextRevision <= now) {
                due.push({ id, ...tp });
            }
        });
        due.sort((a, b) => a.nextRevision - b.nextRevision);
        return due;
    }

    // ==================== DAILY LOG ====================

    addDailyLog(log) {
        const dateStr = log.date || new Date().toISOString().split('T')[0];
        const existingIndex = this.state.dailyLogs.findIndex(l => l.date === dateStr);
        if (existingIndex >= 0) {
            this.state.dailyLogs[existingIndex] = { ...this.state.dailyLogs[existingIndex], ...log };
        } else {
            this.state.dailyLogs.push({
                date: dateStr, hoursStudied: 0, topicsCovered: [],
                focusScore: 0, reflection: '', mood: 'neutral', ...log
            });
        }
        this.state.dailyLogs.sort((a, b) => new Date(b.date) - new Date(a.date));
        this.updateStreak();
        if (log.focusScore === 10) this.unlockAchievement('perfect-focus');
        this.saveState();
        this.emit('log-added', log);
    }

    getTodayLog() {
        const todayStr = new Date().toISOString().split('T')[0];
        return this.state.dailyLogs.find(l => l.date === todayStr) || null;
    }

    getLogHistory(days) {
        const now = new Date();
        const pastDate = new Date(now.setDate(now.getDate() - days));
        return this.state.dailyLogs.filter(l => new Date(l.date) >= pastDate);
    }

    // ==================== STREAK ====================

    updateStreak() {
        const todayStr = new Date().toISOString().split('T')[0];
        const lastStudyDate = this.state.streak.lastStudyDate;
        if (lastStudyDate === todayStr) return;

        const today = new Date(todayStr); today.setHours(0, 0, 0, 0);
        if (lastStudyDate) {
            const last = new Date(lastStudyDate); last.setHours(0, 0, 0, 0);
            const diffDays = Math.ceil(Math.abs(today - last) / (1000 * 60 * 60 * 24));
            this.state.streak.current = diffDays === 1 ? this.state.streak.current + 1 : 1;
        } else {
            this.state.streak.current = 1;
        }

        this.state.streak.lastStudyDate = todayStr;
        if (this.state.streak.current > this.state.streak.longest) {
            this.state.streak.longest = this.state.streak.current;
        }
        this.saveState();
        this.emit('streak-updated', this.state.streak);
        this.checkAchievements();
    }

    getStreakInfo() {
        const todayStr = new Date().toISOString().split('T')[0];
        let isActive = false;
        if (this.state.streak.lastStudyDate) {
            const today = new Date(todayStr); today.setHours(0, 0, 0, 0);
            const last = new Date(this.state.streak.lastStudyDate); last.setHours(0, 0, 0, 0);
            isActive = Math.ceil(Math.abs(today - last) / (1000 * 60 * 60 * 24)) <= 1;
        }
        return { ...this.state.streak, isActive, displayCurrent: isActive ? this.state.streak.current : 0 };
    }

    // ==================== TIMER ====================

    addTimerMinutes(minutes) {
        this.state.totalTimerMinutes += minutes;
        const todayStr = new Date().toISOString().split('T')[0];
        const log = this.getTodayLog() || { date: todayStr, hoursStudied: 0 };
        log.hoursStudied += minutes / 60;
        this.addDailyLog(log);
        this.saveState();
        this.emit('timer-updated', this.state.totalTimerMinutes);
        this.checkAchievements();
        const h = new Date().getHours();
        if (h >= 0 && h < 4) this.unlockAchievement('night-owl');
        if (h >= 4 && h < 6) this.unlockAchievement('early-bird');
    }

    getTodayTimerMinutes() {
        const log = this.getTodayLog();
        return log ? (log.hoursStudied || 0) * 60 : 0;
    }

    // ==================== ACHIEVEMENTS ====================

    checkAchievements() {
        const topicsCompleted = Object.values(this.state.topicProgress).filter(t => t.completed).length;
        if (topicsCompleted >= 1) this.unlockAchievement('first-topic');

        const streak = this.state.streak.longest;
        if (streak >= 5) this.unlockAchievement('five-streak');
        if (streak >= 10) this.unlockAchievement('ten-streak');
        if (streak >= 30) this.unlockAchievement('thirty-streak');

        const progress = this.getOverallProgress();
        if (progress.percentage >= 50) this.unlockAchievement('half-way');
        if (progress.percentage === 100 && progress.total > 0) this.unlockAchievement('all-done');

        const totalHours = this.state.totalTimerMinutes / 60;
        if (totalHours >= 10) this.unlockAchievement('ten-hours');
        if (totalHours >= 50) this.unlockAchievement('fifty-hours');
        if (totalHours >= 100) this.unlockAchievement('hundred-hours');

        if (window.syllabus) {
            window.syllabus.courses.forEach(course => {
                const p = this.getCourseProgress(course.id);
                if (p.percentage === 100 && p.total > 0) this.unlockAchievement(`course-complete-${course.id}`);
            });
        }
    }

    unlockAchievement(id) {
        if (!this.state.achievements.includes(id)) {
            this.state.achievements.push(id);
            this.saveState();
            const achDef = ACHIEVEMENTS[id] || { title: 'Achievement Unlocked', description: 'Great job!' };
            this.emit('achievement-unlocked', { id, ...achDef });
        }
    }

    // ==================== EVENT SYSTEM ====================

    on(event, callback) {
        if (!this.listeners.has(event)) this.listeners.set(event, []);
        this.listeners.get(event).push(callback);
    }

    off(event, callback) {
        if (!this.listeners.has(event)) return;
        const cbs = this.listeners.get(event);
        const idx = cbs.indexOf(callback);
        if (idx !== -1) cbs.splice(idx, 1);
    }

    emit(event, data) {
        if (this.listeners.has(event)) {
            this.listeners.get(event).forEach(callback => {
                try { callback(data); } catch (e) { console.error(`[AppState] Error in event '${event}':`, e); }
            });
        }
    }

    // ==================== EXPORT / IMPORT ====================

    exportData() {
        const data = {
            state: this.state,
            content: this.loadContent(),
            exportedAt: new Date().toISOString(),
            version: STATE_VERSION
        };
        return JSON.stringify(data, null, 2);
    }

    importData(jsonString) {
        try {
            const parsed = JSON.parse(jsonString);
            // Support both old (flat state) and new (state+content) format
            if (parsed.state && parsed.content) {
                this.state = this.migrateState(this.mergeDeep(this.getDefaultState(), parsed.state));
                this._contentCache = parsed.content;
                this._contentDirty = true;
                this.saveContent();
            } else {
                this.state = this.migrateState(this.mergeDeep(this.getDefaultState(), parsed));
            }
            this.saveState();
            this.emit('data-imported', this.state);
            return true;
        } catch (e) {
            console.error('[AppState] Import failed:', e);
            return false;
        }
    }

    resetAll() {
        if (confirm('Are you sure you want to reset ALL data? This cannot be undone.')) {
            localStorage.removeItem(STORAGE_KEY);
            localStorage.removeItem(CONTENT_KEY);
            this.state = this.getDefaultState();
            this._contentCache = {};
            this._contentDirty = false;
            if (window.undoManager) window.undoManager.clear();
            this.emit('data-reset');
            return true;
        }
        return false;
    }
}

window.appState = new AppState();
