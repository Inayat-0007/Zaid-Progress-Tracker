/**
 * Command-pattern undo/redo engine.
 * Session-only, not persisted to localStorage.
 */
class UndoManager {
    constructor(appState) {
        this.appState = appState;
        this.undoStack = [];
        this.redoStack = [];
        this.maxSize = 50;
        this.isExecuting = false;
    }

    push(command) {
        if (this.isExecuting) return;

        // Clear redo stack because a new action invalidates future redos
        this.redoStack = [];
        this.undoStack.push(command);

        if (this.undoStack.length > this.maxSize) {
            this.undoStack.shift();
        }

        if (this.appState && this.appState.emit) {
            this.appState.emit('undo-changed');
        }
    }

    undo() {
        if (this.undoStack.length === 0) return false;

        const command = this.undoStack.pop();
        this.isExecuting = true;

        try {
            command.undoFn();
        } catch (error) {
            console.error('Undo failed:', error);
            if (this.appState && this.appState.emit) {
                this.appState.emit('show-toast', { message: 'Undo failed', type: 'error' });
            }
        } finally {
            this.isExecuting = false;
        }

        this.redoStack.push(command);
        if (this.appState && this.appState.emit) {
            this.appState.emit('undo-changed');
        }
        return true;
    }

    redo() {
        if (this.redoStack.length === 0) return false;

        const command = this.redoStack.pop();
        this.isExecuting = true;

        try {
            command.redoFn();
        } catch (error) {
            console.error('Redo failed:', error);
            if (this.appState && this.appState.emit) {
                this.appState.emit('show-toast', { message: 'Redo failed', type: 'error' });
            }
        } finally {
            this.isExecuting = false;
        }

        this.undoStack.push(command);
        if (this.appState && this.appState.emit) {
            this.appState.emit('undo-changed');
        }
        return true;
    }

    canUndo() {
        return this.undoStack.length > 0;
    }

    canRedo() {
        return this.redoStack.length > 0;
    }

    getUndoDescription() {
        if (!this.canUndo()) return '';
        return this.undoStack[this.undoStack.length - 1].description;
    }

    getRedoDescription() {
        if (!this.canRedo()) return '';
        return this.redoStack[this.redoStack.length - 1].description;
    }

    getHistory(limit = 10) {
        // Return most recent first
        const history = [];
        const startIdx = Math.max(0, this.undoStack.length - limit);
        for (let i = this.undoStack.length - 1; i >= startIdx; i--) {
            const cmd = this.undoStack[i];
            history.push({
                description: cmd.description,
                timestamp: cmd.timestamp,
                type: cmd.type
            });
        }
        return history;
    }

    clear() {
        this.undoStack = [];
        this.redoStack = [];
        if (this.appState && this.appState.emit) {
            this.appState.emit('undo-changed');
        }
    }
}

// Expose globally
window.UndoManager = UndoManager;
