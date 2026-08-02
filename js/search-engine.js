// search-engine.js — Client-side full-text search across all content
// Searches: topics, courses, units, notes, memory, feedback, comments, reminders
// No external dependencies. No fabricated results. Returns only real matches.

class SearchEngine {
    constructor(appState) {
        this.appState = appState;
        this.index = [];
        this.buildIndex();

        // Rebuild index when data changes
        appState.on('topic-updated', () => this._scheduleRebuild());
        appState.on('progress-changed', () => this._scheduleRebuild());
        appState.on('data-imported', () => this.buildIndex());
        appState.on('data-reset', () => this.buildIndex());
        appState.on('item-restored', () => this._scheduleRebuild());
    }

    _scheduleRebuild() {
        if (this._rebuildTimer) return;
        this._rebuildTimer = setTimeout(() => {
            this._rebuildTimer = null;
            this.buildIndex();
        }, 1000);
    }

    // Build a flat search index from all data sources
    buildIndex() {
        this.index = [];
        const syllabus = window.SYLLABUS_DATA || [];

        // Index courses, units, topics
        syllabus.forEach(course => {
            this.index.push({
                type: 'course', id: course.id,
                title: course.name, subtitle: course.code,
                text: `${course.name} ${course.code} ${course.shortName}`.toLowerCase(),
                icon: course.icon
            });

            (course.units || []).forEach(unit => {
                this.index.push({
                    type: 'unit', id: unit.id, parentId: course.id,
                    title: `${unit.name}: ${unit.title}`,
                    subtitle: course.shortName,
                    text: `${unit.name} ${unit.title}`.toLowerCase(),
                    icon: '📖'
                });

                (unit.topics || []).forEach(topic => {
                    this.index.push({
                        type: 'topic', id: topic.id,
                        parentId: unit.id, courseId: course.id,
                        title: topic.name,
                        subtitle: `${course.shortName} › ${unit.name}`,
                        text: topic.name.toLowerCase(),
                        icon: '📝'
                    });
                });
            });
        });

        // Index custom nodes from overlay
        const overlay = this.appState.state.syllabusOverlay;
        if (overlay && overlay.customNodes) {
            Object.values(overlay.customNodes).forEach(node => {
                this.index.push({
                    type: 'custom-node', id: node.id, parentId: node.parentId,
                    title: node.name,
                    subtitle: `Custom ${node.type || 'node'}`,
                    text: (node.name || '').toLowerCase(),
                    icon: '📌'
                });
            });
        }

        // Index topic content (notes, memory, feedback, comments)
        const content = this._getContentStore();
        if (content) {
            Object.entries(content).forEach(([topicId, data]) => {
                if (data.notes) {
                    this.index.push({
                        type: 'note', id: topicId, parentId: topicId,
                        title: `Note in: ${this._getTopicName(topicId)}`,
                        subtitle: data.notes.substring(0, 80),
                        text: data.notes.toLowerCase(),
                        icon: '📓'
                    });
                }
                if (data.memory) {
                    this.index.push({
                        type: 'memory', id: topicId, parentId: topicId,
                        title: `Memory for: ${this._getTopicName(topicId)}`,
                        subtitle: data.memory.substring(0, 80),
                        text: data.memory.toLowerCase(),
                        icon: '🧠'
                    });
                }
                if (data.feedback) {
                    this.index.push({
                        type: 'feedback', id: topicId, parentId: topicId,
                        title: `Feedback on: ${this._getTopicName(topicId)}`,
                        subtitle: data.feedback.substring(0, 80),
                        text: data.feedback.toLowerCase(),
                        icon: '💬'
                    });
                }
                if (data.comments && data.comments.length) {
                    data.comments.forEach(cmt => {
                        this.index.push({
                            type: 'comment', id: cmt.id, parentId: topicId,
                            title: `Comment on: ${this._getTopicName(topicId)}`,
                            subtitle: cmt.text.substring(0, 80),
                            text: cmt.text.toLowerCase(),
                            icon: '💭',
                            timestamp: cmt.createdAt
                        });
                    });
                }
            });
        }

        // Index reminders
        (this.appState.state.reminders || []).forEach(rem => {
            this.index.push({
                type: 'reminder', id: rem.id,
                title: rem.label || 'Study Reminder',
                subtitle: `${rem.time} • ${rem.enabled ? 'Active' : 'Inactive'}`,
                text: (rem.label || '').toLowerCase(),
                icon: '🔔'
            });
        });
    }

    _getContentStore() {
        try {
            const raw = localStorage.getItem('zaid_tracker_content');
            return raw ? JSON.parse(raw) : null;
        } catch { return null; }
    }

    _getTopicName(topicId) {
        const syllabus = window.SYLLABUS_DATA || [];
        for (const course of syllabus) {
            for (const unit of course.units || []) {
                for (const topic of unit.topics || []) {
                    if (topic.id === topicId) return topic.name;
                }
            }
        }
        // Check overlay
        const overlay = this.appState.state.syllabusOverlay;
        if (overlay && overlay.customNodes && overlay.customNodes[topicId]) {
            return overlay.customNodes[topicId].name;
        }
        return topicId;
    }

    /**
     * Search across all indexed content.
     * Returns only real matches. Never fabricates results.
     * @param {string} query - Search text
     * @param {object} options - { type: string|null, limit: number }
     * @returns {Array} Sorted by relevance score (highest first)
     */
    search(query, options = {}) {
        if (!query || typeof query !== 'string') return [];

        const q = query.trim().toLowerCase();
        if (q.length < 1) return [];

        const limit = options.limit || 50;
        const typeFilter = options.type || null;
        const words = q.split(/\s+/).filter(w => w.length > 0);

        const results = [];

        for (const entry of this.index) {
            if (typeFilter && entry.type !== typeFilter) continue;

            let score = 0;
            const text = entry.text;
            const title = (entry.title || '').toLowerCase();

            // Exact full query match in title
            if (title === q) {
                score = 100;
            }
            // Title starts with query
            else if (title.startsWith(q)) {
                score = 80;
            }
            // Title contains query as substring
            else if (title.includes(q)) {
                score = 60;
            }
            // All words found in text
            else if (words.every(w => text.includes(w))) {
                score = 40;
            }
            // Some words found in text
            else {
                const matchedWords = words.filter(w => text.includes(w));
                if (matchedWords.length > 0) {
                    score = 20 * (matchedWords.length / words.length);
                }
            }

            if (score > 0) {
                // Highlight matched text
                let context = entry.subtitle || '';
                const matchStart = text.indexOf(q);
                if (matchStart >= 0 && entry.type !== 'course' && entry.type !== 'unit' && entry.type !== 'topic') {
                    const rawText = entry.type === 'note' ? (this._getContentStore()?.[entry.id]?.notes || '') :
                                    entry.type === 'memory' ? (this._getContentStore()?.[entry.id]?.memory || '') :
                                    entry.type === 'feedback' ? (this._getContentStore()?.[entry.id]?.feedback || '') : '';
                    if (rawText) {
                        const rStart = Math.max(0, rawText.toLowerCase().indexOf(q) - 30);
                        const rEnd = Math.min(rawText.length, rStart + q.length + 60);
                        context = (rStart > 0 ? '...' : '') + rawText.substring(rStart, rEnd) + (rEnd < rawText.length ? '...' : '');
                    }
                }

                results.push({
                    type: entry.type,
                    id: entry.id,
                    parentId: entry.parentId || null,
                    courseId: entry.courseId || null,
                    title: entry.title,
                    context: context,
                    icon: entry.icon,
                    score: score,
                    timestamp: entry.timestamp || null
                });
            }
        }

        // Sort by score descending, then title alphabetically
        results.sort((a, b) => b.score - a.score || (a.title || '').localeCompare(b.title || ''));

        return results.slice(0, limit);
    }

    /**
     * Get suggestions for autocomplete (top 8 topic names matching prefix)
     */
    getSuggestions(prefix, limit = 8) {
        if (!prefix || prefix.length < 2) return [];
        const q = prefix.toLowerCase();
        return this.index
            .filter(e => (e.type === 'topic' || e.type === 'custom-node') && e.text.startsWith(q))
            .slice(0, limit)
            .map(e => ({ id: e.id, name: e.title, type: e.type }));
    }
}

window.SearchEngine = SearchEngine;
