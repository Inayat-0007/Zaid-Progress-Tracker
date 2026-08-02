// app.js — Main Application Controller for PGDM Study Tracker v2
// Connects: syllabus-data, app-state, data-validator, undo-manager, trash-manager,
//           search-engine, analytics-engine, ai-service, timer, notifications, error-boundary

document.addEventListener('DOMContentLoaded', () => {
    'use strict';

    // ============================================================
    // 1. INITIALIZATION & BRIDGING
    // ============================================================

    if (!window.SYLLABUS_DATA || !window.appState) {
        console.error('CRITICAL: Core syllabus or state module missing!');
        return;
    }

    // Bridge: appState expects window.syllabus.courses
    window.syllabus = { courses: window.SYLLABUS_DATA };

    const appState = window.appState;

    // Bridge: AIService reads/writes appState.settings.geminiApiKey
    appState.settings = appState.settings || {};
    Object.defineProperty(appState.settings, 'geminiApiKey', {
        get() { return appState.state.aiSettings.apiKey; },
        set(val) { appState.state.aiSettings.apiKey = val; appState.saveState(); }
    });
    appState.save = () => appState.saveState();

    // Initialize Managers & Engines
    const timer = window.PomodoroTimer ? new window.PomodoroTimer(appState) : null;
    const aiService = window.AIService ? new window.AIService(appState) : null;
    const notifManager = window.NotificationManager ? new window.NotificationManager(appState) : null;
    const undoManager = window.UndoManager ? new window.UndoManager(appState) : null;
    const trashManager = window.TrashManager ? new window.TrashManager(appState) : null;
    const searchEngine = window.SearchEngine ? new window.SearchEngine(appState) : null;
    const analyticsEngine = window.AnalyticsEngine ? new window.AnalyticsEngine(appState) : null;

    // Expose on window for global access
    window.undoManager = undoManager;
    window.trashManager = trashManager;
    window.searchEngine = searchEngine;
    window.analyticsEngine = analyticsEngine;

    // UI Controller State
    let currentView = 'dashboard';
    let selectedCourseId = window.SYLLABUS_DATA[0]?.id;
    let selectedMood = '😊';
    let currentWorkspaceTopicId = null;
    let activeWorkspaceTab = 'details';
    let quizData = null;

    const ACHIEVEMENT_ICONS = {
        'first-topic': '🎯', 'five-streak': '🔥', 'ten-streak': '💪', 'thirty-streak': '👑',
        'half-way': '🏔️', 'all-done': '🎓', 'ten-hours': '📖', 'fifty-hours': '📚',
        'hundred-hours': '🏆', 'night-owl': '🦉', 'early-bird': '🌅', 'perfect-focus': '🧠'
    };

    // ============================================================
    // 2. GREETING & DATE
    // ============================================================

    function updateGreeting() {
        const now = new Date();
        const hour = now.getHours();
        let greeting = 'Good Morning';
        if (hour >= 12 && hour < 17) greeting = 'Good Afternoon';
        else if (hour >= 17) greeting = 'Good Evening';

        const name = appState.state.userSettings.name || 'Zaid';
        const el = document.getElementById('greeting-text');
        if (el) el.textContent = `${greeting}, ${name}`;

        const dateEl = document.getElementById('greeting-date');
        if (dateEl) dateEl.textContent = now.toLocaleDateString('en-IN', {
            weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
        });
    }

    // ============================================================
    // 3. TOAST SYSTEM
    // ============================================================

    function showToast(message, type = 'info') {
        const container = document.getElementById('toast-container');
        if (!container) return;

        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.innerHTML = `
            <span class="material-icons-round" style="font-size:1.2rem;">
                ${type === 'success' ? 'check_circle' : type === 'error' ? 'error' : type === 'warning' ? 'warning' : 'info'}
            </span>
            <span>${message}</span>
            <button onclick="this.parentElement.remove()" style="margin-left:auto; opacity:0.7; cursor:pointer; background:none; border:none; color:white;">&times;</button>
        `;
        container.appendChild(toast);

        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateX(100%)';
            setTimeout(() => toast.remove(), 300);
        }, 4000);
    }

    // ============================================================
    // 4. NAVIGATION & VIEW SWITCHING
    // ============================================================

    function switchView(viewId) {
        currentView = viewId;

        document.querySelectorAll('.nav-item').forEach(nav => {
            nav.classList.toggle('active', nav.getAttribute('data-view') === viewId);
        });

        document.querySelectorAll('.view-section').forEach(section => {
            section.classList.toggle('active', section.id === `view-${viewId}`);
        });

        renderCurrentView();
    }

    document.querySelectorAll('[data-view]').forEach(nav => {
        nav.addEventListener('click', (e) => {
            e.preventDefault();
            switchView(nav.getAttribute('data-view'));
        });
    });

    function renderCurrentView() {
        if (window.safeRender) {
            window.safeRender(() => {
                switch (currentView) {
                    case 'dashboard': renderDashboard(); break;
                    case 'syllabus': renderSyllabus(); break;
                    case 'timer': renderTimer(); break;
                    case 'study-log': renderStudyLog(); break;
                    case 'ai-assistant': renderAiAssistant(); break;
                    case 'reminders': renderReminders(); break;
                    case 'achievements': renderAchievements(); break;
                    case 'trash': renderTrashView(); break;
                    case 'settings': renderSettings(); break;
                }
            }, `view-${currentView}`);
        } else {
            // Direct call fallback
            switch (currentView) {
                case 'dashboard': renderDashboard(); break;
                case 'syllabus': renderSyllabus(); break;
                case 'timer': renderTimer(); break;
                case 'study-log': renderStudyLog(); break;
                case 'ai-assistant': renderAiAssistant(); break;
                case 'reminders': renderReminders(); break;
                case 'achievements': renderAchievements(); break;
                case 'trash': renderTrashView(); break;
                case 'settings': renderSettings(); break;
            }
        }
    }

    // ============================================================
    // 5. SVG PROGRESS RING HELPER
    // ============================================================

    function createProgressRing(size, percentage, color, strokeWidth = 6) {
        const r = (size / 2) - strokeWidth;
        const circ = 2 * Math.PI * r;
        const offset = circ - (percentage / 100) * circ;
        return `
            <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
                <circle cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="${strokeWidth}"/>
                <circle cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="${color}" stroke-width="${strokeWidth}"
                    stroke-linecap="round" stroke-dasharray="${circ}" stroke-dashoffset="${offset}"
                    transform="rotate(-90 ${size/2} ${size/2})" style="transition: stroke-dashoffset 1s ease-out;"/>
            </svg>
        `;
    }

    // ============================================================
    // 6. VIEW RENDERERS
    // ============================================================

    // --- 6.1 DASHBOARD ---
    function renderDashboard() {
        const stats = analyticsEngine ? analyticsEngine.getOverallStats() : appState.getOverallProgress();
        const streak = appState.getStreakInfo();
        const todayMins = appState.getTodayTimerMinutes();
        const todayHrs = Math.floor(todayMins / 60);
        const todayRemMins = Math.round(todayMins % 60);

        // Stat Cards
        const setEl = (id, val) => { const e = document.getElementById(id); if (e) e.textContent = val; };
        setEl('stat-progress', `${stats.percentage}%`);
        setEl('stat-streak', `${streak.displayCurrent} days`);
        setEl('stat-streak-best', `Best: ${streak.longest} days`);
        setEl('stat-hours', `${todayHrs}h ${todayRemMins}m`);
        setEl('stat-target-hours', appState.state.dailyGoals.targetHours);
        setEl('stat-topics', `${stats.completed} / ${stats.total}`);
        setEl('stat-topics-remaining', `${stats.total - stats.completed} remaining`);

        const progBar = document.getElementById('stat-progress-bar');
        if (progBar) progBar.style.width = `${stats.percentage}%`;

        updateTopbarProgress();

        // Exam countdown
        renderExamCountdown();

        // Weak topics widget
        renderWeakTopicsWidget();

        // Revision due widget
        renderRevisionDueWidget();

        // Recent activity widget
        renderRecentActivityWidget();

        // Weekly goal progress
        renderWeeklyGoalWidget();

        // Study heatmap grid
        renderStudyHeatmap();

        // Course cards
        renderCourseCards();
    }

    function updateTopbarProgress() {
        const stats = analyticsEngine ? analyticsEngine.getOverallStats() : appState.getOverallProgress();
        const streak = appState.getStreakInfo();
        const topProgText = document.getElementById('overall-progress-text');
        const topProgBar = document.getElementById('overall-progress-bar');
        const streakCount = document.getElementById('streak-count');
        if (topProgText) topProgText.textContent = `${stats.percentage}%`;
        if (topProgBar) topProgBar.style.width = `${stats.percentage}%`;
        if (streakCount) streakCount.textContent = streak.displayCurrent;
    }

    function renderExamCountdown() {
        const el = document.getElementById('exam-countdown');
        if (!el || !notifManager) return;
        const countdown = notifManager.getExamCountdown();
        if (!countdown) { el.style.display = 'none'; return; }
        el.style.display = 'flex';
        const blocksEl = document.getElementById('countdown-blocks');
        if (blocksEl) {
            blocksEl.innerHTML = `
                <div class="time-block"><div class="time-value">${countdown.days}</div><div class="caption">Days</div></div>
                <div class="time-block"><div class="time-value">${countdown.hours}</div><div class="caption">Hours</div></div>
                <div class="time-block"><div class="time-value">${countdown.minutes}</div><div class="caption">Min</div></div>
            `;
        }
        const paceEl = document.getElementById('pace-text');
        if (paceEl) paceEl.textContent = `${countdown.pacePerDay} topics/day needed`;
    }

    function renderWeakTopicsWidget() {
        const container = document.getElementById('weak-topics-list');
        if (!container || !analyticsEngine) return;
        const weak = analyticsEngine.getWeakTopics(5);
        if (!weak.length) {
            container.innerHTML = '<div class="caption" style="padding:0.5rem;">🎉 No weak topics identified yet!</div>';
            return;
        }
        container.innerHTML = weak.map(t => `
            <div style="display:flex; justify-between; align-items:center; padding:6px 10px; background:rgba(255,255,255,0.03); border-radius:8px;">
                <div style="flex:1; overflow:hidden;">
                    <div style="font-size:0.85rem; font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${t.name}</div>
                    <div class="caption">${t.courseName} • Confidence: ${t.confidence}%</div>
                </div>
                <button class="btn-primary" style="padding:4px 10px; font-size:0.75rem;" onclick="window.openTopicWorkspace('${t.id}')">Study</button>
            </div>
        `).join('');
    }

    function renderRevisionDueWidget() {
        const container = document.getElementById('revision-due-list');
        if (!container || !analyticsEngine) return;
        const due = analyticsEngine.getNeedsRevision();
        if (!due.length) {
            container.innerHTML = '<div class="caption" style="padding:0.5rem;">✅ No revisions due today. Great job!</div>';
            return;
        }
        container.innerHTML = due.slice(0, 5).map(t => `
            <div style="display:flex; justify-between; align-items:center; padding:6px 10px; background:rgba(255,87,34,0.1); border-left:3px solid hsl(15,90%,65%); border-radius:8px;">
                <div style="flex:1; overflow:hidden;">
                    <div style="font-size:0.85rem; font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${t.name}</div>
                    <div class="caption">Revised ${t.revisionCount}x</div>
                </div>
                <button class="btn-primary" style="padding:4px 10px; font-size:0.75rem; background:hsl(15,90%,55%);" onclick="window.appState.markRevised('${t.id}')">Mark Done</button>
            </div>
        `).join('');
    }

    function renderRecentActivityWidget() {
        const container = document.getElementById('recent-activity-list');
        if (!container || !analyticsEngine) return;
        const activities = analyticsEngine.getRecentActivity(5);
        if (!activities.length) {
            container.innerHTML = '<div class="caption" style="padding:0.5rem;">No recent activity logged.</div>';
            return;
        }
        container.innerHTML = activities.map(act => {
            const dateStr = act.timestamp ? new Date(act.timestamp).toLocaleDateString() : '';
            return `
                <div style="display:flex; align-items:center; gap:0.5rem; padding:6px 10px; background:rgba(255,255,255,0.03); border-radius:8px;">
                    <span style="font-size:1rem;">${act.type === 'comment' ? '💬' : act.type === 'log' ? '📝' : '✅'}</span>
                    <div style="flex:1; overflow:hidden;">
                        <div style="font-size:0.85rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${act.name}</div>
                        <div class="caption">${dateStr}</div>
                    </div>
                </div>
            `;
        }).join('');
    }

    function renderWeeklyGoalWidget() {
        const container = document.getElementById('weekly-goal-progress');
        if (!container || !analyticsEngine) return;
        const today = analyticsEngine.getTodayProgress();
        const weekly = analyticsEngine.getWeeklyProgress();
        container.innerHTML = `
            <div style="margin-bottom:1rem;">
                <div style="display:flex; justify-between; font-size:0.85rem; margin-bottom:4px;">
                    <span>Today's Target</span>
                    <span>${today.hoursStudied}h / ${today.hoursTarget}h</span>
                </div>
                <div class="progress-bar-container"><div class="progress-bar" style="width:${Math.min(100, Math.round((today.hoursStudied/today.hoursTarget)*100))}%"></div></div>
            </div>
            <div>
                <div style="display:flex; justify-between; font-size:0.85rem; margin-bottom:4px;">
                    <span>Weekly Target</span>
                    <span>${weekly.hours}h / ${weekly.target}h (${weekly.percentage}%)</span>
                </div>
                <div class="progress-bar-container"><div class="progress-bar" style="width:${Math.min(100, weekly.percentage)}%; background:linear-gradient(90deg, hsl(185,90%,55%), hsl(145,65%,50%));"></div></div>
            </div>
        `;
    }

    function renderStudyHeatmap() {
        const container = document.getElementById('study-heatmap-grid');
        if (!container || !analyticsEngine) return;
        const heatmap = analyticsEngine.getStudyHeatmap(91); // 13 weeks
        container.innerHTML = heatmap.map(d => {
            const level = d.hours >= 4 ? 4 : d.hours >= 2.5 ? 3 : d.hours >= 1 ? 2 : d.hours > 0 ? 1 : 0;
            return `<div class="heatmap-cell level-${level}" title="${d.date}: ${d.hours}h studied"></div>`;
        }).join('');
    }

    function renderCourseCards() {
        const grid = document.getElementById('course-cards-grid');
        if (!grid) return;
        const courses = appState.getEffectiveSyllabus();

        grid.innerHTML = courses.map(course => {
            const prog = appState.getCourseProgress(course.id);
            const stats = analyticsEngine ? analyticsEngine.getCourseStats(course.id) : { avgConfidence: 0 };
            return `
                <div class="course-card" style="border-top: 3px solid ${course.color}; cursor:pointer;">
                    <div style="display:flex; align-items:center; gap:1rem;">
                        <div style="position:relative; width:64px; height:64px; flex-shrink:0;">
                            ${createProgressRing(64, prog.percentage, course.color, 5)}
                            <div style="position:absolute; inset:0; display:flex; align-items:center; justify-content:center; font-size:0.75rem; font-weight:700;">${prog.percentage}%</div>
                        </div>
                        <div>
                            <div style="font-size:1.5rem;">${course.icon}</div>
                            <div class="heading-4" style="font-size:0.95rem;">${course.shortName}</div>
                            <div class="caption">${course.code} • Avg Conf: ${stats.avgConfidence}%</div>
                        </div>
                    </div>
                    <div class="progress-bar-container" style="margin-top:auto;">
                        <div class="progress-bar" style="width:${prog.percentage}%; background: linear-gradient(90deg, ${course.color}, ${course.color}88);"></div>
                    </div>
                    <div class="caption">${prog.completed} / ${prog.total} topics</div>
                </div>
            `;
        }).join('');

        grid.querySelectorAll('.course-card').forEach((card, i) => {
            card.onclick = () => {
                selectedCourseId = window.SYLLABUS_DATA[i].id;
                switchView('syllabus');
            };
        });
    }

    // --- 6.2 SYLLABUS ---
    function renderSyllabus() {
        renderCourseTabs();
        renderSyllabusTree();
    }

    function renderCourseTabs() {
        const container = document.getElementById('course-tabs');
        if (!container) return;
        const courses = appState.getEffectiveSyllabus();

        container.innerHTML = courses.map(course => {
            const isActive = course.id === selectedCourseId;
            return `<button class="preset-pill ${isActive ? 'active' : ''}" data-course-id="${course.id}" style="${isActive ? `background:${course.color}; color:white;` : ''}">${course.shortName}</button>`;
        }).join('');

        container.querySelectorAll('[data-course-id]').forEach(btn => {
            btn.addEventListener('click', () => {
                selectedCourseId = btn.dataset.courseId;
                renderSyllabus();
            });
        });
    }

    function renderSyllabusTree() {
        const container = document.getElementById('syllabus-tree-container');
        if (!container) return;
        const courses = appState.getEffectiveSyllabus();
        const course = courses.find(c => c.id === selectedCourseId);
        if (!course) return;

        let html = `
            <div style="margin-bottom:1.5rem; display:flex; justify-between; align-items:center;">
                <div>
                    <div class="heading-3" style="display:flex; align-items:center; gap:0.5rem;">
                        <span style="font-size:1.5rem;">${course.icon}</span>
                        ${course.name}
                    </div>
                    <div class="caption" style="margin-top:0.25rem;">${course.code} • ${course.credits} Credits</div>
                </div>
            </div>
        `;

        (course.units || []).forEach(unit => {
            const uProg = appState.getUnitProgress(course.id, unit.id);
            html += `
                <div style="margin-bottom:1rem;">
                    <div class="unit-header expanded" data-unit="${unit.id}">
                        <div style="display:flex; align-items:center; gap:0.75rem;">
                            <span class="material-icons-round chevron" style="font-size:1.2rem;">chevron_right</span>
                            <div>
                                <div style="font-weight:600;">${unit.name}: ${unit.title}</div>
                                <div class="progress-bar-container" style="width:200px; margin-top:4px;">
                                    <div class="progress-bar" style="width:${uProg.percentage}%;"></div>
                                </div>
                            </div>
                        </div>
                        <div style="display:flex; align-items:center; gap:0.5rem;">
                            <span class="status-badge ${uProg.percentage === 100 ? 'status-completed' : uProg.percentage > 0 ? 'status-learning' : 'status-not-started'}">${uProg.completed}/${uProg.total}</span>
                        </div>
                    </div>
                    <div class="topic-list" data-unit-topics="${unit.id}">
            `;

            (unit.topics || []).forEach(topic => {
                const tp = appState.getTopicData(topic.id);
                const isCompleted = tp.completed;
                const statusClass = `status-${tp.status || 'not-started'}`;

                let starsHtml = '';
                const starLevel = Math.round(tp.confidence / 20);
                for (let i = 1; i <= 5; i++) {
                    starsHtml += `<span class="conf-star" data-topic-id="${topic.id}" data-level="${i * 20}" style="cursor:pointer; font-size:1rem; color:${i <= starLevel ? 'hsl(45,90%,55%)' : 'rgba(255,255,255,0.15)'};">★</span>`;
                }

                html += `
                    <div class="topic-item" data-topic-id="${topic.id}">
                        <input type="checkbox" class="topic-cb" data-topic-id="${topic.id}" ${isCompleted ? 'checked' : ''} style="width:18px; height:18px; accent-color:hsl(265,90%,65%); cursor:pointer;">
                        <span class="topic-title" data-topic-id="${topic.id}" style="flex:1; cursor:pointer; ${isCompleted ? 'text-decoration:line-through; opacity:0.6;' : ''}">${topic.name}</span>
                        
                        ${tp.nextRevision && tp.nextRevision <= Date.now() ? '<span class="status-badge status-needs-revision" title="Revision due!">📝 Due</span>' : ''}
                        <span class="status-badge ${statusClass}">${tp.status}</span>
                        <div class="confidence-stars">${starsHtml}</div>

                        <!-- Node Inline Actions -->
                        <div class="node-actions">
                            <button class="icon-button" style="width:28px; height:28px;" onclick="window.openTopicWorkspace('${topic.id}')" title="Edit Workspace"><span class="material-icons-round" style="font-size:0.9rem;">edit</span></button>
                            <button class="icon-button" style="width:28px; height:28px;" onclick="window.appState.deleteNode('${topic.id}')" title="Delete"><span class="material-icons-round" style="font-size:0.9rem; color:hsl(0,85%,60%);">delete</span></button>
                        </div>
                    </div>
                `;
            });

            html += `</div></div>`;
        });

        container.innerHTML = html;

        // Tree Event Delegation
        container.addEventListener('change', (e) => {
            if (e.target.classList.contains('topic-cb')) {
                appState.toggleTopicComplete(e.target.dataset.topicId);
                renderSyllabusTree();
                updateTopbarProgress();
            }
        });

        container.addEventListener('click', (e) => {
            const star = e.target.closest('.conf-star');
            if (star) {
                appState.setTopicConfidence(star.dataset.topicId, parseInt(star.dataset.level));
                renderSyllabusTree();
                return;
            }

            const title = e.target.closest('.topic-title');
            if (title) {
                openTopicWorkspace(title.dataset.topicId);
                return;
            }

            const unitHeader = e.target.closest('.unit-header');
            if (unitHeader) {
                unitHeader.classList.toggle('expanded');
                const topicList = unitHeader.nextElementSibling;
                if (topicList) topicList.style.display = unitHeader.classList.contains('expanded') ? '' : 'none';
                return;
            }
        });
    }

    // Add Topic Button
    document.getElementById('btn-add-topic')?.addEventListener('click', () => {
        const name = prompt('Enter new topic name:');
        if (!name || !name.trim()) return;
        const courses = appState.getEffectiveSyllabus();
        const course = courses.find(c => c.id === selectedCourseId) || courses[0];
        const unitId = course.units[0]?.id;
        if (unitId) {
            appState.addCustomNode(unitId, name.trim(), 'topic');
            showToast(`Added topic: "${name}"`, 'success');
            renderSyllabusTree();
        }
    });

    // --- 6.3 TOPIC WORKSPACE MODAL ---

    function openTopicWorkspace(topicId) {
        currentWorkspaceTopicId = topicId;
        const tp = appState.getTopicData(topicId);
        const content = appState.getTopicContent(topicId);
        const modal = document.getElementById('topic-workspace-modal');
        if (!modal) return;

        // Name
        const nameEl = document.getElementById('workspace-topic-name');
        if (nameEl) nameEl.textContent = searchEngine ? searchEngine._getTopicName(topicId) : topicId;

        // Form fields pre-fill
        const setVal = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
        const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };

        setVal('ws-status', tp.status || 'not-started');
        setVal('ws-difficulty', tp.difficulty || '');
        setVal('ws-priority', tp.priority || '');
        setVal('ws-completion', tp.completionPct || (tp.completed ? 100 : 0));
        setTxt('ws-completion-val', tp.completionPct || (tp.completed ? 100 : 0));

        setVal('ws-confidence', tp.confidence || 0);
        setTxt('ws-confidence-val', tp.confidence || 0);

        setVal('ws-understanding', tp.understanding || 0);
        setTxt('ws-understanding-val', tp.understanding || 0);

        setVal('ws-estimated-time', tp.estimatedMin || 0);
        setVal('ws-actual-time', tp.actualMin || 0);

        setTxt('ws-revision-count', tp.revisionCount || 0);
        setTxt('ws-last-revision', tp.lastRevision ? new Date(tp.lastRevision).toLocaleDateString() : 'Never');
        setTxt('ws-next-revision', tp.nextRevision ? new Date(tp.nextRevision).toLocaleDateString() : 'Not scheduled');

        // Editors
        setVal('ws-notes-editor', content.notes || '');
        setVal('ws-memory-editor', content.memory || '');
        setVal('ws-feedback-editor', content.feedback || '');

        // Comments timeline
        renderWorkspaceComments(content.comments || []);

        // Show modal
        modal.classList.add('active');
    }
    window.openTopicWorkspace = openTopicWorkspace;

    // Workspace Sliders Live Display
    ['ws-completion', 'ws-confidence', 'ws-understanding'].forEach(id => {
        document.getElementById(id)?.addEventListener('input', (e) => {
            const valEl = document.getElementById(`${id}-val`);
            if (valEl) valEl.textContent = e.target.value;
        });
    });

    // Workspace Tabs
    document.querySelectorAll('.workspace-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            activeWorkspaceTab = tab.dataset.tab;
            document.querySelectorAll('.workspace-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');

            document.querySelectorAll('.workspace-panel').forEach(p => {
                p.style.display = p.id === `tab-${activeWorkspaceTab}` ? 'block' : 'none';
            });
        });
    });

    // Save Workspace
    document.getElementById('btn-save-workspace')?.addEventListener('click', () => {
        if (!currentWorkspaceTopicId) return;
        const tId = currentWorkspaceTopicId;

        // Save progress fields
        const status = document.getElementById('ws-status')?.value;
        const diff = document.getElementById('ws-difficulty')?.value || null;
        const prio = document.getElementById('ws-priority')?.value || null;
        const compPct = parseInt(document.getElementById('ws-completion')?.value) || 0;
        const conf = parseInt(document.getElementById('ws-confidence')?.value) || 0;
        const under = parseInt(document.getElementById('ws-understanding')?.value) || 0;
        const estTime = parseInt(document.getElementById('ws-estimated-time')?.value) || 0;
        const actTime = parseInt(document.getElementById('ws-actual-time')?.value) || 0;

        appState.setTopicField(tId, 'status', status);
        appState.setTopicField(tId, 'difficulty', diff);
        appState.setTopicField(tId, 'priority', prio);
        appState.setTopicField(tId, 'completionPct', compPct);
        appState.setTopicField(tId, 'confidence', conf);
        appState.setTopicField(tId, 'understanding', under);
        appState.setTopicField(tId, 'estimatedMin', estTime);
        appState.setTopicField(tId, 'actualMin', actTime);

        // Save content
        const notes = document.getElementById('ws-notes-editor')?.value || '';
        const memory = document.getElementById('ws-memory-editor')?.value || '';
        const feedback = document.getElementById('ws-feedback-editor')?.value || '';

        appState.setTopicContent(tId, 'notes', notes);
        appState.setTopicContent(tId, 'memory', memory);
        appState.setTopicContent(tId, 'feedback', feedback);

        showToast('Workspace saved! 💾', 'success');
        document.getElementById('topic-workspace-modal')?.classList.remove('active');
        renderCurrentView();
    });

    document.getElementById('btn-close-workspace')?.addEventListener('click', () => {
        document.getElementById('topic-workspace-modal')?.classList.remove('active');
    });

    // Mark Revised Button inside Workspace
    document.getElementById('btn-mark-revised')?.addEventListener('click', () => {
        if (!currentWorkspaceTopicId) return;
        appState.markRevised(currentWorkspaceTopicId);
        const tp = appState.getTopicData(currentWorkspaceTopicId);
        document.getElementById('ws-revision-count').textContent = tp.revisionCount || 0;
        document.getElementById('ws-last-revision').textContent = new Date(tp.lastRevision).toLocaleDateString();
        document.getElementById('ws-next-revision').textContent = new Date(tp.nextRevision).toLocaleDateString();
        showToast('Marked revised! 📝', 'success');
    });

    // Workspace Comments
    function renderWorkspaceComments(comments) {
        const container = document.getElementById('ws-comments-timeline');
        if (!container) return;
        if (!comments.length) {
            container.innerHTML = '<div class="caption">No comments yet.</div>';
            return;
        }
        container.innerHTML = comments.map(c => `
            <div class="comment-entry">
                <div style="display:flex; justify-between;">
                    <span class="comment-date">${new Date(c.createdAt).toLocaleString()}</span>
                    <button style="background:none; border:none; color:hsl(0,85%,60%); cursor:pointer; font-size:0.8rem;" onclick="window.deleteComment('${c.id}')">&times;</button>
                </div>
                <div class="comment-text">${c.text}</div>
            </div>
        `).join('');
    }

    document.getElementById('btn-add-comment')?.addEventListener('click', () => {
        if (!currentWorkspaceTopicId) return;
        const input = document.getElementById('ws-comment-input');
        const text = input?.value?.trim();
        if (text) {
            appState.addComment(currentWorkspaceTopicId, text);
            input.value = '';
            const content = appState.getTopicContent(currentWorkspaceTopicId);
            renderWorkspaceComments(content.comments);
        }
    });

    window.deleteComment = (commentId) => {
        if (!currentWorkspaceTopicId) return;
        appState.deleteComment(currentWorkspaceTopicId, commentId);
        const content = appState.getTopicContent(currentWorkspaceTopicId);
        renderWorkspaceComments(content.comments);
    };

    // --- 6.4 TRASH VIEW ---
    function renderTrashView() {
        const container = document.getElementById('trash-items-container');
        const countEl = document.getElementById('trash-count');
        if (!container || !trashManager) return;

        const items = trashManager.getItems();
        if (countEl) countEl.textContent = `${items.length} deleted items (auto-purged after 30 days)`;

        if (!items.length) {
            container.innerHTML = '<div class="empty-state"><div class="empty-icon">🗑️</div><div>Trash is empty.</div><div class="caption">Deleted topics and nodes will appear here for 30 days.</div></div>';
            return;
        }

        container.innerHTML = items.map(item => `
            <div class="trash-item">
                <div class="trash-info">
                    <div style="font-weight:600;">${item.name || item.originalId}</div>
                    <div class="caption">Type: ${item.type} • Deleted: ${new Date(item.deletedAt).toLocaleString()}</div>
                </div>
                <div class="trash-actions">
                    <button class="btn-primary" style="padding:6px 12px; font-size:0.85rem;" onclick="window.restoreTrashItem('${item.id}')">Restore</button>
                    <button class="btn-danger" style="padding:6px 12px; font-size:0.85rem;" onclick="window.permDeleteTrashItem('${item.id}')">Delete Permanently</button>
                </div>
            </div>
        `).join('');
    }

    window.restoreTrashItem = (trashId) => {
        if (!trashManager) return;
        const restored = trashManager.restore(trashId);
        if (restored) {
            if (restored.type === 'topic' || restored.type === 'node') {
                appState.restoreNode(restored.originalId);
            }
            showToast('Item restored! ♻️', 'success');
            renderTrashView();
        }
    };

    window.permDeleteTrashItem = (trashId) => {
        if (!trashManager) return;
        trashManager.permanentDelete(trashId);
        showToast('Item permanently deleted.', 'info');
        renderTrashView();
    };

    document.getElementById('btn-empty-trash')?.addEventListener('click', () => {
        if (trashManager && confirm('Permanently delete all items in trash?')) {
            trashManager.emptyTrash();
            renderTrashView();
        }
    });

    // --- 6.5 TIMER, STUDY LOG, AI, REMINDERS, ACHIEVEMENTS, SETTINGS ---

    function renderTimer() {
        if (timer) updateTimerDisplay(timer.remaining);
        updateTimerSessions();
    }

    function updateTimerDisplay(remaining) {
        const display = document.getElementById('timer-display');
        if (display && timer) display.textContent = timer.formatTime(remaining);
        const ring = document.getElementById('timer-ring');
        if (ring && timer) {
            const circ = 2 * Math.PI * 110;
            ring.setAttribute('stroke-dashoffset', circ - (timer.getProgress() * circ));
        }
        const status = document.getElementById('timer-status');
        if (status && timer) {
            status.textContent = timer.isBreak ? '☕ Break time' : timer.isRunning ? '🧠 Focus mode active' : timer.isPaused ? '⏸️ Paused' : 'Ready to focus';
        }
    }

    function updateTimerSessions() {
        const sessEl = document.getElementById('timer-sessions');
        if (sessEl && timer) sessEl.textContent = timer.sessionsCompleted;
        const todayEl = document.getElementById('timer-today');
        if (todayEl) {
            const mins = appState.getTodayTimerMinutes();
            todayEl.textContent = `${Math.floor(mins / 60)}h ${Math.round(mins % 60)}m`;
        }
    }

    if (timer) {
        timer.onTick = (remaining) => updateTimerDisplay(remaining);
        timer.onComplete = (type) => {
            showToast(type === 'study' ? '✅ Focus session complete! Time for a break.' : '☕ Break over! Ready for another round?', 'success');
            updateTimerSessions();
            updateTopbarProgress();
        };
        timer.onStateChange = (state) => {
            const playBtn = document.getElementById('btn-timer-play');
            if (playBtn) {
                const icon = playBtn.querySelector('.material-icons-round');
                if (icon) icon.textContent = state.isRunning ? 'pause' : 'play_arrow';
            }
        };
    }

    document.getElementById('btn-timer-play')?.addEventListener('click', () => {
        if (!timer) return;
        if (timer.isRunning) timer.pause();
        else if (timer.isPaused) timer.resume();
        else timer.start();
    });

    document.getElementById('btn-timer-reset')?.addEventListener('click', () => {
        if (timer) { timer.reset(); updateTimerDisplay(timer.remaining); }
    });

    document.getElementById('btn-timer-stop')?.addEventListener('click', () => {
        if (timer) { timer.stop(); updateTimerDisplay(timer.remaining); updateTimerSessions(); showToast('Timer stopped. Time logged!', 'info'); }
    });

    document.querySelectorAll('[data-preset]').forEach(btn => {
        btn.addEventListener('click', () => {
            if (!timer) return;
            timer.setPreset(btn.dataset.preset);
            updateTimerDisplay(timer.remaining);
            document.querySelectorAll('[data-preset]').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
        });
    });

    function renderStudyLog() {
        renderLogHistory();
        const todayLog = appState.getTodayLog();
        if (todayLog) {
            const hoursInput = document.getElementById('log-hours');
            const focusInput = document.getElementById('log-focus');
            const reflectInput = document.getElementById('log-reflection');
            if (hoursInput) hoursInput.value = todayLog.hoursStudied || 0;
            if (focusInput) { focusInput.value = todayLog.focusScore || 5; }
            if (reflectInput) reflectInput.value = todayLog.reflection || '';
        }
    }

    function renderLogHistory() {
        const container = document.getElementById('log-history-container');
        if (!container) return;
        const logs = appState.getLogHistory(30);
        if (!logs.length) {
            container.innerHTML = '<div class="empty-state"><div class="empty-icon">📝</div><div>No study logs yet.</div></div>';
            return;
        }
        container.innerHTML = logs.map(log => `
            <div class="stat-card" style="margin-bottom:0.75rem; padding:1rem;">
                <div style="display:flex; justify-between; align-items:center;">
                    <div>
                        <span style="font-weight:600;">${new Date(log.date).toLocaleDateString('en-IN', { weekday: 'short', month: 'short', day: 'numeric' })}</span>
                        ${log.mood ? `<span style="margin-left:0.5rem;">${log.mood}</span>` : ''}
                    </div>
                    <div><span class="caption">${(log.hoursStudied || 0).toFixed(1)}h</span> • Focus: ${log.focusScore || 0}/10</div>
                </div>
                ${log.reflection ? `<div class="caption" style="margin-top:0.5rem; font-style:italic;">"${log.reflection}"</div>` : ''}
            </div>
        `).join('');
    }

    document.getElementById('btn-save-log')?.addEventListener('click', () => {
        const hours = parseFloat(document.getElementById('log-hours')?.value) || 0;
        const focus = parseInt(document.getElementById('log-focus')?.value) || 5;
        const reflection = document.getElementById('log-reflection')?.value || '';
        appState.addDailyLog({ date: new Date().toISOString().split('T')[0], hoursStudied: hours, focusScore: focus, reflection, mood: selectedMood });
        showToast('Daily study log saved! 📝', 'success');
        renderLogHistory();
        updateTopbarProgress();
    });

    function renderAiAssistant() {
        const keyInput = document.getElementById('ai-api-key');
        if (keyInput && appState.state.aiSettings.apiKey) keyInput.value = appState.state.aiSettings.apiKey;
        const statusEl = document.getElementById('api-key-status');
        if (statusEl && aiService) {
            statusEl.textContent = aiService.isConfigured() ? '✅ API key configured' : '⚠️ No API key set. AI uses offline fallback.';
            statusEl.style.color = aiService.isConfigured() ? 'hsl(145,65%,50%)' : 'hsl(45,90%,55%)';
        }
    }

    document.getElementById('btn-save-api-key')?.addEventListener('click', () => {
        const key = document.getElementById('ai-api-key')?.value?.trim();
        if (key && aiService) {
            appState.settings.geminiApiKey = key;
            showToast('API key saved!', 'success');
            renderAiAssistant();
        }
    });

    document.getElementById('btn-validate-api-key')?.addEventListener('click', async () => {
        if (!aiService) return;
        const statusEl = document.getElementById('api-key-status');
        if (statusEl) { statusEl.textContent = '⏳ Testing API key...'; }
        const valid = await aiService.validateApiKey();
        if (statusEl) {
            statusEl.textContent = valid ? '✅ API key is valid!' : '❌ Invalid key.';
            statusEl.style.color = valid ? 'hsl(145,65%,50%)' : 'hsl(0,85%,60%)';
        }
    });

    document.getElementById('btn-ai-ask')?.addEventListener('click', async () => {
        const input = document.getElementById('ai-question-input');
        const q = input?.value?.trim();
        if (!q || !aiService) return;
        appendAiMsg(q, 'user');
        input.value = '';
        appendAiMsg('Thinking...', 'assistant', 'ai-loading');
        try {
            const res = await aiService.askQuestion(q);
            document.getElementById('ai-loading')?.remove();
            appendAiMsg(res, 'assistant');
        } catch {
            document.getElementById('ai-loading')?.remove();
            appendAiMsg('Error getting AI response.', 'assistant');
        }
    });

    function appendAiMsg(text, role, id = '') {
        const area = document.getElementById('ai-response-area');
        if (!area) return;
        area.querySelector('.empty-state')?.remove();
        const div = document.createElement('div');
        if (id) div.id = id;
        div.className = `ai-message ${role}`;
        div.innerHTML = text;
        area.appendChild(div);
        area.scrollTop = area.scrollHeight;
    }

    function renderReminders() {
        const examInput = document.getElementById('exam-date-input');
        if (examInput && appState.state.examDate) examInput.value = appState.state.examDate;
        renderRemindersList();
    }

    function renderRemindersList() {
        const container = document.getElementById('reminders-list');
        if (!container) return;
        const reminders = appState.state.reminders || [];
        if (!reminders.length) {
            container.innerHTML = '<div class="empty-state"><div class="empty-icon">🔔</div><div>No reminders set.</div></div>';
            return;
        }
        container.innerHTML = reminders.map(r => `
            <div class="stat-card" style="margin-bottom:0.75rem; padding:1rem; display:flex; justify-between; align-items:center;">
                <div>
                    <div style="font-weight:600;">${r.label || 'Study Reminder'}</div>
                    <div class="caption">${r.time}</div>
                </div>
                <button class="preset-pill" onclick="window.toggleRem('${r.id}')" style="background:${r.enabled ? 'hsl(145,65%,50%)' : 'rgba(255,255,255,0.1)'}; color:white;">${r.enabled ? 'ON' : 'OFF'}</button>
            </div>
        `).join('');
    }

    window.toggleRem = (id) => { if (notifManager) notifManager.toggleReminder(id); renderRemindersList(); };

    document.getElementById('btn-save-exam-date')?.addEventListener('click', () => {
        const date = document.getElementById('exam-date-input')?.value;
        if (date) { appState.state.examDate = date; appState.saveState(); showToast('Exam date set! 🎯', 'success'); }
    });

    function renderAchievements() {
        const grid = document.getElementById('achievements-grid');
        if (!grid) return;
        const all = {
            'first-topic': { title: 'First Steps', desc: 'Complete 1 topic' },
            'five-streak': { title: 'On a Roll', desc: '5-day streak' },
            'ten-streak': { title: 'Unstoppable', desc: '10-day streak' },
            'thirty-streak': { title: 'Consistency King', desc: '30-day streak' },
            'half-way': { title: 'Halfway There', desc: '50% completion' },
            'all-done': { title: 'Master of All', desc: '100% completion' },
            'ten-hours': { title: 'Dedication', desc: '10 hours' },
            'fifty-hours': { title: 'Hard Worker', desc: '50 hours' },
            'hundred-hours': { title: 'Scholar', desc: '100 hours' },
            'night-owl': { title: 'Night Owl', desc: 'Study after midnight' },
            'early-bird': { title: 'Early Bird', desc: 'Study before 6 AM' },
            'perfect-focus': { title: 'Perfect Focus', desc: '10/10 focus' }
        };
        grid.innerHTML = Object.entries(all).map(([id, ach]) => {
            const unlocked = appState.state.achievements.includes(id);
            return `<div class="achievement-badge ${unlocked ? 'unlocked' : ''}" title="${ach.title}: ${ach.desc}"><span style="font-size:1.8rem;">${ACHIEVEMENT_ICONS[id] || '🏅'}</span></div>`;
        }).join('');
        const setEl = (id, val) => { const e = document.getElementById(id); if (e) e.textContent = val; };
        setEl('stat-total-hours', `${Math.round(appState.state.totalTimerMinutes / 60)}h`);
        setEl('stat-longest-streak', `${appState.getStreakInfo().longest} days`);
        setEl('stat-achievements-count', `${appState.state.achievements.length} / 12`);
    }

    function renderSettings() {
        const nameInput = document.getElementById('settings-name');
        const targetInput = document.getElementById('settings-target-hours');
        if (nameInput) nameInput.value = appState.state.userSettings.name || 'Zaid';
        if (targetInput) targetInput.value = appState.state.dailyGoals.targetHours || 4;
        updateStorageHealthUI();
    }

    function updateStorageHealthUI() {
        const infoEl = document.getElementById('storage-health-info');
        if (!infoEl || !window.checkStorageHealth) return;
        const health = window.checkStorageHealth();
        infoEl.innerHTML = `
            Storage used: <strong>${health.usedKB} KB</strong> / ${health.limitKB} KB (${health.usagePercent}%)
            ${health.healthy ? '<span style="color:hsl(145,65%,50%);"> • Healthy</span>' : '<span style="color:hsl(0,85%,60%);"> • High Usage</span>'}
        `;
    }

    document.getElementById('btn-save-settings')?.addEventListener('click', () => {
        const name = document.getElementById('settings-name')?.value?.trim();
        const target = parseInt(document.getElementById('settings-target-hours')?.value) || 4;
        if (name) appState.state.userSettings.name = name;
        appState.state.dailyGoals.targetHours = target;
        appState.saveState();
        updateGreeting();
        showToast('Settings saved! ✅', 'success');
    });

    document.getElementById('btn-export-data')?.addEventListener('click', () => {
        const data = appState.exportData();
        const blob = new Blob([data], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = `pgdm_tracker_backup_${new Date().toISOString().split('T')[0]}.json`; a.click();
        URL.revokeObjectURL(url);
        showToast('Backup exported! 📤', 'success');
    });

    document.getElementById('import-file-input')?.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            if (appState.importData(ev.target.result)) {
                showToast('Backup imported! 📥', 'success');
                renderCurrentView(); updateGreeting(); updateTopbarProgress();
            } else { showToast('Import failed. Invalid file.', 'error'); }
        };
        reader.readAsText(file);
    });

    document.getElementById('btn-reset-data')?.addEventListener('click', () => { appState.resetAll(); });

    // ============================================================
    // 7. SEARCH & UNDO/REDO LISTENERS
    // ============================================================

    // Search input
    let searchDebounce = null;
    const searchInput = document.getElementById('global-search-input');
    const searchDropdown = document.getElementById('search-results-dropdown');

    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            clearTimeout(searchDebounce);
            const q = e.target.value.trim();
            if (!q) { if (searchDropdown) searchDropdown.style.display = 'none'; return; }

            searchDebounce = setTimeout(() => {
                if (searchEngine) {
                    const results = searchEngine.search(q);
                    renderSearchResults(results);
                }
            }, 200);
        });

        // Keyboard shortcut Ctrl+K / Cmd+K
        document.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                searchInput.focus();
            }
        });
    }

    function renderSearchResults(results) {
        if (!searchDropdown) return;
        if (!results.length) {
            searchDropdown.innerHTML = '<div class="caption" style="padding:1rem; text-align:center;">No results found.</div>';
            searchDropdown.style.display = 'block';
            return;
        }

        searchDropdown.innerHTML = results.map(r => `
            <div class="search-result-item" data-id="${r.id}" data-type="${r.type}">
                <span style="font-size:1.2rem;">${r.icon}</span>
                <div style="flex:1; overflow:hidden;">
                    <div class="search-result-title">${r.title}</div>
                    <div class="search-result-context">${r.context}</div>
                </div>
            </div>
        `).join('');

        searchDropdown.style.display = 'block';

        searchDropdown.querySelectorAll('.search-result-item').forEach(item => {
            item.addEventListener('click', () => {
                const id = item.dataset.id;
                const type = item.dataset.type;
                searchDropdown.style.display = 'none';
                if (searchInput) searchInput.value = '';

                if (type === 'topic' || type === 'note' || type === 'memory' || type === 'comment' || type === 'custom-node') {
                    openTopicWorkspace(id);
                } else if (type === 'course' || type === 'unit') {
                    switchView('syllabus');
                }
            });
        });
    }

    // Close search dropdown on click outside
    document.addEventListener('click', (e) => {
        if (searchDropdown && !searchDropdown.contains(e.target) && e.target !== searchInput) {
            searchDropdown.style.display = 'none';
        }
    });

    // Undo / Redo
    const btnUndo = document.getElementById('btn-undo');
    const btnRedo = document.getElementById('btn-redo');

    function updateUndoRedoUI() {
        if (btnUndo && undoManager) {
            btnUndo.disabled = !undoManager.canUndo();
            btnUndo.title = undoManager.canUndo() ? `Undo: ${undoManager.getUndoDescription()} (Ctrl+Z)` : 'Nothing to undo';
        }
        if (btnRedo && undoManager) {
            btnRedo.disabled = !undoManager.canRedo();
            btnRedo.title = undoManager.canRedo() ? `Redo: ${undoManager.getRedoDescription()} (Ctrl+Y)` : 'Nothing to redo';
        }
    }

    btnUndo?.addEventListener('click', () => { if (undoManager) { undoManager.undo(); renderCurrentView(); } });
    btnRedo?.addEventListener('click', () => { if (undoManager) { undoManager.redo(); renderCurrentView(); } });

    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
            if (e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA') {
                e.preventDefault();
                if (undoManager) { undoManager.undo(); renderCurrentView(); }
            }
        }
        if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
            if (e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA') {
                e.preventDefault();
                if (undoManager) { undoManager.redo(); renderCurrentView(); }
            }
        }
    });

    appState.on('undo-changed', () => updateUndoRedoUI());

    // ============================================================
    // 8. GLOBAL EVENTS & STARTUP
    // ============================================================

    appState.on('progress-changed', () => { updateTopbarProgress(); if (currentView === 'dashboard') renderDashboard(); });
    appState.on('streak-updated', () => updateTopbarProgress());
    appState.on('achievement-unlocked', (ach) => showToast(`🏆 Unlocked: ${ach.title}!`, 'success'));
    appState.on('show-toast', (data) => showToast(data.message, data.type));
    appState.on('data-imported', () => { showToast('Data imported!', 'success'); renderCurrentView(); updateTopbarProgress(); updateGreeting(); });
    appState.on('data-reset', () => { showToast('All data reset.', 'warning'); renderCurrentView(); updateTopbarProgress(); updateGreeting(); });

    // Startup
    updateGreeting();
    renderDashboard();
    updateTopbarProgress();
    updateUndoRedoUI();

    console.log('🚀 PGDM Study Tracker v2 initialized seamlessly!');
});
