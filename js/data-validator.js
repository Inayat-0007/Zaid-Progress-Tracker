/**
 * Validator and Data Integrity Layer
 * Provides static methods to validate, sanitize, and ensure data integrity.
 * Exposed as window.Validator.
 */
const Validator = {
    /**
     * Checks if an ID is valid (alphanumeric, hyphens, underscores, max 64 chars).
     * @param {string} id
     * @returns {boolean}
     */
    isValidId(id) {
        if (typeof id !== 'string' || !id) return false;
        if (id.length > 64) return false;
        return /^[a-zA-Z0-9_-]+$/.test(id);
    },

    /**
     * Clamps a number between min and max.
     * @param {number} value
     * @param {number} min
     * @param {number} max
     * @returns {number}
     */
    clamp(value, min, max) {
        if (typeof value !== 'number' || isNaN(value)) return min;
        return Math.min(Math.max(value, min), max);
    },

    /**
     * Validates a specific topic field and returns the validated value or a default.
     * @param {string} field
     * @param {*} value
     * @returns {*}
     */
    validateTopicField(field, value) {
        switch (field) {
            case 'completed':
                return typeof value === 'boolean' ? value : false;
            case 'confidence':
            case 'understanding':
            case 'completionPct':
                return Math.round(Validator.clamp(Number(value), 0, 100));
            case 'status': {
                const validStatuses = ['not-started', 'learning', 'practicing', 'completed', 'mastered', 'needs-revision'];
                return validStatuses.includes(value) ? value : 'not-started';
            }
            case 'difficulty': {
                const validDiffs = [null, 'easy', 'medium', 'hard', 'expert'];
                return validDiffs.includes(value) ? value : null;
            }
            case 'priority': {
                const validPrios = [null, 'low', 'medium', 'high', 'critical'];
                return validPrios.includes(value) ? value : null;
            }
            case 'estimatedMin':
                return Math.round(Validator.clamp(Number(value), 0, 9999));
            case 'actualMin':
                return Math.round(Validator.clamp(Number(value), 0, 99999));
            case 'revisionCount':
                return Math.round(Validator.clamp(Number(value), 0, 9999));
            case 'lastRevision':
            case 'nextRevision':
                return Validator.isValidTimestamp(value) ? Number(value) : null;
            case 'lastUpdated':
                return Validator.isValidTimestamp(value) ? Number(value) : Date.now();
            default:
                return value; // For unknown fields, keep as is
        }
    },

    /**
     * Returns a clean default topic progress object.
     * @returns {Object}
     */
    getDefaultTopicProgress() {
        return {
            completed: false,
            confidence: 0,
            status: 'not-started',
            lastUpdated: Date.now(),
            completionPct: 0,
            understanding: 0,
            difficulty: null,
            priority: null,
            estimatedMin: 0,
            actualMin: 0,
            revisionCount: 0,
            lastRevision: null,
            nextRevision: null
        };
    },

    /**
     * Ensures all fields on a topic progress object are valid and present, without mutating.
     * @param {Object} topicObj
     * @returns {Object}
     */
    ensureTopicFields(topicObj) {
        const clean = Validator.getDefaultTopicProgress();
        if (!topicObj || typeof topicObj !== 'object') return clean;
        
        for (const key of Object.keys(clean)) {
            if (topicObj[key] !== undefined) {
                clean[key] = Validator.validateTopicField(key, topicObj[key]);
            }
        }
        return clean;
    },

    /**
     * Validates and fixes the entire state object.
     * @param {Object} state
     * @returns {Object} { valid, errors, warnings, state }
     */
    validateState(state) {
        const result = { valid: true, errors: [], warnings: [], state: {} };
        const fix = (msg) => { result.warnings.push(msg); result.valid = false; };
        const warn = (msg) => { result.warnings.push(msg); result.valid = false; };

        if (!state || typeof state !== 'object') {
            result.errors.push("State is not an object");
            result.valid = false;
            return result; // Cannot fix fundamentally bad state here
        }

        const fixed = { ...state };

        // 1. _version
        if (typeof fixed._version !== 'number') {
            fix("Missing or invalid _version, defaulting to 2");
            fixed._version = 2;
        }

        // 2. topicProgress
        if (!fixed.topicProgress || typeof fixed.topicProgress !== 'object') {
            fix("topicProgress missing or invalid, resetting");
            fixed.topicProgress = {};
        } else {
            const newProgress = {};
            for (const [id, val] of Object.entries(fixed.topicProgress)) {
                if (Validator.isValidId(id)) {
                    newProgress[id] = Validator.ensureTopicFields(val);
                } else {
                    warn(`Removed invalid topic id: ${id}`);
                }
            }
            fixed.topicProgress = newProgress;
        }

        // 3. dailyLogs
        if (!Array.isArray(fixed.dailyLogs)) {
            fix("dailyLogs is not an array, resetting");
            fixed.dailyLogs = [];
        } else {
            fixed.dailyLogs = fixed.dailyLogs.filter(log => {
                if (!log || typeof log !== 'object') return false;
                if (!Validator.isValidDate(log.date)) return false;
                
                log.hoursStudied = Validator.clamp(Number(log.hoursStudied), 0, 24);
                log.focusScore = Validator.clamp(Math.round(Number(log.focusScore)), 1, 10);
                if (typeof log.reflection !== 'string') log.reflection = "";
                return true;
            });
        }

        // 4. streak
        if (!fixed.streak || typeof fixed.streak !== 'object') {
            fix("streak missing or invalid, resetting");
            fixed.streak = { current: 0, longest: 0, lastStudyDate: null };
        } else {
            fixed.streak.current = Validator.clamp(Number(fixed.streak.current), 0, 99999);
            fixed.streak.longest = Validator.clamp(Number(fixed.streak.longest), 0, 99999);
        }

        // 5. trash
        if (!Array.isArray(fixed.trash)) {
            fix("trash is not an array, resetting");
            fixed.trash = [];
        } else {
            fixed.trash = fixed.trash.filter(t => t && typeof t === 'object' && Validator.isValidId(t.id));
        }

        // 6. syllabusOverlay
        if (!fixed.syllabusOverlay || typeof fixed.syllabusOverlay !== 'object') {
            fix("syllabusOverlay missing or invalid, resetting");
            fixed.syllabusOverlay = { customNodes: {}, renamedNodes: {}, deletedNodes: [], nodeOrder: {} };
        } else {
            if (typeof fixed.syllabusOverlay.customNodes !== 'object') fixed.syllabusOverlay.customNodes = {};
            if (typeof fixed.syllabusOverlay.renamedNodes !== 'object') fixed.syllabusOverlay.renamedNodes = {};
            if (!Array.isArray(fixed.syllabusOverlay.deletedNodes)) fixed.syllabusOverlay.deletedNodes = [];
            if (typeof fixed.syllabusOverlay.nodeOrder !== 'object') fixed.syllabusOverlay.nodeOrder = {};
        }

        result.state = fixed;
        return result;
    },

    /**
     * Sanitizes a string.
     * @param {string} str
     * @param {number} maxLength
     * @returns {string}
     */
    sanitizeString(str, maxLength = 10000) {
        if (typeof str !== 'string') return "";
        str = str.trim();
        if (str.length > maxLength) {
            return str.substring(0, maxLength);
        }
        return str;
    },

    /**
     * Validates a YYYY-MM-DD date string.
     * @param {string} dateStr
     * @returns {boolean}
     */
    isValidDate(dateStr) {
        if (typeof dateStr !== 'string') return false;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
        const d = new Date(dateStr);
        return !isNaN(d.getTime()) && dateStr === d.toISOString().split('T')[0];
    },

    /**
     * Validates if a value is a valid, reasonable timestamp (ms).
     * @param {*} ts
     * @returns {boolean}
     */
    isValidTimestamp(ts) {
        const val = Number(ts);
        if (!Number.isInteger(val)) return false;
        // ~2020 to ~2050 in milliseconds
        const minDate = 1577836800000;
        const maxDate = 2524608000000;
        return val >= minDate && val <= maxDate;
    },

    /**
     * Generates a unique ID.
     * @param {string} prefix
     * @returns {string}
     */
    generateId(prefix = 'id') {
        const time = Date.now();
        const rand = Math.random().toString(36).substring(2, 6);
        return `${Validator.sanitizeString(prefix, 20)}_${time}_${rand}`;
    }
};

window.Validator = Validator;
