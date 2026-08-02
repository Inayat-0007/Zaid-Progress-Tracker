// analytics-engine.js — Dynamic analytics computed on demand, never stored
// All methods are pure functions: read state → compute → return result. Zero writes.

class AnalyticsEngine {
    constructor(appState) {
        this.appState = appState;
    }

    _getSyllabus() {
        return window.SYLLABUS_DATA || [];
    }

    _getTopicProgress(id) {
        return this.appState.state.topicProgress[id] || null;
    }

    _getAllTopics() {
        const topics = [];
        const overlay = this.appState.state.syllabusOverlay || {};
        const deleted = new Set(overlay.deletedNodes || []);

        this._getSyllabus().forEach(course => {
            (course.units || []).forEach(unit => {
                (unit.topics || []).forEach(topic => {
                    if (!deleted.has(topic.id)) {
                        topics.push({ ...topic, courseId: course.id, unitId: unit.id, courseName: course.shortName, unitName: unit.name });
                    }
                });
            });
        });

        // Include custom nodes that are topics
        if (overlay.customNodes) {
            Object.values(overlay.customNodes).forEach(node => {
                if (node.type === 'topic' && !deleted.has(node.id)) {
                    topics.push({ id: node.id, name: node.name, courseId: node.courseId, unitId: node.parentId, courseName: '', unitName: '' });
                }
            });
        }

        return topics;
    }

    // === PROGRESS ===

    getOverallStats() {
        const topics = this._getAllTopics();
        let completed = 0, totalConf = 0, totalUnder = 0, confCount = 0;

        topics.forEach(t => {
            const tp = this._getTopicProgress(t.id);
            if (tp) {
                if (tp.completed) completed++;
                if (tp.confidence > 0) { totalConf += tp.confidence; confCount++; }
                if (tp.understanding > 0) { totalUnder += tp.understanding; confCount++; }
            }
        });

        const total = topics.length;
        return {
            completed, total,
            percentage: total === 0 ? 0 : Math.round((completed / total) * 100),
            avgConfidence: confCount === 0 ? 0 : Math.round(totalConf / confCount),
            avgUnderstanding: confCount === 0 ? 0 : Math.round(totalUnder / confCount)
        };
    }

    getCourseStats(courseId) {
        const course = this._getSyllabus().find(c => c.id === courseId);
        if (!course) return { completed: 0, total: 0, percentage: 0, avgConfidence: 0, avgUnderstanding: 0, units: [] };

        const deleted = new Set((this.appState.state.syllabusOverlay || {}).deletedNodes || []);
        let completed = 0, total = 0, totalConf = 0, confCount = 0;
        const units = [];

        (course.units || []).forEach(unit => {
            let uComp = 0, uTotal = 0;
            (unit.topics || []).forEach(topic => {
                if (deleted.has(topic.id)) return;
                uTotal++; total++;
                const tp = this._getTopicProgress(topic.id);
                if (tp) {
                    if (tp.completed) { uComp++; completed++; }
                    if (tp.confidence > 0) { totalConf += tp.confidence; confCount++; }
                }
            });
            units.push({ id: unit.id, name: unit.name, title: unit.title, completed: uComp, total: uTotal, percentage: uTotal === 0 ? 0 : Math.round((uComp / uTotal) * 100) });
        });

        return {
            completed, total,
            percentage: total === 0 ? 0 : Math.round((completed / total) * 100),
            avgConfidence: confCount === 0 ? 0 : Math.round(totalConf / confCount),
            avgUnderstanding: 0,
            units
        };
    }

    // === TOPIC ANALYSIS ===

    getWeakTopics(limit = 10) {
        const topics = this._getAllTopics();
        const weak = [];
        topics.forEach(t => {
            const tp = this._getTopicProgress(t.id);
            if (!tp || !tp.completed || tp.confidence < 40) {
                weak.push({
                    id: t.id, name: t.name, courseName: t.courseName, unitName: t.unitName,
                    confidence: tp ? tp.confidence : 0,
                    status: tp ? tp.status : 'not-started'
                });
            }
        });
        weak.sort((a, b) => a.confidence - b.confidence);
        return weak.slice(0, limit);
    }

    getStrongTopics(limit = 10) {
        const topics = this._getAllTopics();
        const strong = [];
        topics.forEach(t => {
            const tp = this._getTopicProgress(t.id);
            if (tp && tp.confidence >= 80) {
                strong.push({ id: t.id, name: t.name, courseName: t.courseName, confidence: tp.confidence, status: tp.status });
            }
        });
        strong.sort((a, b) => b.confidence - a.confidence);
        return strong.slice(0, limit);
    }

    getNeedsRevision() {
        const now = Date.now();
        const topics = this._getAllTopics();
        const due = [];
        topics.forEach(t => {
            const tp = this._getTopicProgress(t.id);
            if (tp && tp.nextRevision && tp.nextRevision <= now) {
                due.push({ id: t.id, name: t.name, courseName: t.courseName, nextRevision: tp.nextRevision, revisionCount: tp.revisionCount || 0 });
            }
        });
        due.sort((a, b) => a.nextRevision - b.nextRevision);
        return due;
    }

    getRecentlyRevised(days = 7) {
        const cutoff = Date.now() - (days * 24 * 60 * 60 * 1000);
        const topics = this._getAllTopics();
        const revised = [];
        topics.forEach(t => {
            const tp = this._getTopicProgress(t.id);
            if (tp && tp.lastRevision && tp.lastRevision >= cutoff) {
                revised.push({ id: t.id, name: t.name, lastRevision: tp.lastRevision, revisionCount: tp.revisionCount || 0 });
            }
        });
        revised.sort((a, b) => b.lastRevision - a.lastRevision);
        return revised;
    }

    getByDifficulty() {
        const counts = { easy: 0, medium: 0, hard: 0, expert: 0, unset: 0 };
        this._getAllTopics().forEach(t => {
            const tp = this._getTopicProgress(t.id);
            const d = tp?.difficulty;
            if (d && counts.hasOwnProperty(d)) counts[d]++;
            else counts.unset++;
        });
        return counts;
    }

    getByPriority() {
        const counts = { low: 0, medium: 0, high: 0, critical: 0, unset: 0 };
        this._getAllTopics().forEach(t => {
            const tp = this._getTopicProgress(t.id);
            const p = tp?.priority;
            if (p && counts.hasOwnProperty(p)) counts[p]++;
            else counts.unset++;
        });
        return counts;
    }

    getByStatus() {
        const counts = { 'not-started': 0, 'learning': 0, 'practicing': 0, 'completed': 0, 'mastered': 0, 'needs-revision': 0 };
        this._getAllTopics().forEach(t => {
            const tp = this._getTopicProgress(t.id);
            const s = tp?.status || 'not-started';
            if (counts.hasOwnProperty(s)) counts[s]++;
            else counts['not-started']++;
        });
        return counts;
    }

    // === STUDY PATTERNS ===

    getStudyHeatmap(days = 90) {
        const logs = this.appState.state.dailyLogs || [];
        const map = new Map();
        logs.forEach(log => { if (log.date) map.set(log.date, log); });

        const result = [];
        const now = new Date();
        for (let i = days - 1; i >= 0; i--) {
            const d = new Date(now);
            d.setDate(d.getDate() - i);
            const dateStr = d.toISOString().split('T')[0];
            const log = map.get(dateStr);
            result.push({
                date: dateStr,
                dayOfWeek: d.getDay(),
                hours: log ? (log.hoursStudied || 0) : 0,
                focusScore: log ? (log.focusScore || 0) : 0,
                hasData: !!log
            });
        }
        return result;
    }

    getStudyConsistency(days = 30) {
        const heatmap = this.getStudyHeatmap(days);
        const daysStudied = heatmap.filter(d => d.hours > 0).length;
        return {
            daysStudied,
            totalDays: days,
            percentage: Math.round((daysStudied / days) * 100)
        };
    }

    getWeeklyTrend(weeks = 8) {
        const heatmap = this.getStudyHeatmap(weeks * 7);
        const result = [];
        for (let w = 0; w < weeks; w++) {
            const start = w * 7;
            const weekDays = heatmap.slice(start, start + 7);
            const totalHours = weekDays.reduce((sum, d) => sum + d.hours, 0);
            const daysActive = weekDays.filter(d => d.hours > 0).length;
            const weekStart = weekDays[0]?.date || '';
            result.push({ weekStart, totalHours: Math.round(totalHours * 10) / 10, daysActive });
        }
        return result;
    }

    getDailyAverage(days = 30) {
        const heatmap = this.getStudyHeatmap(days);
        const daysWithData = heatmap.filter(d => d.hours > 0);
        if (daysWithData.length === 0) return 0;
        const total = daysWithData.reduce((sum, d) => sum + d.hours, 0);
        return Math.round((total / daysWithData.length) * 10) / 10;
    }

    // === GOALS ===

    getTodayProgress() {
        const todayLog = this.appState.getTodayLog();
        const goals = this.appState.state.dailyGoals;
        const hoursStudied = todayLog ? (todayLog.hoursStudied || 0) : 0;

        // Count topics completed today
        const today = new Date().toISOString().split('T')[0];
        let topicsDone = 0;
        Object.values(this.appState.state.topicProgress).forEach(tp => {
            if (tp.completed && tp.lastUpdated) {
                const d = new Date(tp.lastUpdated).toISOString().split('T')[0];
                if (d === today) topicsDone++;
            }
        });

        return {
            hoursStudied: Math.round(hoursStudied * 10) / 10,
            hoursTarget: goals.targetHours || 4,
            topicsDone,
            topicsTarget: goals.targetTopics || 5,
            onTrack: hoursStudied >= (goals.targetHours || 4)
        };
    }

    getWeeklyProgress() {
        const heatmap = this.getStudyHeatmap(7);
        const totalHours = heatmap.reduce((sum, d) => sum + d.hours, 0);
        const target = (this.appState.state.dailyGoals.targetHours || 4) * 7;
        return { hours: Math.round(totalHours * 10) / 10, target, percentage: target === 0 ? 0 : Math.round((totalHours / target) * 100) };
    }

    getMonthlyProgress() {
        const heatmap = this.getStudyHeatmap(30);
        const totalHours = heatmap.reduce((sum, d) => sum + d.hours, 0);
        const target = (this.appState.state.dailyGoals.targetHours || 4) * 30;
        return { hours: Math.round(totalHours * 10) / 10, target, percentage: target === 0 ? 0 : Math.round((totalHours / target) * 100) };
    }

    // === RECENT ACTIVITY ===

    getRecentActivity(limit = 10) {
        const activities = [];
        const content = this._getContentStore();

        // Recent topic updates
        Object.entries(this.appState.state.topicProgress).forEach(([id, tp]) => {
            if (tp.lastUpdated) {
                activities.push({ type: 'topic-update', id, name: this._findTopicName(id), timestamp: tp.lastUpdated, status: tp.status });
            }
        });

        // Recent comments
        if (content) {
            Object.entries(content).forEach(([topicId, data]) => {
                (data.comments || []).forEach(cmt => {
                    activities.push({ type: 'comment', id: cmt.id, topicId, name: this._findTopicName(topicId), timestamp: cmt.createdAt, text: cmt.text.substring(0, 60) });
                });
            });
        }

        // Recent daily logs
        (this.appState.state.dailyLogs || []).forEach(log => {
            if (log.date) {
                activities.push({ type: 'log', id: log.date, name: `Study Log - ${log.date}`, timestamp: new Date(log.date).getTime(), hours: log.hoursStudied });
            }
        });

        activities.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        return activities.slice(0, limit);
    }

    _getContentStore() {
        try {
            const raw = localStorage.getItem('zaid_tracker_content');
            return raw ? JSON.parse(raw) : null;
        } catch { return null; }
    }

    _findTopicName(topicId) {
        for (const course of this._getSyllabus()) {
            for (const unit of course.units || []) {
                for (const topic of unit.topics || []) {
                    if (topic.id === topicId) return topic.name;
                }
            }
        }
        return topicId;
    }
}

window.AnalyticsEngine = AnalyticsEngine;
